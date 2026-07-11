import type { RoutePoint } from "@/types/domain";

export type RecordedRouteTuple = [
  longitude: number,
  latitude: number,
  altitude?: number | null,
  timestamp?: string | null,
];

export function toApiRoutePoint(
  point: RecordedRouteTuple,
  fallbackTimestamp: string,
): Required<Pick<RoutePoint, "lat" | "lng" | "altitude" | "timestamp">> {
  const [lng, lat, altitude, timestamp] = point;

  return {
    lat,
    lng,
    altitude: typeof altitude === "number" && Number.isFinite(altitude) ? altitude : null,
    timestamp: timestamp || fallbackTimestamp,
  };
}

export function maximumKnownAltitude(path: RoutePoint[]): number | null {
  const knownAltitudes = path
    .map((point) => point.altitude)
    .filter((altitude): altitude is number => typeof altitude === "number" && Number.isFinite(altitude));

  return knownAltitudes.length > 0 ? Math.max(...knownAltitudes) : null;
}
