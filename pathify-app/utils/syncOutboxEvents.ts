import type { SyncQueueNotification } from "./syncManagerTypes";

const listeners = new Set<(notification: SyncQueueNotification) => void>();

export function publishSyncQueueNotification(notification: SyncQueueNotification): void {
  listeners.forEach((listener) => listener(notification));
}

export function subscribeToSyncQueue(
  listener: (notification: SyncQueueNotification) => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
