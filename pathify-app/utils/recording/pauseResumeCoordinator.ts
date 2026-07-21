import type { BackgroundLocationAdapter } from "@/platform/location/backgroundLocation";
import type {
  PauseResumeTransitionInput,
  PauseResumeTransitionResult,
} from "@/utils/database/recordingRepository";

type LocationTaskController = Pick<
  BackgroundLocationAdapter,
  "isBackgroundUpdatesRunning" | "startBackgroundUpdates" | "stopBackgroundUpdates"
>;

export type PauseResumeRepository = {
  recordPauseResumeTransition(
    event: PauseResumeTransitionInput
  ): Promise<PauseResumeTransitionResult>;
};

export type PauseResumeCoordinatorDependencies = {
  location: LocationTaskController;
  repository: PauseResumeRepository;
  createId(prefix: "event" | "segment"): string;
  now(): string;
};

export type PauseResumeOperation = "pause" | "resume";
export type PauseResumeFailureStage = "native" | "durable";

export class PauseResumeCoordinatorError extends Error {
  constructor(
    public readonly operation: PauseResumeOperation,
    public readonly stage: PauseResumeFailureStage,
    public readonly primaryError: unknown,
    public readonly compensationError?: unknown
  ) {
    const compensation = compensationError !== undefined ? " Compensation also failed." : "";
    super(`Unable to ${operation} the recorder at the ${stage} boundary.${compensation}`);
    this.name = "PauseResumeCoordinatorError";
  }

  get compensationFailed(): boolean {
    return this.compensationError !== undefined;
  }
}

async function requireTaskState(
  location: LocationTaskController,
  expectedRunning: boolean
): Promise<void> {
  const running = await location.isBackgroundUpdatesRunning();
  if (running !== expectedRunning) {
    throw new Error(
      `Background location task postcondition failed: expected running=${expectedRunning}, received ${running}.`
    );
  }
}

async function compensateTaskState(
  location: LocationTaskController,
  expectedRunning: boolean
): Promise<void> {
  if (expectedRunning) await location.startBackgroundUpdates();
  else await location.stopBackgroundUpdates();
  await requireTaskState(location, expectedRunning);
}

/**
 * Stops and verifies the OS task before compare-and-setting Recording -> Paused.
 * If SQLite cannot commit, the task is restored and verified before failure is
 * returned to the caller.
 */
export async function pauseDurableRecording(
  dependencies: PauseResumeCoordinatorDependencies
): Promise<PauseResumeTransitionResult> {
  try {
    await dependencies.location.stopBackgroundUpdates();
    await requireTaskState(dependencies.location, false);
  } catch (error) {
    try {
      await compensateTaskState(dependencies.location, true);
    } catch (compensationError) {
      throw new PauseResumeCoordinatorError("pause", "native", error, compensationError);
    }
    throw new PauseResumeCoordinatorError("pause", "native", error);
  }

  const at = dependencies.now();
  try {
    return await dependencies.repository.recordPauseResumeTransition({
      id: dependencies.createId("event"),
      eventType: "paused",
      lifecycleFrom: "recording",
      lifecycleTo: "paused",
      occurredAt: at,
      recordedAt: at,
    });
  } catch (error) {
    try {
      await compensateTaskState(dependencies.location, true);
    } catch (compensationError) {
      throw new PauseResumeCoordinatorError("pause", "durable", error, compensationError);
    }
    throw new PauseResumeCoordinatorError("pause", "durable", error);
  }
}

/**
 * Starts and verifies the OS task while SQLite remains Paused, then commits a
 * resume event and fresh segment. Pre-commit callbacks remain retained as
 * inactive evidence and cannot bridge the paused interval.
 */
export async function resumeDurableRecording(
  dependencies: PauseResumeCoordinatorDependencies,
  lifecycleFrom: "paused" | "interrupted" = "paused"
): Promise<PauseResumeTransitionResult> {
  try {
    await dependencies.location.startBackgroundUpdates();
    await requireTaskState(dependencies.location, true);
  } catch (error) {
    try {
      await compensateTaskState(dependencies.location, false);
    } catch (compensationError) {
      throw new PauseResumeCoordinatorError("resume", "native", error, compensationError);
    }
    throw new PauseResumeCoordinatorError("resume", "native", error);
  }

  const at = dependencies.now();
  try {
    return await dependencies.repository.recordPauseResumeTransition({
      id: dependencies.createId("event"),
      eventType: "resumed",
      lifecycleFrom,
      lifecycleTo: "recording",
      occurredAt: at,
      recordedAt: at,
      nextSegmentId: dependencies.createId("segment"),
    });
  } catch (error) {
    try {
      await compensateTaskState(dependencies.location, false);
    } catch (compensationError) {
      throw new PauseResumeCoordinatorError("resume", "durable", error, compensationError);
    }
    throw new PauseResumeCoordinatorError("resume", "durable", error);
  }
}
