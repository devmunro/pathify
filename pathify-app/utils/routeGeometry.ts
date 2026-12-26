import { APP_LIMITS } from "@/constants/appLimits";
import { getDistance } from "@/utils/geo";

export const ROUTE_GEOMETRY_MODES = ["walking", "direct", "stored"] as const;
export type RouteGeometryMode = (typeof ROUTE_GEOMETRY_MODES)[number];

export const ROUTE_GEOMETRY_SOURCES = [
  "mapbox_directions",
  "user_selected_direct",
  "local_route_snapshot",
] as const;
export type RouteGeometrySource = (typeof ROUTE_GEOMETRY_SOURCES)[number];

export type RouteGeometryErrorCode =
  | "invalid_mode_source"
  | "not_an_array"
  | "too_few_points"
  | "too_many_points"
  | "invalid_coordinate"
  | "not_distinct"
  | "segment_too_long"
  | "route_too_long"
  | "invalid_anchor"
  | "start_anchor_mismatch"
  | "end_anchor_mismatch";

export type RouteGeometryValidation =
  | {
      valid: true;
      coordinates: number[][];
      distanceMeters: number;
      pointCount: number;
      mode: RouteGeometryMode;
      source: RouteGeometrySource;
    }
  | {
      valid: false;
      code: RouteGeometryErrorCode;
      message: string;
      mode: RouteGeometryMode;
      source: RouteGeometrySource;
    };

export type RouteGeometryValidationOptions = {
  mode: RouteGeometryMode;
  source: RouteGeometrySource;
  expectedStart?: unknown;
  expectedEnd?: unknown;
};

type ValidCoordinateResult =
  | { valid: true; coordinate: number[] }
  | { valid: false };

function invalidGeometry(
  options: RouteGeometryValidationOptions,
  code: RouteGeometryErrorCode,
  message: string
): RouteGeometryValidation {
  return { valid: false, code, message, mode: options.mode, source: options.source };
}

function validCoordinate(value: unknown): ValidCoordinateResult {
  if (!Array.isArray(value) || value.length < 2 || value.length > 3) {
    return { valid: false };
  }
  const [lng, lat, altitude] = value;
  if (
    typeof lng !== "number"
    || !Number.isFinite(lng)
    || lng < -180
    || lng > 180
    || typeof lat !== "number"
    || !Number.isFinite(lat)
    || lat < -90
    || lat > 90
  ) {
    return { valid: false };
  }
  if (
    value.length === 3
    && (
      typeof altitude !== "number"
      || !Number.isFinite(altitude)
      || altitude < APP_LIMITS.routePlanning.minAltitudeMeters
      || altitude > APP_LIMITS.routePlanning.maxAltitudeMeters
    )
  ) {
    return { valid: false };
  }
  return {
    valid: true,
    coordinate: value.length === 3 ? [lng, lat, altitude] : [lng, lat],
  };
}

export function normalizeRouteCoordinate(value: unknown): number[] | null {
  const result = validCoordinate(value);
  return result.valid ? result.coordinate : null;
}

function coordinateDistanceMeters(first: number[], second: number[]): number {
  return getDistance(first[1], first[0], second[1], second[0]);
}

export function validateRouteGeometry(
  geometry: unknown,
  options: RouteGeometryValidationOptions
): RouteGeometryValidation {
  const sourceMatchesMode = (
    (options.mode === "walking" && options.source === "mapbox_directions")
    || (options.mode === "direct" && options.source === "user_selected_direct")
    || (options.mode === "stored" && options.source === "local_route_snapshot")
  );
  if (!sourceMatchesMode) {
    return invalidGeometry(
      options,
      "invalid_mode_source",
      "The route mode and geometry source do not match."
    );
  }
  if (!Array.isArray(geometry)) {
    return invalidGeometry(options, "not_an_array", "Route geometry is missing or malformed.");
  }
  if (geometry.length < 2) {
    return invalidGeometry(options, "too_few_points", "Add at least two distinct route points.");
  }
  if (geometry.length > APP_LIMITS.routePlanning.maxGeometryPoints) {
    return invalidGeometry(
      options,
      "too_many_points",
      `Routes are limited to ${APP_LIMITS.routePlanning.maxGeometryPoints.toLocaleString()} points.`
    );
  }

  const coordinates: number[][] = [];
  for (const value of geometry) {
    const result = validCoordinate(value);
    if (!result.valid) {
      return invalidGeometry(
        options,
        "invalid_coordinate",
        "Every route point must contain finite WGS84 longitude and latitude values."
      );
    }
    coordinates.push(result.coordinate);
  }

  let distanceMeters = 0;
  let hasDistinctPoint = false;
  for (let index = 1; index < coordinates.length; index += 1) {
    const segmentDistance = coordinateDistanceMeters(coordinates[index - 1], coordinates[index]);
    if (!Number.isFinite(segmentDistance)) {
      return invalidGeometry(options, "invalid_coordinate", "Route distance could not be calculated safely.");
    }
    if (segmentDistance > APP_LIMITS.routePlanning.maxSegmentLengthMeters) {
      return invalidGeometry(
        options,
        "segment_too_long",
        "A route segment is implausibly long. Add closer waypoints and try again."
      );
    }
    distanceMeters += segmentDistance;
    if (
      coordinateDistanceMeters(coordinates[0], coordinates[index])
      >= APP_LIMITS.routePlanning.minDistinctPointDistanceMeters
    ) {
      hasDistinctPoint = true;
    }
  }

  if (!hasDistinctPoint) {
    return invalidGeometry(options, "not_distinct", "Add at least two route points one metre apart.");
  }
  if (distanceMeters > APP_LIMITS.routePlanning.maxGeometryLengthMeters) {
    return invalidGeometry(
      options,
      "route_too_long",
      `Routes are limited to ${APP_LIMITS.routePlanning.maxGeometryLengthMeters / 1000} km.`
    );
  }

  if (options.expectedStart !== undefined) {
    const expectedStart = validCoordinate(options.expectedStart);
    if (!expectedStart.valid) {
      return invalidGeometry(options, "invalid_anchor", "The requested route start is invalid.");
    }
    if (
      coordinateDistanceMeters(expectedStart.coordinate, coordinates[0])
      > APP_LIMITS.routePlanning.endpointToleranceMeters
    ) {
      return invalidGeometry(
        options,
        "start_anchor_mismatch",
        "The routing provider returned geometry too far from the requested start."
      );
    }
  }

  if (options.expectedEnd !== undefined) {
    const expectedEnd = validCoordinate(options.expectedEnd);
    if (!expectedEnd.valid) {
      return invalidGeometry(options, "invalid_anchor", "The requested route end is invalid.");
    }
    if (
      coordinateDistanceMeters(expectedEnd.coordinate, coordinates[coordinates.length - 1])
      > APP_LIMITS.routePlanning.endpointToleranceMeters
    ) {
      return invalidGeometry(
        options,
        "end_anchor_mismatch",
        "The routing provider returned geometry too far from the requested end."
      );
    }
  }

  return {
    valid: true,
    coordinates,
    distanceMeters,
    pointCount: coordinates.length,
    mode: options.mode,
    source: options.source,
  };
}

export function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (codePoint <= 0x7f) bytes += 1;
    else if (codePoint <= 0x7ff) bytes += 2;
    else if (codePoint <= 0xffff) bytes += 3;
    else bytes += 4;
  }
  return bytes;
}

export function serializedJsonByteLength(value: unknown): number | null {
  try {
    const serialized = JSON.stringify(value);
    return typeof serialized === "string" ? utf8ByteLength(serialized) : null;
  } catch {
    return null;
  }
}

export function routeGeometryCanBeSaved(validation: RouteGeometryValidation): boolean {
  return validation.valid && validation.mode === "walking";
}

export function routeGeometryCanGuide(validation: RouteGeometryValidation): boolean {
  return validation.valid && validation.mode !== "direct";
}
