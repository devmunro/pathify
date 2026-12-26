export type SyncQueueBreakdown = Readonly<{
  pending: number;
  processing: number;
  failed: number;
  outstanding: number;
}>;

export type SyncFailureItem = Readonly<{
  id: string;
  commandKind: string;
  hikeId: string | null;
  attemptCount: number;
  lastError: string;
  createdAt: string;
  updatedAt: string;
  retryable: boolean;
}>;

export type SyncQueueNotification = Readonly<{
  ownerId: string;
  count: number;
  breakdown?: SyncQueueBreakdown;
  state?:
    | "idle"
    | "syncing"
    | "blocked"
    | "paused"
    | "retry_scheduled"
    | "owner_changed"
    | "synced";
  lastError?: string;
  nextRetryAt?: number;
}>;

export type SyncProcessResult = Readonly<{
  attempted: number;
  synced: number;
  remaining: number;
  recovered: number;
  status:
    | "idle"
    | "completed"
    | "blocked"
    | "paused"
    | "retry_scheduled"
    | "owner_changed"
    | "busy";
  reason:
    | "empty"
    | "drained"
    | "inactive"
    | "offline"
    | "worker_busy"
    | "owner_changed"
    | "unsupported_command"
    | "permanent_error"
    | "retryable_error"
    | "no_claimable_commands"
    | "run_limit";
  lastError?: string;
  nextRetryAt?: number;
}>;
