import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";

import {
  stopBackgroundTrackingForLogout,
  terminateStoredAccountSession,
} from "@/utils/accountLogout";
import { getStoredAccountId, persistSession } from "@/utils/authStorage";
import { privateCacheKey } from "@/utils/accountNamespace";

function locationController(states: readonly boolean[]) {
  let index = 0;
  return {
    isBackgroundUpdatesRunning: jest.fn(async () => states[Math.min(index++, states.length - 1)]),
    stopBackgroundUpdates: jest.fn(async () => undefined),
  };
}

describe("account logout privacy boundary", () => {
  it("stops and verifies a running location task before clearing only that owner", async () => {
    await persistSession("token-123", { id: "owner-a", email: "a@example.com" });
    const ownerCache = privateCacheKey("owner-a", "/users/me");
    const otherCache = privateCacheKey("owner-b", "/users/me");
    await AsyncStorage.setItem(ownerCache, "owner-a-private");
    await AsyncStorage.setItem(otherCache, "owner-b-private");
    const location = locationController([true, false]);

    await terminateStoredAccountSession("owner-a", location);

    expect(location.stopBackgroundUpdates).toHaveBeenCalledTimes(1);
    await expect(getStoredAccountId()).resolves.toBeNull();
    await expect(SecureStore.getItemAsync("user_token")).resolves.toBeNull();
    await expect(AsyncStorage.getItem(ownerCache)).resolves.toBeNull();
    await expect(AsyncStorage.getItem(otherCache)).resolves.toBe("owner-b-private");
  });

  it("does not clear authentication when native location shutdown cannot be proven", async () => {
    await persistSession("token-123", { id: "owner-a", email: "a@example.com" });
    const location = locationController([true, true]);

    await expect(terminateStoredAccountSession("owner-a", location)).rejects.toMatchObject({
      name: "AccountLogoutPrivacyError",
      stage: "stop_location_task",
    });

    await expect(getStoredAccountId()).resolves.toBe("owner-a");
    await expect(SecureStore.getItemAsync("user_token")).resolves.toBe("token-123");
  });

  it("fails closed when the location task state cannot be queried", async () => {
    const failure = new Error("native query failed");
    const location = {
      isBackgroundUpdatesRunning: jest.fn(async () => { throw failure; }),
      stopBackgroundUpdates: jest.fn(async () => undefined),
    };

    await expect(stopBackgroundTrackingForLogout(location)).rejects.toEqual(
      expect.objectContaining({
        name: "AccountLogoutPrivacyError",
        stage: "query_location_task",
      })
    );
    expect(location.stopBackgroundUpdates).not.toHaveBeenCalled();
  });

  it("does not stop or clear a newly switched account", async () => {
    await persistSession("token-123", { id: "owner-b", email: "b@example.com" });
    const location = locationController([true, false]);

    await expect(terminateStoredAccountSession("owner-a", location)).rejects.toMatchObject({
      name: "StoredSessionOwnerChangedError",
    });

    expect(location.isBackgroundUpdatesRunning).not.toHaveBeenCalled();
    expect(location.stopBackgroundUpdates).not.toHaveBeenCalled();
    await expect(getStoredAccountId()).resolves.toBe("owner-b");
  });

  it("serializes a concurrent login behind the complete logout privacy boundary", async () => {
    await persistSession("token-a", { id: "owner-a", email: "a@example.com" });
    let releaseStop!: () => void;
    let announceStop!: () => void;
    const stopStarted = new Promise<void>((resolve) => { announceStop = resolve; });
    const stopMayFinish = new Promise<void>((resolve) => { releaseStop = resolve; });
    const isRunning = jest.fn()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    const location = {
      isBackgroundUpdatesRunning: isRunning,
      stopBackgroundUpdates: jest.fn(async () => {
        announceStop();
        await stopMayFinish;
      }),
    };

    const logout = terminateStoredAccountSession("owner-a", location);
    await stopStarted;
    const nextLogin = persistSession("token-b", {
      id: "owner-b",
      email: "b@example.com",
    });
    releaseStop();
    await logout;
    await nextLogin;

    expect(location.stopBackgroundUpdates).toHaveBeenCalledTimes(1);
    await expect(getStoredAccountId()).resolves.toBe("owner-b");
    await expect(SecureStore.getItemAsync("user_token")).resolves.toBe("token-b");
  });
});
