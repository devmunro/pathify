import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";

import {
  PRIVATE_CACHE_KEY_PREFIX,
  clearStoredSession,
  getStoredToken,
  persistSession,
  readStoredSession,
} from "@/utils/authStorage";

describe("authStorage", () => {
  it("persists the token in SecureStore and the user in AsyncStorage", async () => {
    await persistSession("token-123", {
      id: "u1",
      email: "walker@example.com",
      name: "Walker",
    });

    await expect(SecureStore.getItemAsync("user_token")).resolves.toBe("token-123");
    await expect(AsyncStorage.getItem("user_info")).resolves.toContain("walker@example.com");
  });

  it("migrates a legacy AsyncStorage token into SecureStore", async () => {
    await AsyncStorage.setItem("user_token", "legacy-token");

    await expect(getStoredToken()).resolves.toBe("legacy-token");
    await expect(SecureStore.getItemAsync("user_token")).resolves.toBe("legacy-token");
    await expect(AsyncStorage.getItem("user_token")).resolves.toBeNull();
  });

  it("clears invalid partial sessions", async () => {
    await SecureStore.setItemAsync("user_token", "token-123");

    const session = await readStoredSession();

    expect(session).toEqual({ token: null, user: null });
    await expect(SecureStore.getItemAsync("user_token")).resolves.toBeNull();
  });

  it("clears the stored session", async () => {
    await persistSession("token-123", {
      id: "u1",
      email: "walker@example.com",
    });
    await AsyncStorage.setItem(`${PRIVATE_CACHE_KEY_PREFIX}/users/me`, JSON.stringify({ hello: "world" }));

    await clearStoredSession();

    await expect(SecureStore.getItemAsync("user_token")).resolves.toBeNull();
    await expect(AsyncStorage.getItem("user_info")).resolves.toBeNull();
    await expect(AsyncStorage.getItem(`${PRIVATE_CACHE_KEY_PREFIX}/users/me`)).resolves.toBeNull();
  });
});
