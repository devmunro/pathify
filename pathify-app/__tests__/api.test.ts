import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";

import { api } from "@/utils/api";
import { persistSession } from "@/utils/authStorage";
import { privateCacheKey, syncQueueKey } from "@/utils/accountNamespace";
import { syncManager } from "@/utils/syncManager";
import type {
  EnqueueApiMutationInput,
  PendingRequest,
} from "@/utils/syncQueueTypes";

const mockOutboxRows = new Map<string, PendingRequest[]>();
const mockEnqueueApiMutation = jest.fn();
const mockImportLegacySource = jest.fn();
const mockListApiMutations = jest.fn();
const mockCountOutstanding = jest.fn();

jest.mock("@/utils/syncOutbox", () => ({
  syncOutbox: {
    enqueueApiMutation: (...args: unknown[]) => mockEnqueueApiMutation(...args),
    importLegacySource: (...args: unknown[]) => mockImportLegacySource(...args),
    listApiMutations: (...args: unknown[]) => mockListApiMutations(...args),
    countOutstanding: (...args: unknown[]) => mockCountOutstanding(...args),
  },
}));

const pendingFromInput = (input: EnqueueApiMutationInput): PendingRequest => ({
  id: input.id,
  ownerId: input.ownerId,
  endpoint: input.endpoint,
  method: input.method,
  body: input.body,
  timestamp: input.timestamp,
  state: "blocked",
});

describe("api auth", () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    mockOutboxRows.clear();
    mockEnqueueApiMutation.mockImplementation(async (input: EnqueueApiMutationInput) => {
      const request = pendingFromInput(input);
      mockOutboxRows.set(input.ownerId, [...(mockOutboxRows.get(input.ownerId) ?? []), request]);
      return request;
    });
    mockImportLegacySource.mockImplementation(
      async (source: { mutations: readonly EnqueueApiMutationInput[] }) => {
        source.mutations.forEach((input) => {
          const current = mockOutboxRows.get(input.ownerId) ?? [];
          if (!current.some(({ id }) => id === input.id)) {
            mockOutboxRows.set(input.ownerId, [...current, pendingFromInput(input)]);
          }
        });
        return "imported";
      }
    );
    mockListApiMutations.mockImplementation(
      async (ownerId: string) => [...(mockOutboxRows.get(ownerId) ?? [])]
    );
    mockCountOutstanding.mockImplementation(
      async (ownerId: string) => mockOutboxRows.get(ownerId)?.length ?? 0
    );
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

  it("stores only the Pathify session after successful email sign-in", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ access_token: "pathify-session", user: { id: "u1", email: "walker@example.com" } }),
    });
    await api.auth.loginWithEmail(" Walker@Example.com ", "secure-password");
    expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining("/auth/login/email"), expect.objectContaining({
      method: "POST", body: JSON.stringify({ email: "walker@example.com", password: "secure-password" }),
    }));
    await expect(SecureStore.getItemAsync("user_token")).resolves.toBe("pathify-session");
  });

  it("does not persist a session on private-preview registration", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ status: "registration_complete", email_verified: false }),
    });
    await expect(api.auth.registerWithEmail(" Walker ", "walker@example.com", "secure-password"))
      .resolves.toEqual({ status: "registration_complete", email_verified: false });
    await expect(SecureStore.getItemAsync("user_token")).resolves.toBeNull();
  });

  it("fails closed on an incomplete or rejected sign-in without storing credentials", async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: true, json: async () => ({ user: { id: "u1" } }) });
    await expect(api.auth.loginWithEmail("walker@example.com", "wrong")).rejects.toMatchObject({ type: "AUTH" });
    await expect(SecureStore.getItemAsync("user_token")).resolves.toBeNull();
    (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: false, status: 401 });
    await expect(api.auth.loginWithEmail("walker@example.com", "wrong")).rejects.toMatchObject({ type: "AUTH" });
    await expect(SecureStore.getItemAsync("user_token")).resolves.toBeNull();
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
    await persistSession("token-123", {
      id: "u1",
      email: "walker@example.com",
    });
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        id: "u1",
        email: "walker@example.com",
        name: "Walker",
      }),
    });

    await api.users.me();

    await expect(AsyncStorage.getItem(privateCacheKey("u1", "/users/me"))).resolves.toContain("walker@example.com");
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
    await persistSession("token-123", {
      id: "u1",
      email: "walker@example.com",
    });
    await AsyncStorage.setItem(
      syncQueueKey("u1"),
      JSON.stringify([
        {
          id: "pending-without-difficulty",
          endpoint: "/hike/hikes",
          ownerId: "u1",
          method: "POST",
          body: { title: "Pending walk" },
          timestamp: Date.parse("2026-07-21T07:00:00.000Z"),
        },
        {
          id: "pending-with-difficulty",
          endpoint: "/hike/hikes",
          ownerId: "u1",
          method: "POST",
          body: { title: "Rated walk", difficulty: 4 },
          timestamp: Date.parse("2026-07-21T07:01:00.000Z"),
        },
        {
          id: "planned-route",
          endpoint: "/hike/user-planned",
          ownerId: "u1",
          method: "POST",
          body: { title: "Not activity" },
          timestamp: Date.parse("2026-07-21T07:02:00.000Z"),
        },
        {
          id: "favorite-toggle",
          endpoint: "/users/fave/h1",
          ownerId: "u1",
          method: "POST",
          body: {},
          timestamp: Date.parse("2026-07-21T07:03:00.000Z"),
        },
        {
          id: "path-update",
          endpoint: "/hike/hikes/h1",
          ownerId: "u1",
          method: "PUT",
          body: { path: [] },
          timestamp: Date.parse("2026-07-21T07:04:00.000Z"),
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
      expect.objectContaining({ id: "legacy-api:pending-without-difficulty", difficulty: null }),
      expect.objectContaining({ id: "legacy-api:pending-with-difficulty", difficulty: 4 }),
    ]);
  });
  it("does not reuse one account's private cache for another account", async () => {
    await persistSession("token-u1", {
      id: "u1",
      email: "walker@example.com",
    });
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ id: "u1", email: "walker@example.com" }),
    });
    await api.users.me();

    await persistSession("token-u2", {
      id: "u2",
      email: "other@example.com",
    });
    (global.fetch as jest.Mock).mockRejectedValueOnce(new Error("offline"));

    await expect(api.users.me()).rejects.toMatchObject({ type: "NETWORK" });
    await expect(AsyncStorage.getItem(privateCacheKey("u2", "/users/me"))).resolves.toBeNull();
    await expect(AsyncStorage.getItem(privateCacheKey("u1", "/users/me"))).resolves.toContain(
      "walker@example.com"
    );
  });

  it("rejects a replay when the captured owner no longer matches the stored session", async () => {
    await persistSession("token-u2", {
      id: "u2",
      email: "other@example.com",
    });

    await expect(api.post("/hike/hikes", { title: "Owner one" }, true, "u1"))
      .rejects.toMatchObject({ type: "ACCOUNT_CHANGED", status: 409 });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("PATCHes only the current owner's metric-or-imperial preference without queueing it", async () => {
    await persistSession("token-u1", {
      id: "u1",
      email: "walker@example.com",
      units: "metric",
    });
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        id: "u1",
        email: "walker@example.com",
        units: "imperial",
      }),
    });

    await expect(api.users.updateUnits("imperial", "u1")).resolves.toMatchObject({
      id: "u1",
      units: "imperial",
    });
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/users\/me$/),
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ units: "imperial" }),
        headers: expect.objectContaining({ Authorization: "Bearer token-u1" }),
      })
    );
    expect(mockEnqueueApiMutation).not.toHaveBeenCalled();
  });

  it("fails closed and does not queue a unit preference while offline", async () => {
    await persistSession("token-u1", {
      id: "u1",
      email: "walker@example.com",
      units: "metric",
    });
    (global.fetch as jest.Mock).mockRejectedValueOnce(new Error("offline"));

    await expect(api.users.updateUnits("imperial", "u1")).rejects.toMatchObject({
      type: "NETWORK",
    });
    expect(mockEnqueueApiMutation).not.toHaveBeenCalled();
  });

  it("rejects a unit preference response for a different owner", async () => {
    await persistSession("token-u1", {
      id: "u1",
      email: "walker@example.com",
      units: "metric",
    });
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        id: "u2",
        email: "other@example.com",
        units: "imperial",
      }),
    });

    await expect(api.users.updateUnits("imperial", "u1")).rejects.toMatchObject({
      type: "ACCOUNT_CHANGED",
    });
  });

  it.each([
    ["unknown generic POST", () => api.post("/unknown", { value: true })],
    ["planned-route POST", () => api.hikes.savePlannedRoute({ title: "Planned" })],
    ["favorite toggle POST", () => api.users.fave("hike-1")],
    ["recorded path PUT", () => api.hikes.update("hike-1", { path: [] })],
  ])("fails closed for an offline %s", async (_label, request) => {
    await persistSession("token-u1", {
      id: "u1",
      email: "walker@example.com",
    });
    (global.fetch as jest.Mock).mockRejectedValueOnce(new Error("offline"));

    await expect(request()).rejects.toMatchObject({ type: "NETWORK" });
    expect(mockEnqueueApiMutation).not.toHaveBeenCalled();
    await expect(syncManager.getQueue("u1")).resolves.toEqual([
      // Generic API calls do not become durable commands without a protocol.
    ]);
  });

  it("does not queue an old account request after the account changes in flight", async () => {
    await persistSession("token-u1", {
      id: "u1",
      email: "walker@example.com",
    });
    (global.fetch as jest.Mock).mockImplementationOnce(async () => {
      await persistSession("token-u2", {
        id: "u2",
        email: "other@example.com",
      });
      throw new Error("offline");
    });

    await expect(api.post("/hike/hikes", { title: "Owner one" }))
      .rejects.toMatchObject({ name: "AccountChangedError", type: "ACCOUNT_CHANGED" });
    await expect(syncManager.getQueue("u2")).resolves.toEqual([]);
    await expect(AsyncStorage.getItem(syncQueueKey("u1"))).resolves.toBeNull();
  });
  it("never returns authenticated private cache after a 401", async () => {
    await persistSession("token-u1", {
      id: "u1",
      email: "walker@example.com",
    });
    await AsyncStorage.setItem(
      privateCacheKey("u1", "/users/me"),
      JSON.stringify({
        data: { id: "u1", email: "cached@example.com" },
        timestamp: Date.now(),
      })
    );
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: false,
      status: 401,
      text: async () => "Unauthorized",
    });

    await expect(api.users.me()).rejects.toMatchObject({
      type: "AUTH",
      status: 401,
    });
  });

  it("rejects private GET data when the account changes while decoding the response", async () => {
    await persistSession("token-u1", {
      id: "u1",
      email: "walker@example.com",
    });
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => {
        await persistSession("token-u2", {
          id: "u2",
          email: "other@example.com",
        });
        return { id: "u1", email: "walker@example.com" };
      },
    });

    await expect(api.get("/users/me", "u1")).rejects.toMatchObject({
      type: "ACCOUNT_CHANGED",
    });
    await expect(AsyncStorage.getItem(privateCacheKey("u1", "/users/me"))).resolves.toBeNull();
  });

  it("does not fall back to an old account cache after an in-flight switch", async () => {
    await persistSession("token-u1", {
      id: "u1",
      email: "walker@example.com",
    });
    await AsyncStorage.setItem(
      privateCacheKey("u1", "/users/me"),
      JSON.stringify({
        data: { id: "u1", email: "cached@example.com" },
        timestamp: Date.now(),
      })
    );
    (global.fetch as jest.Mock).mockImplementationOnce(async () => {
      await persistSession("token-u2", {
        id: "u2",
        email: "other@example.com",
      });
      throw new Error("offline");
    });

    await expect(api.get("/users/me", "u1")).rejects.toMatchObject({
      type: "ACCOUNT_CHANGED",
    });
  });

  it("rejects a cache read if the account changes while storage is being read", async () => {
    await persistSession("token-u1", {
      id: "u1",
      email: "walker@example.com",
    });
    const cacheKey = privateCacheKey("u1", "/users/me");
    await AsyncStorage.setItem(
      cacheKey,
      JSON.stringify({
        data: { id: "u1", email: "cached@example.com" },
        timestamp: Date.now(),
      })
    );
    const getItemMock = AsyncStorage.getItem as jest.MockedFunction<typeof AsyncStorage.getItem>;
    const originalGetItem = getItemMock.getMockImplementation()!;
    let switched = false;
    getItemMock.mockImplementation(async (key) => {
      const value = await originalGetItem(key);
      if (key === cacheKey && !switched) {
        switched = true;
        await persistSession("token-u2", {
          id: "u2",
          email: "other@example.com",
        });
      }
      return value;
    });

    try {
      await expect(api.cache.get("/users/me")).rejects.toMatchObject({
        type: "ACCOUNT_CHANGED",
      });
    } finally {
      getItemMock.mockImplementation(originalGetItem);
    }
  });

  it.each(["post", "patch", "put", "delete"] as const)(
    "rejects a successful %s response when the account changes while decoding it",
    async (method) => {
      await persistSession("token-u1", {
        id: "u1",
        email: "walker@example.com",
      });
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => {
          await persistSession("token-u2", {
            id: "u2",
            email: "other@example.com",
          });
          return { ok: true };
        },
      });

      let request: Promise<unknown>;
      if (method === "post") {
        request = api.post("/hike/hikes", { title: "Owner one" }, true, "u1");
      } else if (method === "patch") {
        request = api.patch("/users/me", { name: "Owner one" }, true, "u1");
      } else if (method === "put") {
        request = api.put("/hike/hikes/h1", { title: "Owner one" }, true, "u1");
      } else {
        request = api.delete("/hike/hikes/h1", true, "u1");
      }

      await expect(request).rejects.toMatchObject({
        type: "ACCOUNT_CHANGED",
      });
    }
  );

  it("rejects mixed activity when the account changes before the queue merge", async () => {
    await persistSession("token-u1", {
      id: "u1",
      email: "walker@example.com",
    });
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        items: [{ id: "server-u1", title: "Owner one hike" }],
        total_hikes: 1,
        total_miles: 1,
        total_elevation: 1,
      }),
    });
    mockListApiMutations.mockImplementationOnce(async (ownerId: string) => {
      expect(ownerId).toBe("u1");
      await persistSession("token-u2", {
        id: "u2",
        email: "other@example.com",
      });
      return [];
    });

    await expect(api.hikes.getActivity()).rejects.toMatchObject({
      type: "ACCOUNT_CHANGED",
    });
  });
});
