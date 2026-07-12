import type { ObservedPointInput, PersistedObservedPoint, RecordingRepository } from "@/utils/database/recordingRepository";

/** Replays deterministic GPS samples in callback-sized batches for recorder integration tests. */
export async function playMockGpsSequence(
  repository: RecordingRepository,
  samples: readonly ObservedPointInput[],
  batchSize = samples.length
): Promise<PersistedObservedPoint[]> {
  if (!Number.isInteger(batchSize) || batchSize < 1) throw new Error("Mock GPS batch size must be a positive integer.");

  const persisted: PersistedObservedPoint[] = [];
  for (let index = 0; index < samples.length; index += batchSize) {
    persisted.push(...await repository.persistActiveLocationBatch(samples.slice(index, index + batchSize)));
  }
  return persisted;
}
