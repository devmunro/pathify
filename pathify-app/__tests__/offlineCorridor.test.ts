import { APP_LIMITS } from "@/constants/appLimits";
import {
  planOfflineRouteCorridor,
  validateOfflineCorridorBounds,
} from "@/utils/offlineCorridor";

describe("offline corridor planning", () => {
  it("segments a curved stored route into deterministic bounded boxes in traversal order", () => {
    const route = [[0, 0], [0.09, 0], [0.09, 0.09]];
    const first = planOfflineRouteCorridor(route);
    const second = planOfflineRouteCorridor(route);

    expect(first).toEqual(second);
    expect(first.valid).toBe(true);
    if (!first.valid) return;

    expect(first.plan.minZoom).toBe(10);
    expect(first.plan.maxZoom).toBe(15);
    expect(first.plan.segments.length).toBeGreaterThan(1);
    expect(first.plan.segments.map((segment) => segment.order)).toEqual(
      first.plan.segments.map((_, index) => index)
    );
    expect(first.plan.segments.every((segment) => (
      segment.corridorSegmentId.startsWith("corridor-v1-")
      && segment.routeLengthMeters <= APP_LIMITS.offlineMaps.maxPackRouteLengthMeters
      && segment.areaSquareMeters <= APP_LIMITS.offlineMaps.maxPackAreaSquareMeters
      && segment.spanMeters <= APP_LIMITS.offlineMaps.maxPackSpanMeters
      && segment.minZoom === 10
      && segment.maxZoom === 15
    ))).toBe(true);

    const giantBoxExists = first.plan.segments.some((segment) => (
      segment.bounds.southWest[0] <= route[0][0]
      && segment.bounds.southWest[1] <= route[0][1]
      && segment.bounds.northEast[0] >= route[route.length - 1][0]
      && segment.bounds.northEast[1] >= route[route.length - 1][1]
    ));
    expect(giantBoxExists).toBe(false);
  });

  it("rejects malformed WGS84 geometry and out-of-policy buffers", () => {
    expect(planOfflineRouteCorridor([[0, 0], [Number.POSITIVE_INFINITY, 1]])).toMatchObject({
      valid: false,
      code: "invalid_route_geometry",
    });
    expect(planOfflineRouteCorridor([[0, 0], [0.01, 0.01]], 0)).toMatchObject({
      valid: false,
      code: "invalid_buffer",
    });
    expect(
      planOfflineRouteCorridor(
        [[0, 0], [0.01, 0.01]],
        APP_LIMITS.offlineMaps.maxBufferMeters + 1
      )
    ).toMatchObject({ valid: false, code: "invalid_buffer" });
  });

  it("fails closed at the international date line and polar rendering limit", () => {
    expect(planOfflineRouteCorridor([[179.9, 0], [-179.9, 0]])).toMatchObject({
      valid: false,
      code: "dateline_unsupported",
    });
    expect(planOfflineRouteCorridor([[179.95, 80], [179.94, 80.01]])).toMatchObject({
      valid: false,
      code: "dateline_unsupported",
    });
    expect(planOfflineRouteCorridor([[0, 85.01], [0.01, 85.01]])).toMatchObject({
      valid: false,
      code: "polar_unsupported",
    });
  });

  it("fails instead of emitting more than the maximum number of corridor parts", () => {
    const route: number[][] = [[0, 0]];
    let longitude = 0;
    let latitude = 0;
    for (let index = 0; index < 35; index += 1) {
      if (index % 2 === 0) longitude += 0.05;
      else latitude += 0.05;
      route.push([longitude, latitude]);
    }

    expect(planOfflineRouteCorridor(route)).toMatchObject({
      valid: false,
      code: "segment_limit_exceeded",
    });
  });

  it("enforces the combined corridor area cap", () => {
    const diagonalRoute = Array.from({ length: 7 }, (_, index) => [index * 0.2, index * 0.2]);
    expect(
      planOfflineRouteCorridor(diagonalRoute, APP_LIMITS.offlineMaps.maxBufferMeters)
    ).toMatchObject({ valid: false, code: "total_area_exceeded" });
  });

  it("validates provider-facing boxes independently", () => {
    expect(validateOfflineCorridorBounds({
      southWest: [-0.01, -0.01],
      northEast: [0.01, 0.01],
    })).toMatchObject({ valid: true });
    expect(validateOfflineCorridorBounds({
      southWest: [10, 10],
      northEast: [9, 11],
    })).toMatchObject({ valid: false, code: "invalid_bounds" });
    expect(validateOfflineCorridorBounds({
      southWest: [-1, 85.1],
      northEast: [1, 85.2],
    })).toMatchObject({ valid: false, code: "polar_unsupported" });
  });
});
