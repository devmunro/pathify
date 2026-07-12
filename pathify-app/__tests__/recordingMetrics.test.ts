import {
  calculateCumulativeDistanceM,
  calculateCumulativeMetrics,
  calculateDurationMetrics,
  calculateSmoothedElevation,
  ELEVATION_JITTER_THRESHOLD_M,
} from "@/utils/recording/metrics";

describe("golden recording metrics", () => {
  it("uses Haversine distance and never bridges a paused segment", () => {
    const distance = calculateCumulativeDistanceM([
      { sequence: 0, segmentId: "a", latitude: 0, longitude: 0, altitudeM: 0, accepted: true },
      { sequence: 1, segmentId: "a", latitude: 0, longitude: 0.001, altitudeM: 0, accepted: true },
      { sequence: 2, segmentId: "b", latitude: 0, longitude: 1, altitudeM: 0, accepted: true },
      { sequence: 3, segmentId: "b", latitude: 0, longitude: 1.001, altitudeM: 0, accepted: false },
    ]);
    expect(distance).toBeCloseTo(111.195, 2);
  });

  it("ignores sub-threshold altitude jitter while retaining sustained ascent and descent", () => {
    const elevation = calculateSmoothedElevation([
      { sequence: 0, segmentId: "a", latitude: 0, longitude: 0, altitudeM: 100, accepted: true },
      { sequence: 1, segmentId: "a", latitude: 0, longitude: 0, altitudeM: 101.5, accepted: true },
      { sequence: 2, segmentId: "a", latitude: 0, longitude: 0, altitudeM: 99, accepted: true },
      { sequence: 3, segmentId: "a", latitude: 0, longitude: 0, altitudeM: 104, accepted: true },
      { sequence: 4, segmentId: "a", latitude: 0, longitude: 0, altitudeM: 108, accepted: true },
      { sequence: 5, segmentId: "a", latitude: 0, longitude: 0, altitudeM: 104, accepted: true },
    ]);
    expect(ELEVATION_JITTER_THRESHOLD_M).toBe(3);
    expect(elevation).toEqual({ elevationGainM: 8, elevationLossM: 4, highestAltitudeM: 108, lowestAltitudeM: 99 });
  });

  it("derives elapsed, paused, and moving time exclusively from segment events", () => {
    expect(calculateDurationMetrics([
      { eventType: "recording_started", occurredAt: "2026-07-12T09:00:00.000Z" },
      { eventType: "paused", occurredAt: "2026-07-12T09:02:00.000Z" },
      { eventType: "resumed", occurredAt: "2026-07-12T09:05:30.000Z" },
      { eventType: "completed", occurredAt: "2026-07-12T09:10:00.000Z" },
    ])).toEqual({ elapsedTimeS: 600, pausedTimeS: 210, movingTimeS: 390 });
  });

  it("combines the golden computations into a compact provisional summary", () => {
    const metrics = calculateCumulativeMetrics(
      [{ sequence: 0, segmentId: "a", latitude: 0, longitude: 0, altitudeM: null, accepted: true }],
      [{ eventType: "recording_started", occurredAt: "2026-07-12T09:00:00.000Z" }],
      "2026-07-12T09:00:10.000Z"
    );
    expect(metrics).toMatchObject({ distanceM: 0, pointCount: 1, elapsedTimeS: 10, movingTimeS: 10, pausedTimeS: 0 });
  });
});
