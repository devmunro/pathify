import { useEffect, useRef, useState } from "react";
import Mapbox, { Camera, MapView, ShapeSource, LineLayer, RasterDemSource, Terrain } from "@rnmapbox/maps";
import { boundsOf, bowesFeature, getSelection, lineFeature, mainFeature } from "./model";
import type { PennineMapProps } from "./types";
import MapUnavailable from "./MapUnavailable";

export default function PennineMap({ selection, mapStyle, terrain, focusVersion }: PennineMapProps) {
  const camera=useRef<Camera>(null);
  const [ready,setReady]=useState(false);
  useEffect(()=>{
    const [sw,ne]=boundsOf(getSelection(selection).coordinates);
    if(ready) camera.current?.fitBounds(ne,sw,48,800);
  },[selection,ready,focusVersion]);
  if(!process.env.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN) return <MapUnavailable/>;
  return <MapView style={{flex:1}} styleURL={mapStyle==="satellite"?Mapbox.StyleURL.SatelliteStreet:Mapbox.StyleURL.Outdoors} onDidFinishLoadingMap={()=>setReady(true)}>
    <Camera ref={camera} defaultSettings={{centerCoordinate:[-2.15,54.45],zoomLevel:6.5}} pitch={terrain?48:0}/>
    {terrain && <RasterDemSource id="pennine-dem" url="mapbox://mapbox.mapbox-terrain-dem-v1" tileSize={512} maxZoomLevel={14}><Terrain sourceID="pennine-dem" style={{exaggeration:1.2}}/></RasterDemSource>}
    <ShapeSource id="pennine-main" shape={mainFeature}>
      <LineLayer id="main-halo" style={{lineColor:"#ffffff",lineWidth:5,lineCap:"round",lineJoin:"round"}}/>
      <LineLayer id="main-route" style={{lineColor:"#27775a",lineWidth:3,lineOpacity:selection==="all"?1:0.55,lineCap:"round",lineJoin:"round"}}/>
    </ShapeSource>
    <ShapeSource id="pennine-bowes" shape={bowesFeature}>
      <LineLayer id="bowes-route" style={{lineColor:"#bf741f",lineWidth:4,lineDasharray:[2,2]}}/>
    </ShapeSource>
    {selection!=="all" && <ShapeSource id="pennine-selected" shape={lineFeature(getSelection(selection).coordinates)}>
      <LineLayer id="selected-halo" style={{lineColor:"#ffffff",lineWidth:8}}/>
      <LineLayer id="selected-route" style={{lineColor:selection==="bowes"?"#bf741f":"#14674c",lineWidth:5,lineCap:"round",lineJoin:"round"}}/>
    </ShapeSource>}
  </MapView>;
}
