import * as Crypto from "expo-crypto";

import type { RecorderOutboxCommandV1 } from "./database/outboxCodec";

export const POINT_BATCH_PROTOCOL_VERSION = 1 as const;
export const POINT_BATCH_CHECKSUM_ALGORITHM = "pathify-point-batch-checksum-v1" as const;
export const MAX_POINT_BATCH_SIZE = 200;
export const MAX_POINT_SEQUENCE = 9_007_199_254_740_990;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CHECKSUM_PATTERN = /^[0-9a-f]{64}$/;
const FLOAT_FIELDS = [
  "lat",
  "lng",
  "altitude",
  "horizontal_accuracy_m",
  "vertical_accuracy_m",
  "speed_m_s",
  "heading_degrees",
] as const;

export type PointBatchPointV1 = Readonly<{
  schema_version: typeof POINT_BATCH_PROTOCOL_VERSION;
  id: string;
  hike_id: string;
  device_session_id: string;
  sequence: number;
  segment_id: string;
  lat: number;
  lng: number;
  altitude: number | null;
  observed_at: string;
  received_at: string;
  horizontal_accuracy_m: number | null;
  vertical_accuracy_m: number | null;
  speed_m_s: number | null;
  heading_degrees: number | null;
  accepted: boolean;
  rejection_reason: string | null;
  processing_version: string;
  provider_timestamp_raw: string | null;
  normalization_error: "invalid_timestamp" | null;
}>;

export type PointBatchRequestV1 = Readonly<{
  batch_id: string;
  device_session_id: string;
  first_sequence: number;
  last_sequence: number;
  checksum: string;
  points: readonly PointBatchPointV1[];
}>;

export type PointBatchReceiptV1 = Readonly<{
  batch_id: string;
  device_session_id: string;
  first_sequence: number;
  last_sequence: number;
  point_count: number;
  accepted_count: number;
  rejected_count: number;
  checksum: string;
}>;

export type PointBatchAckV1 = PointBatchReceiptV1 & Readonly<{
  latest_sequence: number;
  next_sequence: number;
}>;

export type HikeSyncStateV1 = Readonly<{
  client_hike_id: string;
  hike_version: number;
  lifecycle: "recording" | "paused" | "interrupted" | "sync_pending" | "synced" | "discarded" | "deleted";
  latest_sequence: number | null;
  next_sequence: number;
  final_sequence: number | null;
  batch_count: number;
  point_count: number;
  accepted_count: number;
  rejected_count: number;
  receipts: readonly PointBatchReceiptV1[];
  has_more: boolean;
  continuation_after_sequence: number | null;
}>;

export class InvalidPointBatchProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidPointBatchProtocolError";
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, expected: readonly string[], label: string): void {
  const actual = Object.keys(value).sort();
  const canonical = [...expected].sort();
  if (actual.length !== canonical.length || actual.some((key, index) => key !== canonical[index])) {
    throw new InvalidPointBatchProtocolError(`${label} has an unexpected field set.`);
  }
}

function uuid(value: unknown, label: string): string {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw new InvalidPointBatchProtocolError(`${label} must be an RFC 4122 UUID.`);
  }
  return value.toLowerCase();
}

function identifier(value: unknown, label: string, maximum: number): string {
  if (
    typeof value !== "string"
    || value.length < 1
    || value.length > maximum
    || value.trim() !== value
  ) {
    throw new InvalidPointBatchProtocolError(`${label} must be a bounded trimmed string.`);
  }
  return value;
}

function integer(value: unknown, label: string, minimum = 0, maximum = MAX_POINT_SEQUENCE): number {
  if (!Number.isSafeInteger(value) || Number(value) < minimum || Number(value) > maximum) {
    throw new InvalidPointBatchProtocolError(`${label} must be a bounded safe integer.`);
  }
  return Number(value);
}

function finite(
  value: unknown,
  label: string,
  minimum = -1_000_000_000,
  maximum = 1_000_000_000
): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < minimum || value > maximum) {
    throw new InvalidPointBatchProtocolError(`${label} must be a bounded finite number.`);
  }
  return value;
}

function nullableFinite(value: unknown, label: string): number | null {
  return value === null ? null : finite(value, label);
}

function timestamp(value: unknown, label: string): string {
  if (typeof value !== "string" || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) {
    throw new InvalidPointBatchProtocolError(`${label} must be timezone-aware.`);
  }
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) {
    throw new InvalidPointBatchProtocolError(`${label} must be a valid timestamp.`);
  }
  return new Date(parsed).toISOString();
}

function nullableString(value: unknown, label: string, maximum: number): string | null {
  if (value === null) return null;
  return identifier(value, label, maximum);
}

function recorderPoint(command: RecorderOutboxCommandV1): PointBatchPointV1 {
  if (command.kind !== "recorder_point_create") {
    throw new InvalidPointBatchProtocolError("Only recorder point commands can enter a point batch.");
  }
  const body = command.body;
  const hikeId = uuid(command.hikeId, "point hike_id");
  const deviceSessionId = identifier(body.deviceSessionId, "point device_session_id", 128);
  const sequence = integer(body.sequence, "point sequence");
  const segmentId = identifier(body.segmentId, "point segment_id", 128);
  const accepted = body.accepted;
  if (typeof accepted !== "boolean") {
    throw new InvalidPointBatchProtocolError("point accepted must be boolean.");
  }
  const rejectionReason = nullableString(body.rejectionReason, "point rejection_reason", 256);
  const normalizationError = body.normalizationError;
  if (normalizationError !== null && normalizationError !== "invalid_timestamp") {
    throw new InvalidPointBatchProtocolError("point normalization_error is invalid.");
  }
  if (accepted && (rejectionReason !== null || normalizationError !== null)) {
    throw new InvalidPointBatchProtocolError("Accepted points cannot carry rejection evidence.");
  }
  if (!accepted && rejectionReason === null) {
    throw new InvalidPointBatchProtocolError("Rejected points require a rejection reason.");
  }
  const point: PointBatchPointV1 = {
    schema_version: POINT_BATCH_PROTOCOL_VERSION,
    id: `${hikeId}:${deviceSessionId}:${sequence}`,
    hike_id: hikeId,
    device_session_id: deviceSessionId,
    sequence,
    segment_id: segmentId,
    lat: finite(body.latitude, "point lat"),
    lng: finite(body.longitude, "point lng"),
    altitude: nullableFinite(body.altitudeM, "point altitude"),
    observed_at: timestamp(body.observedAt, "point observed_at"),
    received_at: timestamp(body.receivedAt, "point received_at"),
    horizontal_accuracy_m: nullableFinite(body.horizontalAccuracyM, "point horizontal_accuracy_m"),
    vertical_accuracy_m: nullableFinite(body.verticalAccuracyM, "point vertical_accuracy_m"),
    speed_m_s: nullableFinite(body.speedMps, "point speed_m_s"),
    heading_degrees: nullableFinite(body.headingDegrees, "point heading_degrees"),
    accepted,
    rejection_reason: rejectionReason,
    processing_version: identifier(body.processingVersion, "point processing_version", 64),
    provider_timestamp_raw: body.providerTimestampRaw === null
      ? null
      : identifier(body.providerTimestampRaw, "point provider_timestamp_raw", 256),
    normalization_error: normalizationError,
  };
  if (point.id.length > 192) {
    throw new InvalidPointBatchProtocolError("Canonical point id exceeds the protocol bound.");
  }
  if (accepted) {
    finite(point.lat, "accepted point lat", -90, 90);
    finite(point.lng, "accepted point lng", -180, 180);
    if (point.altitude !== null) finite(point.altitude, "accepted point altitude", -500, 10_000);
    if (point.horizontal_accuracy_m !== null) {
      finite(point.horizontal_accuracy_m, "accepted point horizontal_accuracy_m", 0, 100_000);
    }
    if (point.vertical_accuracy_m !== null) {
      finite(point.vertical_accuracy_m, "accepted point vertical_accuracy_m", 0, 100_000);
    }
    if (point.speed_m_s !== null) finite(point.speed_m_s, "accepted point speed_m_s", 0, 500);
    if (point.heading_degrees !== null) {
      finite(point.heading_degrees, "accepted point heading_degrees", 0, 360);
    }
  }
  return point;
}

function float64Hex(value: number): string {
  if (!Number.isFinite(value)) {
    throw new InvalidPointBatchProtocolError("Point checksum cannot encode a non-finite float.");
  }
  if (Object.is(value, -0) || value === 0) return "0000000000000000";
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setFloat64(0, value, false);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function sortedJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortedJson);
  if (!isObject(value)) return value;
  const result: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const key of Object.keys(value).sort()) result[key] = sortedJson(value[key]);
  return result;
}

export function canonicalPointBatchChecksumString(
  clientHikeId: string,
  batch: Omit<PointBatchRequestV1, "checksum"> | PointBatchRequestV1
): string {
  const canonicalPoints = batch.points.map((point) => {
    const result = { ...point } as Record<string, unknown>;
    for (const field of FLOAT_FIELDS) {
      const value = point[field];
      result[field] = value === null ? null : `f64:${float64Hex(value)}`;
    }
    return result;
  });
  const wrapper = {
    algorithm: POINT_BATCH_CHECKSUM_ALGORITHM,
    batch: {
      batch_id: uuid(batch.batch_id, "batch_id"),
      device_session_id: batch.device_session_id,
      first_sequence: batch.first_sequence,
      last_sequence: batch.last_sequence,
      points: canonicalPoints,
    },
    client_hike_id: uuid(clientHikeId, "client_hike_id"),
  };
  return JSON.stringify(sortedJson(wrapper));
}

export async function calculatePointBatchChecksum(
  clientHikeId: string,
  batch: Omit<PointBatchRequestV1, "checksum"> | PointBatchRequestV1
): Promise<string> {
  return Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    canonicalPointBatchChecksumString(clientHikeId, batch)
  );
}

export async function buildPointBatchRequest(
  clientHikeId: string,
  batchId: string,
  commands: readonly RecorderOutboxCommandV1[]
): Promise<PointBatchRequestV1> {
  if (commands.length < 1 || commands.length > MAX_POINT_BATCH_SIZE) {
    throw new InvalidPointBatchProtocolError("Point batches must contain 1 to 200 commands.");
  }
  const hikeId = uuid(clientHikeId, "client_hike_id");
  const points = commands.map(recorderPoint);
  const first = points[0];
  const last = points.at(-1)!;
  if (
    points.some((point, index) => (
      point.hike_id !== hikeId
      || point.device_session_id !== first.device_session_id
      || point.sequence !== first.sequence + index
    ))
  ) {
    throw new InvalidPointBatchProtocolError(
      "Point batches must be one hike/device session with a contiguous ordered range."
    );
  }
  const draft = {
    batch_id: uuid(batchId, "batch_id"),
    device_session_id: first.device_session_id,
    first_sequence: first.sequence,
    last_sequence: last.sequence,
    points,
  };
  return {
    ...draft,
    checksum: await calculatePointBatchChecksum(hikeId, draft),
  };
}

function parseCanonicalPoint(value: unknown): PointBatchPointV1 {
  if (!isObject(value)) throw new InvalidPointBatchProtocolError("Point batch point must be an object.");
  exactKeys(value, [
    "schema_version", "id", "hike_id", "device_session_id", "sequence", "segment_id",
    "lat", "lng", "altitude", "observed_at", "received_at", "horizontal_accuracy_m",
    "vertical_accuracy_m", "speed_m_s", "heading_degrees", "accepted", "rejection_reason",
    "processing_version", "provider_timestamp_raw", "normalization_error",
  ], "Point batch point");
  const hikeId = uuid(value.hike_id, "point hike_id");
  const deviceSessionId = identifier(value.device_session_id, "point device_session_id", 128);
  const sequence = integer(value.sequence, "point sequence");
  const accepted = value.accepted;
  if (typeof accepted !== "boolean") throw new InvalidPointBatchProtocolError("point accepted must be boolean.");
  const rejectionReason = nullableString(value.rejection_reason, "point rejection_reason", 256);
  const normalizationError = value.normalization_error;
  if (normalizationError !== null && normalizationError !== "invalid_timestamp") {
    throw new InvalidPointBatchProtocolError("point normalization_error is invalid.");
  }
  if (accepted && (rejectionReason !== null || normalizationError !== null)) {
    throw new InvalidPointBatchProtocolError("Accepted points cannot carry rejection evidence.");
  }
  if (!accepted && rejectionReason === null) {
    throw new InvalidPointBatchProtocolError("Rejected points require a rejection reason.");
  }
  if (value.schema_version !== 1) {
    throw new InvalidPointBatchProtocolError("point schema_version must be 1.");
  }
  const observedAt = timestamp(value.observed_at, "point observed_at");
  const receivedAt = timestamp(value.received_at, "point received_at");
  if (observedAt !== value.observed_at || receivedAt !== value.received_at) {
    throw new InvalidPointBatchProtocolError("Persisted point batch timestamps must be canonical UTC milliseconds.");
  }
  const point: PointBatchPointV1 = {
    schema_version: 1,
    id: identifier(value.id, "point id", 192),
    hike_id: hikeId,
    device_session_id: deviceSessionId,
    sequence,
    segment_id: identifier(value.segment_id, "point segment_id", 128),
    lat: finite(value.lat, "point lat"),
    lng: finite(value.lng, "point lng"),
    altitude: nullableFinite(value.altitude, "point altitude"),
    observed_at: observedAt,
    received_at: receivedAt,
    horizontal_accuracy_m: nullableFinite(value.horizontal_accuracy_m, "point horizontal_accuracy_m"),
    vertical_accuracy_m: nullableFinite(value.vertical_accuracy_m, "point vertical_accuracy_m"),
    speed_m_s: nullableFinite(value.speed_m_s, "point speed_m_s"),
    heading_degrees: nullableFinite(value.heading_degrees, "point heading_degrees"),
    accepted,
    rejection_reason: rejectionReason,
    processing_version: identifier(value.processing_version, "point processing_version", 64),
    provider_timestamp_raw: value.provider_timestamp_raw === null
      ? null
      : identifier(value.provider_timestamp_raw, "point provider_timestamp_raw", 256),
    normalization_error: normalizationError,
  };
  if (point.id !== `${hikeId}:${deviceSessionId}:${sequence}`) {
    throw new InvalidPointBatchProtocolError("Point id does not match its canonical identity.");
  }
  if (accepted) {
    finite(point.lat, "accepted point lat", -90, 90);
    finite(point.lng, "accepted point lng", -180, 180);
    if (point.altitude !== null) finite(point.altitude, "accepted point altitude", -500, 10_000);
    if (point.horizontal_accuracy_m !== null) finite(point.horizontal_accuracy_m, "accepted point horizontal_accuracy_m", 0, 100_000);
    if (point.vertical_accuracy_m !== null) finite(point.vertical_accuracy_m, "accepted point vertical_accuracy_m", 0, 100_000);
    if (point.speed_m_s !== null) finite(point.speed_m_s, "accepted point speed_m_s", 0, 500);
    if (point.heading_degrees !== null) finite(point.heading_degrees, "accepted point heading_degrees", 0, 360);
  }
  return point;
}

export function parsePointBatchRequest(value: unknown): PointBatchRequestV1 {
  if (!isObject(value)) throw new InvalidPointBatchProtocolError("Point batch request must be an object.");
  exactKeys(value, [
    "batch_id", "device_session_id", "first_sequence", "last_sequence", "checksum", "points",
  ], "Point batch request");
  if (!Array.isArray(value.points) || value.points.length < 1 || value.points.length > MAX_POINT_BATCH_SIZE) {
    throw new InvalidPointBatchProtocolError("Point batch points must contain 1 to 200 entries.");
  }
  const batchId = uuid(value.batch_id, "batch_id");
  const deviceSessionId = identifier(value.device_session_id, "batch device_session_id", 128);
  const first = integer(value.first_sequence, "batch first_sequence");
  const last = integer(value.last_sequence, "batch last_sequence");
  if (typeof value.checksum !== "string" || !CHECKSUM_PATTERN.test(value.checksum)) {
    throw new InvalidPointBatchProtocolError("Point batch checksum is invalid.");
  }
  const points = value.points.map(parseCanonicalPoint);
  if (
    last !== first + points.length - 1
    || points.some((point, index) => (
      point.sequence !== first + index
      || point.device_session_id !== deviceSessionId
      || point.hike_id !== points[0].hike_id
    ))
  ) {
    throw new InvalidPointBatchProtocolError("Point batch range or identity is not contiguous.");
  }
  return {
    batch_id: batchId,
    device_session_id: deviceSessionId,
    first_sequence: first,
    last_sequence: last,
    checksum: value.checksum,
    points,
  };
}

export async function parseStoredPointBatchRequest(
  serialized: string,
  expectedHikeId: string
): Promise<PointBatchRequestV1> {
  let decoded: unknown;
  try {
    decoded = JSON.parse(serialized) as unknown;
  } catch {
    throw new InvalidPointBatchProtocolError("Persisted point batch request is not valid JSON.");
  }
  const batch = parsePointBatchRequest(decoded);
  const hikeId = uuid(expectedHikeId, "persisted batch hike_id");
  if (batch.points.some((point) => point.hike_id !== hikeId)) {
    throw new InvalidPointBatchProtocolError("Persisted point batch hike identity disagrees with its row.");
  }
  if (await calculatePointBatchChecksum(hikeId, batch) !== batch.checksum) {
    throw new InvalidPointBatchProtocolError("Persisted point batch checksum does not match its request bytes.");
  }
  return batch;
}

function parseReceipt(value: unknown): PointBatchReceiptV1 {
  if (!isObject(value)) throw new InvalidPointBatchProtocolError("Point batch receipt must be an object.");
  exactKeys(value, [
    "batch_id", "device_session_id", "first_sequence", "last_sequence", "point_count",
    "accepted_count", "rejected_count", "checksum",
  ], "Point batch receipt");
  const first = integer(value.first_sequence, "receipt first_sequence");
  const last = integer(value.last_sequence, "receipt last_sequence");
  const count = integer(value.point_count, "receipt point_count", 1, MAX_POINT_BATCH_SIZE);
  const accepted = integer(value.accepted_count, "receipt accepted_count", 0, MAX_POINT_BATCH_SIZE);
  const rejected = integer(value.rejected_count, "receipt rejected_count", 0, MAX_POINT_BATCH_SIZE);
  if (last - first + 1 !== count || accepted + rejected !== count) {
    throw new InvalidPointBatchProtocolError("Point batch receipt range/counts disagree.");
  }
  if (typeof value.checksum !== "string" || !CHECKSUM_PATTERN.test(value.checksum)) {
    throw new InvalidPointBatchProtocolError("Point batch receipt checksum is invalid.");
  }
  return {
    batch_id: uuid(value.batch_id, "receipt batch_id"),
    device_session_id: identifier(value.device_session_id, "receipt device_session_id", 128),
    first_sequence: first,
    last_sequence: last,
    point_count: count,
    accepted_count: accepted,
    rejected_count: rejected,
    checksum: value.checksum,
  };
}

export function parsePointBatchAck(value: unknown): PointBatchAckV1 {
  if (!isObject(value)) throw new InvalidPointBatchProtocolError("Point batch acknowledgement must be an object.");
  exactKeys(value, [
    "batch_id", "device_session_id", "first_sequence", "last_sequence", "point_count",
    "accepted_count", "rejected_count", "checksum", "latest_sequence", "next_sequence",
  ], "Point batch acknowledgement");
  const receipt = parseReceipt(Object.fromEntries(
    Object.entries(value).filter(([key]) => key !== "latest_sequence" && key !== "next_sequence")
  ));
  const latest = integer(value.latest_sequence, "ack latest_sequence");
  const next = integer(value.next_sequence, "ack next_sequence", 1, MAX_POINT_SEQUENCE + 1);
  if (latest !== receipt.last_sequence || next !== receipt.last_sequence + 1) {
    throw new InvalidPointBatchProtocolError("Point batch acknowledgement sequence proof is inconsistent.");
  }
  return { ...receipt, latest_sequence: latest, next_sequence: next };
}

export function parseHikeSyncState(value: unknown): HikeSyncStateV1 {
  if (!isObject(value)) throw new InvalidPointBatchProtocolError("Hike sync state must be an object.");
  exactKeys(value, [
    "client_hike_id", "hike_version", "lifecycle", "latest_sequence", "next_sequence",
    "final_sequence", "batch_count", "point_count", "accepted_count", "rejected_count",
    "receipts", "has_more", "continuation_after_sequence",
  ], "Hike sync state");
  const latest = value.latest_sequence === null ? null : integer(value.latest_sequence, "sync latest_sequence");
  const next = integer(value.next_sequence, "sync next_sequence", 0, MAX_POINT_SEQUENCE + 1);
  if (next !== (latest === null ? 0 : latest + 1)) {
    throw new InvalidPointBatchProtocolError("Hike sync next_sequence does not follow latest_sequence.");
  }
  if (!Array.isArray(value.receipts) || value.receipts.length > MAX_POINT_BATCH_SIZE) {
    throw new InvalidPointBatchProtocolError("Hike sync receipts must be a bounded array.");
  }
  const receipts = value.receipts.map(parseReceipt);
  for (let index = 1; index < receipts.length; index += 1) {
    if (receipts[index].first_sequence !== receipts[index - 1].last_sequence + 1) {
      throw new InvalidPointBatchProtocolError("Hike sync receipt page is not contiguous.");
    }
  }
  const batchCount = integer(value.batch_count, "sync batch_count", 0, MAX_POINT_SEQUENCE);
  const pointCount = integer(value.point_count, "sync point_count", 0, MAX_POINT_SEQUENCE + 1);
  const acceptedCount = integer(value.accepted_count, "sync accepted_count", 0, MAX_POINT_SEQUENCE + 1);
  const rejectedCount = integer(value.rejected_count, "sync rejected_count", 0, MAX_POINT_SEQUENCE + 1);
  if (acceptedCount + rejectedCount !== pointCount || (latest === null ? pointCount !== 0 : pointCount !== latest + 1)) {
    throw new InvalidPointBatchProtocolError("Hike sync cumulative counts are inconsistent.");
  }
  if (typeof value.has_more !== "boolean") {
    throw new InvalidPointBatchProtocolError("Hike sync has_more must be boolean.");
  }
  const continuation = value.continuation_after_sequence === null
    ? null
    : integer(value.continuation_after_sequence, "sync continuation_after_sequence");
  if (
    (value.has_more && (receipts.length === 0 || continuation !== receipts.at(-1)!.last_sequence))
    || (!value.has_more && continuation !== null)
  ) {
    throw new InvalidPointBatchProtocolError("Hike sync continuation cursor is inconsistent.");
  }
  const lifecycle = value.lifecycle;
  if (![
    "recording", "paused", "interrupted", "sync_pending", "synced", "discarded", "deleted",
  ].includes(String(lifecycle))) {
    throw new InvalidPointBatchProtocolError("Hike sync lifecycle is invalid.");
  }
  return {
    client_hike_id: uuid(value.client_hike_id, "sync client_hike_id"),
    hike_version: integer(value.hike_version, "sync hike_version", 1, 2_147_483_647),
    lifecycle: lifecycle as HikeSyncStateV1["lifecycle"],
    latest_sequence: latest,
    next_sequence: next,
    final_sequence: value.final_sequence === null
      ? null
      : integer(value.final_sequence, "sync final_sequence"),
    batch_count: batchCount,
    point_count: pointCount,
    accepted_count: acceptedCount,
    rejected_count: rejectedCount,
    receipts,
    has_more: value.has_more,
    continuation_after_sequence: continuation,
  };
}

export function pointBatchReceiptMatches(
  batch: PointBatchRequestV1,
  receipt: PointBatchReceiptV1
): boolean {
  const acceptedCount = batch.points.filter((point) => point.accepted).length;
  return receipt.batch_id === batch.batch_id
    && receipt.device_session_id === batch.device_session_id
    && receipt.first_sequence === batch.first_sequence
    && receipt.last_sequence === batch.last_sequence
    && receipt.point_count === batch.points.length
    && receipt.accepted_count === acceptedCount
    && receipt.rejected_count === batch.points.length - acceptedCount
    && receipt.checksum === batch.checksum;
}
