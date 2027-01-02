import { useEffect, useRef, useState } from "react";
import MapGL, {
  Source,
  Layer,
  NavigationControl,
  ScaleControl,
  type MapRef,
  type MapMouseEvent,
} from "react-map-gl/mapbox-legacy";
import "mapbox-gl/dist/mapbox-gl.css";
import {
  boundsOf,
  bowesFeature,
  getSelection,
  lineFeature,
  mainFeature,
  waypoints,
} from "./model";
import type { PennineMapProps } from "./types";
import RoutePreview from "./RoutePreview.web";

export default function PennineMap(props: PennineMapProps) {
  // Mount a new Mapbox instance on token changes; clear stale error state with it.
  return <MapInstance key={props.token} {...props} />;
}

function MapInstance({
  selection,
  mapStyle,
  terrain,
  focusVersion,
  token,
  showWaypoints,
  onMapStatus,
  onSelectStage,
}: PennineMapProps) {
  const map = useRef<MapRef>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const loadRef = useRef(false);

  useEffect(() => {
    if (!token) {
      onMapStatus("preview");
      return;
    }
    onMapStatus("loading");
    // A restricted/invalid token or unavailable device WebGL must not strand the user.
    const timeout = setTimeout(() => {
      if (!loadRef.current) {
        setError(true);
        onMapStatus("error");
      }
    }, 18000);
    return () => clearTimeout(timeout);
  }, [token, onMapStatus]);

  useEffect(() => {
    if (ready)
      map.current?.fitBounds(boundsOf(getSelection(selection).coordinates), {
        padding: 60,
        duration: 650,
        maxZoom: 13,
      });
  }, [selection, ready, focusVersion]);
  useEffect(() => {
    if (ready) map.current?.easeTo({ pitch: terrain ? 45 : 0, duration: 450 });
  }, [ready, terrain]);

  const handleClick = (event: MapMouseEvent) => {
    const id = event.features?.find(
      (feature: {
        layer: { id: string };
        properties?: Record<string, unknown> | null;
      }) => feature.layer.id === "stage-markers",
    )?.properties?.stageId;
    if (id === "bowes" || (typeof id === "number" && id >= 1 && id <= 16))
      onSelectStage(id);
  };

  if (!token || error)
    return (
      <RoutePreview
        selection={selection}
        showWaypoints={showWaypoints}
        onSelectStage={onSelectStage}
      />
    );
  return (
    <MapGL
      ref={map}
      mapboxAccessToken={token}
      initialViewState={{
        bounds: boundsOf(getSelection("all").coordinates),
        fitBoundsOptions: { padding: 60 },
      }}
      style={{ width: "100%", height: "100%" }}
      mapStyle={
        mapStyle === "satellite"
          ? "mapbox://styles/mapbox/satellite-streets-v12"
          : "mapbox://styles/mapbox/outdoors-v12"
      }
      terrain={
        terrain ? { source: "pennine-dem", exaggeration: 1.2 } : undefined
      }
      onLoad={() => {
        loadRef.current = true;
        setReady(true);
        onMapStatus("ready");
      }}
      onError={(event) => {
        const issue = event.error;
        if (!loadRef.current || /\b(401|403)\b/.test(issue?.message || "")) {
          setError(true);
          onMapStatus("error");
        }
      }}
      interactiveLayerIds={showWaypoints ? ["stage-markers"] : []}
      onClick={handleClick}
    >
      <NavigationControl position="bottom-right" showCompass />
      <ScaleControl position="bottom-left" unit="metric" />
      {terrain && (
        <Source
          id="pennine-dem"
          type="raster-dem"
          url="mapbox://mapbox.mapbox-terrain-dem-v1"
          tileSize={512}
          maxzoom={14}
        />
      )}
      <Source id="pennine-main" type="geojson" data={mainFeature}>
        <Layer
          id="main-halo"
          type="line"
          layout={{ "line-cap": "round", "line-join": "round" }}
          paint={{
            "line-color": "#fff",
            "line-width": 6,
            "line-opacity": 0.92,
          }}
        />
        <Layer
          id="main-route"
          type="line"
          layout={{ "line-cap": "round", "line-join": "round" }}
          paint={{
            "line-color": "#27775a",
            "line-width": 3.5,
            "line-opacity": selection === "all" ? 1 : 0.45,
          }}
        />
      </Source>
      <Source id="pennine-bowes" type="geojson" data={bowesFeature}>
        <Layer
          id="bowes-route"
          type="line"
          paint={{
            "line-color": "#bf741f",
            "line-width": 4,
            "line-dasharray": [2, 2],
          }}
        />
      </Source>
      {selection !== "all" && (
        <Source
          id="pennine-selected"
          type="geojson"
          data={lineFeature(getSelection(selection).coordinates)}
        >
          <Layer
            id="selected-halo"
            type="line"
            paint={{ "line-color": "#ffffff", "line-width": 9 }}
          />
          <Layer
            id="selected-route"
            type="line"
            layout={{ "line-cap": "round", "line-join": "round" }}
            paint={{
              "line-color": selection === "bowes" ? "#bf741f" : "#14674c",
              "line-width": 6,
            }}
          />
        </Source>
      )}
      {showWaypoints && (
        <Source id="pennine-waypoints" type="geojson" data={waypoints}>
          <Layer
            id="stage-markers"
            type="circle"
            paint={{
              "circle-color": [
                "case",
                ["get", "terminal"],
                "#173d30",
                "#ffffff",
              ],
              "circle-radius": ["case", ["get", "terminal"], 6, 4.5],
              "circle-stroke-color": "#14674c",
              "circle-stroke-width": 2,
            }}
          />
          <Layer
            id="stage-labels"
            type="symbol"
            layout={{
              "text-field": ["get", "name"],
              "text-size": 12,
              "text-offset": [0, 1.2],
              "text-anchor": "top",
              "text-allow-overlap": false,
            }}
            paint={{
              "text-color": "#173d30",
              "text-halo-color": "#ffffff",
              "text-halo-width": 1.5,
            }}
          />
        </Source>
      )}
    </MapGL>
  );
}
