import { assertValidAccountId } from "@/utils/accountNamespace";
import {
  parseCompletedHikeSyncProof,
  parseRecorderFinalizationV2Body,
  type CompletedHikeSyncProof,
  type CompletionEventV2,
  type CompletionMetricsV1,
  type RecorderFinalizationV2Body,
} from "@/utils/completionPublication";
import {
  buildPointBatchRequest,
  parseStoredPointBatchRequest,
  pointBatchReceiptMatches,
  type PointBatchReceiptV1,
  type PointBatchRequestV1,
} from "@/utils/pointBatchProtocol";
import {
  decodeOutboxCommand,
  encodeOutboxCommand,
  OUTBOX_COMMAND_KINDS,
  OUTBOX_PAYLOAD_VERSION,
  type OutboxCommandKind,
  type OutboxCommandV1,
} from "./outboxCodec";

export type OutboxSqlResult = { changes: number; lastInsertRowId: number };

export type OutboxTransaction = {
  runAsync(sql: string, ...params: unknown[]): Promise<OutboxSqlResult>;
  getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null>;
  getAllAsync<T>(sql: string, ...params: unknown[]): Promise<T[]>;
};

export type OutboxDatabase = OutboxTransaction & {
  withExclusiveTransactionAsync(task: (transaction: OutboxTransaction) => Promise<void>): Promise<void>;
};

export type OutboxStatus = "pending" | "processing" | "succeeded" | "failed";

export type EnqueueOutboxCommandInput = {
  id: string;
  idempotencyKey: string;
  command: OutboxCommandV1;
  createdAt: string;
  nextAttemptAt?: string | null;
  dependsOnId?: string | null;
  priority?: number;
  sequenceNumber?: number | null;
};

export type EnqueueOutboxCommandResult = "inserted" | "already_present";

export type LegacySyncQueueImportEvidence = {
  entryIndex: number;
  reason: string;
  rawEntry: string;
};

export type LegacySyncQueueCommandSource = {
  entryIndex: number;
  rawEntry: string;
};

export type ImportLegacySyncQueueInput = {
  sourceKey: string;
  sourceHash: string;
  sourceRaw: string;
  ownerId: string | null;
  commands: readonly EnqueueOutboxCommandInput[];
  commandSources: readonly LegacySyncQueueCommandSource[];
  rejected: readonly LegacySyncQueueImportEvidence[];
  importedAt: string;
};

export type ImportLegacySyncQueueResult = "imported" | "already_imported";

export type OutboxRecord = {
  id: string;
  ownerId: string;
  idempotencyKey: string;
  hikeId: string | null;
  commandKind: OutboxCommandKind;
  payloadVersion: typeof OUTBOX_PAYLOAD_VERSION;
  command: OutboxCommandV1;
  status: OutboxStatus;
  attemptCount: number;
  nextAttemptAt: string | null;
  leaseToken: string | null;
  leaseExpiresAt: string | null;
  lastError: string | null;
  dependsOnId: string | null;
  priority: number;
  sequenceNumber: number | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type OutboxStatusBreakdown = {
  pending: number;
  processing: number;
  failed: number;
  outstanding: number;
};

export type RetryFailedOutboxResult = "retried" | "not_found" | "unsupported";

export type ClaimNextOutboxInput = {
  ownerId: string;
  leaseToken: string;
  now: string;
  leaseExpiresAt: string;
  skipPointCommands?: boolean;
};

export type OutboxLeaseFence = {
  ownerId: string;
  id: string;
  leaseToken: string;
  attemptCount: number;
  updatedAt: string;
};

export type RecoverExpiredOutboxClaimsInput = {
  ownerId: string;
  now: string;
  error?: string;
};

export type ReactivateSupportedOutboxCommandsInput = {
  ownerId: string;
  commandKinds: readonly OutboxCommandKind[];
  now: string;
};

export type PointBatchStatus = "ready" | "processing" | "proof_pending" | "succeeded" | "failed";

export type ClaimPointBatchInput = ClaimNextOutboxInput & {
  batchId: string;
};

export type PointBatchClaim = {
  ownerId: string;
  hikeId: string;
  batch: PointBatchRequestV1;
  records: readonly OutboxRecord[];
  requiresProof: boolean;
};

export type PointBatchMemberFence = {
  id: string;
  attemptCount: number;
};

export type PointBatchLeaseFence = {
  ownerId: string;
  batchId: string;
  leaseToken: string;
  members: readonly PointBatchMemberFence[];
  updatedAt: string;
};

export class OutboxConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OutboxConflictError";
  }
}

export class OutboxFenceError extends Error {
  constructor(id: string) {
    super(`Outbox command ${id} is no longer owned by this lease attempt.`);
    this.name = "OutboxFenceError";
  }
}

export class OutboxCorruptRowError extends Error {
  constructor(id: string, message: string) {
    super(`Outbox command ${id} is corrupt: ${message}`);
    this.name = "OutboxCorruptRowError";
  }
}

type OutboxRow = {
  owner_id: string;
  id: string;
  idempotency_key: string;
  hike_id: string | null;
  command_kind: string;
  payload_version: number;
  payload_json: string;
  status: OutboxStatus;
  attempt_count: number;
  next_attempt_at: string | null;
  lease_token: string | null;
  lease_expires_at: string | null;
  last_error: string | null;
  depends_on_id: string | null;
  priority: number;
  sequence_number: number | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
};

type LegacySyncQueueImportRow = {
  source_key: string;
  source_hash: string;
  owner_id: string | null;
  source_raw: string;
  accepted_count: number;
  rejected_count: number;
  imported_at: string;
};

type LegacySyncQueueImportEvidenceRow = {
  source_key: string;
  source_hash: string;
  entry_index: number;
  reason: string;
  raw_entry: string;
};

type PointBatchRow = {
  owner_id: string;
  batch_id: string;
  hike_id: string;
  device_session_id: string;
  first_sequence: number;
  last_sequence: number;
  point_count: number;
  accepted_count: number;
  rejected_count: number;
  checksum: string;
  request_json: string;
  status: PointBatchStatus;
  last_error: string | null;
  created_at: string;
  updated_at: string;
  proven_at: string | null;
};

const OUTBOX_COLUMNS = `owner_id, id, idempotency_key, hike_id, command_kind,
  payload_version, payload_json, status, attempt_count, next_attempt_at, lease_token,
  lease_expires_at, last_error, depends_on_id, priority, sequence_number, completed_at,
  created_at, updated_at`;

const POINT_BATCH_COLUMNS = `owner_id, batch_id, hike_id, device_session_id,
  first_sequence, last_sequence, point_count, accepted_count, rejected_count,
  checksum, request_json, status, last_error, created_at, updated_at, proven_at`;

const QUALIFIED_OUTBOX_COLUMNS = `outbox.owner_id AS owner_id, outbox.id AS id,
  outbox.idempotency_key AS idempotency_key, outbox.hike_id AS hike_id,
  outbox.command_kind AS command_kind, outbox.payload_version AS payload_version,
  outbox.payload_json AS payload_json, outbox.status AS status,
  outbox.attempt_count AS attempt_count, outbox.next_attempt_at AS next_attempt_at,
  outbox.lease_token AS lease_token, outbox.lease_expires_at AS lease_expires_at,
  outbox.last_error AS last_error, outbox.depends_on_id AS depends_on_id,
  outbox.priority AS priority, outbox.sequence_number AS sequence_number,
  outbox.completed_at AS completed_at, outbox.created_at AS created_at,
  outbox.updated_at AS updated_at`;

const ALL_STATUSES: readonly OutboxStatus[] = ["pending", "processing", "succeeded", "failed"];
const ACTIVE_STATUSES: readonly OutboxStatus[] = ["pending", "processing", "failed"];

function assertTrimmedIdentifier(value: unknown, field: string, maximumLength: number): asserts value is string {
  if (
    typeof value !== "string"
    || value.length === 0
    || value.length > maximumLength
    || value.trim() !== value
  ) {
    throw new OutboxConflictError(`${field} must be a non-empty, trimmed string.`);
  }
}

function assertTimestamp(value: unknown, field: string): asserts value is string {
  if (
    typeof value !== "string"
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
    || !Number.isFinite(Date.parse(value))
  ) {
    throw new OutboxConflictError(`${field} must be a canonical UTC ISO timestamp.`);
  }
  let canonical: string;
  try {
    canonical = new Date(value).toISOString();
  } catch {
    throw new OutboxConflictError(`${field} must be a canonical UTC ISO timestamp.`);
  }
  if (canonical !== value) {
    throw new OutboxConflictError(`${field} must be a canonical UTC ISO timestamp.`);
  }
}

function assertUuid(value: unknown, field: string): asserts value is string {
  if (
    typeof value !== "string"
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
  ) {
    throw new OutboxConflictError(`${field} must be a lowercase RFC 4122 UUID.`);
  }
}

function validateLeaseWindow(input: ClaimNextOutboxInput): { ownerId: string } {
  const ownerId = assertValidAccountId(input.ownerId);
  assertTrimmedIdentifier(input.leaseToken, "leaseToken", 512);
  assertTimestamp(input.now, "now");
  assertTimestamp(input.leaseExpiresAt, "leaseExpiresAt");
  if (Date.parse(input.leaseExpiresAt) <= Date.parse(input.now)) {
    throw new OutboxConflictError("leaseExpiresAt must be later than now.");
  }
  return { ownerId };
}

function defaultPriority(kind: OutboxCommandKind): number {
  switch (kind) {
    case "recorder_hike_create": return 0;
    case "recorder_point_create":
    case "recorder_segment_event_create": return 100;
    case "recorder_summary_update": return 200;
    case "recorder_hike_update": return 300;
    case "planned_route_create":
    case "planned_route_delete":
    case "api_mutation": return 100;
  }
}

function defaultDependency(command: OutboxCommandV1): string | null {
  if (command.hikeId === null || command.kind === "recorder_hike_create") return null;
  return `${command.hikeId}:hike:create`;
}

function defaultSequence(command: OutboxCommandV1): number | null {
  if (command.kind !== "recorder_point_create") return null;
  const sequence = command.body.sequence;
  return Number.isInteger(sequence) && Number(sequence) >= 0 ? Number(sequence) : null;
}

type NormalizedEnqueue = {
  id: string;
  ownerId: string;
  idempotencyKey: string;
  hikeId: string | null;
  commandKind: OutboxCommandKind;
  payloadJson: string;
  createdAt: string;
  nextAttemptAt: string | null;
  dependsOnId: string | null;
  priority: number;
  sequenceNumber: number | null;
};

function normalizeEnqueue(input: EnqueueOutboxCommandInput): NormalizedEnqueue {
  assertTrimmedIdentifier(input.id, "id", 512);
  assertTrimmedIdentifier(input.idempotencyKey, "idempotencyKey", 1024);
  assertTimestamp(input.createdAt, "createdAt");
  if (input.nextAttemptAt !== undefined && input.nextAttemptAt !== null) {
    assertTimestamp(input.nextAttemptAt, "nextAttemptAt");
  }
  const payloadJson = encodeOutboxCommand(input.command);
  const ownerId = assertValidAccountId(input.command.ownerId);
  const hikeId = input.command.hikeId;
  const dependsOnId = input.dependsOnId === undefined
    ? defaultDependency(input.command)
    : input.dependsOnId;
  if (dependsOnId !== null) {
    assertTrimmedIdentifier(dependsOnId, "dependsOnId", 512);
    if (dependsOnId === input.id) throw new OutboxConflictError("An outbox command cannot depend on itself.");
  }
  if (input.command.kind === "api_mutation" && dependsOnId !== null) {
    throw new OutboxConflictError("API mutation commands cannot depend on recorder commands.");
  }
  const priority = input.priority ?? defaultPriority(input.command.kind);
  if (!Number.isSafeInteger(priority) || priority < 0) {
    throw new OutboxConflictError("priority must be a non-negative safe integer.");
  }
  const sequenceNumber = input.sequenceNumber === undefined
    ? defaultSequence(input.command)
    : input.sequenceNumber;
  if (sequenceNumber !== null && (!Number.isSafeInteger(sequenceNumber) || sequenceNumber < 0)) {
    throw new OutboxConflictError("sequenceNumber must be null or a non-negative safe integer.");
  }
  if (input.command.kind !== "recorder_point_create" && sequenceNumber !== null) {
    throw new OutboxConflictError("Only recorder point commands may carry a sequence number.");
  }
  return {
    id: input.id,
    ownerId,
    idempotencyKey: input.idempotencyKey,
    hikeId,
    commandKind: input.command.kind,
    payloadJson,
    createdAt: input.createdAt,
    nextAttemptAt: input.nextAttemptAt ?? null,
    dependsOnId,
    priority,
    sequenceNumber,
  };
}

function immutableRowMatches(row: OutboxRow, entry: NormalizedEnqueue): boolean {
  return row.owner_id === entry.ownerId
    && row.id === entry.id
    && row.idempotency_key === entry.idempotencyKey
    && row.hike_id === entry.hikeId
    && row.command_kind === entry.commandKind
    && row.payload_version === OUTBOX_PAYLOAD_VERSION
    && row.payload_json === entry.payloadJson
    && row.depends_on_id === entry.dependsOnId
    && row.priority === entry.priority
    && row.sequence_number === entry.sequenceNumber
    && row.created_at === entry.createdAt;
}

/** Enqueues inside a caller-owned transaction so domain facts and commands commit together. */
export async function enqueueOutboxCommand(
  transaction: OutboxTransaction,
  input: EnqueueOutboxCommandInput
): Promise<EnqueueOutboxCommandResult> {
  const entry = normalizeEnqueue(input);
  const result = await transaction.runAsync(
    `INSERT INTO sync_outbox (
      owner_id, id, idempotency_key, hike_id, command_kind, payload_version,
      payload_json, status, attempt_count, next_attempt_at, lease_token,
      lease_expires_at, last_error, depends_on_id, priority, sequence_number,
      completed_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?, NULL, NULL, NULL, ?, ?, ?, NULL, ?, ?)
    ON CONFLICT DO NOTHING`,
    entry.ownerId,
    entry.id,
    entry.idempotencyKey,
    entry.hikeId,
    entry.commandKind,
    OUTBOX_PAYLOAD_VERSION,
    entry.payloadJson,
    entry.nextAttemptAt,
    entry.dependsOnId,
    entry.priority,
    entry.sequenceNumber,
    entry.createdAt,
    entry.createdAt
  );
  if (result.changes === 1) return "inserted";

  const collisions = await transaction.getAllAsync<OutboxRow>(
    `SELECT ${OUTBOX_COLUMNS} FROM sync_outbox
     WHERE owner_id = ? AND (id = ? OR idempotency_key = ?)
     ORDER BY id ASC`,
    entry.ownerId,
    entry.id,
    entry.idempotencyKey
  );
  if (collisions.length === 1 && immutableRowMatches(collisions[0], entry)) {
    return "already_present";
  }
  throw new OutboxConflictError(
    `Outbox identity collision for ${entry.id}; the durable command does not match the existing row.`
  );
}

function toRecord(row: OutboxRow): OutboxRecord {
  let command: OutboxCommandV1;
  try {
    command = decodeOutboxCommand(row.payload_json);
  } catch (error) {
    throw new OutboxCorruptRowError(row.id, String(error));
  }
  if (
    row.payload_version !== OUTBOX_PAYLOAD_VERSION
    || row.command_kind !== command.kind
    || row.owner_id !== command.ownerId
    || row.hike_id !== command.hikeId
  ) {
    throw new OutboxCorruptRowError(row.id, "row metadata disagrees with the typed command envelope");
  }
  return {
    id: row.id,
    ownerId: row.owner_id,
    idempotencyKey: row.idempotency_key,
    hikeId: row.hike_id,
    commandKind: command.kind,
    payloadVersion: OUTBOX_PAYLOAD_VERSION,
    command,
    status: row.status,
    attemptCount: row.attempt_count,
    nextAttemptAt: row.next_attempt_at,
    leaseToken: row.lease_token,
    leaseExpiresAt: row.lease_expires_at,
    lastError: row.last_error,
    dependsOnId: row.depends_on_id,
    priority: row.priority,
    sequenceNumber: row.sequence_number,
    completedAt: row.completed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function semanticJsonEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left)
      && Array.isArray(right)
      && left.length === right.length
      && left.every((value, index) => semanticJsonEqual(value, right[index]));
  }
  if (
    typeof left !== "object" || left === null
    || typeof right !== "object" || right === null
  ) return false;
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const leftKeys = Object.keys(leftRecord).sort();
  const rightKeys = Object.keys(rightRecord).sort();
  return leftKeys.length === rightKeys.length
    && leftKeys.every((key, index) => (
      key === rightKeys[index] && semanticJsonEqual(leftRecord[key], rightRecord[key])
    ));
}

function finalizationEventMatchesFact(event: CompletionEventV2, record: OutboxRecord): boolean {
  if (record.command.kind !== "recorder_segment_event_create") return false;
  const body = record.command.body;
  return body.id === event.event_id
    && body.segmentId === event.segment_id
    && body.eventType === event.event_type
    && body.lifecycleFrom === event.lifecycle_from
    && body.lifecycleTo === event.lifecycle_to
    && body.occurredAt === event.occurred_at
    && body.recordedAt === event.recorded_at;
}

function finalizationSummaryMatchesFact(metrics: CompletionMetricsV1, record: OutboxRecord): boolean {
  if (record.command.kind !== "recorder_summary_update") return false;
  const body = record.command.body;
  return body.distance_m === metrics.distance_m
    && body.elapsed_time_s === metrics.elapsed_time_s
    && body.moving_time_s === metrics.moving_time_s
    && body.paused_time_s === metrics.paused_time_s
    && body.elevation_gain_m === metrics.elevation_gain_m
    && body.elevation_loss_m === metrics.elevation_loss_m
    && body.highest_altitude_m === metrics.highest_altitude_m
    && body.lowest_altitude_m === metrics.lowest_altitude_m
    && body.point_count === metrics.point_count
    && body.metric_state === "provisional"
    && semanticJsonEqual(body.metric_version, metrics.version);
}

async function decodePointBatchRow(row: PointBatchRow): Promise<PointBatchRequestV1> {
  let batch: PointBatchRequestV1;
  try {
    batch = await parseStoredPointBatchRequest(row.request_json, row.hike_id);
  } catch (error) {
    throw new OutboxCorruptRowError(row.batch_id, String(error));
  }
  const acceptedCount = batch.points.filter((point) => point.accepted).length;
  if (
    row.batch_id !== batch.batch_id
    || row.device_session_id !== batch.device_session_id
    || row.first_sequence !== batch.first_sequence
    || row.last_sequence !== batch.last_sequence
    || row.point_count !== batch.points.length
    || row.accepted_count !== acceptedCount
    || row.rejected_count !== batch.points.length - acceptedCount
    || row.checksum !== batch.checksum
  ) {
    throw new OutboxCorruptRowError(row.batch_id, "batch row metadata disagrees with its immutable request");
  }
  return batch;
}

async function getPointBatchMembers(
  transaction: OutboxTransaction,
  ownerId: string,
  batchId: string
): Promise<OutboxRecord[]> {
  const rows = await transaction.getAllAsync<OutboxRow>(
    `SELECT ${QUALIFIED_OUTBOX_COLUMNS}
     FROM sync_point_batch_members AS member
     INNER JOIN sync_outbox AS outbox
       ON outbox.owner_id = member.owner_id AND outbox.id = member.outbox_id
     WHERE member.owner_id = ? AND member.batch_id = ?
     ORDER BY member.sequence_number ASC`,
    ownerId,
    batchId
  );
  return rows.map(toRecord);
}

async function assertBatchMembersMatch(
  row: PointBatchRow,
  batch: PointBatchRequestV1,
  records: readonly OutboxRecord[]
): Promise<void> {
  if (records.length !== batch.points.length) {
    throw new OutboxCorruptRowError(row.batch_id, "batch membership count is incomplete");
  }
  if (records.some((record) => (
    record.ownerId !== row.owner_id
    || record.hikeId !== row.hike_id
    || record.command.kind !== "recorder_point_create"
  ))) {
    throw new OutboxCorruptRowError(row.batch_id, "batch membership crosses an immutable owner or hike boundary");
  }
  const rebuilt = await buildPointBatchRequest(
    row.hike_id,
    row.batch_id,
    records.map((record) => {
      if (record.command.hikeId === null) {
        throw new OutboxCorruptRowError(row.batch_id, "API mutation cannot be a point batch member");
      }
      return record.command;
    })
  );
  if (
    rebuilt.batch_id !== batch.batch_id
    || rebuilt.device_session_id !== batch.device_session_id
    || rebuilt.first_sequence !== batch.first_sequence
    || rebuilt.last_sequence !== batch.last_sequence
    || rebuilt.checksum !== batch.checksum
    || JSON.stringify(rebuilt.points) !== JSON.stringify(batch.points)
  ) {
    throw new OutboxCorruptRowError(row.batch_id, "batch members disagree with its immutable request");
  }
}

function validatePointBatchFence(fence: PointBatchLeaseFence): PointBatchLeaseFence {
  const ownerId = assertValidAccountId(fence.ownerId);
  assertUuid(fence.batchId, "batchId");
  assertTrimmedIdentifier(fence.leaseToken, "leaseToken", 512);
  assertTimestamp(fence.updatedAt, "updatedAt");
  if (fence.members.length < 1 || fence.members.length > 200) {
    throw new OutboxFenceError(fence.batchId);
  }
  const seen = new Set<string>();
  const members = fence.members.map((member) => {
    assertTrimmedIdentifier(member.id, "point batch member id", 512);
    if (seen.has(member.id) || !Number.isSafeInteger(member.attemptCount) || member.attemptCount < 1) {
      throw new OutboxFenceError(member.id);
    }
    seen.add(member.id);
    return { ...member };
  });
  return { ...fence, ownerId, members };
}

async function assertPointBatchFenceOwned(
  transaction: OutboxTransaction,
  fence: PointBatchLeaseFence
): Promise<PointBatchRow> {
  const row = await transaction.getFirstAsync<PointBatchRow>(
    `SELECT ${POINT_BATCH_COLUMNS} FROM sync_point_batches
     WHERE owner_id = ? AND batch_id = ? AND status = 'processing'`,
    fence.ownerId,
    fence.batchId
  );
  if (!row) throw new OutboxFenceError(fence.batchId);
  const members = await getPointBatchMembers(transaction, fence.ownerId, fence.batchId);
  if (members.length !== fence.members.length) throw new OutboxFenceError(fence.batchId);
  for (const expected of fence.members) {
    const member = members.find((candidate) => candidate.id === expected.id);
    if (
      !member
      || member.status !== "processing"
      || member.leaseToken !== fence.leaseToken
      || member.attemptCount !== expected.attemptCount
    ) {
      throw new OutboxFenceError(expected.id);
    }
  }
  return row;
}

function validateStatuses(statuses: readonly OutboxStatus[]): readonly OutboxStatus[] {
  if (statuses.length === 0 || statuses.some((status) => !ALL_STATUSES.includes(status))) {
    throw new OutboxConflictError("At least one valid outbox status is required.");
  }
  return [...new Set(statuses)];
}

async function fencedUpdate(
  database: OutboxDatabase,
  fence: OutboxLeaseFence,
  sql: string,
  ...prefixParams: unknown[]
): Promise<void> {
  const ownerId = assertValidAccountId(fence.ownerId);
  assertTrimmedIdentifier(fence.id, "id", 512);
  assertTrimmedIdentifier(fence.leaseToken, "leaseToken", 512);
  assertTimestamp(fence.updatedAt, "updatedAt");
  if (!Number.isSafeInteger(fence.attemptCount) || fence.attemptCount < 1) {
    throw new OutboxFenceError(fence.id);
  }
  const result = await database.runAsync(
    sql,
    ...prefixParams,
    fence.updatedAt,
    ownerId,
    fence.id,
    fence.leaseToken,
    fence.attemptCount
  );
  if (result.changes !== 1) throw new OutboxFenceError(fence.id);
}

function normalizeLegacyImport(input: ImportLegacySyncQueueInput): ImportLegacySyncQueueInput {
  const ownerId = input.ownerId === null ? null : assertValidAccountId(input.ownerId);
  assertTrimmedIdentifier(input.sourceKey, "sourceKey", 2048);
  if (!/^[0-9a-f]{64}$/.test(input.sourceHash)) {
    throw new OutboxConflictError("sourceHash must be a lowercase SHA-256 hex digest.");
  }
  if (typeof input.sourceRaw !== "string") {
    throw new OutboxConflictError("sourceRaw must preserve the exact legacy source text.");
  }
  assertTimestamp(input.importedAt, "importedAt");
  const seenIndexes = new Set<number>();
  const rejected = input.rejected.map((evidence) => {
    if (!Number.isSafeInteger(evidence.entryIndex) || evidence.entryIndex < 0) {
      throw new OutboxConflictError("Legacy import evidence indexes must be non-negative integers.");
    }
    if (seenIndexes.has(evidence.entryIndex)) {
      throw new OutboxConflictError(`Duplicate legacy import evidence index ${evidence.entryIndex}.`);
    }
    seenIndexes.add(evidence.entryIndex);
    assertTrimmedIdentifier(evidence.reason, "legacy rejection reason", 1024);
    if (typeof evidence.rawEntry !== "string") {
      throw new OutboxConflictError("Legacy import evidence must preserve its raw entry text.");
    }
    return { ...evidence };
  }).sort((left, right) => left.entryIndex - right.entryIndex);
  const commands = input.commands.map((command) => {
    if (command.command.kind !== "api_mutation") {
      throw new OutboxConflictError("Legacy JSON queue imports may contain only typed API mutation commands.");
    }
    if (ownerId !== null && command.command.ownerId !== ownerId) {
      throw new OutboxConflictError("Legacy import command owner does not match its source owner.");
    }
    return command;
  });
  if (input.commandSources.length !== commands.length) {
    throw new OutboxConflictError("Legacy import commandSources must align one-to-one with commands.");
  }
  const commandSources = input.commandSources.map((source) => {
    if (!Number.isSafeInteger(source.entryIndex) || source.entryIndex < 0) {
      throw new OutboxConflictError("Legacy command source indexes must be non-negative integers.");
    }
    if (seenIndexes.has(source.entryIndex)) {
      throw new OutboxConflictError(`Duplicate legacy source entry index ${source.entryIndex}.`);
    }
    seenIndexes.add(source.entryIndex);
    if (typeof source.rawEntry !== "string") {
      throw new OutboxConflictError("Legacy command sources must preserve their raw entry text.");
    }
    return { ...source };
  });
  return { ...input, ownerId, commands, commandSources, rejected };
}

function receiptMatches(
  row: LegacySyncQueueImportRow,
  input: ImportLegacySyncQueueInput,
  acceptedCount: number,
  rejectedCount: number
): boolean {
  return row.source_key === input.sourceKey
    && row.source_hash === input.sourceHash
    && row.owner_id === input.ownerId
    && row.source_raw === input.sourceRaw
    && row.accepted_count === acceptedCount
    && row.rejected_count === rejectedCount;
}

function evidenceMatches(
  rows: readonly LegacySyncQueueImportEvidenceRow[],
  input: ImportLegacySyncQueueInput,
  rejected: readonly LegacySyncQueueImportEvidence[]
): boolean {
  return rows.length === rejected.length && rows.every((row, index) => {
    const expected = rejected[index];
    return row.source_key === input.sourceKey
      && row.source_hash === input.sourceHash
      && row.entry_index === expected.entryIndex
      && row.reason === expected.reason
      && row.raw_entry === expected.rawEntry;
  });
}

export class OutboxRepository {
  constructor(private readonly database: OutboxDatabase) {}

  async enqueue(input: EnqueueOutboxCommandInput): Promise<EnqueueOutboxCommandResult> {
    let outcome: EnqueueOutboxCommandResult | null = null;
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      outcome = await enqueueOutboxCommand(transaction, input);
    });
    if (!outcome) throw new OutboxConflictError("Outbox transaction did not return an enqueue result.");
    return outcome;
  }

  async enqueueMany(inputs: readonly EnqueueOutboxCommandInput[]): Promise<readonly EnqueueOutboxCommandResult[]> {
    const outcomes: EnqueueOutboxCommandResult[] = [];
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      for (const input of inputs) outcomes.push(await enqueueOutboxCommand(transaction, input));
    });
    return outcomes;
  }

  /**
   * Atomically commits an entire legacy JSON source: typed commands, exact raw
   * source receipt, and per-entry rejected evidence. AsyncStorage may be removed
   * only after this transaction returns successfully and its source text still
   * byte-for-byte matches `sourceRaw`.
   */
  async importLegacySyncQueue(
    rawInput: ImportLegacySyncQueueInput
  ): Promise<ImportLegacySyncQueueResult> {
    const input = normalizeLegacyImport(rawInput);
    let outcome: ImportLegacySyncQueueResult | null = null;
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      const existing = await transaction.getFirstAsync<LegacySyncQueueImportRow>(
        `SELECT source_key, source_hash, owner_id, source_raw, accepted_count,
          rejected_count, imported_at
         FROM legacy_sync_queue_imports WHERE source_key = ? AND source_hash = ?`,
        input.sourceKey,
        input.sourceHash
      );
      const commandOutcomes: EnqueueOutboxCommandResult[] = [];
      const classifiedRejected: LegacySyncQueueImportEvidence[] = [...input.rejected];
      for (let index = 0; index < input.commands.length; index += 1) {
        try {
          commandOutcomes.push(await enqueueOutboxCommand(transaction, input.commands[index]));
        } catch (error) {
          if (!(error instanceof OutboxConflictError)) throw error;
          classifiedRejected.push({
            entryIndex: input.commandSources[index].entryIndex,
            reason: "identity_conflict",
            rawEntry: input.commandSources[index].rawEntry,
          });
        }
      }
      classifiedRejected.sort((left, right) => left.entryIndex - right.entryIndex);
      if (existing && !receiptMatches(
        existing,
        input,
        commandOutcomes.length,
        classifiedRejected.length
      )) {
        throw new OutboxConflictError(
          `Legacy queue source ${input.sourceKey} has a hash collision or changed classification.`
        );
      }

      if (existing) {
        if (commandOutcomes.some((commandOutcome) => commandOutcome !== "already_present")) {
          throw new OutboxConflictError(
            `Legacy queue receipt ${input.sourceKey} exists but one or more durable commands were missing.`
          );
        }
        const evidenceRows = await transaction.getAllAsync<LegacySyncQueueImportEvidenceRow>(
          `SELECT source_key, source_hash, entry_index, reason, raw_entry
           FROM legacy_sync_queue_import_evidence
           WHERE source_key = ? AND source_hash = ? ORDER BY entry_index ASC`,
          input.sourceKey,
          input.sourceHash
        );
        if (!evidenceMatches(evidenceRows, input, classifiedRejected)) {
          throw new OutboxConflictError(
            `Legacy queue receipt ${input.sourceKey} disagrees with its durable rejection evidence.`
          );
        }
        outcome = "already_imported";
        return;
      }

      const receipt = await transaction.runAsync(
        `INSERT INTO legacy_sync_queue_imports (
          source_key, source_hash, owner_id, source_raw, accepted_count,
          rejected_count, imported_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        input.sourceKey,
        input.sourceHash,
        input.ownerId,
        input.sourceRaw,
        commandOutcomes.length,
        classifiedRejected.length,
        input.importedAt
      );
      if (receipt.changes !== 1) {
        throw new OutboxConflictError(`Legacy queue receipt ${input.sourceKey} was not persisted.`);
      }
      for (const evidence of classifiedRejected) {
        const inserted = await transaction.runAsync(
          `INSERT INTO legacy_sync_queue_import_evidence (
            source_key, source_hash, entry_index, reason, raw_entry
          ) VALUES (?, ?, ?, ?, ?)`,
          input.sourceKey,
          input.sourceHash,
          evidence.entryIndex,
          evidence.reason,
          evidence.rawEntry
        );
        if (inserted.changes !== 1) {
          throw new OutboxConflictError(
            `Legacy queue rejection evidence ${input.sourceKey}[${evidence.entryIndex}] was not persisted.`
          );
        }
      }
      outcome = "imported";
    });
    if (!outcome) throw new OutboxConflictError("Legacy queue import transaction returned no outcome.");
    return outcome;
  }

  async list(
    ownerId: string,
    statuses: readonly OutboxStatus[] = ACTIVE_STATUSES,
    limit = 500
  ): Promise<OutboxRecord[]> {
    const validatedOwnerId = assertValidAccountId(ownerId);
    const validatedStatuses = validateStatuses(statuses);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 5000) {
      throw new OutboxConflictError("Outbox list limit must be between 1 and 5000.");
    }
    const placeholders = validatedStatuses.map(() => "?").join(", ");
    const rows = await this.database.getAllAsync<OutboxRow>(
      `SELECT ${OUTBOX_COLUMNS} FROM sync_outbox
       WHERE owner_id = ? AND status IN (${placeholders})
       ORDER BY priority ASC, COALESCE(sequence_number, -1) ASC, created_at ASC, id ASC
       LIMIT ?`,
      validatedOwnerId,
      ...validatedStatuses,
      limit
    );
    return rows.map(toRecord);
  }

  async count(ownerId: string, statuses: readonly OutboxStatus[] = ACTIVE_STATUSES): Promise<number> {
    const validatedOwnerId = assertValidAccountId(ownerId);
    const validatedStatuses = validateStatuses(statuses);
    const placeholders = validatedStatuses.map(() => "?").join(", ");
    const row = await this.database.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM sync_outbox
       WHERE owner_id = ? AND status IN (${placeholders})`,
      validatedOwnerId,
      ...validatedStatuses
    );
    return row?.count ?? 0;
  }

  async getStatusBreakdown(ownerId: string): Promise<OutboxStatusBreakdown> {
    const validatedOwnerId = assertValidAccountId(ownerId);
    const row = await this.database.getFirstAsync<{
      pending: number;
      processing: number;
      failed: number;
    }>(
      `SELECT
         SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
         SUM(CASE WHEN status = 'processing' THEN 1 ELSE 0 END) AS processing,
         SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed
       FROM sync_outbox
       WHERE owner_id = ? AND status IN ('pending', 'processing', 'failed')`,
      validatedOwnerId
    );
    const pending = row?.pending ?? 0;
    const processing = row?.processing ?? 0;
    const failed = row?.failed ?? 0;
    return {
      pending,
      processing,
      failed,
      outstanding: pending + processing + failed,
    };
  }

  async listFailed(ownerId: string, limit = 100): Promise<OutboxRecord[]> {
    return this.list(ownerId, ["failed"], limit);
  }

  /**
   * Requeues one user-selected terminal failure without changing its immutable
   * command bytes or attempt counter. Unsupported protocol markers are not
   * user-retryable; they are reactivated only when a transport is registered.
   * Failed point-batch members are reset atomically as their original batch.
   */
  async retryFailed(
    ownerId: string,
    id: string,
    now: string
  ): Promise<RetryFailedOutboxResult> {
    const validatedOwnerId = assertValidAccountId(ownerId);
    assertTrimmedIdentifier(id, "id", 512);
    assertTimestamp(now, "now");
    let outcome: RetryFailedOutboxResult = "not_found";

    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      const row = await transaction.getFirstAsync<OutboxRow>(
        `SELECT ${OUTBOX_COLUMNS} FROM sync_outbox
         WHERE owner_id = ? AND id = ? AND status = 'failed'`,
        validatedOwnerId,
        id
      );
      if (!row || row.status !== "failed") return;
      if (row.last_error === `unsupported_command_kind:${row.command_kind}`) {
        outcome = "unsupported";
        return;
      }

      const membership = await transaction.getFirstAsync<{
        batch_id: string;
        batch_status: PointBatchStatus;
      }>(
        `SELECT member.batch_id AS batch_id, batch.status AS batch_status
         FROM sync_point_batch_members AS member
         INNER JOIN sync_point_batches AS batch
           ON batch.owner_id = member.owner_id AND batch.batch_id = member.batch_id
         WHERE member.owner_id = ? AND member.outbox_id = ?`,
        validatedOwnerId,
        id
      );

      const resetRow = async (outboxId: string): Promise<void> => {
        const reset = await transaction.runAsync(
          `UPDATE sync_outbox
           SET status = 'pending', lease_token = NULL, lease_expires_at = NULL,
             last_error = NULL, next_attempt_at = ?, completed_at = NULL, updated_at = ?
           WHERE owner_id = ? AND id = ? AND status = 'failed'`,
          now,
          now,
          validatedOwnerId,
          outboxId
        );
        if (reset.changes !== 1) throw new OutboxFenceError(outboxId);
      };

      if (!membership) {
        await resetRow(id);
        outcome = "retried";
        return;
      }
      if (membership.batch_status !== "failed") {
        throw new OutboxConflictError(
          `Failed point command ${id} belongs to a non-failed batch.`
        );
      }

      const members = await transaction.getAllAsync<OutboxRow>(
        `SELECT ${QUALIFIED_OUTBOX_COLUMNS}
         FROM sync_point_batch_members AS member
         INNER JOIN sync_outbox AS outbox
           ON outbox.owner_id = member.owner_id AND outbox.id = member.outbox_id
         WHERE member.owner_id = ? AND member.batch_id = ?
         ORDER BY member.sequence_number ASC`,
        validatedOwnerId,
        membership.batch_id
      );
      if (
        members.length === 0
        || members.some((member) => member.status !== "failed")
      ) {
        throw new OutboxConflictError(
          `Failed point batch ${membership.batch_id} has inconsistent member state.`
        );
      }
      if (members.some((member) => (
        member.last_error === `unsupported_command_kind:${member.command_kind}`
      ))) {
        outcome = "unsupported";
        return;
      }

      for (const member of members) await resetRow(member.id);
      const batchReset = await transaction.runAsync(
        `UPDATE sync_point_batches
         SET status = 'ready', last_error = NULL, updated_at = ?
         WHERE owner_id = ? AND batch_id = ? AND status = 'failed'`,
        now,
        validatedOwnerId,
        membership.batch_id
      );
      if (batchReset.changes !== 1) throw new OutboxFenceError(membership.batch_id);
      outcome = "retried";
    });

    return outcome;
  }

  /**
   * Claims one immutable, contiguous recorder point batch. A previously
   * persisted ready/proof-pending batch always wins over creating a new one,
   * so retries retain the exact UUID, range, bytes, and checksum.
   */
  async claimPointBatch(input: ClaimPointBatchInput): Promise<PointBatchClaim | null> {
    const { ownerId } = validateLeaseWindow(input);
    assertUuid(input.batchId, "batchId");
    let claimed: PointBatchClaim | null = null;
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      let batchRow = await transaction.getFirstAsync<PointBatchRow>(
        `SELECT ${POINT_BATCH_COLUMNS} FROM sync_point_batches AS batch
         WHERE batch.owner_id = ?
           AND batch.status IN ('ready', 'proof_pending')
           AND NOT EXISTS (
             SELECT 1
             FROM sync_point_batch_members AS member
             INNER JOIN sync_outbox AS outbox
               ON outbox.owner_id = member.owner_id AND outbox.id = member.outbox_id
             WHERE member.owner_id = batch.owner_id AND member.batch_id = batch.batch_id
               AND (
                 outbox.status <> 'pending'
                 OR (outbox.next_attempt_at IS NOT NULL AND outbox.next_attempt_at > ?)
                 OR (
                   outbox.depends_on_id IS NOT NULL
                   AND NOT EXISTS (
                     SELECT 1 FROM sync_outbox AS dependency
                     WHERE dependency.owner_id = outbox.owner_id
                       AND dependency.id = outbox.depends_on_id
                       AND dependency.status = 'succeeded'
                   )
                 )
               )
           )
           AND NOT EXISTS (
             SELECT 1 FROM sync_outbox AS blocker
             WHERE blocker.owner_id = batch.owner_id
               AND blocker.hike_id = batch.hike_id
               AND blocker.command_kind = 'recorder_point_create'
               AND blocker.sequence_number < batch.first_sequence
               AND blocker.status <> 'succeeded'
           )
         ORDER BY batch.first_sequence ASC, batch.created_at ASC, batch.batch_id ASC
         LIMIT 1`,
        ownerId,
        input.now
      );
      let requiresProof = batchRow?.status === "proof_pending";

      if (!batchRow) {
        const firstRow = await transaction.getFirstAsync<OutboxRow>(
          `SELECT ${OUTBOX_COLUMNS} FROM sync_outbox AS candidate
           WHERE candidate.owner_id = ?
             AND candidate.command_kind = 'recorder_point_create'
             AND candidate.status = 'pending'
             AND candidate.sequence_number IS NOT NULL
             AND (candidate.next_attempt_at IS NULL OR candidate.next_attempt_at <= ?)
             AND NOT EXISTS (
               SELECT 1 FROM sync_point_batch_members AS member
               WHERE member.owner_id = candidate.owner_id AND member.outbox_id = candidate.id
             )
             AND EXISTS (
               SELECT 1 FROM sync_outbox AS dependency
               WHERE dependency.owner_id = candidate.owner_id
                 AND dependency.id = candidate.depends_on_id
                 AND dependency.status = 'succeeded'
             )
             AND NOT EXISTS (
               SELECT 1 FROM sync_outbox AS blocker
               WHERE blocker.owner_id = candidate.owner_id
                 AND blocker.hike_id = candidate.hike_id
                 AND blocker.command_kind = 'recorder_point_create'
                 AND blocker.sequence_number < candidate.sequence_number
                 AND blocker.status <> 'succeeded'
             )
           ORDER BY candidate.priority ASC, candidate.sequence_number ASC,
             candidate.created_at ASC, candidate.id ASC
           LIMIT 1`,
          ownerId,
          input.now
        );
        if (!firstRow) return;
        const firstRecord = toRecord(firstRow);
        if (
          firstRecord.command.kind !== "recorder_point_create"
          || firstRecord.hikeId === null
          || firstRecord.sequenceNumber === null
          || typeof firstRecord.command.body.deviceSessionId !== "string"
        ) {
          throw new OutboxCorruptRowError(firstRecord.id, "point batching identity is incomplete");
        }
        const candidateRows = await transaction.getAllAsync<OutboxRow>(
          `SELECT ${OUTBOX_COLUMNS} FROM sync_outbox AS candidate
           WHERE candidate.owner_id = ?
             AND candidate.hike_id = ?
             AND candidate.command_kind = 'recorder_point_create'
             AND candidate.status = 'pending'
             AND candidate.sequence_number BETWEEN ? AND ?
             AND (candidate.next_attempt_at IS NULL OR candidate.next_attempt_at <= ?)
             AND json_extract(candidate.payload_json, '$.body.deviceSessionId') = ?
             AND NOT EXISTS (
               SELECT 1 FROM sync_point_batch_members AS member
               WHERE member.owner_id = candidate.owner_id AND member.outbox_id = candidate.id
             )
             AND EXISTS (
               SELECT 1 FROM sync_outbox AS dependency
               WHERE dependency.owner_id = candidate.owner_id
                 AND dependency.id = candidate.depends_on_id
                 AND dependency.status = 'succeeded'
             )
           ORDER BY candidate.sequence_number ASC, candidate.created_at ASC, candidate.id ASC
           LIMIT 200`,
          ownerId,
          firstRecord.hikeId,
          firstRecord.sequenceNumber,
          firstRecord.sequenceNumber + 199,
          input.now,
          firstRecord.command.body.deviceSessionId
        );
        const contiguous: OutboxRecord[] = [];
        let expectedSequence = firstRecord.sequenceNumber;
        for (const row of candidateRows) {
          const record = toRecord(row);
          if (record.sequenceNumber !== expectedSequence) break;
          contiguous.push(record);
          expectedSequence += 1;
        }
        if (contiguous.length === 0) {
          throw new OutboxCorruptRowError(firstRecord.id, "point batch candidate disappeared");
        }
        const commands = contiguous.map((record) => {
          if (record.command.hikeId === null) {
            throw new OutboxCorruptRowError(record.id, "API mutation selected as recorder point");
          }
          return record.command;
        });
        const batch = await buildPointBatchRequest(firstRecord.hikeId, input.batchId, commands);
        const acceptedCount = batch.points.filter((point) => point.accepted).length;
        const requestJson = JSON.stringify(batch);
        const inserted = await transaction.runAsync(
          `INSERT INTO sync_point_batches (
            owner_id, batch_id, hike_id, device_session_id, first_sequence,
            last_sequence, point_count, accepted_count, rejected_count,
            checksum, request_json, status, last_error, created_at, updated_at, proven_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready', NULL, ?, ?, NULL)`,
          ownerId,
          batch.batch_id,
          firstRecord.hikeId,
          batch.device_session_id,
          batch.first_sequence,
          batch.last_sequence,
          batch.points.length,
          acceptedCount,
          batch.points.length - acceptedCount,
          batch.checksum,
          requestJson,
          input.now,
          input.now
        );
        if (inserted.changes !== 1) throw new OutboxConflictError("Point batch identity was not persisted.");
        for (const record of contiguous) {
          const member = await transaction.runAsync(
            `INSERT INTO sync_point_batch_members (
              owner_id, batch_id, outbox_id, sequence_number
            ) VALUES (?, ?, ?, ?)`,
            ownerId,
            batch.batch_id,
            record.id,
            record.sequenceNumber
          );
          if (member.changes !== 1) {
            throw new OutboxConflictError(`Point batch member ${record.id} was not persisted.`);
          }
        }
        batchRow = {
          owner_id: ownerId,
          batch_id: batch.batch_id,
          hike_id: firstRecord.hikeId,
          device_session_id: batch.device_session_id,
          first_sequence: batch.first_sequence,
          last_sequence: batch.last_sequence,
          point_count: batch.points.length,
          accepted_count: acceptedCount,
          rejected_count: batch.points.length - acceptedCount,
          checksum: batch.checksum,
          request_json: requestJson,
          status: "ready",
          last_error: null,
          created_at: input.now,
          updated_at: input.now,
          proven_at: null,
        };
        requiresProof = false;
      }

      const batch = await decodePointBatchRow(batchRow);
      const members = await getPointBatchMembers(transaction, ownerId, batchRow.batch_id);
      await assertBatchMembersMatch(batchRow, batch, members);
      if (members.some((member) => (
        member.status !== "pending"
        || (member.nextAttemptAt !== null && member.nextAttemptAt > input.now)
      ))) {
        throw new OutboxFenceError(batchRow.batch_id);
      }
      for (const member of members) {
        const updated = await transaction.runAsync(
          `UPDATE sync_outbox
           SET status = 'processing', attempt_count = attempt_count + 1,
             lease_token = ?, lease_expires_at = ?, last_error = NULL, updated_at = ?
           WHERE owner_id = ? AND id = ? AND status = 'pending' AND attempt_count = ?`,
          input.leaseToken,
          input.leaseExpiresAt,
          input.now,
          ownerId,
          member.id,
          member.attemptCount
        );
        if (updated.changes !== 1) throw new OutboxFenceError(member.id);
      }
      const batchUpdated = await transaction.runAsync(
        `UPDATE sync_point_batches
         SET status = 'processing', last_error = NULL, updated_at = ?
         WHERE owner_id = ? AND batch_id = ? AND status = ?`,
        input.now,
        ownerId,
        batchRow.batch_id,
        batchRow.status
      );
      if (batchUpdated.changes !== 1) throw new OutboxFenceError(batchRow.batch_id);
      const claimedMembers = await getPointBatchMembers(transaction, ownerId, batchRow.batch_id);
      claimed = {
        ownerId,
        hikeId: batchRow.hike_id,
        batch,
        records: claimedMembers,
        requiresProof,
      };
    });
    return claimed;
  }

  async claimNext(input: ClaimNextOutboxInput): Promise<OutboxRecord | null> {
    const { ownerId } = validateLeaseWindow(input);
    let claimed: OutboxRecord | null = null;
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      const candidate = await transaction.getFirstAsync<OutboxRow>(
        `SELECT ${OUTBOX_COLUMNS} FROM sync_outbox AS candidate
         WHERE candidate.owner_id = ?
           AND candidate.status = 'pending'
           AND (candidate.next_attempt_at IS NULL OR candidate.next_attempt_at <= ?)
           AND (? = 0 OR candidate.command_kind <> 'recorder_point_create')
           AND (
             candidate.depends_on_id IS NULL
             OR EXISTS (
               SELECT 1 FROM sync_outbox AS dependency
               WHERE dependency.owner_id = candidate.owner_id
                 AND dependency.id = candidate.depends_on_id
               AND dependency.status = 'succeeded'
             )
           )
           AND (
             candidate.command_kind <> 'recorder_hike_update'
             OR NOT EXISTS (
               SELECT 1 FROM sync_outbox AS prerequisite
               WHERE prerequisite.owner_id = candidate.owner_id
                 AND prerequisite.hike_id = candidate.hike_id
                 AND prerequisite.command_kind = 'recorder_point_create'
                 AND prerequisite.status <> 'succeeded'
             )
           )
         ORDER BY candidate.priority ASC, COALESCE(candidate.sequence_number, -1) ASC,
           candidate.created_at ASC, candidate.id ASC
         LIMIT 1`,
        ownerId,
        input.now,
        input.skipPointCommands ? 1 : 0
      );
      if (!candidate) return;
      const updated = await transaction.runAsync(
        `UPDATE sync_outbox
         SET status = 'processing', attempt_count = attempt_count + 1,
           lease_token = ?, lease_expires_at = ?, last_error = NULL, updated_at = ?
         WHERE owner_id = ? AND id = ? AND status = 'pending' AND attempt_count = ?`,
        input.leaseToken,
        input.leaseExpiresAt,
        input.now,
        ownerId,
        candidate.id,
        candidate.attempt_count
      );
      if (updated.changes !== 1) throw new OutboxFenceError(candidate.id);
      const row = await transaction.getFirstAsync<OutboxRow>(
        `SELECT ${OUTBOX_COLUMNS} FROM sync_outbox WHERE owner_id = ? AND id = ?`,
        ownerId,
        candidate.id
      );
      if (!row) throw new OutboxCorruptRowError(candidate.id, "claimed row disappeared");
      claimed = toRecord(row);
    });
    return claimed;
  }

  /**
   * Makes only explicitly expired leases claimable again. The attempt counter
   * is preserved, so a subsequent claim receives a new attempt fence and an
   * old worker can no longer acknowledge the row.
   */
  async recoverExpiredClaims(input: RecoverExpiredOutboxClaimsInput): Promise<number> {
    const ownerId = assertValidAccountId(input.ownerId);
    assertTimestamp(input.now, "now");
    const error = input.error ?? "sync lease expired before the attempt completed";
    assertTrimmedIdentifier(error, "error", 4096);
    let recovered = 0;
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      await transaction.runAsync(
        `UPDATE sync_point_batches
         SET status = 'proof_pending', last_error = ?, updated_at = ?
         WHERE owner_id = ? AND status = 'processing'
           AND EXISTS (
             SELECT 1
             FROM sync_point_batch_members AS member
             INNER JOIN sync_outbox AS outbox
               ON outbox.owner_id = member.owner_id AND outbox.id = member.outbox_id
             WHERE member.owner_id = sync_point_batches.owner_id
               AND member.batch_id = sync_point_batches.batch_id
               AND outbox.status = 'processing'
               AND outbox.lease_expires_at IS NOT NULL
               AND outbox.lease_expires_at <= ?
           )`,
        error,
        input.now,
        ownerId,
        input.now
      );
      const result = await transaction.runAsync(
        `UPDATE sync_outbox
         SET status = 'pending', lease_token = NULL, lease_expires_at = NULL,
           last_error = ?, next_attempt_at = ?, updated_at = ?
         WHERE owner_id = ? AND status = 'processing'
           AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?`,
        error,
        input.now,
        input.now,
        ownerId,
        input.now
      );
      recovered = result.changes;
    });
    return recovered;
  }

  /**
   * Unsupported commands are retained as failed/blocked rows. When a later
   * milestone registers that command kind, its exact machine-generated block
   * marker is the only failure state this method may reactivate.
   */
  async reactivateSupportedCommands(
    input: ReactivateSupportedOutboxCommandsInput
  ): Promise<number> {
    const ownerId = assertValidAccountId(input.ownerId);
    assertTimestamp(input.now, "now");
    const commandKinds = [...new Set(input.commandKinds)];
    if (commandKinds.length === 0) return 0;
    if (commandKinds.some((kind) => !OUTBOX_COMMAND_KINDS.includes(kind))) {
      throw new OutboxConflictError("Cannot reactivate an unknown outbox command kind.");
    }
    const placeholders = commandKinds.map(() => "?").join(", ");
    const result = await this.database.runAsync(
      `UPDATE sync_outbox
       SET status = 'pending', last_error = NULL, next_attempt_at = ?, updated_at = ?
       WHERE owner_id = ? AND status = 'failed'
         AND command_kind IN (${placeholders})
         AND last_error = 'unsupported_command_kind:' || command_kind`,
      input.now,
      input.now,
      ownerId,
      ...commandKinds
    );
    return result.changes;
  }

  async acknowledge(fence: OutboxLeaseFence): Promise<void> {
    await fencedUpdate(
      this.database,
      fence,
      `UPDATE sync_outbox
       SET status = 'succeeded', lease_token = NULL, lease_expires_at = NULL,
         last_error = NULL, next_attempt_at = NULL, completed_at = ?, updated_at = ?
       WHERE owner_id = ? AND id = ? AND status = 'processing'
         AND lease_token = ? AND attempt_count = ?`,
      fence.updatedAt
    );
  }

  /**
   * Commits one v2 publication proof and consumes only the exact lifecycle and
   * provisional-summary facts frozen into that immutable finalization command.
   */
  async acknowledgeRecorderFinalizationGroup(
    fence: OutboxLeaseFence,
    rawProof: CompletedHikeSyncProof
  ): Promise<void> {
    const ownerId = assertValidAccountId(fence.ownerId);
    assertTrimmedIdentifier(fence.id, "id", 512);
    assertTrimmedIdentifier(fence.leaseToken, "leaseToken", 512);
    assertTimestamp(fence.updatedAt, "updatedAt");
    if (!Number.isSafeInteger(fence.attemptCount) || fence.attemptCount < 1) {
      throw new OutboxFenceError(fence.id);
    }

    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      const finalRow = await transaction.getFirstAsync<OutboxRow>(
        `SELECT ${OUTBOX_COLUMNS} FROM sync_outbox
         WHERE owner_id = ? AND id = ?`,
        ownerId,
        fence.id
      );
      if (
        !finalRow
        || finalRow.status !== "processing"
        || finalRow.lease_token !== fence.leaseToken
        || finalRow.attempt_count !== fence.attemptCount
      ) {
        throw new OutboxFenceError(fence.id);
      }
      const finalRecord = toRecord(finalRow);
      if (
        finalRecord.command.kind !== "recorder_hike_update"
        || finalRecord.hikeId === null
        || finalRecord.command.body.finalization_version !== 2
      ) {
        throw new OutboxConflictError("Grouped completion acknowledgement requires a v2 finalization command.");
      }

      let finalization: RecorderFinalizationV2Body;
      let proof: CompletedHikeSyncProof;
      try {
        finalization = parseRecorderFinalizationV2Body(
          finalRecord.command.body,
          ownerId,
          finalRecord.hikeId
        );
        proof = parseCompletedHikeSyncProof(rawProof, finalization);
      } catch (error) {
        throw new OutboxConflictError(`Completion acknowledgement proof is invalid: ${String(error)}`);
      }

      const factRows = await transaction.getAllAsync<OutboxRow>(
        `SELECT ${OUTBOX_COLUMNS} FROM sync_outbox
         WHERE owner_id = ? AND hike_id = ?
           AND command_kind IN ('recorder_segment_event_create', 'recorder_summary_update')
         ORDER BY id ASC`,
        ownerId,
        finalRecord.hikeId
      );
      if (factRows.length !== finalization.component_fact_ids.length) {
        throw new OutboxConflictError("Completion component fact set does not match the frozen finalization.");
      }
      const facts = new Map(factRows.map((row) => [row.id, toRecord(row)]));
      if (
        finalization.component_fact_ids.some((id) => !facts.has(id))
        || factRows.some((row) => !finalization.component_fact_ids.includes(row.id))
      ) {
        throw new OutboxConflictError("Completion finalization omits or invents a component fact.");
      }
      for (const record of facts.values()) {
        if (
          record.ownerId !== ownerId
          || record.hikeId !== finalRecord.hikeId
          || record.status !== "failed"
          || record.lastError !== `unsupported_command_kind:${record.commandKind}`
        ) {
          throw new OutboxConflictError(`Completion component ${record.id} is not safely consumable.`);
        }
      }

      for (let index = 0; index < finalization.events.length; index += 1) {
        const factId = finalization.component_fact_ids[index];
        const record = facts.get(factId);
        if (!record || !finalizationEventMatchesFact(finalization.events[index], record)) {
          throw new OutboxConflictError(`Completion event fact ${factId} differs from the frozen event.`);
        }
      }
      const summaryFactId = finalization.component_fact_ids.at(-1)!;
      const summaryFact = facts.get(summaryFactId);
      if (!summaryFact || !finalizationSummaryMatchesFact(finalization.provisional_metrics, summaryFact)) {
        throw new OutboxConflictError("Completion summary fact differs from the frozen provisional metrics.");
      }

      for (const factId of finalization.component_fact_ids) {
        const record = facts.get(factId)!;
        const updated = await transaction.runAsync(
          `UPDATE sync_outbox
           SET status = 'succeeded', last_error = NULL, next_attempt_at = NULL,
             completed_at = ?, updated_at = ?
           WHERE owner_id = ? AND id = ? AND status = 'failed' AND last_error = ?`,
          fence.updatedAt,
          fence.updatedAt,
          ownerId,
          factId,
          `unsupported_command_kind:${record.commandKind}`
        );
        if (updated.changes !== 1) throw new OutboxFenceError(factId);
      }

      const finalUpdated = await transaction.runAsync(
        `UPDATE sync_outbox
         SET status = 'succeeded', lease_token = NULL, lease_expires_at = NULL,
           last_error = NULL, next_attempt_at = NULL, completed_at = ?, updated_at = ?
         WHERE owner_id = ? AND id = ? AND status = 'processing'
           AND lease_token = ? AND attempt_count = ?`,
        fence.updatedAt,
        fence.updatedAt,
        ownerId,
        fence.id,
        fence.leaseToken,
        fence.attemptCount
      );
      if (finalUpdated.changes !== 1) throw new OutboxFenceError(fence.id);

      const hikeUpdated = await transaction.runAsync(
        `UPDATE hikes
         SET server_hike_id = ?, lifecycle = 'synced', title = ?, notes = ?,
           finished_at = ?, latest_sequence = ?, updated_at = ?
         WHERE owner_id = ? AND client_hike_id = ?
           AND lifecycle IN ('completed_local', 'sync_pending')`,
        proof.id,
        proof.title,
        proof.notes,
        proof.end_time,
        proof.latest_sequence ?? -1,
        fence.updatedAt,
        ownerId,
        finalRecord.hikeId
      );
      if (hikeUpdated.changes !== 1) {
        throw new OutboxConflictError("Local completed hike was not in a publishable lifecycle.");
      }
      const metricsUpdated = await transaction.runAsync(
        `UPDATE hike_summaries
         SET distance_m = ?, elapsed_time_s = ?, moving_time_s = ?, paused_time_s = ?,
           elevation_gain_m = ?, elevation_loss_m = ?, highest_altitude_m = ?,
           lowest_altitude_m = ?, point_count = ?, metric_state = 'canonical',
           metric_version_json = ?, updated_at = ?
         WHERE owner_id = ? AND hike_id = ?`,
        proof.metrics.distance_m,
        proof.metrics.elapsed_time_s,
        proof.metrics.moving_time_s,
        proof.metrics.paused_time_s,
        proof.metrics.elevation_gain_m,
        proof.metrics.elevation_loss_m,
        proof.metrics.highest_altitude_m,
        proof.metrics.lowest_altitude_m,
        proof.metrics.point_count,
        JSON.stringify(proof.metrics.version),
        fence.updatedAt,
        ownerId,
        finalRecord.hikeId
      );
      if (metricsUpdated.changes !== 1) {
        throw new OutboxConflictError("Local completion summary is missing during acknowledgement.");
      }
    });
  }

  async acknowledgePointBatch(
    rawFence: PointBatchLeaseFence,
    proof: PointBatchReceiptV1
  ): Promise<void> {
    const fence = validatePointBatchFence(rawFence);
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      const row = await assertPointBatchFenceOwned(transaction, fence);
      const batch = await decodePointBatchRow(row);
      if (!pointBatchReceiptMatches(batch, proof)) {
        throw new OutboxConflictError(`Point batch proof ${fence.batchId} does not match its immutable request.`);
      }
      for (const member of fence.members) {
        const updated = await transaction.runAsync(
          `UPDATE sync_outbox
           SET status = 'succeeded', lease_token = NULL, lease_expires_at = NULL,
             last_error = NULL, next_attempt_at = NULL, completed_at = ?, updated_at = ?
           WHERE owner_id = ? AND id = ? AND status = 'processing'
             AND lease_token = ? AND attempt_count = ?`,
          fence.updatedAt,
          fence.updatedAt,
          fence.ownerId,
          member.id,
          fence.leaseToken,
          member.attemptCount
        );
        if (updated.changes !== 1) throw new OutboxFenceError(member.id);
      }
      const batchUpdated = await transaction.runAsync(
        `UPDATE sync_point_batches
         SET status = 'succeeded', last_error = NULL, proven_at = ?, updated_at = ?
         WHERE owner_id = ? AND batch_id = ? AND status = 'processing'`,
        fence.updatedAt,
        fence.updatedAt,
        fence.ownerId,
        fence.batchId
      );
      if (batchUpdated.changes !== 1) throw new OutboxFenceError(fence.batchId);
    });
  }

  async reschedulePointBatch(
    rawFence: PointBatchLeaseFence,
    nextAttemptAt: string,
    error: string,
    proofPending: boolean
  ): Promise<void> {
    const fence = validatePointBatchFence(rawFence);
    assertTimestamp(nextAttemptAt, "nextAttemptAt");
    assertTrimmedIdentifier(error, "error", 4096);
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      await assertPointBatchFenceOwned(transaction, fence);
      for (const member of fence.members) {
        const updated = await transaction.runAsync(
          `UPDATE sync_outbox
           SET status = 'pending', lease_token = NULL, lease_expires_at = NULL,
             last_error = ?, next_attempt_at = ?, updated_at = ?
           WHERE owner_id = ? AND id = ? AND status = 'processing'
             AND lease_token = ? AND attempt_count = ?`,
          error,
          nextAttemptAt,
          fence.updatedAt,
          fence.ownerId,
          member.id,
          fence.leaseToken,
          member.attemptCount
        );
        if (updated.changes !== 1) throw new OutboxFenceError(member.id);
      }
      const batchUpdated = await transaction.runAsync(
        `UPDATE sync_point_batches
         SET status = ?, last_error = ?, updated_at = ?
         WHERE owner_id = ? AND batch_id = ? AND status = 'processing'`,
        proofPending ? "proof_pending" : "ready",
        error,
        fence.updatedAt,
        fence.ownerId,
        fence.batchId
      );
      if (batchUpdated.changes !== 1) throw new OutboxFenceError(fence.batchId);
    });
  }

  async failPointBatch(rawFence: PointBatchLeaseFence, error: string): Promise<void> {
    const fence = validatePointBatchFence(rawFence);
    assertTrimmedIdentifier(error, "error", 4096);
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      await assertPointBatchFenceOwned(transaction, fence);
      for (const member of fence.members) {
        const updated = await transaction.runAsync(
          `UPDATE sync_outbox
           SET status = 'failed', lease_token = NULL, lease_expires_at = NULL,
             last_error = ?, next_attempt_at = NULL, updated_at = ?
           WHERE owner_id = ? AND id = ? AND status = 'processing'
             AND lease_token = ? AND attempt_count = ?`,
          error,
          fence.updatedAt,
          fence.ownerId,
          member.id,
          fence.leaseToken,
          member.attemptCount
        );
        if (updated.changes !== 1) throw new OutboxFenceError(member.id);
      }
      const batchUpdated = await transaction.runAsync(
        `UPDATE sync_point_batches
         SET status = 'failed', last_error = ?, updated_at = ?
         WHERE owner_id = ? AND batch_id = ? AND status = 'processing'`,
        error,
        fence.updatedAt,
        fence.ownerId,
        fence.batchId
      );
      if (batchUpdated.changes !== 1) throw new OutboxFenceError(fence.batchId);
    });
  }

  async reschedule(fence: OutboxLeaseFence, nextAttemptAt: string, error: string): Promise<void> {
    assertTimestamp(nextAttemptAt, "nextAttemptAt");
    assertTrimmedIdentifier(error, "error", 4096);
    await fencedUpdate(
      this.database,
      fence,
      `UPDATE sync_outbox
       SET status = 'pending', lease_token = NULL, lease_expires_at = NULL,
         last_error = ?, next_attempt_at = ?, updated_at = ?
       WHERE owner_id = ? AND id = ? AND status = 'processing'
         AND lease_token = ? AND attempt_count = ?`,
      error,
      nextAttemptAt
    );
  }

  async fail(fence: OutboxLeaseFence, error: string): Promise<void> {
    assertTrimmedIdentifier(error, "error", 4096);
    await fencedUpdate(
      this.database,
      fence,
      `UPDATE sync_outbox
       SET status = 'failed', lease_token = NULL, lease_expires_at = NULL,
         last_error = ?, next_attempt_at = NULL, updated_at = ?
       WHERE owner_id = ? AND id = ? AND status = 'processing'
         AND lease_token = ? AND attempt_count = ?`,
      error
    );
  }
}
