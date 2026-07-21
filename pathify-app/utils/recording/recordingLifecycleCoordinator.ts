import type { BackgroundLocationAdapter } from "@/platform/location/backgroundLocation";
import type {
  BeginRecordingFinishInput,
  ConfirmRecordingStartInput,
  FinalizeRecordingFinishInput,
  ObservedPointInput,
  PrepareRecordingStartInput,
  RecordingFinishIntent,
} from "@/utils/database/recordingRepository";

type LocationTaskController = Pick<
  BackgroundLocationAdapter,
  "isBackgroundUpdatesRunning" | "startBackgroundUpdates" | "stopBackgroundUpdates"
>;

export type RecordingLifecycleRepository = {
  prepareRecordingStart(input: PrepareRecordingStartInput): Promise<unknown>;
  confirmPreparedStart(input: ConfirmRecordingStartInput): Promise<string>;
  failPreparedStart(hikeId: string, operationId: string, failedAt: string): Promise<boolean>;
  beginRecordingFinish(input: BeginRecordingFinishInput): Promise<RecordingFinishIntent>;
  cancelRecordingFinish(intent: RecordingFinishIntent, cancelledAt: string): Promise<boolean>;
  finalizeRecordingFinish(input: FinalizeRecordingFinishInput): Promise<string>;
};

type RecorderIdPrefix = "hike" | "session" | "segment" | "operation" | "event";

export type RecordingLifecycleCoordinatorDependencies = {
  location: LocationTaskController;
  repository: RecordingLifecycleRepository;
  createId(prefix: RecorderIdPrefix): string;
  now(): string;
};

export type StartRecordingRequest = {
  ownerId: string;
  seed: ObservedPointInput;
  routeId?: string | null;
  title?: string;
  notes?: string | null;
  metadata?: Record<string, unknown>;
};

export type RecordingCommandResult = { hikeId: string };
export type RecordingLifecycleOperation = "start" | "finish";
export type RecordingLifecycleFailureStage =
  | "prepare"
  | "native_start"
  | "confirm_start"
  | "finish_intent"
  | "native_stop"
  | "finalize_finish";
export type RecordingLifecycleCompensationStage = "native_restore" | "durable_rollback";

export class RecordingLifecycleCoordinatorError extends Error {
  constructor(
    public readonly operation: RecordingLifecycleOperation,
    public readonly stage: RecordingLifecycleFailureStage,
    public readonly primaryError: unknown,
    public readonly compensationError?: unknown,
    public readonly compensationStage?: RecordingLifecycleCompensationStage
  ) {
    const compensation = compensationError !== undefined ? " Compensation also failed." : "";
    super(`Unable to ${operation} recording at ${stage}.${compensation}`);
    this.name = "RecordingLifecycleCoordinatorError";
  }

  get compensationFailed(): boolean {
    return this.compensationError !== undefined;
  }
}

export class RecordingLifecycleCompensationConflictError extends Error {
  constructor(public readonly operation: RecordingLifecycleOperation) {
    super(`The ${operation} operation was unavailable during durable compensation.`);
    this.name = "RecordingLifecycleCompensationConflictError";
  }
}

class StagedCompensationError extends Error {
  constructor(
    public readonly stage: RecordingLifecycleCompensationStage,
    public readonly originalError: unknown
  ) {
    super(`Recording lifecycle compensation failed at ${stage}.`);
    this.name = "StagedCompensationError";
  }
}

function coordinatorErrorWithCompensation(
  operation: RecordingLifecycleOperation,
  stage: RecordingLifecycleFailureStage,
  primaryError: unknown,
  compensationError: unknown
): RecordingLifecycleCoordinatorError {
  if (compensationError instanceof StagedCompensationError) {
    return new RecordingLifecycleCoordinatorError(
      operation,
      stage,
      primaryError,
      compensationError.originalError,
      compensationError.stage
    );
  }
  return new RecordingLifecycleCoordinatorError(operation, stage, primaryError, compensationError);
}

/** True when compensation deliberately leaves the prepared start for recovery. */
export function startFailureRetainsPreparedIntent(error: unknown): boolean {
  return error instanceof RecordingLifecycleCoordinatorError
    && error.operation === "start"
    && error.compensationFailed
    && !(error.compensationError instanceof RecordingLifecycleCompensationConflictError);
}

async function requireTaskState(location: LocationTaskController, expectedRunning: boolean): Promise<void> {
  const running = await location.isBackgroundUpdatesRunning();
  if (running !== expectedRunning) {
    throw new Error(`Expected background task running=${expectedRunning}, received ${running}.`);
  }
}

async function restoreTaskState(location: LocationTaskController, expectedRunning: boolean): Promise<void> {
  if (expectedRunning) await location.startBackgroundUpdates();
  else await location.stopBackgroundUpdates();
  await requireTaskState(location, expectedRunning);
}

async function failPreparedStart(
  dependencies: RecordingLifecycleCoordinatorDependencies,
  hikeId: string,
  operationId: string
): Promise<void> {
  try {
    await restoreTaskState(dependencies.location, false);
  } catch (error) {
    throw new StagedCompensationError("native_restore", error);
  }
  try {
    const failed = await dependencies.repository.failPreparedStart(
      hikeId,
      operationId,
      dependencies.now()
    );
    if (!failed) throw new RecordingLifecycleCompensationConflictError("start");
  } catch (error) {
    throw new StagedCompensationError("durable_rollback", error);
  }
}

/**
 * SQLite prepares local evidence first. Recording is only published after the
 * OS task postcondition succeeds and a second transaction commits the start
 * event/lifecycle. Failures leave StartFailed or a recoverable pending intent.
 */
export async function startDurableRecording(
  dependencies: RecordingLifecycleCoordinatorDependencies,
  request: StartRecordingRequest
): Promise<RecordingCommandResult> {
  const hikeId = dependencies.createId("hike");
  const operationId = dependencies.createId("operation");
  const requestedAt = dependencies.now();
  try {
    await dependencies.repository.prepareRecordingStart({
      operationId,
      startEventId: dependencies.createId("event"),
      hike: {
        clientHikeId: hikeId,
        ownerId: request.ownerId,
        routeId: request.routeId,
        title: request.title,
        notes: request.notes,
        startedAt: requestedAt,
        createdAt: requestedAt,
        metadata: request.metadata,
      },
      deviceSessionId: dependencies.createId("session"),
      segmentId: dependencies.createId("segment"),
      seed: request.seed,
    });
  } catch (error) {
    throw new RecordingLifecycleCoordinatorError("start", "prepare", error);
  }

  try {
    await dependencies.location.startBackgroundUpdates();
    await requireTaskState(dependencies.location, true);
  } catch (error) {
    try {
      await failPreparedStart(dependencies, hikeId, operationId);
    } catch (compensationError) {
      throw coordinatorErrorWithCompensation("start", "native_start", error, compensationError);
    }
    throw new RecordingLifecycleCoordinatorError("start", "native_start", error);
  }

  const confirmedAt = dependencies.now();
  try {
    const confirmedHikeId = await dependencies.repository.confirmPreparedStart({
      hikeId,
      operationId,
      occurredAt: confirmedAt,
      recordedAt: confirmedAt,
    });
    return { hikeId: confirmedHikeId };
  } catch (error) {
    try {
      await failPreparedStart(dependencies, hikeId, operationId);
    } catch (compensationError) {
      throw coordinatorErrorWithCompensation("start", "confirm_start", error, compensationError);
    }
    throw new RecordingLifecycleCoordinatorError("start", "confirm_start", error);
  }
}

async function cancelFinishAndRestoreTask(
  dependencies: RecordingLifecycleCoordinatorDependencies,
  intent: RecordingFinishIntent
): Promise<void> {
  try {
    await restoreTaskState(dependencies.location, intent.priorLifecycle === "recording");
  } catch (error) {
    throw new StagedCompensationError("native_restore", error);
  }
  try {
    const cancelled = await dependencies.repository.cancelRecordingFinish(intent, dependencies.now());
    if (!cancelled) throw new RecordingLifecycleCompensationConflictError("finish");
  } catch (error) {
    throw new StagedCompensationError("durable_rollback", error);
  }
}

/** Finish intent commits before task shutdown; completion and session removal commit together. */
export async function finishDurableRecording(
  dependencies: RecordingLifecycleCoordinatorDependencies
): Promise<RecordingCommandResult> {
  const operationId = dependencies.createId("operation");
  let intent: RecordingFinishIntent;
  try {
    intent = await dependencies.repository.beginRecordingFinish({
      operationId,
      finishEventId: dependencies.createId("event"),
      requestedAt: dependencies.now(),
    });
  } catch (error) {
    throw new RecordingLifecycleCoordinatorError("finish", "finish_intent", error);
  }

  try {
    await dependencies.location.stopBackgroundUpdates();
    await requireTaskState(dependencies.location, false);
  } catch (error) {
    try {
      await cancelFinishAndRestoreTask(dependencies, intent);
    } catch (compensationError) {
      throw coordinatorErrorWithCompensation("finish", "native_stop", error, compensationError);
    }
    throw new RecordingLifecycleCoordinatorError("finish", "native_stop", error);
  }

  const completedAt = dependencies.now();
  try {
    const hikeId = await dependencies.repository.finalizeRecordingFinish({
      ...intent,
      occurredAt: completedAt,
      recordedAt: completedAt,
    });
    return { hikeId };
  } catch (error) {
    try {
      await cancelFinishAndRestoreTask(dependencies, intent);
    } catch (compensationError) {
      throw coordinatorErrorWithCompensation("finish", "finalize_finish", error, compensationError);
    }
    throw new RecordingLifecycleCoordinatorError("finish", "finalize_finish", error);
  }
}
