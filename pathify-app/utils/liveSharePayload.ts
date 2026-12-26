import type { RoutePoint } from "@/types/domain";

export type LiveSharePatch = {
  latest_point: RoutePoint;
  path: RoutePoint[];
  distance_km: number;
  elevation_gain_m: number;
};

/** The live endpoint accepts only the newest bounded path delta, never planned geometry. */
export function buildLiveSharePatch(
  route: readonly RoutePoint[],
  distanceKm: number,
  elevationGainM: number
): LiveSharePatch | null {
  const latestPoint = route[route.length - 1];
  if (!latestPoint) return null;
  return {
    latest_point: latestPoint,
    path: route.slice(-2),
    distance_km: distanceKm,
    elevation_gain_m: elevationGainM,
  };
}
