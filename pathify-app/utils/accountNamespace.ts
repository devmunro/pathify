const RESERVED_ACCOUNT_ID_PREFIX = "__pathify_";
const MAX_ACCOUNT_ID_LENGTH = 512;

export const UNAUTHENTICATED_ACCOUNT_ID = "__pathify_unauthenticated__";
export const QUARANTINED_ACCOUNT_ID = "__pathify_quarantined_legacy__";

export const PRIVATE_CACHE_KEY_PREFIX = "pathify_private_cache_";
export const PRIVATE_CACHE_ACCOUNT_KEY_PREFIX = `${PRIVATE_CACHE_KEY_PREFIX}account:`;

export const LEGACY_SYNC_QUEUE_KEY = "pathify_sync_queue";
export const SYNC_QUEUE_KEY_PREFIX = `${LEGACY_SYNC_QUEUE_KEY}:account:`;
export const SYNC_QUEUE_QUARANTINE_KEY =
  `${LEGACY_SYNC_QUEUE_KEY}:quarantine:${encodeURIComponent(QUARANTINED_ACCOUNT_ID)}`;

export class InvalidAccountIdError extends Error {
  constructor() {
    super("An immutable authenticated account ID is required.");
    this.name = "InvalidAccountIdError";
  }
}

/**
 * Account IDs are opaque, immutable server identities. Reserved IDs are local
 * sentinels and must never own user data.
 */
export function isValidAccountId(value: unknown): value is string {
  return typeof value === "string"
    && value.length > 0
    && value.length <= MAX_ACCOUNT_ID_LENGTH
    && value.trim() === value
    && !value.startsWith(RESERVED_ACCOUNT_ID_PREFIX);
}

export function assertValidAccountId(value: unknown): string {
  if (!isValidAccountId(value)) {
    throw new InvalidAccountIdError();
  }
  return value;
}

export function encodeAccountId(accountId: string): string {
  return encodeURIComponent(assertValidAccountId(accountId));
}

export function accountScopedKey(prefix: string, accountId: string, suffix?: string): string {
  if (!prefix) {
    throw new Error("An account-scoped key prefix is required.");
  }

  const baseKey = `${prefix}${encodeAccountId(accountId)}`;
  return suffix === undefined ? baseKey : `${baseKey}:${suffix}`;
}

export function privateCacheKey(accountId: string, endpoint: string): string {
  return accountScopedKey(PRIVATE_CACHE_ACCOUNT_KEY_PREFIX, accountId, endpoint);
}

/** Exact owner boundary used when removing private cache material on logout. */
export function privateCacheAccountPrefix(accountId: string): string {
  return accountScopedKey(PRIVATE_CACHE_ACCOUNT_KEY_PREFIX, accountId);
}

export function privateCacheKeyBelongsToAccount(key: string, accountId: string): boolean {
  const ownerPrefix = privateCacheAccountPrefix(accountId);
  return key === ownerPrefix || key.startsWith(`${ownerPrefix}:`);
}

export function syncQueueKey(accountId: string): string {
  return accountScopedKey(SYNC_QUEUE_KEY_PREFIX, accountId);
}
