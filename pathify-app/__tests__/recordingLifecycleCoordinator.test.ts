import type { BackgroundLocationAdapter } from "@/platform/location/backgroundLocation";
import type {
  BeginRecordingFinishInput,
  ConfirmRecordingStartInput,
  FinalizeRecordingFinishInput,
  PrepareRecordingStartInput,
  RecordingFinishIntent,
} from "@/utils/database/recordingRepository";
import {
  finishDurableRecording,
  RecordingLifecycleCompensationConflictError,
  RecordingLifecycleCoordinatorError,
  startDurableRecording,
  startFailureRetainsPreparedIntent,
  type RecordingLifecycleCoordinatorDependencies,
} from "@/utils/recording/recordingLifecycleCoordinator";

type Failure =
  | "prepare"
  | "native_start"
  | "confirm"
  | "fail_start"
  | "finish_intent"
  | "native_stop"
  | "finalize"
  | "cancel";

function createHarness(options: {
  failure?: Failure;
  priorLifecycle?: RecordingFinishIntent["priorLifecycle"];
} = {}) {
  const calls: string[] = [];
  let running = false;
  let id = 0;
  let prepared: PrepareRecordingStartInput | null = null;
  const intent: RecordingFinishIntent = {
    hikeId: "active-hike",
    operationId: "finish-operation",
    priorLifecycle: options.priorLifecycle ?? "recording",
  };
  const location: Pick<
    BackgroundLocationAdapter,
    "isBackgroundUpdatesRunning" | "startBackgroundUpdates" | "stopBackgroundUpdates"
  > = {
    async startBackgroundUpdates() {
      calls.push("native:start");
      if (options.failure === "native_start") throw new Error("start failed");
      running = true;
    },
    async stopBackgroundUpdates() {
      calls.push("native:stop");
      if (options.failure === "native_stop") throw new Error("stop failed");
      running = false;
    },
    async isBackgroundUpdatesRunning() {
      calls.push(`native:verify:${running}`);
      return running;
    },
  };
  const dependencies: RecordingLifecycleCoordinatorDependencies = {
    location,
    repository: {
      async prepareRecordingStart(input: PrepareRecordingStartInput) {
        calls.push("db:prepare");
        if (options.failure === "prepare") throw new Error("prepare failed");
        prepared = input;
      },
      async confirmPreparedStart(input: ConfirmRecordingStartInput) {
        calls.push("db:confirm");
        if (options.failure === "confirm") throw new Error("confirm failed");
        return input.hikeId;
      },
      async failPreparedStart() {
        calls.push("db:fail-start");
        if (options.failure === "fail_start") throw new Error("fail-start failed");
        return true;
      },
      async beginRecordingFinish(_input: BeginRecordingFinishInput) {
        calls.push("db:finish-intent");
        if (options.failure === "finish_intent") throw new Error("intent failed");
        return intent;
      },
      async cancelRecordingFinish() {
        calls.push("db:cancel-finish");
        if (options.failure === "cancel") throw new Error("cancel failed");
        return true;
      },
      async finalizeRecordingFinish(_input: FinalizeRecordingFinishInput) {
        calls.push("db:finalize");
        if (options.failure === "finalize") throw new Error("finalize failed");
        return intent.hikeId;
      },
    },
    createId(prefix) {
      id += 1;
      return `${prefix}-${id}`;
    },
    now: () => "2026-07-12T09:00:00.000Z",
  };
  const startRequest = {
    ownerId: "owner-1",
    seed: {
      latitude: 54,
      longitude: -2,
      altitudeM: 100,
      observedAt: "2026-07-12T09:00:00.000Z",
      receivedAt: "2026-07-12T09:00:00.100Z",
      horizontalAccuracyM: 3,
      verticalAccuracyM: 5,
      speedMps: 0,
      headingDegrees: null,
    },
  };
  return {
    calls,
    dependencies,
    getPrepared: () => prepared,
    isRunning: () => running,
    setRunning: (value: boolean) => { running = value; },
    startRequest,
  };
}

describe("recording lifecycle coordinator", () => {
  it("publishes start only after durable preparation and verified native startup", async () => {
    const harness = createHarness();

    await expect(startDurableRecording(harness.dependencies, harness.startRequest)).resolves.toEqual({
      hikeId: "hike-1",
    });

    expect(harness.calls).toEqual([
      "db:prepare", "native:start", "native:verify:true", "db:confirm",
    ]);
    expect(harness.getPrepared()).toMatchObject({
      operationId: "operation-2",
      startEventId: "event-3",
      deviceSessionId: "session-4",
      segmentId: "segment-5",
      hike: { clientHikeId: "hike-1", ownerId: "owner-1" },
    });
  });

  it("never starts the native task when durable preparation fails", async () => {
    const harness = createHarness({ failure: "prepare" });

    await expect(startDurableRecording(harness.dependencies, harness.startRequest)).rejects.toMatchObject({
      operation: "start",
      stage: "prepare",
    });
    expect(harness.calls).toEqual(["db:prepare"]);
  });

  it("stops the native task and marks StartFailed when startup fails", async () => {
    const harness = createHarness({ failure: "native_start" });

    await expect(startDurableRecording(harness.dependencies, harness.startRequest)).rejects.toMatchObject({
      operation: "start",
      stage: "native_start",
      compensationFailed: false,
    });
    expect(harness.calls).toEqual([
      "db:prepare", "native:start", "native:stop", "native:verify:false", "db:fail-start",
    ]);
  });

  it("rolls native startup back when Recording confirmation fails", async () => {
    const harness = createHarness({ failure: "confirm" });

    await expect(startDurableRecording(harness.dependencies, harness.startRequest)).rejects.toMatchObject({
      stage: "confirm_start",
      compensationFailed: false,
    });
    expect(harness.calls).toEqual([
      "db:prepare", "native:start", "native:verify:true", "db:confirm",
      "native:stop", "native:verify:false", "db:fail-start",
    ]);
    expect(harness.isRunning()).toBe(false);
  });

  it("keeps the prepared intent recoverable when start compensation fails", async () => {
    const harness = createHarness({ failure: "fail_start" });
    harness.dependencies.repository.confirmPreparedStart = async () => {
      harness.calls.push("db:confirm");
      throw new Error("confirm failed");
    };

    const failure = await startDurableRecording(harness.dependencies, harness.startRequest)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(RecordingLifecycleCoordinatorError);
    expect(failure).toMatchObject({
      stage: "confirm_start",
      compensationFailed: true,
      compensationStage: "durable_rollback",
    });
    expect(startFailureRetainsPreparedIntent(failure)).toBe(true);
    expect(harness.isRunning()).toBe(false);
  });

  it("identifies native restoration failures during start compensation", async () => {
    const harness = createHarness({ failure: "native_stop" });
    harness.dependencies.repository.confirmPreparedStart = async () => {
      harness.calls.push("db:confirm");
      throw new Error("confirm failed");
    };

    const failure = await startDurableRecording(harness.dependencies, harness.startRequest)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(RecordingLifecycleCoordinatorError);
    expect(failure).toMatchObject({
      stage: "confirm_start",
      compensationFailed: true,
      compensationStage: "native_restore",
    });
    expect(harness.calls).not.toContain("db:fail-start");
  });

  it("types a missing prepared operation as a durable compensation conflict", async () => {
    const harness = createHarness({ failure: "confirm" });
    harness.dependencies.repository.failPreparedStart = async () => {
      harness.calls.push("db:fail-start");
      return false;
    };

    const failure = await startDurableRecording(harness.dependencies, harness.startRequest)
      .catch((error: unknown) => error);

    expect(failure).toMatchObject({
      stage: "confirm_start",
      compensationStage: "durable_rollback",
    });
    expect((failure as RecordingLifecycleCoordinatorError).compensationError)
      .toBeInstanceOf(RecordingLifecycleCompensationConflictError);
    expect(startFailureRetainsPreparedIntent(failure)).toBe(false);
  });

  it("does not retain Preparing after successful start compensation", () => {
    expect(startFailureRetainsPreparedIntent(new RecordingLifecycleCoordinatorError(
      "start",
      "confirm_start",
      new Error("confirmation failed")
    ))).toBe(false);
    expect(startFailureRetainsPreparedIntent(new Error("preflight failed"))).toBe(false);
  });

  it("persists finish intent before stopping and atomically finalizes afterward", async () => {
    const harness = createHarness();
    harness.setRunning(true);

    await expect(finishDurableRecording(harness.dependencies)).resolves.toEqual({ hikeId: "active-hike" });
    expect(harness.calls).toEqual([
      "db:finish-intent", "native:stop", "native:verify:false", "db:finalize",
    ]);
    expect(harness.isRunning()).toBe(false);
  });

  it("does not touch the native task when finish intent cannot commit", async () => {
    const harness = createHarness({ failure: "finish_intent" });
    harness.setRunning(true);

    await expect(finishDurableRecording(harness.dependencies)).rejects.toMatchObject({
      operation: "finish",
      stage: "finish_intent",
    });
    expect(harness.calls).toEqual(["db:finish-intent"]);
    expect(harness.isRunning()).toBe(true);
  });

  it("restores native recording and cancels intent when task shutdown fails", async () => {
    const harness = createHarness({ failure: "native_stop" });
    harness.setRunning(true);

    await expect(finishDurableRecording(harness.dependencies)).rejects.toMatchObject({
      stage: "native_stop",
      compensationFailed: false,
    });
    expect(harness.calls).toEqual([
      "db:finish-intent", "native:stop", "native:start", "native:verify:true", "db:cancel-finish",
    ]);
    expect(harness.isRunning()).toBe(true);
  });

  it("restores recording and cancels intent when finalization fails", async () => {
    const harness = createHarness({ failure: "finalize" });
    harness.setRunning(true);

    await expect(finishDurableRecording(harness.dependencies)).rejects.toMatchObject({
      stage: "finalize_finish",
      compensationFailed: false,
    });
    expect(harness.calls).toEqual([
      "db:finish-intent", "native:stop", "native:verify:false", "db:finalize",
      "native:start", "native:verify:true", "db:cancel-finish",
    ]);
    expect(harness.isRunning()).toBe(true);
  });

  it("keeps a paused hike stopped when finalization fails", async () => {
    const harness = createHarness({ failure: "finalize", priorLifecycle: "paused" });

    await expect(finishDurableRecording(harness.dependencies)).rejects.toMatchObject({
      stage: "finalize_finish",
      compensationFailed: false,
    });
    expect(harness.calls).toEqual([
      "db:finish-intent", "native:stop", "native:verify:false", "db:finalize",
      "native:stop", "native:verify:false", "db:cancel-finish",
    ]);
    expect(harness.isRunning()).toBe(false);
  });

  it("surfaces failed rollback rather than reporting a false terminal state", async () => {
    const harness = createHarness({ failure: "cancel" });
    harness.setRunning(true);
    harness.dependencies.repository.finalizeRecordingFinish = async () => {
      harness.calls.push("db:finalize");
      throw new Error("finalize failed");
    };

    const failure = await finishDurableRecording(harness.dependencies).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(RecordingLifecycleCoordinatorError);
    expect(failure).toMatchObject({
      stage: "finalize_finish",
      compensationFailed: true,
      compensationStage: "durable_rollback",
    });
  });

  it("identifies native restoration failures during finish compensation", async () => {
    const harness = createHarness({ failure: "native_start" });
    harness.setRunning(true);
    harness.dependencies.repository.finalizeRecordingFinish = async () => {
      harness.calls.push("db:finalize");
      throw new Error("finalize failed");
    };

    const failure = await finishDurableRecording(harness.dependencies).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(RecordingLifecycleCoordinatorError);
    expect(failure).toMatchObject({
      stage: "finalize_finish",
      compensationFailed: true,
      compensationStage: "native_restore",
    });
    expect(harness.calls).not.toContain("db:cancel-finish");
  });

  it("types a missing finish intent as a durable compensation conflict", async () => {
    const harness = createHarness({ failure: "finalize" });
    harness.setRunning(true);
    harness.dependencies.repository.cancelRecordingFinish = async () => {
      harness.calls.push("db:cancel-finish");
      return false;
    };

    const failure = await finishDurableRecording(harness.dependencies).catch((error: unknown) => error);

    expect(failure).toMatchObject({
      stage: "finalize_finish",
      compensationStage: "durable_rollback",
    });
    expect((failure as RecordingLifecycleCoordinatorError).compensationError)
      .toBeInstanceOf(RecordingLifecycleCompensationConflictError);
  });
});
