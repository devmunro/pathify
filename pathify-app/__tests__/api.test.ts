import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";

import { api } from "@/utils/api";

describe("api auth", () => {
  beforeEach(async () => {
    global.fetch = jest.fn();
    const keys = await AsyncStorage.getAllKeys();
    if (keys.length > 0) {
      await AsyncStorage.multiRemove(keys);
    }
    await SecureStore.deleteItemAsync("user_token");
  });

  it("stores session data after successful Google login", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        access_token: "token-123",
        user: { id: "u1", email: "walker@example.com", name: "Walker" },
      }),
    });

    const result = await api.auth.loginWithGoogle("google-id-token");

    expect(result.access_token).toBe("token-123");
    await expect(SecureStore.getItemAsync("user_token")).resolves.toBe("token-123");
  });

  it("throws auth errors for unauthorized profile fetches", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => "Unauthorized",
    });

    await expect(api.users.me()).rejects.toMatchObject({
      type: "AUTH",
      status: 401,
    });
  });

  it("persists private endpoint cache separately after authenticated fetch", async () => {
    await SecureStore.setItemAsync("user_token", "token-123");
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        id: "u1",
        email: "walker@example.com",
        name: "Walker",
      }),
    });

    await api.users.me();

    await expect(AsyncStorage.getItem("pathify_private_cache_/users/me")).resolves.toContain("walker@example.com");
  });

  it("does not reuse private cache without auth headers", async () => {
    await AsyncStorage.setItem(
      "pathify_private_cache_/users/me",
      JSON.stringify({ data: { id: "u1", email: "walker@example.com" }, timestamp: Date.now() })
    );
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => "Unauthorized",
    });

    await expect(api.users.me()).rejects.toMatchObject({
      type: "AUTH",
      status: 401,
    });
  });

  it("does not fabricate difficulty for pending activity items", async () => {
    await AsyncStorage.setItem(
      "pathify_sync_queue",
      JSON.stringify([
        {
          id: "pending-without-difficulty",
          endpoint: "/hike/hikes",
          method: "POST",
          body: { title: "Pending walk" },
          timestamp: Date.parse("2026-07-21T07:00:00.000Z"),
        },
        {
          id: "pending-with-difficulty",
          endpoint: "/hike/hikes",
          method: "POST",
          body: { title: "Rated walk", difficulty: 4 },
          timestamp: Date.parse("2026-07-21T07:01:00.000Z"),
        },
      ])
    );
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        items: [],
        total_hikes: 0,
        total_miles: 0,
        total_elevation: 0,
      }),
    });

    const result = await api.hikes.getActivity();

    expect(result.items).toEqual([
      expect.objectContaining({ id: "pending-without-difficulty", difficulty: null }),
      expect.objectContaining({ id: "pending-with-difficulty", difficulty: 4 }),
    ]);
  });
});
