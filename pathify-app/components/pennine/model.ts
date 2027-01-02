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
      let number = 0, shift = 0, chunk: number;
      do {
        if (i >= encoded.length || shift > 30) throw new Error("Invalid trail geometry");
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
  ...stage, coordinates: decodeRoute(encoded),
}));
export const bowes = { ...data.bowes, coordinates: decodeRoute(data.bowes.encoded) };
export const entireRoute = stages.flatMap((stage, index) => index ? stage.coordinates.slice(1) : stage.coordinates);

export function getSelection(id: Selection): { name: string; coordinates: Coordinate[]; guideKm: number | null } {
  if (id === "all") return { name: "Edale to Kirk Yetholm", coordinates: entireRoute, guideKm: 431 };
  if (id === "bowes") return { name: bowes.name, coordinates: bowes.coordinates, guideKm: null };
  return stages.find(stage => stage.id === id) ?? getSelection("all");
}

export function boundsOf(points: Coordinate[]): Bounds {
  if (!points.length) throw new Error("Route has no coordinates");
  let west=180, south=90, east=-180, north=-90;
  for (const [lon, lat] of points) {
    west=Math.min(west,lon); east=Math.max(east,lon);
    south=Math.min(south,lat); north=Math.max(north,lat);
  }
  return [[west,south],[east,north]];
}

export function lineFeature(coordinates: Coordinate[]) {
  return { type: "Feature" as const, geometry: { type: "LineString" as const, coordinates }, properties: {} };
}

export const mainFeature = lineFeature(entireRoute);
export const bowesFeature = lineFeature(bowes.coordinates);
