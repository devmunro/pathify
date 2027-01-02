import { useEffect, useRef, useState } from "react";
import Mapbox, {
  Camera,
  MapView,
  ShapeSource,
  LineLayer,
  CircleLayer,
  SymbolLayer,
  RasterDemSource,
  Terrain,
} from "@rnmapbox/maps";
import {
  boundsOf,
  bowesFeature,
  getSelection,
  lineFeature,
  mainFeature,
  waypoints,
} from "./model";
import type { PennineMapProps } from "./types";
import MapUnavailable from "./MapUnavailable";

export default function PennineMap(props: PennineMapProps) {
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
  const camera = useRef<Camera>(null);
  const [ready, setReady] = useState(false);
  const [tokenReady, setTokenReady] = useState(false);
  const [error, setError] = useState(false);
  const loaded = useRef(false);
  useEffect(() => {
    if (!token) {
      onMapStatus("preview");
      return;
    }
    let active = true;
    onMapStatus("loading");
    void Mapbox.setAccessToken(token)
      .then(() => {
        if (active) setTokenReady(true);
      })
      .catch(() => {
        if (active) {
          setError(true);
          onMapStatus("error");
        }
      });
    const timeout = setTimeout(() => {
      if (active && !loaded.current) {
        setError(true);
        onMapStatus("error");
      }
    }, 18000);
    return () => {
      active = false;
      clearTimeout(timeout);
    };
  }, [token, onMapStatus]);
  useEffect(() => {
    const [sw, ne] = boundsOf(getSelection(selection).coordinates);
    if (ready) camera.current?.fitBounds(ne, sw, 60, 650);
  }, [selection, ready, focusVersion]);
  if (!token || error)
    return (
      <MapUnavailable
        message={
          error
            ? "Mapbox could not load. Check the public token and connection in Settings."
            : "Add your public Mapbox token in Settings. The stage list and route exports are available."
        }
      />
    );
  if (!tokenReady) return <MapUnavailable message="Preparing Mapbox…" />;
  return (
    <MapView
      style={{ flex: 1 }}
      styleURL={
        mapStyle === "satellite"
          ? Mapbox.StyleURL.SatelliteStreet
          : Mapbox.StyleURL.Outdoors
      }
      onDidFinishLoadingMap={() => {
        loaded.current = true;
        setReady(true);
        onMapStatus("ready");
      }}
      onMapLoadingError={() => {
        if (!loaded.current) {
          setError(true);
          onMapStatus("error");
        }
      }}
    >
      <Camera
        ref={camera}
        defaultSettings={{ centerCoordinate: [-2.15, 54.45], zoomLevel: 6.5 }}
        pitch={terrain ? 45 : 0}
      />
      {terrain && (
        <RasterDemSource
          id="pennine-dem"
          url="mapbox://mapbox.mapbox-terrain-dem-v1"
          tileSize={512}
          maxZoomLevel={14}
        >
          <Terrain sourceID="pennine-dem" style={{ exaggeration: 1.2 }} />
        </RasterDemSource>
      )}
      <ShapeSource id="pennine-main" shape={mainFeature}>
        <LineLayer
          id="main-halo"
          style={{
            lineColor: "#ffffff",
            lineWidth: 6,
            lineCap: "round",
            lineJoin: "round",
          }}
        />
        <LineLayer
          id="main-route"
          style={{
            lineColor: "#27775a",
            lineWidth: 3.5,
            lineOpacity: selection === "all" ? 1 : 0.45,
            lineCap: "round",
            lineJoin: "round",
          }}
        />
      </ShapeSource>
      <ShapeSource id="pennine-bowes" shape={bowesFeature}>
        <LineLayer
          id="bowes-route"
          style={{ lineColor: "#bf741f", lineWidth: 4, lineDasharray: [2, 2] }}
        />
      </ShapeSource>
      {selection !== "all" && (
        <ShapeSource
          id="pennine-selected"
          shape={lineFeature(getSelection(selection).coordinates)}
        >
          <LineLayer
            id="selected-halo"
            style={{ lineColor: "#ffffff", lineWidth: 9 }}
          />
          <LineLayer
            id="selected-route"
            style={{
              lineColor: selection === "bowes" ? "#bf741f" : "#14674c",
              lineWidth: 6,
              lineCap: "round",
              lineJoin: "round",
            }}
          />
        </ShapeSource>
      )}
      {showWaypoints && (
        <ShapeSource
          id="pennine-waypoints"
          shape={waypoints}
          onPress={(event) => {
            const id = event.features[0]?.properties?.stageId;
            if (
              id === "bowes" ||
              (typeof id === "number" && id >= 1 && id <= 16)
            )
              onSelectStage(id);
          }}
        >
          <CircleLayer
            id="stage-markers"
            style={{
              circleColor: ["case", ["get", "terminal"], "#173d30", "#ffffff"],
              circleRadius: ["case", ["get", "terminal"], 6, 4.5],
              circleStrokeColor: "#14674c",
              circleStrokeWidth: 2,
            }}
          />
          <SymbolLayer
            id="stage-labels"
            style={{
              textField: ["get", "name"],
              textSize: 12,
              textOffset: [0, 1.2],
              textAnchor: "top",
              textColor: "#173d30",
              textHaloColor: "#ffffff",
              textHaloWidth: 1.5,
              textAllowOverlap: false,
            }}
          />
        </ShapeSource>
      )}
    </MapView>
  );
}
