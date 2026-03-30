import React from "react";
import Mapbox, { ShapeSource, LineLayer, CircleLayer } from "@rnmapbox/maps";
import { THEME } from "@/constants/Theme";

interface PlanningLayerProps {
  isPlanning: boolean;
  plannedRoute: number[][];
  planningSegments: number[][][];
}

/**
 * Map layer for displaying a planned route under construction.
 */
export const PlanningLayer: React.FC<PlanningLayerProps> = ({ 
  isPlanning, 
  plannedRoute, 
  planningSegments 
}) => {
  if (!isPlanning) return null;

  return (
    <>
      <ShapeSource 
        id="planned-source" 
        shape={{ 
          type: "FeatureCollection", 
          features: [{ 
            type: "Feature", 
            properties: {}, 
            geometry: { type: "LineString", coordinates: plannedRoute } 
          }] 
        }}
      >
        <LineLayer 
          id="planned-line" 
          style={{ 
            lineColor: THEME.primary_fixed, 
            lineWidth: 5, 
            lineDasharray: [2, 1], 
            lineCap: "round" 
          }} 
        />
      </ShapeSource>
      
      <ShapeSource 
        id="waypoints-source" 
        shape={{ 
          type: "FeatureCollection" as const, 
          features: (planningSegments.map((seg, i) => ({
            type: "Feature" as const,
            id: `wp-${i}`,
            properties: { index: i },
            geometry: { type: "Point" as const, coordinates: seg[0] }
          })) as any[]).concat(planningSegments.length > 0 ? [{
            type: "Feature" as const,
            id: `wp-last`,
            properties: { index: planningSegments.length },
            geometry: { type: "Point" as const, coordinates: planningSegments[planningSegments.length - 1][planningSegments[planningSegments.length - 1].length - 1] }
          }] : [])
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
