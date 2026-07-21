export const POINT_VALIDATION_VERSION = "gps-filter-v1";
export const MAX_HIKING_SPEED_M_S = 30 / 3.6;

export type PointValidationInput = {
  latitude: number;
  longitude: number;
  observedAt: string;
  speedMps: number | null;
};

export type PointValidationBaseline = {
  lastObservedAt?: string;
  lastAcceptedPoint?: Pick<PointValidationInput, "latitude" | "longitude" | "observedAt">;
};

export type PointValidationResult = {
  accepted: boolean;
  rejectionReason:
    | "invalid_coordinate"
    | "invalid_timestamp"
    | "duplicate_timestamp"
    | "out_of_order_timestamp"
    | "speed_spike"
    | "inactive_lifecycle"
    | null;
  processingVersion: typeof POINT_VALIDATION_VERSION;
};

export function haversineDistanceMeters(
  start: Pick<PointValidationInput, "latitude" | "longitude">,
  end: Pick<PointValidationInput, "latitude" | "longitude">
): number {
  const radians = Math.PI / 180;
  const latDelta = (end.latitude - start.latitude) * radians;
  const lngDelta = (end.longitude - start.longitude) * radians;
  const a = Math.sin(latDelta / 2) ** 2
    + Math.cos(start.latitude * radians) * Math.cos(end.latitude * radians) * Math.sin(lngDelta / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function validateObservedPoint(
  point: PointValidationInput,
  baseline: PointValidationBaseline
): PointValidationResult {
  const reject = (rejectionReason: NonNullable<PointValidationResult["rejectionReason"]>): PointValidationResult => ({
    accepted: false,
    rejectionReason,
    processingVersion: POINT_VALIDATION_VERSION,
  });

  if (!Number.isFinite(point.latitude) || !Number.isFinite(point.longitude) || Math.abs(point.latitude) > 90 || Math.abs(point.longitude) > 180) {
    return reject("invalid_coordinate");
  }

  const observedAtMs = Date.parse(point.observedAt);
  if (!Number.isFinite(observedAtMs)) return reject("invalid_timestamp");

  if (baseline.lastObservedAt) {
    const previousObservedAtMs = Date.parse(baseline.lastObservedAt);
    if (observedAtMs === previousObservedAtMs) return reject("duplicate_timestamp");
    if (observedAtMs < previousObservedAtMs) return reject("out_of_order_timestamp");
  }

  if (point.speedMps !== null && (!Number.isFinite(point.speedMps) || point.speedMps > MAX_HIKING_SPEED_M_S)) {
    return reject("speed_spike");
  }

  if (baseline.lastAcceptedPoint) {
    const previousAtMs = Date.parse(baseline.lastAcceptedPoint.observedAt);
    const elapsedSeconds = (observedAtMs - previousAtMs) / 1000;
    if (elapsedSeconds > 0 && haversineDistanceMeters(baseline.lastAcceptedPoint, point) / elapsedSeconds > MAX_HIKING_SPEED_M_S) {
      return reject("speed_spike");
    }
  }

  return { accepted: true, rejectionReason: null, processingVersion: POINT_VALIDATION_VERSION };
}
