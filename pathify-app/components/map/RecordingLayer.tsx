import React from "react";
import Mapbox, { ShapeSource, LineLayer, CircleLayer, UserLocation } from "@rnmapbox/maps";
import { THEME } from "@/constants/Theme";

interface RecordingLayerProps {
  isRecording: boolean;
  recordedRoute: number[][];
  startPoint: number[] | null;
}

/**
 * Map layer for displaying a live recorded route.
 */
export const RecordingLayer: React.FC<RecordingLayerProps> = ({ 
  isRecording, 
  recordedRoute, 
  startPoint 
}) => {
  return (
    <>
      <UserLocation visible={true} animated={true} />
      
      <ShapeSource 
        id="recorded-source" 
        shape={{ 
          type: "FeatureCollection", 
          features: [{ 
            type: "Feature", 
            properties: {}, 
            geometry: { type: "LineString", coordinates: recordedRoute } 
          }] 
        }}
      >
        <LineLayer 
          id="recorded-line" 
          style={{ 
            lineColor: THEME.primary_fixed, 
            lineWidth: 5, 
            lineCap: "round" 
          }} 
        />
      </ShapeSource>

      {startPoint && (
        <ShapeSource 
          id="start-point-source" 
          shape={{ 
            type: "Feature", 
            properties: {}, 
            geometry: { type: "Point", coordinates: startPoint } 
          }}
        >
          <CircleLayer 
            id="start-point" 
            style={{ 
              circleColor: THEME.success, 
              circleRadius: 6, 
              circleStrokeColor: THEME.surface_container_lowest, 
              circleStrokeWidth: 2 
            }} 
          />
        </ShapeSource>
      )}
    </>
  );
};
