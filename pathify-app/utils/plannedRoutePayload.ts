import { APP_LIMITS } from "@/constants/appLimits";
import type { RoutePoint } from "@/types/domain";
import {
  routeGeometryCanBeSaved,
  serializedJsonByteLength,
  validateRouteGeometry,
  type RouteGeometryMode,
  type RouteGeometrySource,
} from "@/utils/routeGeometry";

export type PlannedRoutePayload = {
  route_version: 1;
  geometry_source: "mapbox_directions";
  routing_profile: "walking";
  title: string;
  description: string;
  difficulty: number;
  terrain_tags: string[];
  distance_km: number;
  elevation_gain_m: number;
  estimated_duration_minutes: number;
  start_location: { type: "Point"; coordinates: number[] };
  path: RoutePoint[];
  image_url: null;
};

export type PlannedRoutePayloadErrorCode =
  | "invalid_title"
  | "invalid_description"
  | "invalid_difficulty"
  | "invalid_elevation"
  | "invalid_geometry"
  | "unrouted_geometry"
  | "payload_too_large";

export type PlannedRoutePayloadResult =
  | {
      valid: true;
      payload: PlannedRoutePayload;
      payloadBytes: number;
      mode: RouteGeometryMode;
      source: RouteGeometrySource;
    }
  | {
      valid: false;
      code: PlannedRoutePayloadErrorCode;
      message: string;
      mode: RouteGeometryMode;
      source: RouteGeometrySource;
    };

type BuildPlannedRoutePayloadInput = {
  title: string;
  description: string;
  difficulty: number;
  totalElevationGain: number;
  elevationData: readonly number[];
  geometry: unknown;
  expectedStart?: unknown;
  expectedEnd?: unknown;
  mode: RouteGeometryMode;
  source: RouteGeometrySource;
};

function invalidPayload(
  input: BuildPlannedRoutePayloadInput,
  code: PlannedRoutePayloadErrorCode,
  message: string
): PlannedRoutePayloadResult {
  return { valid: false, code, message, mode: input.mode, source: input.source };
}

export function buildPlannedRoutePayload(
  input: BuildPlannedRoutePayloadInput
): PlannedRoutePayloadResult {
  const title = input.title.trim();
  if (title.length === 0 || title.length > APP_LIMITS.routePlanning.maxTitleLength) {
    return invalidPayload(
      input,
      "invalid_title",
      `Enter a route title up to ${APP_LIMITS.routePlanning.maxTitleLength} characters.`
    );
  }
  const description = input.description.trim();
  if (description.length === 0 || description.length > APP_LIMITS.routePlanning.maxDescriptionLength) {
    return invalidPayload(
      input,
      "invalid_description",
      `Enter a route description up to ${APP_LIMITS.routePlanning.maxDescriptionLength.toLocaleString()} characters.`
    );
  }
  if (!Number.isInteger(input.difficulty) || input.difficulty < 1 || input.difficulty > 5) {
    return invalidPayload(input, "invalid_difficulty", "Choose a route difficulty from 1 to 5.");
  }
  if (
    typeof input.totalElevationGain !== "number"
    || !Number.isFinite(input.totalElevationGain)
    || input.totalElevationGain < 0
    || input.totalElevationGain > APP_LIMITS.routePlanning.maxElevationGainMeters
    || input.elevationData.some((elevation) => (
      typeof elevation !== "number"
      || !Number.isFinite(elevation)
      || elevation < APP_LIMITS.routePlanning.minAltitudeMeters
      || elevation > APP_LIMITS.routePlanning.maxAltitudeMeters
    ))
  ) {
    return invalidPayload(input, "invalid_elevation", "Route elevation data is invalid or out of bounds.");
  }

  const geometry = validateRouteGeometry(input.geometry, {
    mode: input.mode,
    source: input.source,
    expectedStart: input.expectedStart,
    expectedEnd: input.expectedEnd,
  });
  if (!geometry.valid) {
    return invalidPayload(input, "invalid_geometry", geometry.message);
  }
  if (!routeGeometryCanBeSaved(geometry)) {
    return invalidPayload(
      input,
      "unrouted_geometry",
      "Direct, unrouted lines cannot be saved or used for guidance yet. Choose Walking route."
    );
  }

  const path: RoutePoint[] = geometry.coordinates.map((coordinate, index) => {
    const elevationIndex = input.elevationData.length === 0
      ? null
      : Math.min(
          input.elevationData.length - 1,
          Math.floor(
            (index / Math.max(1, geometry.coordinates.length - 1))
            * Math.max(0, input.elevationData.length - 1)
          )
        );
    return {
      lng: coordinate[0],
      lat: coordinate[1],
      altitude: elevationIndex === null ? null : input.elevationData[elevationIndex],
    };
  });
  const estimatedDurationMinutes = Math.max(1, Math.round((geometry.distanceMeters / 1000) * 13.3));
  if (estimatedDurationMinutes > APP_LIMITS.routePlanning.maxEstimatedDurationMinutes) {
    return invalidPayload(input, "invalid_geometry", "The route duration is outside supported limits.");
  }

  const payload: PlannedRoutePayload = {
    route_version: 1,
    geometry_source: "mapbox_directions",
    routing_profile: "walking",
    title,
    description,
    difficulty: input.difficulty,
    terrain_tags: [],
    distance_km: geometry.distanceMeters / 1000,
    elevation_gain_m: input.totalElevationGain,
    estimated_duration_minutes: estimatedDurationMinutes,
    start_location: {
      type: "Point",
      coordinates: [geometry.coordinates[0][0], geometry.coordinates[0][1]],
    },
    path,
    image_url: null,
  };
  const payloadBytes = serializedJsonByteLength(payload);
  if (
    payloadBytes === null
    || payloadBytes > APP_LIMITS.routePlanning.maxSavePayloadBytes
  ) {
    return invalidPayload(input, "payload_too_large", "This route is too large to save safely.");
  }

  return {
    valid: true,
    payload,
    payloadBytes,
    mode: geometry.mode,
    source: geometry.source,
  };
}
