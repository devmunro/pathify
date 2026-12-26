import { APP_LIMITS } from "@/constants/appLimits";
import { buildPlannedRoutePayload } from "@/utils/plannedRoutePayload";
import {
  routeGeometryCanBeSaved,
  serializedJsonByteLength,
  validateRouteGeometry,
} from "@/utils/routeGeometry";

const walking = {
  mode: "walking" as const,
  source: "mapbox_directions" as const,
};

describe("PATH-049 route geometry validation", () => {
  it("accepts finite WGS84 zero coordinates and retains source/mode truth", () => {
    const result = validateRouteGeometry([[0, 0], [0.01, 0]], {
      ...walking,
      expectedStart: [0, 0],
      expectedEnd: [0.01, 0],
    });

    expect(result).toMatchObject({
      valid: true,
      coordinates: [[0, 0], [0.01, 0]],
      pointCount: 2,
      mode: "walking",
      source: "mapbox_directions",
    });
    expect(routeGeometryCanBeSaved(result)).toBe(true);
  });

  it.each([
    { geometry: null, code: "not_an_array" },
    { geometry: [[0, 0]], code: "too_few_points" },
    { geometry: [[0, 0], [0, 0]], code: "not_distinct" },
    { geometry: [[Number.NaN, 0], [0.01, 0]], code: "invalid_coordinate" },
    { geometry: [[181, 0], [0.01, 0]], code: "invalid_coordinate" },
    { geometry: [[0, 91], [0.01, 0]], code: "invalid_coordinate" },
    { geometry: [[0, 0, 10_001], [0.01, 0]], code: "invalid_coordinate" },
    { geometry: [[0, 0], [0, 0.5]], code: "segment_too_long" },
  ])("rejects malformed or implausible geometry as $code", ({ geometry, code }) => {
    expect(validateRouteGeometry(geometry, walking)).toMatchObject({ valid: false, code });
  });

  it("enforces point, total-length, anchor, and mode/source bounds", () => {
    const tooMany = Array.from(
      { length: APP_LIMITS.routePlanning.maxGeometryPoints + 1 },
      (_, index) => [index / 100_000, 0]
    );
    expect(validateRouteGeometry(tooMany, walking)).toMatchObject({
      valid: false,
      code: "too_many_points",
    });

    const tooLong = Array.from({ length: 8 }, (_, index) => [0, index * 0.3]);
    expect(validateRouteGeometry(tooLong, walking)).toMatchObject({
      valid: false,
      code: "route_too_long",
    });

    expect(validateRouteGeometry([[0, 0], [0.01, 0]], {
      ...walking,
      expectedEnd: [0.02, 0],
    })).toMatchObject({ valid: false, code: "end_anchor_mismatch" });

    expect(validateRouteGeometry([[0, 0], [0.01, 0]], {
      mode: "walking",
      source: "user_selected_direct",
    })).toMatchObject({ valid: false, code: "invalid_mode_source" });
  });

  it("builds a bounded walking payload from validated geometry", () => {
    const result = buildPlannedRoutePayload({
      title: "  Equator Walk  ",
      description: "  A valid zero-coordinate route.  ",
      difficulty: 2,
      totalElevationGain: 10,
      elevationData: [0, 12],
      geometry: [[0, 0], [0.01, 0]],
      expectedStart: [0, 0],
      expectedEnd: [0.01, 0],
      ...walking,
    });

    expect(result.valid).toBe(true);
    if (!result.valid) return;
    expect(result).toMatchObject({ mode: "walking", source: "mapbox_directions" });
    expect(result.payload).toMatchObject({
      title: "Equator Walk",
      description: "A valid zero-coordinate route.",
      route_version: 1,
      geometry_source: "mapbox_directions",
      routing_profile: "walking",
      terrain_tags: [],
      start_location: { type: "Point", coordinates: [0, 0] },
      path: [
        { lng: 0, lat: 0, altitude: 0 },
        { lng: 0.01, lat: 0, altitude: 12 },
      ],
      image_url: null,
    });
    expect(result.payload.path.every((point) => !("timestamp" in point))).toBe(true);
    expect(result.payloadBytes).toBe(serializedJsonByteLength(result.payload));
    expect(result.payloadBytes).toBeLessThanOrEqual(APP_LIMITS.routePlanning.maxSavePayloadBytes);
  });

  it("blocks direct/unrouted geometry and invalid save fields before persistence", () => {
    expect(buildPlannedRoutePayload({
      title: "Direct line",
      description: "Preview only",
      difficulty: 2,
      totalElevationGain: 0,
      elevationData: [],
      geometry: [[0, 0], [0.01, 0]],
      mode: "direct",
      source: "user_selected_direct",
    })).toMatchObject({ valid: false, code: "unrouted_geometry" });

    expect(buildPlannedRoutePayload({
      title: "Route",
      description: "",
      difficulty: 2,
      totalElevationGain: 0,
      elevationData: [],
      geometry: [[0, 0], [0.01, 0]],
      ...walking,
    })).toMatchObject({ valid: false, code: "invalid_description" });

    expect(serializedJsonByteLength({
      raw: "x".repeat(APP_LIMITS.routePlanning.maxSavePayloadBytes),
    })).toBeGreaterThan(APP_LIMITS.routePlanning.maxSavePayloadBytes);
  });
});
