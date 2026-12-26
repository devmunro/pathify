import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Alert, AppState } from "react-native";
import * as Haptics from "expo-haptics";
import * as Crypto from "expo-crypto";

import { backgroundLocation, type TrackingCoordinate } from "../platform/location/backgroundLocation";
import { deviceStorage } from "../platform/storage/deviceStorage";
import type { HikeDTO, HikeLifecycle, PointDTO } from "../types/contracts/v1";
import {
  initialRecordingState,
  projectGpsStatus,
  projectRecordingState,
  updateOperationalState as updateOperationalRecordingState,
  type BackgroundTrackingStatus,
  type RecordingGpsTelemetry,
  type RecordingOperationalState,
  type RecordingState,
} from "../types/recordingState";
import { initializeLocalDatabase } from "../utils/database";
import { isValidAccountId, UNAUTHENTICATED_ACCOUNT_ID } from "../utils/accountNamespace";
import { getRecordingRepository } from "../utils/database/recordingDatabase";
import {
  ActiveRecordingRecoveryConflictError,
  ActiveRecordingOperationConflictError,
  InvalidPauseResumeTransitionError,
  LifecycleTransitionConflictError,
  LOCAL_DRAFT_RETENTION_DAYS,
  MissingActiveHikeError,
  MissingActiveRecordingSessionError,
  PendingCompletionReviewConflictError,
  RecordingOperationMismatchError,
  RejectedInitialLocationError,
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
  RecordingLifecycleCompensationConflictError,
  RecordingLifecycleCoordinatorError,
  startDurableRecording,
  startFailureRetainsPreparedIntent,
} from "../utils/recording/recordingLifecycleCoordinator";
import {
  recoverDurableRecording,
  RecordingRecoveryCoordinatorError,
  RecordingRecoveryStateConflictError,
} from "../utils/recording/recordingRecoveryCoordinator";
import {
  applyStorageCapacity,
  classifyStorageCapacity,
  storageHealthAfterSuccessfulWrite,
  type StorageCapacityHealth,
} from "../utils/recording/storageCapacity";
import { syncManager } from "../utils/syncManager";
import { useAuth } from "./AuthContext";

interface HikeContextType {
  isRecorderHydrating: boolean;
  recorderRecoveryIssue: string | null;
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
  pauseRecording: () => Promise<boolean>;
  resumeRecording: () => Promise<boolean>;
  finishRecording: () => Promise<{ hikeId: string } | null>;
  acknowledgeCompletionReview: (hikeId: string) => Promise<boolean>;
  lastUpdateTime: number;
  recordingState: RecordingState;
  gpsTelemetry: RecordingGpsTelemetry;
  hasInterruptionNotice: boolean;
  recordingHike: HikeDTO | null;
  recordingPoints: PointDTO[];
  updateOperationalState: (update: Partial<RecordingOperationalState>) => void;
  reportStartPreflightFailure: (gps: "permission_denied" | "unavailable") => void;
}

const HikeContext = createContext<HikeContextType | undefined>(undefined);
const ACTIVE_LIFECYCLES: readonly HikeLifecycle[] = ["recording", "paused", "interrupted"];
const RECORDER_RECOVERY_ISSUE = "Recorder recovery needs attention. Pathify could not safely reconcile the recorder.";
const STORAGE_CAPACITY_SAMPLE_INTERVAL_MS = 60_000;

type OwnerScope = Readonly<{ ownerId: string; generation: number }>;
type InterruptionNotice = Readonly<{ scope: OwnerScope; hikeId: string }>;
type StorageFailureProvenance = Readonly<{ scope: OwnerScope; hikeId: string | null }>;

function createLocalId(_prefix: string): string {
  return Crypto.randomUUID();
}

function isRecorderDomainError(error: unknown): boolean {
  return error instanceof ActiveRecordingOperationConflictError
    || error instanceof ActiveRecordingRecoveryConflictError
    || error instanceof InvalidPauseResumeTransitionError
    || error instanceof LifecycleTransitionConflictError
    || error instanceof MissingActiveHikeError
    || error instanceof MissingActiveRecordingSessionError
    || error instanceof PendingCompletionReviewConflictError
    || error instanceof RecordingLifecycleCompensationConflictError
    || error instanceof RecordingOperationMismatchError
    || error instanceof RecordingRecoveryStateConflictError
    || error instanceof RejectedInitialLocationError;
}

function isRecorderStateConflict(error: unknown): boolean {
  return isRecorderDomainError(error) && !(error instanceof RejectedInitialLocationError);
}

function lifecycleFailureNeedsRecovery(error: unknown): boolean {
  return error instanceof RecordingLifecycleCoordinatorError
    && (error.compensationFailed || isRecorderStateConflict(error.primaryError));
}

function pauseResumeFailureNeedsRecovery(error: unknown): boolean {
  return error instanceof PauseResumeCoordinatorError
    && (error.compensationFailed || isRecorderStateConflict(error.primaryError));
}

/**
 * React owns only a rebuildable projection and operational signals. The hike,
 * point log, lifecycle, and metrics exposed below all come from SQLite.
 */
export const HikeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isHydrating: isAuthHydrating, user } = useAuth();
  const ownerId = user?.id ?? UNAUTHENTICATED_ACCOUNT_ID;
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
  const [recorderRecoveryIssue, setRecorderRecoveryIssue] = useState<string | null>(null);
  const [reconciledOwnerScope, setReconciledOwnerScope] = useState<OwnerScope | null>(null);
  const [recoveryRetryEpoch, setRecoveryRetryEpoch] = useState(0);
  const [recoveredCompletionId, setRecoveredCompletionId] = useState<string | null>(null);
  const [transientLifecycle, setTransientLifecycle] = useState<HikeLifecycle>(initialState.lifecycle);
  const [operational, setOperational] = useState<RecordingOperationalState>(initialState.operational);
  const [backgroundTracking, setBackgroundTracking] = useState<BackgroundTrackingStatus>("unknown");
  const [interruptionNotice, setInterruptionNotice] = useState<InterruptionNotice | null>(null);
  const [recordingSnapshot, setRecordingSnapshot] = useState<LocalHikeSnapshot | null>(null);
  const [isLocked, setIsLocked] = useState(false);
  const [projectionNow, setProjectionNow] = useState(Date.now());
  const activeHike = useRef<{
    scope: OwnerScope;
    hikeId: string;
    expectsLocationTask: boolean;
    locationEpoch: number;
  } | null>(null);
  const storageFailureProvenance = useRef<StorageFailureProvenance | null>(null);
  const storageCapacityHealth = useRef<StorageCapacityHealth>("unknown");
  const lifecycleCommandInFlight = useRef(false);
  const databaseInitialized = useRef(false);
  const preparedOwnerIds = useRef(new Set<string>());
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
  const visibleRecorderRecoveryIssue = projectionIsCurrent ? recorderRecoveryIssue : null;
  const visibleOperational = projectionIsCurrent ? operational : initialState.operational;
  const visibleBackgroundTracking = projectionIsCurrent ? backgroundTracking : "unknown";
  const hasInterruptionNotice = projectionIsCurrent
    && interruptionNotice?.scope === ownerScope
    && interruptionNotice.hikeId === visibleRecordingSnapshot?.hike.client_hike_id;

  const updateOperationalState = useCallback((update: Partial<RecordingOperationalState>) => {
    if (ownerScopeRef.current !== ownerScope || reconciledOwnerScope !== ownerScope) return;
    if (
      (update.gps === "permission_denied" || update.gps === "unavailable")
      && activeHike.current?.scope === ownerScope
    ) {
      activeHike.current.locationEpoch += 1;
    }
    setOperational((current) => updateOperationalRecordingState(
      { lifecycle: visibleTransientLifecycle, operational: current },
      update
    ).operational);
  }, [ownerScope, reconciledOwnerScope, visibleTransientLifecycle]);

  const reportStartPreflightFailure = useCallback((gps: "permission_denied" | "unavailable") => {
    if (
      ownerScopeRef.current !== ownerScope
      || reconciledOwnerScope !== ownerScope
      || activeHike.current?.scope === ownerScope
      || recorderRecoveryIssue !== null
    ) return;
    setTransientLifecycle("start_failed");
    setOperational((current) => ({ ...current, gps }));
  }, [ownerScope, reconciledOwnerScope, recorderRecoveryIssue]);

  const recordingPoints = visibleRecordingSnapshot?.points ?? [];
  const acceptedPoints = useMemo(
    () => recordingPoints.filter((point) => point.accepted === true),
    [recordingPoints]
  );
  const latestReliablePoint = acceptedPoints.at(-1) ?? null;
  const projectedLifecycle = visibleRecordingSnapshot?.hike.lifecycle ?? visibleTransientLifecycle;
  const projectedOperational = useMemo<RecordingOperationalState>(() => ({
    ...visibleOperational,
    gps: projectGpsStatus(
      visibleOperational.gps,
      projectedLifecycle,
      latestReliablePoint?.received_at ?? null,
      visibleRecordingSnapshot?.hike.start_time ?? null,
      projectionNow
    ),
  }), [
    latestReliablePoint?.received_at,
    projectedLifecycle,
    projectionNow,
    visibleOperational,
    visibleRecordingSnapshot?.hike.start_time,
  ]);
  const recordingState = useMemo<RecordingState>(
    () => projectRecordingState(
      visibleRecordingSnapshot?.hike.lifecycle ?? null,
      visibleTransientLifecycle,
      projectedOperational
    ),
    [projectedOperational, visibleRecordingSnapshot?.hike.lifecycle, visibleTransientLifecycle]
  );
  const recordedRoute = useMemo(
    () => acceptedPoints.map((point) => [point.lng, point.lat, point.altitude ?? 0, point.observed_at as never]),
    [acceptedPoints]
  );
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
  const lastUpdateTime = latestReliablePoint ? Date.parse(latestReliablePoint.received_at) : (startTime ?? 0);
  const gpsTelemetry: RecordingGpsTelemetry = {
    horizontalAccuracyM: latestReliablePoint?.horizontal_accuracy_m ?? null,
    receivedAt: latestReliablePoint?.received_at ?? null,
    backgroundTracking: visibleBackgroundTracking,
  };

  const refreshCanonicalSnapshot = useCallback(async (
    requestedHikeId?: string,
    expectedLocationEpoch?: number
  ) => {
    const scope = ownerScopeRef.current;
    const scopedActiveHike = activeHike.current?.scope === scope ? activeHike.current : null;
    const hikeId = requestedHikeId ?? scopedActiveHike?.hikeId;
    if (!hikeId) return null;
    const repository = await getRecordingRepository();
    const snapshot = await repository?.getOwnedHikeSnapshot(hikeId, scope.ownerId) ?? null;
    const currentActiveHike = activeHike.current;
    const projectionStillCurrent = ownerScopeRef.current === scope
      && currentActiveHike?.scope === scope
      && currentActiveHike.hikeId === hikeId
      && (expectedLocationEpoch === undefined || currentActiveHike.locationEpoch === expectedLocationEpoch);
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

  const refreshStorageCapacity = useCallback(() => {
    const capacity = classifyStorageCapacity(
      deviceStorage.getAvailableBytes(),
      storageCapacityHealth.current
    );
    if (capacity === "unknown") return;
    storageCapacityHealth.current = capacity;
    setOperational((current) => ({
      ...current,
      storage: applyStorageCapacity(current.storage, capacity),
    }));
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
    const interval = setInterval(refreshStorageCapacity, STORAGE_CAPACITY_SAMPLE_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [isRecording, refreshStorageCapacity]);

  useEffect(() => {
    if (!isRecording) return;
    setProjectionNow(Date.now());
    const interval = setInterval(() => setProjectionNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [isRecording]);

  const reconcileRecorder = useCallback((): Promise<void> => {
    if (isAuthHydrating) return Promise.resolve();
    refreshStorageCapacity();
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

    if (!isValidAccountId(scope.ownerId)) {
      pendingRecoveryScope.current = null;
      activeHike.current = null;
      storageFailureProvenance.current = null;
      setRecordingSnapshot(null);
      setTransientLifecycle("draft");
      setRecorderRecoveryIssue(null);
      setRecoveredCompletionId(null);
      setBackgroundTracking("unknown");
      setInterruptionNotice(null);
      setReconciledOwnerScope(scope);
      setIsRecorderHydrating(false);
      setIsLocked(false);
      return Promise.resolve();
    }

    if (pendingRecoveryScope.current === scope) pendingRecoveryScope.current = null;
    lifecycleCommandInFlight.current = true;
    recoveryScopeInFlight.current = scope;
    setIsRecorderHydrating(true);
    setReconciledOwnerScope(null);
    const priorActiveHikeAtRecovery = activeHike.current;
    const run = (async () => {
      try {
        if (!databaseInitialized.current) {
          await initializeLocalDatabase();
          databaseInitialized.current = true;
          setOperational((current) => ({
            ...current,
            storage: storageHealthAfterSuccessfulWrite(current.storage, storageCapacityHealth.current),
          }));
        }

        const repository = await getRecordingRepository();
        if (!repository) throw new Error("Durable recovery is only available in the native app.");
        if (!preparedOwnerIds.current.has(scope.ownerId)) {
          await repository.pruneAbandonedDrafts(
            scope.ownerId,
            new Date(Date.now() - LOCAL_DRAFT_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString()
          );
          preparedOwnerIds.current.add(scope.ownerId);
          if (ownerScopeRef.current !== scope) return;
          void syncManager.processQueue(scope.ownerId).catch((error) => {
            logger.warn("Durable outbox status could not be loaded", error);
          });
        }
        const result = await recoverDurableRecording({
          location: backgroundLocation,
          repository,
          ownerId: scope.ownerId,
          createId: (prefix) => createLocalId(prefix),
          now: () => new Date().toISOString(),
        });
        if (ownerScopeRef.current !== scope) return;
        setRecorderRecoveryIssue(null);

        if (result.kind === "active") {
          if (result.recording.hike.owner_id !== scope.ownerId) {
            throw new RecordingRecoveryStateConflictError(
              "Recorder recovery returned a hike outside the authenticated owner scope."
            );
          }
          const sameActiveHike = priorActiveHikeAtRecovery?.scope === scope
            && priorActiveHikeAtRecovery.hikeId === result.recording.hike.client_hike_id;
          const matchingStorageFailure = storageFailureProvenance.current?.scope === scope
            && (storageFailureProvenance.current.hikeId === null
              || storageFailureProvenance.current.hikeId === result.recording.hike.client_hike_id);
          if (matchingStorageFailure) {
            storageFailureProvenance.current = {
              scope,
              hikeId: result.recording.hike.client_hike_id,
            };
          } else {
            storageFailureProvenance.current = null;
          }
          activeHike.current = {
            scope,
            hikeId: result.recording.hike.client_hike_id,
            expectsLocationTask: result.recording.hike.lifecycle === "recording",
            locationEpoch: (priorActiveHikeAtRecovery?.locationEpoch ?? -1) + 1,
          };
          setRecordingSnapshot({ hike: result.recording.hike, points: result.recording.points });
          setTransientLifecycle("draft");
          setRecoveredCompletionId(null);
          setBackgroundTracking((current) => (
            sameActiveHike
          ) ? current : "unknown");
          setInterruptionNotice((current) => (
            result.interruptionRecovered
            || result.recording.sequenceGapDetected
            || result.recording.hasInterruptionHistory
            || (current?.scope === scope && current.hikeId === result.recording.hike.client_hike_id)
          ) ? { scope, hikeId: result.recording.hike.client_hike_id } : null);
          setOperational((current) => ({
            ...current,
            gps: result.recording.hike.lifecycle === "paused"
              ? "unknown"
              : (result.interruptionRecovered || result.recording.sequenceGapDetected ? "degraded" : "acquiring"),
            share: "disabled",
            storage: matchingStorageFailure
              ? "write_failed"
              : storageHealthAfterSuccessfulWrite(current.storage, storageCapacityHealth.current),
          }));
          return;
        }

        activeHike.current = null;
        storageFailureProvenance.current = null;
        setRecordingSnapshot(null);
        setBackgroundTracking("unknown");
        setInterruptionNotice(null);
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
        setOperational((current) => ({
          ...current,
          gps: "unknown",
          share: "disabled",
          storage: storageHealthAfterSuccessfulWrite(current.storage, storageCapacityHealth.current),
        }));
      } catch (error) {
        if (ownerScopeRef.current !== scope) return;
        logger.error("Failed to reconcile durable local hike", error);
        setRecorderRecoveryIssue(RECORDER_RECOVERY_ISSUE);
        setRecoveredCompletionId(null);
        const fallback = error instanceof RecordingRecoveryCoordinatorError
          ? error.fallbackRecording
          : undefined;
        const priorStorageFailureMatches = storageFailureProvenance.current?.scope === scope
          && (storageFailureProvenance.current.hikeId === null
            || (priorActiveHikeAtRecovery?.scope === scope
              && storageFailureProvenance.current.hikeId === priorActiveHikeAtRecovery.hikeId));
        const recoveryError = error instanceof RecordingRecoveryCoordinatorError ? error : null;
        const primarySource = recoveryError?.primarySource ?? (recoveryError
          && ["query_task", "stop_orphan_task", "stop_paused_task", "restart_task"]
            .includes(recoveryError.stage)
          ? "native"
          : "durable");
        const compensationSource = recoveryError?.compensationSource
          ?? (recoveryError?.compensationFailed ? primarySource : undefined);
        const primaryStorageFailure = primarySource === "durable"
          && !isRecorderDomainError(recoveryError?.primaryError ?? error);
        const compensationStorageFailure = compensationSource === "durable"
          && !isRecorderDomainError(recoveryError?.compensationError);
        const recoveryStorageFailure = primaryStorageFailure || compensationStorageFailure;
        const recoveryNativeFailure = primarySource === "native" || compensationSource === "native";
        if (recoveryStorageFailure) {
          storageFailureProvenance.current = {
            scope,
            hikeId: fallback?.hike.client_hike_id ?? priorActiveHikeAtRecovery?.hikeId ?? null,
          };
        } else if (!priorStorageFailureMatches && storageFailureProvenance.current?.scope === scope) {
          storageFailureProvenance.current = null;
        }
        if (fallback?.hike.owner_id === scope.ownerId) {
          activeHike.current = {
            scope,
            hikeId: fallback.hike.client_hike_id,
            expectsLocationTask: fallback.hike.lifecycle === "recording",
            locationEpoch: (priorActiveHikeAtRecovery?.locationEpoch ?? -1) + 1,
          };
          setRecordingSnapshot({ hike: fallback.hike, points: fallback.points });
          setTransientLifecycle("draft");
          setBackgroundTracking("unknown");
          setInterruptionNotice(fallback.hike.lifecycle === "interrupted"
            ? { scope, hikeId: fallback.hike.client_hike_id }
            : null);
        } else {
          activeHike.current = null;
          setRecordingSnapshot(null);
          setTransientLifecycle("draft");
          setBackgroundTracking("unknown");
          setInterruptionNotice(null);
        }
        setOperational((current) => ({
          ...current,
          gps: recoveryNativeFailure
            ? "unavailable"
            : fallback?.hike.lifecycle === "paused" ? "unknown" : current.gps,
          share: "disabled",
          storage: recoveryStorageFailure
            ? recoveryError?.stage === "load_checkpoint" ? "unavailable" : "write_failed"
            : priorStorageFailureMatches
              ? "write_failed"
              : storageHealthAfterSuccessfulWrite(current.storage, storageCapacityHealth.current),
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
  }, [isAuthHydrating, ownerScope, refreshStorageCapacity]);

  useEffect(() => {
    void reconcileRecorder();
  }, [reconcileRecorder, recoveryRetryEpoch]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") void reconcileRecorder();
    });
    return () => subscription.remove();
  }, [reconcileRecorder]);

  useEffect(() => {
    const subscription = backgroundLocation.subscribeOperational((event) => {
      const scope = ownerScopeRef.current;
      if (reconciledOwnerScope !== scope) return;
      const scopedActiveHike = activeHike.current;
      if (scopedActiveHike?.scope !== scope) return;
      if (event.type === "location_task_failed") {
        if (!scopedActiveHike.expectsLocationTask) return;
        scopedActiveHike.locationEpoch += 1;
        setOperational((current) => ({ ...current, gps: "unavailable" }));
        return;
      }
      if (event.type === "storage_write_failed") {
        // A failure before SQLite can read the active session has no identity,
        // but still proves device-level storage is unavailable to the currently
        // projected recorder. Identity-bearing failures remain hike-scoped.
        if (event.hikeId !== null && scopedActiveHike.hikeId !== event.hikeId) return;
        storageFailureProvenance.current = { scope, hikeId: scopedActiveHike.hikeId };
        setOperational((current) => ({ ...current, storage: "write_failed" }));
        return;
      }
      if (scopedActiveHike.hikeId !== event.hikeId) return;
      const eventLocationEpoch = scopedActiveHike.locationEpoch;

      if (
        storageFailureProvenance.current?.scope === scope
        && (storageFailureProvenance.current.hikeId === null
          || storageFailureProvenance.current.hikeId === event.hikeId)
      ) {
        storageFailureProvenance.current = null;
      }
      setOperational((current) => ({
        ...current,
        storage: storageHealthAfterSuccessfulWrite(current.storage, storageCapacityHealth.current),
      }));
      void refreshCanonicalSnapshot(undefined, eventLocationEpoch)
        .then((snapshot) => {
          const currentActiveHike = activeHike.current;
          if (
            ownerScopeRef.current !== scope
            || currentActiveHike?.scope !== scope
            || currentActiveHike.hikeId !== event.hikeId
            || !currentActiveHike.expectsLocationTask
            || currentActiveHike.locationEpoch !== eventLocationEpoch
            || !snapshot
          ) return;
          if (event.acceptedCount > 0) {
            setOperational((current) => ({ ...current, gps: "good" }));
          }
        })
        .catch((error: unknown) => {
          const currentActiveHike = activeHike.current;
          if (
            ownerScopeRef.current === scope
            && currentActiveHike?.scope === scope
            && currentActiveHike.hikeId === event.hikeId
            && currentActiveHike.expectsLocationTask
            && currentActiveHike.locationEpoch === eventLocationEpoch
          ) {
            logger.error("Failed to refresh a persisted location batch", error);
          }
        });
    });
    return () => subscription.remove();
  }, [reconciledOwnerScope, refreshCanonicalSnapshot]);

  const storageCritical = recordingState.operational.storage === "write_failed"
    || recordingState.operational.storage === "unavailable";
  const previousStorageCritical = useRef(false);
  useEffect(() => {
    if (storageCritical && !previousStorageCritical.current) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    }
    previousStorageCritical.current = storageCritical;
  }, [storageCritical]);

  const startRecording = async () => {
    if (
      recorderHydrating
      || recorderRecoveryIssue !== null
      || isRecording
      || transientLifecycle === "preparing"
      || lifecycleCommandInFlight.current
    ) {
      return false;
    }
    const commandScope = ownerScopeRef.current;
    lifecycleCommandInFlight.current = true;
    try {
      setRecordingSnapshot(null);
      setTransientLifecycle("preparing");
      setBackgroundTracking("unknown");
      setInterruptionNotice(null);
      setOperational((current) => ({ ...current, gps: "acquiring" }));
      refreshStorageCapacity();
      if (!user?.id) {
        setTransientLifecycle("start_failed");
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
        setBackgroundTracking("unknown");
        setOperational((current) => ({ ...current, gps: "permission_denied" }));
        setTransientLifecycle("start_failed");
        Alert.alert("Permission Required", "Pathify needs location access to record your journey.");
        return false;
      }

      if (!permissions.servicesEnabled) {
        setBackgroundTracking("unknown");
        setOperational((current) => ({ ...current, gps: "unavailable" }));
        setTransientLifecycle("start_failed");
        Alert.alert("GPS Required", "Please enable GPS/Location services to start recording.");
        return false;
      }

      if (!permissions.backgroundGranted) {
        setBackgroundTracking("foreground_only");
        Alert.alert(
          "Background Tracking",
          "Pathify needs 'Always' location access to keep recording while the screen is off. Enable it in Settings before relying on background tracking.",
          [{ text: "OK" }]
        );
        logger.warn("Background permission was not granted");
      } else {
        setBackgroundTracking("available");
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
      activeHike.current = {
        scope: commandScope,
        hikeId: result.hikeId,
        expectsLocationTask: true,
        locationEpoch: 0,
      };
      storageFailureProvenance.current = null;
      setTransientLifecycle("recording");
      setOperational((current) => ({
        ...current,
        gps: "acquiring",
        storage: storageHealthAfterSuccessfulWrite(current.storage, storageCapacityHealth.current),
      }));
      try {
        const snapshot = await refreshCanonicalSnapshot(result.hikeId);
        if (ownerScopeRef.current !== commandScope) {
          pendingRecoveryScope.current = ownerScopeRef.current;
          return false;
        }
        if (!snapshot) throw new Error("Committed recording snapshot was unavailable.");
        if (snapshot.points.some((point) => point.accepted === true)) {
          setOperational((current) => ({ ...current, gps: "good" }));
        }
      } catch (refreshError) {
        if (ownerScopeRef.current !== commandScope) {
          pendingRecoveryScope.current = ownerScopeRef.current;
          return false;
        }
        logger.error("Recording started but its UI projection could not be refreshed", refreshError);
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
      const rejectedInitialFix = error instanceof RecordingLifecycleCoordinatorError
        && error.stage === "prepare"
        && error.primaryError instanceof RejectedInitialLocationError;
      const primaryDomainFailure = error instanceof RecordingLifecycleCoordinatorError
        && isRecorderDomainError(error.primaryError);
      const needsCanonicalRecovery = lifecycleFailureNeedsRecovery(error);
      const storageWriteFailed = !(error instanceof RecordingLifecycleCoordinatorError)
        || (["prepare", "confirm_start"].includes(error.stage) && !primaryDomainFailure)
        || (error instanceof RecordingLifecycleCoordinatorError
          && error.compensationStage === "durable_rollback"
          && !isRecorderDomainError(error.compensationError));
      if (storageWriteFailed) {
        storageFailureProvenance.current = {
          scope: commandScope,
          hikeId: activeHike.current?.scope === commandScope ? activeHike.current.hikeId : null,
        };
      }
      if (needsCanonicalRecovery) {
        pendingRecoveryScope.current = commandScope;
        setReconciledOwnerScope(null);
        setIsRecorderHydrating(true);
      }
      setOperational((current) => ({
        ...current,
        gps: rejectedInitialFix
          ? "degraded"
          : error instanceof RecordingLifecycleCoordinatorError
            && (error.stage === "native_start" || error.compensationStage === "native_restore")
            ? "unavailable"
            : primaryDomainFailure
              ? "unknown"
              : current.gps,
        storage: storageWriteFailed ? "write_failed" : current.storage,
      }));
      setTransientLifecycle(startFailureRetainsPreparedIntent(error) ? "preparing" : "start_failed");
      return false;
    } finally {
      lifecycleCommandInFlight.current = false;
      drainPendingRecovery();
    }
  };

  const pauseRecording = async () => {
    if (recorderHydrating || recordingState.lifecycle !== "recording" || lifecycleCommandInFlight.current) return false;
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
        return false;
      }
      if (activeHike.current?.scope === commandScope) {
        activeHike.current.expectsLocationTask = false;
        activeHike.current.locationEpoch += 1;
      }
      setRecordingSnapshot((current) => current
        ? { ...current, hike: { ...current.hike, lifecycle: "paused" } }
        : current);
      setOperational((current) => ({ ...current, gps: "unknown" }));

      try {
        const refreshed = await refreshCanonicalSnapshot();
        if (ownerScopeRef.current !== commandScope) {
          pendingRecoveryScope.current = ownerScopeRef.current;
          return false;
        }
        if (!refreshed) throw new Error("Committed pause snapshot was unavailable.");
      } catch (refreshError) {
        if (ownerScopeRef.current !== commandScope) {
          pendingRecoveryScope.current = ownerScopeRef.current;
          return false;
        }
        logger.error("Pause committed but its UI projection could not be refreshed", refreshError);
      }
      if (ownerScopeRef.current !== commandScope) {
        pendingRecoveryScope.current = ownerScopeRef.current;
        return false;
      }
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      return true;
    } catch (error) {
      if (ownerScopeRef.current !== commandScope) {
        pendingRecoveryScope.current = ownerScopeRef.current;
        return false;
      }
      logger.error("Failed to pause recording", error);
      const primaryDomainFailure = error instanceof PauseResumeCoordinatorError
        && isRecorderDomainError(error.primaryError);
      const needsCanonicalRecovery = pauseResumeFailureNeedsRecovery(error);
      const storageWriteFailed = !(error instanceof PauseResumeCoordinatorError)
        || (error.stage === "durable" && !primaryDomainFailure);
      if (storageWriteFailed) {
        storageFailureProvenance.current = {
          scope: commandScope,
          hikeId: activeHike.current?.scope === commandScope ? activeHike.current.hikeId : null,
        };
      }
      if (needsCanonicalRecovery) {
        pendingRecoveryScope.current = commandScope;
        setReconciledOwnerScope(null);
        setIsRecorderHydrating(true);
      }
      setOperational((current) => ({
        ...current,
        gps: error instanceof PauseResumeCoordinatorError
          && (error.stage === "native" || error.compensationFailed)
          ? "unavailable"
          : current.gps,
        storage: storageWriteFailed ? "write_failed" : current.storage,
      }));
      return false;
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
    ) return false;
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
        return false;
      }
      if (activeHike.current?.scope === commandScope) {
        activeHike.current.expectsLocationTask = true;
        activeHike.current.locationEpoch += 1;
      }
      setRecordingSnapshot((current) => current
        ? { ...current, hike: { ...current.hike, lifecycle: "recording" } }
        : current);
      setOperational((current) => ({ ...current, gps: "acquiring" }));
      if (lifecycleFrom === "interrupted" && activeHike.current?.scope === commandScope) {
        setInterruptionNotice({ scope: commandScope, hikeId: activeHike.current.hikeId });
      }

      try {
        const refreshed = await refreshCanonicalSnapshot();
        if (ownerScopeRef.current !== commandScope) {
          pendingRecoveryScope.current = ownerScopeRef.current;
          return false;
        }
        if (!refreshed) throw new Error("Committed resume snapshot was unavailable.");
      } catch (refreshError) {
        if (ownerScopeRef.current !== commandScope) {
          pendingRecoveryScope.current = ownerScopeRef.current;
          return false;
        }
        logger.error("Resume committed but its UI projection could not be refreshed", refreshError);
      }
      if (ownerScopeRef.current !== commandScope) {
        pendingRecoveryScope.current = ownerScopeRef.current;
        return false;
      }
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      return true;
    } catch (error) {
      if (ownerScopeRef.current !== commandScope) {
        pendingRecoveryScope.current = ownerScopeRef.current;
        return false;
      }
      logger.error("Failed to resume recording", error);
      const primaryDomainFailure = error instanceof PauseResumeCoordinatorError
        && isRecorderDomainError(error.primaryError);
      const needsCanonicalRecovery = pauseResumeFailureNeedsRecovery(error);
      const storageWriteFailed = !(error instanceof PauseResumeCoordinatorError)
        || (error.stage === "durable" && !primaryDomainFailure);
      if (storageWriteFailed) {
        storageFailureProvenance.current = {
          scope: commandScope,
          hikeId: activeHike.current?.scope === commandScope ? activeHike.current.hikeId : null,
        };
      }
      if (needsCanonicalRecovery) {
        pendingRecoveryScope.current = commandScope;
        setReconciledOwnerScope(null);
        setIsRecorderHydrating(true);
      }
      setOperational((current) => ({
        ...current,
        gps: error instanceof PauseResumeCoordinatorError
          && (error.stage === "native" || error.compensationFailed)
          ? "unavailable"
          : current.gps,
        storage: storageWriteFailed ? "write_failed" : current.storage,
      }));
      return false;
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
      if (activeHike.current?.scope === commandScope) {
        activeHike.current.expectsLocationTask = false;
        activeHike.current.locationEpoch += 1;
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
      }
      if (ownerScopeRef.current !== commandScope) {
        pendingRecoveryScope.current = ownerScopeRef.current;
        return null;
      }
      activeHike.current = null;
      setRecoveredCompletionId(result.hikeId);
      setTransientLifecycle("completed_local");
      setBackgroundTracking("unknown");
      setInterruptionNotice(null);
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
      const primaryDomainFailure = error instanceof RecordingLifecycleCoordinatorError
        && isRecorderDomainError(error.primaryError);
      const needsCanonicalRecovery = lifecycleFailureNeedsRecovery(error);
      const storageWriteFailed = !(error instanceof RecordingLifecycleCoordinatorError)
        || (["finish_intent", "finalize_finish"].includes(error.stage) && !primaryDomainFailure)
        || (error instanceof RecordingLifecycleCoordinatorError
          && error.compensationStage === "durable_rollback"
          && !isRecorderDomainError(error.compensationError));
      if (storageWriteFailed) {
        storageFailureProvenance.current = {
          scope: commandScope,
          hikeId: activeHike.current?.scope === commandScope ? activeHike.current.hikeId : null,
        };
      }
      if (needsCanonicalRecovery) {
        pendingRecoveryScope.current = commandScope;
        setReconciledOwnerScope(null);
        setIsRecorderHydrating(true);
      }
      setOperational((current) => ({
        ...current,
        gps: error instanceof RecordingLifecycleCoordinatorError
          && (error.stage === "native_stop" || error.compensationStage === "native_restore")
          ? "unavailable"
          : current.gps,
        storage: storageWriteFailed ? "write_failed" : current.storage,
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
        if (!(error instanceof PendingCompletionReviewConflictError)) {
          storageFailureProvenance.current = { scope: commandScope, hikeId };
          setOperational((current) => ({ ...current, storage: "write_failed" }));
        }
      }
      return false;
    }
  };

  return (
    <HikeContext.Provider value={{
      isRecorderHydrating: recorderHydrating,
      recorderRecoveryIssue: visibleRecorderRecoveryIssue,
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
      hasInterruptionNotice,
      recordingHike: visibleRecordingSnapshot?.hike ?? null,
      recordingPoints,
      updateOperationalState,
      reportStartPreflightFailure,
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
