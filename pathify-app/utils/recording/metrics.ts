import { haversineDistanceMeters } from "./pointValidation";

export const DISTANCE_ALGORITHM_VERSION = "haversine-v1";
export const ELEVATION_ALGORITHM_VERSION = "noise-gate-v1";
export const MOVING_TIME_ALGORITHM_VERSION = "segment-events-v1";
export const ELEVATION_JITTER_THRESHOLD_M = 3;

export type MetricPoint = {
  sequence: number;
  segmentId: string;
  latitude: number;
  longitude: number;
  altitudeM: number | null;
  accepted: boolean;
};

export type MetricEvent = {
  eventType: "recording_started" | "paused" | "resumed" | "completed" | "interrupted";
  occurredAt: string;
};

export type DurationMetrics = {
  elapsedTimeS: number;
  movingTimeS: number;
  pausedTimeS: number;
};

export type CumulativeMetrics = DurationMetrics & {
  distanceM: number;
  elevationGainM: number;
  elevationLossM: number;
  highestAltitudeM: number | null;
  lowestAltitudeM: number | null;
  pointCount: number;
};

function acceptedOrderedPoints(points: readonly MetricPoint[]): MetricPoint[] {
  return points.filter((point) => point.accepted).slice().sort((left, right) => left.sequence - right.sequence);
}

export function calculateCumulativeDistanceM(points: readonly MetricPoint[]): number {
  const ordered = acceptedOrderedPoints(points);
  let distanceM = 0;
  for (let index = 1; index < ordered.length; index += 1) {
    const previous = ordered[index - 1];
    const current = ordered[index];
    if (previous.segmentId === current.segmentId) {
      distanceM += haversineDistanceMeters(previous, current);
    }
  }
  return distanceM;
}

/**
 * Counts only elevation movements outside a three-metre noise band. A new
 * segment starts a new baseline, so altitude changes while paused are never
 * translated into hiking ascent/descent.
 */
export function calculateSmoothedElevation(points: readonly MetricPoint[]): Pick<CumulativeMetrics, "elevationGainM" | "elevationLossM" | "highestAltitudeM" | "lowestAltitudeM"> {
  const ordered = acceptedOrderedPoints(points);
  let gain = 0;
  let loss = 0;
  let highest: number | null = null;
  let lowest: number | null = null;
  let segmentId: string | null = null;
  let baseline: number | null = null;
  let candidateHigh: number | null = null;
  let candidateLow: number | null = null;

  for (const point of ordered) {
    if (point.altitudeM === null || !Number.isFinite(point.altitudeM)) continue;
    highest = highest === null ? point.altitudeM : Math.max(highest, point.altitudeM);
    lowest = lowest === null ? point.altitudeM : Math.min(lowest, point.altitudeM);

    if (segmentId !== point.segmentId || baseline === null) {
      segmentId = point.segmentId;
      baseline = point.altitudeM;
      candidateHigh = point.altitudeM;
      candidateLow = point.altitudeM;
      continue;
    }

    candidateHigh = Math.max(candidateHigh ?? point.altitudeM, point.altitudeM);
    candidateLow = Math.min(candidateLow ?? point.altitudeM, point.altitudeM);
    if (candidateHigh - baseline >= ELEVATION_JITTER_THRESHOLD_M) {
      gain += candidateHigh - baseline;
      baseline = candidateHigh;
      candidateLow = baseline;
    } else if (baseline - candidateLow >= ELEVATION_JITTER_THRESHOLD_M) {
      loss += baseline - candidateLow;
      baseline = candidateLow;
      candidateHigh = baseline;
    }
  }

  return { elevationGainM: gain, elevationLossM: loss, highestAltitudeM: highest, lowestAltitudeM: lowest };
}

export function calculateDurationMetrics(events: readonly MetricEvent[], endAt?: string): DurationMetrics {
  const ordered = events.slice().sort((left, right) => Date.parse(left.occurredAt) - Date.parse(right.occurredAt));
  const startedAt = ordered.find((event) => event.eventType === "recording_started")?.occurredAt;
  if (!startedAt) return { elapsedTimeS: 0, movingTimeS: 0, pausedTimeS: 0 };

  const startMs = Date.parse(startedAt);
  const terminal = ordered.filter((event) => event.eventType === "completed" || event.eventType === "interrupted").at(-1);
  const endMs = Date.parse(terminal?.occurredAt ?? endAt ?? startedAt);
  let pausedAtMs: number | null = null;
  let pausedTimeMs = 0;

  for (const event of ordered) {
    const atMs = Date.parse(event.occurredAt);
    if (event.eventType === "paused" && pausedAtMs === null) pausedAtMs = atMs;
    if (event.eventType === "resumed" && pausedAtMs !== null) {
      pausedTimeMs += Math.max(0, atMs - pausedAtMs);
      pausedAtMs = null;
    }
  }
  if (pausedAtMs !== null) pausedTimeMs += Math.max(0, endMs - pausedAtMs);

  const elapsedTimeS = Math.max(0, Math.floor((endMs - startMs) / 1000));
  const pausedTimeS = Math.min(elapsedTimeS, Math.floor(pausedTimeMs / 1000));
  return { elapsedTimeS, pausedTimeS, movingTimeS: elapsedTimeS - pausedTimeS };
}

export function calculateCumulativeMetrics(points: readonly MetricPoint[], events: readonly MetricEvent[], endAt?: string): CumulativeMetrics {
  return {
    distanceM: calculateCumulativeDistanceM(points),
    ...calculateSmoothedElevation(points),
    ...calculateDurationMetrics(events, endAt),
    pointCount: points.filter((point) => point.accepted).length,
  };
}
