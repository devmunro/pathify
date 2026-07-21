import React from "react";
import { Pressable, Text } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";

import { HikeProvider, useHike } from "@/context/HikeContext";
import type { RecoveredRecording } from "@/utils/database/recordingRepository";

let mockAuthState: { isHydrating: boolean; user: { id: string; email: string } | null };
let mockLocationSubscriber: (() => void) | null = null;
let mockOperationalUpdater: ((update: { share: "active" }) => void) | null = null;
const mockRecoverDurableRecording = jest.fn();
const mockPauseDurableRecording = jest.fn();
const mockResumeDurableRecording = jest.fn();
const mockFinishDurableRecording = jest.fn();
const mockGetHikeSnapshot = jest.fn();
const mockAcknowledgePendingCompletionReview = jest.fn();
const mockPruneAbandonedDrafts = jest.fn().mockResolvedValue(undefined);

jest.mock("@/context/AuthContext", () => ({
  useAuth: () => mockAuthState,
}));

jest.mock("@/platform/location/backgroundLocation", () => ({
  backgroundLocation: {
    subscribe: jest.fn((subscriber: () => void) => {
      mockLocationSubscriber = subscriber;
      return { remove: jest.fn() };
    }),
  },
}));

jest.mock("@/utils/database", () => ({
  initializeLocalDatabase: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("@/utils/database/recordingDatabase", () => ({
  getRecordingRepository: jest.fn(async () => ({
    getHikeSnapshot: mockGetHikeSnapshot,
    acknowledgePendingCompletionReview: mockAcknowledgePendingCompletionReview,
    pruneAbandonedDrafts: mockPruneAbandonedDrafts,
  })),
}));

jest.mock("@/utils/recording/recordingRecoveryCoordinator", () => {
  class MockRecordingRecoveryCoordinatorError extends Error {
    fallbackRecording = undefined;
    compensationFailed = false;
    stage = "load_checkpoint";
  }
  return {
    recoverDurableRecording: (...args: unknown[]) => mockRecoverDurableRecording(...args),
    RecordingRecoveryCoordinatorError: MockRecordingRecoveryCoordinatorError,
  };
});

jest.mock("@/utils/recording/pauseResumeCoordinator", () => {
  class MockPauseResumeCoordinatorError extends Error {
    compensationFailed = false;
    stage = "durable";
  }
  return {
    pauseDurableRecording: (...args: unknown[]) => mockPauseDurableRecording(...args),
    resumeDurableRecording: (...args: unknown[]) => mockResumeDurableRecording(...args),
    PauseResumeCoordinatorError: MockPauseResumeCoordinatorError,
  };
});

jest.mock("@/utils/recording/recordingLifecycleCoordinator", () => {
  class MockRecordingLifecycleCoordinatorError extends Error {
    compensationFailed = false;
    stage = "finalize_finish";
  }
  return {
    finishDurableRecording: (...args: unknown[]) => mockFinishDurableRecording(...args),
    startDurableRecording: jest.fn(),
    startFailureRetainsPreparedIntent: jest.fn().mockReturnValue(false),
    RecordingLifecycleCoordinatorError: MockRecordingLifecycleCoordinatorError,
  };
});

jest.mock("@/utils/reachability", () => ({
  checkBackendReachability: jest.fn().mockResolvedValue(true),
}));

jest.mock("@/utils/syncManager", () => ({
  syncManager: { processQueue: jest.fn().mockResolvedValue(undefined) },
}));

type Deferred<T> = {
  promise: Promise<T>;
  resolve(value: T): void;
};

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

function recoveredRecording(ownerId: string, hikeId: string): RecoveredRecording {
  return {
    hike: {
      schema_version: 1,
      id: null,
      client_hike_id: hikeId,
      owner_id: ownerId,
      route_id: null,
      route_version: null,
      title: "",
      notes: null,
      lifecycle: "recording",
      start_time: "2026-07-12T09:00:00.000Z",
      end_time: null,
      metrics: {
        schema_version: 1,
        state: "provisional",
        distance_m: 0,
        elapsed_time_s: 0,
        moving_time_s: 0,
        paused_time_s: 0,
        elevation_gain_m: 0,
        elevation_loss_m: 0,
        highest_altitude_m: null,
        lowest_altitude_m: null,
        point_count: 0,
        version: {
          distance_algorithm: "haversine-segments-v2",
          elevation_algorithm: "noise-gate-vertical-accuracy-v2",
          elevation_source: "device",
          moving_time_algorithm: "segment-events-v1",
          simplification_algorithm: "none-v1",
          calculated_at: "2026-07-12T09:00:00.000Z",
          point_sequence: null,
        },
      },
      latest_sequence: null,
      terrain_tags: [],
      created_at: "2026-07-12T09:00:00.000Z",
      updated_at: "2026-07-12T09:00:00.000Z",
    },
    points: [],
    session: {
      hikeId,
      deviceSessionId: `session-${ownerId}`,
      segmentId: `segment-${ownerId}`,
      nextSequence: 0,
    },
    lastReceivedAt: null,
    lastLifecycleEventAt: "2026-07-12T09:00:00.000Z",
    recordingIntervalStartedAt: "2026-07-12T09:00:00.000Z",
    lastCurrentSegmentReceivedAt: null,
    sequenceGapHighWater: null,
    sequenceGapFingerprint: null,
    sequenceGapDetected: false,
  };
}

function activeResult(recording: RecoveredRecording) {
  return {
    kind: "active" as const,
    recording,
    taskRunning: true,
    interruptionRecovered: false,
  };
}

function Probe() {
  const context = useHike();
  mockOperationalUpdater = context.updateOperationalState;
  return (
    <>
      <Text testID="hydrating">{String(context.isRecorderHydrating)}</Text>
      <Text testID="owner">{context.recordingHike?.owner_id ?? "none"}</Text>
      <Text testID="hike">{context.recordingHike?.client_hike_id ?? "none"}</Text>
      <Text testID="lifecycle">{context.recordingState.lifecycle}</Text>
      <Text testID="completion">{context.recoveredCompletionId ?? "none"}</Text>
      <Text testID="storage">{context.recordingState.operational.storage}</Text>
      <Text testID="share">{context.recordingState.operational.share}</Text>
      <Pressable testID="pause" onPress={() => void context.pauseRecording()} />
      <Pressable testID="finish" onPress={() => void context.finishRecording()} />
      <Pressable testID="acknowledge" onPress={() => void context.acknowledgeCompletionReview("hike-a")} />
    </>
  );
}

function text(screen: ReturnType<typeof render>, testId: string): string {
  return String(screen.getByTestId(testId).props.children);
}

describe("HikeContext recovery ownership", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuthState = { isHydrating: false, user: { id: "owner-a", email: "a@example.com" } };
    mockLocationSubscriber = null;
    mockOperationalUpdater = null;
    mockGetHikeSnapshot.mockResolvedValue(null);
    mockPruneAbandonedDrafts.mockResolvedValue(undefined);
    mockPauseDurableRecording.mockResolvedValue("applied");
    mockResumeDurableRecording.mockResolvedValue("applied");
    mockFinishDurableRecording.mockResolvedValue({ hikeId: "hike-a" });
    mockAcknowledgePendingCompletionReview.mockResolvedValue({ status: "acknowledged" });
  });

  it("acknowledges only the current owner's durable completion pointer", async () => {
    mockRecoverDurableRecording.mockResolvedValueOnce({ kind: "completed", hikeId: "hike-a" });
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "completion")).toBe("hike-a"));

    fireEvent.press(screen.getByTestId("acknowledge"));

    await waitFor(() => expect(text(screen, "completion")).toBe("none"));
    expect(mockAcknowledgePendingCompletionReview).toHaveBeenCalledWith("hike-a", "owner-a");
  });

  it("preserves a newer owner-matching review pointer when an older screen closes", async () => {
    mockRecoverDurableRecording.mockResolvedValueOnce({ kind: "completed", hikeId: "hike-a" });
    mockAcknowledgePendingCompletionReview.mockResolvedValueOnce({
      status: "superseded",
      hikeId: "hike-newer",
    });
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "completion")).toBe("hike-a"));

    fireEvent.press(screen.getByTestId("acknowledge"));

    await waitFor(() => expect(text(screen, "completion")).toBe("hike-newer"));
  });

  it("does not project the prior owner's completion when new-owner recovery fails", async () => {
    mockRecoverDurableRecording.mockResolvedValueOnce({ kind: "completed", hikeId: "hike-a" });
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "completion")).toBe("hike-a"));

    mockRecoverDurableRecording.mockRejectedValueOnce(new Error("owner-b recovery failed"));
    mockAuthState = { isHydrating: false, user: { id: "owner-b", email: "b@example.com" } };
    screen.rerender(<HikeProvider><Probe /></HikeProvider>);

    await waitFor(() => expect(text(screen, "hydrating")).toBe("false"));
    expect(text(screen, "completion")).toBe("none");
    expect(text(screen, "owner")).toBe("none");
    expect(text(screen, "lifecycle")).toBe("draft");
  });

  it("queues a new owner and never publishes the prior owner's in-flight recovery", async () => {
    const ownerA = deferred<ReturnType<typeof activeResult>>();
    const ownerB = deferred<ReturnType<typeof activeResult>>();
    mockRecoverDurableRecording
      .mockImplementationOnce(() => ownerA.promise)
      .mockImplementationOnce(() => ownerB.promise);
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(mockRecoverDurableRecording).toHaveBeenCalledTimes(1));

    mockAuthState = { isHydrating: false, user: { id: "owner-b", email: "b@example.com" } };
    screen.rerender(<HikeProvider><Probe /></HikeProvider>);
    expect(text(screen, "owner")).toBe("none");
    expect(text(screen, "hydrating")).toBe("true");

    await act(async () => {
      ownerA.resolve(activeResult(recoveredRecording("owner-a", "hike-a")));
      await ownerA.promise;
    });
    await waitFor(() => expect(mockRecoverDurableRecording).toHaveBeenCalledTimes(2));
    expect(text(screen, "owner")).toBe("none");
    expect(text(screen, "hydrating")).toBe("true");

    await act(async () => {
      ownerB.resolve(activeResult(recoveredRecording("owner-b", "hike-b")));
      await ownerB.promise;
    });
    await waitFor(() => {
      expect(text(screen, "owner")).toBe("owner-b");
      expect(text(screen, "hike")).toBe("hike-b");
      expect(text(screen, "hydrating")).toBe("false");
    });
  });

  it("discards a delayed old-owner snapshot after the new owner is reconciled", async () => {
    mockRecoverDurableRecording.mockResolvedValueOnce(
      activeResult(recoveredRecording("owner-a", "hike-a"))
    );
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "hike")).toBe("hike-a"));

    const delayedSnapshot = deferred<RecoveredRecording>();
    mockGetHikeSnapshot.mockImplementationOnce(() => delayedSnapshot.promise);
    act(() => mockLocationSubscriber?.());

    mockRecoverDurableRecording.mockResolvedValueOnce(
      activeResult(recoveredRecording("owner-b", "hike-b"))
    );
    mockAuthState = { isHydrating: false, user: { id: "owner-b", email: "b@example.com" } };
    screen.rerender(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "hike")).toBe("hike-b"));

    await act(async () => {
      delayedSnapshot.resolve(recoveredRecording("owner-a", "hike-a"));
      await delayedSnapshot.promise;
    });

    expect(text(screen, "owner")).toBe("owner-b");
    expect(text(screen, "hike")).toBe("hike-b");
    expect(text(screen, "lifecycle")).toBe("recording");
  });

  it("drains an owner reconciliation queued behind a lifecycle command", async () => {
    mockRecoverDurableRecording.mockResolvedValueOnce(
      activeResult(recoveredRecording("owner-a", "hike-a"))
    );
    const paused = deferred<"applied">();
    mockPauseDurableRecording.mockImplementationOnce(() => paused.promise);
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "hike")).toBe("hike-a"));

    fireEvent.press(screen.getByTestId("pause"));
    await waitFor(() => expect(mockPauseDurableRecording).toHaveBeenCalledTimes(1));

    mockRecoverDurableRecording.mockResolvedValueOnce(
      activeResult(recoveredRecording("owner-b", "hike-b"))
    );
    mockAuthState = { isHydrating: false, user: { id: "owner-b", email: "b@example.com" } };
    screen.rerender(<HikeProvider><Probe /></HikeProvider>);
    expect(mockRecoverDurableRecording).toHaveBeenCalledTimes(1);
    expect(text(screen, "owner")).toBe("none");

    await act(async () => {
      paused.resolve("applied");
      await paused.promise;
    });

    await waitFor(() => {
      expect(mockRecoverDurableRecording).toHaveBeenCalledTimes(2);
      expect(text(screen, "hike")).toBe("hike-b");
      expect(text(screen, "hydrating")).toBe("false");
    });
  });

  it("does not publish old-owner finish state when auth changes during its snapshot refresh", async () => {
    mockRecoverDurableRecording.mockResolvedValueOnce(
      activeResult(recoveredRecording("owner-a", "hike-a"))
    );
    const delayedSnapshot = deferred<RecoveredRecording>();
    mockGetHikeSnapshot.mockImplementationOnce(() => delayedSnapshot.promise);
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "hike")).toBe("hike-a"));
    const ownerAOperationalUpdater = mockOperationalUpdater;

    fireEvent.press(screen.getByTestId("finish"));
    await waitFor(() => expect(mockGetHikeSnapshot).toHaveBeenCalledWith("hike-a"));

    mockRecoverDurableRecording.mockResolvedValueOnce({ kind: "none" });
    mockAuthState = { isHydrating: false, user: { id: "owner-b", email: "b@example.com" } };
    screen.rerender(<HikeProvider><Probe /></HikeProvider>);
    expect(text(screen, "owner")).toBe("none");
    expect(text(screen, "hydrating")).toBe("true");

    await act(async () => {
      delayedSnapshot.resolve(recoveredRecording("owner-a", "hike-a"));
      await delayedSnapshot.promise;
    });

    await waitFor(() => {
      expect(mockRecoverDurableRecording).toHaveBeenCalledTimes(2);
      expect(text(screen, "hydrating")).toBe("false");
    });
    expect(text(screen, "owner")).toBe("none");
    expect(text(screen, "completion")).toBe("none");
    expect(text(screen, "lifecycle")).toBe("draft");
    expect(text(screen, "storage")).toBe("healthy");
    expect(text(screen, "share")).toBe("disabled");
    act(() => ownerAOperationalUpdater?.({ share: "active" }));
    expect(text(screen, "share")).toBe("disabled");
  });
});
