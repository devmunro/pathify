import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import type { StoredUser } from "@/types/domain";
import {
  assertValidAccountId,
  isValidAccountId,
  privateCacheKeyBelongsToAccount,
} from "./accountNamespace";

const TOKEN_KEY = "user_token";
const USER_KEY = "user_info";
export const TOKEN_OWNER_KEY = "user_token_owner";
const usesAsyncStorageTokenFallback = () =>
  Platform.OS === "web"
  || typeof SecureStore.getItemAsync !== "function"
  || typeof SecureStore.setItemAsync !== "function"
  || typeof SecureStore.deleteItemAsync !== "function";

let authOperationQueue: Promise<void> = Promise.resolve();

function serializeAuthOperation<T>(operation: () => Promise<T>): Promise<T> {
  const result = authOperationQueue.then(operation, operation);
  authOperationQueue = result.then(() => undefined, () => undefined);
  return result;
}
type JwtOwnerClaim = {
  decodable: boolean;
  present: boolean;
  userId: string | null;
};

export class TokenOwnerMismatchError extends Error {
  constructor() {
    super("The access token account does not match the authenticated user.");
    this.name = "TokenOwnerMismatchError";
  }
}

export class StoredSessionOwnerChangedError extends Error {
  constructor() {
    super("The authenticated account changed before its local session could be cleared.");
    this.name = "StoredSessionOwnerChangedError";
  }
}

function decodeBase64Url(value: string): string | null {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  if (!normalized || normalized.length % 4 === 1) return null;

  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let accumulator = 0;
  let bits = 0;
  let decoded = "";

  for (const character of normalized) {
    const index = alphabet.indexOf(character);
    if (index < 0) return null;

    accumulator = (accumulator << 6) | index;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      decoded += String.fromCharCode((accumulator >> bits) & 0xff);
      accumulator &= bits === 0 ? 0 : (1 << bits) - 1;
    }
  }

  if (bits > 0 && accumulator !== 0) return null;
  return decoded;
}

function inspectJwtOwner(token: string): JwtOwnerClaim {
  const segments = token.split(".");
  if (segments.length !== 3) {
    return { decodable: false, present: false, userId: null };
  }

  const decodedPayload = decodeBase64Url(segments[1]);
  if (!decodedPayload) {
    return { decodable: false, present: false, userId: null };
  }

  try {
    const payload = JSON.parse(decodedPayload) as unknown;
    if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
      return { decodable: false, present: false, userId: null };
    }

    if (!Object.prototype.hasOwnProperty.call(payload, "user_id")) {
      return { decodable: true, present: false, userId: null };
    }

    const userId = (payload as { user_id?: unknown }).user_id;
    return {
      decodable: true,
      present: true,
      userId: isValidAccountId(userId) ? userId : null,
    };
  } catch {
    return { decodable: false, present: false, userId: null };
  }
}

async function clearAndReturnEmptySession() {
  await clearStoredSessionUnlocked();
  return { token: null, user: null };
}


async function getSecureToken() {
  if (usesAsyncStorageTokenFallback()) {
    return AsyncStorage.getItem(TOKEN_KEY);
  }
  return SecureStore.getItemAsync(TOKEN_KEY);
}

async function setSecureToken(token: string) {
  if (usesAsyncStorageTokenFallback()) {
    await AsyncStorage.setItem(TOKEN_KEY, token);
    return;
  }
  await SecureStore.setItemAsync(TOKEN_KEY, token);
}

async function deleteSecureToken() {
  if (usesAsyncStorageTokenFallback()) {
    await AsyncStorage.removeItem(TOKEN_KEY);
    return;
  }
  await SecureStore.deleteItemAsync(TOKEN_KEY);
}

export async function migrateLegacyTokenIfNeeded() {
  if (usesAsyncStorageTokenFallback()) return;

  const [secureToken, legacyToken] = await Promise.all([
    getSecureToken(),
    AsyncStorage.getItem(TOKEN_KEY),
  ]);

  if (!secureToken && legacyToken) {
    await setSecureToken(legacyToken);
  }

  if (legacyToken) {
    await AsyncStorage.removeItem(TOKEN_KEY);
  }
}

export async function getStoredToken() {
  await migrateLegacyTokenIfNeeded();
  return getSecureToken();
}

export async function getStoredUser() {
  const userJson = await AsyncStorage.getItem(USER_KEY);
  if (!userJson) {
    return null;
  }

  try {
    const parsed = JSON.parse(userJson) as unknown;
    if (
      typeof parsed !== "object"
      || parsed === null
      || !isValidAccountId((parsed as { id?: unknown }).id)
    ) {
      await AsyncStorage.removeItem(USER_KEY);
      return null;
    }
    return parsed as StoredUser;
  } catch {
    await AsyncStorage.removeItem(USER_KEY);
    return null;
  }
}

export async function getStoredAccountId(): Promise<string | null> {
  return (await getStoredUser())?.id ?? null;
}

export async function readStoredSession() {
  return serializeAuthOperation(async () => {
    const initialUser = await getStoredUser();
    const token = await getStoredToken();
    const tokenOwner = await AsyncStorage.getItem(TOKEN_OWNER_KEY);
    const confirmedUser = await getStoredUser();

    if (
      !token || !initialUser || !confirmedUser
      || initialUser.id !== confirmedUser.id
    ) {
      return clearAndReturnEmptySession();
    }

    const jwtOwner = inspectJwtOwner(token);
    if (jwtOwner.present && jwtOwner.userId !== confirmedUser.id) {
      return clearAndReturnEmptySession();
    }

    if (tokenOwner === null) {
      // Legacy sessions did not persist a durable owner binding. Only a
      // decodable server JWT can prove which account owns that token.
      if (!jwtOwner.present || jwtOwner.userId !== confirmedUser.id) {
        return clearAndReturnEmptySession();
      }
      await AsyncStorage.setItem(TOKEN_OWNER_KEY, confirmedUser.id);
    } else if (!isValidAccountId(tokenOwner) || tokenOwner !== confirmedUser.id) {
      return clearAndReturnEmptySession();
    }

    return { token, user: confirmedUser };
  });
}

export async function persistSession(token: string, user: StoredUser) {
  assertValidAccountId(user.id);
  const jwtOwner = inspectJwtOwner(token);
  if (jwtOwner.present && jwtOwner.userId !== user.id) {
    throw new TokenOwnerMismatchError();
  }

  await serializeAuthOperation(async () => {
    // TOKEN_OWNER_KEY is the commit marker for the token/user pair. Any torn
    // write remains unbound and is rejected by readStoredSession.
    await Promise.all([
      deleteSecureToken(),
      AsyncStorage.multiRemove([TOKEN_KEY, TOKEN_OWNER_KEY]),
    ]);
    await AsyncStorage.setItem(USER_KEY, JSON.stringify(user));
    await setSecureToken(token);
    await AsyncStorage.setItem(TOKEN_OWNER_KEY, user.id);
  });
}

export async function persistUser(user: StoredUser) {
  assertValidAccountId(user.id);

  await serializeAuthOperation(async () => {
    const currentUser = await getStoredUser();
    if (currentUser && currentUser.id !== user.id) {
      throw new Error("Validated session account does not match the stored account.");
    }
    await AsyncStorage.setItem(USER_KEY, JSON.stringify(user));
  });
}

/**
 * Persist a profile response only while the captured authenticated owner is
 * still current. Preference mutations use this stricter boundary so a late
 * response can never recreate a logged-out session or overwrite a new login.
 */
export async function persistUserForOwner(
  user: StoredUser,
  expectedOwnerId: string
) {
  assertValidAccountId(user.id);
  const validatedOwnerId = assertValidAccountId(expectedOwnerId);
  if (user.id !== validatedOwnerId) {
    throw new StoredSessionOwnerChangedError();
  }

  await serializeAuthOperation(async () => {
    const currentUser = await getStoredUser();
    if (currentUser?.id !== validatedOwnerId) {
      throw new StoredSessionOwnerChangedError();
    }
    await AsyncStorage.setItem(USER_KEY, JSON.stringify(user));
  });
}

async function clearStoredSessionUnlocked(expectedOwnerId?: string) {
  const storedUser = await getStoredUser();
  if (expectedOwnerId !== undefined && storedUser?.id !== expectedOwnerId) {
    throw new StoredSessionOwnerChangedError();
  }
  const ownerId = storedUser?.id ?? null;
  const keys = await AsyncStorage.getAllKeys();
  // Durable recorder/outbox rows remain owner-scoped in SQLite for later
  // recovery. Only the signed-out owner's disposable private cache is removed;
  // another account's cache is never swept by a broad prefix.
  const privateCacheKeys = ownerId
    ? keys.filter((key) => privateCacheKeyBelongsToAccount(key, ownerId))
    : [];
  await Promise.all([
    deleteSecureToken(),
    AsyncStorage.multiRemove([TOKEN_KEY, TOKEN_OWNER_KEY, USER_KEY, ...privateCacheKeys]),
  ]);
}

export async function clearStoredSession(expectedOwnerId?: string) {
  const validatedOwnerId = expectedOwnerId === undefined
    ? undefined
    : assertValidAccountId(expectedOwnerId);
  await serializeAuthOperation(() => clearStoredSessionUnlocked(validatedOwnerId));
}

/**
 * Holds the auth transition fence while a privacy-critical native precondition
 * runs. A concurrent login cannot become current and then have its task/token
 * stopped or cleared by an older logout.
 */
export async function clearStoredSessionAfter(
  expectedOwnerId: string | undefined,
  beforeClear: () => Promise<void>
): Promise<void> {
  const validatedOwnerId = expectedOwnerId === undefined
    ? undefined
    : assertValidAccountId(expectedOwnerId);
  await serializeAuthOperation(async () => {
    const storedUser = await getStoredUser();
    if (validatedOwnerId !== undefined && storedUser?.id !== validatedOwnerId) {
      throw new StoredSessionOwnerChangedError();
    }
    const capturedOwnerId = validatedOwnerId ?? storedUser?.id;
    await beforeClear();
    const confirmedUser = await getStoredUser();
    if ((confirmedUser?.id ?? null) !== (capturedOwnerId ?? null)) {
      throw new StoredSessionOwnerChangedError();
    }
    await clearStoredSessionUnlocked(capturedOwnerId);
  });
}

export { PRIVATE_CACHE_KEY_PREFIX } from "./accountNamespace";
