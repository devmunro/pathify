import {
  InvalidLifecycleTransitionError,
  initialRecordingState,
  projectRecordingState,
  transitionRecordingState,
  transitionLifecycle,
  updateOperationalState,
} from "@/types/recordingState";

describe("recording lifecycle", () => {
  it("allows the canonical start, pause, resume, complete, and sync path", () => {
    let lifecycle = transitionLifecycle("draft", "preparing");
    lifecycle = transitionLifecycle(lifecycle, "recording");
    lifecycle = transitionLifecycle(lifecycle, "paused");
    lifecycle = transitionLifecycle(lifecycle, "recording");
    lifecycle = transitionLifecycle(lifecycle, "completed_local");
    lifecycle = transitionLifecycle(lifecycle, "sync_pending");
    lifecycle = transitionLifecycle(lifecycle, "synced");

    expect(lifecycle).toBe("synced");
  });

  it("rejects illegal and terminal lifecycle transitions", () => {
    expect(() => transitionLifecycle("draft", "synced")).toThrow(InvalidLifecycleTransitionError);
    expect(() => transitionLifecycle("deleted", "recording")).toThrow(InvalidLifecycleTransitionError);
    expect(() => transitionLifecycle("synced", "recording")).toThrow(InvalidLifecycleTransitionError);
  });
});

describe("recording operational state", () => {
  it("updates GPS, connectivity, storage, and share signals without changing lifecycle", () => {
    const state = initialRecordingState();
    const updated = updateOperationalState(state, {
      gps: "good",
      connectivity: "offline",
      storage: "write_failed",
      share: "active",
    });

    expect(updated.lifecycle).toBe("draft");
    expect(updated.operational).toEqual({
      gps: "good",
      connectivity: "offline",
      storage: "write_failed",
      share: "active",
    });
    expect(state.operational.gps).toBe("unknown");
  });

  it("retains operational state exactly when the lifecycle advances", () => {
    const preparing = transitionRecordingState(
      updateOperationalState(initialRecordingState(), { gps: "good", storage: "healthy" }),
      "preparing"
    );
    const recording = transitionRecordingState(preparing, "recording");

    expect(recording.lifecycle).toBe("recording");
    expect(recording.operational).toBe(preparing.operational);
    expect(recording.operational).toEqual({
      gps: "good",
      connectivity: "unknown",
      storage: "healthy",
      share: "disabled",
    });
  });

  it("projects lifecycle from durable storage instead of transient React state", () => {
    const transient = updateOperationalState(initialRecordingState(), { gps: "unavailable" });
    const projected = projectRecordingState("paused", "start_failed", transient.operational);

    expect(projected).toEqual({
      lifecycle: "paused",
      operational: transient.operational,
    });
  });
});
