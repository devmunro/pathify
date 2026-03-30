import React from "react";
import Mapbox, { ShapeSource, LineLayer } from "@rnmapbox/maps";
import { THEME } from "@/constants/Theme";

interface GuidedRouteLayerProps {
  guidedRoute: number[][] | null;
}

export const GuidedRouteLayer: React.FC<GuidedRouteLayerProps> = ({ guidedRoute }) => {
  if (!guidedRoute) return null;

  return (
    <ShapeSource 
      id="guided-source" 
      shape={{ 
        type: "FeatureCollection", 
        features: [{ 
          type: "Feature", 
          properties: {}, 
          geometry: { type: "LineString", coordinates: guidedRoute } 
        }] 
      }}
    >
      <LineLayer 
        id="guided-line" 
        style={{ 
          lineColor: THEME.secondary, 
          lineWidth: 6, 
          lineOpacity: 0.8, 
          lineCap: "round" 
        }} 
      />
    </ShapeSource>
  );
};
