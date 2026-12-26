import React from "react";
import { ShapeSource, LineLayer, CircleLayer } from "@rnmapbox/maps";
import { THEME } from "@/constants/Theme";
import type { RouteGeometryMode } from "@/utils/routeGeometry";

interface PlanningLayerProps {
  isPlanning: boolean;
  plannedRoute: number[][];
  planningWaypoints: number[][];
  routeGeometryMode: RouteGeometryMode;
}

/**
 * Map layer for displaying a planned route under construction.
 */
export const PlanningLayer: React.FC<PlanningLayerProps> = ({ 
  isPlanning, 
  plannedRoute, 
  planningWaypoints,
  routeGeometryMode,
}) => {
  if (!isPlanning) return null;

  return (
    <>
      {plannedRoute.length >= 2 && (
        <ShapeSource
          id="planned-source"
          shape={{
            type: "FeatureCollection",
            features: [{
              type: "Feature",
              properties: {},
              geometry: { type: "LineString", coordinates: plannedRoute },
            }],
          }}
        >
          <LineLayer
            id="planned-line"
            style={{
              lineColor: routeGeometryMode === "direct" ? THEME.error : THEME.primary_fixed,
              lineWidth: 5,
              lineDasharray: routeGeometryMode === "direct" ? [1, 2] : [2, 1],
              lineCap: "round",
            }}
          />
        </ShapeSource>
      )}
      
      <ShapeSource 
        id="waypoints-source" 
        shape={{ 
          type: "FeatureCollection" as const, 
          features: planningWaypoints.map((waypoint, index) => ({
            type: "Feature" as const,
            id: `wp-${index}`,
            properties: { index },
            geometry: { type: "Point" as const, coordinates: waypoint },
          })),
        }}
      >
        <CircleLayer 
          id="wp-circles" 
          style={{ 
            circleColor: THEME.surface_container_lowest, 
            circleRadius: 5, 
            circleStrokeWidth: 2, 
            circleStrokeColor: THEME.primary 
          }} 
        />
      </ShapeSource>
    </>
  );
};
