import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

import {
  clearStoredSession,
  TOKEN_OWNER_KEY,
  getStoredToken,
  getStoredAccountId,
  persistSession,
  persistUser,
  persistUserForOwner,
  readStoredSession,
} from "@/utils/authStorage";
import { UNAUTHENTICATED_ACCOUNT_ID, privateCacheKey } from "@/utils/accountNamespace";
function jwtForUser(userId: string): string {
  const encode = (value: string) =>
    Buffer.from(value, "utf8")
      .toString("base64")
      .replace(/=/g, "")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");
  return `${encode("{}")}.${encode(JSON.stringify({ user_id: userId }))}.signature`;
}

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
    await AsyncStorage.setItem("user_info", JSON.stringify({
      id: "u1",
      email: "walker@example.com",
    }));
    await AsyncStorage.setItem("user_token", "legacy-token");

    await expect(getStoredToken()).resolves.toBe("legacy-token");
    await expect(SecureStore.getItemAsync("user_token")).resolves.toBe("legacy-token");
    await expect(AsyncStorage.getItem("user_token")).resolves.toBeNull();
  });

  it("adopts a matching legacy JWT session and persists its owner binding", async () => {
    const token = jwtForUser("u1");
    await AsyncStorage.setItem("user_info", JSON.stringify({
      id: "u1",
      email: "walker@example.com",
    }));
    await AsyncStorage.setItem("user_token", token);

    await expect(readStoredSession()).resolves.toEqual({
      token,
      user: {
        id: "u1",
        email: "walker@example.com",
      },
    });
    await expect(SecureStore.getItemAsync("user_token")).resolves.toBe(token);
    await expect(AsyncStorage.getItem("user_token")).resolves.toBeNull();
    await expect(AsyncStorage.getItem(TOKEN_OWNER_KEY)).resolves.toBe("u1");
  });

  it("fails closed for an unbound opaque legacy session", async () => {
    await AsyncStorage.setItem("user_info", JSON.stringify({
      id: "u1",
      email: "walker@example.com",
    }));
    await SecureStore.setItemAsync("user_token", "opaque-legacy-token");

    await expect(readStoredSession()).resolves.toEqual({ token: null, user: null });
    await expect(SecureStore.getItemAsync("user_token")).resolves.toBeNull();
    await expect(AsyncStorage.getItem("user_info")).resolves.toBeNull();
    await expect(AsyncStorage.getItem(TOKEN_OWNER_KEY)).resolves.toBeNull();
  });

  it("clears an unbound legacy token-A JWT paired with user B", async () => {
    await SecureStore.setItemAsync("user_token", jwtForUser("u1"));
    await AsyncStorage.setItem("user_info", JSON.stringify({
      id: "u2",
      email: "other@example.com",
    }));

    await expect(readStoredSession()).resolves.toEqual({ token: null, user: null });
    await expect(SecureStore.getItemAsync("user_token")).resolves.toBeNull();
    await expect(AsyncStorage.getItem("user_info")).resolves.toBeNull();
    await expect(AsyncStorage.getItem(TOKEN_OWNER_KEY)).resolves.toBeNull();
  });

  it("rejects a JWT whose owner disagrees with the login response", async () => {
    await expect(persistSession(jwtForUser("u1"), {
      id: "u2",
      email: "other@example.com",
    })).rejects.toMatchObject({ name: "TokenOwnerMismatchError" });

    await expect(SecureStore.getItemAsync("user_token")).resolves.toBeNull();
    await expect(AsyncStorage.getItem("user_info")).resolves.toBeNull();
    await expect(AsyncStorage.getItem(TOKEN_OWNER_KEY)).resolves.toBeNull();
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
    const cacheKey = privateCacheKey("u1", "/users/me");
    const otherOwnerCacheKey = privateCacheKey("u2", "/users/me");
    await AsyncStorage.setItem(cacheKey, JSON.stringify({ hello: "world" }));
    await AsyncStorage.setItem(otherOwnerCacheKey, JSON.stringify({ hello: "other" }));

    await clearStoredSession("u1");

    await expect(SecureStore.getItemAsync("user_token")).resolves.toBeNull();
    await expect(AsyncStorage.getItem("user_info")).resolves.toBeNull();
    await expect(AsyncStorage.getItem(cacheKey)).resolves.toBeNull();
    await expect(AsyncStorage.getItem(otherOwnerCacheKey)).resolves.toContain("other");
  });

  it("refuses to clear a newer account when the captured logout owner changed", async () => {
    await persistSession("token-123", {
      id: "u2",
      email: "other@example.com",
    });

    await expect(clearStoredSession("u1")).rejects.toMatchObject({
      name: "StoredSessionOwnerChangedError",
    });
    await expect(getStoredAccountId()).resolves.toBe("u2");
    await expect(SecureStore.getItemAsync("user_token")).resolves.toBe("token-123");
  });

  it("rejects reserved account IDs before persisting a session", async () => {
    await expect(persistSession("token-123", {
      id: UNAUTHENTICATED_ACCOUNT_ID,
      email: "walker@example.com",
    })).rejects.toMatchObject({ name: "InvalidAccountIdError" });

    await expect(AsyncStorage.getItem("user_info")).resolves.toBeNull();
    await expect(SecureStore.getItemAsync("user_token")).resolves.toBeNull();
  });

  it("does not let a profile refresh replace the immutable account ID", async () => {
    await persistSession("token-123", {
      id: "u1",
      email: "walker@example.com",
    });

    await expect(persistUser({
      id: "u2",
      email: "other@example.com",
    })).rejects.toThrow("does not match the stored account");
    await expect(getStoredAccountId()).resolves.toBe("u1");
  });

  it("does not let an owner-fenced profile write recreate a logged-out session", async () => {
    await persistSession("token-123", {
      id: "u1",
      email: "walker@example.com",
      units: "metric",
    });
    await clearStoredSession("u1");

    await expect(persistUserForOwner({
      id: "u1",
      email: "walker@example.com",
      units: "imperial",
    }, "u1")).rejects.toMatchObject({ name: "StoredSessionOwnerChangedError" });
    await expect(readStoredSession()).resolves.toEqual({ token: null, user: null });
  });

  it("removes stored users with invalid or reserved account IDs", async () => {
    await AsyncStorage.setItem("user_info", JSON.stringify({
      id: "__pathify_spoofed__",
      email: "walker@example.com",
    }));

    await expect(getStoredAccountId()).resolves.toBeNull();
    await expect(AsyncStorage.getItem("user_info")).resolves.toBeNull();
  });
  it("keeps the fallback token in AsyncStorage on web", async () => {
    const originalDescriptor = Object.getOwnPropertyDescriptor(Platform, "OS");
    Object.defineProperty(Platform, "OS", {
      configurable: true,
      value: "web",
    });

    try {
      await persistSession("web-token", {
        id: "u1",
        email: "walker@example.com",
      });

      await expect(readStoredSession()).resolves.toEqual({
        token: "web-token",
        user: {
          id: "u1",
          email: "walker@example.com",
        },
      });
      await expect(readStoredSession()).resolves.toEqual({
        token: "web-token",
        user: {
          id: "u1",
          email: "walker@example.com",
        },
      });
      await expect(AsyncStorage.getItem("user_token")).resolves.toBe("web-token");
      await expect(SecureStore.getItemAsync("user_token")).resolves.toBeNull();
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(Platform, "OS", originalDescriptor);
      }
    }
  });

  it("serializes overlapping session writes so credentials stay paired", async () => {
    const setItemMock = SecureStore.setItemAsync as jest.MockedFunction<
      typeof SecureStore.setItemAsync
    >;
    const originalSetItem = setItemMock.getMockImplementation()!;
    let releaseFirstWrite!: () => void;
    let markFirstWriteReached!: () => void;
    const firstWriteGate = new Promise<void>((resolve) => {
      releaseFirstWrite = resolve;
    });
    const firstWriteReached = new Promise<void>((resolve) => {
      markFirstWriteReached = resolve;
    });
    setItemMock.mockImplementationOnce(async (key, value, options) => {
      markFirstWriteReached();
      await firstWriteGate;
      return originalSetItem(key, value, options);
    });

    const firstWrite = persistSession("token-u1", {
      id: "u1",
      email: "walker@example.com",
    });
    await firstWriteReached;
    const secondWrite = persistSession("token-u2", {
      id: "u2",
      email: "other@example.com",
    });

    await expect(AsyncStorage.getItem("user_info")).resolves.toContain("walker@example.com");
    expect(setItemMock).toHaveBeenCalledTimes(1);

    releaseFirstWrite();
    await Promise.all([firstWrite, secondWrite]);

    await expect(readStoredSession()).resolves.toEqual({
      token: "token-u2",
      user: {
        id: "u2",
        email: "other@example.com",
      },
    });
  });
  it("does not let a delayed old profile overwrite a newer login", async () => {
    await persistSession("token-u1", {
      id: "u1",
      email: "walker@example.com",
    });
    const setItemMock = AsyncStorage.setItem as jest.MockedFunction<
      typeof AsyncStorage.setItem
    >;
    const originalSetItem = setItemMock.getMockImplementation()!;
    let releaseProfileWrite!: () => void;
    let markProfileWriteReached!: () => void;
    const profileWriteGate = new Promise<void>((resolve) => {
      releaseProfileWrite = resolve;
    });
    const profileWriteReached = new Promise<void>((resolve) => {
      markProfileWriteReached = resolve;
    });
    setItemMock.mockImplementationOnce(async (key, value) => {
      markProfileWriteReached();
      await profileWriteGate;
      return originalSetItem(key, value);
    });

    const oldProfileWrite = persistUser({
      id: "u1",
      email: "updated-owner-one@example.com",
    });
    await profileWriteReached;
    const newerLogin = persistSession("token-u2", {
      id: "u2",
      email: "other@example.com",
    });

    releaseProfileWrite();
    await Promise.all([oldProfileWrite, newerLogin]);

    await expect(readStoredSession()).resolves.toEqual({
      token: "token-u2",
      user: {
        id: "u2",
        email: "other@example.com",
      },
    });
  });

  it("does not let a stale session read clear a newer login", async () => {
    await persistSession("token-u1", {
      id: "u1",
      email: "walker@example.com",
    });
    const getItemMock = SecureStore.getItemAsync as jest.MockedFunction<
      typeof SecureStore.getItemAsync
    >;
    const originalGetItem = getItemMock.getMockImplementation()!;
    let releaseTokenRead!: () => void;
    let markTokenReadReached!: () => void;
    const tokenReadGate = new Promise<void>((resolve) => {
      releaseTokenRead = resolve;
    });
    const tokenReadReached = new Promise<void>((resolve) => {
      markTokenReadReached = resolve;
    });
    getItemMock.mockImplementationOnce(async (key, options) => {
      const staleToken = await originalGetItem(key, options);
      markTokenReadReached();
      await tokenReadGate;
      return staleToken;
    });

    const staleRead = readStoredSession();
    await tokenReadReached;
    const newerLogin = persistSession("token-u2", {
      id: "u2",
      email: "other@example.com",
    });

    releaseTokenRead();
    await expect(staleRead).resolves.toEqual({
      token: "token-u1",
      user: {
        id: "u1",
        email: "walker@example.com",
      },
    });
    await newerLogin;

    await expect(readStoredSession()).resolves.toEqual({
      token: "token-u2",
      user: {
        id: "u2",
        email: "other@example.com",
      },
    });
  });
});
