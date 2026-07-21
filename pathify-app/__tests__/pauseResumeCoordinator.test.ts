import type { BackgroundLocationAdapter } from "@/platform/location/backgroundLocation";
import type { PauseResumeTransitionInput } from "@/utils/database/recordingRepository";
import {
  PauseResumeCoordinatorError,
  pauseDurableRecording,
  resumeDurableRecording,
  type PauseResumeCoordinatorDependencies,
} from "@/utils/recording/pauseResumeCoordinator";

type HarnessOptions = {
  running: boolean;
  failStart?: boolean;
  failStop?: boolean;
  ignoreStop?: boolean;
  failDurable?: boolean;
};

function createHarness(options: HarnessOptions) {
  let running = options.running;
  const calls: string[] = [];
  const events: PauseResumeTransitionInput[] = [];
  let id = 0;
  const location: Pick<
    BackgroundLocationAdapter,
    "isBackgroundUpdatesRunning" | "startBackgroundUpdates" | "stopBackgroundUpdates"
  > = {
    async isBackgroundUpdatesRunning() {
      calls.push(`verify:${running}`);
      return running;
    },
    async startBackgroundUpdates() {
      calls.push("start");
      if (options.failStart) throw new Error("start failed");
      running = true;
    },
    async stopBackgroundUpdates() {
      calls.push("stop");
      if (options.failStop) throw new Error("stop failed");
      if (!options.ignoreStop) running = false;
    },
  };
  const dependencies: PauseResumeCoordinatorDependencies = {
    location,
    repository: {
      async recordPauseResumeTransition(event) {
        calls.push(`persist:${event.eventType}`);
        if (options.failDurable) throw new Error("database failed");
        events.push(event);
        return "applied";
      },
    },
    createId(prefix) {
      id += 1;
      return `${prefix}-${id}`;
    },
    now: () => "2026-07-12T09:10:00.000Z",
  };
  return { calls, dependencies, events, isRunning: () => running };
}

describe("durable pause/resume coordinator", () => {
  it("verifies the stopped task before committing a pause", async () => {
    const harness = createHarness({ running: true });

    await expect(pauseDurableRecording(harness.dependencies)).resolves.toBe("applied");

    expect(harness.calls).toEqual(["stop", "verify:false", "persist:paused"]);
    expect(harness.events[0]).toMatchObject({
      eventType: "paused",
      lifecycleFrom: "recording",
      lifecycleTo: "paused",
    });
    expect(harness.isRunning()).toBe(false);
  });

  it("verifies the running task before committing resume with a fresh segment", async () => {
    const harness = createHarness({ running: false });

    await expect(resumeDurableRecording(harness.dependencies)).resolves.toBe("applied");

    expect(harness.calls).toEqual(["start", "verify:true", "persist:resumed"]);
    expect(harness.events[0]).toMatchObject({
      eventType: "resumed",
      lifecycleFrom: "paused",
      lifecycleTo: "recording",
      nextSegmentId: "segment-2",
    });
    expect(harness.isRunning()).toBe(true);
  });

  it("compare-and-sets an Interrupted recovery resume from its actual durable lifecycle", async () => {
    const harness = createHarness({ running: false });

    await expect(resumeDurableRecording(harness.dependencies, "interrupted")).resolves.toBe("applied");

    expect(harness.events[0]).toMatchObject({
      eventType: "resumed",
      lifecycleFrom: "interrupted",
      lifecycleTo: "recording",
      nextSegmentId: "segment-2",
    });
  });

  it("restores a running task when the durable pause commit fails", async () => {
    const harness = createHarness({ running: true, failDurable: true });

    const failure = pauseDurableRecording(harness.dependencies).catch((error: unknown) => error);

    await expect(failure).resolves.toMatchObject({
      operation: "pause",
      stage: "durable",
      compensationFailed: false,
    });
    expect(harness.calls).toEqual([
      "stop", "verify:false", "persist:paused", "start", "verify:true",
    ]);
    expect(harness.isRunning()).toBe(true);
  });

  it("restores a stopped task when the durable resume commit fails", async () => {
    const harness = createHarness({ running: false, failDurable: true });

    const failure = resumeDurableRecording(harness.dependencies).catch((error: unknown) => error);

    await expect(failure).resolves.toMatchObject({
      operation: "resume",
      stage: "durable",
      compensationFailed: false,
    });
    expect(harness.calls).toEqual([
      "start", "verify:true", "persist:resumed", "stop", "verify:false",
    ]);
    expect(harness.isRunning()).toBe(false);
  });

  it("does not commit when the native postcondition is false", async () => {
    const harness = createHarness({ running: true, ignoreStop: true });

    await expect(pauseDurableRecording(harness.dependencies)).rejects.toMatchObject({
      operation: "pause",
      stage: "native",
    });

    expect(harness.calls).toEqual(["stop", "verify:true", "start", "verify:true"]);
    expect(harness.events).toHaveLength(0);
  });

  it("restores the paused task state when native resume startup fails", async () => {
    const harness = createHarness({ running: false, failStart: true });

    await expect(resumeDurableRecording(harness.dependencies)).rejects.toMatchObject({
      operation: "resume",
      stage: "native",
      compensationFailed: false,
    });

    expect(harness.calls).toEqual(["start", "stop", "verify:false"]);
    expect(harness.events).toHaveLength(0);
    expect(harness.isRunning()).toBe(false);
  });

  it("surfaces a failed compensation as an inconsistent native boundary", async () => {
    const harness = createHarness({ running: true, failDurable: true, failStart: true });

    const failure = await pauseDurableRecording(harness.dependencies).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(PauseResumeCoordinatorError);
    expect(failure).toMatchObject({
      operation: "pause",
      stage: "durable",
      compensationFailed: true,
    });
    expect(harness.isRunning()).toBe(false);
  });
});
