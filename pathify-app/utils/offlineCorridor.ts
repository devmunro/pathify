import { APP_LIMITS } from "@/constants/appLimits";
import { getDistance } from "@/utils/geo";
import { validateRouteGeometry } from "@/utils/routeGeometry";

const MIN_METERS_PER_DEGREE = 110_000;
const MAX_METERS_PER_DEGREE = 111_700;

export type OfflineCorridorCoordinate = readonly [longitude: number, latitude: number];

export type OfflineCorridorBounds = {
  southWest: OfflineCorridorCoordinate;
  northEast: OfflineCorridorCoordinate;
};

export type OfflineCorridorSegment = {
  corridorSegmentId: string;
  order: number;
  bounds: OfflineCorridorBounds;
  routeLengthMeters: number;
  areaSquareMeters: number;
  spanMeters: number;
  minZoom: typeof APP_LIMITS.offlineMaps.minZoom;
  maxZoom: typeof APP_LIMITS.offlineMaps.maxZoom;
};

export type OfflineCorridorPlan = {
  version: 1;
  bufferMeters: number;
  routeLengthMeters: number;
  totalAreaSquareMeters: number;
  minZoom: typeof APP_LIMITS.offlineMaps.minZoom;
  maxZoom: typeof APP_LIMITS.offlineMaps.maxZoom;
  segments: readonly OfflineCorridorSegment[];
};

export type OfflineCorridorErrorCode =
  | "invalid_route_geometry"
  | "invalid_buffer"
  | "dateline_unsupported"
  | "polar_unsupported"
  | "segment_bounds_exceeded"
  | "segment_limit_exceeded"
  | "total_area_exceeded";

export type OfflineCorridorPlanResult =
  | { valid: true; plan: OfflineCorridorPlan }
  | { valid: false; code: OfflineCorridorErrorCode; message: string };

export type OfflineCorridorBoundsValidation =
  | { valid: true; areaSquareMeters: number; spanMeters: number }
  | { valid: false; code: "invalid_bounds" | "polar_unsupported" | "segment_bounds_exceeded"; message: string };

type BoundsMetrics = {
  bounds: OfflineCorridorBounds;
  areaSquareMeters: number;
  spanMeters: number;
};

function failure(code: OfflineCorridorErrorCode, message: string): OfflineCorridorPlanResult {
  return { valid: false, code, message };
}

function distanceMeters(first: OfflineCorridorCoordinate, second: OfflineCorridorCoordinate): number {
  return getDistance(first[1], first[0], second[1], second[0]);
}

function isFiniteCoordinate(value: unknown): value is OfflineCorridorCoordinate {
  return (
    Array.isArray(value)
    && value.length === 2
    && typeof value[0] === "number"
    && Number.isFinite(value[0])
    && value[0] >= -180
    && value[0] <= 180
    && typeof value[1] === "number"
    && Number.isFinite(value[1])
    && value[1] >= -90
    && value[1] <= 90
  );
}

function boundsMetrics(bounds: OfflineCorridorBounds): BoundsMetrics {
  const closestLatitudeToEquator = (
    bounds.southWest[1] <= 0 && bounds.northEast[1] >= 0
  )
    ? 0
    : Math.min(Math.abs(bounds.southWest[1]), Math.abs(bounds.northEast[1]));
  const longitudeScale = Math.cos((closestLatitudeToEquator * Math.PI) / 180);
  const widthMeters = (
    (bounds.northEast[0] - bounds.southWest[0])
    * MAX_METERS_PER_DEGREE
    * longitudeScale
  );
  const heightMeters = (
    (bounds.northEast[1] - bounds.southWest[1])
    * MAX_METERS_PER_DEGREE
  );
  return {
    bounds,
    areaSquareMeters: widthMeters * heightMeters,
    spanMeters: Math.max(widthMeters, heightMeters),
  };
}

export function validateOfflineCorridorBounds(bounds: unknown): OfflineCorridorBoundsValidation {
  if (!bounds || typeof bounds !== "object") {
    return { valid: false, code: "invalid_bounds", message: "Offline map bounds are missing." };
  }
  const candidate = bounds as Partial<OfflineCorridorBounds>;
  if (!isFiniteCoordinate(candidate.southWest) || !isFiniteCoordinate(candidate.northEast)) {
    return {
      valid: false,
      code: "invalid_bounds",
      message: "Offline map bounds must contain finite WGS84 coordinates.",
    };
  }
  if (
    candidate.southWest[0] >= candidate.northEast[0]
    || candidate.southWest[1] >= candidate.northEast[1]
  ) {
    return {
      valid: false,
      code: "invalid_bounds",
      message: "Offline map bounds must be a non-empty non-dateline-crossing box.",
    };
  }
  if (
    Math.abs(candidate.southWest[1]) > APP_LIMITS.offlineMaps.maxLatitude
    || Math.abs(candidate.northEast[1]) > APP_LIMITS.offlineMaps.maxLatitude
  ) {
    return {
      valid: false,
      code: "polar_unsupported",
      message: "Offline map corridors are unavailable near the Web Mercator polar limit.",
    };
  }

  const metrics = boundsMetrics({
    southWest: candidate.southWest,
    northEast: candidate.northEast,
  });
  if (
    !Number.isFinite(metrics.areaSquareMeters)
    || !Number.isFinite(metrics.spanMeters)
    || metrics.areaSquareMeters <= 0
    || metrics.spanMeters <= 0
  ) {
    return { valid: false, code: "invalid_bounds", message: "Offline map bounds could not be measured safely." };
  }
  if (
    metrics.areaSquareMeters > APP_LIMITS.offlineMaps.maxPackAreaSquareMeters
    || metrics.spanMeters > APP_LIMITS.offlineMaps.maxPackSpanMeters
  ) {
    return {
      valid: false,
      code: "segment_bounds_exceeded",
      message: "An offline corridor part exceeds the bounded area or span policy.",
    };
  }
  return {
    valid: true,
    areaSquareMeters: metrics.areaSquareMeters,
    spanMeters: metrics.spanMeters,
  };
}

function bufferedBounds(
  coordinates: readonly OfflineCorridorCoordinate[],
  bufferMeters: number
): BoundsMetrics | null {
  let minimumLongitude = coordinates[0][0];
  let maximumLongitude = coordinates[0][0];
  let minimumLatitude = coordinates[0][1];
  let maximumLatitude = coordinates[0][1];

  for (let index = 1; index < coordinates.length; index += 1) {
    const [longitude, latitude] = coordinates[index];
    minimumLongitude = Math.min(minimumLongitude, longitude);
    maximumLongitude = Math.max(maximumLongitude, longitude);
    minimumLatitude = Math.min(minimumLatitude, latitude);
    maximumLatitude = Math.max(maximumLatitude, latitude);
  }

  const latitudeBuffer = bufferMeters / MIN_METERS_PER_DEGREE;
  const south = minimumLatitude - latitudeBuffer;
  const north = maximumLatitude + latitudeBuffer;
  if (
    south < -APP_LIMITS.offlineMaps.maxLatitude
    || north > APP_LIMITS.offlineMaps.maxLatitude
  ) {
    return null;
  }

  const highestAbsoluteLatitude = Math.max(Math.abs(south), Math.abs(north));
  const longitudeScale = Math.cos((highestAbsoluteLatitude * Math.PI) / 180);
  if (!Number.isFinite(longitudeScale) || longitudeScale <= 0) {
    return null;
  }
  const longitudeBuffer = bufferMeters / (MIN_METERS_PER_DEGREE * longitudeScale);
  const west = minimumLongitude - longitudeBuffer;
  const east = maximumLongitude + longitudeBuffer;
  if (west < -180 || east > 180) {
    return null;
  }
  return boundsMetrics({ southWest: [west, south], northEast: [east, north] });
}

function densifyRoute(
  coordinates: readonly OfflineCorridorCoordinate[]
): OfflineCorridorCoordinate[] {
  const dense: OfflineCorridorCoordinate[] = [coordinates[0]];
  for (let index = 1; index < coordinates.length; index += 1) {
    const start = coordinates[index - 1];
    const end = coordinates[index];
    const segmentDistance = distanceMeters(start, end);
    const divisions = Math.max(
      1,
      Math.ceil(segmentDistance / APP_LIMITS.offlineMaps.densifyStepMeters)
    );
    for (let division = 1; division <= divisions; division += 1) {
      const ratio = division / divisions;
      dense.push([
        start[0] + ((end[0] - start[0]) * ratio),
        start[1] + ((end[1] - start[1]) * ratio),
      ]);
    }
  }
  return dense;
}

function stableFingerprint(value: string): string {
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193) >>> 0;
    second = Math.imul(second ^ code, 0x85ebca6b) >>> 0;
  }
  return `${first.toString(16).padStart(8, "0")}${second.toString(16).padStart(8, "0")}`;
}

function segmentIdentifier(fingerprint: string, order: number): string {
  return `corridor-v1-${fingerprint}-${String(order).padStart(3, "0")}`;
}

export function planOfflineRouteCorridor(
  geometry: unknown,
  bufferMeters: number = APP_LIMITS.offlineMaps.defaultBufferMeters
): OfflineCorridorPlanResult {
  if (
    !Number.isFinite(bufferMeters)
    || bufferMeters < APP_LIMITS.offlineMaps.minBufferMeters
    || bufferMeters > APP_LIMITS.offlineMaps.maxBufferMeters
  ) {
    return failure(
      "invalid_buffer",
      `Offline map buffers must be between ${APP_LIMITS.offlineMaps.minBufferMeters} and ${APP_LIMITS.offlineMaps.maxBufferMeters} metres.`
    );
  }

  const validation = validateRouteGeometry(geometry, {
    mode: "stored",
    source: "local_route_snapshot",
  });
  if (!validation.valid) {
    return failure("invalid_route_geometry", validation.message);
  }

  const coordinates: OfflineCorridorCoordinate[] = validation.coordinates.map(
    (coordinate) => [coordinate[0], coordinate[1]]
  );
  for (let index = 0; index < coordinates.length; index += 1) {
    const current = coordinates[index];
    const latitudeBuffer = bufferMeters / MIN_METERS_PER_DEGREE;
    const bufferedAbsoluteLatitude = Math.abs(current[1]) + latitudeBuffer;
    if (bufferedAbsoluteLatitude > APP_LIMITS.offlineMaps.maxLatitude) {
      return failure(
        "polar_unsupported",
        "The requested buffer would cross the Web Mercator polar limit."
      );
    }
    if (
      index > 0
      && Math.abs(current[0] - coordinates[index - 1][0]) > 180
    ) {
      return failure(
        "dateline_unsupported",
        "Offline map corridors that cross the international date line are not supported."
      );
    }
    const longitudeScale = Math.cos((bufferedAbsoluteLatitude * Math.PI) / 180);
    const longitudeBuffer = bufferMeters / (MIN_METERS_PER_DEGREE * longitudeScale);
    if (current[0] - longitudeBuffer < -180 || current[0] + longitudeBuffer > 180) {
      return failure(
        "dateline_unsupported",
        "The requested buffer would cross the international date line."
      );
    }
  }

  const denseCoordinates = densifyRoute(coordinates);
  const canonicalPlan = [
    bufferMeters,
    APP_LIMITS.offlineMaps.minZoom,
    APP_LIMITS.offlineMaps.maxZoom,
    APP_LIMITS.offlineMaps.maxPackRouteLengthMeters,
    APP_LIMITS.offlineMaps.maxPackSpanMeters,
    APP_LIMITS.offlineMaps.maxPackAreaSquareMeters,
    coordinates.map((coordinate) => coordinate.join(",")).join(";"),
  ].join("|");
  const fingerprint = stableFingerprint(canonicalPlan);
  const segments: OfflineCorridorSegment[] = [];
  let totalAreaSquareMeters = 0;
  let workingCoordinates: OfflineCorridorCoordinate[] = [denseCoordinates[0]];
  let workingRouteLengthMeters = 0;

  const commitWorkingSegment = (): OfflineCorridorPlanResult | null => {
    const metrics = bufferedBounds(workingCoordinates, bufferMeters);
    if (!metrics) {
      return failure(
        "polar_unsupported",
        "The requested buffer would cross a polar or longitude rendering boundary."
      );
    }
    const boundsValidation = validateOfflineCorridorBounds(metrics.bounds);
    if (!boundsValidation.valid) {
      return failure("segment_bounds_exceeded", boundsValidation.message);
    }
    if (segments.length >= APP_LIMITS.offlineMaps.maxCorridorSegments) {
      return failure(
        "segment_limit_exceeded",
        `Offline routes are limited to ${APP_LIMITS.offlineMaps.maxCorridorSegments} corridor parts.`
      );
    }
    totalAreaSquareMeters += boundsValidation.areaSquareMeters;
    if (totalAreaSquareMeters > APP_LIMITS.offlineMaps.maxTotalAreaSquareMeters) {
      return failure(
        "total_area_exceeded",
        "The combined offline corridor area exceeds the download policy."
      );
    }
    const order = segments.length;
    segments.push({
      corridorSegmentId: segmentIdentifier(fingerprint, order),
      order,
      bounds: metrics.bounds,
      routeLengthMeters: workingRouteLengthMeters,
      areaSquareMeters: boundsValidation.areaSquareMeters,
      spanMeters: boundsValidation.spanMeters,
      minZoom: APP_LIMITS.offlineMaps.minZoom,
      maxZoom: APP_LIMITS.offlineMaps.maxZoom,
    });
    return null;
  };

  for (let index = 1; index < denseCoordinates.length; index += 1) {
    const nextCoordinate = denseCoordinates[index];
    const edgeLengthMeters = distanceMeters(denseCoordinates[index - 1], nextCoordinate);
    const candidateCoordinates = [...workingCoordinates, nextCoordinate];
    const candidateRouteLength = workingRouteLengthMeters + edgeLengthMeters;
    const candidateMetrics = bufferedBounds(candidateCoordinates, bufferMeters);
    if (!candidateMetrics) {
      const nearDateline = candidateCoordinates.some(
        (coordinate) => Math.abs(coordinate[0]) + (bufferMeters / MIN_METERS_PER_DEGREE) >= 180
      );
      return failure(
        nearDateline ? "dateline_unsupported" : "polar_unsupported",
        nearDateline
          ? "The requested buffer would cross the international date line."
          : "The requested buffer would cross the Web Mercator polar limit."
      );
    }
    const candidateValidation = validateOfflineCorridorBounds(candidateMetrics.bounds);
    const candidateFits = (
      candidateRouteLength <= APP_LIMITS.offlineMaps.maxPackRouteLengthMeters
      && candidateValidation.valid
    );
    if (candidateFits) {
      workingCoordinates = candidateCoordinates;
      workingRouteLengthMeters = candidateRouteLength;
      continue;
    }

    if (workingCoordinates.length < 2) {
      return failure(
        "segment_bounds_exceeded",
        "A route section cannot fit within one bounded offline corridor part."
      );
    }
    const commitFailure = commitWorkingSegment();
    if (commitFailure) return commitFailure;

    workingCoordinates = [denseCoordinates[index - 1], nextCoordinate];
    workingRouteLengthMeters = edgeLengthMeters;
    const singleEdgeMetrics = bufferedBounds(workingCoordinates, bufferMeters);
    if (!singleEdgeMetrics || !validateOfflineCorridorBounds(singleEdgeMetrics.bounds).valid) {
      return failure(
        "segment_bounds_exceeded",
        "A route section cannot fit within one bounded offline corridor part."
      );
    }
  }

  const finalFailure = commitWorkingSegment();
  if (finalFailure) return finalFailure;

  return {
    valid: true,
    plan: {
      version: 1,
      bufferMeters,
      routeLengthMeters: validation.distanceMeters,
      totalAreaSquareMeters,
      minZoom: APP_LIMITS.offlineMaps.minZoom,
      maxZoom: APP_LIMITS.offlineMaps.maxZoom,
      segments,
    },
  };
}
