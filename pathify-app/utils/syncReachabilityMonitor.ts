export type SyncReachabilityMonitorDependencies = Readonly<{
  expectedOwnerId: string;
  getCurrentOwnerId(): Promise<string | null>;
  isAppActive(): boolean;
  checkReachable(): Promise<boolean>;
  processQueue(ownerId: string): Promise<unknown>;
  onError?(error: unknown): void;
  pollIntervalMs?: number;
}>;

const DEFAULT_POLL_INTERVAL_MS = 15_000;

/**
 * Active-only, bounded health polling used because no native connectivity
 * listener is installed. Only a proven false -> true edge starts sync.
 */
export function startSyncReachabilityMonitor(
  dependencies: SyncReachabilityMonitorDependencies
): () => void {
  const pollIntervalMs = dependencies.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  if (!Number.isFinite(pollIntervalMs) || pollIntervalMs < 100) {
    throw new Error("Sync reachability polling interval must be at least 100ms.");
  }
  let disposed = false;
  let inFlight: Promise<void> | null = null;
  let lastReachable: boolean | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  const stop = (): void => {
    disposed = true;
    if (timer !== null) clearInterval(timer);
    timer = null;
  };

  const poll = (): void => {
    if (disposed || inFlight || !dependencies.isAppActive()) return;
    inFlight = (async () => {
      const ownerBeforeCheck = await dependencies.getCurrentOwnerId();
      if (ownerBeforeCheck !== dependencies.expectedOwnerId) {
        stop();
        return;
      }
      const reachable = await dependencies.checkReachable();
      if (disposed || !dependencies.isAppActive()) return;
      const ownerAfterCheck = await dependencies.getCurrentOwnerId();
      if (ownerAfterCheck !== dependencies.expectedOwnerId) {
        stop();
        return;
      }
      const wasReachable = lastReachable;
      lastReachable = reachable;
      if (wasReachable === false && reachable) {
        await dependencies.processQueue(dependencies.expectedOwnerId);
      }
    })().catch((error) => {
      if (!disposed) dependencies.onError?.(error);
    }).finally(() => {
      inFlight = null;
    });
  };

  poll();
  timer = setInterval(poll, pollIntervalMs);
  return stop;
}
