import type { LocalStorageTelemetry } from "./storageTelemetry";

export async function getLocalStorageTelemetry(): Promise<LocalStorageTelemetry> {
  return { available: false, databaseFileSizeBytes: null, pendingOutboxCount: null };
}
