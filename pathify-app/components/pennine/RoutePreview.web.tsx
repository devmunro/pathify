import { useEffect, useState } from "react";
import { useWindowDimensions } from "react-native";
import {
  bowes,
  boundsOf,
  entireRoute,
  getSelection,
  previewWaypoints,
  type Selection,
} from "./model";
export default function RoutePreview({
  selection,
  showWaypoints,
  onSelectStage,
}: {
  selection: Selection;
  showWaypoints: boolean;
  onSelectStage: (id: number | "bowes") => void;
}) {
  const { width } = useWindowDimensions();
  const [viewportReady, setViewportReady] = useState(false);
  useEffect(() => {
    setViewportReady(true);
  }, []);
  const compact = !viewportReady || width < 650;
  const coordinates = getSelection(selection).coordinates;
  const [[west, south], [east, north]] = boundsOf(coordinates);
  const scale = Math.min(
    420 / Math.max((east - west) * 0.57, 0.01),
    (compact ? 570 : 640) / Math.max(north - south, 0.01),
  );
  const centerX = (west + east) / 2,
    centerY = (north + south) / 2;
  const xy = ([lon, lat]: [number, number]) =>
    [
      240 + (lon - centerX) * 0.57 * scale,
      370 - (lat - centerY) * scale,
    ] as const;
  const path = (points: typeof coordinates) =>
    points
      .map((coord, i) => {
        const [x, y] = xy(coord);
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  const markerPositions = previewWaypoints(selection).map(
    ({ geometry, properties }, index) => ({
      properties,
      index,
      xy: xy(geometry.coordinates),
    }),
  );
  const mainPath = selection === "all" ? path(entireRoute) : path(coordinates);
  return (
    <div
      style={{
        height: "100%",
        width: "100%",
        position: "relative",
        background: "#edf1e7",
        overflow: "hidden",
      }}
    >
      <svg
        viewBox="0 0 480 740"
        width="100%"
        height="100%"
        aria-label="Trail geometry overview, not a navigable map"
        fontFamily="system-ui, sans-serif"
      >
        <defs>
          <pattern
            id="grid"
            width="38"
            height="38"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 38 0 L 0 0 0 38"
              fill="none"
              stroke="#d8e2d3"
              strokeWidth="1"
            />
          </pattern>
        </defs>
        <rect width="480" height="740" fill="url(#grid)" />
        <path
          d={mainPath}
          fill="none"
          stroke="#fff"
          strokeWidth="8"
          strokeLinejoin="round"
        />
        <path
          d={mainPath}
          fill="none"
          stroke="#338366"
          strokeWidth="4.5"
          opacity={selection === "bowes" ? 0 : 1}
          strokeLinejoin="round"
        />
        {(selection === "all" || selection === 9 || selection === "bowes") && (
          <path
            d={path(bowes.coordinates)}
            fill="none"
            stroke="#b37027"
            strokeDasharray="5 4"
            strokeWidth="3"
          />
        )}
        {selection !== "all" && (
          <path
            d={path(coordinates)}
            fill="none"
            stroke={selection === "bowes" ? "#b37027" : "#14674c"}
            strokeWidth="5.5"
            strokeLinejoin="round"
          />
        )}
        {showWaypoints &&
          markerPositions.map(({ properties, index, xy: [x, y] }) => {
            if (x < 12 || x > 468 || y < 20 || y > 720) return null;
            const nearby = markerPositions.find(
              (marker) =>
                marker.index !== index &&
                Math.abs(marker.xy[1] - y) < 20 &&
                Math.abs(marker.xy[0] - x) < 150,
            );
            const left = nearby
              ? x < nearby.xy[0]
              : x > 355
                ? true
                : x < 125
                  ? false
                  : index % 2 === 1;
            const labelVisible =
              !compact ||
              selection !== "all" ||
              properties.terminal ||
              [5, 7, 9, 11, 13].includes(index);
            return (
              <g
                key={properties.name}
                role="button"
                tabIndex={0}
                aria-label={"Select " + properties.name}
                onClick={() => onSelectStage(properties.stageId)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectStage(properties.stageId);
                  }
                }}
                style={{ cursor: "pointer" }}
              >
                <circle
                  cx={x}
                  cy={y}
                  r={compact ? 17 : 12}
                  fill="transparent"
                />
                <circle
                  cx={x}
                  cy={y}
                  r={properties.terminal ? 6 : 4.5}
                  fill={properties.terminal ? "#14382b" : "#fff"}
                  stroke={properties.alternate ? "#b37027" : "#14674c"}
                  strokeWidth="2"
                />
                {labelVisible && (
                  <text
                    x={x + (left ? -10 : 10)}
                    y={y + 4}
                    textAnchor={left ? "end" : "start"}
                    fontSize={compact ? 15 : 12}
                    fontWeight={properties.terminal ? 700 : 500}
                    fill="#173d30"
                    stroke="#edf1e7"
                    strokeWidth={3}
                    paintOrder="stroke"
                  >
                    {properties.name}
                  </text>
                )}
                <title>{properties.name}</title>
              </g>
            );
          })}
        <g transform="translate(37 83)" fill="#365547">
          <path
            d="M 0 17 L 0 0 M -4 6 L 0 0 L 4 6"
            stroke="#365547"
            strokeWidth="1.5"
            fill="none"
          />
          <text x="0" y="-6" textAnchor="middle" fontSize="12" fontWeight="700">
            N
          </text>
        </g>
      </svg>
      <div
        style={{
          position: "absolute",
          top: 14,
          left: 14,
          background: "#fff",
          color: "#365547",
          fontSize: 12,
          fontFamily: "system-ui, sans-serif",
          padding: "9px 12px",
          borderRadius: 10,
          maxWidth: "65%",
          boxShadow: "0 2px 12px #24452b16",
        }}
      >
        Route preview · Not a basemap
      </div>
    </div>
  );
}
