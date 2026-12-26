import React from "react";
import { fireEvent, render } from "@testing-library/react-native";

import { QuickStartCard } from "@/components/home/QuickStartCard";
import type { RoutePoint } from "@/types/domain";
import { buildLiveSharePatch } from "@/utils/liveSharePayload";

jest.mock("expo-router", () => ({
  router: { push: jest.fn() },
}));

describe("PATH-052 explicit recording start contract", () => {
  it("centers Quick Start navigation without sending a remote auto-start command", () => {
    const { router } = jest.requireMock("expo-router") as { router: { push: jest.Mock } };
    const screen = render(<QuickStartCard userCoords={{ latitude: 0, longitude: 0 }} />);

    fireEvent.press(screen.getByLabelText("Open hike recording map"));

    expect(router.push).toHaveBeenCalledWith({
      pathname: "/map",
      params: { latitude: 0, longitude: 0 },
    });
    expect(router.push.mock.calls[0][0].params).not.toHaveProperty("autoStart");
    expect(screen.getByLabelText("Open hike recording map").props.accessibilityHint)
      .toContain("recording starts only after you press Record Hike");
  });
});

describe("M2 bounded Live Share mobile PATCH contract", () => {
  it("sends only the newest two recorded points and never planned geometry", () => {
    const route: RoutePoint[] = [0, 1, 2].map((index) => ({
      lng: index,
      lat: 0,
      altitude: null,
      timestamp: `2026-08-17T12:00:0${index}.000Z`,
    }));

    const patch = buildLiveSharePatch(route, 1.2, 30);

    expect(patch).toEqual({
      latest_point: route[2],
      path: [route[1], route[2]],
      distance_km: 1.2,
      elevation_gain_m: 30,
    });
    expect(patch).not.toHaveProperty("planned_route");
    expect(buildLiveSharePatch([], 0, 0)).toBeNull();
  });
});
