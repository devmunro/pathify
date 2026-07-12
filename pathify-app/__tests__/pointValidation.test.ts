import {
  MAX_HIKING_SPEED_M_S,
  POINT_VALIDATION_VERSION,
  validateObservedPoint,
} from "@/utils/recording/pointValidation";

const baseline = {
  lastObservedAt: "2026-07-12T09:00:00.000Z",
  lastAcceptedPoint: { latitude: 54, longitude: -2, observedAt: "2026-07-12T09:00:00.000Z" },
};

describe("versioned GPS point validation", () => {
  it("rejects duplicate and out-of-order GPS timestamps", () => {
    expect(validateObservedPoint({ latitude: 54, longitude: -2, observedAt: baseline.lastObservedAt, speedMps: null }, baseline))
      .toMatchObject({ accepted: false, rejectionReason: "duplicate_timestamp", processingVersion: POINT_VALIDATION_VERSION });
    expect(validateObservedPoint({ latitude: 54, longitude: -2, observedAt: "2026-07-12T08:59:59.000Z", speedMps: null }, baseline))
      .toMatchObject({ accepted: false, rejectionReason: "out_of_order_timestamp" });
  });

  it("rejects reported and inferred speed spikes over 30 km/h", () => {
    expect(validateObservedPoint({ latitude: 54, longitude: -2, observedAt: "2026-07-12T09:00:05.000Z", speedMps: MAX_HIKING_SPEED_M_S + 0.01 }, baseline))
      .toMatchObject({ accepted: false, rejectionReason: "speed_spike" });
    expect(validateObservedPoint({ latitude: 54.01, longitude: -2, observedAt: "2026-07-12T09:00:05.000Z", speedMps: null }, baseline))
      .toMatchObject({ accepted: false, rejectionReason: "speed_spike" });
  });

  it("accepts an ordered walking point with the current validation version", () => {
    expect(validateObservedPoint({ latitude: 54.00001, longitude: -2, observedAt: "2026-07-12T09:00:05.000Z", speedMps: 1.4 }, baseline))
      .toEqual({ accepted: true, rejectionReason: null, processingVersion: POINT_VALIDATION_VERSION });
  });
});
