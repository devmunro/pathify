import type { HikeDTO, HikeLifecycle, PointDTO } from "@/types/contracts/v1";
import {
  POINT_VALIDATION_VERSION,
  validateObservedPoint,
  type PointValidationResult,
} from "@/utils/recording/pointValidation";
import {
  accumulateMetricPoint,
  calculateCumulativeMetrics,
  calculateDurationMetrics,
  DISTANCE_ALGORITHM_VERSION,
  ELEVATION_ALGORITHM_VERSION,
  initialMetricAccumulator,
  METRIC_PROCESSOR_VERSION,
  MOVING_TIME_ALGORITHM_VERSION,
  type MetricAccumulator,
  type MetricEvent,
  type MetricPoint,
} from "@/utils/recording/metrics";

export type SqlResult = { changes: number; lastInsertRowId: number };

export type RecordingTransaction = {
  runAsync(sql: string, ...params: unknown[]): Promise<SqlResult>;
  getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null>;
  getAllAsync<T>(sql: string, ...params: unknown[]): Promise<T[]>;
};

export type RecordingDatabase = RecordingTransaction & {
  getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null>;
  getAllAsync<T>(sql: string, ...params: unknown[]): Promise<T[]>;
  withExclusiveTransactionAsync(task: (transaction: RecordingTransaction) => Promise<void>): Promise<void>;
};

export type LocalHikeInsert = {
  clientHikeId: string;
  lifecycle: HikeLifecycle;
  startedAt: string;
  createdAt: string;
  title?: string;
  notes?: string | null;
  ownerId?: string | null;
  routeId?: string | null;
  metadata?: Record<string, unknown>;
};

export type OutboxEntryInsert = {
  id: string;
  hikeId: string;
  entityType: "hike" | "point" | "segment_event" | "summary";
  entityId: string;
  operation: "create" | "update" | "delete";
  payload: Record<string, unknown>;
  createdAt: string;
};

export type OutboxQueueRow = {
  id: string;
  hike_id: string;
  entity_type: string;
  entity_id: string;
  operation: string;
  payload_json: string;
  status: "pending" | "processing" | "failed";
  attempt_count: number;
  next_attempt_at: string | null;
  created_at: string;
  updated_at: string;
};

const ACTIVE_RECORDING_SESSION_KEY = "active_recording_session";
const PENDING_COMPLETION_REVIEW_KEY_PREFIX = "pending_completion_review:";
export const LOCAL_DRAFT_RETENTION_DAYS = 7;
const PRUNABLE_LIFECYCLES: readonly HikeLifecycle[] = ["draft", "preparing", "start_failed", "discarded", "deleted"];

export type ActiveRecordingSession = {
  hikeId: string;
  deviceSessionId: string;
  segmentId: string;
  nextSequence: number;
  lastObservedAt?: string;
  lastObservedPoint?: Pick<ObservedPointInput, "latitude" | "longitude" | "observedAt">;
  lastAcceptedPoint?: Pick<ObservedPointInput, "latitude" | "longitude" | "observedAt">
    & { speedMps?: number | null };
  metricProcessorVersion?: string;
  metricAccumulator?: MetricAccumulator;
  pendingOperation?: PendingRecordingOperation;
};

export type PendingRecordingOperation =
  | {
      id: string;
      type: "start";
      eventId: string;
      requestedAt: string;
    }
  | {
      id: string;
      type: "finish";
      eventId: string;
      requestedAt: string;
      priorLifecycle: "recording" | "paused" | "interrupted";
    };

export type ObservedPointInput = {
  latitude: number;
  longitude: number;
  altitudeM: number | null;
  observedAt: string;
  receivedAt: string;
  horizontalAccuracyM: number | null;
  verticalAccuracyM: number | null;
  speedMps: number | null;
  headingDegrees: number | null;
  providerTimestampRaw?: string | null;
  normalizationError?: "invalid_timestamp" | null;
};

export type PersistedObservedPoint = ObservedPointInput & {
  hikeId: string;
  deviceSessionId: string;
  segmentId: string;
  sequence: number;
  accepted: boolean;
  rejectionReason: string | null;
  processingVersion: string;
};

export type SegmentTransitionInput = {
  id: string;
  eventType: "recording_started" | "paused" | "resumed" | "completed" | "interrupted";
  lifecycleFrom: HikeLifecycle | null;
  lifecycleTo: HikeLifecycle;
  occurredAt: string;
  recordedAt: string;
  nextSegmentId?: string;
  metadata?: Record<string, unknown>;
};

export type PauseResumeTransitionInput =
  | (SegmentTransitionInput & {
      eventType: "paused";
      lifecycleFrom: "recording";
      lifecycleTo: "paused";
      nextSegmentId?: never;
    })
  | (SegmentTransitionInput & {
      eventType: "resumed";
      lifecycleFrom: "paused" | "interrupted";
      lifecycleTo: "recording";
      nextSegmentId: string;
    });

export type PauseResumeTransitionResult = "applied" | "already_applied";

export type PrepareRecordingStartInput = {
  operationId: string;
  startEventId: string;
  hike: Omit<LocalHikeInsert, "lifecycle" | "ownerId"> & { ownerId: string };
  deviceSessionId: string;
  segmentId: string;
  seed: ObservedPointInput;
};

export type ConfirmRecordingStartInput = {
  hikeId: string;
  operationId: string;
  occurredAt: string;
  recordedAt: string;
};

export type BeginRecordingFinishInput = {
  operationId: string;
  finishEventId: string;
  requestedAt: string;
};

export type RecordingFinishIntent = {
  hikeId: string;
  operationId: string;
  priorLifecycle: "recording" | "paused" | "interrupted";
};

export type FinalizeRecordingFinishInput = RecordingFinishIntent & {
  occurredAt: string;
  recordedAt: string;
};

type PendingCompletionReview = {
  hikeId: string;
  ownerId: string;
  completedAt: string;
};

export type CompletionReviewAcknowledgement =
  | { status: "acknowledged" }
  | { status: "already_absent" }
  | { status: "superseded"; hikeId: string };

type LocalHikeRow = {
  client_hike_id: string;
  server_hike_id: string | null;
  owner_id: string | null;
  route_id: string | null;
  lifecycle: HikeLifecycle;
  title: string;
  notes: string | null;
  started_at: string;
  finished_at: string | null;
  latest_sequence: number;
  created_at: string;
  updated_at: string;
};

type LocalPointRow = {
  id: number;
  hike_id: string;
  device_session_id: string;
  sequence: number;
  segment_id: string;
  latitude: number;
  longitude: number;
  altitude_m: number | null;
  observed_at: string;
  received_at: string;
  horizontal_accuracy_m: number | null;
  vertical_accuracy_m: number | null;
  speed_m_s: number | null;
  heading_degrees: number | null;
  accepted: number | null;
  rejection_reason: string | null;
  processing_version: string | null;
};

type LocalSegmentEventRow = Pick<MetricEvent, "eventType" | "occurredAt"> & {
  event_order?: number;
  segment_id?: string;
  event_type: MetricEvent["eventType"];
  occurred_at: string;
  metadata_json?: string;
};

type LocalSummaryRow = {
  distance_m: number;
  elapsed_time_s: number;
  moving_time_s: number;
  paused_time_s: number;
  elevation_gain_m: number;
  elevation_loss_m: number;
  highest_altitude_m: number | null;
  lowest_altitude_m: number | null;
  point_count: number;
  metric_state: "provisional" | "canonical";
  metric_version_json: string | null;
  updated_at: string;
};

export type LocalHikeSnapshot = {
  hike: HikeDTO;
  points: PointDTO[];
};

export type RecoveredRecording = LocalHikeSnapshot & {
  session: ActiveRecordingSession;
  lastReceivedAt: string | null;
  lastLifecycleEventAt: string | null;
  recordingIntervalStartedAt: string | null;
  lastCurrentSegmentReceivedAt: string | null;
  sequenceGapHighWater: number | null;
  sequenceGapFingerprint: string | null;
  sequenceGapDetected: boolean;
  hasInterruptionHistory: boolean;
};

export type RecordingRecoveryOptions = {
  recoveredAt?: string;
  fallbackDeviceSessionId?: string;
  fallbackSegmentId?: string;
  ownerId?: string;
};

export class MissingActiveRecordingSessionError extends Error {
  constructor() {
    super("A delivered location batch has no active recording session.");
    this.name = "MissingActiveRecordingSessionError";
  }
}

export class MissingActiveHikeError extends Error {
  constructor(hikeId: string) {
    super(`The active recording session references missing hike ${hikeId}.`);
    this.name = "MissingActiveHikeError";
  }
}

export class PendingCompletionReviewConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PendingCompletionReviewConflictError";
  }
}

export class LifecycleTransitionConflictError extends Error {
  constructor(
    public readonly expected: HikeLifecycle,
    public readonly actual: HikeLifecycle
  ) {
    super(`Expected active hike lifecycle ${expected}, but found ${actual}.`);
    this.name = "LifecycleTransitionConflictError";
  }
}

export class InvalidPauseResumeTransitionError extends Error {
  constructor() {
    super("Pause/resume transitions must use a canonical lifecycle pair and a fresh resume segment.");
    this.name = "InvalidPauseResumeTransitionError";
  }
}

export class ActiveRecordingOperationConflictError extends Error {
  constructor(message = "Another durable recorder operation is already active.") {
    super(message);
    this.name = "ActiveRecordingOperationConflictError";
  }
}

export class RecordingOperationMismatchError extends Error {
  constructor(operationId: string) {
    super(`The active recorder operation does not match ${operationId}.`);
    this.name = "RecordingOperationMismatchError";
  }
}

export class RejectedInitialLocationError extends Error {
  constructor(reason: string | null) {
    super(`The initial recording location was rejected${reason ? `: ${reason}` : "."}`);
    this.name = "RejectedInitialLocationError";
  }
}

export class ActiveRecordingRecoveryConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ActiveRecordingRecoveryConflictError";
  }
}

export class ActiveLocationBatchPersistenceError extends Error {
  constructor(
    public readonly hikeId: string,
    public readonly deviceSessionId: string,
    public readonly originalError: unknown
  ) {
    super(originalError instanceof Error ? originalError.message : "Active location batch persistence failed.");
    this.name = "ActiveLocationBatchPersistenceError";
  }
}

export function createLocalPointId(hikeId: string, deviceSessionId: string, sequence: number): string {
  return `${hikeId}:${deviceSessionId}:${sequence}`;
}

/** Persistence boundary for the durable local recorder domain. */
export class RecordingRepository {
  constructor(private readonly database: RecordingDatabase) {}

  /**
   * Creates the Preparing hike, summary, active checkpoint, and verified seed
   * observation in one transaction. No public Recording lifecycle exists yet.
   */
  async prepareRecordingStart(input: PrepareRecordingStartInput): Promise<PersistedObservedPoint> {
    let prepared: PersistedObservedPoint | null = null;
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      if (!isValidLocalOwnerId(input.hike.ownerId)) {
        throw new ActiveRecordingOperationConflictError("A durable recording requires an authenticated owner.");
      }
      if (await this.getActiveSession(transaction)) {
        throw new ActiveRecordingOperationConflictError("An active recording session already exists.");
      }
      const activeHike = await transaction.getFirstAsync<{ client_hike_id: string }>(
        `SELECT client_hike_id FROM hikes
         WHERE lifecycle IN ('preparing', 'recording', 'paused', 'interrupted')
         ORDER BY started_at DESC LIMIT 1`
      );
      if (activeHike) {
        throw new ActiveRecordingOperationConflictError(`Active hike ${activeHike.client_hike_id} has no session.`);
      }

      await transaction.runAsync(
        `INSERT INTO hikes (
          client_hike_id, owner_id, route_id, lifecycle, title, notes, started_at,
          metadata_json, created_at, updated_at
        ) VALUES (?, ?, ?, 'preparing', ?, ?, ?, ?, ?, ?)`,
        input.hike.clientHikeId,
        input.hike.ownerId ?? null,
        input.hike.routeId ?? null,
        input.hike.title ?? "",
        input.hike.notes ?? null,
        input.hike.startedAt,
        JSON.stringify(input.hike.metadata ?? {}),
        input.hike.createdAt,
        input.hike.createdAt
      );
      await transaction.runAsync(
        "INSERT INTO hike_summaries (hike_id, updated_at) VALUES (?, ?)",
        input.hike.clientHikeId,
        input.hike.createdAt
      );

      const session: ActiveRecordingSession = {
        hikeId: input.hike.clientHikeId,
        deviceSessionId: input.deviceSessionId,
        segmentId: input.segmentId,
        nextSequence: 0,
        pendingOperation: {
          id: input.operationId,
          type: "start",
          eventId: input.startEventId,
          requestedAt: input.hike.createdAt,
        },
      };
      const validation = validationForDeliveredPoint(input.seed, session, "recording");
      if (!validation.accepted) throw new RejectedInitialLocationError(validation.rejectionReason);
      const saved: PersistedObservedPoint = {
        ...input.seed,
        hikeId: session.hikeId,
        deviceSessionId: session.deviceSessionId,
        segmentId: session.segmentId,
        sequence: session.nextSequence++,
        accepted: true,
        rejectionReason: null,
        processingVersion: validation.processingVersion,
      };
      await insertObservedPointAndOutbox(transaction, saved);
      updateSessionObservationState(session, saved);
      const accumulator = accumulateMetricPoint(initialMetricAccumulator(), toMetricPointFromPersisted(saved));
      session.metricProcessorVersion = METRIC_PROCESSOR_VERSION;
      session.metricAccumulator = accumulator;
      await transaction.runAsync(
        `UPDATE hike_summaries SET
          distance_m = ?, elevation_gain_m = ?, elevation_loss_m = ?, highest_altitude_m = ?, lowest_altitude_m = ?,
          point_count = ?, metric_state = 'provisional', metric_version_json = ?, updated_at = ?
         WHERE hike_id = ?`,
        accumulator.distanceM,
        accumulator.elevationGainM,
        accumulator.elevationLossM,
        accumulator.highestAltitudeM,
        accumulator.lowestAltitudeM,
        accumulator.pointCount,
        JSON.stringify(metricVersion(saved.receivedAt, saved.sequence)),
        saved.receivedAt,
        saved.hikeId
      );
      await transaction.runAsync(
        "UPDATE hikes SET latest_sequence = ?, updated_at = ? WHERE client_hike_id = ?",
        saved.sequence,
        saved.receivedAt,
        saved.hikeId
      );
      await transaction.runAsync(
        "INSERT INTO local_database_metadata (key, value, updated_at) VALUES (?, ?, ?)",
        ACTIVE_RECORDING_SESSION_KEY,
        JSON.stringify(session),
        saved.receivedAt
      );
      prepared = saved;
    });
    if (!prepared) throw new Error("Recorder start preparation did not produce a seed observation.");
    return prepared;
  }

  /** Publishes Recording only after the coordinator verifies the native task. */
  async confirmPreparedStart(input: ConfirmRecordingStartInput): Promise<string> {
    let hikeId: string | null = null;
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      const session = await this.requireActiveSession(transaction);
      const pending = requirePendingStart(session, input.operationId, input.hikeId);
      const transition = await this.applySegmentTransition(
        transaction,
        session,
        {
          id: pending.eventId,
          eventType: "recording_started",
          lifecycleFrom: "preparing",
          lifecycleTo: "recording",
          occurredAt: input.occurredAt,
          recordedAt: input.recordedAt,
          metadata: { operation_id: pending.id },
        },
        "preparing"
      );
      if (transition !== "applied") {
        throw new RecordingOperationMismatchError(input.operationId);
      }
      delete session.pendingOperation;
      await writeActiveSession(transaction, session, input.recordedAt);
      await transaction.runAsync(
        `INSERT INTO sync_outbox (
          id, hike_id, entity_type, entity_id, operation, payload_json, created_at, updated_at
        ) VALUES (?, ?, 'hike', ?, 'create', ?, ?, ?)`,
        `${session.hikeId}:hike:create`,
        session.hikeId,
        session.hikeId,
        JSON.stringify({ client_hike_id: session.hikeId, lifecycle: "recording" }),
        input.recordedAt,
        input.recordedAt
      );
      hikeId = session.hikeId;
    });
    if (!hikeId) throw new RecordingOperationMismatchError(input.operationId);
    return hikeId;
  }

  /** Marks a prepared start terminal without deleting its audit evidence. */
  async failPreparedStart(hikeId: string, operationId: string, failedAt: string): Promise<boolean> {
    let failed = false;
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      const session = await this.getActiveSession(transaction);
      if (!session || session.hikeId !== hikeId) return;
      requirePendingStart(session, operationId, hikeId);
      const hike = await transaction.getFirstAsync<Pick<LocalHikeRow, "lifecycle">>(
        "SELECT lifecycle FROM hikes WHERE client_hike_id = ?",
        hikeId
      );
      if (!hike) throw new MissingActiveHikeError(hikeId);
      if (hike.lifecycle !== "preparing") {
        throw new LifecycleTransitionConflictError("preparing", hike.lifecycle);
      }
      const update = await transaction.runAsync(
        `UPDATE hikes SET lifecycle = 'start_failed', updated_at = ?
         WHERE client_hike_id = ? AND lifecycle = 'preparing'`,
        failedAt,
        hikeId
      );
      if (update.changes !== 1) throw new LifecycleTransitionConflictError("preparing", hike.lifecycle);
      await transaction.runAsync("DELETE FROM sync_outbox WHERE hike_id = ?", hikeId);
      const removedSession = await transaction.runAsync(
        "DELETE FROM local_database_metadata WHERE key = ?",
        ACTIVE_RECORDING_SESSION_KEY
      );
      if (removedSession.changes !== 1) throw new MissingActiveRecordingSessionError();
      failed = true;
    });
    return failed;
  }

  /** Persists finish intent before the native task is touched. */
  async beginRecordingFinish(input: BeginRecordingFinishInput): Promise<RecordingFinishIntent> {
    let intent: RecordingFinishIntent | null = null;
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      const session = await this.requireActiveSession(transaction);
      if (session.pendingOperation) throw new ActiveRecordingOperationConflictError();
      const hike = await transaction.getFirstAsync<Pick<LocalHikeRow, "lifecycle">>(
        "SELECT lifecycle FROM hikes WHERE client_hike_id = ?",
        session.hikeId
      );
      if (!hike) throw new MissingActiveHikeError(session.hikeId);
      if (!isFinishableLifecycle(hike.lifecycle)) {
        throw new ActiveRecordingOperationConflictError(`Cannot finish a ${hike.lifecycle} hike.`);
      }
      session.pendingOperation = {
        id: input.operationId,
        type: "finish",
        eventId: input.finishEventId,
        requestedAt: input.requestedAt,
        priorLifecycle: hike.lifecycle,
      };
      await writeActiveSession(transaction, session, input.requestedAt);
      intent = { hikeId: session.hikeId, operationId: input.operationId, priorLifecycle: hike.lifecycle };
    });
    if (!intent) throw new RecordingOperationMismatchError(input.operationId);
    return intent;
  }

  async cancelRecordingFinish(intent: RecordingFinishIntent, cancelledAt: string): Promise<boolean> {
    let cancelled = false;
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      const session = await this.getActiveSession(transaction);
      if (!session || session.hikeId !== intent.hikeId) return;
      requirePendingFinish(session, intent);
      delete session.pendingOperation;
      await writeActiveSession(transaction, session, cancelledAt);
      cancelled = true;
    });
    return cancelled;
  }

  /** Commits CompletedLocal, final checkpoint/outbox facts, and session removal together. */
  async finalizeRecordingFinish(input: FinalizeRecordingFinishInput): Promise<string> {
    let hikeId: string | null = null;
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      const session = await this.requireActiveSession(transaction);
      const pending = requirePendingFinish(session, input);
      const ownedHike = await transaction.getFirstAsync<Pick<LocalHikeRow, "owner_id">>(
        "SELECT owner_id FROM hikes WHERE client_hike_id = ?",
        session.hikeId
      );
      if (!ownedHike?.owner_id) {
        throw new PendingCompletionReviewConflictError(
          `Completed hike ${session.hikeId} has no authenticated owner.`
        );
      }
      const transition = await this.applySegmentTransition(
        transaction,
        session,
        {
          id: pending.eventId,
          eventType: "completed",
          lifecycleFrom: pending.priorLifecycle,
          lifecycleTo: "completed_local",
          occurredAt: input.occurredAt,
          recordedAt: input.recordedAt,
          metadata: { operation_id: pending.id },
        },
        pending.priorLifecycle
      );
      if (transition !== "applied") throw new RecordingOperationMismatchError(input.operationId);

      const accumulator = session.metricProcessorVersion === METRIC_PROCESSOR_VERSION
        && session.metricAccumulator
        ? session.metricAccumulator
        : await rebuildMetricAccumulator(transaction, session.hikeId);
      const updatedSummary = await transaction.runAsync(
        `UPDATE hike_summaries
         SET distance_m = ?, elevation_gain_m = ?, elevation_loss_m = ?,
           highest_altitude_m = ?, lowest_altitude_m = ?, point_count = ?,
           metric_state = 'provisional', metric_version_json = ?, updated_at = ?
         WHERE hike_id = ?`,
        accumulator.distanceM,
        accumulator.elevationGainM,
        accumulator.elevationLossM,
        accumulator.highestAltitudeM,
        accumulator.lowestAltitudeM,
        accumulator.pointCount,
        JSON.stringify(metricVersion(input.recordedAt, accumulator.lastAcceptedSequence)),
        input.recordedAt,
        session.hikeId
      );
      if (updatedSummary.changes !== 1) {
        throw new Error(`Missing local summary for hike ${session.hikeId}.`);
      }
      const summary = await transaction.getFirstAsync<LocalSummaryRow>(
        `SELECT distance_m, elapsed_time_s, moving_time_s, paused_time_s, elevation_gain_m,
          elevation_loss_m, highest_altitude_m, lowest_altitude_m, point_count, metric_state,
          metric_version_json, updated_at FROM hike_summaries WHERE hike_id = ?`,
        session.hikeId
      );
      if (!summary) throw new Error(`Missing local summary for hike ${session.hikeId}.`);
      const { metric_version_json: serializedMetricVersion, ...summaryFields } = summary;
      const metricVersionPayload = serializedMetricVersion
        ? JSON.parse(serializedMetricVersion) as Record<string, unknown>
        : null;
      await transaction.runAsync(
        `INSERT INTO sync_outbox (
          id, hike_id, entity_type, entity_id, operation, payload_json, created_at, updated_at
        ) VALUES (?, ?, 'summary', ?, 'update', ?, ?, ?)`,
        `${session.hikeId}:summary:final`,
        session.hikeId,
        session.hikeId,
        JSON.stringify({ hike_id: session.hikeId, ...summaryFields, metric_version: metricVersionPayload }),
        input.recordedAt,
        input.recordedAt
      );
      await transaction.runAsync(
        `INSERT INTO sync_outbox (
          id, hike_id, entity_type, entity_id, operation, payload_json, created_at, updated_at
        ) VALUES (?, ?, 'hike', ?, 'update', ?, ?, ?)`,
        `${session.hikeId}:hike:complete`,
        session.hikeId,
        session.hikeId,
        JSON.stringify({
          client_hike_id: session.hikeId,
          lifecycle: "completed_local",
          finished_at: input.occurredAt,
        }),
        input.recordedAt,
        input.recordedAt
      );
      const pendingReview: PendingCompletionReview = {
        hikeId: session.hikeId,
        ownerId: ownedHike.owner_id,
        completedAt: input.occurredAt,
      };
      await transaction.runAsync(
        `INSERT INTO local_database_metadata (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        pendingCompletionReviewKey(ownedHike.owner_id),
        JSON.stringify(pendingReview),
        input.recordedAt
      );
      const removedSession = await transaction.runAsync(
        "DELETE FROM local_database_metadata WHERE key = ?",
        ACTIVE_RECORDING_SESSION_KEY
      );
      if (removedSession.changes !== 1) throw new MissingActiveRecordingSessionError();
      hikeId = session.hikeId;
    });
    if (!hikeId) throw new RecordingOperationMismatchError(input.operationId);
    return hikeId;
  }

  async createHike(hike: LocalHikeInsert): Promise<void> {
    await this.database.runAsync(
      `INSERT INTO hikes (
        client_hike_id, owner_id, route_id, lifecycle, title, notes, started_at,
        metadata_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      hike.clientHikeId,
      hike.ownerId ?? null,
      hike.routeId ?? null,
      hike.lifecycle,
      hike.title ?? "",
      hike.notes ?? null,
      hike.startedAt,
      JSON.stringify(hike.metadata ?? {}),
      hike.createdAt,
      hike.createdAt
    );
    await this.database.runAsync(
      `INSERT INTO hike_summaries (hike_id, updated_at) VALUES (?, ?)`,
      hike.clientHikeId,
      hike.createdAt
    );
  }

  async enqueue(entry: OutboxEntryInsert): Promise<void> {
    await this.database.runAsync(
      `INSERT INTO sync_outbox (
        id, hike_id, entity_type, entity_id, operation, payload_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      entry.id,
      entry.hikeId,
      entry.entityType,
      entry.entityId,
      entry.operation,
      JSON.stringify(entry.payload),
      entry.createdAt,
      entry.createdAt
    );
  }

  async getPendingOutboxCount(): Promise<number> {
    const row = await this.database.getFirstAsync<{ count: number }>(
      "SELECT COUNT(*) AS count FROM sync_outbox WHERE status = 'pending'"
    );
    return row?.count ?? 0;
  }

  /** Reads SQLite records through the canonical v1 DTO boundary used by UI. */
  async getHikeSnapshot(hikeId: string, asOf = new Date().toISOString()): Promise<LocalHikeSnapshot | null> {
    return readHikeSnapshot(this.database, hikeId, asOf);
  }

  /** Reads a UI snapshot only when the local record belongs to the authenticated owner. */
  async getOwnedHikeSnapshot(
    hikeId: string,
    ownerId: string,
    asOf = new Date().toISOString()
  ): Promise<LocalHikeSnapshot | null> {
    return readHikeSnapshot(this.database, hikeId, asOf, ownerId);
  }

  /** Returns the crash-safe finish destination for one authenticated owner. */
  async getPendingCompletionReview(ownerId: string): Promise<string | null> {
    let hikeId: string | null = null;
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      const row = await transaction.getFirstAsync<{ value: string }>(
        "SELECT value FROM local_database_metadata WHERE key = ?",
        pendingCompletionReviewKey(ownerId)
      );
      if (!row) return;

      const pending = parsePendingCompletionReview(row.value);
      if (pending.ownerId !== ownerId) {
        throw new PendingCompletionReviewConflictError("Pending completion review owner does not match its scope.");
      }
      const hike = await transaction.getFirstAsync<Pick<LocalHikeRow, "lifecycle" | "owner_id">>(
        `SELECT lifecycle, owner_id FROM hikes
         WHERE client_hike_id = ? AND owner_id = ?`,
        pending.hikeId,
        ownerId
      );
      if (!hike || hike.lifecycle !== "completed_local") {
        throw new PendingCompletionReviewConflictError(
          "Pending completion review does not reference an owned CompletedLocal hike."
        );
      }
      hikeId = pending.hikeId;
    });
    return hikeId;
  }

  /** Acknowledges only the exact owner/hike pointer observed by the caller. */
  async acknowledgePendingCompletionReview(
    hikeId: string,
    ownerId: string
  ): Promise<CompletionReviewAcknowledgement> {
    let result: CompletionReviewAcknowledgement = { status: "already_absent" };
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      const key = pendingCompletionReviewKey(ownerId);
      const row = await transaction.getFirstAsync<{ value: string }>(
        "SELECT value FROM local_database_metadata WHERE key = ?",
        key
      );
      if (!row) return;

      const pending = parsePendingCompletionReview(row.value);
      if (pending.ownerId !== ownerId) {
        throw new PendingCompletionReviewConflictError("Pending completion review owner does not match its scope.");
      }
      if (pending.hikeId !== hikeId) {
        result = { status: "superseded", hikeId: pending.hikeId };
        return;
      }
      const removed = await transaction.runAsync(
        "DELETE FROM local_database_metadata WHERE key = ? AND value = ?",
        key,
        row.value
      );
      if (removed.changes !== 1) {
        throw new PendingCompletionReviewConflictError("Pending completion review changed during acknowledgement.");
      }
      result = { status: "acknowledged" };
    });
    return result;
  }

  /** Rebuilds the durable working checkpoint under the same writer lock used by callbacks. */
  async recoverActiveRecording(options: RecordingRecoveryOptions = {}): Promise<RecoveredRecording | null> {
    const recoveredAt = options.recoveredAt ?? new Date().toISOString();
    let checkpoint: {
      snapshot: LocalHikeSnapshot;
      session: ActiveRecordingSession;
      lastReceivedAt: string | null;
      lastLifecycleEventAt: string | null;
      recordingIntervalStartedAt: string | null;
      lastCurrentSegmentReceivedAt: string | null;
      sequenceGapHighWater: number | null;
      sequenceGapFingerprint: string | null;
      sequenceGapDetected: boolean;
      hasInterruptionHistory: boolean;
    } | null = null;

    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      const ownerClause = options.ownerId === undefined ? "" : " AND owner_id = ?";
      const activeRows = await transaction.getAllAsync<Pick<
        LocalHikeRow,
        "client_hike_id" | "lifecycle" | "latest_sequence" | "updated_at"
      >>(
        `SELECT client_hike_id, lifecycle, latest_sequence, updated_at FROM hikes
         WHERE lifecycle IN ('preparing', 'recording', 'paused', 'interrupted')
         ${ownerClause}
         ORDER BY started_at DESC LIMIT 2`,
        ...(options.ownerId === undefined ? [] : [options.ownerId])
      );
      const currentSession = await this.getActiveSession(transaction);
      if (activeRows.length === 0) {
        if (currentSession) {
          const referencedHike = await transaction.getFirstAsync<Pick<LocalHikeRow, "lifecycle" | "owner_id">>(
            "SELECT lifecycle, owner_id FROM hikes WHERE client_hike_id = ?",
            currentSession.hikeId
          );
          const referencedIsActive = referencedHike
            && ["preparing", "recording", "paused", "interrupted"].includes(referencedHike.lifecycle);
          const belongsToRequestedOwner = options.ownerId === undefined
            || referencedHike?.owner_id === options.ownerId;
          if (!referencedIsActive || belongsToRequestedOwner) {
            const removed = await transaction.runAsync(
              "DELETE FROM local_database_metadata WHERE key = ?",
              ACTIVE_RECORDING_SESSION_KEY
            );
            if (removed.changes !== 1) throw new MissingActiveRecordingSessionError();
          }
        }
        return;
      }
      if (activeRows.length > 1) {
        throw new ActiveRecordingRecoveryConflictError("Multiple durable active hikes require explicit repair.");
      }

      const active = activeRows[0];
      if (currentSession && currentSession.hikeId !== active.client_hike_id) {
        throw new ActiveRecordingRecoveryConflictError(
          `Active session ${currentSession.hikeId} conflicts with durable hike ${active.client_hike_id}.`
        );
      }
      if (active.lifecycle === "preparing" && currentSession?.pendingOperation?.type !== "start") {
        throw new ActiveRecordingRecoveryConflictError("A Preparing hike is missing its pending start operation.");
      }
      if (currentSession?.pendingOperation?.type === "start" && active.lifecycle !== "preparing") {
        throw new ActiveRecordingRecoveryConflictError("A pending start operation no longer references Preparing.");
      }
      if (
        currentSession?.pendingOperation?.type === "finish"
        && currentSession.pendingOperation.priorLifecycle !== active.lifecycle
      ) {
        throw new ActiveRecordingRecoveryConflictError("A pending finish operation has a stale prior lifecycle.");
      }

      const pointRows = await transaction.getAllAsync<LocalPointRow>(
        `SELECT id, hike_id, device_session_id, sequence, segment_id, latitude, longitude, altitude_m,
          observed_at, received_at, horizontal_accuracy_m, vertical_accuracy_m, speed_m_s, heading_degrees,
          accepted, rejection_reason, processing_version
         FROM observed_points WHERE hike_id = ? ORDER BY sequence ASC`,
        active.client_hike_id
      );
      const recoveryEvents = await transaction.getAllAsync<LocalSegmentEventRow>(
        `SELECT rowid AS event_order, segment_id, event_type, occurred_at, metadata_json FROM segment_events
         WHERE hike_id = ? ORDER BY event_order ASC`,
        active.client_hike_id
      );
      const lastPoint = pointRows.at(-1);
      const lastResumedEvent = recoveryEvents
        .filter((event) => event.event_type === "resumed" && event.segment_id)
        .at(-1);
      const lastResumedSegmentId = lastResumedEvent?.segment_id;
      const deviceSessionId = currentSession?.deviceSessionId
        ?? lastPoint?.device_session_id
        ?? options.fallbackDeviceSessionId;
      const latestPointAt = latestValidTimestamp(
        lastPoint ? [lastPoint.observed_at, lastPoint.received_at] : []
      );
      const reconstructedSegmentId = lastResumedSegmentId && lastPoint
        ? Date.parse(latestPointAt ?? "") >= Date.parse(lastResumedEvent?.occurred_at ?? "")
          ? lastPoint.segment_id
          : lastResumedSegmentId
        : (lastResumedSegmentId ?? lastPoint?.segment_id);
      const segmentId = currentSession?.segmentId
        ?? reconstructedSegmentId
        ?? options.fallbackSegmentId;
      if (!deviceSessionId || !segmentId) {
        throw new ActiveRecordingRecoveryConflictError("Recovery cannot invent missing session or segment identity.");
      }
      const durableDeviceSessionIds = new Set(pointRows.map((point) => point.device_session_id));
      if (durableDeviceSessionIds.size > 1 || (
        durableDeviceSessionIds.size === 1
        && !durableDeviceSessionIds.has(deviceSessionId)
      )) {
        throw new ActiveRecordingRecoveryConflictError("Recovery found conflicting device-session namespaces.");
      }

      const lastAcceptedPoint = pointRows.filter((point) => point.accepted === 1).at(-1);
      const lastObservedPoint = pointRows
        .filter((point) => !["invalid_timestamp", "implausible_timestamp"].includes(point.rejection_reason ?? ""))
        .filter((point) => Number.isFinite(Date.parse(point.observed_at)))
        .sort((left, right) => Date.parse(left.observed_at) - Date.parse(right.observed_at))
        .at(-1);
      const persistedNextSequence = (lastPoint?.sequence ?? -1) + 1;
      const durableNextSequence = active.latest_sequence + 1;
      const nextSequence = Math.max(
        currentSession?.nextSequence ?? 0,
        persistedNextSequence,
        durableNextSequence
      );
      const sequenceGapHighWater = calculateSequenceGapHighWater(pointRows, nextSequence - 1);
      const sequenceGapFingerprint = sequenceGapHighWater === null
        ? null
        : createSequenceGapFingerprint(deviceSessionId, sequenceGapHighWater);
      const acknowledgedSequenceGapHighWater = recoveryEvents
        .filter((event, eventIndex) => (
          event.event_type === "interrupted"
          && eventMetadataReason(event) === "durable_sequence_gap"
          && recoveryEvents.some((candidate, candidateIndex) => (
            candidate.event_type === "resumed"
            && eventOrder(candidate, candidateIndex) > eventOrder(event, eventIndex)
          ))
        ))
        .map((event) => eventSequenceGapHighWater(event, deviceSessionId))
        .filter((value): value is number => value !== null)
        .reduce<number | null>((highest, value) => highest === null ? value : Math.max(highest, value), null);
      const sequenceGapDetected = sequenceGapHighWater !== null
        && (acknowledgedSequenceGapHighWater === null || sequenceGapHighWater > acknowledgedSequenceGapHighWater);
      const hasInterruptionHistory = recoveryEvents.some((event) => event.event_type === "interrupted");
      const metricAccumulator = pointRows
        .map(toPointDto)
        .map(toMetricPoint)
        .reduce(accumulateMetricPoint, initialMetricAccumulator());
      const session: ActiveRecordingSession = {
        hikeId: active.client_hike_id,
        deviceSessionId,
        segmentId,
        nextSequence,
        lastObservedAt: lastObservedPoint?.observed_at,
        lastObservedPoint: lastObservedPoint
          ? {
              latitude: lastObservedPoint.latitude,
              longitude: lastObservedPoint.longitude,
              observedAt: lastObservedPoint.observed_at,
            }
          : undefined,
        lastAcceptedPoint: lastAcceptedPoint
          ? {
              latitude: lastAcceptedPoint.latitude,
              longitude: lastAcceptedPoint.longitude,
              observedAt: lastAcceptedPoint.observed_at,
              speedMps: lastAcceptedPoint.speed_m_s,
            }
          : undefined,
        metricProcessorVersion: METRIC_PROCESSOR_VERSION,
        metricAccumulator,
        pendingOperation: currentSession?.pendingOperation,
      };

      const updatedSummary = await transaction.runAsync(
        `UPDATE hike_summaries SET distance_m = ?, elevation_gain_m = ?, elevation_loss_m = ?,
          highest_altitude_m = ?, lowest_altitude_m = ?, point_count = ?, metric_state = 'provisional',
          metric_version_json = ?, updated_at = ? WHERE hike_id = ?`,
        metricAccumulator.distanceM,
        metricAccumulator.elevationGainM,
        metricAccumulator.elevationLossM,
        metricAccumulator.highestAltitudeM,
        metricAccumulator.lowestAltitudeM,
        metricAccumulator.pointCount,
        JSON.stringify(metricVersion(recoveredAt, metricAccumulator.lastAcceptedSequence)),
        recoveredAt,
        active.client_hike_id
      );
      if (updatedSummary.changes !== 1) {
        throw new ActiveRecordingRecoveryConflictError("The active hike has no durable metric checkpoint.");
      }
      if (active.latest_sequence < (lastPoint?.sequence ?? -1)) {
        const repairedHike = await transaction.runAsync(
          "UPDATE hikes SET latest_sequence = ?, updated_at = ? WHERE client_hike_id = ?",
          lastPoint?.sequence ?? -1,
          recoveredAt,
          active.client_hike_id
        );
        if (repairedHike.changes !== 1) throw new MissingActiveHikeError(active.client_hike_id);
      }
      const writtenCheckpoint = await transaction.runAsync(
        `INSERT INTO local_database_metadata (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        ACTIVE_RECORDING_SESSION_KEY,
        JSON.stringify(session),
        recoveredAt
      );
      if (writtenCheckpoint.changes !== 1) throw new MissingActiveRecordingSessionError();
      const snapshot = await readHikeSnapshot(transaction, active.client_hike_id, recoveredAt);
      if (!snapshot) throw new MissingActiveHikeError(active.client_hike_id);
      checkpoint = {
        snapshot,
        session,
        lastReceivedAt: lastPoint?.received_at ?? null,
        lastLifecycleEventAt: latestValidTimestamp(recoveryEvents.map((event) => event.occurred_at)),
        recordingIntervalStartedAt: recoveryEvents
          .filter((event) => ["recording_started", "resumed"].includes(event.event_type))
          .at(-1)?.occurred_at ?? null,
        lastCurrentSegmentReceivedAt: latestValidTimestamp(
          pointRows
            .filter((point) => point.segment_id === segmentId)
            .map((point) => point.received_at)
        ),
        sequenceGapHighWater,
        sequenceGapFingerprint,
        sequenceGapDetected,
        hasInterruptionHistory,
      };
    });

    if (!checkpoint) return null;
    const stableCheckpoint = checkpoint as {
      snapshot: LocalHikeSnapshot;
      session: ActiveRecordingSession;
      lastReceivedAt: string | null;
      lastLifecycleEventAt: string | null;
      recordingIntervalStartedAt: string | null;
      lastCurrentSegmentReceivedAt: string | null;
      sequenceGapHighWater: number | null;
      sequenceGapFingerprint: string | null;
      sequenceGapDetected: boolean;
      hasInterruptionHistory: boolean;
    };
    const { snapshot, ...recoveryFields } = stableCheckpoint;
    return { ...snapshot, ...recoveryFields };
  }

  /** Permanently removes a non-active local draft and all its bounded children. */
  async deleteLocalDraft(hikeId: string): Promise<boolean> {
    let deleted = false;
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      deleted = await this.deletePrunableHike(transaction, hikeId);
    });
    return deleted;
  }

  /** Removes stale local drafts and terminal placeholders after the retention window. */
  async pruneAbandonedDrafts(cutoffAt: string): Promise<number> {
    let deleted = 0;
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      const rows = await transaction.getAllAsync<{ client_hike_id: string }>(
        `SELECT client_hike_id FROM hikes
         WHERE lifecycle IN ('draft', 'preparing', 'start_failed', 'discarded', 'deleted')
           AND updated_at < ?`,
        cutoffAt
      );
      for (const row of rows) {
        if (await this.deletePrunableHike(transaction, row.client_hike_id)) deleted += 1;
      }
    });
    return deleted;
  }

  async activateRecordingSession(session: ActiveRecordingSession, updatedAt: string): Promise<void> {
    await this.database.runAsync(
      `INSERT INTO local_database_metadata (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      ACTIVE_RECORDING_SESSION_KEY,
      JSON.stringify(session),
      updatedAt
    );
  }

  /** Writes a callback batch, its outbox records, and sequence checkpoint atomically. */
  async persistActiveLocationBatch(points: readonly ObservedPointInput[]): Promise<PersistedObservedPoint[]> {
    if (points.length === 0) return [];

    const persisted: PersistedObservedPoint[] = [];
    const attemptedIdentity: {
      current: { hikeId: string; deviceSessionId: string } | null;
    } = { current: null };
    try {
      await this.database.withExclusiveTransactionAsync(async (transaction) => {
        const session = await this.getActiveSession(transaction);
        if (!session) throw new MissingActiveRecordingSessionError();
        attemptedIdentity.current = {
          hikeId: session.hikeId,
          deviceSessionId: session.deviceSessionId,
        };
        const hike = await transaction.getFirstAsync<Pick<LocalHikeRow, "lifecycle">>(
          "SELECT lifecycle FROM hikes WHERE client_hike_id = ?",
          session.hikeId
        );
        if (!hike) throw new MissingActiveHikeError(session.hikeId);
        let metricAccumulator = session.metricProcessorVersion === METRIC_PROCESSOR_VERSION
          && session.metricAccumulator
          ? session.metricAccumulator
          : await rebuildMetricAccumulator(transaction, session.hikeId);

        for (const point of points) {
          const sequence = session.nextSequence++;
          const validation = validationForDeliveredPoint(point, session, hike.lifecycle);
          if (validation.startsNewSegment) {
            session.segmentId = `${session.deviceSessionId}:gap:${sequence}`;
          }
          const saved: PersistedObservedPoint = {
            ...point,
            hikeId: session.hikeId,
            deviceSessionId: session.deviceSessionId,
            segmentId: session.segmentId,
            sequence,
            accepted: validation.accepted,
            rejectionReason: validation.rejectionReason,
            processingVersion: validation.processingVersion,
          };
          metricAccumulator = accumulateMetricPoint(metricAccumulator, toMetricPointFromPersisted(saved));
          await insertObservedPointAndOutbox(transaction, saved);
          persisted.push(saved);
          updateSessionObservationState(session, saved);
        }

        const last = persisted.at(-1);
        if (!last) return;
        session.metricProcessorVersion = METRIC_PROCESSOR_VERSION;
        session.metricAccumulator = metricAccumulator;
        const eventRows = await transaction.getAllAsync<LocalSegmentEventRow>(
          "SELECT event_type, occurred_at FROM segment_events WHERE hike_id = ? ORDER BY occurred_at ASC",
          last.hikeId
        );
        const duration = calculateDurationMetrics(
          eventRows.map((event) => ({ eventType: event.event_type, occurredAt: event.occurred_at })),
          last.receivedAt
        );
        await transaction.runAsync(
          `UPDATE hike_summaries SET
          distance_m = ?, elapsed_time_s = ?, moving_time_s = ?, paused_time_s = ?,
          elevation_gain_m = ?, elevation_loss_m = ?, highest_altitude_m = ?, lowest_altitude_m = ?,
          point_count = ?, metric_state = 'provisional', metric_version_json = ?, updated_at = ?
         WHERE hike_id = ?`,
          metricAccumulator.distanceM,
          duration.elapsedTimeS,
          duration.movingTimeS,
          duration.pausedTimeS,
          metricAccumulator.elevationGainM,
          metricAccumulator.elevationLossM,
          metricAccumulator.highestAltitudeM,
          metricAccumulator.lowestAltitudeM,
          metricAccumulator.pointCount,
          JSON.stringify(metricVersion(last.receivedAt, metricAccumulator.lastAcceptedSequence)),
          last.receivedAt,
          last.hikeId
        );
        await transaction.runAsync(
          "UPDATE hikes SET latest_sequence = ?, updated_at = ? WHERE client_hike_id = ?",
          last.sequence,
          last.receivedAt,
          last.hikeId
        );
        await writeActiveSession(transaction, session, last.receivedAt);
      });
    } catch (error) {
      const identity = attemptedIdentity.current;
      if (identity) {
        throw new ActiveLocationBatchPersistenceError(
          identity.hikeId,
          identity.deviceSessionId,
          error
        );
      }
      throw error;
    }

    return persisted;
  }

  /**
   * Compare-and-sets a pause/resume boundary. Repeated delivery is idempotent
   * once the requested target lifecycle has already committed.
   */
  async recordPauseResumeTransition(
    event: PauseResumeTransitionInput
  ): Promise<PauseResumeTransitionResult> {
    const isPause = event.eventType === "paused"
      && event.lifecycleFrom === "recording"
      && event.lifecycleTo === "paused"
      && event.nextSegmentId === undefined;
    const isResume = event.eventType === "resumed"
      && (event.lifecycleFrom === "paused" || event.lifecycleFrom === "interrupted")
      && event.lifecycleTo === "recording"
      && event.nextSegmentId.length > 0;
    if (!isPause && !isResume) throw new InvalidPauseResumeTransitionError();

    const result = await this.recordSegmentTransition(event, event.lifecycleFrom, true);
    if (result === "missing_session") throw new MissingActiveRecordingSessionError();
    return result;
  }

  /** Records a non-pause lifecycle boundary and its audit facts atomically. */
  async recordActiveSegmentTransition(event: SegmentTransitionInput): Promise<boolean> {
    const expectedLifecycle = event.eventType === "recording_started"
      ? undefined
      : (event.lifecycleFrom ?? undefined);
    return (await this.recordSegmentTransition(event, expectedLifecycle, true)) !== "missing_session";
  }

  private async recordSegmentTransition(
    event: SegmentTransitionInput,
    expectedLifecycle?: HikeLifecycle,
    rejectPendingOperation = false
  ): Promise<PauseResumeTransitionResult | "missing_session"> {
    let result: PauseResumeTransitionResult | "missing_session" = "missing_session";
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      const session = await this.getActiveSession(transaction);
      if (!session) return;
      if (rejectPendingOperation && session.pendingOperation) {
        throw new ActiveRecordingOperationConflictError();
      }
      result = await this.applySegmentTransition(transaction, session, event, expectedLifecycle);
    });
    return result;
  }

  private async applySegmentTransition(
    transaction: RecordingTransaction,
    session: ActiveRecordingSession,
    event: SegmentTransitionInput,
    expectedLifecycle?: HikeLifecycle
  ): Promise<PauseResumeTransitionResult> {
    const segmentId = event.nextSegmentId ?? session.segmentId;
    if (expectedLifecycle) {
      const current = await transaction.getFirstAsync<Pick<LocalHikeRow, "lifecycle">>(
        "SELECT lifecycle FROM hikes WHERE client_hike_id = ?",
        session.hikeId
      );
      if (!current) throw new MissingActiveHikeError(session.hikeId);
      if (current.lifecycle === event.lifecycleTo) return "already_applied";
      if (current.lifecycle !== expectedLifecycle) {
        throw new LifecycleTransitionConflictError(expectedLifecycle, current.lifecycle);
      }
      const update = await transaction.runAsync(
        `UPDATE hikes
         SET lifecycle = ?, finished_at = CASE WHEN ? = 'completed_local' THEN ? ELSE finished_at END, updated_at = ?
         WHERE client_hike_id = ? AND lifecycle = ?`,
        event.lifecycleTo,
        event.lifecycleTo,
        event.occurredAt,
        event.recordedAt,
        session.hikeId,
        expectedLifecycle
      );
      if (update.changes !== 1) {
        throw new LifecycleTransitionConflictError(expectedLifecycle, current.lifecycle);
      }
    } else {
      await transaction.runAsync(
        `UPDATE hikes
         SET lifecycle = ?, finished_at = CASE WHEN ? = 'completed_local' THEN ? ELSE finished_at END, updated_at = ?
         WHERE client_hike_id = ?`,
        event.lifecycleTo,
        event.lifecycleTo,
        event.occurredAt,
        event.recordedAt,
        session.hikeId
      );
    }
    await transaction.runAsync(
      `INSERT INTO segment_events (
        id, hike_id, segment_id, event_type, lifecycle_from, lifecycle_to, occurred_at, recorded_at, metadata_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      event.id,
      session.hikeId,
      segmentId,
      event.eventType,
      event.lifecycleFrom,
      event.lifecycleTo,
      event.occurredAt,
      event.recordedAt,
      JSON.stringify(event.metadata ?? {})
    );
    await transaction.runAsync(
      `INSERT INTO sync_outbox (
        id, hike_id, entity_type, entity_id, operation, payload_json, created_at, updated_at
      ) VALUES (?, ?, 'segment_event', ?, 'create', ?, ?, ?)`,
      `${session.hikeId}:segment-event:${event.id}`,
      session.hikeId,
      event.id,
      JSON.stringify({ ...event, hikeId: session.hikeId, segmentId }),
      event.recordedAt,
      event.recordedAt
    );
    const eventRows = await transaction.getAllAsync<LocalSegmentEventRow>(
      "SELECT event_type, occurred_at FROM segment_events WHERE hike_id = ? ORDER BY occurred_at ASC",
      session.hikeId
    );
    const duration = calculateDurationMetrics(
      eventRows.map((row) => ({ eventType: row.event_type, occurredAt: row.occurred_at })),
      event.occurredAt
    );
    await transaction.runAsync(
      `UPDATE hike_summaries
       SET elapsed_time_s = ?, moving_time_s = ?, paused_time_s = ?, updated_at = ?
       WHERE hike_id = ?`,
      duration.elapsedTimeS,
      duration.movingTimeS,
      duration.pausedTimeS,
      event.recordedAt,
      session.hikeId
    );

    if (event.nextSegmentId) {
      session.segmentId = event.nextSegmentId;
      await writeActiveSession(transaction, session, event.recordedAt);
    }
    return "applied";
  }

  private async requireActiveSession(transaction: Pick<RecordingTransaction, "getFirstAsync">): Promise<ActiveRecordingSession> {
    const session = await this.getActiveSession(transaction);
    if (!session) throw new MissingActiveRecordingSessionError();
    return session;
  }

  private async getActiveSession(transaction: Pick<RecordingTransaction, "getFirstAsync">): Promise<ActiveRecordingSession | null> {
    const row = await transaction.getFirstAsync<{ value: string }>(
      "SELECT value FROM local_database_metadata WHERE key = ?",
      ACTIVE_RECORDING_SESSION_KEY
    );
    if (!row) return null;

    let session: ActiveRecordingSession;
    try {
      session = JSON.parse(row.value) as ActiveRecordingSession;
    } catch (error) {
      throw new ActiveRecordingRecoveryConflictError(`The active recording checkpoint is not valid JSON: ${String(error)}`);
    }
    const validIdentity = typeof session.hikeId === "string" && session.hikeId.trim().length > 0
      && typeof session.deviceSessionId === "string" && session.deviceSessionId.trim().length > 0
      && typeof session.segmentId === "string" && session.segmentId.trim().length > 0
      && Number.isInteger(session.nextSequence) && session.nextSequence >= 0;
    if (!validIdentity || !isValidPendingOperation(session.pendingOperation)) {
      throw new ActiveRecordingRecoveryConflictError("The active recording checkpoint has an invalid runtime shape.");
    }
    return session;
  }

  private async deletePrunableHike(transaction: RecordingTransaction, hikeId: string): Promise<boolean> {
    const hike = await transaction.getFirstAsync<{ lifecycle: HikeLifecycle }>(
      "SELECT lifecycle FROM hikes WHERE client_hike_id = ?",
      hikeId
    );
    if (!hike || !PRUNABLE_LIFECYCLES.includes(hike.lifecycle)) return false;

    const activeSession = await this.getActiveSession(transaction);
    if (activeSession?.hikeId === hikeId) return false;

    await transaction.runAsync("DELETE FROM sync_outbox WHERE hike_id = ?", hikeId);
    await transaction.runAsync("DELETE FROM observed_points WHERE hike_id = ?", hikeId);
    await transaction.runAsync("DELETE FROM segment_events WHERE hike_id = ?", hikeId);
    await transaction.runAsync("DELETE FROM hike_summaries WHERE hike_id = ?", hikeId);
    await transaction.runAsync("DELETE FROM hikes WHERE client_hike_id = ?", hikeId);
    return true;
  }
}

async function readHikeSnapshot(
  source: Pick<RecordingTransaction, "getFirstAsync" | "getAllAsync">,
  hikeId: string,
  asOf: string,
  ownerId?: string
): Promise<LocalHikeSnapshot | null> {
  const ownerClause = ownerId === undefined ? "" : " AND owner_id = ?";
  const hike = await source.getFirstAsync<LocalHikeRow>(
    `SELECT client_hike_id, server_hike_id, owner_id, route_id, lifecycle, title, notes,
      started_at, finished_at, latest_sequence, created_at, updated_at
     FROM hikes WHERE client_hike_id = ?${ownerClause}`,
    hikeId,
    ...(ownerId === undefined ? [] : [ownerId])
  );
  if (!hike) return null;

  const pointRows = await source.getAllAsync<LocalPointRow>(
    `SELECT id, hike_id, device_session_id, sequence, segment_id, latitude, longitude, altitude_m,
      observed_at, received_at, horizontal_accuracy_m, vertical_accuracy_m, speed_m_s, heading_degrees,
      accepted, rejection_reason, processing_version
     FROM observed_points WHERE hike_id = ? ORDER BY sequence ASC`,
    hikeId
  );
  const eventRows = await source.getAllAsync<LocalSegmentEventRow>(
    "SELECT event_type, occurred_at FROM segment_events WHERE hike_id = ? ORDER BY occurred_at ASC",
    hikeId
  );
  const summaryRow = await source.getFirstAsync<LocalSummaryRow>(
    `SELECT distance_m, elapsed_time_s, moving_time_s, paused_time_s, elevation_gain_m,
      elevation_loss_m, highest_altitude_m, lowest_altitude_m, point_count, metric_state,
      metric_version_json, updated_at FROM hike_summaries WHERE hike_id = ?`,
    hikeId
  );
  const points = pointRows.map(toPointDto);
  const metricEvents = eventRows.map((event) => ({ eventType: event.event_type, occurredAt: event.occurred_at }));
  const duration = calculateDurationMetrics(metricEvents, hike.finished_at ?? asOf);
  const acceptedPointCount = points.filter((point) => point.accepted === true).length;
  const lastAcceptedPoint = points.filter((point) => point.accepted).at(-1);
  const useCheckpoint = summaryRow !== null
    && summaryRow.point_count === acceptedPointCount
    && summaryUsesCurrentAlgorithms(summaryRow.metric_version_json, lastAcceptedPoint?.sequence ?? null);
  const calculatedMetrics = useCheckpoint
    ? null
    : calculateCumulativeMetrics(points.map(toMetricPoint), metricEvents, hike.finished_at ?? asOf);
  const distanceM = useCheckpoint ? summaryRow.distance_m : (calculatedMetrics?.distanceM ?? 0);
  const elevationGainM = useCheckpoint ? summaryRow.elevation_gain_m : (calculatedMetrics?.elevationGainM ?? 0);
  const elevationLossM = useCheckpoint ? summaryRow.elevation_loss_m : (calculatedMetrics?.elevationLossM ?? 0);
  const highestAltitudeM = useCheckpoint ? summaryRow.highest_altitude_m : (calculatedMetrics?.highestAltitudeM ?? null);
  const lowestAltitudeM = useCheckpoint ? summaryRow.lowest_altitude_m : (calculatedMetrics?.lowestAltitudeM ?? null);

  return {
    hike: {
      schema_version: 1,
      id: hike.server_hike_id,
      client_hike_id: hike.client_hike_id,
      owner_id: hike.owner_id ?? "local-device",
      route_id: hike.route_id,
      route_version: null,
      title: hike.title,
      notes: hike.notes,
      lifecycle: hike.lifecycle,
      start_time: hike.started_at,
      end_time: hike.finished_at,
      metrics: {
        schema_version: 1,
        state: summaryRow?.metric_state ?? "provisional",
        distance_m: distanceM,
        elapsed_time_s: duration.elapsedTimeS,
        moving_time_s: duration.movingTimeS,
        paused_time_s: duration.pausedTimeS,
        elevation_gain_m: elevationGainM,
        elevation_loss_m: elevationLossM,
        highest_altitude_m: highestAltitudeM,
        lowest_altitude_m: lowestAltitudeM,
        point_count: acceptedPointCount,
        version: {
          distance_algorithm: DISTANCE_ALGORITHM_VERSION,
          elevation_algorithm: ELEVATION_ALGORITHM_VERSION,
          elevation_source: "device",
          moving_time_algorithm: MOVING_TIME_ALGORITHM_VERSION,
          simplification_algorithm: "none-v1",
          calculated_at: asOf,
          point_sequence: lastAcceptedPoint?.sequence ?? null,
        },
      },
      latest_sequence: hike.latest_sequence >= 0 ? hike.latest_sequence : null,
      terrain_tags: [],
      created_at: hike.created_at,
      updated_at: hike.updated_at,
    },
    points,
  };
}

function calculateSequenceGapHighWater(
  pointRows: readonly LocalPointRow[],
  durableHighWater: number
): number | null {
  let expectedSequence = 0;
  let highestMissingSequence: number | null = null;
  for (const point of pointRows) {
    if (point.sequence < expectedSequence) continue;
    if (point.sequence > expectedSequence) highestMissingSequence = point.sequence - 1;
    expectedSequence = point.sequence + 1;
  }
  if (durableHighWater >= expectedSequence) highestMissingSequence = durableHighWater;
  return highestMissingSequence;
}

function latestValidTimestamp(values: readonly string[]): string | null {
  return values.reduce<string | null>((latest, value) => {
    const timestamp = Date.parse(value);
    if (!Number.isFinite(timestamp)) return latest;
    if (latest === null || timestamp > Date.parse(latest)) return value;
    return latest;
  }, null);
}

function eventMetadataReason(event: LocalSegmentEventRow): string | null {
  if (!event.metadata_json) return null;
  try {
    const metadata = JSON.parse(event.metadata_json) as Record<string, unknown>;
    return typeof metadata.reason === "string" ? metadata.reason : null;
  } catch {
    return null;
  }
}

function createSequenceGapFingerprint(deviceSessionId: string, highWater: number): string {
  return `v1:${encodeURIComponent(deviceSessionId)}:${highWater}`;
}

function eventSequenceGapHighWater(
  event: LocalSegmentEventRow,
  expectedDeviceSessionId: string
): number | null {
  if (!event.metadata_json) return null;
  try {
    const metadata = JSON.parse(event.metadata_json) as Record<string, unknown>;
    const highWater = metadata.sequence_gap_high_water;
    const deviceSessionId = metadata.sequence_gap_device_session_id;
    const fingerprint = metadata.sequence_gap_fingerprint;
    if (
      !Number.isInteger(highWater)
      || Number(highWater) < 0
      || deviceSessionId !== expectedDeviceSessionId
      || fingerprint !== createSequenceGapFingerprint(expectedDeviceSessionId, Number(highWater))
    ) return null;
    return Number(highWater);
  } catch {
    return null;
  }
}

function eventOrder(event: LocalSegmentEventRow, fallbackIndex: number): number {
  return Number.isInteger(event.event_order) ? Number(event.event_order) : fallbackIndex;
}

async function insertObservedPointAndOutbox(
  transaction: Pick<RecordingTransaction, "runAsync">,
  saved: PersistedObservedPoint
): Promise<void> {
  await transaction.runAsync(
    `INSERT INTO observed_points (
      hike_id, device_session_id, sequence, segment_id, latitude, longitude, altitude_m, observed_at, received_at,
      horizontal_accuracy_m, vertical_accuracy_m, speed_m_s, heading_degrees, accepted, rejection_reason,
      processing_version, metadata_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    saved.hikeId,
    saved.deviceSessionId,
    saved.sequence,
    saved.segmentId,
    saved.latitude,
    saved.longitude,
    saved.altitudeM,
    saved.observedAt,
    saved.receivedAt,
    saved.horizontalAccuracyM,
    saved.verticalAccuracyM,
    saved.speedMps,
    saved.headingDegrees,
    saved.accepted ? 1 : 0,
    saved.rejectionReason,
    saved.processingVersion,
    JSON.stringify({
      provider_timestamp_raw: saved.providerTimestampRaw ?? null,
      normalization_error: saved.normalizationError ?? null,
    })
  );
  await transaction.runAsync(
    `INSERT INTO sync_outbox (
      id, hike_id, entity_type, entity_id, operation, payload_json, created_at, updated_at
    ) VALUES (?, ?, 'point', ?, 'create', ?, ?, ?)`,
    `${saved.hikeId}:point:${saved.deviceSessionId}:${saved.sequence}`,
    saved.hikeId,
    createLocalPointId(saved.hikeId, saved.deviceSessionId, saved.sequence),
    JSON.stringify(saved),
    saved.receivedAt,
    saved.receivedAt
  );
}

function updateSessionObservationState(
  session: ActiveRecordingSession,
  saved: PersistedObservedPoint
): void {
  if (
    !saved.normalizationError
    && (!session.lastObservedAt || Date.parse(saved.observedAt) > Date.parse(session.lastObservedAt))
  ) {
    session.lastObservedAt = saved.observedAt;
    session.lastObservedPoint = {
      latitude: saved.latitude,
      longitude: saved.longitude,
      observedAt: saved.observedAt,
    };
  }
  if (saved.accepted) {
    session.lastAcceptedPoint = {
      latitude: saved.latitude,
      longitude: saved.longitude,
      observedAt: saved.observedAt,
      speedMps: saved.speedMps,
    };
  }
}

function pendingCompletionReviewKey(ownerId: string): string {
  if (!isValidLocalOwnerId(ownerId)) {
    throw new PendingCompletionReviewConflictError("Pending completion review requires an owner.");
  }
  return `${PENDING_COMPLETION_REVIEW_KEY_PREFIX}${ownerId}`;
}

function isValidLocalOwnerId(ownerId: string): boolean {
  return ownerId.trim().length > 0 && ownerId.trim() === ownerId && ownerId.length <= 512;
}

function parsePendingCompletionReview(value: string): PendingCompletionReview {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value) as unknown;
  } catch (error) {
    throw new PendingCompletionReviewConflictError(
      `Pending completion review is not valid JSON: ${String(error)}`
    );
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new PendingCompletionReviewConflictError("Pending completion review has an invalid runtime shape.");
  }
  const pending = parsed as Partial<PendingCompletionReview>;
  const valid = typeof pending.hikeId === "string"
    && pending.hikeId.trim().length > 0
    && pending.hikeId.trim() === pending.hikeId
    && pending.hikeId.length <= 128
    && typeof pending.ownerId === "string"
    && pending.ownerId.trim().length > 0
    && pending.ownerId.trim() === pending.ownerId
    && pending.ownerId.length <= 512
    && typeof pending.completedAt === "string"
    && Number.isFinite(Date.parse(pending.completedAt));
  if (!valid) {
    throw new PendingCompletionReviewConflictError("Pending completion review has an invalid runtime shape.");
  }
  return pending as PendingCompletionReview;
}

async function writeActiveSession(
  transaction: Pick<RecordingTransaction, "runAsync">,
  session: ActiveRecordingSession,
  updatedAt: string
): Promise<void> {
  const update = await transaction.runAsync(
    "UPDATE local_database_metadata SET value = ?, updated_at = ? WHERE key = ?",
    JSON.stringify(session),
    updatedAt,
    ACTIVE_RECORDING_SESSION_KEY
  );
  if (update.changes !== 1) throw new MissingActiveRecordingSessionError();
}

function requirePendingStart(
  session: ActiveRecordingSession,
  operationId: string,
  hikeId: string
): Extract<PendingRecordingOperation, { type: "start" }> {
  const pending = session.pendingOperation;
  if (session.hikeId !== hikeId || pending?.type !== "start" || pending.id !== operationId) {
    throw new RecordingOperationMismatchError(operationId);
  }
  return pending;
}

function requirePendingFinish(
  session: ActiveRecordingSession,
  intent: RecordingFinishIntent
): Extract<PendingRecordingOperation, { type: "finish" }> {
  const pending = session.pendingOperation;
  if (
    session.hikeId !== intent.hikeId
    || pending?.type !== "finish"
    || pending.id !== intent.operationId
    || pending.priorLifecycle !== intent.priorLifecycle
  ) {
    throw new RecordingOperationMismatchError(intent.operationId);
  }
  return pending;
}

function isFinishableLifecycle(
  lifecycle: HikeLifecycle
): lifecycle is RecordingFinishIntent["priorLifecycle"] {
  return lifecycle === "recording" || lifecycle === "paused" || lifecycle === "interrupted";
}

function isValidPendingOperation(operation: PendingRecordingOperation | undefined): boolean {
  if (operation === undefined) return true;
  const hasIdentity = typeof operation.id === "string" && operation.id.trim().length > 0
    && typeof operation.eventId === "string" && operation.eventId.trim().length > 0
    && typeof operation.requestedAt === "string" && Number.isFinite(Date.parse(operation.requestedAt));
  if (!hasIdentity) return false;
  if (operation.type === "start") return true;
  return operation.type === "finish" && isFinishableLifecycle(operation.priorLifecycle);
}

function validationForDeliveredPoint(
  point: ObservedPointInput,
  session: ActiveRecordingSession,
  lifecycle: HikeLifecycle
): PointValidationResult {
  if (session.pendingOperation?.type === "finish") {
    return {
      accepted: false,
      rejectionReason: "inactive_lifecycle",
      processingVersion: POINT_VALIDATION_VERSION,
    };
  }
  if (point.normalizationError === "invalid_timestamp") {
    return {
      accepted: false,
      rejectionReason: "invalid_timestamp",
      processingVersion: POINT_VALIDATION_VERSION,
    };
  }
  if (lifecycle !== "recording") {
    return {
      accepted: false,
      rejectionReason: "inactive_lifecycle",
      processingVersion: POINT_VALIDATION_VERSION,
    };
  }
  return validateObservedPoint(point, session);
}

function metricVersion(calculatedAt: string, pointSequence: number | null) {
  return {
    distance_algorithm: DISTANCE_ALGORITHM_VERSION,
    elevation_algorithm: ELEVATION_ALGORITHM_VERSION,
    elevation_source: "device",
    moving_time_algorithm: MOVING_TIME_ALGORITHM_VERSION,
    simplification_algorithm: "none-v1",
    calculated_at: calculatedAt,
    point_sequence: pointSequence,
  };
}

function summaryUsesCurrentAlgorithms(
  serializedVersion: string | null,
  pointSequence: number | null
): boolean {
  if (!serializedVersion) return false;
  try {
    const version = JSON.parse(serializedVersion) as Record<string, unknown>;
    return version.distance_algorithm === DISTANCE_ALGORITHM_VERSION
      && version.elevation_algorithm === ELEVATION_ALGORITHM_VERSION
      && version.moving_time_algorithm === MOVING_TIME_ALGORITHM_VERSION
      && version.point_sequence === pointSequence;
  } catch {
    return false;
  }
}

async function rebuildMetricAccumulator(
  transaction: Pick<RecordingTransaction, "getAllAsync">,
  hikeId: string
): Promise<MetricAccumulator> {
  const rows = await transaction.getAllAsync<LocalPointRow>(
    `SELECT id, hike_id, device_session_id, sequence, segment_id, latitude, longitude, altitude_m,
      observed_at, received_at, horizontal_accuracy_m, vertical_accuracy_m, speed_m_s, heading_degrees,
      accepted, rejection_reason, processing_version
     FROM observed_points WHERE hike_id = ? ORDER BY sequence ASC`,
    hikeId
  );
  return rows
    .map(toPointDto)
    .map(toMetricPoint)
    .reduce(accumulateMetricPoint, initialMetricAccumulator());
}

function toMetricPointFromPersisted(point: PersistedObservedPoint): MetricPoint {
  return {
    sequence: point.sequence,
    segmentId: point.segmentId,
    latitude: point.latitude,
    longitude: point.longitude,
    altitudeM: point.altitudeM,
    verticalAccuracyM: point.verticalAccuracyM,
    accepted: point.accepted,
  };
}

function toPointDto(row: LocalPointRow): PointDTO {
  return {
    schema_version: 1,
    id: createLocalPointId(row.hike_id, row.device_session_id, row.sequence),
    hike_id: row.hike_id,
    device_session_id: row.device_session_id,
    sequence: row.sequence,
    segment_id: row.segment_id,
    lat: row.latitude,
    lng: row.longitude,
    altitude: row.altitude_m,
    observed_at: row.observed_at,
    received_at: row.received_at,
    horizontal_accuracy_m: row.horizontal_accuracy_m,
    vertical_accuracy_m: row.vertical_accuracy_m,
    speed_m_s: row.speed_m_s,
    heading_degrees: row.heading_degrees,
    accepted: row.accepted === null ? null : row.accepted === 1,
    rejection_reason: row.rejection_reason,
    processing_version: row.processing_version,
  };
}

function toMetricPoint(point: PointDTO): MetricPoint {
  return {
    sequence: point.sequence,
    segmentId: point.segment_id,
    latitude: point.lat,
    longitude: point.lng,
    altitudeM: point.altitude,
    verticalAccuracyM: point.vertical_accuracy_m,
    accepted: point.accepted === true,
  };
}
