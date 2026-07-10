import React from "react";
import { ShapeSource, LineLayer, CircleLayer } from "@rnmapbox/maps";
import { THEME } from "@/constants/Theme";

interface GuidedRouteLayerProps {
  previewRoute: number[][] | null;
  completedRoute?: number[][] | null;
  remainingRoute?: number[][] | null;
}

const buildLineFeature = (coordinates: number[][]) => ({
  type: "Feature" as const,
  properties: {},
  geometry: { type: "LineString" as const, coordinates },
});

export const GuidedRouteLayer: React.FC<GuidedRouteLayerProps> = ({
  previewRoute,
  completedRoute,
  remainingRoute,
}) => {
  if (!previewRoute || previewRoute.length === 0) return null;

  const startPoint = previewRoute[0];
  const endPoint = previewRoute[previewRoute.length - 1];
  const isFollowingRoute = Boolean(completedRoute || remainingRoute);
  const routeToRender = remainingRoute && remainingRoute.length >= 2 ? remainingRoute : previewRoute;

  return (
    <>
      <ShapeSource
        id="guided-remaining-source"
        shape={{
          type: "FeatureCollection",
          features: [buildLineFeature(routeToRender)],
        }}
      >
        <LineLayer
          id="guided-remaining-line"
          style={{
            lineColor: THEME.secondary,
            lineWidth: isFollowingRoute ? 5 : 6,
            lineOpacity: 0.85,
            lineCap: "round",
            lineJoin: "round",
            lineDasharray: isFollowingRoute ? [1.4, 1.8] : [1, 0],
          }}
        />
      </ShapeSource>

      {completedRoute && (
        <ShapeSource
          id="guided-completed-source"
          shape={{
            type: "FeatureCollection",
            features: [buildLineFeature(completedRoute)],
          }}
        >
          <LineLayer
            id="guided-completed-line"
            style={{
              lineColor: THEME.primary,
              lineWidth: 7,
              lineOpacity: 0.95,
              lineCap: "round",
              lineJoin: "round",
            }}
          />
        </ShapeSource>
      )}

      <ShapeSource
        id="guided-start-source"
        shape={{
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: {},
              geometry: { type: "Point", coordinates: startPoint },
            },
          ],
        }}
      >
        <CircleLayer
          id="guided-start-marker"
          style={{
            circleRadius: 7,
            circleColor: THEME.success,
            circleStrokeWidth: 2,
            circleStrokeColor: THEME.surface_container_lowest,
          }}
        />
      </ShapeSource>

      <ShapeSource
        id="guided-end-source"
        shape={{
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: {},
              geometry: { type: "Point", coordinates: endPoint },
            },
          ],
        }}
      >
        <CircleLayer
          id="guided-end-marker"
          style={{
            circleRadius: 7,
            circleColor: THEME.error,
            circleStrokeWidth: 2,
            circleStrokeColor: THEME.surface_container_lowest,
          }}
        />
      </ShapeSource>
    </>
  );
};
