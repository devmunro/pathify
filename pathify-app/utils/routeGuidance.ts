import { APP_LIMITS } from "@/constants/appLimits";
import { getDistance } from "@/utils/geo";
import { normalizeRouteCoordinate, validateRouteGeometry } from "@/utils/routeGeometry";

type LngLat = [number, number];

export type RouteDistanceModel = {
  coordinates: number[][];
  segmentLengthsMeters: number[];
  cumulativeMeters: number[];
  totalDistanceMeters: number;
};

export type RouteDistanceModelResult =
  | { valid: true; model: RouteDistanceModel }
  | { valid: false; message: string };

export type RouteProgressSnapshot = {
  distanceAlongRouteMeters: number;
  remainingDistanceMeters: number;
  progressFraction: number;
  segmentIndex: number;
  segmentT: number;
  progressPoint: LngLat;
  nearestExpectedPoint: LngLat;
  distanceToRouteMeters: number;
  candidateDistanceAlongMeters: number;
  candidateWindowStartMeters: number;
  candidateWindowEndMeters: number;
};

export type RouteProgressOptions = {
  initialCandidateWindowMeters?: number;
  backtrackWindowMeters?: number;
  lookAheadWindowMeters?: number;
  candidateSpatialHysteresisMeters?: number;
  advanceHysteresisMeters?: number;
};

type ProjectionCandidate = {
  segmentIndex: number;
  segmentT: number;
  distanceAlongRouteMeters: number;
  distanceToRouteMeters: number;
  projectedPoint: LngLat;
};

export type GuidanceRouteSplit = {
  completedRoute: number[][] | null;
  remainingRoute: number[][] | null;
};

export type OffRouteGuidanceStatus =
  | "unknown"
  | "on_route"
  | "checking"
  | "off_route"
  | "recovering";

type ConfirmedRouteStatus = "unknown" | "on_route" | "off_route";

export type OffRouteGuidanceState = {
  status: OffRouteGuidanceStatus;
  confirmedStatus: ConfirmedRouteStatus;
  enterEvidenceCount: number;
  exitEvidenceCount: number;
  distanceToRouteMeters: number | null;
  horizontalAccuracyMeters: number | null;
  enterThresholdMeters: number | null;
  exitThresholdMeters: number | null;
  shouldOfferRejoin: boolean;
  reason: string;
};

export type OffRouteObservation = {
  distanceToRouteMeters: number | null;
  horizontalAccuracyMeters: number | null;
};

export type GuidanceObservation = {
  lng: number;
  lat: number;
  horizontalAccuracyMeters: number | null;
  accepted: boolean;
};

export type GuidanceTrackResult = {
  progress: RouteProgressSnapshot | null;
  offRoute: OffRouteGuidanceState;
};

const EPSILON = 1e-9;

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function distanceBetween(first: number[], second: number[]): number {
  return getDistance(first[1], first[0], second[1], second[0]);
}

export function buildRouteDistanceModel(route: unknown): RouteDistanceModelResult {
  const validation = validateRouteGeometry(route, {
    mode: "stored",
    source: "local_route_snapshot",
  });
  if (!validation.valid) return { valid: false, message: validation.message };

  const segmentLengthsMeters: number[] = [];
  const cumulativeMeters = [0];
  let totalDistanceMeters = 0;
  for (let index = 0; index < validation.coordinates.length - 1; index += 1) {
    const segmentLength = distanceBetween(
      validation.coordinates[index],
      validation.coordinates[index + 1]
    );
    segmentLengthsMeters.push(segmentLength);
    totalDistanceMeters += segmentLength;
    cumulativeMeters.push(totalDistanceMeters);
  }

  return {
    valid: true,
    model: {
      coordinates: validation.coordinates,
      segmentLengthsMeters,
      cumulativeMeters,
      totalDistanceMeters,
    },
  };
}

function projectToSegment(
  model: RouteDistanceModel,
  segmentIndex: number,
  fix: LngLat,
  windowStartMeters: number,
  windowEndMeters: number
): ProjectionCandidate | null {
  const start = model.coordinates[segmentIndex];
  const end = model.coordinates[segmentIndex + 1];
  const segmentStartMeters = model.cumulativeMeters[segmentIndex];
  const segmentLengthMeters = model.segmentLengthsMeters[segmentIndex];
  const segmentEndMeters = segmentStartMeters + segmentLengthMeters;
  if (
    segmentEndMeters + EPSILON < windowStartMeters
    || segmentStartMeters - EPSILON > windowEndMeters
  ) {
    return null;
  }

  if (segmentLengthMeters <= EPSILON) {
    if (segmentStartMeters < windowStartMeters || segmentStartMeters > windowEndMeters) return null;
    return {
      segmentIndex,
      segmentT: 0,
      distanceAlongRouteMeters: segmentStartMeters,
      distanceToRouteMeters: getDistance(fix[1], fix[0], start[1], start[0]),
      projectedPoint: [start[0], start[1]],
    };
  }

  const originLat = (start[1] + end[1] + fix[1]) / 3;
  const metersPerDegreeLat = 111_320;
  const metersPerDegreeLng = Math.cos((originLat * Math.PI) / 180) * 111_320;
  const startX = start[0] * metersPerDegreeLng;
  const startY = start[1] * metersPerDegreeLat;
  const endX = end[0] * metersPerDegreeLng;
  const endY = end[1] * metersPerDegreeLat;
  const fixX = fix[0] * metersPerDegreeLng;
  const fixY = fix[1] * metersPerDegreeLat;
  const dx = endX - startX;
  const dy = endY - startY;
  const lengthSquared = (dx * dx) + (dy * dy);
  const rawT = lengthSquared <= EPSILON
    ? 0
    : (((fixX - startX) * dx) + ((fixY - startY) * dy)) / lengthSquared;
  const minimumT = clamp(
    (windowStartMeters - segmentStartMeters) / segmentLengthMeters,
    0,
    1
  );
  const maximumT = clamp(
    (windowEndMeters - segmentStartMeters) / segmentLengthMeters,
    0,
    1
  );
  const segmentT = clamp(rawT, minimumT, maximumT);
  const projectedPoint: LngLat = [
    start[0] + ((end[0] - start[0]) * segmentT),
    start[1] + ((end[1] - start[1]) * segmentT),
  ];
  return {
    segmentIndex,
    segmentT,
    distanceAlongRouteMeters: segmentStartMeters + (segmentLengthMeters * segmentT),
    distanceToRouteMeters: getDistance(
      fix[1],
      fix[0],
      projectedPoint[1],
      projectedPoint[0]
    ),
    projectedPoint,
  };
}

function progressLocationAtDistance(
  model: RouteDistanceModel,
  distanceAlongRouteMeters: number
): { segmentIndex: number; segmentT: number; point: LngLat } {
  const distance = clamp(distanceAlongRouteMeters, 0, model.totalDistanceMeters);
  let segmentIndex = model.segmentLengthsMeters.length - 1;
  for (let index = 0; index < model.segmentLengthsMeters.length; index += 1) {
    if (distance <= model.cumulativeMeters[index + 1] + EPSILON) {
      segmentIndex = index;
      break;
    }
  }
  const segmentStart = model.cumulativeMeters[segmentIndex];
  const segmentLength = model.segmentLengthsMeters[segmentIndex];
  const segmentT = segmentLength <= EPSILON
    ? 0
    : clamp((distance - segmentStart) / segmentLength, 0, 1);
  const start = model.coordinates[segmentIndex];
  const end = model.coordinates[segmentIndex + 1];
  return {
    segmentIndex,
    segmentT,
    point: [
      start[0] + ((end[0] - start[0]) * segmentT),
      start[1] + ((end[1] - start[1]) * segmentT),
    ],
  };
}

function firstCandidateSegment(model: RouteDistanceModel, windowStartMeters: number): number {
  let low = 0;
  let high = model.segmentLengthsMeters.length - 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (model.cumulativeMeters[middle + 1] + EPSILON < windowStartMeters) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

/**
 * Projects one accepted fix only inside a bounded distance window around the
 * prior route position. Spatially near candidates use continuity as a tie-break
 * so loops and crossings cannot jump to a distant traversal of the same point.
 */
export function advanceRouteProgress(
  model: RouteDistanceModel,
  previous: RouteProgressSnapshot | null,
  rawFix: unknown,
  options: RouteProgressOptions = {}
): RouteProgressSnapshot | null {
  const fix = normalizeRouteCoordinate(rawFix);
  if (!fix) return previous;

  const initialWindow = options.initialCandidateWindowMeters
    ?? APP_LIMITS.guidance.initialCandidateWindowMeters;
  const backtrackWindow = options.backtrackWindowMeters
    ?? APP_LIMITS.guidance.candidateBacktrackWindowMeters;
  const lookAheadWindow = options.lookAheadWindowMeters
    ?? APP_LIMITS.guidance.candidateLookAheadWindowMeters;
  const spatialHysteresis = options.candidateSpatialHysteresisMeters
    ?? APP_LIMITS.guidance.candidateSpatialHysteresisMeters;
  const advanceHysteresis = options.advanceHysteresisMeters
    ?? APP_LIMITS.guidance.progressAdvanceHysteresisMeters;
  const priorDistance = previous?.distanceAlongRouteMeters ?? 0;
  const windowStartMeters = previous
    ? Math.max(0, priorDistance - Math.max(0, backtrackWindow))
    : 0;
  const windowEndMeters = Math.min(
    model.totalDistanceMeters,
    priorDistance + Math.max(0, previous ? lookAheadWindow : initialWindow)
  );

  const candidates: ProjectionCandidate[] = [];
  const lngLat: LngLat = [fix[0], fix[1]];
  const firstSegment = firstCandidateSegment(model, windowStartMeters);
  for (let index = firstSegment; index < model.segmentLengthsMeters.length; index += 1) {
    if (model.cumulativeMeters[index] - EPSILON > windowEndMeters) break;
    const candidate = projectToSegment(
      model,
      index,
      lngLat,
      windowStartMeters,
      windowEndMeters
    );
    if (candidate) candidates.push(candidate);
  }
  if (candidates.length === 0) return previous;

  const nearestSpatialDistance = Math.min(
    ...candidates.map((candidate) => candidate.distanceToRouteMeters)
  );
  const continuityCandidates = candidates.filter((candidate) => (
    candidate.distanceToRouteMeters <= nearestSpatialDistance + Math.max(0, spatialHysteresis)
  ));
  continuityCandidates.sort((first, second) => {
    const firstDelta = Math.abs(first.distanceAlongRouteMeters - priorDistance);
    const secondDelta = Math.abs(second.distanceAlongRouteMeters - priorDistance);
    if (Math.abs(firstDelta - secondDelta) > EPSILON) return firstDelta - secondDelta;
    return first.distanceAlongRouteMeters - second.distanceAlongRouteMeters;
  });
  const candidate = continuityCandidates[0];

  const acceptedDistance = previous
    && candidate.distanceAlongRouteMeters < priorDistance + Math.max(0, advanceHysteresis)
    ? priorDistance
    : Math.max(priorDistance, candidate.distanceAlongRouteMeters);
  const progressLocation = progressLocationAtDistance(model, acceptedDistance);
  return {
    distanceAlongRouteMeters: acceptedDistance,
    remainingDistanceMeters: Math.max(0, model.totalDistanceMeters - acceptedDistance),
    progressFraction: model.totalDistanceMeters <= EPSILON
      ? 0
      : clamp(acceptedDistance / model.totalDistanceMeters, 0, 1),
    segmentIndex: progressLocation.segmentIndex,
    segmentT: progressLocation.segmentT,
    progressPoint: progressLocation.point,
    nearestExpectedPoint: candidate.projectedPoint,
    distanceToRouteMeters: candidate.distanceToRouteMeters,
    candidateDistanceAlongMeters: candidate.distanceAlongRouteMeters,
    candidateWindowStartMeters: windowStartMeters,
    candidateWindowEndMeters: windowEndMeters,
  };
}

function sameLngLat(first: number[], second: number[]): boolean {
  return Math.abs(first[0] - second[0]) <= EPSILON
    && Math.abs(first[1] - second[1]) <= EPSILON;
}

export function splitRouteAtProgress(
  model: RouteDistanceModel,
  progress: RouteProgressSnapshot | null
): GuidanceRouteSplit {
  if (!progress) {
    return { completedRoute: null, remainingRoute: model.coordinates };
  }
  const completedRoute = model.coordinates.slice(0, progress.segmentIndex + 1);
  if (!sameLngLat(completedRoute[completedRoute.length - 1], progress.progressPoint)) {
    completedRoute.push(progress.progressPoint);
  }
  const remainingRoute: number[][] = [progress.progressPoint];
  const nextPoint = model.coordinates[progress.segmentIndex + 1];
  if (nextPoint && !sameLngLat(progress.progressPoint, nextPoint)) remainingRoute.push(nextPoint);
  remainingRoute.push(...model.coordinates.slice(progress.segmentIndex + 2));
  return {
    completedRoute: completedRoute.length >= 2 ? completedRoute : null,
    remainingRoute: remainingRoute.length >= 2 ? remainingRoute : null,
  };
}

export function initialOffRouteGuidanceState(): OffRouteGuidanceState {
  return {
    status: "unknown",
    confirmedStatus: "unknown",
    enterEvidenceCount: 0,
    exitEvidenceCount: 0,
    distanceToRouteMeters: null,
    horizontalAccuracyMeters: null,
    enterThresholdMeters: null,
    exitThresholdMeters: null,
    shouldOfferRejoin: false,
    reason: "Trail position is unknown until a reliable GPS fix is available.",
  };
}

function unknownOffRouteState(
  previous: OffRouteGuidanceState,
  observation: OffRouteObservation,
  reason: string
): OffRouteGuidanceState {
  return {
    ...previous,
    status: "unknown",
    enterEvidenceCount: 0,
    exitEvidenceCount: 0,
    distanceToRouteMeters: Number.isFinite(observation.distanceToRouteMeters)
      ? observation.distanceToRouteMeters
      : null,
    horizontalAccuracyMeters: Number.isFinite(observation.horizontalAccuracyMeters)
      ? observation.horizontalAccuracyMeters
      : null,
    enterThresholdMeters: null,
    exitThresholdMeters: null,
    shouldOfferRejoin: false,
    reason,
  };
}

/** Accuracy-aware consecutive-evidence state machine with enter/exit hysteresis. */
export function advanceOffRouteGuidance(
  previous: OffRouteGuidanceState,
  observation: OffRouteObservation
): OffRouteGuidanceState {
  const accuracy = observation.horizontalAccuracyMeters;
  if (accuracy === null || !Number.isFinite(accuracy) || accuracy < 0) {
    return unknownOffRouteState(
      previous,
      observation,
      "Trail position is unknown until GPS accuracy is available."
    );
  }
  if (accuracy > APP_LIMITS.guidance.offRouteMaxUsableAccuracyMeters) {
    return unknownOffRouteState(
      previous,
      observation,
      `Trail position is unknown because GPS accuracy is about ${Math.round(accuracy)} m.`
    );
  }
  const distance = observation.distanceToRouteMeters;
  if (distance === null || !Number.isFinite(distance) || distance < 0) {
    return unknownOffRouteState(
      previous,
      observation,
      "Trail position is unknown until a reliable route fix is available."
    );
  }

  const accuracyAllowance = Math.min(
    accuracy,
    APP_LIMITS.guidance.offRouteMaxAccuracyAllowanceMeters
  );
  const enterThreshold = APP_LIMITS.guidance.offRouteBaseEnterMeters + accuracyAllowance;
  const exitThreshold = APP_LIMITS.guidance.offRouteBaseExitMeters + accuracyAllowance;
  const common = {
    distanceToRouteMeters: distance,
    horizontalAccuracyMeters: accuracy,
    enterThresholdMeters: enterThreshold,
    exitThresholdMeters: exitThreshold,
  };

  if (previous.confirmedStatus === "off_route") {
    if (distance <= exitThreshold) {
      const exitEvidenceCount = previous.exitEvidenceCount + 1;
      if (exitEvidenceCount >= APP_LIMITS.guidance.offRouteExitEvidenceCount) {
        return {
          ...common,
          status: "on_route",
          confirmedStatus: "on_route",
          enterEvidenceCount: 0,
          exitEvidenceCount: 0,
          shouldOfferRejoin: false,
          reason: "Back on the expected trail corridor.",
        };
      }
      return {
        ...common,
        status: "recovering",
        confirmedStatus: "off_route",
        enterEvidenceCount: 0,
        exitEvidenceCount,
        shouldOfferRejoin: true,
        reason: "Near the trail again; waiting for another accurate fix to confirm rejoining.",
      };
    }
    return {
      ...common,
      status: "off_route",
      confirmedStatus: "off_route",
      enterEvidenceCount: 0,
      exitEvidenceCount: 0,
      shouldOfferRejoin: true,
      reason: `About ${Math.round(distance)} m from the expected trail corridor. No reroute has been calculated.`,
    };
  }

  if (distance > enterThreshold) {
    const enterEvidenceCount = previous.enterEvidenceCount + 1;
    if (enterEvidenceCount >= APP_LIMITS.guidance.offRouteEnterEvidenceCount) {
      return {
        ...common,
        status: "off_route",
        confirmedStatus: "off_route",
        enterEvidenceCount: 0,
        exitEvidenceCount: 0,
        shouldOfferRejoin: true,
        reason: `About ${Math.round(distance)} m from the expected trail corridor. No reroute has been calculated.`,
      };
    }
    return {
      ...common,
      status: "checking",
      confirmedStatus: previous.confirmedStatus,
      enterEvidenceCount,
      exitEvidenceCount: 0,
      shouldOfferRejoin: false,
      reason: `Checking trail position (${enterEvidenceCount}/${APP_LIMITS.guidance.offRouteEnterEvidenceCount} accurate fixes).`,
    };
  }

  return {
    ...common,
    status: "on_route",
    confirmedStatus: "on_route",
    enterEvidenceCount: 0,
    exitEvidenceCount: 0,
    shouldOfferRejoin: false,
    reason: "On the expected trail corridor.",
  };
}

export function evaluateGuidanceTrack(
  model: RouteDistanceModel,
  observations: readonly GuidanceObservation[]
): GuidanceTrackResult {
  let progress: RouteProgressSnapshot | null = null;
  let offRoute = initialOffRouteGuidanceState();
  for (const observation of observations) {
    if (observation.accepted) {
      progress = advanceRouteProgress(model, progress, [observation.lng, observation.lat]);
      offRoute = advanceOffRouteGuidance(offRoute, {
        distanceToRouteMeters: progress?.distanceToRouteMeters ?? null,
        horizontalAccuracyMeters: observation.horizontalAccuracyMeters,
      });
    } else {
      offRoute = advanceOffRouteGuidance(offRoute, {
        distanceToRouteMeters: null,
        horizontalAccuracyMeters: observation.horizontalAccuracyMeters,
      });
    }
  }
  return { progress, offRoute };
}
