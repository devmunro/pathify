import type { HikeLifecycle } from "./contracts/v1";

export type GpsStatus = "unknown" | "acquiring" | "ready" | "unavailable" | "permission_denied";
export type ConnectivityStatus = "unknown" | "online" | "offline";
export type StorageHealth = "unknown" | "healthy" | "degraded" | "unavailable";
export type ShareStatus = "not_shared" | "starting" | "active" | "stopping" | "stopped" | "failed";

export type RecordingOperationalState = {
  gps: GpsStatus;
  connectivity: ConnectivityStatus;
  storage: StorageHealth;
  share: ShareStatus;
};

export type RecordingState = {
  lifecycle: HikeLifecycle;
  operational: RecordingOperationalState;
};

const transitions: Readonly<Record<HikeLifecycle, readonly HikeLifecycle[]>> = {
  draft: ["preparing", "discarded", "deleted"],
  preparing: ["recording", "start_failed", "discarded", "deleted"],
  recording: ["paused", "interrupted", "completed_local"],
  paused: ["recording", "interrupted", "completed_local", "discarded"],
  interrupted: ["recording", "completed_local", "discarded", "deleted"],
  completed_local: ["sync_pending", "deleted"],
  sync_pending: ["completed_local", "synced", "deleted"],
  synced: ["deleted"],
  start_failed: ["preparing", "discarded", "deleted"],
  discarded: ["deleted"],
  deleted: [],
};

export class InvalidLifecycleTransitionError extends Error {
  constructor(from: HikeLifecycle, to: HikeLifecycle) {
    super(`Cannot transition a hike from ${from} to ${to}.`);
    this.name = "InvalidLifecycleTransitionError";
  }
}

export const initialRecordingState = (): RecordingState => ({
  lifecycle: "draft",
  operational: {
    gps: "unknown",
    connectivity: "unknown",
    storage: "unknown",
    share: "not_shared",
  },
});

export function canTransitionLifecycle(from: HikeLifecycle, to: HikeLifecycle): boolean {
  return from === to || transitions[from].includes(to);
}

export function transitionLifecycle(from: HikeLifecycle, to: HikeLifecycle): HikeLifecycle {
  if (!canTransitionLifecycle(from, to)) {
    throw new InvalidLifecycleTransitionError(from, to);
  }

  return to;
}

/** Lifecycle changes retain GPS/network/storage/share information unchanged. */
export function transitionRecordingState(state: RecordingState, to: HikeLifecycle): RecordingState {
  return { ...state, lifecycle: transitionLifecycle(state.lifecycle, to) };
}

/** Operational signals cannot alter the canonical lifecycle. */
export function updateOperationalState(
  state: RecordingState,
  update: Partial<RecordingOperationalState>
): RecordingState {
  return {
    ...state,
    operational: { ...state.operational, ...update },
  };
}
