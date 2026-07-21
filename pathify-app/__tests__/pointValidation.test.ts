import {
  MAX_CONTIGUOUS_GAP_S,
  MAX_HIKING_ACCELERATION_M_S2,
  MAX_HIKING_SPEED_M_S,
  MAX_HORIZONTAL_ACCURACY_M,
  POINT_VALIDATION_VERSION,
  validateObservedPoint,
  type PointValidationInput,
} from "@/utils/recording/pointValidation";

const baseline = {
  lastObservedAt: "2026-07-12T09:00:00.000Z",
  lastObservedPoint: { latitude: 54, longitude: -2, observedAt: "2026-07-12T09:00:00.000Z" },
  lastAcceptedPoint: {
    latitude: 54,
    longitude: -2,
    observedAt: "2026-07-12T09:00:00.000Z",
    speedMps: 1,
  },
};

const point = (overrides: Partial<PointValidationInput> = {}): PointValidationInput => ({
  latitude: 54.00001,
  longitude: -2,
  altitudeM: 100,
  observedAt: "2026-07-12T09:00:05.000Z",
  receivedAt: "2026-07-12T09:00:06.000Z",
  horizontalAccuracyM: 4,
  verticalAccuracyM: 8,
  speedMps: 1.4,
  headingDegrees: 90,
  ...overrides,
});

describe("versioned GPS point validation", () => {
  it("distinguishes exact duplicates from other non-monotonic observations", () => {
    expect(validateObservedPoint(point({
      latitude: 54,
      observedAt: baseline.lastObservedAt,
      receivedAt: "2026-07-12T09:00:01.000Z",
    }), baseline)).toMatchObject({
      accepted: false,
      rejectionReason: "duplicate_observation",
      processingVersion: POINT_VALIDATION_VERSION,
    });
    expect(validateObservedPoint(point({
      observedAt: baseline.lastObservedAt,
      receivedAt: "2026-07-12T09:00:01.000Z",
    }), baseline)).toMatchObject({ accepted: false, rejectionReason: "non_monotonic_timestamp" });
    expect(validateObservedPoint(point({
      observedAt: "2026-07-12T08:59:59.000Z",
      receivedAt: "2026-07-12T09:00:01.000Z",
    }), baseline)).toMatchObject({ accepted: false, rejectionReason: "non_monotonic_timestamp" });
  });

  it("rejects reported and inferred speed spikes over 30 km/h", () => {
    expect(validateObservedPoint(point({ speedMps: MAX_HIKING_SPEED_M_S + 0.01 }), baseline))
      .toMatchObject({ accepted: false, rejectionReason: "speed_spike" });
    expect(validateObservedPoint(point({ latitude: 54.01, speedMps: null }), baseline))
      .toMatchObject({ accepted: false, rejectionReason: "speed_spike" });
  });

  it("rejects implausible acceleration without rejecting an ordinary walking fix", () => {
    expect(validateObservedPoint(point({
      latitude: 54,
      observedAt: "2026-07-12T09:00:01.000Z",
      receivedAt: "2026-07-12T09:00:01.100Z",
      speedMps: 1 + MAX_HIKING_ACCELERATION_M_S2 + 0.1,
    }), baseline)).toMatchObject({ accepted: false, rejectionReason: "acceleration_spike" });

    expect(validateObservedPoint(point(), baseline)).toEqual({
      accepted: true,
      rejectionReason: null,
      processingVersion: POINT_VALIDATION_VERSION,
    });
  });

  it("rejects poor accuracy and invalid sensor ranges while retaining a typed reason", () => {
    expect(validateObservedPoint(point({ horizontalAccuracyM: MAX_HORIZONTAL_ACCURACY_M + 1 }), baseline))
      .toMatchObject({ accepted: false, rejectionReason: "poor_horizontal_accuracy" });
    expect(validateObservedPoint(point({ headingDegrees: 361 }), baseline))
      .toMatchObject({ accepted: false, rejectionReason: "invalid_sensor_metadata" });
    expect(validateObservedPoint(point({ altitudeM: Number.NaN }), baseline))
      .toMatchObject({ accepted: false, rejectionReason: "invalid_sensor_metadata" });
    expect(validateObservedPoint(point({ latitude: 91 }), baseline))
      .toMatchObject({ accepted: false, rejectionReason: "invalid_coordinate" });
  });

  it("rejects invalid, stale, and future provider timestamps", () => {
    expect(validateObservedPoint(point({ observedAt: "not-a-date" }), baseline))
      .toMatchObject({ accepted: false, rejectionReason: "invalid_timestamp" });
    expect(validateObservedPoint(point({
      observedAt: "2026-07-10T09:00:05.000Z",
      receivedAt: "2026-07-12T09:00:06.000Z",
    }), {})).toMatchObject({ accepted: false, rejectionReason: "implausible_timestamp" });
    expect(validateObservedPoint(point({
      observedAt: "2026-07-12T09:03:00.000Z",
      receivedAt: "2026-07-12T09:00:06.000Z",
    }), {})).toMatchObject({ accepted: false, rejectionReason: "implausible_timestamp" });
  });

  it("accepts the first fix after a long gap but requires a new segment", () => {
    const seconds = MAX_CONTIGUOUS_GAP_S + 1;
    const observedAt = new Date(Date.parse(baseline.lastObservedAt) + seconds * 1000).toISOString();
    expect(validateObservedPoint(point({ observedAt, receivedAt: observedAt }), baseline)).toEqual({
      accepted: true,
      rejectionReason: null,
      processingVersion: POINT_VALIDATION_VERSION,
      startsNewSegment: true,
    });
  });
});
