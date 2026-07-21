import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Alert, AppState } from "react-native";
import * as Haptics from "expo-haptics";
import * as Crypto from "expo-crypto";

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
import {
  finishDurableRecording,
  RecordingLifecycleCoordinatorError,
  startDurableRecording,
  startFailureRetainsPreparedIntent,
} from "../utils/recording/recordingLifecycleCoordinator";
import { syncManager } from "../utils/syncManager";
import { useAuth } from "./AuthContext";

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
  startRecording: () => Promise<boolean>;
  pauseRecording: () => Promise<void>;
  resumeRecording: () => Promise<void>;
  finishRecording: () => Promise<{ hikeId: string } | null>;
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

function createLocalId(_prefix: string): string {
  return Crypto.randomUUID();
}

/**
 * React owns only a rebuildable projection and operational signals. The hike,
 * point log, lifecycle, and metrics exposed below all come from SQLite.
 */
export const HikeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const initialState = useMemo(initialRecordingState, []);
  const [transientLifecycle, setTransientLifecycle] = useState<HikeLifecycle>(initialState.lifecycle);
  const [operational, setOperational] = useState<RecordingOperationalState>(initialState.operational);
  const [recordingSnapshot, setRecordingSnapshot] = useState<LocalHikeSnapshot | null>(null);
  const [isLocked, setIsLocked] = useState(false);
  const [projectionNow, setProjectionNow] = useState(Date.now());
  const activeHikeId = useRef<string | null>(null);
  const lifecycleCommandInFlight = useRef(false);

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
    if (isRecording || transientLifecycle === "preparing" || lifecycleCommandInFlight.current) return false;
    lifecycleCommandInFlight.current = true;
    try {
      setRecordingSnapshot(null);
      setTransientLifecycle("preparing");
      setOperational((current) => ({ ...current, gps: "acquiring" }));
      if (!user?.id) {
        setTransientLifecycle("start_failed");
        setOperational((current) => ({ ...current, storage: "unavailable" }));
        return false;
      }

      let permissions;
      try {
        permissions = await backgroundLocation.requestTrackingPermission();
      } catch (error) {
        logger.warn("Error requesting location permissions", error);
        setOperational((current) => ({ ...current, gps: "unavailable" }));
        setTransientLifecycle("start_failed");
        return false;
      }
      if (!permissions.foregroundGranted) {
        setOperational((current) => ({ ...current, gps: "permission_denied" }));
        setTransientLifecycle("start_failed");
        Alert.alert("Permission Required", "Pathify needs location access to record your journey.");
        return false;
      }

      if (!permissions.servicesEnabled) {
        setOperational((current) => ({ ...current, gps: "unavailable" }));
        setTransientLifecycle("start_failed");
        Alert.alert("GPS Required", "Please enable GPS/Location services to start recording.");
        return false;
      }

      if (!permissions.backgroundGranted) {
        Alert.alert(
          "Background Tracking",
          "Pathify needs 'Always' location access to keep recording while the screen is off. Enable it in Settings before relying on background tracking.",
          [{ text: "OK" }]
        );
        logger.warn("Background permission was not granted");
      }

      let seed: TrackingCoordinate;
      try {
        seed = await backgroundLocation.getCurrentCoordinate();
      } catch (error) {
        logger.warn("Could not obtain the initial recording location", error);
        setOperational((current) => ({ ...current, gps: "unavailable" }));
        setTransientLifecycle("start_failed");
        return false;
      }

      const repository = await getRecordingRepository();
      if (!repository) throw new Error("Durable recording is only available in the native app.");
      const result = await startDurableRecording({
        location: backgroundLocation,
        repository,
        createId: (prefix) => createLocalId(prefix),
        now: () => new Date().toISOString(),
      }, {
        ownerId: user.id,
        metadata: { source: "mobile_recorder" },
        seed: {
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
        },
      });
      activeHikeId.current = result.hikeId;
      setTransientLifecycle("recording");
      setOperational((current) => ({ ...current, gps: "good", storage: "healthy" }));
      try {
        const snapshot = await refreshCanonicalSnapshot(result.hikeId);
        if (!snapshot) throw new Error("Committed recording snapshot was unavailable.");
      } catch (refreshError) {
        logger.error("Recording started but its UI projection could not be refreshed", refreshError);
        setOperational((current) => ({ ...current, storage: "write_failed" }));
      }
      setIsLocked(false);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      return true;
    } catch (error) {
      logger.error("Failed to start durable recording", error);
      setOperational((current) => ({
        ...current,
        gps: error instanceof RecordingLifecycleCoordinatorError
          && (error.stage === "native_start" || error.compensationFailed)
          ? "unavailable"
          : current.gps,
        storage: !(error instanceof RecordingLifecycleCoordinatorError)
          || error.stage === "prepare"
          || error.stage === "confirm_start"
          || error.compensationFailed
          ? "write_failed"
          : current.storage,
      }));
      setTransientLifecycle(startFailureRetainsPreparedIntent(error) ? "preparing" : "start_failed");
      return false;
    } finally {
      lifecycleCommandInFlight.current = false;
    }
  };

  const pauseRecording = async () => {
    if (recordingState.lifecycle !== "recording" || lifecycleCommandInFlight.current) return;
    lifecycleCommandInFlight.current = true;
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
      lifecycleCommandInFlight.current = false;
    }
  };

  const resumeRecording = async () => {
    if (recordingState.lifecycle !== "paused" || lifecycleCommandInFlight.current) return;
    lifecycleCommandInFlight.current = true;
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
      lifecycleCommandInFlight.current = false;
    }
  };

  const finishRecording = async () => {
    if (!isRecording || lifecycleCommandInFlight.current) return null;
    lifecycleCommandInFlight.current = true;
    try {
      const repository = await getRecordingRepository();
      if (!repository) throw new Error("Durable recording is only available in the native app.");
      const result = await finishDurableRecording({
        location: backgroundLocation,
        repository,
        createId: (prefix) => createLocalId(prefix),
        now: () => new Date().toISOString(),
      });
      setRecordingSnapshot((current) => current
        ? { ...current, hike: { ...current.hike, lifecycle: "completed_local" } }
        : current);
      try {
        const snapshot = await refreshCanonicalSnapshot(result.hikeId);
        if (!snapshot) throw new Error("Committed completion snapshot was unavailable.");
      } catch (refreshError) {
        logger.error("Completion committed but its UI projection could not be refreshed", refreshError);
        setOperational((current) => ({ ...current, storage: "write_failed" }));
      }
      activeHikeId.current = null;
      setTransientLifecycle("completed_local");
      setIsLocked(false);
      setOperational((current) => ({ ...current, gps: "unknown" }));
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      return result;
    } catch (error) {
      logger.error("Failed to finish durable recording", error);
      setOperational((current) => ({
        ...current,
        gps: error instanceof RecordingLifecycleCoordinatorError
          && (error.stage === "native_stop" || error.compensationFailed)
          ? "unavailable"
          : current.gps,
        storage: !(error instanceof RecordingLifecycleCoordinatorError)
          || error.stage === "finish_intent"
          || error.stage === "finalize_finish"
          ? "write_failed"
          : current.storage,
      }));
      return null;
    } finally {
      lifecycleCommandInFlight.current = false;
    }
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
