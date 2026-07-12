export type LocalStorageTelemetry = {
  available: boolean;
  databaseFileSizeBytes: number | null;
  pendingOutboxCount: number | null;
};

/** Shared fallback; native builds provide the SQLite-backed implementation. */
export async function getLocalStorageTelemetry(): Promise<LocalStorageTelemetry> {
  return { available: false, databaseFileSizeBytes: null, pendingOutboxCount: null };
}
