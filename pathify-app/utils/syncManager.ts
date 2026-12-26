import * as Crypto from "expo-crypto";
import { AppState } from "react-native";

import { createAuthenticatedSyncTransport } from "./authenticatedSyncTransport";
import { logger } from "./logger";
import {
  AccountQueueOwnershipError,
  getCurrentStoredAccountId,
  isStoredAccountCurrent,
  queueOfflineMutation,
} from "./offlineMutationQueue";
import { migrateLegacySyncQueues } from "./legacySyncQueueStorage";
import { checkBackendReachability } from "./reachability";
import { createRecorderSyncRegistry } from "./recorderSyncRegistry";
import { plannedRouteRegistry } from "./plannedRouteSync";
import { createPointBatchSyncHandler } from "./pointBatchSync";
import { syncOutbox } from "./syncOutbox";
import { startSyncReachabilityMonitor } from "./syncReachabilityMonitor";
import { createSyncRetryScheduler, type SyncRetryScheduler } from "./syncRetryScheduler";
import {
  publishSyncQueueNotification,
  subscribeToSyncQueue,
} from "./syncOutboxEvents";
import {
  getGlobalSyncWorkerMutex,
  SerialSyncWorker,
} from "./syncWorker";
import type {
  SyncFailureItem,
  SyncProcessResult,
  SyncQueueBreakdown,
  SyncQueueNotification,
} from "./syncManagerTypes";
import type {
  PendingRequest,
  SyncRequestBody,
  SyncRequestMethod,
} from "./syncQueueTypes";

export type {
  SyncFailureItem,
  SyncProcessResult,
  SyncQueueBreakdown,
  SyncQueueNotification,
} from "./syncManagerTypes";
export type {
  PendingRequest,
  SyncRequestBody,
  SyncRequestMethod,
} from "./syncQueueTypes";

async function assertCurrentOwner(expectedOwnerId: string): Promise<void> {
  if (!(await isStoredAccountCurrent(expectedOwnerId))) {
    throw new AccountQueueOwnershipError();
  }
}

async function prepareOwner(expectedOwnerId: string): Promise<void> {
  const storedOwnerId = await getCurrentStoredAccountId();
  if (storedOwnerId !== expectedOwnerId) {
    throw new AccountQueueOwnershipError();
  }
  await migrateLegacySyncQueues();
  await assertCurrentOwner(expectedOwnerId);
}

let defaultWorker: SerialSyncWorker | null = null;
let retryScheduler: SyncRetryScheduler | null = null;

function getRetryScheduler(): SyncRetryScheduler {
  retryScheduler ??= createSyncRetryScheduler({
    now: () => Date.now(),
    isAppActive: () => AppState.currentState === "active",
    isOwnerCurrent: isStoredAccountCurrent,
    run: (ownerId) => syncManager.processQueue(ownerId),
    onError: (error) => logger.warn("Scheduled durable sync retry failed", error),
  });
  return retryScheduler;
}

function getDefaultWorker(): SerialSyncWorker {
  if (defaultWorker) return defaultWorker;
  const transport = createAuthenticatedSyncTransport();
  const registry = { ...createRecorderSyncRegistry(transport), ...plannedRouteRegistry(transport) };
  defaultWorker = new SerialSyncWorker({
    outbox: syncOutbox,
    registry,
    pointBatchHandler: createPointBatchSyncHandler(transport),
    isOwnerCurrent: isStoredAccountCurrent,
    isAppActive: () => AppState.currentState === "active",
    isNetworkReachable: () => checkBackendReachability(),
    now: () => Date.now(),
    random: () => Math.random(),
    createLeaseToken: () => `sync-${Crypto.randomUUID()}`,
    createBatchId: () => Crypto.randomUUID(),
    publish: publishSyncQueueNotification,
    mutex: getGlobalSyncWorkerMutex(),
  });
  return defaultWorker;
}

/** Owner-scoped facade over the durable, attempt-fenced SQLite worker. */
export const syncManager = {
  queueRequest: async (
    endpoint: string,
    method: SyncRequestMethod,
    body: SyncRequestBody,
    expectedOwnerId: string | null | undefined,
    disposition: "blocked_until_endpoint_protocol"
  ): Promise<PendingRequest> => {
    const request = await queueOfflineMutation({
      endpoint,
      method,
      body,
      expectedOwnerId,
      disposition,
    });
    logger.info("Stored offline mutation in the durable outbox", {
      method,
      endpoint,
      requestId: request.id,
      ownerId: request.ownerId,
    });
    return request;
  },

  getQueue: async (expectedOwnerId: string): Promise<PendingRequest[]> => {
    await prepareOwner(expectedOwnerId);
    const queue = await syncOutbox.listApiMutations(expectedOwnerId);
    await assertCurrentOwner(expectedOwnerId);
    return queue;
  },

  getQueueCount: async (expectedOwnerId: string): Promise<number> => {
    await prepareOwner(expectedOwnerId);
    const count = await syncOutbox.countOutstanding(expectedOwnerId);
    await assertCurrentOwner(expectedOwnerId);
    return count;
  },

  getQueueStatus: async (expectedOwnerId: string): Promise<SyncQueueBreakdown> => {
    await prepareOwner(expectedOwnerId);
    const breakdown = await syncOutbox.getStatusBreakdown(expectedOwnerId);
    await assertCurrentOwner(expectedOwnerId);
    return breakdown;
  },

  getFailures: async (expectedOwnerId: string, limit = 100): Promise<SyncFailureItem[]> => {
    await prepareOwner(expectedOwnerId);
    const records = await syncOutbox.listFailed(expectedOwnerId, limit);
    await assertCurrentOwner(expectedOwnerId);
    return records.map((record) => ({
      id: record.id,
      commandKind: record.commandKind,
      hikeId: record.hikeId,
      attemptCount: record.attemptCount,
      lastError: record.lastError ?? "terminal_sync_failure",
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      retryable: record.lastError !== `unsupported_command_kind:${record.commandKind}`,
    }));
  },

  retryFailure: async (
    expectedOwnerId: string,
    id: string
  ): Promise<"retried" | "not_found" | "unsupported"> => {
    await prepareOwner(expectedOwnerId);
    const now = new Date().toISOString();
    const result = await syncOutbox.retryFailed(expectedOwnerId, id, now);
    await assertCurrentOwner(expectedOwnerId);
    const breakdown = await syncOutbox.getStatusBreakdown(expectedOwnerId);
    await assertCurrentOwner(expectedOwnerId);
    publishSyncQueueNotification({
      ownerId: expectedOwnerId,
      count: breakdown.outstanding,
      breakdown,
      state: result === "retried" ? "idle" : "blocked",
    });
    return result;
  },

  getFailureExport: async (expectedOwnerId: string, id: string): Promise<string> => {
    await prepareOwner(expectedOwnerId);
    const records = await syncOutbox.listFailed(expectedOwnerId, 5000);
    await assertCurrentOwner(expectedOwnerId);
    const record = records.find((candidate) => candidate.id === id);
    if (!record) throw new Error("The selected failed upload is no longer available.");
    return JSON.stringify({
      format: "pathify-sync-failure-v1",
      outbox: {
        id: record.id,
        owner_id: record.ownerId,
        idempotency_key: record.idempotencyKey,
        hike_id: record.hikeId,
        command_kind: record.commandKind,
        payload_version: record.payloadVersion,
        command: record.command,
        status: record.status,
        attempt_count: record.attemptCount,
        last_error: record.lastError,
        created_at: record.createdAt,
        updated_at: record.updatedAt,
      },
    }, null, 2);
  },

  processQueue: async (expectedOwnerId: string): Promise<SyncProcessResult> => {
    await prepareOwner(expectedOwnerId);
    const result = await getDefaultWorker().processQueue(expectedOwnerId);
    if (result.status === "retry_scheduled" && result.nextRetryAt !== undefined) {
      getRetryScheduler().schedule(expectedOwnerId, result.nextRetryAt);
    } else {
      getRetryScheduler().cancel(expectedOwnerId);
    }
    logger.info("Durable sync worker finished", {
      ownerId: expectedOwnerId,
      attempted: result.attempted,
      synced: result.synced,
      remaining: result.remaining,
      recovered: result.recovered,
      status: result.status,
      reason: result.reason,
      lastError: result.lastError,
    });
    return result;
  },

  /** Recorder facts and API commands are never user-deleted as a retry policy. */
  clearQueue: async (expectedOwnerId: string): Promise<false> => {
    await prepareOwner(expectedOwnerId);
    const count = await syncOutbox.countOutstanding(expectedOwnerId);
    publishSyncQueueNotification({ ownerId: expectedOwnerId, count, state: "blocked" });
    logger.warn("Refused to clear durable outbox facts", { ownerId: expectedOwnerId, count });
    return false;
  },

  watchReachability: (expectedOwnerId: string): (() => void) =>
    startSyncReachabilityMonitor({
      expectedOwnerId,
      getCurrentOwnerId: getCurrentStoredAccountId,
      isAppActive: () => AppState.currentState === "active",
      checkReachable: () => checkBackendReachability(true),
      processQueue: (ownerId) => syncManager.processQueue(ownerId),
      onError: (error) => logger.warn("Reconnect-triggered durable sync failed", error),
    }),

  subscribe: (listener: (notification: SyncQueueNotification) => void) =>
    subscribeToSyncQueue(listener),
};
