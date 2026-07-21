import type { BackgroundLocationAdapter } from "@/platform/location/backgroundLocation";
import type {
  ConfirmRecordingStartInput,
  FinalizeRecordingFinishInput,
  PauseResumeTransitionInput,
  PauseResumeTransitionResult,
  RecordingRecoveryOptions,
  RecoveredRecording,
  SegmentTransitionInput,
} from "@/utils/database/recordingRepository";

type LocationTaskController = Pick<
  BackgroundLocationAdapter,
  "isBackgroundUpdatesRunning" | "startBackgroundUpdates" | "stopBackgroundUpdates"
>;

export type RecordingRecoveryRepository = {
  recoverActiveRecording(options: RecordingRecoveryOptions): Promise<RecoveredRecording | null>;
  getPendingCompletionReview(ownerId: string): Promise<string | null>;
  confirmPreparedStart(input: ConfirmRecordingStartInput): Promise<string>;
  failPreparedStart(hikeId: string, operationId: string, failedAt: string): Promise<boolean>;
  finalizeRecordingFinish(input: FinalizeRecordingFinishInput): Promise<string>;
  recordActiveSegmentTransition(event: SegmentTransitionInput): Promise<boolean>;
  recordPauseResumeTransition(event: PauseResumeTransitionInput): Promise<PauseResumeTransitionResult>;
};

type RecoveryIdPrefix = "session" | "segment" | "event";

export type RecordingRecoveryDependencies = {
  location: LocationTaskController;
  repository: RecordingRecoveryRepository;
  ownerId: string;
  createId(prefix: RecoveryIdPrefix): string;
  now(): string;
};

export type RecordingRecoveryResult =
  | { kind: "none" }
  | {
      kind: "active";
      recording: RecoveredRecording;
      taskRunning: boolean;
      interruptionRecovered: boolean;
    }
  | { kind: "completed"; hikeId: string }
  | { kind: "start_failed"; hikeId: string };

export type RecordingRecoveryFailureStage =
  | "load_checkpoint"
  | "query_task"
  | "stop_orphan_task"
  | "reconcile_start"
  | "reconcile_finish"
  | "stop_paused_task"
  | "mark_interrupted"
  | "restart_task"
  | "resume_durable";
export type RecordingRecoveryFailureSource = "native" | "durable";

function defaultFailureSource(stage: RecordingRecoveryFailureStage): RecordingRecoveryFailureSource {
  return ["query_task", "stop_orphan_task", "stop_paused_task", "restart_task"].includes(stage)
    ? "native"
    : "durable";
}

export class RecordingRecoveryCoordinatorError extends Error {
  constructor(
    public readonly stage: RecordingRecoveryFailureStage,
    public readonly primaryError: unknown,
    public readonly fallbackRecording?: RecoveredRecording,
    public readonly compensationError?: unknown,
    public readonly primarySource: RecordingRecoveryFailureSource = defaultFailureSource(stage),
    public readonly compensationSource?: RecordingRecoveryFailureSource
  ) {
    const compensation = compensationError !== undefined ? " Compensation also failed." : "";
    super(`Unable to reconcile the recorder at ${stage}.${compensation}`);
    this.name = "RecordingRecoveryCoordinatorError";
  }

  get compensationFailed(): boolean {
    return this.compensationError !== undefined;
  }
}

export class RecordingRecoveryStateConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RecordingRecoveryStateConflictError";
  }
}

async function requireTaskState(location: LocationTaskController, expectedRunning: boolean): Promise<void> {
  const running = await location.isBackgroundUpdatesRunning();
  if (running !== expectedRunning) {
    throw new Error(`Expected background task running=${expectedRunning}, received ${running}.`);
  }
}

async function stopAndVerify(location: LocationTaskController): Promise<void> {
  await location.stopBackgroundUpdates();
  await requireTaskState(location, false);
}

function interruptionBoundary(recording: RecoveredRecording, recoveredAt: string): string {
  const recoveredAtMs = Date.parse(recoveredAt);
  const startedAtMs = Date.parse(recording.hike.start_time);
  const intervalStartedAtMs = Date.parse(recording.recordingIntervalStartedAt ?? "");
  const validInterval = Number.isFinite(recoveredAtMs)
    && Number.isFinite(intervalStartedAtMs)
    && intervalStartedAtMs <= recoveredAtMs
    && (!Number.isFinite(startedAtMs) || intervalStartedAtMs >= startedAtMs);
  if (!validInterval) {
    throw new RecordingRecoveryStateConflictError(
      "Recovery has no valid durable start for the current recording interval."
    );
  }

  const currentSegmentReceiptMs = Date.parse(recording.lastCurrentSegmentReceivedAt ?? "");
  if (
    Number.isFinite(currentSegmentReceiptMs)
    && currentSegmentReceiptMs >= intervalStartedAtMs
    && currentSegmentReceiptMs <= recoveredAtMs
  ) return recording.lastCurrentSegmentReceivedAt!;
  return recording.recordingIntervalStartedAt!;
}

function requireActiveRecording(
  recording: RecoveredRecording | null,
  expectedLifecycle: "recording" | "paused" | "interrupted"
): RecoveredRecording {
  if (!recording || recording.hike.lifecycle !== expectedLifecycle) {
    throw new RecordingRecoveryStateConflictError(
      `Recovery expected ${expectedLifecycle}, but no matching durable hike was found.`
    );
  }
  return recording;
}

/**
 * Reconciles SQLite and the native task before React may publish an active
 * recorder. Stable pending-operation IDs are reused after process death.
 */
export async function recoverDurableRecording(
  dependencies: RecordingRecoveryDependencies
): Promise<RecordingRecoveryResult> {
  const recoveredAt = dependencies.now();
  const recoveryOptions: RecordingRecoveryOptions = {
    recoveredAt,
    fallbackDeviceSessionId: dependencies.createId("session"),
    fallbackSegmentId: dependencies.createId("segment"),
    ownerId: dependencies.ownerId,
  };
  const reload = () => dependencies.repository.recoverActiveRecording({
    ...recoveryOptions,
    recoveredAt: dependencies.now(),
  });

  let recording: RecoveredRecording | null;
  try {
    recording = await dependencies.repository.recoverActiveRecording(recoveryOptions);
  } catch (error) {
    throw new RecordingRecoveryCoordinatorError("load_checkpoint", error);
  }

  let taskRunning: boolean;
  try {
    taskRunning = await dependencies.location.isBackgroundUpdatesRunning();
  } catch (error) {
    const safeFallback = recording?.hike.lifecycle === "preparing" ? recording : undefined;
    throw new RecordingRecoveryCoordinatorError("query_task", error, safeFallback);
  }

  if (!recording) {
    if (taskRunning) {
      try {
        await stopAndVerify(dependencies.location);
      } catch (error) {
        throw new RecordingRecoveryCoordinatorError("stop_orphan_task", error);
      }
    }
    try {
      const pendingCompletionId = await dependencies.repository.getPendingCompletionReview(
        dependencies.ownerId
      );
      return pendingCompletionId
        ? { kind: "completed", hikeId: pendingCompletionId }
        : { kind: "none" };
    } catch (error) {
      throw new RecordingRecoveryCoordinatorError("load_checkpoint", error);
    }
  }

  const pending = recording.session.pendingOperation;
  if (pending?.type === "start") {
    if (!taskRunning) {
      try {
        const failed = await dependencies.repository.failPreparedStart(
          recording.hike.client_hike_id,
          pending.id,
          dependencies.now()
        );
        if (!failed) {
          throw new RecordingRecoveryStateConflictError(
            "Prepared start operation was unavailable during recovery."
          );
        }
        return { kind: "start_failed", hikeId: recording.hike.client_hike_id };
      } catch (error) {
        throw new RecordingRecoveryCoordinatorError("reconcile_start", error, recording);
      }
    }

    const confirmedAt = dependencies.now();
    try {
      await dependencies.repository.confirmPreparedStart({
        hikeId: recording.hike.client_hike_id,
        operationId: pending.id,
        occurredAt: confirmedAt,
        recordedAt: confirmedAt,
      });
    } catch (error) {
      try {
        await stopAndVerify(dependencies.location);
      } catch (compensationError) {
        throw new RecordingRecoveryCoordinatorError(
          "reconcile_start",
          error,
          recording,
          compensationError,
          "durable",
          "native"
        );
      }
      try {
        const failed = await dependencies.repository.failPreparedStart(
          recording.hike.client_hike_id,
          pending.id,
          dependencies.now()
        );
        if (!failed) {
          throw new RecordingRecoveryStateConflictError(
            "Prepared start operation was unavailable during recovery compensation."
          );
        }
      } catch (compensationError) {
        throw new RecordingRecoveryCoordinatorError(
          "reconcile_start",
          error,
          recording,
          compensationError,
          "durable",
          "durable"
        );
      }
      throw new RecordingRecoveryCoordinatorError(
        "reconcile_start",
        error,
        undefined,
        undefined,
        "durable"
      );
    }
    try {
      const confirmed = requireActiveRecording(await reload(), "recording");
      return { kind: "active", recording: confirmed, taskRunning: true, interruptionRecovered: false };
    } catch (error) {
      throw new RecordingRecoveryCoordinatorError("load_checkpoint", error);
    }
  }

  if (pending?.type === "finish") {
    try {
      if (taskRunning) await stopAndVerify(dependencies.location);
      else await requireTaskState(dependencies.location, false);
    } catch (error) {
      throw new RecordingRecoveryCoordinatorError(
        "reconcile_finish",
        error,
        undefined,
        undefined,
        "native"
      );
    }
    try {
      const hikeId = await dependencies.repository.finalizeRecordingFinish({
        hikeId: recording.hike.client_hike_id,
        operationId: pending.id,
        priorLifecycle: pending.priorLifecycle,
        occurredAt: pending.requestedAt,
        recordedAt: dependencies.now(),
      });
      return { kind: "completed", hikeId };
    } catch (error) {
      throw new RecordingRecoveryCoordinatorError(
        "reconcile_finish",
        error,
        undefined,
        undefined,
        "durable"
      );
    }
  }

  if (recording.hike.lifecycle === "preparing") {
    throw new RecordingRecoveryCoordinatorError(
      "load_checkpoint",
      new RecordingRecoveryStateConflictError("Preparing recovery has no pending start operation."),
      recording
    );
  }

  if (recording.hike.lifecycle === "paused") {
    if (taskRunning) {
      try {
        await stopAndVerify(dependencies.location);
      } catch (error) {
        throw new RecordingRecoveryCoordinatorError("stop_paused_task", error);
      }
    }
    return { kind: "active", recording, taskRunning: false, interruptionRecovered: false };
  }

  let interruptionRecovered = recording.hike.lifecycle === "interrupted";
  if (recording.hike.lifecycle === "recording" && (!taskRunning || recording.sequenceGapDetected)) {
    try {
      const interruptedAt = interruptionBoundary(recording, recoveredAt);
      const applied = await dependencies.repository.recordActiveSegmentTransition({
        id: dependencies.createId("event"),
        eventType: "interrupted",
        lifecycleFrom: "recording",
        lifecycleTo: "interrupted",
        occurredAt: interruptedAt,
        recordedAt: dependencies.now(),
        metadata: {
          reason: taskRunning ? "durable_sequence_gap" : "native_task_missing_on_recovery",
          ...(recording.sequenceGapDetected && recording.sequenceGapHighWater !== null
            && recording.sequenceGapFingerprint !== null
            ? {
                sequence_gap_device_session_id: recording.session.deviceSessionId,
                sequence_gap_high_water: recording.sequenceGapHighWater,
                sequence_gap_fingerprint: recording.sequenceGapFingerprint,
              }
            : {}),
        },
      });
      if (!applied) {
        throw new RecordingRecoveryStateConflictError(
          "The active recovery session disappeared before interruption commit."
        );
      }
    } catch (error) {
      throw new RecordingRecoveryCoordinatorError("mark_interrupted", error);
    }
    try {
      recording = requireActiveRecording(await reload(), "interrupted");
      interruptionRecovered = true;
    } catch (error) {
      if (taskRunning) {
        try {
          await stopAndVerify(dependencies.location);
        } catch (compensationError) {
          throw new RecordingRecoveryCoordinatorError(
            "load_checkpoint",
            error,
            undefined,
            compensationError,
            "durable",
            "native"
          );
        }
        taskRunning = false;
      }
      throw new RecordingRecoveryCoordinatorError("load_checkpoint", error);
    }
  }

  if (recording.hike.lifecycle === "recording") {
    return { kind: "active", recording, taskRunning: true, interruptionRecovered };
  }

  if (!taskRunning) {
    try {
      await dependencies.location.startBackgroundUpdates();
      await requireTaskState(dependencies.location, true);
      taskRunning = true;
    } catch (error) {
      let fallback: RecoveredRecording | undefined;
      try {
        fallback = requireActiveRecording(await reload(), "interrupted");
      } catch (compensationError) {
        throw new RecordingRecoveryCoordinatorError(
          "restart_task",
          error,
          undefined,
          compensationError,
          "native",
          "durable"
        );
      }
      throw new RecordingRecoveryCoordinatorError("restart_task", error, fallback);
    }
  }

  const resumedAt = dependencies.now();
  try {
    await dependencies.repository.recordPauseResumeTransition({
      id: dependencies.createId("event"),
      eventType: "resumed",
      lifecycleFrom: "interrupted",
      lifecycleTo: "recording",
      occurredAt: resumedAt,
      recordedAt: resumedAt,
      nextSegmentId: dependencies.createId("segment"),
    });
  } catch (error) {
    try {
      await stopAndVerify(dependencies.location);
    } catch (compensationError) {
      throw new RecordingRecoveryCoordinatorError(
        "resume_durable",
        error,
        undefined,
        compensationError,
        "durable",
        "native"
      );
    }
    let fallback: RecoveredRecording;
    try {
      fallback = requireActiveRecording(await reload(), "interrupted");
    } catch (compensationError) {
      throw new RecordingRecoveryCoordinatorError(
        "resume_durable",
        error,
        undefined,
        compensationError,
        "durable",
        "durable"
      );
    }
    throw new RecordingRecoveryCoordinatorError("resume_durable", error, fallback);
  }
  try {
    const resumed = requireActiveRecording(await reload(), "recording");
    return { kind: "active", recording: resumed, taskRunning: true, interruptionRecovered: true };
  } catch (error) {
    throw new RecordingRecoveryCoordinatorError("load_checkpoint", error);
  }
}
