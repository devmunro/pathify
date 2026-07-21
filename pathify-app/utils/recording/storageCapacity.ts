import type { StorageHealth } from "@/types/recordingState";

export type StorageCapacityHealth = "unknown" | "healthy" | "low_space";

/** Enter the warning below 256 MiB of device-wide free storage. */
export const LOW_STORAGE_WARNING_BYTES = 256 * 1024 * 1024;
/** Clear the warning only after free storage reaches 512 MiB. */
export const LOW_STORAGE_RECOVERY_BYTES = 512 * 1024 * 1024;

export function classifyStorageCapacity(
  availableBytes: number | null,
  previous: StorageCapacityHealth = "unknown"
): StorageCapacityHealth {
  if (availableBytes === null || !Number.isFinite(availableBytes) || availableBytes < 0) {
    return "unknown";
  }
  if (previous === "low_space") {
    return availableBytes >= LOW_STORAGE_RECOVERY_BYTES ? "healthy" : "low_space";
  }
  return availableBytes < LOW_STORAGE_WARNING_BYTES ? "low_space" : "healthy";
}

/** Capacity evidence cannot erase a proven write failure or unavailable database. */
export function applyStorageCapacity(
  current: StorageHealth,
  capacity: StorageCapacityHealth
): StorageHealth {
  if (current === "write_failed" || current === "unavailable" || capacity === "unknown") {
    return current;
  }
  return capacity;
}

/** A durable write clears write failure, but never erases a known low-space warning. */
export function storageHealthAfterSuccessfulWrite(
  current: StorageHealth,
  capacity: StorageCapacityHealth
): StorageHealth {
  if (capacity === "healthy" || capacity === "low_space") return capacity;
  return current === "low_space" ? "low_space" : "healthy";
}
