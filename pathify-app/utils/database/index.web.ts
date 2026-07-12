/**
 * SQLite's web runtime requires additional WASM and response-header setup. The
 * mobile recorder remains available on web without opening a local database.
 */
export type LocalDatabase = null;

export async function initializeLocalDatabase(): Promise<LocalDatabase> {
  return null;
}
