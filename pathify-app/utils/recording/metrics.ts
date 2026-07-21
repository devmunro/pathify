import { haversineDistanceMeters } from "./pointValidation";

export const DISTANCE_ALGORITHM_VERSION = "haversine-segments-v2";
export const ELEVATION_ALGORITHM_VERSION = "noise-gate-vertical-accuracy-v2";
export const MOVING_TIME_ALGORITHM_VERSION = "segment-events-v1";
export const METRIC_PROCESSOR_VERSION = "local-metrics-v2";
export const ELEVATION_JITTER_THRESHOLD_M = 3;
export const MAX_ELEVATION_VERTICAL_ACCURACY_M = 50;

export type MetricPoint = {
  sequence: number;
  segmentId: string;
  latitude: number;
  longitude: number;
  altitudeM: number | null;
  verticalAccuracyM?: number | null;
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

export type MetricAccumulator = Omit<CumulativeMetrics, keyof DurationMetrics> & {
  lastAcceptedSequence: number | null;
  lastDistancePoint: Pick<MetricPoint, "segmentId" | "latitude" | "longitude"> | null;
  elevationSegmentId: string | null;
  elevationBaselineM: number | null;
  elevationCandidateHighM: number | null;
  elevationCandidateLowM: number | null;
};

export function initialMetricAccumulator(): MetricAccumulator {
  return {
    distanceM: 0,
    elevationGainM: 0,
    elevationLossM: 0,
    highestAltitudeM: null,
    lowestAltitudeM: null,
    pointCount: 0,
    lastAcceptedSequence: null,
    lastDistancePoint: null,
    elevationSegmentId: null,
    elevationBaselineM: null,
    elevationCandidateHighM: null,
    elevationCandidateLowM: null,
  };
}

/** Advances the compact processor state by one accepted/rejected observation. */
export function accumulateMetricPoint(
  current: MetricAccumulator,
  point: MetricPoint
): MetricAccumulator {
  if (!point.accepted) return current;

  const next: MetricAccumulator = {
    ...current,
    pointCount: current.pointCount + 1,
    lastAcceptedSequence: point.sequence,
  };
  if (current.lastDistancePoint?.segmentId === point.segmentId) {
    next.distanceM += haversineDistanceMeters(current.lastDistancePoint, point);
  }
  next.lastDistancePoint = {
    segmentId: point.segmentId,
    latitude: point.latitude,
    longitude: point.longitude,
  };

  const altitudeUsable = point.altitudeM !== null
    && Number.isFinite(point.altitudeM)
    && (point.verticalAccuracyM === null
      || point.verticalAccuracyM === undefined
      || point.verticalAccuracyM <= MAX_ELEVATION_VERTICAL_ACCURACY_M);
  if (!altitudeUsable || point.altitudeM === null) return next;

  const altitudeM = point.altitudeM;
  next.highestAltitudeM = current.highestAltitudeM === null
    ? altitudeM
    : Math.max(current.highestAltitudeM, altitudeM);
  next.lowestAltitudeM = current.lowestAltitudeM === null
    ? altitudeM
    : Math.min(current.lowestAltitudeM, altitudeM);

  if (current.elevationSegmentId !== point.segmentId || current.elevationBaselineM === null) {
    next.elevationSegmentId = point.segmentId;
    next.elevationBaselineM = altitudeM;
    next.elevationCandidateHighM = altitudeM;
    next.elevationCandidateLowM = altitudeM;
    return next;
  }

  const candidateHighM = Math.max(current.elevationCandidateHighM ?? altitudeM, altitudeM);
  const candidateLowM = Math.min(current.elevationCandidateLowM ?? altitudeM, altitudeM);
  next.elevationCandidateHighM = candidateHighM;
  next.elevationCandidateLowM = candidateLowM;

  if (candidateHighM - current.elevationBaselineM >= ELEVATION_JITTER_THRESHOLD_M) {
    next.elevationGainM += candidateHighM - current.elevationBaselineM;
    next.elevationBaselineM = candidateHighM;
    next.elevationCandidateLowM = candidateHighM;
  } else if (current.elevationBaselineM - candidateLowM >= ELEVATION_JITTER_THRESHOLD_M) {
    next.elevationLossM += current.elevationBaselineM - candidateLowM;
    next.elevationBaselineM = candidateLowM;
    next.elevationCandidateHighM = candidateLowM;
  }

  return next;
}

function accumulated(points: readonly MetricPoint[]): MetricAccumulator {
  return points
    .slice()
    .sort((left, right) => left.sequence - right.sequence)
    .reduce(accumulateMetricPoint, initialMetricAccumulator());
}

export function calculateCumulativeDistanceM(points: readonly MetricPoint[]): number {
  return accumulated(points).distanceM;
}

/**
 * Applies a three-metre noise gate only to device altitude with usable
 * vertical accuracy. Segment changes reset the elevation baseline.
 */
export function calculateSmoothedElevation(
  points: readonly MetricPoint[]
): Pick<CumulativeMetrics, "elevationGainM" | "elevationLossM" | "highestAltitudeM" | "lowestAltitudeM"> {
  const result = accumulated(points);
  return {
    elevationGainM: result.elevationGainM,
    elevationLossM: result.elevationLossM,
    highestAltitudeM: result.highestAltitudeM,
    lowestAltitudeM: result.lowestAltitudeM,
  };
}

export function calculateDurationMetrics(events: readonly MetricEvent[], endAt?: string): DurationMetrics {
  const ordered = events.slice().sort((left, right) => Date.parse(left.occurredAt) - Date.parse(right.occurredAt));
  const startedAt = ordered.find((event) => event.eventType === "recording_started")?.occurredAt;
  if (!startedAt) return { elapsedTimeS: 0, movingTimeS: 0, pausedTimeS: 0 };

  const startMs = Date.parse(startedAt);
  const completed = ordered.filter((event) => event.eventType === "completed").at(-1);
  const endMs = Date.parse(completed?.occurredAt ?? endAt ?? startedAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    return { elapsedTimeS: 0, movingTimeS: 0, pausedTimeS: 0 };
  }

  let pausedAtMs: number | null = null;
  let pausedTimeMs = 0;
  for (const event of ordered) {
    const atMs = Date.parse(event.occurredAt);
    if (!Number.isFinite(atMs)) continue;
    if ((event.eventType === "paused" || event.eventType === "interrupted") && pausedAtMs === null) {
      pausedAtMs = atMs;
    }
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

export function calculateCumulativeMetrics(
  points: readonly MetricPoint[],
  events: readonly MetricEvent[],
  endAt?: string
): CumulativeMetrics {
  const result = accumulated(points);
  return {
    distanceM: result.distanceM,
    elevationGainM: result.elevationGainM,
    elevationLossM: result.elevationLossM,
    highestAltitudeM: result.highestAltitudeM,
    lowestAltitudeM: result.lowestAltitudeM,
    pointCount: result.pointCount,
    ...calculateDurationMetrics(events, endAt),
  };
}
