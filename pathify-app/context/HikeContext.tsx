import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Alert, AppState } from "react-native";
import * as Haptics from "expo-haptics";

import { backgroundLocation, type TrackingCoordinate } from "../platform/location/backgroundLocation";
import type { HikeDTO, HikeLifecycle, PointDTO } from "../types/contracts/v1";
import {
  initialRecordingState,
  projectRecordingState,
  updateOperationalState as updateOperationalRecordingState,
  type RecordingOperationalState,
  type RecordingState,
} from "../types/recordingState";
import { initializeLocalDatabase } from "../utils/database";
import { getRecordingRepository } from "../utils/database/recordingDatabase";
import {
  LOCAL_DRAFT_RETENTION_DAYS,
  type LocalHikeSnapshot,
} from "../utils/database/recordingRepository";
import { logger } from "../utils/logger";
import { checkBackendReachability } from "../utils/reachability";
import {
  PauseResumeCoordinatorError,
  pauseDurableRecording,
  resumeDurableRecording,
} from "../utils/recording/pauseResumeCoordinator";
import { syncManager } from "../utils/syncManager";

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
  startRecording: () => Promise<void>;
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
const ACTIVE_LIFECYCLES: readonly HikeLifecycle[] = ["recording", "paused", "interrupted"];

function createLocalId(prefix: string): string {
  const random = Math.random().toString(36).slice(2);
  return `${prefix}-${Date.now().toString(36)}-${random}`;
}

/**
 * React owns only a rebuildable projection and operational signals. The hike,
 * point log, lifecycle, and metrics exposed below all come from SQLite.
 */
export const HikeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialState = useMemo(initialRecordingState, []);
  const [transientLifecycle, setTransientLifecycle] = useState<HikeLifecycle>(initialState.lifecycle);
  const [operational, setOperational] = useState<RecordingOperationalState>(initialState.operational);
  const [recordingSnapshot, setRecordingSnapshot] = useState<LocalHikeSnapshot | null>(null);
  const [isLocked, setIsLocked] = useState(false);
  const [projectionNow, setProjectionNow] = useState(Date.now());
  const activeHikeId = useRef<string | null>(null);
  const pauseResumeInFlight = useRef(false);

  const updateOperationalState = useCallback((update: Partial<RecordingOperationalState>) => {
    setOperational((current) => updateOperationalRecordingState(
      { lifecycle: transientLifecycle, operational: current },
      update
    ).operational);
  }, [transientLifecycle]);

  const recordingState = useMemo<RecordingState>(
    () => projectRecordingState(recordingSnapshot?.hike.lifecycle ?? null, transientLifecycle, operational),
    [operational, recordingSnapshot?.hike.lifecycle, transientLifecycle]
  );

  const recordingPoints = recordingSnapshot?.points ?? [];
  const acceptedPoints = useMemo(
    () => recordingPoints.filter((point) => point.accepted === true),
    [recordingPoints]
  );
  const recordedRoute = useMemo(
    () => acceptedPoints.map((point) => [point.lng, point.lat, point.altitude ?? 0, point.observed_at as never]),
    [acceptedPoints]
  );
  const latestPoint = recordingPoints.at(-1) ?? null;
  const metrics = recordingSnapshot?.hike.metrics ?? null;
  const isRecording = ACTIVE_LIFECYCLES.includes(recordingState.lifecycle);
  const isPaused = recordingState.lifecycle === "paused";
  const currentDistance = metrics?.distance_m ?? 0;
  const totalElevationGain = metrics?.elevation_gain_m ?? 0;
  const startTime = recordingSnapshot ? Date.parse(recordingSnapshot.hike.start_time) : null;
  const elapsedTime = isRecording && startTime !== null
    ? Math.max(metrics?.elapsed_time_s ?? 0, Math.floor((projectionNow - startTime) / 1000))
    : (metrics?.elapsed_time_s ?? 0);
  const lastUpdateTime = latestPoint ? Date.parse(latestPoint.received_at) : (startTime ?? 0);
  const gpsTelemetry = {
    horizontalAccuracyM: latestPoint?.horizontal_accuracy_m ?? null,
    receivedAt: latestPoint?.received_at ?? null,
  };

  const refreshCanonicalSnapshot = useCallback(async (hikeId = activeHikeId.current) => {
    if (!hikeId) return null;
    const repository = await getRecordingRepository();
    const snapshot = await repository?.getHikeSnapshot(hikeId) ?? null;
    if (snapshot) setRecordingSnapshot(snapshot);
    return snapshot;
  }, []);

  const refreshConnectivity = useCallback(async () => {
    const isOnline = await checkBackendReachability();
    setOperational((current) => ({ ...current, connectivity: isOnline ? "online" : "offline" }));
  }, []);

  useEffect(() => {
    void refreshConnectivity();
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") void refreshConnectivity();
    });
    return () => subscription.remove();
  }, [refreshConnectivity]);

  useEffect(() => {
    if (!isRecording) return;
    setProjectionNow(Date.now());
    const interval = setInterval(() => setProjectionNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [isRecording]);

  useEffect(() => {
    let cancelled = false;

    const initialize = async () => {
      try {
        await initializeLocalDatabase();
        if (!cancelled) setOperational((current) => ({ ...current, storage: "healthy" }));
      } catch (error) {
        logger.error("Failed to initialize local database", error);
        if (!cancelled) setOperational((current) => ({ ...current, storage: "unavailable" }));
        return;
      }

      void syncManager.processQueue();

      try {
        const repository = await getRecordingRepository();
        await repository?.pruneAbandonedDrafts(
          new Date(Date.now() - LOCAL_DRAFT_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString()
        );
        const recovery = await repository?.recoverActiveRecording();
        if (!recovery || cancelled) return;

        activeHikeId.current = recovery.hike.client_hike_id;
        setRecordingSnapshot({ hike: recovery.hike, points: recovery.points });
        setTransientLifecycle("draft");

        if (recovery.hike.lifecycle === "paused") {
          setOperational((current) => ({ ...current, gps: "unknown" }));
          return;
        }

        setOperational((current) => ({ ...current, gps: "acquiring" }));
        try {
          await backgroundLocation.startBackgroundUpdates();
          if (!cancelled) setOperational((current) => ({ ...current, gps: "good" }));
        } catch (error) {
          logger.error("Failed to resume recovered location updates", error);
          const at = new Date().toISOString();
          const interrupted = await repository?.recordActiveSegmentTransition({
            id: createLocalId("event"),
            eventType: "interrupted",
            lifecycleFrom: "recording",
            lifecycleTo: "interrupted",
            occurredAt: at,
            recordedAt: at,
            metadata: { reason: "os_task_restart_failed" },
          });
          if (interrupted) await refreshCanonicalSnapshot(recovery.hike.client_hike_id);
          if (!cancelled) setOperational((current) => ({ ...current, gps: "unavailable" }));
        }
      } catch (error) {
        logger.error("Failed to recover durable local hike", error);
        if (!cancelled) setOperational((current) => ({ ...current, storage: "write_failed" }));
      }
    };

    void initialize();
    return () => {
      cancelled = true;
    };
  }, [refreshCanonicalSnapshot]);

  const handleNewLocation = useCallback((_coordinate: TrackingCoordinate) => {
    setOperational((current) => ({ ...current, gps: "good" }));
    void refreshCanonicalSnapshot();
  }, [refreshCanonicalSnapshot]);

  useEffect(() => {
    const subscription = backgroundLocation.subscribe(handleNewLocation);
    return () => subscription.remove();
  }, [handleNewLocation]);

  const startRecording = async () => {
    if (isRecording || transientLifecycle === "preparing") return;

    setRecordingSnapshot(null);
    setTransientLifecycle("preparing");
    setOperational((current) => ({ ...current, gps: "acquiring" }));

    try {
      const permissions = await backgroundLocation.requestTrackingPermission();
      if (!permissions.foregroundGranted) {
        setOperational((current) => ({ ...current, gps: "permission_denied" }));
        setTransientLifecycle("start_failed");
        Alert.alert("Permission Required", "Pathify needs location access to record your journey.");
        return;
      }

      if (!permissions.servicesEnabled) {
        setOperational((current) => ({ ...current, gps: "unavailable" }));
        setTransientLifecycle("start_failed");
        Alert.alert("GPS Required", "Please enable GPS/Location services to start recording.");
        return;
      }

      if (!permissions.backgroundGranted) {
        Alert.alert(
          "Background Tracking",
          "Pathify needs 'Always' location access to keep recording while the screen is off. Enable it in Settings before relying on background tracking.",
          [{ text: "OK" }]
        );
        logger.warn("Background permission was not granted");
      }
    } catch (error) {
      logger.warn("Error requesting location permissions", error);
      setOperational((current) => ({ ...current, gps: "unavailable" }));
      setTransientLifecycle("start_failed");
      return;
    }

    const recordedAt = new Date().toISOString();
    let seed: TrackingCoordinate;
    try {
      seed = await backgroundLocation.getCurrentCoordinate();
    } catch (error) {
      logger.warn("Could not obtain the initial recording location", error);
      setOperational((current) => ({ ...current, gps: "unavailable" }));
      setTransientLifecycle("start_failed");
      return;
    }

    const hikeId = createLocalId("hike");
    const deviceSessionId = createLocalId("session");
    const segmentId = createLocalId("segment");
    try {
      const repository = await getRecordingRepository();
      if (!repository) throw new Error("Durable recording is only available in the native app.");
      await repository.createHike({
        clientHikeId: hikeId,
        lifecycle: "recording",
        startedAt: recordedAt,
        createdAt: recordedAt,
        metadata: { source: "mobile_recorder" },
      });
      await repository.activateRecordingSession(
        { hikeId, deviceSessionId, segmentId, nextSequence: 0 },
        recordedAt
      );
      await repository.persistActiveLocationBatch([{
        latitude: seed.latitude,
        longitude: seed.longitude,
        altitudeM: seed.altitude,
        observedAt: seed.observedAt,
        receivedAt: seed.receivedAt,
        horizontalAccuracyM: seed.horizontalAccuracyM,
        verticalAccuracyM: seed.verticalAccuracyM,
        speedMps: seed.speedMps,
        headingDegrees: seed.headingDegrees,
        providerTimestampRaw: seed.providerTimestampRaw,
        normalizationError: seed.normalizationError,
      }]);
      await repository.recordActiveSegmentTransition({
        id: createLocalId("event"),
        eventType: "recording_started",
        lifecycleFrom: "preparing",
        lifecycleTo: "recording",
        occurredAt: recordedAt,
        recordedAt,
      });
      activeHikeId.current = hikeId;
    } catch (error) {
      logger.error("Failed to create durable local hike", error);
      setOperational((current) => ({ ...current, storage: "write_failed" }));
      setTransientLifecycle("start_failed");
      return;
    }

    try {
      await backgroundLocation.startBackgroundUpdates();
    } catch (error) {
      logger.error("Failed to start background location updates", error);
      setOperational((current) => ({ ...current, gps: "unavailable" }));
      setTransientLifecycle("start_failed");
      return;
    }

    await refreshCanonicalSnapshot(hikeId);
    setTransientLifecycle("draft");
    setOperational((current) => ({ ...current, gps: "good", storage: "healthy" }));
    setIsLocked(false);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const pauseRecording = async () => {
    if (recordingState.lifecycle !== "recording" || pauseResumeInFlight.current) return;
    pauseResumeInFlight.current = true;
    try {
      const repository = await getRecordingRepository();
      if (!repository) throw new Error("Durable recording is only available in the native app.");
      await pauseDurableRecording({
        location: backgroundLocation,
        repository,
        createId: (prefix) => createLocalId(prefix),
        now: () => new Date().toISOString(),
      });
      setRecordingSnapshot((current) => current
        ? { ...current, hike: { ...current.hike, lifecycle: "paused" } }
        : current);
      setOperational((current) => ({ ...current, gps: "unknown" }));

      try {
        const refreshed = await refreshCanonicalSnapshot();
        if (!refreshed) throw new Error("Committed pause snapshot was unavailable.");
      } catch (refreshError) {
        logger.error("Pause committed but its UI projection could not be refreshed", refreshError);
        setOperational((current) => ({ ...current, storage: "write_failed" }));
      }
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch (error) {
      logger.error("Failed to pause recording", error);
      setOperational((current) => ({
        ...current,
        gps: error instanceof PauseResumeCoordinatorError
          && (error.stage === "native" || error.compensationFailed)
          ? "unavailable"
          : current.gps,
        storage: !(error instanceof PauseResumeCoordinatorError) || error.stage === "durable"
          ? "write_failed"
          : current.storage,
      }));
    } finally {
      pauseResumeInFlight.current = false;
    }
  };

  const resumeRecording = async () => {
    if (recordingState.lifecycle !== "paused" || pauseResumeInFlight.current) return;
    pauseResumeInFlight.current = true;
    try {
      const repository = await getRecordingRepository();
      if (!repository) throw new Error("Durable recording is only available in the native app.");
      await resumeDurableRecording({
        location: backgroundLocation,
        repository,
        createId: (prefix) => createLocalId(prefix),
        now: () => new Date().toISOString(),
      });
      setRecordingSnapshot((current) => current
        ? { ...current, hike: { ...current.hike, lifecycle: "recording" } }
        : current);
      setOperational((current) => ({ ...current, gps: "good" }));

      try {
        const refreshed = await refreshCanonicalSnapshot();
        if (!refreshed) throw new Error("Committed resume snapshot was unavailable.");
      } catch (refreshError) {
        logger.error("Resume committed but its UI projection could not be refreshed", refreshError);
        setOperational((current) => ({ ...current, storage: "write_failed" }));
      }
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch (error) {
      logger.error("Failed to resume recording", error);
      setOperational((current) => ({
        ...current,
        gps: error instanceof PauseResumeCoordinatorError
          && (error.stage === "native" || error.compensationFailed)
          ? "unavailable"
          : current.gps,
        storage: !(error instanceof PauseResumeCoordinatorError) || error.stage === "durable"
          ? "write_failed"
          : current.storage,
      }));
    } finally {
      pauseResumeInFlight.current = false;
    }
  };

  const finishRecording = async () => {
    if (!isRecording) return;
    try {
      await backgroundLocation.stopBackgroundUpdates();
    } catch (error) {
      logger.error("Failed to stop location updates", error);
    }

    const at = new Date().toISOString();
    try {
      const repository = await getRecordingRepository();
      const recorded = await repository?.recordActiveSegmentTransition({
        id: createLocalId("event"),
        eventType: "completed",
        lifecycleFrom: isPaused ? "paused" : recordingState.lifecycle,
        lifecycleTo: "completed_local",
        occurredAt: at,
        recordedAt: at,
      });
      if (!recorded) throw new Error("No active durable recording session.");
      await refreshCanonicalSnapshot();
      await repository?.clearActiveRecordingSession();
      activeHikeId.current = null;
    } catch (error) {
      logger.error("Failed to persist completion transition", error);
      setOperational((current) => ({ ...current, storage: "write_failed" }));
      return;
    }

    setIsLocked(false);
    setOperational((current) => ({ ...current, gps: "unknown" }));
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  return (
    <HikeContext.Provider value={{
      isRecording,
      isPaused,
      isLocked,
      setIsLocked,
      recordedRoute,
      currentDistance,
      startTime,
      elapsedTime,
      totalElevationGain,
      startRecording,
      pauseRecording,
      resumeRecording,
      finishRecording,
      lastUpdateTime,
      recordingState,
      gpsTelemetry,
      recordingHike: recordingSnapshot?.hike ?? null,
      recordingPoints,
      updateOperationalState,
    }}>
      {children}
    </HikeContext.Provider>
  );
};

export const useHike = () => {
  const context = useContext(HikeContext);
  if (context === undefined) {
    throw new Error("useHike must be used within a HikeProvider");
  }
  return context;
};
