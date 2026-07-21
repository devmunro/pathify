import type { HikeLifecycle } from "./contracts/v1";

export type GpsStatus = "unknown" | "acquiring" | "good" | "degraded" | "unavailable" | "permission_denied";
export type ConnectivityStatus = "unknown" | "online" | "offline" | "syncing" | "backoff";
export type StorageHealth = "unknown" | "healthy" | "low_space" | "write_failed" | "unavailable";
export type ShareStatus = "disabled" | "starting" | "active" | "ending" | "ended" | "revoked" | "expired" | "error";
export type BackgroundTrackingStatus = "unknown" | "available" | "foreground_only";

export type RecordingGpsTelemetry = {
  /** Accuracy of the last accepted point, never a rejected raw observation. */
  horizontalAccuracyM: number | null;
  /** Receipt time of the last accepted point. */
  receivedAt: string | null;
  backgroundTracking: BackgroundTrackingStatus;
};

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
    share: "disabled",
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

/**
 * A persisted lifecycle always wins over the short-lived preflight lifecycle
 * used before a local hike exists. Operational health remains independent.
 */
export function projectRecordingState(
  durableLifecycle: HikeLifecycle | null,
  transientLifecycle: HikeLifecycle,
  operational: RecordingOperationalState
): RecordingState {
  return {
    lifecycle: durableLifecycle ?? transientLifecycle,
    operational,
  };
}

export const GPS_DEGRADED_AFTER_MS = 20_000;
export const GPS_UNAVAILABLE_AFTER_MS = 60_000;

/**
 * Ages only an otherwise usable recording fix. Explicit permission and device
 * failures always win, while paused/non-recording lifecycles retain their
 * reported operational state.
 */
export function projectGpsStatus(
  reported: GpsStatus,
  lifecycle: HikeLifecycle,
  lastReliableFixReceivedAt: string | null,
  recordingStartedAt: string | null,
  nowMs: number
): GpsStatus {
  if (lifecycle !== "recording" || reported === "permission_denied" || reported === "unavailable") {
    return reported;
  }

  const fixMs = lastReliableFixReceivedAt === null ? Number.NaN : Date.parse(lastReliableFixReceivedAt);
  const hasReliableFix = Number.isFinite(fixMs);
  const startedAtMs = recordingStartedAt === null ? Number.NaN : Date.parse(recordingStartedAt);
  const freshnessReferenceMs = hasReliableFix ? fixMs : startedAtMs;
  if (!Number.isFinite(freshnessReferenceMs) || !Number.isFinite(nowMs)) {
    return reported === "good" ? "degraded" : reported;
  }

  const ageMs = Math.max(0, nowMs - freshnessReferenceMs);
  if (ageMs >= GPS_UNAVAILABLE_AFTER_MS) return "unavailable";
  if (ageMs >= GPS_DEGRADED_AFTER_MS) return "degraded";
  if (!hasReliableFix) return reported === "degraded" ? "degraded" : "acquiring";
  return reported;
}
