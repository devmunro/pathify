import type { DeliveredLocation } from "@/platform/location/headlessLocationTask";
import {
  chunkLocations,
  createSyntheticTrail,
  deliveredLocationToSeed,
  DeterministicRecorderHarness,
} from "@/test-support/recording/deterministicRecorderHarness";

const START = "2026-07-12T09:00:00.000Z";
const START_MS = Date.parse(START);

function isoAt(millisecondsAfterStart: number): string {
  return new Date(START_MS + millisecondsAfterStart).toISOString();
}

function receivedAt(location: DeliveredLocation): string {
  return new Date(location.timestamp + 100).toISOString();
}

function sample(
  secondsAfterStart: number,
  longitude: number,
  overrides: Partial<DeliveredLocation["coords"]> = {}
): DeliveredLocation {
  return {
    coords: {
      latitude: 0,
      longitude,
      altitude: 100,
      accuracy: 4,
      altitudeAccuracy: 5,
      speed: 0.4,
      heading: 90,
      ...overrides,
    },
    timestamp: START_MS + (secondsAfterStart * 1000),
  };
}

async function runSixtyMinuteScenario() {
  const trail = createSyntheticTrail({
    startAt: START,
    count: 121,
    intervalMs: 30_000,
    longitudeStep: 0.0001,
    altitudeStepM: 1,
    speedMps: 0.4,
  });
  const harness = new DeterministicRecorderHarness(START);
  const hikeId = await harness.start({
    routeId: "route-golden-hour",
    seed: deliveredLocationToSeed(trail[0], receivedAt(trail[0])),
  });

  const foregroundBeforeLock = await harness.deliverBatches(trail.slice(1, 41), 7);
  harness.killProcess();
  const screenLocked = await harness.deliverBatches(
    trail.slice(41, 81),
    6,
    { headless: true }
  );
  const recovery = await harness.relaunch();
  const foregroundAfterLock = await harness.deliverBatches(trail.slice(81), 8);
  const snapshot = await harness.snapshot(hikeId);
  const facts = harness.facts();

  return {
    hikeId,
    recovery,
    snapshot,
    facts,
    deliveredForeground: [...foregroundBeforeLock, ...foregroundAfterLock]
      .reduce((sum, result) => sum + result.deliveredCount, 0),
    deliveredScreenLocked: screenLocked.reduce((sum, result) => sum + result.deliveredCount, 0),
    persistedScreenLocked: screenLocked.reduce((sum, result) => sum + result.persistedCount, 0),
    deterministicDigest: {
      hikeId,
      lifecycle: snapshot?.hike.lifecycle,
      routeId: snapshot?.hike.route_id,
      latestSequence: snapshot?.hike.latest_sequence,
      metrics: snapshot?.hike.metrics,
      points: facts.points,
      events: facts.events,
      activeSession: facts.activeSession,
    },
  };
}

describe("PATH-026 deterministic recorder lifecycle harness", () => {
  it("retains a 60-minute, 121-point hike across 20 minutes without a React process", async () => {
    const result = await runSixtyMinuteScenario();

    expect(result.deliveredForeground).toBe(80);
    expect(result.deliveredScreenLocked).toBe(40);
    expect(result.persistedScreenLocked).toBe(40);
    expect(result.recovery).toMatchObject({
      kind: "active",
      taskRunning: true,
      interruptionRecovered: false,
    });
    if (result.recovery.kind !== "active") throw new Error("Expected active recovery.");
    expect(result.recovery.recording).toMatchObject({
      hike: {
        lifecycle: "recording",
        route_id: "route-golden-hour",
        latest_sequence: 80,
        metrics: {
          elapsed_time_s: 2400,
          moving_time_s: 2400,
          paused_time_s: 0,
          point_count: 81,
          elevation_gain_m: 78,
        },
      },
      session: { nextSequence: 81 },
    });
    expect(result.recovery.recording.points).toHaveLength(81);
    expect(result.facts.points).toHaveLength(121);
    expect(result.facts.points.map((point) => point.sequence)).toEqual(
      Array.from({ length: 121 }, (_, index) => index)
    );
    expect(result.facts.points.every((point) => point.accepted)).toBe(true);
    expect(new Set(result.facts.points.map((point) => point.segmentId)).size).toBe(1);
    expect(result.facts.activeSession).toMatchObject({
      hikeId: result.hikeId,
      nextSequence: 121,
    });
    expect(result.snapshot?.hike).toMatchObject({
      lifecycle: "recording",
      route_id: "route-golden-hour",
      latest_sequence: 120,
      metrics: {
        elapsed_time_s: 3600,
        moving_time_s: 3600,
        paused_time_s: 0,
        point_count: 121,
        elevation_gain_m: 120,
      },
    });
    expect(result.snapshot?.hike.metrics.distance_m).toBeCloseTo(1_334.34, 1);
  });

  it("replays the same world with identical identities, outcomes, metrics, and events", async () => {
    const first = await runSixtyMinuteScenario();
    const second = await runSixtyMinuteScenario();

    expect(second.deterministicDigest).toEqual(first.deterministicDigest);
  });

  it("retains anomaly evidence and deterministically prevents rejected or gapped points from bridging metrics", async () => {
    const harness = new DeterministicRecorderHarness(START);
    const seed = sample(0, 0);
    const hikeId = await harness.start({ seed: deliveredLocationToSeed(seed, receivedAt(seed)) });
    const normal = sample(60, 0.0001, { altitude: 104 });
    const duplicate = sample(60, 0.0001, { altitude: 104 });
    const outOfOrder = sample(30, 0.00005, { altitude: 102 });
    const poorAccuracy = sample(120, 0.0002, { accuracy: 150 });
    const poorAltitude = sample(180, 0.0003, { altitude: null });
    const teleport = sample(240, 0.1, { altitude: 130 });
    const tunnelGap = sample(600, 0.0004, { altitude: 108 });
    const clockRollback = sample(590, 0.00039, { altitude: 108 });
    const invalidAltitude = sample(660, 0.00041, { altitude: 20_000 });
    const stationaryJitter = sample(720, 0.00040001, { altitude: 109, speed: 0 });
    const anomalies = [
      normal,
      duplicate,
      outOfOrder,
      poorAccuracy,
      poorAltitude,
      teleport,
      tunnelGap,
      clockRollback,
      invalidAltitude,
      stationaryJitter,
    ];

    harness.clock.set(isoAt(721_000));
    const delivery = await harness.deliver(anomalies, { headless: true });
    const snapshot = await harness.snapshot(hikeId);
    const points = harness.facts().points;

    expect(delivery).toEqual({ deliveredCount: 10, persistedCount: 10, emittedCount: 4 });
    expect(points).toHaveLength(11);
    expect(points.slice(1).map((point) => point.rejectionReason)).toEqual([
      null,
      "duplicate_observation",
      "non_monotonic_timestamp",
      "poor_horizontal_accuracy",
      null,
      "speed_spike",
      null,
      "non_monotonic_timestamp",
      "invalid_sensor_metadata",
      null,
    ]);
    expect(snapshot?.points[4]).toMatchObject({
      sequence: 4,
      horizontal_accuracy_m: 150,
      accepted: false,
      rejection_reason: "poor_horizontal_accuracy",
    });
    expect(snapshot?.points[5]).toMatchObject({
      sequence: 5,
      altitude: null,
      accepted: true,
    });
    expect(snapshot?.points[9]).toMatchObject({
      sequence: 9,
      altitude: 20_000,
      accepted: false,
      rejection_reason: "invalid_sensor_metadata",
    });
    expect(new Set(points.filter((point) => point.accepted).map((point) => point.segmentId)).size).toBe(2);
    expect(snapshot?.hike.metrics).toMatchObject({ point_count: 5, elevation_gain_m: 4 });
    expect(snapshot?.hike.metrics.distance_m).toBeGreaterThan(30);
    expect(snapshot?.hike.metrics.distance_m).toBeLessThan(50);
  });

  it("keeps switchback and bounded stationary-jitter golden traces explicit", async () => {
    const switchback = [
      sample(0, 0, { latitude: 0, altitude: 100, speed: 1.3 }),
      sample(60, 0.0005, { latitude: 0.0005, altitude: 105, speed: 1.3 }),
      sample(120, 0, { latitude: 0.001, altitude: 110, speed: 1.3 }),
      sample(180, 0.0005, { latitude: 0.0015, altitude: 115, speed: 1.3 }),
      sample(240, 0, { latitude: 0.002, altitude: 120, speed: 1.3 }),
      sample(300, 0.0005, { latitude: 0.0025, altitude: 125, speed: 1.3 }),
      sample(360, 0, { latitude: 0.003, altitude: 130, speed: 1.3 }),
    ];
    const switchbackHarness = new DeterministicRecorderHarness(START);
    const switchbackId = await switchbackHarness.start({
      seed: deliveredLocationToSeed(switchback[0], receivedAt(switchback[0])),
    });
    await switchbackHarness.deliverBatches(switchback.slice(1), 3);
    const switchbackSnapshot = await switchbackHarness.snapshot(switchbackId);

    expect(switchbackHarness.facts().points.every((point) => point.accepted)).toBe(true);
    expect(switchbackSnapshot?.hike.metrics).toMatchObject({
      point_count: 7,
      elevation_gain_m: 30,
      highest_altitude_m: 130,
      lowest_altitude_m: 100,
    });
    expect(switchbackSnapshot?.hike.metrics.distance_m).toBeCloseTo(471.76, 1);

    // gps-filter-v2 does not claim a motion classifier. It retains plausible
    // bounded jitter and the golden metric makes that current policy visible.
    const jitter = [
      sample(0, 0, { latitude: 0, altitude: 100, speed: 0 }),
      sample(60, 0, { latitude: 0.000005, altitude: 100, speed: 0 }),
      sample(120, 0.000005, { latitude: 0, altitude: 100, speed: 0 }),
      sample(180, 0, { latitude: -0.000005, altitude: 100, speed: 0 }),
      sample(240, -0.000005, { latitude: 0, altitude: 100, speed: 0 }),
      sample(300, 0, { latitude: 0.000005, altitude: 100, speed: 0 }),
      sample(360, 0.000005, { latitude: 0, altitude: 100, speed: 0 }),
      sample(420, 0, { latitude: -0.000005, altitude: 100, speed: 0 }),
      sample(480, 0, { latitude: 0, altitude: 100, speed: 0 }),
    ];
    const jitterHarness = new DeterministicRecorderHarness(START);
    const jitterId = await jitterHarness.start({
      seed: deliveredLocationToSeed(jitter[0], receivedAt(jitter[0])),
    });
    await jitterHarness.deliverBatches(jitter.slice(1), 4);
    const jitterSnapshot = await jitterHarness.snapshot(jitterId);

    expect(jitterHarness.facts().points.every((point) => point.accepted)).toBe(true);
    expect(jitterSnapshot?.hike.metrics.point_count).toBe(9);
    expect(jitterSnapshot?.hike.metrics.distance_m).toBeGreaterThan(5);
    expect(jitterSnapshot?.hike.metrics.distance_m).toBeLessThan(7);
  });

  it("rolls an injected mid-batch storage failure back without advancing sequence or leaving partial rows", async () => {
    const harness = new DeterministicRecorderHarness(START);
    const trail = createSyntheticTrail({ startAt: START, count: 4, intervalMs: 60_000 });
    const hikeId = await harness.start({
      seed: deliveredLocationToSeed(trail[0], receivedAt(trail[0])),
    });
    const before = harness.facts();
    harness.failPointWriteWithinNextBatch(2);

    await expect(harness.deliverBatches(trail.slice(1), 3)).rejects.toThrow(
      "Injected deterministic point-write failure"
    );
    expect(harness.facts()).toEqual(before);

    await harness.deliverBatches(trail.slice(1), 3);
    const after = harness.facts();
    expect(after.points.map((point) => point.sequence)).toEqual([0, 1, 2, 3]);
    expect(after.activeSession).toMatchObject({ hikeId, nextSequence: 4 });
    expect(after.hikes[0]).toMatchObject({ latestSequence: 3 });
  });

  it("restores pause timing, accepted segments, raw rows, and sequence after process recreation", async () => {
    const harness = new DeterministicRecorderHarness(START);
    const seed = sample(0, 0, { altitude: 100 });
    const hikeId = await harness.start({
      routeId: "route-pause-recovery",
      seed: deliveredLocationToSeed(seed, receivedAt(seed)),
    });
    await harness.deliverBatches([sample(60, 0.0001, { altitude: 104 })], 1);
    harness.clock.set(isoAt(120_000));
    await harness.pause();
    await harness.deliverBatches([sample(180, 0.005, { altitude: 150 })], 1, { headless: true });
    harness.clock.set(isoAt(300_000));
    await harness.resume();
    await harness.deliverBatches([
      sample(360, 0.01, { altitude: 120 }),
      sample(420, 0.0101, { altitude: 124 }),
    ], 2);
    harness.killProcess();

    const recovery = await harness.relaunch();
    const snapshot = await harness.snapshot(hikeId);
    const facts = harness.facts();
    const acceptedSegments = facts.points
      .filter((point) => point.accepted)
      .map((point) => point.segmentId);

    expect(recovery).toMatchObject({ kind: "active", interruptionRecovered: false });
    expect(snapshot?.hike).toMatchObject({
      lifecycle: "recording",
      route_id: "route-pause-recovery",
      latest_sequence: 4,
      metrics: {
        elapsed_time_s: 420,
        moving_time_s: 240,
        paused_time_s: 180,
        point_count: 4,
      },
    });
    expect(facts.points[2]).toMatchObject({ accepted: false, rejectionReason: "inactive_lifecycle" });
    expect(acceptedSegments[0]).toBe(acceptedSegments[1]);
    expect(acceptedSegments[2]).toBe(acceptedSegments[3]);
    expect(acceptedSegments[2]).not.toBe(acceptedSegments[1]);
    expect(facts.activeSession).toMatchObject({ nextSequence: 5, segmentId: acceptedSegments[3] });
  });

  it("records an interruption before restarting a missing native task and resumes in a fresh segment", async () => {
    const harness = new DeterministicRecorderHarness(START);
    const seed = sample(0, 0);
    const hikeId = await harness.start({ seed: deliveredLocationToSeed(seed, receivedAt(seed)) });
    await harness.deliverBatches([sample(300, 0.0005)], 1);
    const priorSegment = harness.facts().activeSession?.segmentId;
    harness.setNativeTaskRunning(false);
    harness.killProcess();
    harness.clock.advance(300_000);

    const recovery = await harness.relaunch();
    const recoveredSegment = harness.facts().activeSession?.segmentId;
    await harness.deliverBatches([sample(660, 0.0006)], 1);
    const snapshot = await harness.snapshot(hikeId);

    expect(recovery).toMatchObject({
      kind: "active",
      taskRunning: true,
      interruptionRecovered: true,
    });
    expect(harness.isNativeTaskRunning()).toBe(true);
    expect(recoveredSegment).not.toBe(priorSegment);
    expect(harness.facts().events.map((event) => event.eventType)).toEqual([
      "recording_started",
      "interrupted",
      "resumed",
    ]);
    expect(snapshot?.hike.metrics).toMatchObject({
      elapsed_time_s: 660,
      paused_time_s: 300,
      moving_time_s: 360,
      point_count: 3,
    });
    expect(snapshot?.hike.metrics.distance_m).toBeCloseTo(55.6, 0);
  });

  it("reconciles a process death after durable start preparation from native task truth", async () => {
    const runningHarness = new DeterministicRecorderHarness(START);
    const runningSeed = sample(0, 0);
    const runningHikeId = await runningHarness.prepareStart(
      deliveredLocationToSeed(runningSeed, receivedAt(runningSeed)),
      "route-pending-start"
    );
    expect(runningHarness.facts().hikes[0]).toMatchObject({
      hikeId: runningHikeId,
      lifecycle: "preparing",
    });
    expect(runningHarness.facts().activeSession?.pendingOperation).toMatchObject({ type: "start" });
    expect(runningHarness.isNativeTaskRunning()).toBe(false);
    runningHarness.setNativeTaskRunning(true);
    runningHarness.killProcess();
    const confirmed = await runningHarness.relaunch();

    expect(confirmed).toMatchObject({ kind: "active", taskRunning: true });
    expect((await runningHarness.snapshot(runningHikeId))?.hike).toMatchObject({
      lifecycle: "recording",
      route_id: "route-pending-start",
      latest_sequence: 0,
    });
    expect(runningHarness.facts().activeSession?.pendingOperation).toBeUndefined();

    const stoppedHarness = new DeterministicRecorderHarness(START);
    const stoppedSeed = sample(0, 0);
    const stoppedHikeId = await stoppedHarness.prepareStart(
      deliveredLocationToSeed(stoppedSeed, receivedAt(stoppedSeed))
    );
    expect(stoppedHarness.facts().hikes[0]?.lifecycle).toBe("preparing");
    stoppedHarness.killProcess();
    const failed = await stoppedHarness.relaunch();

    expect(failed).toEqual({ kind: "start_failed", hikeId: stoppedHikeId });
    expect((await stoppedHarness.snapshot(stoppedHikeId))?.hike.lifecycle).toBe("start_failed");
    expect(stoppedHarness.facts()).toMatchObject({ activeSession: null });
    expect(stoppedHarness.facts().points).toHaveLength(1);
  });

  it("finalises a durable finish intent after death with either native task state", async () => {
    for (const nativeTaskRunning of [true, false]) {
      const harness = new DeterministicRecorderHarness(START);
      const seed = sample(0, 0);
      const hikeId = await harness.start({ seed: deliveredLocationToSeed(seed, receivedAt(seed)) });
      await harness.deliverBatches([sample(60, 0.0001)], 1);
      await harness.beginFinish();
      expect(harness.facts().activeSession?.pendingOperation).toMatchObject({
        type: "finish",
        priorLifecycle: "recording",
      });
      expect(harness.facts().hikes[0]?.lifecycle).toBe("recording");
      harness.setNativeTaskRunning(nativeTaskRunning);
      harness.killProcess();

      const finalised = await harness.relaunch();
      const snapshot = await harness.snapshot(hikeId);
      expect(finalised).toEqual({ kind: "completed", hikeId });
      expect(snapshot?.hike).toMatchObject({ lifecycle: "completed_local", latest_sequence: 1 });
      expect(snapshot?.points).toHaveLength(2);
      expect(harness.isNativeTaskRunning()).toBe(false);
      expect(harness.facts().activeSession).toBeNull();
      expect(await harness.pendingCompletionReview()).toBe(hikeId);

      harness.killProcess();
      const reopened = await harness.relaunch();
      expect(reopened).toEqual({ kind: "completed", hikeId });
      expect(harness.facts().activeSession).toBeNull();
    }
  });

  it("reopens a coordinator-committed finish after death before navigation", async () => {
    const harness = new DeterministicRecorderHarness(START);
    const seed = sample(0, 0);
    const hikeId = await harness.start({ seed: deliveredLocationToSeed(seed, receivedAt(seed)) });
    await harness.deliverBatches([sample(60, 0.0001)], 1);
    const completedId = await harness.finish();
    harness.killProcess();

    expect(completedId).toBe(hikeId);
    await expect(harness.relaunch()).resolves.toEqual({ kind: "completed", hikeId });
    expect((await harness.snapshot(hikeId))?.hike.lifecycle).toBe("completed_local");
  });

  it("rejects an account-switched relaunch without stopping another owner's native task", async () => {
    const harness = new DeterministicRecorderHarness(START, "owner-a");
    const seed = sample(0, 0);
    const hikeId = await harness.start({ seed: deliveredLocationToSeed(seed, receivedAt(seed)) });
    harness.killProcess();

    await expect(harness.relaunch("owner-b")).rejects.toThrow(
      "Unable to reconcile the recorder at load_checkpoint."
    );
    expect(await harness.snapshot(hikeId, "owner-b")).toBeNull();
    expect(harness.facts("owner-b")).toEqual({
      hikes: [], points: [], events: [], activeSession: null, pendingOutboxCount: 0,
    });
    expect(harness.facts("owner-a").activeSession).toMatchObject({ hikeId });
    expect(harness.isNativeTaskRunning()).toBe(true);
  });

  it("partitions callbacks deterministically and rejects invalid harness input", () => {
    const trail = createSyntheticTrail({ startAt: START, count: 5, intervalMs: 1000 });
    expect(chunkLocations(trail, 2).map((batch) => batch.length)).toEqual([2, 2, 1]);
    expect(() => chunkLocations(trail, 0)).toThrow("positive integer");
    expect(() => createSyntheticTrail({ startAt: START, count: 0, intervalMs: 1000 }))
      .toThrow("positive integer");
  });
});
