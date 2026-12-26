import React from "react";
import { View } from "react-native";
import { render } from "@testing-library/react-native";

import { PlanningLayer } from "@/components/map/PlanningLayer";
import { THEME } from "@/constants/Theme";

jest.mock("@rnmapbox/maps", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ReactModule = require("react");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View: NativeView } = require("react-native");
  return {
    ShapeSource: ({ id, children }: { id: string; children: React.ReactNode }) => (
      ReactModule.createElement(NativeView, { testID: id }, children)
    ),
    LineLayer: ({ id, style }: { id: string; style: object }) => (
      ReactModule.createElement(NativeView, { testID: id, routeStyle: style })
    ),
    CircleLayer: ({ id }: { id: string }) => (
      ReactModule.createElement(NativeView, { testID: id })
    ),
  };
});

describe("PATH-048 planning geometry presentation", () => {
  it("visually distinguishes an explicit direct/unrouted line", () => {
    const screen = render(
      <View>
        <PlanningLayer
          isPlanning
          plannedRoute={[[0, 0], [0.01, 0]]}
          planningWaypoints={[[0, 0], [0.01, 0]]}
          routeGeometryMode="direct"
        />
      </View>
    );

    expect(screen.getByTestId("planned-line").props.routeStyle).toMatchObject({
      lineColor: THEME.error,
      lineDasharray: [1, 2],
    });
  });
});
