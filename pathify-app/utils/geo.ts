import { THEME } from "../constants/Theme";

export const CONVERSIONS = {
  KM_TO_MILES: 0.621371,
  METERS_TO_FEET: 3.28084,
  KM_TO_METERS: 1000,
};

/**
 * Calculates the Haversine distance between two points in meters.
 * @param lat1 Latitude of first point
 * @param lon1 Longitude of first point
 * @param lat2 Latitude of second point
 * @param lon2 Longitude of second point
 * @returns Distance in meters.
 */
export function getDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3; // Earth's radius in meters
  const p1 = lat1 * Math.PI / 180;
  const p2 = lat2 * Math.PI / 180;
  const dp = (lat2 - lat1) * Math.PI / 180;
  const dl = (lon2 - lon1) * Math.PI / 180;

  const a = Math.sin(dp / 2) * Math.sin(dp / 2) +
            Math.cos(p1) * Math.cos(p2) *
            Math.sin(dl / 2) * Math.sin(dl / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
}

/**
 * Estimates walking time based on a distance in meters (assuming 4.5 km/h).
 */
export function getEstimatedTime(meters: number): string {
  const hours = (meters / 1000) / 4.5;
  const h = Math.floor(hours);
  const m = Math.round((hours - h) * 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/**
 * Formats seconds into H:MM:SS or MM:SS format.
 */
export function formatTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `${h > 0 ? h + ":" : ""}${m < 10 && h > 0 ? "0" + m : m}:${s < 10 ? "0" + s : s}`;
}

/**
 * Formats duration in minutes to human readable H:MM or MM mins format.
 */
export function formatDuration(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  return h > 0 ? `${h}:${m.toString().padStart(2, '0')} hrs` : `${m} mins`;
}

/**
 * Formats ISO date string consistently.
 */
export function formatDate(dateStr: string, includeTime = true): string {
  const date = new Date(dateStr);
  const datePart = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  if (!includeTime) return datePart;
  const timePart = date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  return `${datePart} • ${timePart}`;
}

/**
 * Converts Meters to Feet.
 */
export function metersToFeet(meters: number): number {
  return meters * CONVERSIONS.METERS_TO_FEET;
}

/**
 * Gets difficulty label and styling based on a numeric value (1-5).
 * Uses the central THEME system for colors.
 * @param diff Difficulty value (usually elevation gain / distance)
 */
export function getDifficultyInfo(diff: number) {
  if (diff <= 1) return { label: "EASY", color: THEME.easy, text: THEME.easy_text };
  if (diff <= 3) return { label: "MODERATE", color: THEME.moderate, text: THEME.moderate_text };
  return { label: "HARD", color: THEME.hard, text: THEME.hard_text };
}

/**
 * Normalizes path data from various formats into [lng, lat, alt] arrays.
 */
export function transformPath(path: any): number[][] {
  if (!path || !Array.isArray(path)) return [];
  return path.map((p: any) => {
    if (Array.isArray(p)) return p;
    return [p.lng ?? p.longitude, p.lat ?? p.latitude, p.altitude ?? p.alt ?? 0];
  });
}

export function getRouteBounds(path: number[][]): {
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
} | null {
  if (!path || path.length === 0) return null;

  let minLng = path[0][0];
  let maxLng = path[0][0];
  let minLat = path[0][1];
  let maxLat = path[0][1];

  for (const point of path) {
    minLng = Math.min(minLng, point[0]);
    maxLng = Math.max(maxLng, point[0]);
    minLat = Math.min(minLat, point[1]);
    maxLat = Math.max(maxLat, point[1]);
  }

  return { minLng, minLat, maxLng, maxLat };
}

/**
 * Basic 3-point moving average for elevation smoothing.
 */
export function smoothElevation(elevations: number[]): number[] {
  if (elevations.length < 3) return [...elevations];
  const smoothed = [...elevations];
  for (let i = 1; i < smoothed.length - 1; i++) {
    smoothed[i] = (elevations[i - 1] + elevations[i] + elevations[i + 1]) / 3;
  }
  return smoothed;
}
