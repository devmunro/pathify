import React from "react";
import { Pressable, Text } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";

import { HikeProvider, useHike } from "@/context/HikeContext";
import type { BackgroundLocationOperationalEvent } from "@/platform/location/backgroundLocation";
import type { RecordingOperationalState } from "@/types/recordingState";
import {
  LOW_STORAGE_RECOVERY_BYTES,
  LOW_STORAGE_WARNING_BYTES,
} from "@/utils/recording/storageCapacity";
import {
  LifecycleTransitionConflictError,
  PendingCompletionReviewConflictError,
  RejectedInitialLocationError,
  type RecoveredRecording,
} from "@/utils/database/recordingRepository";

let mockAuthState: { isHydrating: boolean; user: { id: string; email: string } | null };
let mockLocationOperationalSubscriber: ((event: BackgroundLocationOperationalEvent) => void) | null = null;
let mockOperationalUpdater: ((update: Partial<RecordingOperationalState>) => void) | null = null;
const mockRecoverDurableRecording = jest.fn();
const mockStartDurableRecording = jest.fn();
const mockPauseDurableRecording = jest.fn();
const mockResumeDurableRecording = jest.fn();
const mockFinishDurableRecording = jest.fn();
const mockGetHikeSnapshot = jest.fn();
const mockAcknowledgePendingCompletionReview = jest.fn();
const mockPruneAbandonedDrafts = jest.fn().mockResolvedValue(undefined);
const mockRequestTrackingPermission = jest.fn();
const mockGetCurrentCoordinate = jest.fn();
const mockNotificationAsync = jest.fn().mockResolvedValue(undefined);
const mockImpactAsync = jest.fn().mockResolvedValue(undefined);
const mockGetAvailableBytes = jest.fn();

jest.mock("expo-haptics", () => ({
  notificationAsync: (...args: unknown[]) => mockNotificationAsync(...args),
  impactAsync: (...args: unknown[]) => mockImpactAsync(...args),
  NotificationFeedbackType: { Error: "error", Success: "success" },
  ImpactFeedbackStyle: { Medium: "medium" },
}));

jest.mock("@/context/AuthContext", () => ({
  useAuth: () => mockAuthState,
}));

jest.mock("@/platform/location/backgroundLocation", () => ({
  backgroundLocation: {
    requestTrackingPermission: (...args: unknown[]) => mockRequestTrackingPermission(...args),
    getCurrentCoordinate: (...args: unknown[]) => mockGetCurrentCoordinate(...args),
    subscribe: jest.fn(() => ({ remove: jest.fn() })),
    subscribeOperational: jest.fn((subscriber: (event: BackgroundLocationOperationalEvent) => void) => {
      mockLocationOperationalSubscriber = subscriber;
      return { remove: jest.fn() };
    }),
  },
}));

jest.mock("@/platform/storage/deviceStorage", () => ({
  deviceStorage: {
    getAvailableBytes: (...args: unknown[]) => mockGetAvailableBytes(...args),
  },
}));

jest.mock("@/utils/database", () => ({
  initializeLocalDatabase: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("@/utils/database/recordingDatabase", () => ({
  getRecordingRepository: jest.fn(async () => ({
    getHikeSnapshot: mockGetHikeSnapshot,
    getOwnedHikeSnapshot: mockGetHikeSnapshot,
    acknowledgePendingCompletionReview: mockAcknowledgePendingCompletionReview,
    pruneAbandonedDrafts: mockPruneAbandonedDrafts,
  })),
}));

jest.mock("@/utils/recording/recordingRecoveryCoordinator", () => {
  class MockRecordingRecoveryStateConflictError extends Error {}
  class MockRecordingRecoveryCoordinatorError extends Error {
    stage: string;
    primaryError: unknown;
    fallbackRecording: unknown;
    compensationError: unknown;
    compensationFailed: boolean;
    primarySource: "native" | "durable";
    compensationSource?: "native" | "durable";
    constructor(
      mockStage = "load_checkpoint",
      mockPrimaryError: unknown = new Error("recovery failure"),
      mockFallbackRecording: unknown = undefined,
      mockCompensationError: unknown = undefined,
      mockPrimarySource: "native" | "durable" = [
        "query_task", "stop_orphan_task", "stop_paused_task", "restart_task",
      ].includes(mockStage) ? "native" : "durable",
      mockCompensationSource?: "native" | "durable"
    ) {
      super("recovery failure");
      this.stage = mockStage;
      this.primaryError = mockPrimaryError;
      this.fallbackRecording = mockFallbackRecording;
      this.compensationError = mockCompensationError;
      this.compensationFailed = mockCompensationError !== undefined;
      this.primarySource = mockPrimarySource;
      this.compensationSource = mockCompensationSource;
    }
  }
  return {
    recoverDurableRecording: (...args: unknown[]) => mockRecoverDurableRecording(...args),
    RecordingRecoveryCoordinatorError: MockRecordingRecoveryCoordinatorError,
    RecordingRecoveryStateConflictError: MockRecordingRecoveryStateConflictError,
  };
});

jest.mock("@/utils/recording/pauseResumeCoordinator", () => {
  class MockPauseResumeCoordinatorError extends Error {
    constructor(
      public stage = "durable",
      public primaryError: unknown = new Error("coordinator failure"),
      public compensationFailed = false
    ) {
      super("coordinator failure");
    }
  }
  return {
    pauseDurableRecording: (...args: unknown[]) => mockPauseDurableRecording(...args),
    resumeDurableRecording: (...args: unknown[]) => mockResumeDurableRecording(...args),
    PauseResumeCoordinatorError: MockPauseResumeCoordinatorError,
  };
});

jest.mock("@/utils/recording/recordingLifecycleCoordinator", () => {
  class MockRecordingLifecycleCompensationConflictError extends Error {
    operation: "start" | "finish";
    constructor(mockOperation: "start" | "finish") {
      super("compensation conflict");
      this.operation = mockOperation;
    }
  }
  class MockRecordingLifecycleCoordinatorError extends Error {
    operation: "start" | "finish";
    stage: string;
    primaryError: unknown;
    compensationError: unknown;
    compensationStage?: "native_restore" | "durable_rollback";
    compensationFailed: boolean;
    constructor(
      mockOperation: "start" | "finish" = "finish",
      mockStage = "finalize_finish",
      mockPrimaryError: unknown = new Error("coordinator failure"),
      mockCompensationError: unknown = undefined,
      mockCompensationStage?: "native_restore" | "durable_rollback"
    ) {
      super("coordinator failure");
      this.operation = mockOperation;
      this.stage = mockStage;
      this.primaryError = mockPrimaryError;
      this.compensationError = mockCompensationError;
      this.compensationStage = mockCompensationStage;
      this.compensationFailed = mockCompensationError !== undefined;
    }
  }
  return {
    finishDurableRecording: (...args: unknown[]) => mockFinishDurableRecording(...args),
    startDurableRecording: (...args: unknown[]) => mockStartDurableRecording(...args),
    startFailureRetainsPreparedIntent: jest.fn().mockReturnValue(false),
    RecordingLifecycleCompensationConflictError: MockRecordingLifecycleCompensationConflictError,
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
      ownerId,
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
    hasInterruptionHistory: false,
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

function acceptedPoint(
  hikeId: string,
  receivedAt: string
): RecoveredRecording["points"][number] {
  return {
    schema_version: 1,
    id: `${hikeId}:session-owner-a:0`,
    hike_id: hikeId,
    device_session_id: "session-owner-a",
    segment_id: "segment-owner-a",
    sequence: 0,
    lat: 54,
    lng: -2,
    altitude: 100,
    observed_at: receivedAt,
    received_at: receivedAt,
    horizontal_accuracy_m: 3,
    vertical_accuracy_m: 5,
    speed_m_s: 1,
    heading_degrees: null,
    accepted: true,
    rejection_reason: null,
    processing_version: "gps-filter-v2",
  };
}

function Probe() {
  const context = useHike();
  mockOperationalUpdater = context.updateOperationalState;
  return (
    <>
      <Text testID="hydrating">{String(context.isRecorderHydrating)}</Text>
      <Text testID="recovery-issue">{context.recorderRecoveryIssue ?? "none"}</Text>
      <Text testID="owner">{context.recordingHike?.owner_id ?? "none"}</Text>
      <Text testID="hike">{context.recordingHike?.client_hike_id ?? "none"}</Text>
      <Text testID="lifecycle">{context.recordingState.lifecycle}</Text>
      <Text testID="completion">{context.recoveredCompletionId ?? "none"}</Text>
      <Text testID="storage">{context.recordingState.operational.storage}</Text>
      <Text testID="gps">{context.recordingState.operational.gps}</Text>
      <Text testID="gps-received">{context.gpsTelemetry.receivedAt ?? "none"}</Text>
      <Text testID="background">{context.gpsTelemetry.backgroundTracking}</Text>
      <Text testID="interruption">{String(context.hasInterruptionNotice)}</Text>
      <Text testID="share">{context.recordingState.operational.share}</Text>
      <Pressable testID="pause" onPress={() => void context.pauseRecording()} />
      <Pressable testID="resume" onPress={() => void context.resumeRecording()} />
      <Pressable testID="start" onPress={() => void context.startRecording()} />
      <Pressable
        testID="project-position-failure"
        onPress={() => context.reportStartPreflightFailure("unavailable")}
      />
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
    mockRecoverDurableRecording.mockReset();
    mockStartDurableRecording.mockReset();
    mockPauseDurableRecording.mockReset();
    mockResumeDurableRecording.mockReset();
    mockFinishDurableRecording.mockReset();
    mockGetHikeSnapshot.mockReset();
    mockAcknowledgePendingCompletionReview.mockReset();
    mockPruneAbandonedDrafts.mockReset();
    mockRequestTrackingPermission.mockReset();
    mockGetCurrentCoordinate.mockReset();
    mockNotificationAsync.mockReset();
    mockImpactAsync.mockReset();
    mockGetAvailableBytes.mockReset();
    mockAuthState = { isHydrating: false, user: { id: "owner-a", email: "a@example.com" } };
    mockLocationOperationalSubscriber = null;
    mockOperationalUpdater = null;
    mockGetHikeSnapshot.mockResolvedValue(null);
    mockNotificationAsync.mockResolvedValue(undefined);
    mockImpactAsync.mockResolvedValue(undefined);
    mockGetAvailableBytes.mockReturnValue(LOW_STORAGE_RECOVERY_BYTES);
    mockPruneAbandonedDrafts.mockResolvedValue(undefined);
    mockPauseDurableRecording.mockResolvedValue("applied");
    mockResumeDurableRecording.mockResolvedValue("applied");
    mockStartDurableRecording.mockResolvedValue({ hikeId: "hike-new" });
    mockFinishDurableRecording.mockResolvedValue({ hikeId: "hike-a" });
    mockRequestTrackingPermission.mockResolvedValue({
      foregroundGranted: true,
      backgroundGranted: true,
      servicesEnabled: true,
    });
    mockGetCurrentCoordinate.mockResolvedValue({
      latitude: 54,
      longitude: -2,
      altitude: 100,
      observedAt: "2026-07-12T09:00:00.000Z",
      receivedAt: "2026-07-12T09:00:00.100Z",
      horizontalAccuracyM: 3,
      verticalAccuracyM: 5,
      speedMps: 0,
      headingDegrees: null,
      providerTimestampRaw: null,
      normalizationError: null,
    });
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

  it("treats a recovery owner mismatch as a state conflict rather than storage loss", async () => {
    mockRecoverDurableRecording.mockResolvedValueOnce(
      activeResult(recoveredRecording("owner-b", "hike-b"))
    );

    const screen = render(<HikeProvider><Probe /></HikeProvider>);

    await waitFor(() => expect(text(screen, "hydrating")).toBe("false"));
    expect(text(screen, "owner")).toBe("none");
    expect(text(screen, "storage")).toBe("healthy");
    expect(text(screen, "recovery-issue")).toContain("could not safely reconcile");
  });

  it("does not report a typed recovery state conflict as a storage failure", async () => {
    const {
      RecordingRecoveryCoordinatorError,
      RecordingRecoveryStateConflictError,
    } = jest.requireMock("@/utils/recording/recordingRecoveryCoordinator") as {
      RecordingRecoveryCoordinatorError: new (
        stage: "mark_interrupted",
        primaryError: unknown,
        fallbackRecording: unknown,
        compensationError: undefined,
        primarySource: "durable"
      ) => Error;
      RecordingRecoveryStateConflictError: new () => Error;
    };
    mockRecoverDurableRecording.mockRejectedValueOnce(new RecordingRecoveryCoordinatorError(
      "mark_interrupted",
      new RecordingRecoveryStateConflictError(),
      recoveredRecording("owner-a", "hike-a"),
      undefined,
      "durable"
    ));

    const screen = render(<HikeProvider><Probe /></HikeProvider>);

    await waitFor(() => expect(text(screen, "hydrating")).toBe("false"));
    expect(text(screen, "hike")).toBe("hike-a");
    expect(text(screen, "storage")).toBe("healthy");
  });

  it("surfaces and blocks restart after a recovery conflict has no safe fallback", async () => {
    const {
      RecordingRecoveryCoordinatorError,
      RecordingRecoveryStateConflictError,
    } = jest.requireMock("@/utils/recording/recordingRecoveryCoordinator") as {
      RecordingRecoveryCoordinatorError: new (
        stage: "mark_interrupted",
        primaryError: unknown,
        fallbackRecording: undefined,
        compensationError: undefined,
        primarySource: "durable"
      ) => Error;
      RecordingRecoveryStateConflictError: new () => Error;
    };
    mockRecoverDurableRecording.mockRejectedValueOnce(new RecordingRecoveryCoordinatorError(
      "mark_interrupted",
      new RecordingRecoveryStateConflictError(),
      undefined,
      undefined,
      "durable"
    ));
    const screen = render(<HikeProvider><Probe /></HikeProvider>);

    await waitFor(() => expect(text(screen, "hydrating")).toBe("false"));
    expect(text(screen, "lifecycle")).toBe("draft");
    expect(text(screen, "storage")).toBe("healthy");
    expect(text(screen, "recovery-issue")).toContain("could not safely reconcile");

    fireEvent.press(screen.getByTestId("start"));
    expect(mockRequestTrackingPermission).not.toHaveBeenCalled();
  });

  it("reports an actual durable recovery write failure as a storage failure", async () => {
    const { RecordingRecoveryCoordinatorError } = jest.requireMock(
      "@/utils/recording/recordingRecoveryCoordinator"
    ) as {
      RecordingRecoveryCoordinatorError: new (
        stage: "mark_interrupted",
        primaryError: unknown,
        fallbackRecording: unknown,
        compensationError: undefined,
        primarySource: "durable"
      ) => Error;
    };
    mockRecoverDurableRecording.mockRejectedValueOnce(new RecordingRecoveryCoordinatorError(
      "mark_interrupted",
      new Error("SQLite write failed"),
      recoveredRecording("owner-a", "hike-a"),
      undefined,
      "durable"
    ));

    const screen = render(<HikeProvider><Probe /></HikeProvider>);

    await waitFor(() => expect(text(screen, "hydrating")).toBe("false"));
    expect(text(screen, "hike")).toBe("hike-a");
    expect(text(screen, "storage")).toBe("write_failed");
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
    act(() => mockLocationOperationalSubscriber?.({
      type: "batch_persisted",
      hikeId: "hike-a",
      deviceSessionId: "session-owner-a",
      acceptedCount: 1,
    }));
    await waitFor(() => expect(mockGetHikeSnapshot).toHaveBeenCalledTimes(1));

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
    await waitFor(() => expect(mockGetHikeSnapshot).toHaveBeenCalledWith("hike-a", "owner-a"));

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

  it("projects GPS freshness from the last accepted point rather than a newer rejected observation", async () => {
    const dateNow = jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-07-12T09:00:30.000Z"));
    const recording = recoveredRecording("owner-a", "hike-a");
    recording.points = [
      {
        schema_version: 1,
        id: "accepted",
        hike_id: "hike-a",
        device_session_id: "session-owner-a",
        sequence: 0,
        segment_id: "segment-owner-a",
        lat: 54,
        lng: -2,
        altitude: 100,
        observed_at: "2026-07-12T09:00:00.000Z",
        received_at: "2026-07-12T09:00:00.000Z",
        horizontal_accuracy_m: 8,
        vertical_accuracy_m: 5,
        speed_m_s: 1,
        heading_degrees: null,
        accepted: true,
        rejection_reason: null,
        processing_version: "gps-filter-v2",
      },
      {
        schema_version: 1,
        id: "rejected",
        hike_id: "hike-a",
        device_session_id: "session-owner-a",
        sequence: 1,
        segment_id: "segment-owner-a",
        lat: 54.01,
        lng: -2.01,
        altitude: 100,
        observed_at: "2026-07-12T09:00:29.000Z",
        received_at: "2026-07-12T09:00:29.000Z",
        horizontal_accuracy_m: 150,
        vertical_accuracy_m: 5,
        speed_m_s: 1,
        heading_degrees: null,
        accepted: false,
        rejection_reason: "poor_horizontal_accuracy",
        processing_version: "gps-filter-v2",
      },
    ];
    mockRecoverDurableRecording.mockResolvedValueOnce(activeResult(recording));

    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "hydrating")).toBe("false"));

    expect(text(screen, "gps-received")).toBe("2026-07-12T09:00:00.000Z");
    expect(text(screen, "gps")).toBe("degraded");
    dateNow.mockRestore();
  });

  it("keeps a recovered interruption visible after a later good GPS signal", async () => {
    const recording = recoveredRecording("owner-a", "hike-a");
    recording.hasInterruptionHistory = true;
    mockRecoverDurableRecording.mockResolvedValueOnce({
      ...activeResult(recording),
      interruptionRecovered: false,
    });
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "interruption")).toBe("true"));

    act(() => mockOperationalUpdater?.({ gps: "good" }));

    expect(text(screen, "interruption")).toBe("true");
  });

  it("projects coordinate-free headless storage failure and later persistence health", async () => {
    const recording = recoveredRecording("owner-a", "hike-a");
    mockRecoverDurableRecording.mockResolvedValueOnce(activeResult(recording));
    mockGetHikeSnapshot.mockResolvedValue(recording);
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "storage")).toBe("healthy"));

    await act(async () => {
      mockLocationOperationalSubscriber?.({
        type: "storage_write_failed",
        hikeId: "other-hike",
        deviceSessionId: "other-session",
      });
    });
    expect(text(screen, "storage")).toBe("healthy");

    await act(async () => {
      mockLocationOperationalSubscriber?.({
        type: "storage_write_failed",
        hikeId: "hike-a",
        deviceSessionId: "session-owner-a",
      });
    });
    expect(text(screen, "storage")).toBe("write_failed");
    expect(mockNotificationAsync).toHaveBeenCalledTimes(1);
    expect(mockNotificationAsync).toHaveBeenLastCalledWith("error");

    act(() => mockLocationOperationalSubscriber?.({
      type: "storage_write_failed",
      hikeId: "hike-a",
      deviceSessionId: "session-owner-a",
    }));
    expect(mockNotificationAsync).toHaveBeenCalledTimes(1);

    await act(async () => {
      mockLocationOperationalSubscriber?.({
        type: "batch_persisted",
        hikeId: "hike-a",
        deviceSessionId: "session-owner-a",
        acceptedCount: 0,
      });
    });
    await waitFor(() => expect(text(screen, "storage")).toBe("healthy"));

    act(() => mockLocationOperationalSubscriber?.({
      type: "storage_write_failed",
      hikeId: null,
      deviceSessionId: null,
    }));
    expect(text(screen, "storage")).toBe("write_failed");
    expect(mockNotificationAsync).toHaveBeenCalledTimes(2);
    expect(mockNotificationAsync).toHaveBeenLastCalledWith("error");
  });

  it("projects low device capacity and does not erase it after a successful batch", async () => {
    const recording = recoveredRecording("owner-a", "hike-a");
    mockGetAvailableBytes.mockReturnValue(LOW_STORAGE_WARNING_BYTES - 1);
    mockRecoverDurableRecording.mockResolvedValueOnce(activeResult(recording));
    mockGetHikeSnapshot.mockResolvedValue(recording);

    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "storage")).toBe("low_space"));

    act(() => mockLocationOperationalSubscriber?.({
      type: "batch_persisted",
      hikeId: "hike-a",
      deviceSessionId: "session-owner-a",
      acceptedCount: 1,
    }));

    await waitFor(() => expect(text(screen, "storage")).toBe("low_space"));
  });

  it("refreshes capacity before start and clears low-space only at the recovery boundary", async () => {
    mockGetAvailableBytes.mockReturnValue(LOW_STORAGE_WARNING_BYTES - 1);
    mockRecoverDurableRecording.mockResolvedValueOnce({ kind: "none" });
    mockGetHikeSnapshot.mockResolvedValueOnce(recoveredRecording("owner-a", "hike-new"));
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "storage")).toBe("low_space"));

    mockGetAvailableBytes.mockReturnValue(LOW_STORAGE_RECOVERY_BYTES);
    fireEvent.press(screen.getByTestId("start"));

    await waitFor(() => {
      expect(text(screen, "lifecycle")).toBe("recording");
      expect(text(screen, "storage")).toBe("healthy");
    });
  });

  it("does not mislabel missing authentication as unavailable storage", async () => {
    mockAuthState = { isHydrating: false, user: null };
    mockRecoverDurableRecording.mockResolvedValueOnce({ kind: "none" });
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "storage")).toBe("healthy"));

    fireEvent.press(screen.getByTestId("start"));

    await waitFor(() => expect(text(screen, "lifecycle")).toBe("start_failed"));
    expect(text(screen, "storage")).toBe("healthy");
  });

  it("keeps resumed GPS acquiring until a newly accepted persisted batch", async () => {
    const dateNow = jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-07-12T09:00:10.000Z"));
    const paused = recoveredRecording("owner-a", "hike-a");
    paused.hike.lifecycle = "paused";
    const resumed = recoveredRecording("owner-a", "hike-a");
    mockRecoverDurableRecording.mockResolvedValueOnce(activeResult(paused));
    mockGetHikeSnapshot.mockResolvedValue(resumed);
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "lifecycle")).toBe("paused"));

    fireEvent.press(screen.getByTestId("resume"));

    await waitFor(() => expect(text(screen, "lifecycle")).toBe("recording"));
    expect(text(screen, "gps")).toBe("acquiring");
    dateNow.mockRestore();
  });

  it("does not call a durable pause conflict a storage failure when native compensation fails", async () => {
    const { PauseResumeCoordinatorError } = jest.requireMock(
      "@/utils/recording/pauseResumeCoordinator"
    ) as {
      PauseResumeCoordinatorError: new (
        stage: "durable",
        primaryError: unknown,
        compensationFailed: boolean
      ) => Error;
    };
    mockRecoverDurableRecording
      .mockResolvedValueOnce(activeResult(recoveredRecording("owner-a", "hike-a")))
      .mockResolvedValueOnce(activeResult(recoveredRecording("owner-a", "hike-a")));
    mockPauseDurableRecording.mockRejectedValueOnce(new PauseResumeCoordinatorError(
      "durable",
      new LifecycleTransitionConflictError("recording", "paused"),
      true
    ));
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "hike")).toBe("hike-a"));

    fireEvent.press(screen.getByTestId("pause"));

    await waitFor(() => expect(mockRecoverDurableRecording).toHaveBeenCalledTimes(2));
    expect(text(screen, "lifecycle")).toBe("recording");
    expect(text(screen, "storage")).toBe("healthy");
  });

  it("reconciles a stale paused projection after a durable resume conflict", async () => {
    const { PauseResumeCoordinatorError } = jest.requireMock(
      "@/utils/recording/pauseResumeCoordinator"
    ) as {
      PauseResumeCoordinatorError: new (
        stage: "durable",
        primaryError: unknown,
        compensationFailed: boolean
      ) => Error;
    };
    const paused = recoveredRecording("owner-a", "hike-a");
    paused.hike.lifecycle = "paused";
    mockRecoverDurableRecording
      .mockResolvedValueOnce(activeResult(paused))
      .mockResolvedValueOnce(activeResult(recoveredRecording("owner-a", "hike-a")));
    mockResumeDurableRecording.mockRejectedValueOnce(new PauseResumeCoordinatorError(
      "durable",
      new LifecycleTransitionConflictError("paused", "recording"),
      false
    ));
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "lifecycle")).toBe("paused"));

    fireEvent.press(screen.getByTestId("resume"));

    await waitFor(() => expect(mockRecoverDurableRecording).toHaveBeenCalledTimes(2));
    expect(text(screen, "lifecycle")).toBe("recording");
    expect(text(screen, "storage")).toBe("healthy");
  });

  it("ignores a location task failure while paused", async () => {
    const paused = recoveredRecording("owner-a", "hike-a");
    paused.hike.lifecycle = "paused";
    mockRecoverDurableRecording.mockResolvedValueOnce(activeResult(paused));
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "lifecycle")).toBe("paused"));

    act(() => mockLocationOperationalSubscriber?.({ type: "location_task_failed" }));

    expect(text(screen, "gps")).toBe("unknown");
  });

  it("publishes recorder permission denial through canonical start-failed state", async () => {
    mockRecoverDurableRecording.mockResolvedValueOnce({ kind: "none" });
    mockRequestTrackingPermission.mockResolvedValueOnce({
      foregroundGranted: false,
      backgroundGranted: false,
      servicesEnabled: false,
    });
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "hydrating")).toBe("false"));

    fireEvent.press(screen.getByTestId("start"));

    await waitFor(() => expect(text(screen, "lifecycle")).toBe("start_failed"));
    expect(text(screen, "gps")).toBe("permission_denied");
    expect(text(screen, "storage")).toBe("healthy");
  });

  it("projects a guided-map position failure through canonical start-failed state", async () => {
    mockRecoverDurableRecording.mockResolvedValueOnce({ kind: "none" });
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "hydrating")).toBe("false"));

    fireEvent.press(screen.getByTestId("project-position-failure"));

    expect(text(screen, "lifecycle")).toBe("start_failed");
    expect(text(screen, "gps")).toBe("unavailable");
    expect(mockStartDurableRecording).not.toHaveBeenCalled();
  });

  it("retains foreground-only capability after a successful start", async () => {
    const started = recoveredRecording("owner-a", "hike-new");
    started.points = [acceptedPoint("hike-new", "2026-07-12T09:00:00.100Z")];
    mockRecoverDurableRecording.mockResolvedValueOnce({ kind: "none" });
    mockRequestTrackingPermission.mockResolvedValueOnce({
      foregroundGranted: true,
      backgroundGranted: false,
      servicesEnabled: true,
    });
    mockGetHikeSnapshot.mockResolvedValueOnce(started);
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "hydrating")).toBe("false"));

    fireEvent.press(screen.getByTestId("start"));

    await waitFor(() => expect(text(screen, "hike")).toBe("hike-new"));
    expect(text(screen, "lifecycle")).toBe("recording");
    expect(text(screen, "background")).toBe("foreground_only");
  });

  it("classifies a rejected initial fix as GPS degradation rather than storage failure", async () => {
    const { RecordingLifecycleCoordinatorError } = jest.requireMock(
      "@/utils/recording/recordingLifecycleCoordinator"
    ) as {
      RecordingLifecycleCoordinatorError: new (
        operation: "start",
        stage: "prepare",
        primaryError: unknown
      ) => Error;
    };
    mockRecoverDurableRecording.mockResolvedValueOnce({ kind: "none" });
    mockStartDurableRecording.mockRejectedValueOnce(new RecordingLifecycleCoordinatorError(
      "start",
      "prepare",
      new RejectedInitialLocationError("poor_horizontal_accuracy")
    ));
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "hydrating")).toBe("false"));

    fireEvent.press(screen.getByTestId("start"));

    await waitFor(() => expect(text(screen, "lifecycle")).toBe("start_failed"));
    expect(text(screen, "gps")).toBe("degraded");
    expect(text(screen, "storage")).toBe("healthy");
  });

  it("binds an unresolved start storage failure to the next same-owner recovered hike", async () => {
    const { RecordingLifecycleCoordinatorError } = jest.requireMock(
      "@/utils/recording/recordingLifecycleCoordinator"
    ) as {
      RecordingLifecycleCoordinatorError: new (
        operation: "start",
        stage: "confirm_start",
        primaryError: unknown,
        compensationError?: unknown,
        compensationStage?: "native_restore" | "durable_rollback"
      ) => Error & {
        compensationFailed: boolean;
        compensationStage?: "native_restore" | "durable_rollback";
      };
    };
    const { RecordingRecoveryCoordinatorError } = jest.requireMock(
      "@/utils/recording/recordingRecoveryCoordinator"
    ) as {
      RecordingRecoveryCoordinatorError: new (stage: "query_task") => Error;
    };
    const startError = new RecordingLifecycleCoordinatorError(
      "start",
      "confirm_start",
      new Error("database write failed"),
      new Error("fail-start failed"),
      "durable_rollback"
    );
    mockRecoverDurableRecording.mockResolvedValueOnce({ kind: "none" });
    mockStartDurableRecording.mockRejectedValueOnce(startError);
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "hydrating")).toBe("false"));

    fireEvent.press(screen.getByTestId("start"));
    await waitFor(() => expect(text(screen, "storage")).toBe("write_failed"));

    mockRecoverDurableRecording.mockRejectedValueOnce(
      new RecordingRecoveryCoordinatorError("query_task")
    );
    mockAuthState = { ...mockAuthState, isHydrating: true };
    screen.rerender(<HikeProvider><Probe /></HikeProvider>);
    mockAuthState = { ...mockAuthState, isHydrating: false };
    screen.rerender(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "hydrating")).toBe("false"));
    expect(text(screen, "storage")).toBe("write_failed");

    const prepared = recoveredRecording("owner-a", "hike-prepared");
    mockRecoverDurableRecording.mockResolvedValueOnce(activeResult(prepared));
    mockAuthState = { ...mockAuthState, isHydrating: true };
    screen.rerender(<HikeProvider><Probe /></HikeProvider>);
    mockAuthState = { ...mockAuthState, isHydrating: false };
    screen.rerender(<HikeProvider><Probe /></HikeProvider>);

    await waitFor(() => expect(text(screen, "hike")).toBe("hike-prepared"));
    expect(text(screen, "storage")).toBe("write_failed");
  });

  it("hides a stale start projection and reconciles a domain compensation conflict", async () => {
    const {
      RecordingLifecycleCompensationConflictError,
      RecordingLifecycleCoordinatorError,
    } = jest.requireMock("@/utils/recording/recordingLifecycleCoordinator") as {
      RecordingLifecycleCompensationConflictError: new (operation: "start") => Error;
      RecordingLifecycleCoordinatorError: new (
        operation: "start",
        stage: "confirm_start",
        primaryError: unknown,
        compensationError: unknown,
        compensationStage: "durable_rollback"
      ) => Error;
    };
    mockRecoverDurableRecording
      .mockResolvedValueOnce({ kind: "none" })
      .mockResolvedValueOnce(activeResult(recoveredRecording("owner-a", "hike-recovered")));
    mockStartDurableRecording.mockRejectedValueOnce(new RecordingLifecycleCoordinatorError(
      "start",
      "confirm_start",
      new LifecycleTransitionConflictError("preparing", "recording"),
      new RecordingLifecycleCompensationConflictError("start"),
      "durable_rollback"
    ));
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "hydrating")).toBe("false"));

    fireEvent.press(screen.getByTestId("start"));

    await waitFor(() => expect(mockRecoverDurableRecording).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(text(screen, "hike")).toBe("hike-recovered"));
    expect(text(screen, "lifecycle")).toBe("recording");
    expect(text(screen, "storage")).toBe("healthy");
  });

  it("does not classify a finish domain conflict as a storage write failure", async () => {
    const { RecordingLifecycleCoordinatorError } = jest.requireMock(
      "@/utils/recording/recordingLifecycleCoordinator"
    ) as {
      RecordingLifecycleCoordinatorError: new (
        operation: "finish",
        stage: "finalize_finish",
        primaryError: unknown
      ) => Error;
    };
    mockRecoverDurableRecording
      .mockResolvedValueOnce(activeResult(recoveredRecording("owner-a", "hike-a")))
      .mockResolvedValueOnce(activeResult(recoveredRecording("owner-a", "hike-a")));
    mockFinishDurableRecording.mockRejectedValueOnce(new RecordingLifecycleCoordinatorError(
      "finish",
      "finalize_finish",
      new PendingCompletionReviewConflictError("review pointer belongs to another hike")
    ));
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "hike")).toBe("hike-a"));

    fireEvent.press(screen.getByTestId("finish"));

    await waitFor(() => expect(mockRecoverDurableRecording).toHaveBeenCalledTimes(2));
    expect(text(screen, "lifecycle")).toBe("recording");
    expect(text(screen, "storage")).toBe("healthy");
  });

  it("keeps storage healthy when a domain conflict is followed by native restoration failure", async () => {
    const { RecordingLifecycleCoordinatorError } = jest.requireMock(
      "@/utils/recording/recordingLifecycleCoordinator"
    ) as {
      RecordingLifecycleCoordinatorError: new (
        operation: "finish",
        stage: "finalize_finish",
        primaryError: unknown,
        compensationError: unknown,
        compensationStage: "native_restore"
      ) => Error;
    };
    mockRecoverDurableRecording
      .mockResolvedValueOnce(activeResult(recoveredRecording("owner-a", "hike-a")))
      .mockResolvedValueOnce(activeResult(recoveredRecording("owner-a", "hike-a")));
    mockFinishDurableRecording.mockRejectedValueOnce(new RecordingLifecycleCoordinatorError(
      "finish",
      "finalize_finish",
      new PendingCompletionReviewConflictError("review pointer belongs to another hike"),
      new Error("native task restoration failed"),
      "native_restore"
    ));
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "hike")).toBe("hike-a"));

    fireEvent.press(screen.getByTestId("finish"));

    await waitFor(() => expect(mockRecoverDurableRecording).toHaveBeenCalledTimes(2));
    expect(text(screen, "storage")).toBe("healthy");
    expect(text(screen, "gps")).toBe("unavailable");
  });

  it("reports only storage failure when a domain conflict is followed by durable rollback failure", async () => {
    const { RecordingLifecycleCoordinatorError } = jest.requireMock(
      "@/utils/recording/recordingLifecycleCoordinator"
    ) as {
      RecordingLifecycleCoordinatorError: new (
        operation: "finish",
        stage: "finalize_finish",
        primaryError: unknown,
        compensationError: unknown,
        compensationStage: "durable_rollback"
      ) => Error;
    };
    mockRecoverDurableRecording
      .mockResolvedValueOnce(activeResult(recoveredRecording("owner-a", "hike-a")))
      .mockResolvedValueOnce(activeResult(recoveredRecording("owner-a", "hike-a")));
    mockFinishDurableRecording.mockRejectedValueOnce(new RecordingLifecycleCoordinatorError(
      "finish",
      "finalize_finish",
      new PendingCompletionReviewConflictError("review pointer belongs to another hike"),
      new Error("cancel write failed"),
      "durable_rollback"
    ));
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "hike")).toBe("hike-a"));
    const gpsBeforeFinish = text(screen, "gps");

    fireEvent.press(screen.getByTestId("finish"));

    await waitFor(() => expect(mockRecoverDurableRecording).toHaveBeenCalledTimes(2));
    expect(text(screen, "storage")).toBe("write_failed");
    expect(text(screen, "gps")).toBe(gpsBeforeFinish);
  });

  it("does not call a missing durable rollback operation a storage failure", async () => {
    const {
      RecordingLifecycleCompensationConflictError,
      RecordingLifecycleCoordinatorError,
    } = jest.requireMock("@/utils/recording/recordingLifecycleCoordinator") as {
      RecordingLifecycleCompensationConflictError: new (operation: "finish") => Error;
      RecordingLifecycleCoordinatorError: new (
        operation: "finish",
        stage: "finalize_finish",
        primaryError: unknown,
        compensationError: unknown,
        compensationStage: "durable_rollback"
      ) => Error;
    };
    mockRecoverDurableRecording
      .mockResolvedValueOnce(activeResult(recoveredRecording("owner-a", "hike-a")))
      .mockResolvedValueOnce({ kind: "completed", hikeId: "hike-a" });
    mockFinishDurableRecording.mockRejectedValueOnce(new RecordingLifecycleCoordinatorError(
      "finish",
      "finalize_finish",
      new PendingCompletionReviewConflictError("review pointer belongs to another hike"),
      new RecordingLifecycleCompensationConflictError("finish"),
      "durable_rollback"
    ));
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "hike")).toBe("hike-a"));
    fireEvent.press(screen.getByTestId("finish"));

    await waitFor(() => expect(mockRecoverDurableRecording).toHaveBeenCalledTimes(2));
    expect(text(screen, "storage")).toBe("healthy");
    expect(text(screen, "lifecycle")).toBe("completed_local");
    expect(text(screen, "completion")).toBe("hike-a");
  });

  it("does not carry a hike-scoped storage failure into a different owner projection", async () => {
    mockRecoverDurableRecording.mockResolvedValueOnce(
      activeResult(recoveredRecording("owner-a", "hike-a"))
    );
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "hike")).toBe("hike-a"));
    act(() => mockLocationOperationalSubscriber?.({
      type: "storage_write_failed",
      hikeId: "hike-a",
      deviceSessionId: "session-owner-a",
    }));
    expect(text(screen, "storage")).toBe("write_failed");

    mockRecoverDurableRecording.mockResolvedValueOnce(
      activeResult(recoveredRecording("owner-b", "hike-b"))
    );
    mockAuthState = { isHydrating: false, user: { id: "owner-b", email: "b@example.com" } };
    screen.rerender(<HikeProvider><Probe /></HikeProvider>);

    await waitFor(() => expect(text(screen, "hike")).toBe("hike-b"));
    expect(text(screen, "storage")).toBe("healthy");
  });

  it("resamples device capacity when a different owner is reconciled", async () => {
    mockRecoverDurableRecording.mockResolvedValueOnce(
      activeResult(recoveredRecording("owner-a", "hike-a"))
    );
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "hike")).toBe("hike-a"));
    expect(text(screen, "storage")).toBe("healthy");

    mockGetAvailableBytes.mockReturnValue(LOW_STORAGE_WARNING_BYTES - 1);
    mockRecoverDurableRecording.mockResolvedValueOnce(
      activeResult(recoveredRecording("owner-b", "hike-b"))
    );
    mockAuthState = { isHydrating: false, user: { id: "owner-b", email: "b@example.com" } };
    screen.rerender(<HikeProvider><Probe /></HikeProvider>);

    await waitFor(() => expect(text(screen, "hike")).toBe("hike-b"));
    expect(text(screen, "storage")).toBe("low_space");
  });

  it("preserves same-hike storage failure provenance across OS-only recovery without fallback", async () => {
    const { RecordingRecoveryCoordinatorError } = jest.requireMock(
      "@/utils/recording/recordingRecoveryCoordinator"
    ) as {
      RecordingRecoveryCoordinatorError: new (
        stage: "query_task",
        fallbackRecording?: unknown,
        compensationFailed?: boolean
      ) => Error;
    };
    const recording = recoveredRecording("owner-a", "hike-a");
    mockRecoverDurableRecording.mockResolvedValueOnce(activeResult(recording));
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "hike")).toBe("hike-a"));
    act(() => mockLocationOperationalSubscriber?.({
      type: "storage_write_failed",
      hikeId: "hike-a",
      deviceSessionId: "session-owner-a",
    }));
    expect(text(screen, "storage")).toBe("write_failed");

    mockRecoverDurableRecording.mockRejectedValueOnce(
      new RecordingRecoveryCoordinatorError("query_task")
    );
    mockAuthState = { ...mockAuthState, isHydrating: true };
    screen.rerender(<HikeProvider><Probe /></HikeProvider>);
    mockAuthState = { ...mockAuthState, isHydrating: false };
    screen.rerender(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "hydrating")).toBe("false"));
    expect(text(screen, "storage")).toBe("write_failed");

    mockRecoverDurableRecording.mockResolvedValueOnce(activeResult(recording));
    mockAuthState = { ...mockAuthState, isHydrating: true };
    screen.rerender(<HikeProvider><Probe /></HikeProvider>);
    mockAuthState = { ...mockAuthState, isHydrating: false };
    screen.rerender(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "hike")).toBe("hike-a"));
    expect(text(screen, "storage")).toBe("write_failed");

    mockGetHikeSnapshot.mockResolvedValueOnce(recording);
    act(() => mockLocationOperationalSubscriber?.({
      type: "batch_persisted",
      hikeId: "hike-a",
      deviceSessionId: "session-owner-a",
      acceptedCount: 0,
    }));
    await waitFor(() => expect(text(screen, "storage")).toBe("healthy"));
  });

  it("marks an active native task failure unavailable until an accepted batch succeeds", async () => {
    const dateNow = jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-07-12T09:00:10.000Z"));
    const recording = recoveredRecording("owner-a", "hike-a");
    recording.points = [acceptedPoint("hike-a", "2026-07-12T09:00:09.000Z")];
    const delayedPreFailureSnapshot = deferred<RecoveredRecording>();
    mockRecoverDurableRecording.mockResolvedValueOnce(activeResult(recording));
    mockGetHikeSnapshot
      .mockImplementationOnce(() => delayedPreFailureSnapshot.promise)
      .mockResolvedValueOnce(recording);
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "hydrating")).toBe("false"));

    act(() => mockLocationOperationalSubscriber?.({
      type: "batch_persisted",
      hikeId: "hike-a",
      deviceSessionId: "session-owner-a",
      acceptedCount: 1,
    }));
    await waitFor(() => expect(mockGetHikeSnapshot).toHaveBeenCalledTimes(1));
    act(() => mockLocationOperationalSubscriber?.({ type: "location_task_failed" }));
    expect(text(screen, "gps")).toBe("unavailable");

    await act(async () => {
      delayedPreFailureSnapshot.resolve(recording);
      await delayedPreFailureSnapshot.promise;
    });
    expect(text(screen, "gps")).toBe("unavailable");

    act(() => mockLocationOperationalSubscriber?.({
      type: "batch_persisted",
      hikeId: "hike-a",
      deviceSessionId: "session-owner-a",
      acceptedCount: 1,
    }));
    await waitFor(() => expect(text(screen, "gps")).toBe("good"));
    dateNow.mockRestore();
  });

  it("does not let a pre-pause batch refresh certify a later recording epoch", async () => {
    const dateNow = jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-07-12T09:00:10.000Z"));
    const recording = recoveredRecording("owner-a", "hike-a");
    const paused = recoveredRecording("owner-a", "hike-a");
    paused.hike.lifecycle = "paused";
    const resumed = recoveredRecording("owner-a", "hike-a");
    const staleBatchSnapshot = recoveredRecording("owner-a", "hike-a");
    staleBatchSnapshot.points = [acceptedPoint("hike-a", "2026-07-12T09:00:09.000Z")];
    const delayedSnapshot = deferred<RecoveredRecording>();
    mockRecoverDurableRecording.mockResolvedValueOnce(activeResult(recording));
    mockGetHikeSnapshot
      .mockImplementationOnce(() => delayedSnapshot.promise)
      .mockResolvedValueOnce(paused)
      .mockResolvedValueOnce(resumed);
    const screen = render(<HikeProvider><Probe /></HikeProvider>);
    await waitFor(() => expect(text(screen, "lifecycle")).toBe("recording"));

    act(() => mockLocationOperationalSubscriber?.({
      type: "batch_persisted",
      hikeId: "hike-a",
      deviceSessionId: "session-owner-a",
      acceptedCount: 1,
    }));
    await waitFor(() => expect(mockGetHikeSnapshot).toHaveBeenCalledTimes(1));
    fireEvent.press(screen.getByTestId("pause"));
    await waitFor(() => expect(text(screen, "lifecycle")).toBe("paused"));
    fireEvent.press(screen.getByTestId("resume"));
    await waitFor(() => expect(text(screen, "lifecycle")).toBe("recording"));
    expect(text(screen, "gps")).toBe("acquiring");

    await act(async () => {
      delayedSnapshot.resolve(staleBatchSnapshot);
      await delayedSnapshot.promise;
    });

    expect(text(screen, "gps")).toBe("acquiring");
    expect(text(screen, "gps-received")).toBe("none");
    dateNow.mockRestore();
  });
});
