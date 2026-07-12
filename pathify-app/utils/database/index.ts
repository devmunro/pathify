/**
 * TypeScript's shared fallback. Expo resolves `index.native.ts` or
 * `index.web.ts` for the corresponding runtime platform.
 */
export type LocalDatabase = null;

export async function initializeLocalDatabase(): Promise<LocalDatabase> {
  return null;
}
