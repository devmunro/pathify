import { initializeLocalDatabase } from "./index.native";
import { RecordingRepository } from "./recordingRepository";

export async function getRecordingRepository(): Promise<RecordingRepository> {
  return new RecordingRepository(await initializeLocalDatabase());
}
