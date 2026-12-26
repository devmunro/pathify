import { APP_LIMITS } from "@/constants/appLimits";
import {
  advanceOffRouteGuidance,
  advanceRouteProgress,
  buildRouteDistanceModel,
  evaluateGuidanceTrack,
  initialOffRouteGuidanceState,
  splitRouteAtProgress,
  type GuidanceObservation,
  type RouteDistanceModel,
  type RouteProgressSnapshot,
} from "@/utils/routeGuidance";

function model(route: number[][]): RouteDistanceModel {
  const result = buildRouteDistanceModel(route);
  if (!result.valid) throw new Error(result.message);
  return result.model;
}

function advance(
  routeModel: RouteDistanceModel,
  previous: RouteProgressSnapshot | null,
  fix: number[]
): RouteProgressSnapshot {
  const result = advanceRouteProgress(routeModel, previous, fix);
  if (!result) throw new Error("Expected route progress");
  return result;
}

describe("PATH-051 monotonic distance-along-route guidance", () => {
  it("builds cumulative geodesic lengths and accepts zero coordinates", () => {
    const routeModel = model([[0, 0], [0.001, 0], [0.002, 0]]);
    const progress = advance(routeModel, null, [0.0005, 0]);

    expect(routeModel.cumulativeMeters[0]).toBe(0);
    expect(routeModel.cumulativeMeters[1]).toBeCloseTo(111.19, 0);
    expect(routeModel.totalDistanceMeters).toBeCloseTo(222.39, 0);
    expect(progress.distanceAlongRouteMeters).toBeCloseTo(55.6, 0);
    expect(progress.remainingDistanceMeters).toBeCloseTo(166.8, 0);
  });

  it("uses geodesic distance rather than segment index on uneven segments", () => {
    const routeModel = model([[0, 0], [0.001, 0], [0.011, 0]]);
    let progress = advance(routeModel, null, [0, 0]);
    progress = advance(routeModel, progress, [0.001, 0]);
    progress = advance(routeModel, progress, [0.003, 0]);
    progress = advance(routeModel, progress, [0.006, 0]);

    expect(progress.progressFraction).toBeCloseTo(6 / 11, 2);
    expect(progress.progressFraction).not.toBeCloseTo(0.75, 1);
    expect(progress.remainingDistanceMeters).toBeCloseTo(routeModel.totalDistanceMeters * (5 / 11), 0);
  });

  it("does not jump between distant traversals at a loop crossing", () => {
    const crossing = [0.001, 0.001];
    const routeModel = model([
      [0, 0],
      [0.002, 0.002],
      [0, 0.002],
      [0.002, 0],
      [0.004, 0],
    ]);

    const initialCrossing = advance(routeModel, null, crossing);
    expect(initialCrossing.distanceAlongRouteMeters).toBeLessThan(200);

    let laterProgress = advance(routeModel, null, [0, 0]);
    laterProgress = advance(routeModel, laterProgress, [0.002, 0.002]);
    laterProgress = advance(routeModel, laterProgress, [0, 0.002]);
    laterProgress = advance(routeModel, laterProgress, crossing);
    expect(laterProgress.distanceAlongRouteMeters).toBeGreaterThan(650);
    expect(laterProgress.distanceAlongRouteMeters).toBeGreaterThan(initialCrossing.distanceAlongRouteMeters + 450);
  });

  it("keeps progress monotonic through noise and apparent backtracking", () => {
    const routeModel = model([[0, 0], [0.01, 0]]);
    let progress = advance(routeModel, null, [0, 0]);
    progress = advance(routeModel, progress, [0.003, 0]);
    const forwardDistance = progress.distanceAlongRouteMeters;

    progress = advance(routeModel, progress, [0.0028, 0]);
    expect(progress.distanceAlongRouteMeters).toBe(forwardDistance);
    progress = advance(routeModel, progress, [0.00301, 0]);
    expect(progress.distanceAlongRouteMeters).toBe(forwardDistance);
    progress = advance(routeModel, progress, [0.0031, 0]);
    expect(progress.distanceAlongRouteMeters).toBeGreaterThan(forwardDistance);
  });

  it("constrains implausible forward jumps to the candidate window", () => {
    const routeModel = model([[0, 0], [0.02, 0]]);
    const atStart = advance(routeModel, null, [0, 0]);
    const remoteFix = advance(routeModel, atStart, [0.02, 0]);

    expect(remoteFix.distanceAlongRouteMeters).toBeCloseTo(
      APP_LIMITS.guidance.candidateLookAheadWindowMeters,
      5
    );
    expect(remoteFix.distanceAlongRouteMeters).toBeLessThan(routeModel.totalDistanceMeters / 2);
    expect(remoteFix.distanceToRouteMeters).toBeGreaterThan(1_500);
  });

  it("splits display geometry at monotonic progress and preserves distance-based remaining truth", () => {
    const routeModel = model([[0, 0], [0.001, 0], [0.011, 0]]);
    let progress = advance(routeModel, null, [0, 0]);
    progress = advance(routeModel, progress, [0.001, 0]);
    progress = advance(routeModel, progress, [0.003, 0]);
    progress = advance(routeModel, progress, [0.006, 0]);
    const split = splitRouteAtProgress(routeModel, progress);

    expect(split.completedRoute?.at(-1)).toEqual(progress.progressPoint);
    expect(split.remainingRoute?.[0]).toEqual(progress.progressPoint);
    expect(progress.remainingDistanceMeters).toBeCloseTo(
      routeModel.totalDistanceMeters - progress.distanceAlongRouteMeters,
      8
    );
  });
});

describe("PATH-052 accuracy-aware off-route guidance", () => {
  it("treats unavailable and poor accuracy as neutral unknown evidence", () => {
    const initial = initialOffRouteGuidanceState();
    const unavailable = advanceOffRouteGuidance(initial, {
      distanceToRouteMeters: 100,
      horizontalAccuracyMeters: null,
    });
    const poor = advanceOffRouteGuidance(unavailable, {
      distanceToRouteMeters: 100,
      horizontalAccuracyMeters: APP_LIMITS.guidance.offRouteMaxUsableAccuracyMeters + 1,
    });

    expect(unavailable).toMatchObject({
      status: "unknown",
      enterEvidenceCount: 0,
      shouldOfferRejoin: false,
    });
    expect(poor).toMatchObject({
      status: "unknown",
      enterEvidenceCount: 0,
      shouldOfferRejoin: false,
    });
    expect(poor.reason).toContain("accuracy is about 41 m");
  });

  it("bounds the accuracy allowance and requires consecutive enter evidence", () => {
    let state = initialOffRouteGuidanceState();
    state = advanceOffRouteGuidance(state, {
      distanceToRouteMeters: 60,
      horizontalAccuracyMeters: 40,
    });
    expect(state).toMatchObject({
      status: "checking",
      enterEvidenceCount: 1,
      enterThresholdMeters: 50,
      exitThresholdMeters: 35,
    });
    state = advanceOffRouteGuidance(state, {
      distanceToRouteMeters: 10,
      horizontalAccuracyMeters: 5,
    });
    expect(state).toMatchObject({ status: "on_route", enterEvidenceCount: 0 });

    for (let index = 1; index <= APP_LIMITS.guidance.offRouteEnterEvidenceCount; index += 1) {
      state = advanceOffRouteGuidance(state, {
        distanceToRouteMeters: 70,
        horizontalAccuracyMeters: 5,
      });
      expect(state.status).toBe(
        index === APP_LIMITS.guidance.offRouteEnterEvidenceCount ? "off_route" : "checking"
      );
    }
    expect(state.shouldOfferRejoin).toBe(true);
  });

  it("uses exit hysteresis and consecutive fixes to confirm recovery", () => {
    let state = initialOffRouteGuidanceState();
    for (let index = 0; index < APP_LIMITS.guidance.offRouteEnterEvidenceCount; index += 1) {
      state = advanceOffRouteGuidance(state, {
        distanceToRouteMeters: 70,
        horizontalAccuracyMeters: 5,
      });
    }
    state = advanceOffRouteGuidance(state, {
      distanceToRouteMeters: 25,
      horizontalAccuracyMeters: 5,
    });
    expect(state.status).toBe("off_route");

    state = advanceOffRouteGuidance(state, {
      distanceToRouteMeters: 10,
      horizontalAccuracyMeters: 5,
    });
    expect(state).toMatchObject({ status: "recovering", exitEvidenceCount: 1 });
    state = advanceOffRouteGuidance(state, {
      distanceToRouteMeters: 10,
      horizontalAccuracyMeters: 5,
    });
    expect(state).toMatchObject({
      status: "on_route",
      confirmedStatus: "on_route",
      shouldOfferRejoin: false,
    });
  });

  it("makes poor accuracy temporarily unknown without erasing a confirmed off-route state", () => {
    let state = initialOffRouteGuidanceState();
    for (let index = 0; index < APP_LIMITS.guidance.offRouteEnterEvidenceCount; index += 1) {
      state = advanceOffRouteGuidance(state, {
        distanceToRouteMeters: 70,
        horizontalAccuracyMeters: 5,
      });
    }
    expect(state.confirmedStatus).toBe("off_route");

    state = advanceOffRouteGuidance(state, {
      distanceToRouteMeters: 70,
      horizontalAccuracyMeters: 80,
    });
    expect(state).toMatchObject({
      status: "unknown",
      confirmedStatus: "off_route",
      shouldOfferRejoin: false,
    });

    state = advanceOffRouteGuidance(state, {
      distanceToRouteMeters: 70,
      horizontalAccuracyMeters: 5,
    });
    expect(state).toMatchObject({
      status: "off_route",
      confirmedStatus: "off_route",
      shouldOfferRejoin: true,
    });
  });

  it("retains monotonic remaining distance through off-route evidence and rejoin", () => {
    const routeModel = model([[0, 0], [0.01, 0]]);
    const observations: GuidanceObservation[] = [
      { lng: 0, lat: 0, horizontalAccuracyMeters: 5, accepted: true },
      { lng: 0.003, lat: 0, horizontalAccuracyMeters: 5, accepted: true },
      { lng: 0.003, lat: 0.001, horizontalAccuracyMeters: 5, accepted: true },
      { lng: 0.003, lat: 0.001, horizontalAccuracyMeters: 5, accepted: true },
      { lng: 0.003, lat: 0.001, horizontalAccuracyMeters: 5, accepted: true },
    ];
    const offRoute = evaluateGuidanceTrack(routeModel, observations);
    expect(offRoute.offRoute).toMatchObject({ status: "off_route", shouldOfferRejoin: true });
    const remainingWhileOff = offRoute.progress?.remainingDistanceMeters ?? Number.POSITIVE_INFINITY;

    const firstRejoin = evaluateGuidanceTrack(routeModel, [
      ...observations,
      { lng: 0.004, lat: 0, horizontalAccuracyMeters: 5, accepted: true },
    ]);
    expect(firstRejoin.offRoute.status).toBe("recovering");
    expect(firstRejoin.progress?.remainingDistanceMeters).toBeLessThan(remainingWhileOff);

    const confirmedRejoin = evaluateGuidanceTrack(routeModel, [
      ...observations,
      { lng: 0.004, lat: 0, horizontalAccuracyMeters: 5, accepted: true },
      { lng: 0.0041, lat: 0, horizontalAccuracyMeters: 5, accepted: true },
    ]);
    expect(confirmedRejoin.offRoute).toMatchObject({
      status: "on_route",
      shouldOfferRejoin: false,
    });
    expect(confirmedRejoin.progress?.remainingDistanceMeters).toBeLessThan(
      firstRejoin.progress?.remainingDistanceMeters ?? Number.POSITIVE_INFINITY
    );
  });
});
