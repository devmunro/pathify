export function formatStorageSize(bytes: number | null): string {
  if (bytes === null) return "Unavailable";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatAccuracy(accuracyM: number | null): string {
  return accuracyM === null ? "Unavailable" : `±${accuracyM.toFixed(1)} m`;
}
