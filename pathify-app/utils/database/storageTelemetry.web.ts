import type { LocalStorageTelemetry } from "./storageTelemetry";

export async function getLocalStorageTelemetry(_ownerId: string): Promise<LocalStorageTelemetry> {
  return { available: false, databaseFileSizeBytes: null, pendingOutboxCount: null };
}
