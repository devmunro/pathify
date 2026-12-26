import { assertValidAccountId } from "@/utils/accountNamespace";
import { assertPlannedRouteUuid, parsePlannedRouteCreateBody } from "../plannedRouteProtocol";
import { isSafeApiRelativeEndpoint } from "@/utils/apiEndpoint";
import { parseRecorderFinalizationV2Body } from "@/utils/completionPublication";

export const OUTBOX_PAYLOAD_VERSION = 1 as const;

export const OUTBOX_COMMAND_KINDS = [
  "recorder_hike_create",
  "recorder_hike_update",
  "recorder_point_create",
  "recorder_segment_event_create",
  "recorder_summary_update",
  "planned_route_create",
  "planned_route_delete",
  "api_mutation",
] as const;

export type OutboxCommandKind = (typeof OUTBOX_COMMAND_KINDS)[number];
export type RecorderOutboxCommandKind = Extract<OutboxCommandKind, `recorder_${string}`>;
export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

export type RecorderOutboxCommandV1 = {
  version: typeof OUTBOX_PAYLOAD_VERSION;
  kind: RecorderOutboxCommandKind;
  ownerId: string;
  hikeId: string;
  body: JsonObject;
};

export type ApiMutationOutboxCommandV1 = {
  version: typeof OUTBOX_PAYLOAD_VERSION;
  kind: "api_mutation";
  ownerId: string;
  hikeId: null;
  method: "POST" | "PATCH" | "PUT" | "DELETE";
  endpoint: string;
  body: JsonObject;
};

export type RouteOutboxCommandV1 = {
  version: typeof OUTBOX_PAYLOAD_VERSION;
  kind: "planned_route_create" | "planned_route_delete";
  ownerId: string;
  hikeId: null;
  body: JsonObject;
};
export type OutboxCommandV1 = RecorderOutboxCommandV1 | ApiMutationOutboxCommandV1 | RouteOutboxCommandV1;

export class InvalidOutboxCommandError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidOutboxCommandError";
  }
}

const COMMAND_KIND_SET = new Set<string>(OUTBOX_COMMAND_KINDS);
const API_METHOD_SET = new Set<string>(["POST", "PATCH", "PUT", "DELETE"]);
const OWNER_ALIASES = ["ownerId", "owner_id"] as const;
const HIKE_ALIASES = ["hikeId", "hike_id", "client_hike_id"] as const;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function assertIdentifier(value: unknown, field: string, maximumLength = 512): asserts value is string {
  if (
    typeof value !== "string"
    || value.length === 0
    || value.length > maximumLength
    || value.trim() !== value
  ) {
    throw new InvalidOutboxCommandError(`${field} must be a non-empty, trimmed string.`);
  }
}

function assertUuid(value: unknown, field: string): asserts value is string {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw new InvalidOutboxCommandError(`${field} must be an RFC 4122 UUID.`);
  }
}

function assertAwareTimestamp(value: unknown, field: string): asserts value is string {
  if (
    typeof value !== "string"
    || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)
    || !Number.isFinite(Date.parse(value))
  ) {
    throw new InvalidOutboxCommandError(`${field} must be a timezone-aware timestamp.`);
  }
}

function assertOptionalBoundedString(
  value: unknown,
  field: string,
  maximumLength: number
): asserts value is string | null {
  if (value === null) return;
  if (
    typeof value !== "string"
    || value.length === 0
    || value.length > maximumLength
    || value.trim() !== value
  ) {
    throw new InvalidOutboxCommandError(`${field} must be null or a bounded, trimmed string.`);
  }
}

function assertOptionalBoundedNumber(
  value: unknown,
  field: string,
  maximum: number
): asserts value is number | undefined {
  if (value === undefined) return;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > maximum) {
    throw new InvalidOutboxCommandError(`${field} must be a finite number between 0 and ${maximum}.`);
  }
}

function assertJsonValue(value: unknown, path: string, ancestors: Set<object>): asserts value is JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new InvalidOutboxCommandError(`${path} contains a non-finite number.`);
    }
    return;
  }
  if (typeof value !== "object") {
    throw new InvalidOutboxCommandError(`${path} contains a value that cannot be represented as JSON.`);
  }
  if (ancestors.has(value)) {
    throw new InvalidOutboxCommandError(`${path} contains a circular reference.`);
  }
  ancestors.add(value);
  if (Array.isArray(value)) {
    let indexCount = 0;
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string") {
        throw new InvalidOutboxCommandError(`${path} contains a symbol-keyed array property.`);
      }
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, "value")) {
        throw new InvalidOutboxCommandError(`${path}.${key} must be a plain data property.`);
      }
      if (key === "length") {
        if (descriptor.enumerable) {
          throw new InvalidOutboxCommandError(`${path}.length must use the standard array descriptor.`);
        }
        continue;
      }
      const index = Number(key);
      if (
        !descriptor.enumerable
        || !Number.isSafeInteger(index)
        || index < 0
        || index >= value.length
        || String(index) !== key
      ) {
        throw new InvalidOutboxCommandError(`${path} contains a non-index array property ${key}.`);
      }
      indexCount += 1;
      assertJsonValue(descriptor.value, `${path}[${index}]`, ancestors);
    }
    if (indexCount !== value.length) {
      throw new InvalidOutboxCommandError(`${path} must be a dense JSON array without holes.`);
    }
  } else {
    if (!isPlainObject(value)) {
      throw new InvalidOutboxCommandError(`${path} must contain only plain JSON objects.`);
    }
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string") {
        throw new InvalidOutboxCommandError(`${path} contains a symbol-keyed property.`);
      }
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (
        !descriptor
        || !descriptor.enumerable
        || !Object.prototype.hasOwnProperty.call(descriptor, "value")
      ) {
        throw new InvalidOutboxCommandError(`${path}.${key} must be an enumerable data property.`);
      }
      assertJsonValue(descriptor.value, `${path}.${key}`, ancestors);
    }
  }
  ancestors.delete(value);
}

function assertBodyAliases(
  body: Record<string, unknown>,
  aliases: readonly string[],
  expected: string,
  label: string,
  requiredAlias: string
): void {
  if (!Object.prototype.hasOwnProperty.call(body, requiredAlias) || body[requiredAlias] !== expected) {
    throw new InvalidOutboxCommandError(
      `Recorder command body ${requiredAlias} must match the command ${label}.`
    );
  }
  const presentAliases = aliases.filter((alias) => Object.prototype.hasOwnProperty.call(body, alias));
  for (const alias of presentAliases) {
    if (body[alias] !== expected) {
      throw new InvalidOutboxCommandError(
        `Recorder command body ${alias} does not match the command ${label}.`
      );
    }
  }
}

function assertOnlyKeys(body: Record<string, unknown>, allowedKeys: readonly string[], kind: string): void {
  const allowed = new Set(allowedKeys);
  const unsupported = Object.keys(body).find((key) => !allowed.has(key));
  if (unsupported) {
    throw new InvalidOutboxCommandError(`${kind} body contains unsupported field ${unsupported}.`);
  }
}

function assertRequiredKeys(
  value: Record<string, unknown>,
  requiredKeys: readonly string[],
  label: string
): void {
  const missing = requiredKeys.find((key) => !Object.prototype.hasOwnProperty.call(value, key));
  if (missing) {
    throw new InvalidOutboxCommandError(`${label} is missing required field ${missing}.`);
  }
}

/**
 * Validates the durable wire representation before it crosses a SQLite boundary.
 * Recorder identities are intentionally repeated in the envelope and body: a
 * disagreement is corruption and must never be silently overwritten.
 */
export function assertOutboxCommand(command: unknown): asserts command is OutboxCommandV1 {
  if (!isPlainObject(command)) {
    throw new InvalidOutboxCommandError("Outbox command must be a plain object.");
  }
  // Validate descriptors before reading any field. This prevents accessors,
  // symbols, sparse arrays, or non-enumerable data from changing or vanishing
  // when the durable JSON representation is produced.
  assertJsonValue(command, "command", new Set<object>());
  assertRequiredKeys(command, ["version", "kind", "ownerId", "hikeId", "body"], "Outbox command");
  if (command.version !== OUTBOX_PAYLOAD_VERSION) {
    throw new InvalidOutboxCommandError(`Unsupported outbox payload version: ${String(command.version)}.`);
  }
  if (typeof command.kind !== "string" || !COMMAND_KIND_SET.has(command.kind)) {
    throw new InvalidOutboxCommandError(`Unsupported outbox command kind: ${String(command.kind)}.`);
  }
  try {
    assertValidAccountId(command.ownerId);
  } catch (error) {
    throw new InvalidOutboxCommandError(`Invalid outbox owner: ${String(error)}`);
  }
  if (!isPlainObject(command.body)) {
    throw new InvalidOutboxCommandError("Outbox command body must be a plain object.");
  }

  if (command.kind === "planned_route_create" || command.kind === "planned_route_delete") {
    assertOnlyKeys(command, ["version", "kind", "ownerId", "hikeId", "body"], command.kind);
    if (command.hikeId !== null) throw new InvalidOutboxCommandError("Route commands cannot reference a recorded hike.");
    try {
      if (command.kind === "planned_route_create") parsePlannedRouteCreateBody(command.body);
      else {
        assertOnlyKeys(command.body, ["client_route_id"], "planned_route_delete");
        assertPlannedRouteUuid(command.body.client_route_id);
      }
    } catch {
      throw new InvalidOutboxCommandError("Invalid planned route payload.");
    }
    return;
  }
  if (command.kind === "api_mutation") {
    assertRequiredKeys(command, ["method", "endpoint"], command.kind);
    assertOnlyKeys(
      command,
      ["version", "kind", "ownerId", "hikeId", "method", "endpoint", "body"],
      command.kind
    );
    if (command.hikeId !== null) {
      throw new InvalidOutboxCommandError("API mutation commands cannot claim a recorder hike identity.");
    }
    if (typeof command.method !== "string" || !API_METHOD_SET.has(command.method)) {
      throw new InvalidOutboxCommandError(`Unsupported API mutation method: ${String(command.method)}.`);
    }
    if (!isSafeApiRelativeEndpoint(command.endpoint)) {
      throw new InvalidOutboxCommandError("API mutation endpoint must be a query-free, same-origin API path.");
    }
    return;
  }

  assertOnlyKeys(command, ["version", "kind", "ownerId", "hikeId", "body"], command.kind);
  assertIdentifier(command.hikeId, "hikeId");
  assertUuid(command.hikeId, "recorder hikeId");
  assertBodyAliases(command.body, OWNER_ALIASES, command.ownerId as string, "ownerId", "owner_id");
  const requiredHikeAlias = command.kind === "recorder_summary_update"
    ? "hike_id"
    : command.kind === "recorder_hike_create" || command.kind === "recorder_hike_update"
      ? "client_hike_id"
      : "hikeId";
  assertBodyAliases(command.body, HIKE_ALIASES, command.hikeId, "hikeId", requiredHikeAlias);

  if (command.kind === "recorder_hike_create") {
    assertRequiredKeys(command.body, [
      "owner_id", "client_hike_id", "title", "description", "start_time", "route_id", "route_version",
    ], command.kind);
    assertOnlyKeys(command.body, [
      "owner_id", "ownerId", "client_hike_id", "hike_id", "hikeId",
      "title", "description", "start_time", "route_id", "route_version",
    ], command.kind);
    if (
      typeof command.body.title !== "string"
      || command.body.title.trim().length === 0
      || command.body.title.length > 120
    ) {
      throw new InvalidOutboxCommandError("Recorder hike create title must contain 1 to 120 characters.");
    }
    if (typeof command.body.description !== "string" || command.body.description.length > 5_000) {
      throw new InvalidOutboxCommandError("Recorder hike create description must be a bounded string.");
    }
    assertAwareTimestamp(command.body.start_time, "recorder hike create start_time");
    if (!Object.prototype.hasOwnProperty.call(command.body, "route_id")) {
      throw new InvalidOutboxCommandError("Recorder hike create body must explicitly carry route_id.");
    }
    if (!Object.prototype.hasOwnProperty.call(command.body, "route_version")) {
      throw new InvalidOutboxCommandError("Recorder hike create body must explicitly carry route_version.");
    }
    assertOptionalBoundedString(command.body.route_id, "recorder hike create route_id", 128);
    assertOptionalBoundedString(command.body.route_version, "recorder hike create route_version", 64);
    for (const unboundedField of ["path", "points", "coordinates", "observed_points"]) {
      if (Object.prototype.hasOwnProperty.call(command.body, unboundedField)) {
        throw new InvalidOutboxCommandError(
          `Recorder hike create body cannot embed unbounded ${unboundedField} data.`
        );
      }
    }
  }

  if (command.kind === "recorder_hike_update") {
    assertRequiredKeys(command.body, [
      "owner_id", "client_hike_id", "finalization_id", "finalization_version",
      "expected_hike_version", "end_time", "final_sequence",
    ], command.kind);
    if (command.body.finalization_version === 2) {
      try {
        parseRecorderFinalizationV2Body(command.body, command.ownerId as string, command.hikeId);
      } catch (error) {
        throw new InvalidOutboxCommandError(`Invalid recorder v2 finalization: ${String(error)}`);
      }
      return;
    }
    assertOnlyKeys(command.body, [
      "owner_id", "ownerId", "client_hike_id", "hike_id", "hikeId",
      "finalization_id", "finalization_version", "expected_hike_version",
      "end_time", "final_sequence", "distance_km", "duration_minutes", "elevation_gain_m",
    ], command.kind);
    assertUuid(command.body.finalization_id, "recorder hike finalization_id");
    if (command.body.finalization_version !== 1) {
      throw new InvalidOutboxCommandError("Recorder hike finalization_version must be 1.");
    }
    if (!Number.isSafeInteger(command.body.expected_hike_version) || Number(command.body.expected_hike_version) < 1) {
      throw new InvalidOutboxCommandError("Recorder expected_hike_version must be a positive integer.");
    }
    assertAwareTimestamp(command.body.end_time, "recorder hike end_time");
    if (
      command.body.final_sequence !== null
      && (!Number.isSafeInteger(command.body.final_sequence) || Number(command.body.final_sequence) < 0)
    ) {
      throw new InvalidOutboxCommandError("Recorder final_sequence must be null or a non-negative integer.");
    }
    // These provisional metrics were added to the V1 finalisation body after
    // the first migration shipped, so they stay optional for old durable rows.
    // Newly recorded completions always include all three.
    assertOptionalBoundedNumber(command.body.distance_km, "recorder distance_km", 2_000);
    assertOptionalBoundedNumber(command.body.duration_minutes, "recorder duration_minutes", 100_800);
    assertOptionalBoundedNumber(command.body.elevation_gain_m, "recorder elevation_gain_m", 20_000);
  }
}

function canonicalize(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value === null || typeof value !== "object") return value;
  // A null prototype keeps a legitimate JSON "__proto__" key as data rather
  // than invoking Object.prototype's legacy setter.
  const result = Object.create(null) as JsonObject;
  for (const key of Object.keys(value).sort()) result[key] = canonicalize(value[key]);
  return result;
}

export function encodeOutboxCommand(command: OutboxCommandV1): string {
  assertOutboxCommand(command);
  return JSON.stringify(canonicalize(command as unknown as JsonObject));
}

export function decodeOutboxCommand(serialized: string): OutboxCommandV1 {
  let decoded: unknown;
  try {
    decoded = JSON.parse(serialized) as unknown;
  } catch (error) {
    throw new InvalidOutboxCommandError(`Outbox payload is not valid JSON: ${String(error)}`);
  }
  assertOutboxCommand(decoded);
  return decoded;
}

export function isOutboxCommand(value: unknown): value is OutboxCommandV1 {
  try {
    assertOutboxCommand(value);
    return true;
  } catch {
    return false;
  }
}
