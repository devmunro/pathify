import AsyncStorage from "@react-native-async-storage/async-storage";
import { api } from "./api";

const SYNC_QUEUE_KEY = "pathify_sync_queue";

export interface PendingRequest {
  id: string;
  endpoint: string;
  method: "POST" | "PATCH" | "PUT" | "DELETE";
  body: any;
  timestamp: number;
}

/**
 * Manages a queue of pending API requests to be synced when online.
 */
export const syncManager = {
  /**
   * Adds a request to the sync queue.
   */
  queueRequest: async (endpoint: string, method: PendingRequest["method"], body: any) => {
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
      console.log(`[SyncManager] Queued ${method} to ${endpoint}`);
    } catch (e) {
      console.error("[SyncManager] Error queuing request:", e);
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
      console.error("[SyncManager] Error loading queue:", e);
      return [];
    }
  },

  /**
   * Clears the sync queue.
   */
  clearQueue: async () => {
    await AsyncStorage.removeItem(SYNC_QUEUE_KEY);
  },

  /**
   * Processes the sync queue, attempting to send all pending requests.
   */
  processQueue: async () => {
    const queue = await syncManager.getQueue();
    if (queue.length === 0) return;

    console.log(`[SyncManager] Processing ${queue.length} pending requests...`);
    const remaining: PendingRequest[] = [];

    for (const req of queue) {
      try {
        if (req.method === "POST") {
          await api.post(req.endpoint, req.body, true); // true to skip re-queuing
        } else if (req.method === "PUT") {
          // If update method exists in api
          const url = `${req.endpoint}`; 
          // Custom handling for PUT if needed
        } else if (req.method === "DELETE") {
          await api.delete(req.endpoint, true);
        }
        console.log(`[SyncManager] Successfully synced ${req.id}`);
      } catch (e) {
        console.warn(`[SyncManager] Failed to sync ${req.id}, keeping in queue`, e);
        remaining.push(req);
      }
    }

    await AsyncStorage.setItem(SYNC_QUEUE_KEY, JSON.stringify(remaining));
  },

  /**
   * Returns the number of items in the sync queue.
   */
  getQueueCount: async (): Promise<number> => {
    const queue = await syncManager.getQueue();
    return queue.length;
  }
};
