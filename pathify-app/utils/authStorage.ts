import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import type { StoredUser } from "@/types/domain";

const TOKEN_KEY = "user_token";
const USER_KEY = "user_info";
const PRIVATE_CACHE_PREFIX = "pathify_private_cache_";

async function getSecureToken() {
  if (Platform.OS === "web" || typeof SecureStore.getItemAsync !== "function") {
    return AsyncStorage.getItem(TOKEN_KEY);
  }
  return SecureStore.getItemAsync(TOKEN_KEY);
}

async function setSecureToken(token: string) {
  if (Platform.OS === "web" || typeof SecureStore.setItemAsync !== "function") {
    await AsyncStorage.setItem(TOKEN_KEY, token);
    return;
  }
  await SecureStore.setItemAsync(TOKEN_KEY, token);
}

async function deleteSecureToken() {
  if (Platform.OS === "web" || typeof SecureStore.deleteItemAsync !== "function") {
    await AsyncStorage.removeItem(TOKEN_KEY);
    return;
  }
  await SecureStore.deleteItemAsync(TOKEN_KEY);
}

export async function migrateLegacyTokenIfNeeded() {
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
    return JSON.parse(userJson) as StoredUser;
  } catch {
    await AsyncStorage.removeItem(USER_KEY);
    return null;
  }
}

export async function readStoredSession() {
  const [token, user] = await Promise.all([getStoredToken(), getStoredUser()]);

  if (!token || !user) {
    await clearStoredSession();
    return { token: null, user: null };
  }

  return { token, user };
}

export async function persistSession(token: string, user: StoredUser) {
  await Promise.all([
    setSecureToken(token),
    AsyncStorage.setItem(USER_KEY, JSON.stringify(user)),
    AsyncStorage.removeItem(TOKEN_KEY),
  ]);
}

export async function persistUser(user: StoredUser) {
  await AsyncStorage.setItem(USER_KEY, JSON.stringify(user));
}

export async function clearStoredSession() {
  const keys = await AsyncStorage.getAllKeys();
  const privateCacheKeys = keys.filter((key) => key.startsWith(PRIVATE_CACHE_PREFIX));
  await Promise.all([
    deleteSecureToken(),
    AsyncStorage.multiRemove([TOKEN_KEY, USER_KEY, ...privateCacheKeys]),
  ]);
}

export const PRIVATE_CACHE_KEY_PREFIX = PRIVATE_CACHE_PREFIX;
