import { initializeLocalDatabase } from "./index.native";
import { RecordingRepository } from "./recordingRepository";
import type { LocalStorageTelemetry } from "./storageTelemetry";

/** Uses SQLite page accounting, avoiding a filesystem permission or path dependency. */
export async function getLocalStorageTelemetry(ownerId: string): Promise<LocalStorageTelemetry> {
  try {
    const database = await initializeLocalDatabase();
    const [pageCount, pageSize, pendingOutboxCount] = await Promise.all([
      database.getFirstAsync<{ page_count: number }>("PRAGMA page_count"),
      database.getFirstAsync<{ page_size: number }>("PRAGMA page_size"),
      new RecordingRepository(database).getPendingOutboxCount(ownerId),
    ]);
    return {
      available: true,
      databaseFileSizeBytes: (pageCount?.page_count ?? 0) * (pageSize?.page_size ?? 0),
      pendingOutboxCount,
    };
  } catch {
    return { available: false, databaseFileSizeBytes: null, pendingOutboxCount: null };
  }
}
