export type SyncRequestBody = Record<string, unknown>;
export type SyncRequestMethod = "POST" | "PATCH" | "PUT" | "DELETE";

export interface PendingRequest {
  id: string;
  ownerId: string;
  endpoint: string;
  method: SyncRequestMethod;
  body: SyncRequestBody;
  timestamp: number;
  state: "pending" | "blocked" | "in_flight" | "failed" | "quarantined";
  lastError?: string;
  retryCount?: number;
  nextRetryAt?: number;
}

export interface EnqueueApiMutationInput {
  id: string;
  idempotencyKey: string;
  ownerId: string;
  endpoint: string;
  method: SyncRequestMethod;
  body: SyncRequestBody;
  timestamp: number;
}
