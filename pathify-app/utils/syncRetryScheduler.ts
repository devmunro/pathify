export type SyncRetryScheduler = Readonly<{
  schedule(ownerId: string, retryAt: number): void;
  cancel(ownerId: string): void;
  dispose(): void;
}>;

export type CreateSyncRetrySchedulerDependencies = Readonly<{
  now(): number;
  isAppActive(): boolean;
  isOwnerCurrent(ownerId: string): Promise<boolean>;
  run(ownerId: string): Promise<unknown>;
  onError?(error: unknown): void;
}>;

/** One bounded timer per owner; the worker still revalidates every race boundary. */
export function createSyncRetryScheduler(
  dependencies: CreateSyncRetrySchedulerDependencies
): SyncRetryScheduler {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  const cancel = (ownerId: string): void => {
    const timer = timers.get(ownerId);
    if (timer !== undefined) clearTimeout(timer);
    timers.delete(ownerId);
  };

  return {
    schedule: (ownerId, retryAt) => {
      if (!Number.isFinite(retryAt)) throw new Error("Sync retry time must be finite.");
      cancel(ownerId);
      const delay = Math.max(0, retryAt - dependencies.now());
      const timer = setTimeout(() => {
        timers.delete(ownerId);
        void (async () => {
          if (!dependencies.isAppActive()) return;
          if (!(await dependencies.isOwnerCurrent(ownerId))) return;
          await dependencies.run(ownerId);
        })().catch((error) => dependencies.onError?.(error));
      }, delay);
      timers.set(ownerId, timer);
    },
    cancel,
    dispose: () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    },
  };
}
