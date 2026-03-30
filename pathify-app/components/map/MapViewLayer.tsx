import React from "react";
import Mapbox, {
  RasterDemSource,
  Terrain,
  Atmosphere,
  SkyLayer,
  HillshadeLayer,
  FillExtrusionLayer,
} from "@rnmapbox/maps";
import { THEME } from "@/constants/Theme";

interface MapViewLayerProps {
  viewMode: "2d" | "3d";
}

/**
 * Base map layer providing terrain, atmosphere, and 3D buildings.
 */
export const MapViewLayer: React.FC<MapViewLayerProps> = ({ viewMode }) => {
  return (
    <>
      <RasterDemSource id="mapbox-dem" url="mapbox://mapbox.mapbox-terrain-dem-v1" tileSize={512} />
      {viewMode === "3d" && <Terrain sourceID="mapbox-dem" style={{ exaggeration: 3.0 }} />}
      <Atmosphere 
        style={{ 
          color: THEME.primary_container, // Forest mist base
          range: [2, 12], 
          horizonBlend: 0.5, 
          highColor: THEME.primary, 
          spaceColor: THEME.on_surface 
        }} 
      />
      <SkyLayer id="sky-layer" style={{ skyType: "atmosphere", skyAtmosphereSunIntensity: 15 }} />
      <HillshadeLayer id="pathify-hillshade" sourceID="mapbox-dem" style={{ hillshadeExaggeration: 0.8 }} />
      
      {viewMode === "3d" && (
        <FillExtrusionLayer
          id="building-3d"
          sourceID="composite"
          sourceLayerID="building"
          minZoomLevel={14.5}
          maxZoomLevel={22}
          style={{
            fillExtrusionColor: THEME.surface_container_high,
            fillExtrusionHeight: ["get", "height"],
            fillExtrusionBase: ["get", "min_height"],
            fillExtrusionOpacity: 0.85,
            fillExtrusionAmbientOcclusionIntensity: 0.4,
          }}
        />
      )}
    </>
  );
};
