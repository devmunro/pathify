import { useEffect, useRef, useState } from "react";
import Map, { Source, Layer, NavigationControl, type MapRef } from "react-map-gl/mapbox-legacy";
import "mapbox-gl/dist/mapbox-gl.css";
import { boundsOf, bowesFeature, getSelection, lineFeature, mainFeature } from "./model";
import type { PennineMapProps } from "./types";
import RoutePreview from "./RoutePreview.web";

const token = process.env.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN;
export default function PennineMap({ selection, mapStyle, terrain, focusVersion }: PennineMapProps) {
  const map = useRef<MapRef>(null);
  const [ready,setReady] = useState(false);
  const bounds = boundsOf(getSelection(selection).coordinates);
  useEffect(() => {
    if (ready) map.current?.fitBounds(bounds, {padding: 46, duration: 800, maxZoom: 13});
  }, [selection,ready,focusVersion]); // selection determines immutable bounds
  useEffect(() => { if (ready) map.current?.easeTo({pitch:terrain ? 48 : 0,duration:500}); },[ready,terrain]);
  if (!token) return <RoutePreview selection={selection} />;
  return <Map
    ref={map} mapboxAccessToken={token}
    initialViewState={{bounds: boundsOf(getSelection("all").coordinates),fitBoundsOptions:{padding:46}}}
    style={{width:"100%",height:"100%"}}
    mapStyle={mapStyle==="satellite" ? "mapbox://styles/mapbox/satellite-streets-v12" : "mapbox://styles/mapbox/outdoors-v12"}
    terrain={terrain ? {source:"pennine-dem",exaggeration:1.2} : undefined}
    onLoad={()=>setReady(true)}
  >
    <NavigationControl position="bottom-right"/>
    {terrain && <Source id="pennine-dem" type="raster-dem" url="mapbox://mapbox.mapbox-terrain-dem-v1" tileSize={512} maxzoom={14}/>}
    <Source id="pennine-main" type="geojson" data={mainFeature}>
      <Layer id="main-halo" type="line" layout={{"line-cap":"round","line-join":"round"}} paint={{"line-color":"#fff","line-width":5,"line-opacity":0.9}}/>
      <Layer id="main-route" type="line" layout={{"line-cap":"round","line-join":"round"}} paint={{"line-color":"#27775a","line-width":3,"line-opacity":selection==="all"?1:0.55}}/>
    </Source>
    <Source id="pennine-bowes" type="geojson" data={bowesFeature}>
      <Layer id="bowes-route" type="line" paint={{"line-color":"#bf741f","line-width":4,"line-dasharray":[2,2]}}/>
    </Source>
    {selection!=="all" && <Source id="pennine-selected" type="geojson" data={lineFeature(getSelection(selection).coordinates)}>
      <Layer id="selected-halo" type="line" paint={{"line-color":"#ffffff","line-width":8}}/>
      <Layer id="selected-route" type="line" layout={{"line-cap":"round","line-join":"round"}} paint={{"line-color":selection==="bowes"?"#bf741f":"#14674c","line-width":5}}/>
    </Source>}
  </Map>;
}
