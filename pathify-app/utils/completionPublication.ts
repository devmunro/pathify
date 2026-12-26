import type { JsonObject, JsonValue } from "./database/outboxCodec";

export const COMPLETION_FINALIZATION_VERSION = 2 as const;
export const MAX_COMPLETION_EVENTS = 512;
export const MAX_COMPLETION_SECONDS = 6_048_000;
export const MAX_COMPLETION_SEQUENCE = 9_007_199_254_740_990;
export const MAX_COMPLETION_POINT_COUNT = MAX_COMPLETION_SEQUENCE + 1;

const MAX_DISTANCE_METERS = 2_000_000;
const MAX_ELEVATION_METERS = 20_000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const COMPLETION_LIFECYCLES = new Set([
  "draft",
  "preparing",
  "recording",
  "paused",
  "interrupted",
  "completed_local",
  "sync_pending",
]);
const COMPLETION_EVENT_TYPES = new Set([
  "recording_started",
  "paused",
  "resumed",
  "completed",
  "interrupted",
]);
const ELEVATION_SOURCES = new Set(["device", "barometer", "terrain", "fused", "unknown"]);

export type CompletionLifecycle =
  | "draft"
  | "preparing"
  | "recording"
  | "paused"
  | "interrupted"
  | "completed_local"
  | "sync_pending";

export type CompletionEventType =
  | "recording_started"
  | "paused"
  | "resumed"
  | "completed"
  | "interrupted";

export type CompletionEventV2 = Readonly<{
  event_id: string;
  event_order: number;
  segment_id: string;
  event_type: CompletionEventType;
  lifecycle_from: CompletionLifecycle | null;
  lifecycle_to: CompletionLifecycle;
  occurred_at: string;
  recorded_at: string;
}>;

export type CompletionMetricVersionV1 = Readonly<{
  distance_algorithm: string;
  elevation_algorithm: string;
  elevation_source: "device" | "barometer" | "terrain" | "fused" | "unknown";
  moving_time_algorithm: string;
  simplification_algorithm: string;
  calculated_at: string;
  point_sequence: number | null;
}>;

export type CompletionMetricsV1 = Readonly<{
  schema_version: 1;
  state: "provisional" | "canonical";
  distance_m: number;
  elapsed_time_s: number;
  moving_time_s: number;
  paused_time_s: number;
  elevation_gain_m: number;
  elevation_loss_m: number;
  highest_altitude_m: number | null;
  lowest_altitude_m: number | null;
  point_count: number;
  version: CompletionMetricVersionV1;
}>;

export type RecorderFinalizationV2Body = Readonly<{
  owner_id: string;
  client_hike_id: string;
  finalization_id: string;
  finalization_version: typeof COMPLETION_FINALIZATION_VERSION;
  expected_hike_version: number;
  title: string;
  notes: string | null;
  end_time: string;
  final_sequence: number | null;
  route_id: string | null;
  route_version: string | null;
  events: readonly CompletionEventV2[];
  provisional_metrics: CompletionMetricsV1 & Readonly<{ state: "provisional" }>;
  component_fact_ids: readonly string[];
}>;

export type CompletedHikeSyncProof = Readonly<{
  schema_version: 1;
  id: string;
  client_hike_id: string;
  hike_version: 2;
  lifecycle: "synced";
  finalization_id: string;
  finalization_version: typeof COMPLETION_FINALIZATION_VERSION;
  final_sequence: number | null;
  latest_sequence: number | null;
  route_id: string | null;
  route_version: string | null;
  title: string;
  notes: string | null;
  start_time: string;
  end_time: string;
  metrics: CompletionMetricsV1 & Readonly<{ state: "canonical" }>;
  current_metric_revision_id: string;
  terrain_tags: readonly string[];
  created_at: string;
  updated_at: string;
}>;

export class InvalidCompletionPublicationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidCompletionPublicationError";
  }
}

function plainObject(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new InvalidCompletionPublicationError(`${label} must be an object.`);
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new InvalidCompletionPublicationError(`${label} must be a plain object.`);
  }
  return value as Record<string, unknown>;
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[], label: string): void {
  const expected = new Set(keys);
  const missing = keys.find((key) => !Object.prototype.hasOwnProperty.call(value, key));
  if (missing) throw new InvalidCompletionPublicationError(`${label} is missing ${missing}.`);
  const extra = Object.keys(value).find((key) => !expected.has(key));
  if (extra) throw new InvalidCompletionPublicationError(`${label} contains unsupported field ${extra}.`);
}

function boundedString(value: unknown, label: string, maximum: number, visible = true): string {
  if (
    typeof value !== "string"
    || value.length === 0
    || value.length > maximum
    || value.trim() !== value
    || (visible && value.trim().length === 0)
  ) {
    throw new InvalidCompletionPublicationError(`${label} must be a bounded, trimmed string.`);
  }
  return value;
}

function nullableString(value: unknown, label: string, maximum: number): string | null {
  if (value === null) return null;
  return boundedString(value, label, maximum);
}

function boundedText(value: unknown, label: string, maximum: number): string {
  if (typeof value !== "string" || value.length > maximum) {
    throw new InvalidCompletionPublicationError(`${label} must be a bounded string.`);
  }
  return value;
}

function uuid(value: unknown, label: string): string {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw new InvalidCompletionPublicationError(`${label} must be an RFC 4122 UUID.`);
  }
  return value;
}

function awareTimestamp(value: unknown, label: string): string {
  if (
    typeof value !== "string"
    || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)
    || !Number.isFinite(Date.parse(value))
  ) {
    throw new InvalidCompletionPublicationError(`${label} must be a timezone-aware timestamp.`);
  }
  return value;
}

function safeInteger(value: unknown, label: string, minimum: number, maximum: number): number {
  if (!Number.isSafeInteger(value) || Number(value) < minimum || Number(value) > maximum) {
    throw new InvalidCompletionPublicationError(`${label} must be an integer between ${minimum} and ${maximum}.`);
  }
  return Number(value);
}

function boundedNumber(value: unknown, label: string, minimum: number, maximum: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < minimum || value > maximum) {
    throw new InvalidCompletionPublicationError(`${label} must be between ${minimum} and ${maximum}.`);
  }
  return value;
}

function nullableSequence(value: unknown, label: string): number | null {
  if (value === null) return null;
  return safeInteger(value, label, 0, MAX_COMPLETION_SEQUENCE);
}

function lifecycle(value: unknown, label: string): CompletionLifecycle {
  if (typeof value !== "string" || !COMPLETION_LIFECYCLES.has(value)) {
    throw new InvalidCompletionPublicationError(`${label} is not a completion lifecycle.`);
  }
  return value as CompletionLifecycle;
}

function eventType(value: unknown, label: string): CompletionEventType {
  if (typeof value !== "string" || !COMPLETION_EVENT_TYPES.has(value)) {
    throw new InvalidCompletionPublicationError(`${label} is not a completion event type.`);
  }
  return value as CompletionEventType;
}

function parseMetricVersion(value: unknown, label: string): CompletionMetricVersionV1 {
  const object = plainObject(value, label);
  exactKeys(object, [
    "distance_algorithm",
    "elevation_algorithm",
    "elevation_source",
    "moving_time_algorithm",
    "simplification_algorithm",
    "calculated_at",
    "point_sequence",
  ], label);
  if (typeof object.elevation_source !== "string" || !ELEVATION_SOURCES.has(object.elevation_source)) {
    throw new InvalidCompletionPublicationError(`${label}.elevation_source is unsupported.`);
  }
  return {
    distance_algorithm: boundedString(object.distance_algorithm, `${label}.distance_algorithm`, 64),
    elevation_algorithm: boundedString(object.elevation_algorithm, `${label}.elevation_algorithm`, 64),
    elevation_source: object.elevation_source as CompletionMetricVersionV1["elevation_source"],
    moving_time_algorithm: boundedString(object.moving_time_algorithm, `${label}.moving_time_algorithm`, 64),
    simplification_algorithm: boundedString(
      object.simplification_algorithm,
      `${label}.simplification_algorithm`,
      64
    ),
    calculated_at: awareTimestamp(object.calculated_at, `${label}.calculated_at`),
    point_sequence: nullableSequence(object.point_sequence, `${label}.point_sequence`),
  };
}

function parseMetrics(
  value: unknown,
  expectedState: "provisional" | "canonical",
  label: string
): CompletionMetricsV1 {
  const object = plainObject(value, label);
  exactKeys(object, [
    "schema_version",
    "state",
    "distance_m",
    "elapsed_time_s",
    "moving_time_s",
    "paused_time_s",
    "elevation_gain_m",
    "elevation_loss_m",
    "highest_altitude_m",
    "lowest_altitude_m",
    "point_count",
    "version",
  ], label);
  if (object.schema_version !== 1 || object.state !== expectedState) {
    throw new InvalidCompletionPublicationError(`${label} has an unsupported schema or state.`);
  }
  const elapsed = safeInteger(object.elapsed_time_s, `${label}.elapsed_time_s`, 0, MAX_COMPLETION_SECONDS);
  const moving = safeInteger(object.moving_time_s, `${label}.moving_time_s`, 0, MAX_COMPLETION_SECONDS);
  const paused = safeInteger(object.paused_time_s, `${label}.paused_time_s`, 0, MAX_COMPLETION_SECONDS);
  if (elapsed !== moving + paused) {
    throw new InvalidCompletionPublicationError(`${label} elapsed time must equal moving plus paused time.`);
  }
  const highest = object.highest_altitude_m === null
    ? null
    : boundedNumber(object.highest_altitude_m, `${label}.highest_altitude_m`, -500, 10_000);
  const lowest = object.lowest_altitude_m === null
    ? null
    : boundedNumber(object.lowest_altitude_m, `${label}.lowest_altitude_m`, -500, 10_000);
  if (highest !== null && lowest !== null && highest < lowest) {
    throw new InvalidCompletionPublicationError(`${label} highest altitude cannot be below lowest altitude.`);
  }
  const pointCount = safeInteger(object.point_count, `${label}.point_count`, 0, MAX_COMPLETION_POINT_COUNT);
  const version = parseMetricVersion(object.version, `${label}.version`);
  if ((pointCount === 0) !== (version.point_sequence === null)) {
    throw new InvalidCompletionPublicationError(`${label} point count and point sequence disagree.`);
  }
  return {
    schema_version: 1,
    state: expectedState,
    distance_m: boundedNumber(object.distance_m, `${label}.distance_m`, 0, MAX_DISTANCE_METERS),
    elapsed_time_s: elapsed,
    moving_time_s: moving,
    paused_time_s: paused,
    elevation_gain_m: boundedNumber(object.elevation_gain_m, `${label}.elevation_gain_m`, 0, MAX_ELEVATION_METERS),
    elevation_loss_m: boundedNumber(object.elevation_loss_m, `${label}.elevation_loss_m`, 0, MAX_ELEVATION_METERS),
    highest_altitude_m: highest,
    lowest_altitude_m: lowest,
    point_count: pointCount,
    version,
  };
}

function parseEvents(value: unknown, endTime: string): readonly CompletionEventV2[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > MAX_COMPLETION_EVENTS) {
    throw new InvalidCompletionPublicationError("completion events must contain between 2 and 512 entries.");
  }
  const events = value.map((raw, index): CompletionEventV2 => {
    const object = plainObject(raw, `events[${index}]`);
    exactKeys(object, [
      "event_id",
      "event_order",
      "segment_id",
      "event_type",
      "lifecycle_from",
      "lifecycle_to",
      "occurred_at",
      "recorded_at",
    ], `events[${index}]`);
    const occurredAt = awareTimestamp(object.occurred_at, `events[${index}].occurred_at`);
    const recordedAt = awareTimestamp(object.recorded_at, `events[${index}].recorded_at`);
    if (Date.parse(recordedAt) < Date.parse(occurredAt)) {
      throw new InvalidCompletionPublicationError(`events[${index}] was recorded before it occurred.`);
    }
    return {
      event_id: boundedString(object.event_id, `events[${index}].event_id`, 128),
      event_order: safeInteger(object.event_order, `events[${index}].event_order`, 0, MAX_COMPLETION_EVENTS - 1),
      segment_id: boundedString(object.segment_id, `events[${index}].segment_id`, 128),
      event_type: eventType(object.event_type, `events[${index}].event_type`),
      lifecycle_from: object.lifecycle_from === null
        ? null
        : lifecycle(object.lifecycle_from, `events[${index}].lifecycle_from`),
      lifecycle_to: lifecycle(object.lifecycle_to, `events[${index}].lifecycle_to`),
      occurred_at: occurredAt,
      recorded_at: recordedAt,
    };
  });
  if (events.some((event, index) => event.event_order !== index)) {
    throw new InvalidCompletionPublicationError("completion event order must be contiguous from zero.");
  }
  if (new Set(events.map((event) => event.event_id)).size !== events.length) {
    throw new InvalidCompletionPublicationError("completion event IDs must be unique.");
  }
  if (events[0].event_type !== "recording_started" || events[0].lifecycle_to !== "recording") {
    throw new InvalidCompletionPublicationError("the first completion event must start recording.");
  }
  if (events[0].lifecycle_from !== null && !["draft", "preparing"].includes(events[0].lifecycle_from)) {
    throw new InvalidCompletionPublicationError("the recording start lifecycle is invalid.");
  }
  let current: CompletionLifecycle = "recording";
  let previousMs = Date.parse(events[0].occurred_at);
  for (let index = 1; index < events.length; index += 1) {
    const event = events[index];
    const occurredMs = Date.parse(event.occurred_at);
    if (occurredMs < previousMs) {
      throw new InvalidCompletionPublicationError("completion events must be chronological.");
    }
    previousMs = occurredMs;
    if (event.lifecycle_from !== current) {
      throw new InvalidCompletionPublicationError(`events[${index}] does not continue the lifecycle.`);
    }
    if (event.event_type === "paused" && current === "recording" && event.lifecycle_to === "paused") {
      current = "paused";
    } else if (
      event.event_type === "resumed"
      && (current === "paused" || current === "interrupted")
      && event.lifecycle_to === "recording"
    ) {
      current = "recording";
    } else if (
      event.event_type === "interrupted"
      && current === "recording"
      && event.lifecycle_to === "interrupted"
    ) {
      current = "interrupted";
    } else if (
      event.event_type === "completed"
      && index === events.length - 1
      && ["recording", "paused", "interrupted"].includes(current)
      && event.lifecycle_to === "completed_local"
    ) {
      current = "completed_local";
    } else {
      throw new InvalidCompletionPublicationError(`events[${index}] is not a valid lifecycle transition.`);
    }
  }
  const finalEvent = events.at(-1)!;
  if (finalEvent.event_type !== "completed" || Date.parse(finalEvent.occurred_at) !== Date.parse(endTime)) {
    throw new InvalidCompletionPublicationError("the final completion event must match end_time.");
  }
  if (Date.parse(endTime) - Date.parse(events[0].occurred_at) > MAX_COMPLETION_SECONDS * 1_000) {
    throw new InvalidCompletionPublicationError("completion duration exceeds the bounded contract.");
  }
  return events;
}

export function parseRecorderFinalizationV2Body(
  value: unknown,
  expectedOwnerId?: string,
  expectedHikeId?: string
): RecorderFinalizationV2Body {
  const object = plainObject(value, "recorder finalization body");
  exactKeys(object, [
    "owner_id",
    "client_hike_id",
    "finalization_id",
    "finalization_version",
    "expected_hike_version",
    "title",
    "notes",
    "end_time",
    "final_sequence",
    "route_id",
    "route_version",
    "events",
    "provisional_metrics",
    "component_fact_ids",
  ], "recorder finalization body");
  const ownerId = boundedString(object.owner_id, "owner_id", 512);
  const hikeId = uuid(object.client_hike_id, "client_hike_id");
  if (expectedOwnerId !== undefined && ownerId !== expectedOwnerId) {
    throw new InvalidCompletionPublicationError("finalization owner does not match its command envelope.");
  }
  if (expectedHikeId !== undefined && hikeId !== expectedHikeId) {
    throw new InvalidCompletionPublicationError("finalization hike does not match its command envelope.");
  }
  if (object.finalization_version !== COMPLETION_FINALIZATION_VERSION) {
    throw new InvalidCompletionPublicationError("finalization_version must be 2.");
  }
  const endTime = awareTimestamp(object.end_time, "end_time");
  const finalSequence = nullableSequence(object.final_sequence, "final_sequence");
  const events = parseEvents(object.events, endTime);
  const metrics = parseMetrics(object.provisional_metrics, "provisional", "provisional_metrics");
  if (metrics.version.point_sequence !== null && (
    finalSequence === null || metrics.version.point_sequence > finalSequence
  )) {
    throw new InvalidCompletionPublicationError("provisional point sequence exceeds final_sequence.");
  }
  if (metrics.point_count > 0 && finalSequence === null) {
    throw new InvalidCompletionPublicationError("point evidence requires a final_sequence.");
  }
  if (finalSequence !== null && metrics.point_count > finalSequence + 1) {
    throw new InvalidCompletionPublicationError("point_count exceeds the final observation range.");
  }
  if (!Array.isArray(object.component_fact_ids) || object.component_fact_ids.length !== events.length + 1) {
    throw new InvalidCompletionPublicationError("component facts must include every event and one summary.");
  }
  const componentFactIds = object.component_fact_ids.map((id, index) => (
    boundedString(id, `component_fact_ids[${index}]`, 512)
  ));
  if (new Set(componentFactIds).size !== componentFactIds.length) {
    throw new InvalidCompletionPublicationError("component fact IDs must be unique.");
  }
  return {
    owner_id: ownerId,
    client_hike_id: hikeId,
    finalization_id: uuid(object.finalization_id, "finalization_id"),
    finalization_version: COMPLETION_FINALIZATION_VERSION,
    expected_hike_version: safeInteger(
      object.expected_hike_version,
      "expected_hike_version",
      1,
      2_147_483_647
    ),
    title: boundedString(object.title, "title", 120),
    notes: object.notes === null ? null : boundedText(object.notes, "notes", 5_000),
    end_time: endTime,
    final_sequence: finalSequence,
    route_id: nullableString(object.route_id, "route_id", 128),
    route_version: nullableString(object.route_version, "route_version", 64),
    events,
    provisional_metrics: metrics as RecorderFinalizationV2Body["provisional_metrics"],
    component_fact_ids: componentFactIds,
  };
}

export function finalizationV2RequestBody(body: RecorderFinalizationV2Body): JsonObject {
  const validated = parseRecorderFinalizationV2Body(body, body.owner_id, body.client_hike_id);
  return {
    finalization_id: validated.finalization_id,
    finalization_version: validated.finalization_version,
    expected_hike_version: validated.expected_hike_version,
    title: validated.title,
    notes: validated.notes,
    end_time: validated.end_time,
    final_sequence: validated.final_sequence,
    route_id: validated.route_id,
    route_version: validated.route_version,
    events: validated.events as unknown as JsonValue[],
    provisional_metrics: validated.provisional_metrics as unknown as JsonObject,
  };
}

export function parseCompletedHikeSyncProof(
  value: unknown,
  commandBody: RecorderFinalizationV2Body
): CompletedHikeSyncProof {
  const command = parseRecorderFinalizationV2Body(
    commandBody,
    commandBody.owner_id,
    commandBody.client_hike_id
  );
  const object = plainObject(value, "completed hike response");
  exactKeys(object, [
    "schema_version",
    "id",
    "client_hike_id",
    "hike_version",
    "lifecycle",
    "finalization_id",
    "finalization_version",
    "final_sequence",
    "latest_sequence",
    "route_id",
    "route_version",
    "title",
    "notes",
    "start_time",
    "end_time",
    "metrics",
    "current_metric_revision_id",
    "terrain_tags",
    "created_at",
    "updated_at",
  ], "completed hike response");
  if (
    object.schema_version !== 1
    || object.hike_version !== 2
    || object.lifecycle !== "synced"
    || object.finalization_version !== COMPLETION_FINALIZATION_VERSION
  ) {
    throw new InvalidCompletionPublicationError("completed hike response has an unsupported version or lifecycle.");
  }
  const hikeId = uuid(object.client_hike_id, "response client_hike_id");
  const finalizationId = uuid(object.finalization_id, "response finalization_id");
  const finalSequence = nullableSequence(object.final_sequence, "response final_sequence");
  const latestSequence = nullableSequence(object.latest_sequence, "response latest_sequence");
  const endTime = awareTimestamp(object.end_time, "response end_time");
  const routeId = nullableString(object.route_id, "response route_id", 128);
  const routeVersion = nullableString(object.route_version, "response route_version", 64);
  const title = boundedString(object.title, "response title", 120);
  const notes = object.notes === null ? null : boundedText(object.notes, "response notes", 5_000);
  if (
    hikeId !== command.client_hike_id
    || finalizationId !== command.finalization_id
    || finalSequence !== command.final_sequence
    || latestSequence !== command.final_sequence
    || routeId !== command.route_id
    || routeVersion !== command.route_version
    || title !== command.title
    || notes !== command.notes
    || Date.parse(endTime) !== Date.parse(command.end_time)
  ) {
    throw new InvalidCompletionPublicationError("completed hike response does not match the immutable command.");
  }
  const metrics = parseMetrics(object.metrics, "canonical", "response metrics");
  if (metrics.version.point_sequence !== null && (
    finalSequence === null || metrics.version.point_sequence > finalSequence
  )) {
    throw new InvalidCompletionPublicationError("canonical point sequence exceeds final_sequence.");
  }
  if (!Array.isArray(object.terrain_tags) || object.terrain_tags.length > 20) {
    throw new InvalidCompletionPublicationError("response terrain_tags must be a bounded array.");
  }
  const terrainTags = object.terrain_tags.map((tag, index) => (
    boundedString(tag, `response terrain_tags[${index}]`, 64)
  ));
  return {
    schema_version: 1,
    id: boundedString(object.id, "response id", 128),
    client_hike_id: hikeId,
    hike_version: 2,
    lifecycle: "synced",
    finalization_id: finalizationId,
    finalization_version: COMPLETION_FINALIZATION_VERSION,
    final_sequence: finalSequence,
    latest_sequence: latestSequence,
    route_id: routeId,
    route_version: routeVersion,
    title,
    notes,
    start_time: awareTimestamp(object.start_time, "response start_time"),
    end_time: endTime,
    metrics: metrics as CompletedHikeSyncProof["metrics"],
    current_metric_revision_id: boundedString(
      object.current_metric_revision_id,
      "response current_metric_revision_id",
      36
    ),
    terrain_tags: terrainTags,
    created_at: awareTimestamp(object.created_at, "response created_at"),
    updated_at: awareTimestamp(object.updated_at, "response updated_at"),
  };
}
