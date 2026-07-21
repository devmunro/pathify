export const POINT_VALIDATION_VERSION = "gps-filter-v2";
export const MAX_HIKING_SPEED_M_S = 30 / 3.6;
export const MAX_HIKING_ACCELERATION_M_S2 = 4;
export const MAX_HORIZONTAL_ACCURACY_M = 100;
export const MAX_OBSERVATION_DELAY_S = 24 * 60 * 60;
export const MAX_FUTURE_CLOCK_SKEW_S = 2 * 60;
export const MAX_CONTIGUOUS_GAP_S = 5 * 60;

export type PointValidationInput = {
  latitude: number;
  longitude: number;
  altitudeM: number | null;
  observedAt: string;
  receivedAt: string;
  horizontalAccuracyM: number | null;
  verticalAccuracyM: number | null;
  speedMps: number | null;
  headingDegrees: number | null;
};

export type PointValidationBaseline = {
  lastObservedAt?: string;
  lastObservedPoint?: Pick<PointValidationInput, "latitude" | "longitude" | "observedAt">;
  lastAcceptedPoint?: Pick<
    PointValidationInput,
    "latitude" | "longitude" | "observedAt"
  > & { speedMps?: number | null };
};

export type PointRejectionReason =
  | "invalid_coordinate"
  | "invalid_timestamp"
  | "implausible_timestamp"
  | "duplicate_observation"
  | "non_monotonic_timestamp"
  | "poor_horizontal_accuracy"
  | "invalid_sensor_metadata"
  | "speed_spike"
  | "acceleration_spike"
  | "inactive_lifecycle";

export type PointValidationResult = {
  accepted: boolean;
  rejectionReason: PointRejectionReason | null;
  processingVersion: typeof POINT_VALIDATION_VERSION;
  startsNewSegment?: boolean;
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

function isNullableFinite(value: number | null): boolean {
  return value === null || Number.isFinite(value);
}

function reject(rejectionReason: PointRejectionReason): PointValidationResult {
  return {
    accepted: false,
    rejectionReason,
    processingVersion: POINT_VALIDATION_VERSION,
  };
}

/**
 * V2 deliberately favours retaining evidence over silently cleaning it. The
 * caller stores every result; this function only decides whether a sample may
 * contribute to the displayed route and provisional metrics.
 */
export function validateObservedPoint(
  point: PointValidationInput,
  baseline: PointValidationBaseline
): PointValidationResult {
  if (
    !Number.isFinite(point.latitude)
    || !Number.isFinite(point.longitude)
    || Math.abs(point.latitude) > 90
    || Math.abs(point.longitude) > 180
  ) {
    return reject("invalid_coordinate");
  }

  if (
    !isNullableFinite(point.altitudeM)
    || (point.altitudeM !== null && (point.altitudeM < -500 || point.altitudeM > 10_000))
    || !isNullableFinite(point.horizontalAccuracyM)
    || (point.horizontalAccuracyM !== null && point.horizontalAccuracyM < 0)
    || !isNullableFinite(point.verticalAccuracyM)
    || (point.verticalAccuracyM !== null && point.verticalAccuracyM < 0)
    || !isNullableFinite(point.speedMps)
    || (point.speedMps !== null && point.speedMps < 0)
    || !isNullableFinite(point.headingDegrees)
    || (point.headingDegrees !== null && (point.headingDegrees < 0 || point.headingDegrees > 360))
  ) {
    return reject("invalid_sensor_metadata");
  }

  if (point.horizontalAccuracyM !== null && point.horizontalAccuracyM > MAX_HORIZONTAL_ACCURACY_M) {
    return reject("poor_horizontal_accuracy");
  }

  const observedAtMs = Date.parse(point.observedAt);
  const receivedAtMs = Date.parse(point.receivedAt);
  if (!Number.isFinite(observedAtMs) || !Number.isFinite(receivedAtMs)) {
    return reject("invalid_timestamp");
  }
  const deliveryDelayS = (receivedAtMs - observedAtMs) / 1000;
  if (deliveryDelayS > MAX_OBSERVATION_DELAY_S || deliveryDelayS < -MAX_FUTURE_CLOCK_SKEW_S) {
    return reject("implausible_timestamp");
  }

  if (baseline.lastObservedAt) {
    const previousObservedAtMs = Date.parse(baseline.lastObservedAt);
    if (Number.isFinite(previousObservedAtMs)) {
      if (observedAtMs === previousObservedAtMs) {
        const isExactDuplicate = baseline.lastObservedPoint
          ? point.latitude === baseline.lastObservedPoint.latitude
            && point.longitude === baseline.lastObservedPoint.longitude
          : true;
        return reject(isExactDuplicate ? "duplicate_observation" : "non_monotonic_timestamp");
      }
      if (observedAtMs < previousObservedAtMs) return reject("non_monotonic_timestamp");
    }
  }

  if (point.speedMps !== null && point.speedMps > MAX_HIKING_SPEED_M_S) {
    return reject("speed_spike");
  }

  if (baseline.lastAcceptedPoint) {
    const previousAtMs = Date.parse(baseline.lastAcceptedPoint.observedAt);
    const elapsedSeconds = (observedAtMs - previousAtMs) / 1000;
    if (elapsedSeconds > MAX_CONTIGUOUS_GAP_S) {
      return {
        accepted: true,
        rejectionReason: null,
        processingVersion: POINT_VALIDATION_VERSION,
        startsNewSegment: true,
      };
    }
    if (elapsedSeconds > 0) {
      const inferredSpeedMps = haversineDistanceMeters(baseline.lastAcceptedPoint, point) / elapsedSeconds;
      if (inferredSpeedMps > MAX_HIKING_SPEED_M_S) return reject("speed_spike");

      if (point.speedMps !== null && typeof baseline.lastAcceptedPoint.speedMps === "number") {
        const accelerationMps2 = Math.abs(point.speedMps - baseline.lastAcceptedPoint.speedMps) / elapsedSeconds;
        if (accelerationMps2 > MAX_HIKING_ACCELERATION_M_S2) return reject("acceleration_spike");
      }
    }
  }

  return { accepted: true, rejectionReason: null, processingVersion: POINT_VALIDATION_VERSION };
}
