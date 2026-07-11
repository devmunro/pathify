import { maximumKnownAltitude, toApiRoutePoint } from "@/utils/routePoints";

describe("route point boundary adapters", () => {
  it("preserves zero altitude and represents missing altitude as null", () => {
    expect(toApiRoutePoint([0, 51, 0, "2026-07-12T09:00:00.000Z"], "fallback").altitude).toBe(0);
    expect(toApiRoutePoint([0, 51, undefined, "2026-07-12T09:00:00.000Z"], "fallback").altitude).toBeNull();
  });

  it("calculates maximum altitude only from known object fields", () => {
    expect(maximumKnownAltitude([
      { lat: 51, lng: 0, altitude: null },
      { lat: 51.1, lng: 0.1, altitude: 0 },
      { lat: 51.2, lng: 0.2, altitude: 125 },
    ])).toBe(125);
    expect(maximumKnownAltitude([{ lat: 51, lng: 0, altitude: null }])).toBeNull();
  });
});
