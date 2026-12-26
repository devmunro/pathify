import type { HikeDTO, HikeLifecycle, PointDTO } from "@/types/contracts/v1";
import { assertValidAccountId, isValidAccountId } from "@/utils/accountNamespace";
import type { CompletionEventV2 } from "@/utils/completionPublication";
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
import {
  OUTBOX_PAYLOAD_VERSION,
  type JsonObject,
  type OutboxCommandV1,
  type RecorderOutboxCommandKind,
} from "./outboxCodec";
import { enqueueOutboxCommand, OutboxConflictError } from "./outboxRepository";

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
  ownerId: string;
  lifecycle: HikeLifecycle;
  startedAt: string;
  createdAt: string;
  title?: string;
  notes?: string | null;
  routeId?: string | null;
  metadata?: Record<string, unknown>;
};

export type OutboxEntryInsert = {
  id: string;
  ownerId: string;
  hikeId: string;
  entityType: "hike" | "point" | "segment_event" | "summary";
  entityId: string;
  operation: "create" | "update" | "delete";
  payload: Record<string, unknown>;
  createdAt: string;
};

export type OutboxQueueRow = {
  id: string;
  owner_id: string;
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

const ACTIVE_RECORDING_SESSION_KEY_PREFIX = "active_recording_session:";
const PENDING_COMPLETION_REVIEW_KEY_PREFIX = "pending_completion_review:";
export const LOCAL_DRAFT_RETENTION_DAYS = 7;
const PRUNABLE_LIFECYCLES: readonly HikeLifecycle[] = ["draft", "preparing", "start_failed", "discarded", "deleted"];

const RECORDER_OWNER_ALIASES = ["ownerId", "owner_id"] as const;
const RECORDER_HIKE_ALIASES = ["hikeId", "hike_id", "client_hike_id"] as const;

function recorderOutboxKind(
  entityType: OutboxEntryInsert["entityType"],
  operation: OutboxEntryInsert["operation"]
): RecorderOutboxCommandKind {
  const identity = `${entityType}:${operation}`;
  switch (identity) {
    case "hike:create": return "recorder_hike_create";
    case "hike:update": return "recorder_hike_update";
    case "point:create": return "recorder_point_create";
    case "segment_event:create": return "recorder_segment_event_create";
    case "summary:update": return "recorder_summary_update";
    default: throw new OutboxConflictError(`Unsupported recorder outbox command: ${identity}.`);
  }
}

function recorderHikeAlias(kind: RecorderOutboxCommandKind): "hikeId" | "hike_id" | "client_hike_id" {
  switch (kind) {
    case "recorder_hike_create":
    case "recorder_hike_update": return "client_hike_id";
    case "recorder_summary_update": return "hike_id";
    case "recorder_point_create":
    case "recorder_segment_event_create": return "hikeId";
  }
}

function recorderCommand(
  kind: RecorderOutboxCommandKind,
  ownerId: string,
  hikeId: string,
  payload: Record<string, unknown>
): OutboxCommandV1 {
  const validatedOwnerId = assertValidAccountId(ownerId);
  for (const alias of RECORDER_OWNER_ALIASES) {
    if (Object.prototype.hasOwnProperty.call(payload, alias) && payload[alias] !== validatedOwnerId) {
      throw new OutboxConflictError(`Recorder payload ${alias} disagrees with its owner.`);
    }
  }
  for (const alias of RECORDER_HIKE_ALIASES) {
    if (Object.prototype.hasOwnProperty.call(payload, alias) && payload[alias] !== hikeId) {
      throw new OutboxConflictError(`Recorder payload ${alias} disagrees with its hike.`);
    }
  }
  const withIdentity = {
    ...payload,
    owner_id: validatedOwnerId,
    [recorderHikeAlias(kind)]: hikeId,
  };
  let body: unknown;
  try {
    body = JSON.parse(JSON.stringify(withIdentity)) as unknown;
  } catch (error) {
    throw new OutboxConflictError(`Recorder payload is not JSON-safe: ${String(error)}`);
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new OutboxConflictError("Recorder payload must be a JSON object.");
  }
  return {
    version: OUTBOX_PAYLOAD_VERSION,
    kind,
    ownerId: validatedOwnerId,
    hikeId,
    body: body as JsonObject,
  };
}

async function enqueueRecorderCommand(
  transaction: RecordingTransaction,
  input: {
    id: string;
    kind: RecorderOutboxCommandKind;
    ownerId: string;
    hikeId: string;
    payload: Record<string, unknown>;
    createdAt: string;
  }
): Promise<void> {
  await enqueueOutboxCommand(transaction, {
    id: input.id,
    idempotencyKey: input.id,
    command: recorderCommand(input.kind, input.ownerId, input.hikeId, input.payload),
    createdAt: input.createdAt,
  });
}

export type ActiveRecordingSession = {
  ownerId: string;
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
  ownerId: string;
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
  owner_id: string;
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

type CompletionSegmentEventRow = {
  id: string;
  segment_id: string;
  event_type: CompletionEventV2["event_type"];
  lifecycle_from: CompletionEventV2["lifecycle_from"];
  lifecycle_to: CompletionEventV2["lifecycle_to"];
  occurred_at: string;
  recorded_at: string;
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
  ownerId: string;
  recoveredAt?: string;
  fallbackDeviceSessionId?: string;
  fallbackSegmentId?: string;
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
    const ownerId = assertValidAccountId(input.hike.ownerId);
    let prepared: PersistedObservedPoint | null = null;
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      if (await this.getSingleActiveSession(transaction)) {
        throw new ActiveRecordingOperationConflictError("An active recording session already exists.");
      }
      const activeHike = await transaction.getFirstAsync<{ found: number }>(
        `SELECT 1 AS found FROM hikes
         WHERE lifecycle IN ('preparing', 'recording', 'paused', 'interrupted')
         LIMIT 1`
      );
      if (activeHike) {
        throw new ActiveRecordingOperationConflictError("An active hike exists without a recoverable session.");
      }

      await transaction.runAsync(
        `INSERT INTO hikes (
          client_hike_id, owner_id, route_id, lifecycle, title, notes, started_at,
          metadata_json, created_at, updated_at
        ) VALUES (?, ?, ?, 'preparing', ?, ?, ?, ?, ?, ?)`,
        input.hike.clientHikeId,
        ownerId,
        input.hike.routeId ?? null,
        input.hike.title ?? "",
        input.hike.notes ?? null,
        input.hike.startedAt,
        JSON.stringify(input.hike.metadata ?? {}),
        input.hike.createdAt,
        input.hike.createdAt
      );
      await transaction.runAsync(
        "INSERT INTO hike_summaries (owner_id, hike_id, updated_at) VALUES (?, ?, ?)",
        ownerId,
        input.hike.clientHikeId,
        input.hike.createdAt
      );

      const session: ActiveRecordingSession = {
        ownerId,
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
        ownerId,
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
         WHERE owner_id = ? AND hike_id = ?`,
        accumulator.distanceM,
        accumulator.elevationGainM,
        accumulator.elevationLossM,
        accumulator.highestAltitudeM,
        accumulator.lowestAltitudeM,
        accumulator.pointCount,
        JSON.stringify(metricVersion(saved.receivedAt, saved.sequence)),
        saved.receivedAt,
        ownerId,
        saved.hikeId
      );
      await transaction.runAsync(
        "UPDATE hikes SET latest_sequence = ?, updated_at = ? WHERE owner_id = ? AND client_hike_id = ?",
        saved.sequence,
        saved.receivedAt,
        ownerId,
        saved.hikeId
      );
      await transaction.runAsync(
        "INSERT INTO local_database_metadata (key, value, updated_at) VALUES (?, ?, ?)",
        activeRecordingSessionKey(ownerId),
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
      const createSource = await transaction.getFirstAsync<Pick<
        LocalHikeRow,
        "route_id" | "title" | "notes" | "started_at"
      >>(
        `SELECT route_id, title, notes, started_at FROM hikes
         WHERE owner_id = ? AND client_hike_id = ?`,
        session.ownerId,
        session.hikeId
      );
      if (!createSource) throw new MissingActiveHikeError(session.hikeId);
      delete session.pendingOperation;
      await writeActiveSession(transaction, session, input.recordedAt);
      await enqueueRecorderCommand(transaction, {
        id: `${session.hikeId}:hike:create`,
        kind: "recorder_hike_create",
        ownerId: session.ownerId,
        hikeId: session.hikeId,
        payload: {
          title: createSource.title.trim() || "Recorded hike",
          description: createSource.notes ?? "",
          start_time: createSource.started_at,
          route_id: createSource.route_id,
          route_version: null,
        },
        createdAt: input.recordedAt,
      });
      hikeId = session.hikeId;
    });
    if (!hikeId) throw new RecordingOperationMismatchError(input.operationId);
    return hikeId;
  }

  /** Marks a prepared start terminal without deleting its audit evidence. */
  async failPreparedStart(hikeId: string, operationId: string, failedAt: string): Promise<boolean> {
    let failed = false;
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      const session = await this.getSingleActiveSession(transaction);
      if (!session || session.hikeId !== hikeId) return;
      await this.requireSessionOwnerMatch(transaction, session);
      requirePendingStart(session, operationId, hikeId);
      const hike = await transaction.getFirstAsync<Pick<LocalHikeRow, "lifecycle">>(
        "SELECT lifecycle FROM hikes WHERE owner_id = ? AND client_hike_id = ?",
        session.ownerId,
        hikeId
      );
      if (!hike) throw new MissingActiveHikeError(hikeId);
      if (hike.lifecycle !== "preparing") {
        throw new LifecycleTransitionConflictError("preparing", hike.lifecycle);
      }
      const update = await transaction.runAsync(
        `UPDATE hikes SET lifecycle = 'start_failed', updated_at = ?
         WHERE owner_id = ? AND client_hike_id = ? AND lifecycle = 'preparing'`,
        failedAt,
        session.ownerId,
        hikeId
      );
      if (update.changes !== 1) throw new LifecycleTransitionConflictError("preparing", hike.lifecycle);
      const claimedCommand = await transaction.getFirstAsync<{ found: number }>(
        `SELECT 1 AS found FROM sync_outbox
         WHERE owner_id = ? AND hike_id = ? AND status = 'processing' LIMIT 1`,
        session.ownerId,
        hikeId
      );
      if (claimedCommand) {
        throw new ActiveRecordingOperationConflictError(
          "A claimed recorder command prevents failed-start cleanup."
        );
      }
      await transaction.runAsync(
        `DELETE FROM sync_point_batch_members
         WHERE owner_id = ? AND batch_id IN (
           SELECT batch_id FROM sync_point_batches WHERE owner_id = ? AND hike_id = ?
         )`,
        session.ownerId,
        session.ownerId,
        hikeId
      );
      await transaction.runAsync(
        "DELETE FROM sync_point_batches WHERE owner_id = ? AND hike_id = ?",
        session.ownerId,
        hikeId
      );
      await transaction.runAsync(
        "DELETE FROM sync_outbox WHERE owner_id = ? AND hike_id = ?",
        session.ownerId,
        hikeId
      );
      const removedSession = await transaction.runAsync(
        "DELETE FROM local_database_metadata WHERE key = ?",
        activeRecordingSessionKey(session.ownerId)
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
        "SELECT lifecycle FROM hikes WHERE owner_id = ? AND client_hike_id = ?",
        session.ownerId,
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
      const session = await this.getSingleActiveSession(transaction);
      if (!session || session.hikeId !== intent.hikeId) return;
      await this.requireSessionOwnerMatch(transaction, session);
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
        "SELECT owner_id FROM hikes WHERE owner_id = ? AND client_hike_id = ?",
        session.ownerId,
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
        : await rebuildMetricAccumulator(transaction, session.ownerId, session.hikeId);
      const updatedSummary = await transaction.runAsync(
        `UPDATE hike_summaries
         SET distance_m = ?, elevation_gain_m = ?, elevation_loss_m = ?,
           highest_altitude_m = ?, lowest_altitude_m = ?, point_count = ?,
           metric_state = 'provisional', metric_version_json = ?, updated_at = ?
         WHERE owner_id = ? AND hike_id = ?`,
        accumulator.distanceM,
        accumulator.elevationGainM,
        accumulator.elevationLossM,
        accumulator.highestAltitudeM,
        accumulator.lowestAltitudeM,
        accumulator.pointCount,
        JSON.stringify(metricVersion(input.recordedAt, accumulator.lastAcceptedSequence)),
        input.recordedAt,
        session.ownerId,
        session.hikeId
      );
      if (updatedSummary.changes !== 1) {
        throw new Error(`Missing local summary for hike ${session.hikeId}.`);
      }
      const summary = await transaction.getFirstAsync<LocalSummaryRow>(
        `SELECT distance_m, elapsed_time_s, moving_time_s, paused_time_s, elevation_gain_m,
          elevation_loss_m, highest_altitude_m, lowest_altitude_m, point_count, metric_state,
          metric_version_json, updated_at FROM hike_summaries WHERE owner_id = ? AND hike_id = ?`,
        session.ownerId,
        session.hikeId
      );
      if (!summary) throw new Error(`Missing local summary for hike ${session.hikeId}.`);
      const { metric_version_json: serializedMetricVersion, ...summaryFields } = summary;
      const metricVersionPayload = serializedMetricVersion
        ? JSON.parse(serializedMetricVersion) as Record<string, unknown>
        : null;
      if (!metricVersionPayload) {
        throw new Error(`Missing provisional metric version for hike ${session.hikeId}.`);
      }
      const publicationHike = await transaction.getFirstAsync<Pick<
        LocalHikeRow,
        "title" | "notes" | "route_id"
      >>(
        `SELECT title, notes, route_id FROM hikes
         WHERE owner_id = ? AND client_hike_id = ?`,
        session.ownerId,
        session.hikeId
      );
      if (!publicationHike) throw new Error(`Missing local hike ${session.hikeId}.`);
      const publicationEventRows = await transaction.getAllAsync<CompletionSegmentEventRow>(
        `SELECT id, segment_id, event_type, lifecycle_from, lifecycle_to, occurred_at, recorded_at
         FROM segment_events
         WHERE owner_id = ? AND hike_id = ?
         ORDER BY occurred_at ASC, recorded_at ASC, rowid ASC`,
        session.ownerId,
        session.hikeId
      );
      const publicationEvents: CompletionEventV2[] = publicationEventRows.map((event, eventOrder) => ({
        event_id: event.id,
        event_order: eventOrder,
        segment_id: event.segment_id,
        event_type: event.event_type,
        lifecycle_from: event.lifecycle_from,
        lifecycle_to: event.lifecycle_to,
        occurred_at: event.occurred_at,
        recorded_at: event.recorded_at,
      }));
      const summaryFactId = `${session.hikeId}:summary:final`;
      await enqueueRecorderCommand(transaction, {
        id: summaryFactId,
        kind: "recorder_summary_update",
        ownerId: session.ownerId,
        hikeId: session.hikeId,
        payload: { ...summaryFields, metric_version: metricVersionPayload },
        createdAt: input.recordedAt,
      });
      await enqueueRecorderCommand(transaction, {
        id: `${session.hikeId}:hike:complete`,
        kind: "recorder_hike_update",
        ownerId: session.ownerId,
        hikeId: session.hikeId,
        payload: {
          finalization_id: input.operationId,
          finalization_version: 2,
          expected_hike_version: 1,
          title: publicationHike.title.trim() || "Recorded hike",
          notes: publicationHike.notes,
          end_time: input.occurredAt,
          final_sequence: session.nextSequence > 0 ? session.nextSequence - 1 : null,
          route_id: publicationHike.route_id,
          route_version: null,
          events: publicationEvents,
          provisional_metrics: {
            schema_version: 1,
            state: "provisional",
            distance_m: summary.distance_m,
            elapsed_time_s: summary.elapsed_time_s,
            moving_time_s: summary.moving_time_s,
            paused_time_s: summary.paused_time_s,
            elevation_gain_m: summary.elevation_gain_m,
            elevation_loss_m: summary.elevation_loss_m,
            highest_altitude_m: summary.highest_altitude_m,
            lowest_altitude_m: summary.lowest_altitude_m,
            point_count: summary.point_count,
            version: metricVersionPayload,
          },
          component_fact_ids: [
            ...publicationEventRows.map((event) => `${session.hikeId}:segment-event:${event.id}`),
            summaryFactId,
          ],
        },
        createdAt: input.recordedAt,
      });
      const pendingReview: PendingCompletionReview = {
        hikeId: session.hikeId,
        ownerId: session.ownerId,
        completedAt: input.occurredAt,
      };
      await transaction.runAsync(
        `INSERT INTO local_database_metadata (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        pendingCompletionReviewKey(session.ownerId),
        JSON.stringify(pendingReview),
        input.recordedAt
      );
      const removedSession = await transaction.runAsync(
        "DELETE FROM local_database_metadata WHERE key = ?",
        activeRecordingSessionKey(session.ownerId)
      );
      if (removedSession.changes !== 1) throw new MissingActiveRecordingSessionError();
      hikeId = session.hikeId;
    });
    if (!hikeId) throw new RecordingOperationMismatchError(input.operationId);
    return hikeId;
  }

  async createHike(hike: LocalHikeInsert): Promise<void> {
    const ownerId = assertValidAccountId(hike.ownerId);
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      await transaction.runAsync(
        `INSERT INTO hikes (
          client_hike_id, owner_id, route_id, lifecycle, title, notes, started_at,
          metadata_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        hike.clientHikeId,
        ownerId,
        hike.routeId ?? null,
        hike.lifecycle,
        hike.title ?? "",
        hike.notes ?? null,
        hike.startedAt,
        JSON.stringify(hike.metadata ?? {}),
        hike.createdAt,
        hike.createdAt
      );
      await transaction.runAsync(
        "INSERT INTO hike_summaries (owner_id, hike_id, updated_at) VALUES (?, ?, ?)",
        ownerId,
        hike.clientHikeId,
        hike.createdAt
      );
    });
  }

  async enqueue(entry: OutboxEntryInsert): Promise<void> {
    const ownerId = assertValidAccountId(entry.ownerId);
    const kind = recorderOutboxKind(entry.entityType, entry.operation);
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      const hike = await transaction.getFirstAsync<{ client_hike_id: string }>(
        "SELECT client_hike_id FROM hikes WHERE owner_id = ? AND client_hike_id = ?",
        ownerId,
        entry.hikeId
      );
      if (!hike) throw new MissingActiveHikeError(entry.hikeId);
      await enqueueRecorderCommand(transaction, {
        id: entry.id,
        kind,
        ownerId,
        hikeId: entry.hikeId,
        payload: entry.payload,
        createdAt: entry.createdAt,
      });
    });
  }

  async getPendingOutboxCount(ownerId: string): Promise<number> {
    const validatedOwnerId = assertValidAccountId(ownerId);
    const row = await this.database.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM sync_outbox
       WHERE owner_id = ? AND status IN ('pending', 'processing', 'failed')`,
      validatedOwnerId
    );
    return row?.count ?? 0;
  }

  /** Reads SQLite records through the canonical v1 DTO boundary used by UI. */
  async getHikeSnapshot(
    hikeId: string,
    ownerId: string,
    asOf = new Date().toISOString()
  ): Promise<LocalHikeSnapshot | null> {
    return readHikeSnapshot(this.database, hikeId, assertValidAccountId(ownerId), asOf);
  }

  /** Reads a UI snapshot only when the local record belongs to the authenticated owner. */
  async getOwnedHikeSnapshot(
    hikeId: string,
    ownerId: string,
    asOf = new Date().toISOString()
  ): Promise<LocalHikeSnapshot | null> {
    return this.getHikeSnapshot(hikeId, ownerId, asOf);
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
  async recoverActiveRecording(options: RecordingRecoveryOptions): Promise<RecoveredRecording | null> {
    const ownerId = assertValidAccountId(options.ownerId);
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
      const activeRows = await transaction.getAllAsync<Pick<
        LocalHikeRow,
        "client_hike_id" | "lifecycle" | "latest_sequence" | "updated_at"
      >>(
        `SELECT client_hike_id, lifecycle, latest_sequence, updated_at FROM hikes
         WHERE owner_id = ?
           AND lifecycle IN ('preparing', 'recording', 'paused', 'interrupted')
         ORDER BY started_at DESC LIMIT 2`,
        ownerId
      );
      const currentSession = await this.getActiveSession(transaction, ownerId);
      const deviceSession = await this.getSingleActiveSession(transaction);
      if (deviceSession && deviceSession.ownerId !== ownerId) {
        throw new ActiveRecordingRecoveryConflictError(
          "The active recording checkpoint conflicts with the current recovery scope."
        );
      }
      if (activeRows.length === 0) {
        const otherOwnerActiveHike = await transaction.getFirstAsync<{ found: number }>(
          `SELECT 1 AS found FROM hikes
           WHERE owner_id <> ?
             AND lifecycle IN ('preparing', 'recording', 'paused', 'interrupted')
           LIMIT 1`,
          ownerId
        );
        if (otherOwnerActiveHike) {
          throw new ActiveRecordingRecoveryConflictError(
            "The active recording checkpoint conflicts with the current recovery scope."
          );
        }
        if (currentSession) {
          const referencedHike = await transaction.getFirstAsync<Pick<LocalHikeRow, "lifecycle" | "owner_id">>(
            "SELECT lifecycle, owner_id FROM hikes WHERE owner_id = ? AND client_hike_id = ?",
            ownerId,
            currentSession.hikeId
          );
          const referencedIsActive = referencedHike
            && ["preparing", "recording", "paused", "interrupted"].includes(referencedHike.lifecycle);
          if (!referencedIsActive) {
            const removed = await transaction.runAsync(
              "DELETE FROM local_database_metadata WHERE key = ?",
              activeRecordingSessionKey(ownerId)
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
         FROM observed_points WHERE owner_id = ? AND hike_id = ? ORDER BY sequence ASC`,
        ownerId,
        active.client_hike_id
      );
      const recoveryEvents = await transaction.getAllAsync<LocalSegmentEventRow>(
        `SELECT rowid AS event_order, segment_id, event_type, occurred_at, metadata_json FROM segment_events
         WHERE owner_id = ? AND hike_id = ? ORDER BY event_order ASC`,
        ownerId,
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
        ownerId,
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
          metric_version_json = ?, updated_at = ? WHERE owner_id = ? AND hike_id = ?`,
        metricAccumulator.distanceM,
        metricAccumulator.elevationGainM,
        metricAccumulator.elevationLossM,
        metricAccumulator.highestAltitudeM,
        metricAccumulator.lowestAltitudeM,
        metricAccumulator.pointCount,
        JSON.stringify(metricVersion(recoveredAt, metricAccumulator.lastAcceptedSequence)),
        recoveredAt,
        ownerId,
        active.client_hike_id
      );
      if (updatedSummary.changes !== 1) {
        throw new ActiveRecordingRecoveryConflictError("The active hike has no durable metric checkpoint.");
      }
      if (active.latest_sequence < (lastPoint?.sequence ?? -1)) {
        const repairedHike = await transaction.runAsync(
          "UPDATE hikes SET latest_sequence = ?, updated_at = ? WHERE owner_id = ? AND client_hike_id = ?",
          lastPoint?.sequence ?? -1,
          recoveredAt,
          ownerId,
          active.client_hike_id
        );
        if (repairedHike.changes !== 1) throw new MissingActiveHikeError(active.client_hike_id);
      }
      const writtenCheckpoint = await transaction.runAsync(
        `INSERT INTO local_database_metadata (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        activeRecordingSessionKey(ownerId),
        JSON.stringify(session),
        recoveredAt
      );
      if (writtenCheckpoint.changes !== 1) throw new MissingActiveRecordingSessionError();
      const snapshot = await readHikeSnapshot(transaction, active.client_hike_id, ownerId, recoveredAt);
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
  async deleteLocalDraft(hikeId: string, ownerId: string): Promise<boolean> {
    const validatedOwnerId = assertValidAccountId(ownerId);
    let deleted = false;
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      deleted = await this.deletePrunableHike(transaction, hikeId, validatedOwnerId);
    });
    return deleted;
  }

  /** Removes stale local drafts and terminal placeholders after the retention window. */
  async pruneAbandonedDrafts(ownerId: string, cutoffAt: string): Promise<number> {
    const validatedOwnerId = assertValidAccountId(ownerId);
    let deleted = 0;
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      const rows = await transaction.getAllAsync<{ client_hike_id: string }>(
        `SELECT client_hike_id FROM hikes
         WHERE owner_id = ?
           AND lifecycle IN ('draft', 'preparing', 'start_failed', 'discarded', 'deleted')
           AND updated_at < ?`,
        validatedOwnerId,
        cutoffAt
      );
      for (const row of rows) {
        if (await this.deletePrunableHike(transaction, row.client_hike_id, validatedOwnerId)) deleted += 1;
      }
    });
    return deleted;
  }

  async activateRecordingSession(session: ActiveRecordingSession, updatedAt: string): Promise<void> {
    const ownerId = assertValidAccountId(session.ownerId);
    parseActiveRecordingSession(JSON.stringify(session), ownerId);
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      await this.requireSessionOwnerMatch(transaction, session);
      const existing = await this.getSingleActiveSession(transaction);
      if (existing && (existing.ownerId !== ownerId || existing.hikeId !== session.hikeId)) {
        throw new ActiveRecordingOperationConflictError(
          "A different active recording session already exists on this device."
        );
      }
      await transaction.runAsync(
        `INSERT INTO local_database_metadata (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        activeRecordingSessionKey(session.ownerId),
        JSON.stringify(session),
        updatedAt
      );
    });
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
        const session = await this.getSingleActiveSession(transaction);
        if (!session) throw new MissingActiveRecordingSessionError();
        attemptedIdentity.current = {
          hikeId: session.hikeId,
          deviceSessionId: session.deviceSessionId,
        };
        const hike = await this.requireSessionOwnerMatch(transaction, session);
        let metricAccumulator = session.metricProcessorVersion === METRIC_PROCESSOR_VERSION
          && session.metricAccumulator
          ? session.metricAccumulator
          : await rebuildMetricAccumulator(transaction, session.ownerId, session.hikeId);

        for (const point of points) {
          const sequence = session.nextSequence++;
          const validation = validationForDeliveredPoint(point, session, hike.lifecycle);
          if (validation.startsNewSegment) {
            session.segmentId = `${session.deviceSessionId}:gap:${sequence}`;
          }
          const saved: PersistedObservedPoint = {
            ...point,
            ownerId: session.ownerId,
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
          `SELECT event_type, occurred_at FROM segment_events
           WHERE owner_id = ? AND hike_id = ? ORDER BY occurred_at ASC`,
          session.ownerId,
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
         WHERE owner_id = ? AND hike_id = ?`,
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
          session.ownerId,
          last.hikeId
        );
        await transaction.runAsync(
          `UPDATE hikes SET latest_sequence = ?, updated_at = ?
           WHERE owner_id = ? AND client_hike_id = ?`,
          last.sequence,
          last.receivedAt,
          session.ownerId,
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
      const session = await this.getSingleActiveSession(transaction);
      if (!session) return;
      await this.requireSessionOwnerMatch(transaction, session);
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
        "SELECT lifecycle FROM hikes WHERE client_hike_id = ? AND owner_id = ?",
        session.hikeId,
        session.ownerId
      );
      if (!current) throw new MissingActiveHikeError(session.hikeId);
      if (current.lifecycle === event.lifecycleTo) return "already_applied";
      if (current.lifecycle !== expectedLifecycle) {
        throw new LifecycleTransitionConflictError(expectedLifecycle, current.lifecycle);
      }
      const update = await transaction.runAsync(
        `UPDATE hikes
         SET lifecycle = ?, finished_at = CASE WHEN ? = 'completed_local' THEN ? ELSE finished_at END, updated_at = ?
         WHERE owner_id = ? AND client_hike_id = ? AND lifecycle = ?`,
        event.lifecycleTo,
        event.lifecycleTo,
        event.occurredAt,
        event.recordedAt,
        session.ownerId,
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
         WHERE owner_id = ? AND client_hike_id = ?`,
        event.lifecycleTo,
        event.lifecycleTo,
        event.occurredAt,
        event.recordedAt,
        session.ownerId,
        session.hikeId
      );
    }
    await transaction.runAsync(
      `INSERT INTO segment_events (
        owner_id, id, hike_id, segment_id, event_type, lifecycle_from, lifecycle_to, occurred_at, recorded_at, metadata_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      session.ownerId,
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
    await enqueueRecorderCommand(transaction, {
      id: `${session.hikeId}:segment-event:${event.id}`,
      kind: "recorder_segment_event_create",
      ownerId: session.ownerId,
      hikeId: session.hikeId,
      payload: { ...event, segmentId },
      createdAt: event.recordedAt,
    });
    const eventRows = await transaction.getAllAsync<LocalSegmentEventRow>(
      `SELECT event_type, occurred_at FROM segment_events
       WHERE owner_id = ? AND hike_id = ? ORDER BY occurred_at ASC`,
      session.ownerId,
      session.hikeId
    );
    const duration = calculateDurationMetrics(
      eventRows.map((row) => ({ eventType: row.event_type, occurredAt: row.occurred_at })),
      event.occurredAt
    );
    await transaction.runAsync(
      `UPDATE hike_summaries
       SET elapsed_time_s = ?, moving_time_s = ?, paused_time_s = ?, updated_at = ?
       WHERE owner_id = ? AND hike_id = ?`,
      duration.elapsedTimeS,
      duration.movingTimeS,
      duration.pausedTimeS,
      event.recordedAt,
      session.ownerId,
      session.hikeId
    );

    if (event.nextSegmentId) {
      session.segmentId = event.nextSegmentId;
      await writeActiveSession(transaction, session, event.recordedAt);
    }
    return "applied";
  }

  private async requireActiveSession(transaction: RecordingTransaction): Promise<ActiveRecordingSession> {
    const session = await this.getSingleActiveSession(transaction);
    if (!session) throw new MissingActiveRecordingSessionError();
    await this.requireSessionOwnerMatch(transaction, session);
    return session;
  }

  private async getActiveSession(
    transaction: Pick<RecordingTransaction, "getFirstAsync">,
    ownerId: string
  ): Promise<ActiveRecordingSession | null> {
    const validatedOwnerId = assertValidAccountId(ownerId);
    const row = await transaction.getFirstAsync<{ value: string }>(
      "SELECT value FROM local_database_metadata WHERE key = ?",
      activeRecordingSessionKey(validatedOwnerId)
    );
    if (!row) return null;
    return parseActiveRecordingSession(row.value, validatedOwnerId);
  }

  private async getSingleActiveSession(
    transaction: Pick<RecordingTransaction, "getAllAsync">
  ): Promise<ActiveRecordingSession | null> {
    const rows = await transaction.getAllAsync<{ key: string; value: string }>(
      `SELECT key, value FROM local_database_metadata
       WHERE key LIKE ? ORDER BY key ASC`,
      `${ACTIVE_RECORDING_SESSION_KEY_PREFIX}%`
    );
    const accountRows = rows.filter(({ key }) => (
      isValidAccountId(key.slice(ACTIVE_RECORDING_SESSION_KEY_PREFIX.length))
    ));
    if (accountRows.length > 1) {
      throw new ActiveRecordingRecoveryConflictError(
        "Multiple account-scoped active recording checkpoints require explicit repair."
      );
    }
    const row = accountRows[0];
    if (!row) return null;
    const ownerId = row.key.slice(ACTIVE_RECORDING_SESSION_KEY_PREFIX.length);
    return parseActiveRecordingSession(row.value, ownerId);
  }

  private async requireSessionOwnerMatch(
    transaction: Pick<RecordingTransaction, "getFirstAsync">,
    session: ActiveRecordingSession
  ): Promise<Pick<LocalHikeRow, "lifecycle" | "owner_id">> {
    const hike = await transaction.getFirstAsync<Pick<LocalHikeRow, "lifecycle" | "owner_id">>(
      "SELECT lifecycle, owner_id FROM hikes WHERE client_hike_id = ? AND owner_id = ?",
      session.hikeId,
      session.ownerId
    );
    if (!hike) {
      throw new ActiveRecordingRecoveryConflictError(
        `Active session ${session.hikeId} does not belong to owner ${session.ownerId}.`
      );
    }
    return hike;
  }

  private async deletePrunableHike(
    transaction: RecordingTransaction,
    hikeId: string,
    ownerId: string
  ): Promise<boolean> {
    const validatedOwnerId = assertValidAccountId(ownerId);
    const hike = await transaction.getFirstAsync<{ lifecycle: HikeLifecycle }>(
      "SELECT lifecycle FROM hikes WHERE client_hike_id = ? AND owner_id = ?",
      hikeId,
      validatedOwnerId
    );
    if (!hike || !PRUNABLE_LIFECYCLES.includes(hike.lifecycle)) return false;

    const activeSession = await this.getActiveSession(transaction, validatedOwnerId);
    if (activeSession?.hikeId === hikeId) return false;

    const claimedCommand = await transaction.getFirstAsync<{ found: number }>(
      `SELECT 1 AS found FROM sync_outbox
       WHERE owner_id = ? AND hike_id = ? AND status = 'processing' LIMIT 1`,
      validatedOwnerId,
      hikeId
    );
    if (claimedCommand) return false;

    // This owner-scoped lifecycle path is the sole recorder discard boundary.
    // Succeeded tombstones may be removed here only because the entire local
    // draft graph is intentionally being discarded; generic queue clear APIs
    // never receive this capability.
    await transaction.runAsync(
      `DELETE FROM sync_point_batch_members
       WHERE owner_id = ? AND batch_id IN (
         SELECT batch_id FROM sync_point_batches WHERE owner_id = ? AND hike_id = ?
       )`,
      validatedOwnerId,
      validatedOwnerId,
      hikeId
    );
    await transaction.runAsync(
      "DELETE FROM sync_point_batches WHERE owner_id = ? AND hike_id = ?",
      validatedOwnerId,
      hikeId
    );
    await transaction.runAsync(
      "DELETE FROM sync_outbox WHERE owner_id = ? AND hike_id = ?",
      validatedOwnerId,
      hikeId
    );
    await transaction.runAsync("DELETE FROM observed_points WHERE owner_id = ? AND hike_id = ?", validatedOwnerId, hikeId);
    await transaction.runAsync("DELETE FROM segment_events WHERE owner_id = ? AND hike_id = ?", validatedOwnerId, hikeId);
    await transaction.runAsync("DELETE FROM hike_summaries WHERE owner_id = ? AND hike_id = ?", validatedOwnerId, hikeId);
    await transaction.runAsync(
      "DELETE FROM hikes WHERE owner_id = ? AND client_hike_id = ?",
      validatedOwnerId,
      hikeId
    );
    return true;
  }
}

async function readHikeSnapshot(
  source: Pick<RecordingTransaction, "getFirstAsync" | "getAllAsync">,
  hikeId: string,
  ownerId: string,
  asOf: string
): Promise<LocalHikeSnapshot | null> {
  const validatedOwnerId = assertValidAccountId(ownerId);
  const hike = await source.getFirstAsync<LocalHikeRow>(
    `SELECT client_hike_id, server_hike_id, owner_id, route_id, lifecycle, title, notes,
      started_at, finished_at, latest_sequence, created_at, updated_at
     FROM hikes WHERE client_hike_id = ? AND owner_id = ?`,
    hikeId,
    validatedOwnerId
  );
  if (!hike) return null;

  const pointRows = await source.getAllAsync<LocalPointRow>(
    `SELECT id, hike_id, device_session_id, sequence, segment_id, latitude, longitude, altitude_m,
      observed_at, received_at, horizontal_accuracy_m, vertical_accuracy_m, speed_m_s, heading_degrees,
      accepted, rejection_reason, processing_version
     FROM observed_points WHERE owner_id = ? AND hike_id = ? ORDER BY sequence ASC`,
    validatedOwnerId,
    hikeId
  );
  const eventRows = await source.getAllAsync<LocalSegmentEventRow>(
    `SELECT event_type, occurred_at FROM segment_events
     WHERE owner_id = ? AND hike_id = ? ORDER BY occurred_at ASC`,
    validatedOwnerId,
    hikeId
  );
  const summaryRow = await source.getFirstAsync<LocalSummaryRow>(
    `SELECT distance_m, elapsed_time_s, moving_time_s, paused_time_s, elevation_gain_m,
      elevation_loss_m, highest_altitude_m, lowest_altitude_m, point_count, metric_state,
      metric_version_json, updated_at FROM hike_summaries WHERE owner_id = ? AND hike_id = ?`,
    validatedOwnerId,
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
      owner_id: hike.owner_id,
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
  transaction: RecordingTransaction,
  saved: PersistedObservedPoint
): Promise<void> {
  const ownerId = assertValidAccountId(saved.ownerId);
  await transaction.runAsync(
    `INSERT INTO observed_points (
      owner_id, hike_id, device_session_id, sequence, segment_id, latitude, longitude, altitude_m, observed_at, received_at,
      horizontal_accuracy_m, vertical_accuracy_m, speed_m_s, heading_degrees, accepted, rejection_reason,
      processing_version, metadata_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ownerId,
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
  await enqueueRecorderCommand(transaction, {
    id: `${saved.hikeId}:point:${saved.deviceSessionId}:${saved.sequence}`,
    kind: "recorder_point_create",
    ownerId,
    hikeId: saved.hikeId,
    payload: {
      ...saved,
      providerTimestampRaw: saved.providerTimestampRaw ?? null,
      normalizationError: saved.normalizationError ?? null,
    },
    createdAt: saved.receivedAt,
  });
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

function activeRecordingSessionKey(ownerId: string): string {
  return `${ACTIVE_RECORDING_SESSION_KEY_PREFIX}${assertValidAccountId(ownerId)}`;
}

function pendingCompletionReviewKey(ownerId: string): string {
  if (!isValidAccountId(ownerId)) {
    throw new PendingCompletionReviewConflictError("Pending completion review requires an owner.");
  }
  return `${PENDING_COMPLETION_REVIEW_KEY_PREFIX}${ownerId}`;
}

function parseActiveRecordingSession(value: string, expectedOwnerId: string): ActiveRecordingSession {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value) as unknown;
  } catch (error) {
    throw new ActiveRecordingRecoveryConflictError(
      `The active recording checkpoint is not valid JSON: ${String(error)}`
    );
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new ActiveRecordingRecoveryConflictError(
      "The active recording checkpoint has an invalid runtime shape."
    );
  }
  const session = parsed as Partial<ActiveRecordingSession>;
  const validIdentity = isValidAccountId(session.ownerId)
    && session.ownerId === expectedOwnerId
    && typeof session.hikeId === "string"
    && session.hikeId.trim().length > 0
    && session.hikeId.trim() === session.hikeId
    && typeof session.deviceSessionId === "string"
    && session.deviceSessionId.trim().length > 0
    && typeof session.segmentId === "string"
    && session.segmentId.trim().length > 0
    && Number.isInteger(session.nextSequence)
    && Number(session.nextSequence) >= 0;
  if (!validIdentity || !isValidPendingOperation(session.pendingOperation)) {
    throw new ActiveRecordingRecoveryConflictError(
      "The active recording checkpoint has an invalid runtime shape."
    );
  }
  return session as ActiveRecordingSession;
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
    && isValidAccountId(pending.ownerId)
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
    activeRecordingSessionKey(session.ownerId)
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
  ownerId: string,
  hikeId: string
): Promise<MetricAccumulator> {
  const validatedOwnerId = assertValidAccountId(ownerId);
  const rows = await transaction.getAllAsync<LocalPointRow>(
    `SELECT id, hike_id, device_session_id, sequence, segment_id, latitude, longitude, altitude_m,
      observed_at, received_at, horizontal_accuracy_m, vertical_accuracy_m, speed_m_s, heading_degrees,
      accepted, rejection_reason, processing_version
     FROM observed_points WHERE owner_id = ? AND hike_id = ? ORDER BY sequence ASC`,
    validatedOwnerId,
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
