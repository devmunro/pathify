import type { HikeLifecycle } from "@/types/contracts/v1";
import type {
  PauseResumeTransitionInput,
  PendingRecordingOperation,
  RecoveredRecording,
  SegmentTransitionInput,
} from "@/utils/database/recordingRepository";
import {
  recoverDurableRecording,
  RecordingRecoveryCoordinatorError,
  RecordingRecoveryStateConflictError,
  type RecordingRecoveryDependencies,
} from "@/utils/recording/recordingRecoveryCoordinator";

type Failure = "query" | "start" | "stop" | "confirm" | "fail_start" | "finalize" | "interrupt" | "resume";

function createRecoveredRecording(
  lifecycle: HikeLifecycle,
  pendingOperation?: PendingRecordingOperation,
  sequenceGapDetected = false,
  recoveryFacts: {
    updatedAt?: string;
    recordingIntervalStartedAt?: string | null;
    lastCurrentSegmentReceivedAt?: string | null;
  } = {}
): RecoveredRecording {
  return {
    hike: {
      schema_version: 1,
      id: null,
      client_hike_id: "hike-1",
      owner_id: "owner-1",
      route_id: null,
      route_version: null,
      title: "",
      notes: null,
      lifecycle,
      start_time: "2026-07-12T09:00:00.000Z",
      end_time: null,
      metrics: {
        schema_version: 1,
        state: "provisional",
        distance_m: 0,
        elapsed_time_s: 600,
        moving_time_s: 600,
        paused_time_s: 0,
        elevation_gain_m: 0,
        elevation_loss_m: 0,
        highest_altitude_m: 100,
        lowest_altitude_m: 100,
        point_count: 1,
        version: {
          distance_algorithm: "haversine-segments-v2",
          elevation_algorithm: "noise-gate-vertical-accuracy-v2",
          elevation_source: "device",
          moving_time_algorithm: "segment-events-v1",
          simplification_algorithm: "none-v1",
          calculated_at: "2026-07-12T09:10:00.000Z",
          point_sequence: 0,
        },
      },
      latest_sequence: 0,
      terrain_tags: [],
      created_at: "2026-07-12T09:00:00.000Z",
      updated_at: recoveryFacts.updatedAt ?? "2026-07-12T09:10:00.000Z",
    },
    points: [],
    session: {
      hikeId: "hike-1",
      ownerId: "owner-1",
      deviceSessionId: "session-existing",
      segmentId: "segment-existing",
      nextSequence: 1,
      pendingOperation,
    },
    lastReceivedAt: "2026-07-12T09:08:00.000Z",
    lastLifecycleEventAt: "2026-07-12T09:00:00.000Z",
    recordingIntervalStartedAt: recoveryFacts.recordingIntervalStartedAt === undefined
      ? "2026-07-12T09:00:00.000Z"
      : recoveryFacts.recordingIntervalStartedAt,
    lastCurrentSegmentReceivedAt: recoveryFacts.lastCurrentSegmentReceivedAt === undefined
      ? "2026-07-12T09:08:00.000Z"
      : recoveryFacts.lastCurrentSegmentReceivedAt,
    sequenceGapHighWater: sequenceGapDetected ? 3 : null,
    sequenceGapFingerprint: sequenceGapDetected ? "v1:session-existing:3" : null,
    sequenceGapDetected,
    hasInterruptionHistory: false,
  };
}

function createHarness(options: {
  lifecycle?: HikeLifecycle;
  pendingOperation?: PendingRecordingOperation;
  running?: boolean;
  sequenceGapDetected?: boolean;
  failure?: Failure;
  noRecording?: boolean;
  pendingCompletionId?: string | null;
  now?: string;
  recordingIntervalStartedAt?: string | null;
  lastCurrentSegmentReceivedAt?: string | null;
} = {}) {
  const calls: string[] = [];
  let lifecycle = options.lifecycle ?? "recording";
  let pendingOperation = options.pendingOperation;
  let running = options.running ?? true;
  let active = !options.noRecording;
  let id = 0;
  let resumeInput: PauseResumeTransitionInput | null = null;
  let interruptedInput: SegmentTransitionInput | null = null;
  let finalizedInput: Record<string, unknown> | null = null;
  const dependencies: RecordingRecoveryDependencies = {
    ownerId: "owner-1",
    location: {
      async isBackgroundUpdatesRunning() {
        calls.push(`native:query:${running}`);
        if (options.failure === "query") throw new Error("query failed");
        return running;
      },
      async startBackgroundUpdates() {
        calls.push("native:start");
        if (options.failure === "start") throw new Error("start failed");
        running = true;
      },
      async stopBackgroundUpdates() {
        calls.push("native:stop");
        if (options.failure === "stop") throw new Error("stop failed");
        running = false;
      },
    },
    repository: {
      async recoverActiveRecording(input) {
        calls.push("db:recover");
        expect(input.ownerId).toBe("owner-1");
        return active
          ? createRecoveredRecording(lifecycle, pendingOperation, options.sequenceGapDetected, {
              updatedAt: options.now,
              recordingIntervalStartedAt: options.recordingIntervalStartedAt,
              lastCurrentSegmentReceivedAt: options.lastCurrentSegmentReceivedAt,
            })
          : null;
      },
      async getPendingCompletionReview(ownerId) {
        calls.push("db:pending-completion");
        expect(ownerId).toBe("owner-1");
        return options.pendingCompletionId ?? null;
      },
      async confirmPreparedStart(input) {
        calls.push("db:confirm-start");
        if (options.failure === "confirm") throw new Error("confirm failed");
        expect(input.operationId).toBe(pendingOperation?.id);
        lifecycle = "recording";
        pendingOperation = undefined;
        return input.hikeId;
      },
      async failPreparedStart(_hikeId, operationId) {
        calls.push("db:fail-start");
        if (options.failure === "fail_start") throw new Error("fail start failed");
        expect(operationId).toBe(pendingOperation?.id);
        active = false;
        pendingOperation = undefined;
        lifecycle = "start_failed";
        return true;
      },
      async finalizeRecordingFinish(input) {
        calls.push("db:finalize-finish");
        if (options.failure === "finalize") throw new Error("finalize failed");
        finalizedInput = input;
        active = false;
        pendingOperation = undefined;
        lifecycle = "completed_local";
        return input.hikeId;
      },
      async recordActiveSegmentTransition(input) {
        calls.push("db:interrupt");
        if (options.failure === "interrupt") throw new Error("interrupt failed");
        interruptedInput = input;
        lifecycle = input.lifecycleTo;
        return true;
      },
      async recordPauseResumeTransition(input) {
        calls.push("db:resume");
        if (options.failure === "resume") throw new Error("resume failed");
        resumeInput = input;
        lifecycle = input.lifecycleTo;
        return "applied";
      },
    },
    createId(prefix) {
      id += 1;
      return `${prefix}-${id}`;
    },
    now: () => options.now ?? "2026-07-12T09:10:00.000Z",
  };
  return {
    calls,
    dependencies,
    getRunning: () => running,
    getLifecycle: () => lifecycle,
    getResumeInput: () => resumeInput,
    getInterruptedInput: () => interruptedInput,
    getFinalizedInput: () => finalizedInput,
  };
}

describe("durable recorder recovery coordinator", () => {
  it("publishes Recording only after confirming the native task is already running", async () => {
    const harness = createHarness();

    const result = await recoverDurableRecording(harness.dependencies);

    expect(result).toMatchObject({ kind: "active", taskRunning: true, interruptionRecovered: false });
    expect(harness.calls).toEqual(["db:recover", "native:query:true"]);
  });

  it("persists an interruption before restarting a missing task and resumes in a fresh segment", async () => {
    const harness = createHarness({ running: false });

    const result = await recoverDurableRecording(harness.dependencies);

    expect(result).toMatchObject({ kind: "active", taskRunning: true, interruptionRecovered: true });
    expect(harness.calls).toEqual([
      "db:recover", "native:query:false", "db:interrupt", "db:recover",
      "native:start", "native:query:true", "db:resume", "db:recover",
    ]);
    expect(harness.getInterruptedInput()).toMatchObject({
      eventType: "interrupted",
      occurredAt: "2026-07-12T09:08:00.000Z",
    });
    expect(harness.getResumeInput()).toMatchObject({
      lifecycleFrom: "interrupted",
      lifecycleTo: "recording",
      nextSegmentId: expect.stringMatching(/^segment-/),
    });
  });

  it("uses the same interruption path for a durable sequence gap while the task is running", async () => {
    const harness = createHarness({ sequenceGapDetected: true });

    await expect(recoverDurableRecording(harness.dependencies)).resolves.toMatchObject({
      kind: "active",
      interruptionRecovered: true,
    });
    expect(harness.calls).toEqual([
      "db:recover", "native:query:true", "db:interrupt", "db:recover", "db:resume", "db:recover",
    ]);
    expect(harness.getInterruptedInput()).toMatchObject({
      metadata: {
        reason: "durable_sequence_gap",
        sequence_gap_device_session_id: "session-existing",
        sequence_gap_high_water: 3,
        sequence_gap_fingerprint: "v1:session-existing:3",
      },
    });
  });

  it("bounds a no-point relaunch interruption at the latest resumed interval", async () => {
    const harness = createHarness({
      running: false,
      now: "2026-07-12T09:21:00.000Z",
      recordingIntervalStartedAt: "2026-07-12T09:20:00.000Z",
      lastCurrentSegmentReceivedAt: null,
    });

    await recoverDurableRecording(harness.dependencies);

    expect(harness.getInterruptedInput()).toMatchObject({
      occurredAt: "2026-07-12T09:20:00.000Z",
      metadata: { reason: "native_task_missing_on_recovery" },
    });
  });

  it("leaves Interrupted durable and stopped when native restart fails", async () => {
    const harness = createHarness({ running: false, failure: "start" });

    const failure = await recoverDurableRecording(harness.dependencies).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(RecordingRecoveryCoordinatorError);
    expect(failure).toMatchObject({
      stage: "restart_task",
      fallbackRecording: { hike: { lifecycle: "interrupted" } },
    });
    expect(harness.getLifecycle()).toBe("interrupted");
    expect(harness.getRunning()).toBe(false);
  });

  it("retains a durable reload failure alongside a native restart failure", async () => {
    const harness = createHarness({ running: false, failure: "start" });
    let recoveryCalls = 0;
    const recoverActiveRecording = harness.dependencies.repository.recoverActiveRecording;
    harness.dependencies.repository.recoverActiveRecording = async (options) => {
      recoveryCalls += 1;
      if (recoveryCalls === 3) {
        harness.calls.push("db:recover");
        throw new Error("reload failed");
      }
      return recoverActiveRecording(options);
    };

    const failure = await recoverDurableRecording(harness.dependencies).catch((error: unknown) => error);

    expect(failure).toMatchObject({
      stage: "restart_task",
      primarySource: "native",
      compensationSource: "durable",
      compensationFailed: true,
    });
  });

  it("normalizes an unexpectedly running Paused task before projection", async () => {
    const harness = createHarness({ lifecycle: "paused", running: true });

    await expect(recoverDurableRecording(harness.dependencies)).resolves.toMatchObject({
      kind: "active",
      taskRunning: false,
      recording: { hike: { lifecycle: "paused" } },
    });
    expect(harness.calls).toEqual(["db:recover", "native:query:true", "native:stop", "native:query:false"]);
  });

  it("confirms a pending start only when the native task survived process death", async () => {
    const pending: PendingRecordingOperation = {
      id: "start-operation", type: "start", eventId: "start-event", requestedAt: "2026-07-12T09:00:00.000Z",
    };
    const harness = createHarness({ lifecycle: "preparing", pendingOperation: pending, running: true });

    await expect(recoverDurableRecording(harness.dependencies)).resolves.toMatchObject({
      kind: "active",
      recording: { hike: { lifecycle: "recording" } },
    });
    expect(harness.calls).toEqual(["db:recover", "native:query:true", "db:confirm-start", "db:recover"]);
  });

  it("marks a pending start failed when its native task did not survive", async () => {
    const pending: PendingRecordingOperation = {
      id: "start-operation", type: "start", eventId: "start-event", requestedAt: "2026-07-12T09:00:00.000Z",
    };
    const harness = createHarness({ lifecycle: "preparing", pendingOperation: pending, running: false });

    await expect(recoverDurableRecording(harness.dependencies)).resolves.toEqual({
      kind: "start_failed",
      hikeId: "hike-1",
    });
    expect(harness.calls).toEqual(["db:recover", "native:query:false", "db:fail-start"]);
  });

  it("types a missing pending start as a durable recovery conflict", async () => {
    const pending: PendingRecordingOperation = {
      id: "start-operation", type: "start", eventId: "start-event", requestedAt: "2026-07-12T09:00:00.000Z",
    };
    const harness = createHarness({ lifecycle: "preparing", pendingOperation: pending, running: false });
    harness.dependencies.repository.failPreparedStart = async () => {
      harness.calls.push("db:fail-start");
      return false;
    };

    const failure = await recoverDurableRecording(harness.dependencies).catch((error: unknown) => error);

    expect(failure).toMatchObject({ stage: "reconcile_start", primarySource: "durable" });
    expect((failure as RecordingRecoveryCoordinatorError).primaryError)
      .toBeInstanceOf(RecordingRecoveryStateConflictError);
  });

  it("stops the native task and fails the stable start intent when confirmation cannot commit", async () => {
    const pending: PendingRecordingOperation = {
      id: "start-operation", type: "start", eventId: "start-event", requestedAt: "2026-07-12T09:00:00.000Z",
    };
    const harness = createHarness({ lifecycle: "preparing", pendingOperation: pending, running: true, failure: "confirm" });

    await expect(recoverDurableRecording(harness.dependencies)).rejects.toMatchObject({
      stage: "reconcile_start",
      compensationFailed: false,
    });
    expect(harness.calls).toEqual([
      "db:recover", "native:query:true", "db:confirm-start",
      "native:stop", "native:query:false", "db:fail-start",
    ]);
    expect(harness.getRunning()).toBe(false);
    expect(harness.getLifecycle()).toBe("start_failed");
  });

  it("honours a pending finish intent and uses its request time as the terminal occurrence", async () => {
    const pending: PendingRecordingOperation = {
      id: "finish-operation", type: "finish", eventId: "finish-event",
      requestedAt: "2026-07-12T09:09:30.000Z", priorLifecycle: "recording",
    };
    const harness = createHarness({ pendingOperation: pending, running: true });

    await expect(recoverDurableRecording(harness.dependencies)).resolves.toEqual({
      kind: "completed",
      hikeId: "hike-1",
    });
    expect(harness.calls).toEqual([
      "db:recover", "native:query:true", "native:stop", "native:query:false", "db:finalize-finish",
    ]);
    expect(harness.getFinalizedInput()).toMatchObject({
      operationId: "finish-operation",
      occurredAt: "2026-07-12T09:09:30.000Z",
    });
  });

  it("surfaces a failed pending-finish finalization after proving the native task stopped", async () => {
    const pending: PendingRecordingOperation = {
      id: "finish-operation", type: "finish", eventId: "finish-event",
      requestedAt: "2026-07-12T09:09:30.000Z", priorLifecycle: "recording",
    };
    const harness = createHarness({ pendingOperation: pending, running: true, failure: "finalize" });

    await expect(recoverDurableRecording(harness.dependencies)).rejects.toMatchObject({
      stage: "reconcile_finish",
      primarySource: "durable",
    });
    expect(harness.calls).toEqual([
      "db:recover", "native:query:true", "native:stop", "native:query:false", "db:finalize-finish",
    ]);
    expect(harness.getRunning()).toBe(false);
  });

  it("stops an orphan native task when the owner has no recoverable hike", async () => {
    const harness = createHarness({ noRecording: true, running: true });

    await expect(recoverDurableRecording(harness.dependencies)).resolves.toEqual({ kind: "none" });
    expect(harness.calls).toEqual([
      "db:recover", "native:query:true", "native:stop", "native:query:false", "db:pending-completion",
    ]);
  });

  it("restores a fully committed completion after a crash before finish navigation", async () => {
    const harness = createHarness({
      noRecording: true,
      running: false,
      pendingCompletionId: "completed-hike",
    });

    await expect(recoverDurableRecording(harness.dependencies)).resolves.toEqual({
      kind: "completed",
      hikeId: "completed-hike",
    });
    expect(harness.calls).toEqual([
      "db:recover", "native:query:false", "db:pending-completion",
    ]);
  });

  it.each([
    { name: "Paused", options: { lifecycle: "paused" as HikeLifecycle }, stage: "stop_paused_task" },
    { name: "orphan", options: { noRecording: true }, stage: "stop_orphan_task" },
  ])("does not publish a $name projection when native task shutdown fails", async ({ options, stage }) => {
    const harness = createHarness({ ...options, running: true, failure: "stop" });

    await expect(recoverDurableRecording(harness.dependencies)).rejects.toMatchObject({ stage });
    expect(harness.getRunning()).toBe(true);
  });

  it("resumes an Interrupted hike with a fresh segment without inventing another interruption", async () => {
    const harness = createHarness({ lifecycle: "interrupted", running: true });

    await expect(recoverDurableRecording(harness.dependencies)).resolves.toMatchObject({
      kind: "active",
      interruptionRecovered: true,
    });
    expect(harness.calls).toEqual(["db:recover", "native:query:true", "db:resume", "db:recover"]);
  });

  it("compensates a failed durable resume back to stopped Interrupted", async () => {
    const harness = createHarness({ lifecycle: "interrupted", running: true, failure: "resume" });

    const failure = await recoverDurableRecording(harness.dependencies).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(RecordingRecoveryCoordinatorError);
    expect(failure).toMatchObject({
      stage: "resume_durable",
      compensationFailed: false,
      fallbackRecording: { hike: { lifecycle: "interrupted" } },
    });
    expect(harness.calls).toEqual([
      "db:recover", "native:query:true", "db:resume", "native:stop", "native:query:false", "db:recover",
    ]);
    expect(harness.getRunning()).toBe(false);
  });

  it("never returns an active projection when native task state cannot be queried", async () => {
    const harness = createHarness({ failure: "query" });

    await expect(recoverDurableRecording(harness.dependencies)).rejects.toMatchObject({ stage: "query_task" });
    expect(harness.calls).toEqual(["db:recover", "native:query:true"]);
  });
});
