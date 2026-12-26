import type { PlannedRoutePayload } from "./plannedRoutePayload";

export const PLANNED_ROUTE_VERSION = 1 as const;
export const PLANNED_ROUTE_GEOMETRY_SOURCE = "mapbox_directions" as const;
export const PLANNED_ROUTE_ROUTING_PROFILE = "walking" as const;
export const MAX_PLANNED_ROUTE_POINTS = 2_000;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type PlannedRoutePointV1 = Readonly<{
  lat: number;
  lng: number;
  altitude: number | null;
}>;

export type PlannedRouteStartLocationV1 = Readonly<{
  type: "Point";
  coordinates: readonly [number, number];
}>;

export type PlannedRouteCreateBodyV1 = Readonly<{
  client_route_id: string;
  route_version: typeof PLANNED_ROUTE_VERSION;
  geometry_source: typeof PLANNED_ROUTE_GEOMETRY_SOURCE;
  routing_profile: typeof PLANNED_ROUTE_ROUTING_PROFILE;
  title: string;
  description: string;
  difficulty: number;
  terrain_tags: readonly string[];
  estimated_duration_minutes: number;
  distance_km: number;
  elevation_gain_m: number;
  path: readonly PlannedRoutePointV1[];
  start_location: PlannedRouteStartLocationV1;
  image_url: string | null;
}>;

export type RemotePlannedRouteV1 = Readonly<{
  serverRouteId: string;
  clientRouteId: string | null;
  routeVersion: typeof PLANNED_ROUTE_VERSION | null;
  geometrySource: typeof PLANNED_ROUTE_GEOMETRY_SOURCE | null;
  routingProfile: typeof PLANNED_ROUTE_ROUTING_PROFILE | null;
  title: string;
  description: string;
  difficulty: number;
  terrainTags: readonly string[];
  estimatedDurationMinutes: number;
  distanceKm: number;
  elevationGainM: number;
  path: readonly PlannedRoutePointV1[];
  startLocation: PlannedRouteStartLocationV1 | null;
  imageUrl: string | null;
  createdAt: string;
}>;

export class InvalidPlannedRouteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidPlannedRouteError";
  }
}

function object(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new InvalidPlannedRouteError(`${label} must be an object.`);
  }
  return value as Record<string, unknown>;
}

function exactKeys(value: Record<string, unknown>, expected: readonly string[], label: string): void {
  const actual = Object.keys(value).sort();
  const canonical = [...expected].sort();
  if (actual.length !== canonical.length || actual.some((key, index) => key !== canonical[index])) {
    throw new InvalidPlannedRouteError(`${label} has an unexpected field set.`);
  }
}

export function assertPlannedRouteUuid(value: unknown, label = "client_route_id"): string {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw new InvalidPlannedRouteError(`${label} must be an RFC 4122 UUID.`);
  }
  return value.toLowerCase();
}

function boundedString(value: unknown, label: string, maximum: number): string {
  if (
    typeof value !== "string"
    || value.length < 1
    || value.length > maximum
    || value.trim() !== value
  ) {
    throw new InvalidPlannedRouteError(`${label} must be a bounded, trimmed string.`);
  }
  return value;
}

function finite(value: unknown, label: string, minimum: number, maximum: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < minimum || value > maximum) {
    throw new InvalidPlannedRouteError(`${label} must be a bounded finite number.`);
  }
  return value;
}

function integer(value: unknown, label: string, minimum: number, maximum: number): number {
  if (!Number.isSafeInteger(value) || Number(value) < minimum || Number(value) > maximum) {
    throw new InvalidPlannedRouteError(`${label} must be a bounded integer.`);
  }
  return Number(value);
}

function timestamp(value: unknown, label: string): string {
  if (
    typeof value !== "string"
    || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)
    || !Number.isFinite(Date.parse(value))
  ) {
    throw new InvalidPlannedRouteError(`${label} must be a timezone-aware timestamp.`);
  }
  return new Date(Date.parse(value)).toISOString();
}

function routePoint(value: unknown, label: string, allowTimestamp: boolean): PlannedRoutePointV1 {
  const candidate = object(value, label);
  const keys = allowTimestamp && Object.prototype.hasOwnProperty.call(candidate, "timestamp")
    ? ["lat", "lng", "altitude", "timestamp"]
    : ["lat", "lng", "altitude"];
  exactKeys(candidate, keys, label);
  if (Object.prototype.hasOwnProperty.call(candidate, "timestamp") && candidate.timestamp !== null) {
    timestamp(candidate.timestamp, `${label}.timestamp`);
  }
  return {
    lat: finite(candidate.lat, `${label}.lat`, -90, 90),
    lng: finite(candidate.lng, `${label}.lng`, -180, 180),
    altitude: candidate.altitude === null
      ? null
      : finite(candidate.altitude, `${label}.altitude`, -500, 10_000),
  };
}

function routePath(value: unknown, label: string, allowTimestamp: boolean): readonly PlannedRoutePointV1[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > MAX_PLANNED_ROUTE_POINTS) {
    throw new InvalidPlannedRouteError(`${label} must contain 2 to ${MAX_PLANNED_ROUTE_POINTS} points.`);
  }
  return value.map((point, index) => routePoint(point, `${label}[${index}]`, allowTimestamp));
}

function startLocation(value: unknown, nullable: boolean): PlannedRouteStartLocationV1 | null {
  if (value === null && nullable) return null;
  const candidate = object(value, "start_location");
  exactKeys(candidate, ["type", "coordinates"], "start_location");
  if (candidate.type !== "Point" || !Array.isArray(candidate.coordinates) || candidate.coordinates.length !== 2) {
    throw new InvalidPlannedRouteError("start_location must be a GeoJSON Point.");
  }
  return {
    type: "Point",
    coordinates: [
      finite(candidate.coordinates[0], "start_location longitude", -180, 180),
      finite(candidate.coordinates[1], "start_location latitude", -90, 90),
    ],
  };
}

function terrainTags(value: unknown): readonly string[] {
  if (!Array.isArray(value) || value.length > 20) {
    throw new InvalidPlannedRouteError("terrain_tags must be a bounded array.");
  }
  return value.map((tag, index) => boundedString(tag, `terrain_tags[${index}]`, 64));
}

function imageUrl(value: unknown): string | null {
  if (value === null) return null;
  return boundedString(value, "image_url", 2_048);
}

const CREATE_BODY_KEYS = [
  "client_route_id", "route_version", "geometry_source", "routing_profile",
  "title", "description", "difficulty", "terrain_tags", "estimated_duration_minutes",
  "distance_km", "elevation_gain_m", "path", "start_location", "image_url",
] as const;

export function parsePlannedRouteCreateBody(value: unknown): PlannedRouteCreateBodyV1 {
  const candidate = object(value, "planned route create body");
  exactKeys(candidate, CREATE_BODY_KEYS, "planned route create body");
  if (
    candidate.route_version !== PLANNED_ROUTE_VERSION
    || candidate.geometry_source !== PLANNED_ROUTE_GEOMETRY_SOURCE
    || candidate.routing_profile !== PLANNED_ROUTE_ROUTING_PROFILE
  ) {
    throw new InvalidPlannedRouteError("planned route identity metadata is unsupported.");
  }
  const location = startLocation(candidate.start_location, false);
  if (!location) throw new InvalidPlannedRouteError("planned route start_location is required.");
  return {
    client_route_id: assertPlannedRouteUuid(candidate.client_route_id),
    route_version: PLANNED_ROUTE_VERSION,
    geometry_source: PLANNED_ROUTE_GEOMETRY_SOURCE,
    routing_profile: PLANNED_ROUTE_ROUTING_PROFILE,
    title: boundedString(candidate.title, "title", 120),
    description: boundedString(candidate.description, "description", 5_000),
    difficulty: integer(candidate.difficulty, "difficulty", 1, 5),
    terrain_tags: terrainTags(candidate.terrain_tags),
    estimated_duration_minutes: integer(
      candidate.estimated_duration_minutes,
      "estimated_duration_minutes",
      1,
      100_800
    ),
    distance_km: finite(candidate.distance_km, "distance_km", 0, 2_000),
    elevation_gain_m: finite(candidate.elevation_gain_m, "elevation_gain_m", 0, 20_000),
    path: routePath(candidate.path, "path", false),
    start_location: location,
    image_url: imageUrl(candidate.image_url),
  };
}

export function buildPlannedRouteCreateBody(
  clientRouteId: string,
  payload: PlannedRoutePayload
): PlannedRouteCreateBodyV1 {
  return parsePlannedRouteCreateBody({
    ...payload,
    client_route_id: assertPlannedRouteUuid(clientRouteId),
  });
}

const REMOTE_KEYS = [...CREATE_BODY_KEYS, "id", "created_at"] as const;

export function parseRemotePlannedRoute(value: unknown): RemotePlannedRouteV1 {
  const candidate = object(value, "remote planned route");
  exactKeys(candidate, REMOTE_KEYS, "remote planned route");
  const tuple = [
    candidate.client_route_id,
    candidate.route_version,
    candidate.geometry_source,
    candidate.routing_profile,
  ];
  const durable = tuple.every((entry) => entry !== null);
  if (!durable && !tuple.every((entry) => entry === null)) {
    throw new InvalidPlannedRouteError("remote planned route identity tuple is partial.");
  }
  if (
    durable
    && (
      candidate.route_version !== PLANNED_ROUTE_VERSION
      || candidate.geometry_source !== PLANNED_ROUTE_GEOMETRY_SOURCE
      || candidate.routing_profile !== PLANNED_ROUTE_ROUTING_PROFILE
    )
  ) {
    throw new InvalidPlannedRouteError("remote planned route identity metadata is unsupported.");
  }
  return {
    serverRouteId: boundedString(candidate.id, "remote route id", 512),
    clientRouteId: durable ? assertPlannedRouteUuid(candidate.client_route_id) : null,
    routeVersion: durable ? PLANNED_ROUTE_VERSION : null,
    geometrySource: durable ? PLANNED_ROUTE_GEOMETRY_SOURCE : null,
    routingProfile: durable ? PLANNED_ROUTE_ROUTING_PROFILE : null,
    title: boundedString(candidate.title, "remote title", 120),
    description: boundedString(candidate.description, "remote description", 5_000),
    difficulty: integer(candidate.difficulty, "remote difficulty", 1, 5),
    terrainTags: terrainTags(candidate.terrain_tags),
    estimatedDurationMinutes: integer(
      candidate.estimated_duration_minutes,
      "remote estimated_duration_minutes",
      1,
      100_800
    ),
    distanceKm: finite(candidate.distance_km, "remote distance_km", 0, 2_000),
    elevationGainM: finite(candidate.elevation_gain_m, "remote elevation_gain_m", 0, 20_000),
    path: routePath(candidate.path, "remote path", true),
    startLocation: startLocation(candidate.start_location, true),
    imageUrl: imageUrl(candidate.image_url),
    createdAt: timestamp(candidate.created_at, "remote created_at"),
  };
}

function sortedJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortedJson);
  if (typeof value !== "object" || value === null) return value;
  const result: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    result[key] = sortedJson((value as Record<string, unknown>)[key]);
  }
  return result;
}

export function canonicalPlannedRouteCreateJson(body: PlannedRouteCreateBodyV1): string {
  return JSON.stringify(sortedJson(parsePlannedRouteCreateBody(body)));
}

export function remoteDurableCreateBody(
  route: RemotePlannedRouteV1
): PlannedRouteCreateBodyV1 | null {
  if (route.clientRouteId === null) return null;
  const location = route.startLocation;
  if (!location) throw new InvalidPlannedRouteError("durable remote route is missing start_location.");
  return parsePlannedRouteCreateBody({
    client_route_id: route.clientRouteId,
    route_version: route.routeVersion,
    geometry_source: route.geometrySource,
    routing_profile: route.routingProfile,
    title: route.title,
    description: route.description,
    difficulty: route.difficulty,
    terrain_tags: route.terrainTags,
    estimated_duration_minutes: route.estimatedDurationMinutes,
    distance_km: route.distanceKm,
    elevation_gain_m: route.elevationGainM,
    path: route.path,
    start_location: location,
    image_url: route.imageUrl,
  });
}
