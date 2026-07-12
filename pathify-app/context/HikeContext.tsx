import React, { createContext, useCallback, useContext, useState, useEffect, useRef } from 'react';
import { Alert, AppState } from 'react-native';
import * as Haptics from 'expo-haptics';
import { getDistance } from '../utils/geo';
import { saveHikeDraft, loadHikeDraft, clearHikeDraft, HikeDraft } from '../utils/persistence';
import { syncManager } from '../utils/syncManager';
import { logger } from '../utils/logger';
import { checkBackendReachability } from '../utils/reachability';
import { initializeLocalDatabase } from '../utils/database';
import { getRecordingRepository } from '../utils/database/recordingDatabase';
import { LOCAL_DRAFT_RETENTION_DAYS, type LocalHikeSnapshot } from '../utils/database/recordingRepository';
import {
  initialRecordingState,
  transitionRecordingState,
  updateOperationalState as updateOperationalRecordingState,
  type RecordingOperationalState,
  type RecordingState,
} from '../types/recordingState';
import { backgroundLocation } from '../platform/location/backgroundLocation';
import type { TrackingCoordinate } from '../platform/location/backgroundLocation';
import type { HikeDTO, PointDTO } from '../types/contracts/v1';

const ALPHA = 0.8; // Reduced smoothing (higher responsiveness)

interface HikeContextType {
  isRecording: boolean;
  isPaused: boolean;
  recordedRoute: number[][];
  currentDistance: number;
  startTime: number | null;
  elapsedTime: number;
  totalElevationGain: number;
  isLocked: boolean;
  setIsLocked: (locked: boolean) => void;
  startRecording: (initialPoint?: number[] | null) => Promise<void>;
  pauseRecording: () => Promise<void>;
  resumeRecording: () => Promise<void>;
  finishRecording: () => Promise<void>;
  lastUpdateTime: number;
  recordingState: RecordingState;
  gpsTelemetry: {
    horizontalAccuracyM: number | null;
    receivedAt: string | null;
  };
  recordingHike: HikeDTO | null;
  recordingPoints: PointDTO[];
  updateOperationalState: (update: Partial<RecordingOperationalState>) => void;
}

const HikeContext = createContext<HikeContextType | undefined>(undefined);

const ALTITUDE_ALPHA = 0.15; // More aggressive smoothing for altitude (longer memory)

export const HikeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [recordingState, setRecordingState] = useState<RecordingState>(initialRecordingState);
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [recordedRoute, setRecordedRoute] = useState<number[][]>([]);
  const [currentDistance, setCurrentDistance] = useState(0);
  const [startTime, setStartTime] = useState<number | null>(null);
  const [elapsedTime, setElapsedTime] = useState(0);
  const elapsedTimeRef = useRef(0);
  const [lastUpdateTime, setLastUpdateTime] = useState<number>(Date.now());
  
  const lastLocation = useRef<number[] | null>(null);
  const emaLocation = useRef<number[] | null>(null);
  const elevationHistory = useRef<number[]>([]);
  const [totalElevationGain, setTotalElevationGain] = useState(0);
  const timerRef = useRef<any>(null);
  const [isInitializing, setIsInitializing] = useState(true);
  const [gpsTelemetry, setGpsTelemetry] = useState({ horizontalAccuracyM: null as number | null, receivedAt: null as string | null });
  const [recordingSnapshot, setRecordingSnapshot] = useState<LocalHikeSnapshot | null>(null);
  const activeHikeId = useRef<string | null>(null);

  const createLocalId = useCallback((prefix: string) => {
    const random = Math.random().toString(36).slice(2);
    return `${prefix}-${Date.now().toString(36)}-${random}`;
  }, []);

  const refreshCanonicalSnapshot = useCallback(async (hikeId = activeHikeId.current) => {
    if (!hikeId) return;
    const repository = await getRecordingRepository();
    const snapshot = await repository?.getHikeSnapshot(hikeId);
    if (snapshot) setRecordingSnapshot(snapshot);
  }, []);

  const transitionTo = useCallback((lifecycle: RecordingState['lifecycle']) => {
    setRecordingState((state) => transitionRecordingState(state, lifecycle));
  }, []);

  const updateOperationalState = useCallback((update: Partial<RecordingOperationalState>) => {
    setRecordingState((state) => updateOperationalRecordingState(state, update));
  }, []);

  const refreshConnectivity = useCallback(async () => {
    const isOnline = await checkBackendReachability();
    updateOperationalState({ connectivity: isOnline ? "online" : "offline" });
  }, [updateOperationalState]);

  useEffect(() => {
    elapsedTimeRef.current = elapsedTime;
  }, [elapsedTime]);

  useEffect(() => {
    void refreshConnectivity();
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") void refreshConnectivity();
    });
    return () => subscription.remove();
  }, [refreshConnectivity]);

  // SQLite is authoritative after a process interruption; AsyncStorage is a
  // compatibility fallback for pre-durable drafts only.
  useEffect(() => {
    const init = async () => {
      try {
        await initializeLocalDatabase();
        updateOperationalState({ storage: "healthy" });
      } catch (error) {
        logger.error("Failed to initialize local database", error);
        updateOperationalState({ storage: "unavailable" });
      }

      // Process any pending offline syncs
      syncManager.processQueue();

      let recovered = false;
      try {
        const repository = await getRecordingRepository();
        await repository?.pruneAbandonedDrafts(
          new Date(Date.now() - LOCAL_DRAFT_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString()
        );
        const recovery = await repository?.recoverActiveRecording();
        if (recovery) {
          recovered = true;
          activeHikeId.current = recovery.hike.client_hike_id;
          setRecordingSnapshot({ hike: recovery.hike, points: recovery.points });
          const acceptedPoints = recovery.points.filter((point) => point.accepted === true);
          const route: number[][] = acceptedPoints.map((point) => [point.lng, point.lat, point.altitude ?? 0, point.observed_at as any]);
          const latestPoint = route.at(-1) ?? null;
          setRecordedRoute(route);
          setCurrentDistance(recovery.hike.metrics.distance_m);
          setStartTime(Date.parse(recovery.hike.start_time));
          setElapsedTime(recovery.hike.metrics.elapsed_time_s);
          setTotalElevationGain(recovery.hike.metrics.elevation_gain_m);
          setIsRecording(true);
          setIsPaused(recovery.hike.lifecycle === "paused");
          lastLocation.current = latestPoint;
          emaLocation.current = latestPoint;
          elevationHistory.current = latestPoint ? [latestPoint[2]] : [];
          setLastUpdateTime(Date.now());
          setRecordingState((state) => ({
            lifecycle: recovery.hike.lifecycle,
            operational: {
              gps: recovery.hike.lifecycle === "paused" ? "unknown" : "ready",
              connectivity: state.operational.connectivity,
              storage: state.operational.storage,
              share: "not_shared",
            },
          }));

          if (recovery.hike.lifecycle === "recording") {
            try {
              await backgroundLocation.startBackgroundUpdates();
            } catch (error) {
              logger.error("Failed to resume recovered location updates", error);
              updateOperationalState({ gps: "unavailable" });
              transitionTo("interrupted");
            }
          }
        }
      } catch (error) {
        logger.error("Failed to recover durable local hike", error);
        updateOperationalState({ storage: "degraded" });
      }

      if (!recovered) {
        const draft = await loadHikeDraft();
        if (draft) {
          setIsRecording(draft.isRecording);
          setIsPaused(draft.isPaused);
          setRecordedRoute(draft.recordedRoute);
          setCurrentDistance(draft.currentDistance);
          setStartTime(draft.startTime);
          setElapsedTime(draft.elapsedTime);
          setTotalElevationGain(draft.totalElevationGain);
          setRecordingState((state) => ({
            lifecycle: draft.isPaused ? "paused" : "recording",
            operational: {
              gps: draft.isPaused ? "unknown" : "ready",
              connectivity: state.operational.connectivity,
              storage: state.operational.storage,
              share: "not_shared",
            },
          }));
        }
      }
      setIsInitializing(false);
    };
    void init();
  }, [transitionTo, updateOperationalState]);

  // Save draft whenever critical state changes
  useEffect(() => {
    if (isInitializing) return;

    const draft: HikeDraft = {
      isRecording,
      isPaused,
      recordedRoute,
      currentDistance,
      startTime,
      elapsedTime,
      totalElevationGain
    };

    if (isRecording) {
      saveHikeDraft(draft);
    }
  }, [isRecording, isPaused, recordedRoute, currentDistance, startTime, elapsedTime, totalElevationGain, isInitializing]);

  // Timer logic for elapsed time (only active when not paused)
  useEffect(() => {
    if (isRecording && !isPaused) {
      // Calculate a "virtual" start time that accounts for time already elapsed
      const virtualStartTime = Date.now() - (elapsedTimeRef.current * 1000);
      
      timerRef.current = setInterval(() => {
        const now = Date.now();
        const totalElapsed = Math.floor((now - virtualStartTime) / 1000);
        setElapsedTime(totalElapsed);
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isRecording, isPaused]);

  const lastHapticDistance = useRef(0);
  const lastHapticElevation = useRef(0);

  const handleNewLocation = useCallback((coords: TrackingCoordinate) => {
    setGpsTelemetry({ horizontalAccuracyM: coords.horizontalAccuracyM, receivedAt: coords.receivedAt });
    void refreshCanonicalSnapshot();
    if (!isRecording || isPaused) return;

    const { longitude, latitude, altitude } = coords;
    
    // Smoothing logic
    if (!emaLocation.current) {
      emaLocation.current = [longitude, latitude, altitude || 0];
    } else {
      // Mixed smoothing: Standard for lat/lng, aggressive for altitude
      emaLocation.current = [
        (longitude * ALPHA) + (emaLocation.current[0] * (1 - ALPHA)),
        (latitude * ALPHA) + (emaLocation.current[1] * (1 - ALPHA)),
        ((altitude || 0) * ALTITUDE_ALPHA) + (emaLocation.current[2] * (1 - ALTITUDE_ALPHA))
      ];
    }
    
    const [currLng, currLat, currAlt] = emaLocation.current;
    
    if (lastLocation.current) {
      const d = getDistance(lastLocation.current[1], lastLocation.current[0], currLat, currLng);
      // Only record if moved more than 2 meters to filter horizontal jitter
      if (d > 2) { 
        const newDistance = currentDistance + d;
        setCurrentDistance(newDistance); 
        
        // --- ENHANCED ELEVATION FILTERING ---
        // 1. Vertical Speed Cap: Human hikers rarely climb > 0.5m/s (2.5m per 5s)
        const vDiff = currAlt - lastLocation.current[2];
        const timeDiff = (Date.now() - lastUpdateTime) / 1000;
        const maxExpectedClimb = Math.max(1.5, timeDiff * 0.6); // Base 1.5m or 0.6 m/s
        
        if (Math.abs(vDiff) < maxExpectedClimb) {
           // 2. Ascent Hysteresis: Store in history to confirm it's not noise
           elevationHistory.current.push(currAlt);
           if (elevationHistory.current.length > 3) elevationHistory.current.shift();
           
           // Only count gain if the last 3 points show a consistent trend above a threshold
           const avgAlt = elevationHistory.current.reduce((a, b) => a + b, 0) / elevationHistory.current.length;
           const historicalDiff = avgAlt - lastLocation.current[2];
           
           if (historicalDiff > 1.0) { // genuine ascent threshold
             const newElevationGain = totalElevationGain + historicalDiff;
             setTotalElevationGain(newElevationGain);
             
             // Haptic Milestones for elevation
             if (newElevationGain - lastHapticElevation.current >= 100) {
               Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
               lastHapticElevation.current = Math.floor(newElevationGain / 100) * 100;
             }
           }
        } else {
          logger.debug("Filtered vertical noise while recording", { verticalJumpMeters: vDiff.toFixed(1) });
        }

        // Haptic Milestones for distance
        if (newDistance - lastHapticDistance.current >= 1000) {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          lastHapticDistance.current = Math.floor(newDistance / 1000) * 1000;
        }

        const timestamp = new Date().toISOString();
        setRecordedRoute(p => [...p, [currLng, currLat, currAlt, timestamp as any]]); 
        lastLocation.current = [currLng, currLat, currAlt]; 
        setLastUpdateTime(Date.now());
      }
    } else { 
      const timestamp = new Date().toISOString();
      lastLocation.current = [currLng, currLat, currAlt]; 
      setRecordedRoute([[currLng, currLat, currAlt, timestamp as any]]); 
      elevationHistory.current = [currAlt];
      setLastUpdateTime(Date.now());
      lastHapticDistance.current = 0;
      lastHapticElevation.current = 0;
    }
  }, [currentDistance, isPaused, isRecording, lastUpdateTime, refreshCanonicalSnapshot, totalElevationGain]);

  useEffect(() => {
    const subscription = backgroundLocation.subscribe(handleNewLocation);
    return () => subscription.remove();
  }, [handleNewLocation]);

  const startRecording = async (initialPoint?: number[] | null) => {
    if (isRecording) return;
    transitionTo("preparing");
    updateOperationalState({ gps: "acquiring" });

    try {
      const permissions = await backgroundLocation.requestTrackingPermission();
      if (!permissions.foregroundGranted) {
        updateOperationalState({ gps: "permission_denied" });
        transitionTo("start_failed");
        Alert.alert("Permission Required", "Pathify needs location access to record your journey.");
        return;
      }

      if (!permissions.servicesEnabled) {
        updateOperationalState({ gps: "unavailable" });
        transitionTo("start_failed");
        Alert.alert("GPS Required", "Please enable GPS/Location services to start recording.");
        return;
      }

      if (!permissions.backgroundGranted) {
         Alert.alert(
           "Background Tracking",
           "For the best experience, Pathify needs 'Always' location access to track your hike even when the screen is off or you use other apps. Please enable this in Settings.",
           [{ text: "OK" }]
         );
         logger.warn("Background permission was not granted");
      }
    } catch (e) {
      logger.warn("Error requesting background permissions", e);
      updateOperationalState({ gps: "unavailable" });
      transitionTo("start_failed");
      return;
    }

    try {
      const timestamp = new Date().toISOString();
      let seedLocation: number[];
      let seedTelemetry = {
        observedAt: timestamp,
        receivedAt: timestamp,
        horizontalAccuracyM: null as number | null,
        verticalAccuracyM: null as number | null,
        speedMps: null as number | null,
        headingDegrees: null as number | null,
      };
      if (initialPoint) {
        const [longitude, latitude, altitude] = initialPoint;
        seedLocation = [longitude, latitude, altitude ?? 0];
      } else {
        const coordinate = await backgroundLocation.getCurrentCoordinate();
        seedLocation = [coordinate.longitude, coordinate.latitude, coordinate.altitude ?? 0];
        seedTelemetry = coordinate;
        setGpsTelemetry({ horizontalAccuracyM: coordinate.horizontalAccuracyM, receivedAt: coordinate.receivedAt });
      }

      const [longitude, latitude, altitude] = seedLocation;
      setRecordedRoute([[longitude, latitude, altitude, timestamp as any]]);
      setCurrentDistance(0);
      setTotalElevationGain(0);
      setStartTime(Date.now());
      setElapsedTime(0);
      setIsPaused(false);
      setIsLocked(false);
      lastLocation.current = seedLocation;
      emaLocation.current = seedLocation;
      elevationHistory.current = [altitude];
      setLastUpdateTime(Date.now());

      const hikeId = createLocalId("hike");
      const deviceSessionId = createLocalId("session");
      const segmentId = createLocalId("segment");
      try {
        const repository = await getRecordingRepository();
        if (!repository) throw new Error("Durable recording is only available in the native app.");
        await repository.createHike({
          clientHikeId: hikeId,
          lifecycle: "recording",
          startedAt: timestamp,
          createdAt: timestamp,
          metadata: { source: "mobile_recorder" },
        });
        await repository.activateRecordingSession(
          { hikeId, deviceSessionId, segmentId, nextSequence: 0 },
          timestamp
        );
        await repository.persistActiveLocationBatch([
          {
            latitude,
            longitude,
            altitudeM: altitude ?? null,
            ...seedTelemetry,
          },
        ]);
        await repository.recordActiveSegmentTransition({
          id: createLocalId("event"),
          eventType: "recording_started",
          lifecycleFrom: "preparing",
          lifecycleTo: "recording",
          occurredAt: timestamp,
          recordedAt: timestamp,
        });
        activeHikeId.current = hikeId;
        await refreshCanonicalSnapshot(hikeId);
      } catch (error) {
        logger.error("Failed to create durable local hike", error);
        updateOperationalState({ storage: "degraded" });
        transitionTo("start_failed");
        return;
      }
    } catch (e) {
      logger.warn("Could not seed initial recording location");
      updateOperationalState({ gps: "unavailable" });
      transitionTo("start_failed");
      return;
    }

    try {
      await backgroundLocation.startBackgroundUpdates();
    } catch (error) {
      logger.error("Failed to start background location updates", error);
      updateOperationalState({ gps: "unavailable" });
      transitionTo("start_failed");
      return;
    }
    
    setIsRecording(true);
    updateOperationalState({ gps: "ready" });
    transitionTo("recording");
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const pauseRecording = async () => {
    if (!isRecording || isPaused) return;
    try {
      await backgroundLocation.stopBackgroundUpdates();
    } catch (error) {
      logger.error("Failed to pause background location updates", error);
      updateOperationalState({ gps: "unavailable" });
      return;
    }
    const timestamp = new Date().toISOString();
    try {
      const repository = await getRecordingRepository();
      const recorded = await repository?.recordActiveSegmentTransition({
        id: createLocalId("event"),
        eventType: "paused",
        lifecycleFrom: "recording",
        lifecycleTo: "paused",
        occurredAt: timestamp,
        recordedAt: timestamp,
      });
      if (!recorded) throw new Error("No active durable recording session.");
      await refreshCanonicalSnapshot();
    } catch (error) {
      logger.error("Failed to persist pause transition", error);
      updateOperationalState({ storage: "degraded" });
      return;
    }
    setIsPaused(true);
    transitionTo("paused");
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  };

  const resumeRecording = async () => {
    if (!isRecording || !isPaused) return;
    try {
      await backgroundLocation.startBackgroundUpdates();
    } catch (error) {
      logger.error("Failed to resume background location updates", error);
      updateOperationalState({ gps: "unavailable" });
      transitionTo("interrupted");
      return;
    }
    const timestamp = new Date().toISOString();
    try {
      const repository = await getRecordingRepository();
      const recorded = await repository?.recordActiveSegmentTransition({
        id: createLocalId("event"),
        eventType: "resumed",
        lifecycleFrom: "paused",
        lifecycleTo: "recording",
        occurredAt: timestamp,
        recordedAt: timestamp,
        nextSegmentId: createLocalId("segment"),
      });
      if (!recorded) throw new Error("No active durable recording session.");
      await refreshCanonicalSnapshot();
    } catch (error) {
      logger.error("Failed to persist resume transition", error);
      await backgroundLocation.stopBackgroundUpdates();
      updateOperationalState({ storage: "degraded" });
      return;
    }
    setIsPaused(false);
    updateOperationalState({ gps: "ready" });
    transitionTo("recording");
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  };

  const finishRecording = async () => {
    if (!isRecording) return;
    try {
      await backgroundLocation.stopBackgroundUpdates();
    } catch (e) {
      logger.error("Failed to stop location updates", e);
    }
    const timestamp = new Date().toISOString();
    try {
      const repository = await getRecordingRepository();
      const recorded = await repository?.recordActiveSegmentTransition({
        id: createLocalId("event"),
        eventType: "completed",
        lifecycleFrom: isPaused ? "paused" : "recording",
        lifecycleTo: "completed_local",
        occurredAt: timestamp,
        recordedAt: timestamp,
      });
      if (!recorded) throw new Error("No active durable recording session.");
      await refreshCanonicalSnapshot();
    } catch (error) {
      logger.error("Failed to persist completion transition", error);
      updateOperationalState({ storage: "degraded" });
      return;
    }
    try {
      const repository = await getRecordingRepository();
      await repository?.clearActiveRecordingSession();
      activeHikeId.current = null;
    } catch (error) {
      logger.error("Failed to clear active recording session", error);
      updateOperationalState({ storage: "degraded" });
    }
    setIsRecording(false);
    setIsPaused(false);
    setIsLocked(false);
    await clearHikeDraft();
    transitionTo("completed_local");
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  return (
    <HikeContext.Provider value={{
      isRecording, isPaused, isLocked, setIsLocked, recordedRoute, currentDistance, startTime, elapsedTime, totalElevationGain,
      startRecording, pauseRecording, resumeRecording, finishRecording, lastUpdateTime, recordingState, gpsTelemetry,
      recordingHike: recordingSnapshot?.hike ?? null, recordingPoints: recordingSnapshot?.points ?? [], updateOperationalState
    }}>
      {children}
    </HikeContext.Provider>
  );
};

export const useHike = () => {
  const context = useContext(HikeContext);
  if (context === undefined) {
    throw new Error('useHike must be used within a HikeProvider');
  }
  return context;
};
