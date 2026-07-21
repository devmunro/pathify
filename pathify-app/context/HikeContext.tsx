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
import {
  recoverDurableRecording,
  RecordingRecoveryCoordinatorError,
} from "../utils/recording/recordingRecoveryCoordinator";
import { syncManager } from "../utils/syncManager";
import { useAuth } from "./AuthContext";

interface HikeContextType {
  isRecorderHydrating: boolean;
  recoveredCompletionId: string | null;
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
  acknowledgeCompletionReview: (hikeId: string) => Promise<boolean>;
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
const UNAUTHENTICATED_OWNER = "__unauthenticated__";

type OwnerScope = Readonly<{ ownerId: string; generation: number }>;

function createLocalId(_prefix: string): string {
  return Crypto.randomUUID();
}

/**
 * React owns only a rebuildable projection and operational signals. The hike,
 * point log, lifecycle, and metrics exposed below all come from SQLite.
 */
export const HikeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isHydrating: isAuthHydrating, user } = useAuth();
  const ownerId = user?.id ?? UNAUTHENTICATED_OWNER;
  const ownerScopeRef = useRef<OwnerScope>({ ownerId, generation: 0 });
  if (ownerScopeRef.current.ownerId !== ownerId) {
    ownerScopeRef.current = {
      ownerId,
      generation: ownerScopeRef.current.generation + 1,
    };
  }
  const ownerScope = ownerScopeRef.current;
  const initialState = useMemo(initialRecordingState, []);
  const [isRecorderHydrating, setIsRecorderHydrating] = useState(true);
  const [reconciledOwnerScope, setReconciledOwnerScope] = useState<OwnerScope | null>(null);
  const [recoveryRetryEpoch, setRecoveryRetryEpoch] = useState(0);
  const [recoveredCompletionId, setRecoveredCompletionId] = useState<string | null>(null);
  const [transientLifecycle, setTransientLifecycle] = useState<HikeLifecycle>(initialState.lifecycle);
  const [operational, setOperational] = useState<RecordingOperationalState>(initialState.operational);
  const [recordingSnapshot, setRecordingSnapshot] = useState<LocalHikeSnapshot | null>(null);
  const [isLocked, setIsLocked] = useState(false);
  const [projectionNow, setProjectionNow] = useState(Date.now());
  const activeHike = useRef<{ scope: OwnerScope; hikeId: string } | null>(null);
  const lifecycleCommandInFlight = useRef(false);
  const databaseInitialized = useRef(false);
  const recoveryInFlight = useRef<Promise<void> | null>(null);
  const recoveryScopeInFlight = useRef<OwnerScope | null>(null);
  const pendingRecoveryScope = useRef<OwnerScope | null>(null);

  const projectionIsCurrent = reconciledOwnerScope === ownerScope;
  const visibleRecordingSnapshot = projectionIsCurrent
    && recordingSnapshot?.hike.owner_id === ownerScope.ownerId
    ? recordingSnapshot
    : null;
  const visibleTransientLifecycle = projectionIsCurrent ? transientLifecycle : "draft";
  const recorderHydrating = isAuthHydrating || isRecorderHydrating || !projectionIsCurrent;
  const visibleRecoveredCompletionId = projectionIsCurrent ? recoveredCompletionId : null;
  const visibleOperational = projectionIsCurrent ? operational : initialState.operational;

  const updateOperationalState = useCallback((update: Partial<RecordingOperationalState>) => {
    if (ownerScopeRef.current !== ownerScope || reconciledOwnerScope !== ownerScope) return;
    setOperational((current) => updateOperationalRecordingState(
      { lifecycle: visibleTransientLifecycle, operational: current },
      update
    ).operational);
  }, [ownerScope, reconciledOwnerScope, visibleTransientLifecycle]);

  const recordingState = useMemo<RecordingState>(
    () => projectRecordingState(
      visibleRecordingSnapshot?.hike.lifecycle ?? null,
      visibleTransientLifecycle,
      visibleOperational
    ),
    [visibleOperational, visibleRecordingSnapshot?.hike.lifecycle, visibleTransientLifecycle]
  );

  const recordingPoints = visibleRecordingSnapshot?.points ?? [];
  const acceptedPoints = useMemo(
    () => recordingPoints.filter((point) => point.accepted === true),
    [recordingPoints]
  );
  const recordedRoute = useMemo(
    () => acceptedPoints.map((point) => [point.lng, point.lat, point.altitude ?? 0, point.observed_at as never]),
    [acceptedPoints]
  );
  const latestPoint = recordingPoints.at(-1) ?? null;
  const metrics = visibleRecordingSnapshot?.hike.metrics ?? null;
  const isRecording = ACTIVE_LIFECYCLES.includes(recordingState.lifecycle);
  const isPaused = recordingState.lifecycle === "paused" || recordingState.lifecycle === "interrupted";
  const currentDistance = metrics?.distance_m ?? 0;
  const totalElevationGain = metrics?.elevation_gain_m ?? 0;
  const startTime = visibleRecordingSnapshot
    ? Date.parse(visibleRecordingSnapshot.hike.start_time)
    : null;
  const elapsedTime = isRecording && startTime !== null
    ? Math.max(metrics?.elapsed_time_s ?? 0, Math.floor((projectionNow - startTime) / 1000))
    : (metrics?.elapsed_time_s ?? 0);
  const lastUpdateTime = latestPoint ? Date.parse(latestPoint.received_at) : (startTime ?? 0);
  const gpsTelemetry = {
    horizontalAccuracyM: latestPoint?.horizontal_accuracy_m ?? null,
    receivedAt: latestPoint?.received_at ?? null,
  };

  const refreshCanonicalSnapshot = useCallback(async (requestedHikeId?: string) => {
    const scope = ownerScopeRef.current;
    const scopedActiveHike = activeHike.current?.scope === scope ? activeHike.current : null;
    const hikeId = requestedHikeId ?? scopedActiveHike?.hikeId;
    if (!hikeId) return null;
    const repository = await getRecordingRepository();
    const snapshot = await repository?.getHikeSnapshot(hikeId) ?? null;
    const currentActiveHike = activeHike.current;
    const projectionStillCurrent = ownerScopeRef.current === scope
      && currentActiveHike?.scope === scope
      && currentActiveHike.hikeId === hikeId;
    if (!projectionStillCurrent || snapshot?.hike.owner_id !== scope.ownerId) return null;
    setRecordingSnapshot(snapshot);
    return snapshot;
  }, []);

  const drainPendingRecovery = useCallback(() => {
    if (!pendingRecoveryScope.current) return;
    pendingRecoveryScope.current = ownerScopeRef.current;
    setIsRecorderHydrating(true);
    setRecoveryRetryEpoch((current) => current + 1);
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

  const reconcileRecorder = useCallback((): Promise<void> => {
    if (isAuthHydrating) return Promise.resolve();
    const scope = ownerScopeRef.current;
    if (recoveryInFlight.current) {
      if (recoveryScopeInFlight.current !== scope) pendingRecoveryScope.current = scope;
      return recoveryInFlight.current;
    }
    if (lifecycleCommandInFlight.current) {
      pendingRecoveryScope.current = scope;
      setIsRecorderHydrating(true);
      return Promise.resolve();
    }

    if (pendingRecoveryScope.current === scope) pendingRecoveryScope.current = null;
    lifecycleCommandInFlight.current = true;
    recoveryScopeInFlight.current = scope;
    setIsRecorderHydrating(true);
    setReconciledOwnerScope(null);
    const run = (async () => {
      try {
        if (!databaseInitialized.current) {
          await initializeLocalDatabase();
          databaseInitialized.current = true;
          setOperational((current) => ({ ...current, storage: "healthy" }));
          const repository = await getRecordingRepository();
          await repository?.pruneAbandonedDrafts(
            new Date(Date.now() - LOCAL_DRAFT_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString()
          );
          void syncManager.processQueue();
        }

        const repository = await getRecordingRepository();
        if (!repository) throw new Error("Durable recovery is only available in the native app.");
        const result = await recoverDurableRecording({
          location: backgroundLocation,
          repository,
          ownerId: scope.ownerId,
          createId: (prefix) => createLocalId(prefix),
          now: () => new Date().toISOString(),
        });
        if (ownerScopeRef.current !== scope) return;

        if (result.kind === "active") {
          if (result.recording.hike.owner_id !== scope.ownerId) {
            throw new Error("Recorder recovery returned a hike outside the authenticated owner scope.");
          }
          activeHike.current = { scope, hikeId: result.recording.hike.client_hike_id };
          setRecordingSnapshot({ hike: result.recording.hike, points: result.recording.points });
          setTransientLifecycle("draft");
          setRecoveredCompletionId(null);
          setOperational((current) => ({
            ...current,
            gps: result.recording.hike.lifecycle === "paused"
              ? "unknown"
              : (result.interruptionRecovered || result.recording.sequenceGapDetected ? "degraded" : "acquiring"),
            share: "disabled",
            storage: "healthy",
          }));
          return;
        }

        activeHike.current = null;
        setRecordingSnapshot(null);
        if (result.kind === "completed") {
          setRecoveredCompletionId(result.hikeId);
          setTransientLifecycle("completed_local");
        } else if (result.kind === "start_failed") {
          setRecoveredCompletionId(null);
          setTransientLifecycle("start_failed");
        } else {
          setRecoveredCompletionId(null);
          setTransientLifecycle("draft");
        }
        setOperational((current) => ({ ...current, gps: "unknown", share: "disabled" }));
      } catch (error) {
        if (ownerScopeRef.current !== scope) return;
        logger.error("Failed to reconcile durable local hike", error);
        setRecoveredCompletionId(null);
        const fallback = error instanceof RecordingRecoveryCoordinatorError
          ? error.fallbackRecording
          : undefined;
        if (fallback?.hike.owner_id === scope.ownerId) {
          activeHike.current = { scope, hikeId: fallback.hike.client_hike_id };
          setRecordingSnapshot({ hike: fallback.hike, points: fallback.points });
          setTransientLifecycle("draft");
        } else {
          activeHike.current = null;
          setRecordingSnapshot(null);
          setTransientLifecycle("draft");
        }
        setOperational((current) => ({
          ...current,
          gps: "unavailable",
          share: "disabled",
          storage: error instanceof RecordingRecoveryCoordinatorError
            && ["query_task", "stop_orphan_task", "stop_paused_task", "restart_task"].includes(error.stage)
            && !error.compensationFailed
            ? current.storage
            : "write_failed",
        }));
      }
    })();
    const tracked = run.finally(() => {
      recoveryInFlight.current = null;
      recoveryScopeInFlight.current = null;
      lifecycleCommandInFlight.current = false;

      const currentScope = ownerScopeRef.current;
      const queuedScope = pendingRecoveryScope.current;
      if (queuedScope !== null || currentScope !== scope) {
        pendingRecoveryScope.current = currentScope;
        setIsRecorderHydrating(true);
        setRecoveryRetryEpoch((current) => current + 1);
        return;
      }
      setReconciledOwnerScope(scope);
      setIsRecorderHydrating(false);
      setIsLocked(false);
    });
    recoveryInFlight.current = tracked;
    return tracked;
  }, [isAuthHydrating, ownerScope]);

  useEffect(() => {
    void reconcileRecorder();
  }, [reconcileRecorder, recoveryRetryEpoch]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") void reconcileRecorder();
    });
    return () => subscription.remove();
  }, [reconcileRecorder]);

  const handleNewLocation = useCallback((_coordinate: TrackingCoordinate) => {
    const scope = ownerScopeRef.current;
    if (reconciledOwnerScope !== scope) return;
    setOperational((current) => ({ ...current, gps: "good" }));
    void refreshCanonicalSnapshot().catch((error: unknown) => {
      if (ownerScopeRef.current === scope) {
        logger.error("Failed to refresh the durable recorder projection", error);
        setOperational((current) => ({ ...current, storage: "write_failed" }));
      }
    });
  }, [reconciledOwnerScope, refreshCanonicalSnapshot]);

  useEffect(() => {
    const subscription = backgroundLocation.subscribe(handleNewLocation);
    return () => subscription.remove();
  }, [handleNewLocation]);

  const startRecording = async () => {
    if (recorderHydrating || isRecording || transientLifecycle === "preparing" || lifecycleCommandInFlight.current) {
      return false;
    }
    const commandScope = ownerScopeRef.current;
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
      if (ownerScopeRef.current !== commandScope) {
        pendingRecoveryScope.current = ownerScopeRef.current;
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
        ownerId: commandScope.ownerId,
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
      if (ownerScopeRef.current !== commandScope) {
        pendingRecoveryScope.current = ownerScopeRef.current;
        return false;
      }
      activeHike.current = { scope: commandScope, hikeId: result.hikeId };
      setTransientLifecycle("recording");
      setOperational((current) => ({ ...current, gps: "good", storage: "healthy" }));
      try {
        const snapshot = await refreshCanonicalSnapshot(result.hikeId);
        if (ownerScopeRef.current !== commandScope) {
          pendingRecoveryScope.current = ownerScopeRef.current;
          return false;
        }
        if (!snapshot) throw new Error("Committed recording snapshot was unavailable.");
      } catch (refreshError) {
        if (ownerScopeRef.current !== commandScope) {
          pendingRecoveryScope.current = ownerScopeRef.current;
          return false;
        }
        logger.error("Recording started but its UI projection could not be refreshed", refreshError);
        setOperational((current) => ({ ...current, storage: "write_failed" }));
      }
      if (ownerScopeRef.current !== commandScope) {
        pendingRecoveryScope.current = ownerScopeRef.current;
        return false;
      }
      setIsLocked(false);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      return true;
    } catch (error) {
      if (ownerScopeRef.current !== commandScope) {
        pendingRecoveryScope.current = ownerScopeRef.current;
        return false;
      }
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
      drainPendingRecovery();
    }
  };

  const pauseRecording = async () => {
    if (recorderHydrating || recordingState.lifecycle !== "recording" || lifecycleCommandInFlight.current) return;
    const commandScope = ownerScopeRef.current;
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
      if (ownerScopeRef.current !== commandScope) {
        pendingRecoveryScope.current = ownerScopeRef.current;
        return;
      }
      setRecordingSnapshot((current) => current
        ? { ...current, hike: { ...current.hike, lifecycle: "paused" } }
        : current);
      setOperational((current) => ({ ...current, gps: "unknown" }));

      try {
        const refreshed = await refreshCanonicalSnapshot();
        if (ownerScopeRef.current !== commandScope) {
          pendingRecoveryScope.current = ownerScopeRef.current;
          return;
        }
        if (!refreshed) throw new Error("Committed pause snapshot was unavailable.");
      } catch (refreshError) {
        if (ownerScopeRef.current !== commandScope) {
          pendingRecoveryScope.current = ownerScopeRef.current;
          return;
        }
        logger.error("Pause committed but its UI projection could not be refreshed", refreshError);
        setOperational((current) => ({ ...current, storage: "write_failed" }));
      }
      if (ownerScopeRef.current !== commandScope) {
        pendingRecoveryScope.current = ownerScopeRef.current;
        return;
      }
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch (error) {
      if (ownerScopeRef.current !== commandScope) {
        pendingRecoveryScope.current = ownerScopeRef.current;
        return;
      }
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
      drainPendingRecovery();
    }
  };

  const resumeRecording = async () => {
    const lifecycleFrom = recordingState.lifecycle;
    if (
      recorderHydrating
      || (lifecycleFrom !== "paused" && lifecycleFrom !== "interrupted")
      || lifecycleCommandInFlight.current
    ) return;
    const commandScope = ownerScopeRef.current;
    lifecycleCommandInFlight.current = true;
    try {
      const repository = await getRecordingRepository();
      if (!repository) throw new Error("Durable recording is only available in the native app.");
      await resumeDurableRecording({
        location: backgroundLocation,
        repository,
        createId: (prefix) => createLocalId(prefix),
        now: () => new Date().toISOString(),
      }, lifecycleFrom);
      if (ownerScopeRef.current !== commandScope) {
        pendingRecoveryScope.current = ownerScopeRef.current;
        return;
      }
      setRecordingSnapshot((current) => current
        ? { ...current, hike: { ...current.hike, lifecycle: "recording" } }
        : current);
      setOperational((current) => ({ ...current, gps: "good" }));

      try {
        const refreshed = await refreshCanonicalSnapshot();
        if (ownerScopeRef.current !== commandScope) {
          pendingRecoveryScope.current = ownerScopeRef.current;
          return;
        }
        if (!refreshed) throw new Error("Committed resume snapshot was unavailable.");
      } catch (refreshError) {
        if (ownerScopeRef.current !== commandScope) {
          pendingRecoveryScope.current = ownerScopeRef.current;
          return;
        }
        logger.error("Resume committed but its UI projection could not be refreshed", refreshError);
        setOperational((current) => ({ ...current, storage: "write_failed" }));
      }
      if (ownerScopeRef.current !== commandScope) {
        pendingRecoveryScope.current = ownerScopeRef.current;
        return;
      }
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch (error) {
      if (ownerScopeRef.current !== commandScope) {
        pendingRecoveryScope.current = ownerScopeRef.current;
        return;
      }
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
      drainPendingRecovery();
    }
  };

  const finishRecording = async () => {
    if (recorderHydrating || !isRecording || lifecycleCommandInFlight.current) return null;
    const commandScope = ownerScopeRef.current;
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
      if (ownerScopeRef.current !== commandScope) {
        pendingRecoveryScope.current = ownerScopeRef.current;
        return null;
      }
      setRecordingSnapshot((current) => current
        ? { ...current, hike: { ...current.hike, lifecycle: "completed_local" } }
        : current);
      try {
        const snapshot = await refreshCanonicalSnapshot(result.hikeId);
        if (ownerScopeRef.current !== commandScope) {
          pendingRecoveryScope.current = ownerScopeRef.current;
          return null;
        }
        if (!snapshot) throw new Error("Committed completion snapshot was unavailable.");
      } catch (refreshError) {
        if (ownerScopeRef.current !== commandScope) {
          pendingRecoveryScope.current = ownerScopeRef.current;
          return null;
        }
        logger.error("Completion committed but its UI projection could not be refreshed", refreshError);
        setOperational((current) => ({ ...current, storage: "write_failed" }));
      }
      if (ownerScopeRef.current !== commandScope) {
        pendingRecoveryScope.current = ownerScopeRef.current;
        return null;
      }
      activeHike.current = null;
      setRecoveredCompletionId(result.hikeId);
      setTransientLifecycle("completed_local");
      setIsLocked(false);
      setOperational((current) => ({ ...current, gps: "unknown" }));
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      return result;
    } catch (error) {
      if (ownerScopeRef.current !== commandScope) {
        pendingRecoveryScope.current = ownerScopeRef.current;
        return null;
      }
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
      drainPendingRecovery();
    }
  };

  const acknowledgeCompletionReview = async (hikeId: string) => {
    const commandScope = ownerScopeRef.current;
    if (recorderHydrating || !user?.id || commandScope.ownerId !== user.id) return false;
    try {
      const repository = await getRecordingRepository();
      if (!repository) throw new Error("Durable completion review is only available in the native app.");
      if (ownerScopeRef.current !== commandScope) return false;
      const acknowledgement = await repository.acknowledgePendingCompletionReview(
        hikeId,
        commandScope.ownerId
      );
      if (ownerScopeRef.current !== commandScope) return false;
      setRecoveredCompletionId((current) => acknowledgement.status === "superseded"
        ? acknowledgement.hikeId
        : current === hikeId ? null : current);
      return true;
    } catch (error) {
      if (ownerScopeRef.current === commandScope) {
        logger.error("Failed to acknowledge durable completion review", error);
        setOperational((current) => ({ ...current, storage: "write_failed" }));
      }
      return false;
    }
  };

  return (
    <HikeContext.Provider value={{
      isRecorderHydrating: recorderHydrating,
      recoveredCompletionId: visibleRecoveredCompletionId,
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
      acknowledgeCompletionReview,
      lastUpdateTime,
      recordingState,
      gpsTelemetry,
      recordingHike: visibleRecordingSnapshot?.hike ?? null,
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
