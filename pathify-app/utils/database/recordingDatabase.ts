import type { RecordingRepository } from "./recordingRepository";

/** Shared fallback; native builds provide the SQLite-backed implementation. */
export async function getRecordingRepository(): Promise<RecordingRepository | null> {
  return null;
}
