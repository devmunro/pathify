import AsyncStorage from "@react-native-async-storage/async-storage";
import { api } from "./api";
import { logger } from "./logger";
import type { QueuedMutationResult } from "@/types/domain";

const SYNC_QUEUE_KEY = "pathify_sync_queue";
const queueListeners = new Set<(count: number) => void>();

export type SyncRequestBody = Record<string, unknown>;

export interface PendingRequest {
  id: string;
  endpoint: string;
  method: "POST" | "PATCH" | "PUT" | "DELETE";
  body: SyncRequestBody;
  timestamp: number;
  lastError?: string;
  retryCount?: number;
  nextRetryAt?: number;
}

const MAX_RETRY_COUNT = 3;
const BASE_RETRY_DELAY_MS = 15_000;
const MAX_RETRY_DELAY_MS = 5 * 60_000;

const notifyQueueListeners = (count: number) => {
  queueListeners.forEach((listener) => {
    listener(count);
  });
};

/**
 * Manages a queue of pending API requests to be synced when online.
 */
export const syncManager = {
  /**
   * Adds a request to the sync queue.
   */
  queueRequest: async (endpoint: string, method: PendingRequest["method"], body: SyncRequestBody) => {
    try {
      const queue = await syncManager.getQueue();
      const newRequest: PendingRequest = {
        id: Math.random().toString(36).substring(7),
        endpoint,
        method,
        body,
        timestamp: Date.now(),
      };
      queue.push(newRequest);
      await AsyncStorage.setItem(SYNC_QUEUE_KEY, JSON.stringify(queue));
      notifyQueueListeners(queue.length);
      logger.info("Queued offline mutation", { method, endpoint, requestId: newRequest.id });
    } catch (e) {
      logger.error("Failed to queue offline mutation", e);
    }
  },

  /**
   * Retrieves the current sync queue.
   */
  getQueue: async (): Promise<PendingRequest[]> => {
    try {
      const jsonValue = await AsyncStorage.getItem(SYNC_QUEUE_KEY);
      return jsonValue != null ? JSON.parse(jsonValue) : [];
    } catch (e) {
      logger.error("Failed to load sync queue", e);
      return [];
    }
  },

  /**
   * Clears the sync queue.
   */
  clearQueue: async () => {
    await AsyncStorage.removeItem(SYNC_QUEUE_KEY);
    notifyQueueListeners(0);
  },

  /**
   * Processes the sync queue, attempting to send all pending requests.
   */
  processQueue: async (): Promise<
    | {
        attempted: number;
        synced: number;
        remaining: number;
      }
    | undefined
  > => {
    const queue = await syncManager.getQueue();
    if (queue.length === 0) {
      notifyQueueListeners(0);
      return;
    }

    logger.info("Processing sync queue", { queued: queue.length });
    const remaining: PendingRequest[] = [];
    const now = Date.now();

    for (const req of queue) {
      if (req.nextRetryAt && req.nextRetryAt > now) {
        remaining.push(req);
        continue;
      }

      try {
        let result: unknown;
        if (req.method === "POST") {
          result = await api.post(req.endpoint, req.body, true);
        } else if (req.method === "PATCH") {
          result = await api.patch(req.endpoint, req.body, true);
        } else if (req.method === "PUT") {
          result = await api.put(req.endpoint, req.body, true);
        } else if (req.method === "DELETE") {
          result = await api.delete(req.endpoint, true);
        }

        if ((result as QueuedMutationResult | undefined)?.queued) {
          remaining.push(req);
          continue;
        }

        logger.info("Offline mutation synced", { requestId: req.id, endpoint: req.endpoint });
      } catch (e) {
        const message = e instanceof Error ? e.message : "Unknown sync error";
        const retryCount = (req.retryCount ?? 0) + 1;
        const status = e instanceof Error && "status" in e ? Number((e as { status?: number }).status ?? 0) : 0;
        const type = e instanceof Error && "type" in e ? String((e as { type?: string }).type ?? "") : "";
        const shouldDropImmediately =
          type === "AUTH" || (status >= 400 && status < 500 && status !== 429);
        const exceededRetries = retryCount > MAX_RETRY_COUNT;

        logger.warn("Offline mutation failed to sync and stayed queued", {
          requestId: req.id,
          endpoint: req.endpoint,
          error: e,
          retryCount,
          shouldDropImmediately,
        });

        if (shouldDropImmediately || exceededRetries) {
          logger.warn("Dropping offline mutation from queue", {
            requestId: req.id,
            endpoint: req.endpoint,
            retryCount,
            status,
            type,
            reason: shouldDropImmediately ? "non_retryable" : "retry_limit_exceeded",
          });
          continue;
        }

        const delayMs = Math.min(BASE_RETRY_DELAY_MS * 2 ** (retryCount - 1), MAX_RETRY_DELAY_MS);
        remaining.push({
          ...req,
          lastError: message,
          retryCount,
          nextRetryAt: Date.now() + delayMs,
        });
      }
    }

    await AsyncStorage.setItem(SYNC_QUEUE_KEY, JSON.stringify(remaining));
    notifyQueueListeners(remaining.length);
    return {
      attempted: queue.length,
      synced: queue.length - remaining.length,
      remaining: remaining.length,
    };
  },

  /**
   * Returns the number of items in the sync queue.
   */
  getQueueCount: async (): Promise<number> => {
    const queue = await syncManager.getQueue();
    return queue.length;
  },

  subscribe: (listener: (count: number) => void) => {
    queueListeners.add(listener);
    return () => {
      queueListeners.delete(listener);
    };
  }
};
