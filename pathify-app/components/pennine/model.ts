import data from "./route-data.json";

export type Coordinate = [number, number];
export type Bounds = [Coordinate, Coordinate];
export type Selection = "all" | "bowes" | number;
export type MapStyle = "outdoors" | "satellite";

export function decodeRoute(encoded: string): Coordinate[] {
  const points: Coordinate[] = [];
  let i = 0;
  const previous = [0, 0];
  while (i < encoded.length) {
    for (let axis = 0; axis < 2; axis++) {
      let number = 0,
        shift = 0,
        chunk: number;
      do {
        if (i >= encoded.length || shift > 30)
          throw new Error("Invalid trail geometry");
        chunk = encoded.charCodeAt(i++) - 63;
        if (chunk < 0 || chunk > 63) throw new Error("Invalid trail geometry");
        number |= (chunk & 31) << shift;
        shift += 5;
      } while (chunk >= 32);
      previous[axis] += number & 1 ? ~(number >> 1) : number >> 1;
    }
    points.push([previous[0] / 1e6, previous[1] / 1e6]);
  }
  return points;
}

export const stages = data.stages.map(({ encoded, ...stage }) => ({
  ...stage,
  coordinates: decodeRoute(encoded),
}));
export const bowes = {
  ...data.bowes,
  coordinates: decodeRoute(data.bowes.encoded),
};
export const entireRoute = stages.flatMap((stage, index) =>
  index ? stage.coordinates.slice(1) : stage.coordinates,
);

export function getSelection(id: Selection): {
  name: string;
  coordinates: Coordinate[];
  guideKm: number | null;
} {
  if (id === "all")
    return {
      name: "Edale to Kirk Yetholm",
      coordinates: entireRoute,
      guideKm: 431,
    };
  if (id === "bowes")
    return { name: bowes.name, coordinates: bowes.coordinates, guideKm: null };
  return stages.find((stage) => stage.id === id) ?? getSelection("all");
}

export function boundsOf(points: Coordinate[]): Bounds {
  if (!points.length) throw new Error("Route has no coordinates");
  let west = 180,
    south = 90,
    east = -180,
    north = -90;
  for (const [lon, lat] of points) {
    west = Math.min(west, lon);
    east = Math.max(east, lon);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  return [
    [west, south],
    [east, north],
  ];
}

export function lineFeature(coordinates: Coordinate[]) {
  return {
    type: "Feature" as const,
    geometry: { type: "LineString" as const, coordinates },
    properties: {},
  };
}

export const mainFeature = lineFeature(entireRoute);
export const bowesFeature = lineFeature(bowes.coordinates);

export const stagePlaceNames = [
  "Edale",
  "Crowden",
  "Standedge",
  "Calder Valley",
  "Ickornshaw",
  "Malham",
  "Horton in Ribblesdale",
  "Hawes",
  "Tan Hill",
  "Middleton-in-Teesdale",
  "Dufton",
  "Alston",
  "Greenhead",
  "Bellingham",
  "Byrness",
  "Windy Gyle",
  "Kirk Yetholm",
] as const;

type StageMarker = {
  type: "Feature";
  properties: {
    name: string;
    stageId: number | "bowes";
    terminal: boolean;
    alternate: boolean;
  };
  geometry: { type: "Point"; coordinates: Coordinate };
};
const bowesAnchor: Coordinate = [-2.0097533, 54.5178099];
const distanceFromBowes = (coord: Coordinate) =>
  (coord[0] - bowesAnchor[0]) ** 2 * 0.57 ** 2 +
  (coord[1] - bowesAnchor[1]) ** 2;
const bowesPoint = bowes.coordinates.reduce(
  (nearest, coord) =>
    distanceFromBowes(coord) < distanceFromBowes(nearest) ? coord : nearest,
  bowes.coordinates[0],
);
const stageMarkers: StageMarker[] = stagePlaceNames.map((name, index) => ({
  type: "Feature",
  properties: {
    name,
    stageId: Math.min(index + 1, 16),
    terminal: index === 0 || index === 16,
    alternate: false,
  },
  geometry: {
    type: "Point",
    coordinates:
      index === 16
        ? entireRoute[entireRoute.length - 1]
        : stages[index].coordinates[0],
  },
}));
export const waypoints = {
  type: "FeatureCollection" as const,
  features: [
    ...stageMarkers,
    {
      type: "Feature" as const,
      properties: {
        name: "Bowes",
        stageId: "bowes" as const,
        terminal: false,
        alternate: true,
      },
      geometry: { type: "Point" as const, coordinates: bowesPoint },
    },
  ],
};
export function previewWaypoints(selection: Selection): StageMarker[] {
  if (selection === "all") return waypoints.features;
  if (selection === "bowes")
    return [
      {
        type: "Feature",
        properties: {
          name: "South junction",
          stageId: "bowes",
          terminal: false,
          alternate: true,
        },
        geometry: { type: "Point", coordinates: bowes.coordinates[0] },
      },
      waypoints.features[waypoints.features.length - 1],
      {
        type: "Feature",
        properties: {
          name: "North junction",
          stageId: "bowes",
          terminal: false,
          alternate: true,
        },
        geometry: {
          type: "Point",
          coordinates: bowes.coordinates[bowes.coordinates.length - 1],
        },
      },
    ];
  return selection === 9
    ? [
        stageMarkers[8],
        stageMarkers[9],
        waypoints.features[waypoints.features.length - 1],
      ]
    : stageMarkers.slice(selection - 1, selection + 1);
}

export type Unit = "km" | "mi";
export type SessionProgress = {
  completed: number[];
  unit: Unit;
  bowesComplete: boolean;
};
export const defaultProgress: SessionProgress = {
  completed: [],
  unit: "mi",
  bowesComplete: false,
};

export function parseProgress(raw: string | null): SessionProgress {
  if (!raw) return defaultProgress;
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object") return defaultProgress;
    const completed = Array.isArray(value.completed)
      ? Array.from(
          new Set<number>(
            value.completed.filter(
              (id: unknown): id is number =>
                typeof id === "number" &&
                Number.isInteger(id) &&
                id >= 1 &&
                id <= 16,
            ),
          ),
        ).sort((a, b) => a - b)
      : [];
    return {
      completed,
      unit: value.unit === "km" ? "km" : "mi",
      bowesComplete: value.bowesComplete === true,
    };
  } catch {
    return defaultProgress;
  }
}

export function distanceLabel(km: number, unit: Unit, precision = 0): string {
  return (unit === "mi" ? km / 1.609344 : km).toFixed(precision) + " " + unit;
}

export function isPublicMapboxToken(value: string) {
  const token = value.trim();
  // Never accept server-side 'sk.' access tokens. Do not attempt to infer validity from the prefix alone.
  return (
    /^pk\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token) && token.length <= 300
  );
}

export function gpxForSelection(selection: Selection): string {
  const route = getSelection(selection);
  const escape = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Pathify" xmlns="http://www.topografix.com/GPX/1/1"><metadata><name>' +
    escape(route.name) +
    "</name><desc>Approximate planning alignment from Natural England National Trails geometry; check current official maps, closures and signposts.</desc></metadata><trk><name>" +
    escape(route.name) +
    "</name><trkseg>" +
    route.coordinates
      .map(
        ([lon, lat]) =>
          '<trkpt lat="' + lat.toFixed(6) + '" lon="' + lon.toFixed(6) + '"/>',
      )
      .join("") +
    "</trkseg></trk></gpx>"
  );
}
