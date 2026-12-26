import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { AppState } from "react-native";

import { persistSession } from "@/utils/authStorage";
import { syncManager } from "@/utils/syncManager";
import type {
  EnqueueApiMutationInput,
  PendingRequest,
} from "@/utils/syncQueueTypes";

const mockRows = new Map<string, PendingRequest[]>();
const mockEnqueueApiMutation = jest.fn();
const mockImportLegacySource = jest.fn();
const mockListApiMutations = jest.fn();
const mockCountOutstanding = jest.fn();
const mockGetStatusBreakdown = jest.fn();
const mockListFailed = jest.fn();
const mockRetryFailed = jest.fn();
const mockRecoverExpiredClaims = jest.fn();
const mockReactivateSupportedCommands = jest.fn();
const mockClaimNext = jest.fn();
const mockClaimPointBatch = jest.fn();
const mockAcknowledge = jest.fn();
const mockAcknowledgePointBatch = jest.fn();
const mockReschedule = jest.fn();
const mockReschedulePointBatch = jest.fn();
const mockFail = jest.fn();
const mockFailPointBatch = jest.fn();
const mockReachability = jest.fn();

jest.mock("@/utils/reachability", () => ({
  checkBackendReachability: (...args: unknown[]) => mockReachability(...args),
}));

jest.mock("@/utils/syncOutbox", () => ({
  OutboxUnavailableError: class OutboxUnavailableError extends Error {},
  syncOutbox: {
    enqueueApiMutation: (...args: unknown[]) => mockEnqueueApiMutation(...args),
    importLegacySource: (...args: unknown[]) => mockImportLegacySource(...args),
    listApiMutations: (...args: unknown[]) => mockListApiMutations(...args),
    countOutstanding: (...args: unknown[]) => mockCountOutstanding(...args),
    getStatusBreakdown: (...args: unknown[]) => mockGetStatusBreakdown(...args),
    listFailed: (...args: unknown[]) => mockListFailed(...args),
    retryFailed: (...args: unknown[]) => mockRetryFailed(...args),
    recoverExpiredClaims: (...args: unknown[]) => mockRecoverExpiredClaims(...args),
    reactivateSupportedCommands: (...args: unknown[]) => mockReactivateSupportedCommands(...args),
    claimNext: (...args: unknown[]) => mockClaimNext(...args),
    claimPointBatch: (...args: unknown[]) => mockClaimPointBatch(...args),
    acknowledge: (...args: unknown[]) => mockAcknowledge(...args),
    acknowledgePointBatch: (...args: unknown[]) => mockAcknowledgePointBatch(...args),
    reschedule: (...args: unknown[]) => mockReschedule(...args),
    reschedulePointBatch: (...args: unknown[]) => mockReschedulePointBatch(...args),
    fail: (...args: unknown[]) => mockFail(...args),
    failPointBatch: (...args: unknown[]) => mockFailPointBatch(...args),
  },
}));

function asPending(input: EnqueueApiMutationInput): PendingRequest {
  return {
    id: input.id,
    ownerId: input.ownerId,
    endpoint: input.endpoint,
    method: input.method,
    body: input.body,
    timestamp: input.timestamp,
    state: "blocked",
  };
}

describe("syncManager durable outbox facade", () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    jest.spyOn(Crypto, "randomUUID").mockReturnValue(
      "ed6e8b7d-ea98-4fe9-9480-fbc73ea5904f"
    );
    Object.defineProperty(AppState, "currentState", {
      configurable: true,
      value: "active",
    });
    mockRows.clear();
    const keys = await AsyncStorage.getAllKeys();
    if (keys.length > 0) await AsyncStorage.multiRemove(keys);
    await SecureStore.deleteItemAsync("user_token");
    await persistSession("token-owner-1", {
      id: "owner-1",
      email: "owner-1@example.com",
    });

    mockEnqueueApiMutation.mockImplementation(async (input: EnqueueApiMutationInput) => {
      const row = asPending(input);
      mockRows.set(input.ownerId, [...(mockRows.get(input.ownerId) ?? []), row]);
      return row;
    });
    mockGetStatusBreakdown.mockResolvedValue({
      pending: 0,
      processing: 0,
      failed: 0,
      outstanding: 0,
    });
    mockListFailed.mockResolvedValue([]);
    mockRetryFailed.mockResolvedValue("not_found");
    mockImportLegacySource.mockImplementation(
      async (source: { mutations: readonly EnqueueApiMutationInput[] }) => {
        source.mutations.forEach((input) => {
          const current = mockRows.get(input.ownerId) ?? [];
          if (!current.some((row) => row.id === input.id)) {
            mockRows.set(input.ownerId, [...current, asPending(input)]);
          }
        });
        return "imported";
      }
    );
    mockListApiMutations.mockImplementation(async (ownerId: string) => [
      ...(mockRows.get(ownerId) ?? []),
    ]);
    mockCountOutstanding.mockImplementation(
      async (ownerId: string) => mockRows.get(ownerId)?.length ?? 0
    );
    mockRecoverExpiredClaims.mockResolvedValue(0);
    mockReactivateSupportedCommands.mockResolvedValue(0);
    mockClaimNext.mockResolvedValue(null);
    mockClaimPointBatch.mockResolvedValue(null);
    mockAcknowledge.mockResolvedValue(undefined);
    mockAcknowledgePointBatch.mockResolvedValue(undefined);
    mockReschedule.mockResolvedValue(undefined);
    mockReschedulePointBatch.mockResolvedValue(undefined);
    mockFail.mockResolvedValue(undefined);
    mockFailPointBatch.mockResolvedValue(undefined);
    mockReachability.mockResolvedValue(true);
  });

  it("stores a typed mutation and publishes an owner-tagged count", async () => {
    const listener = jest.fn();
    const unsubscribe = syncManager.subscribe(listener);

    const result = await syncManager.queueRequest(
      "/hike/user-planned",
      "POST",
      { title: "Offline route" },
      "owner-1",
      "blocked_until_endpoint_protocol"
    );

    expect(result).toMatchObject({
      ownerId: "owner-1",
      endpoint: "/hike/user-planned",
      method: "POST",
      state: "blocked",
    });
    expect(mockEnqueueApiMutation).toHaveBeenCalledWith(expect.objectContaining({
      idempotencyKey: expect.stringMatching(/^api-mutation:api-/),
      ownerId: "owner-1",
    }));
    expect(listener).toHaveBeenLastCalledWith({ ownerId: "owner-1", count: 1 });
    unsubscribe();
  });

  it("requires the requested owner to remain the authenticated owner", async () => {
    await persistSession("token-owner-2", {
      id: "owner-2",
      email: "owner-2@example.com",
    });

    await expect(syncManager.getQueue("owner-1")).rejects.toMatchObject({
      name: "AccountQueueOwnershipError",
    });
    await expect(syncManager.queueRequest(
      "/hike/hikes",
      "POST",
      { title: "Wrong owner" },
      "owner-1",
      "blocked_until_endpoint_protocol"
    )).rejects.toMatchObject({ name: "AccountQueueOwnershipError" });
    expect(mockEnqueueApiMutation).not.toHaveBeenCalled();
  });

  it("lists only API mutations in the current owner scope", async () => {
    await syncManager.queueRequest(
      "/users/me",
      "PATCH",
      { name: "Walker" },
      "owner-1",
      "blocked_until_endpoint_protocol"
    );

    await expect(syncManager.getQueue("owner-1")).resolves.toEqual([
      expect.objectContaining({ ownerId: "owner-1", endpoint: "/users/me" }),
    ]);
    expect(mockListApiMutations).toHaveBeenCalledWith("owner-1");
  });

  it("never dispatches a generic API mutation without a registered protocol", async () => {
    await syncManager.queueRequest(
      "/hike/hikes",
      "POST",
      { title: "Pending" },
      "owner-1",
      "blocked_until_endpoint_protocol"
    );

    await expect(syncManager.processQueue("owner-1")).resolves.toEqual({
      attempted: 0,
      synced: 0,
      remaining: 1,
      recovered: 0,
      status: "blocked",
      reason: "no_claimable_commands",
    });
    expect(mockRows.get("owner-1")).toHaveLength(1);
    expect(mockListApiMutations).not.toHaveBeenCalled();
  });

  it("reports an idle outbox without claiming a sync attempt", async () => {
    await expect(syncManager.processQueue("owner-1")).resolves.toEqual({
      attempted: 0,
      synced: 0,
      remaining: 0,
      recovered: 0,
      status: "idle",
      reason: "empty",
    });
    expect(mockClaimPointBatch).toHaveBeenCalledWith(expect.objectContaining({
      ownerId: "owner-1",
      batchId: expect.stringMatching(/^[0-9a-f-]{36}$/i),
      leaseToken: expect.stringMatching(/^sync-/),
    }));
    expect(mockClaimNext).toHaveBeenCalledWith(expect.objectContaining({
      ownerId: "owner-1",
      skipPointCommands: true,
    }));
  });

  it("refuses to clear durable recorder facts or API commands", async () => {
    await syncManager.queueRequest(
      "/hike/hikes",
      "POST",
      { title: "Keep me" },
      "owner-1",
      "blocked_until_endpoint_protocol"
    );

    await expect(syncManager.clearQueue("owner-1")).resolves.toBe(false);
    expect(mockRows.get("owner-1")).toHaveLength(1);
  });

  it("exposes truthful failure status, safe retry, and an explicit one-record export", async () => {
    const failedRecord = {
      id: "failed-1",
      ownerId: "owner-1",
      idempotencyKey: "failed-1",
      hikeId: null,
      commandKind: "api_mutation",
      payloadVersion: 1,
      command: {
        version: 1,
        kind: "api_mutation",
        ownerId: "owner-1",
        hikeId: null,
        method: "POST",
        endpoint: "/hike/user-planned",
        body: { title: "Stored route" },
      },
      status: "failed",
      attemptCount: 2,
      nextAttemptAt: null,
      leaseToken: null,
      leaseExpiresAt: null,
      lastError: "permanent_http_status:422",
      dependsOnId: null,
      priority: 0,
      sequenceNumber: null,
      completedAt: null,
      createdAt: "2026-08-17T10:00:00.000Z",
      updatedAt: "2026-08-17T10:01:00.000Z",
    };
    mockGetStatusBreakdown.mockResolvedValue({
      pending: 0,
      processing: 0,
      failed: 1,
      outstanding: 1,
    });
    mockListFailed.mockResolvedValue([failedRecord]);
    mockRetryFailed.mockResolvedValue("retried");

    await expect(syncManager.getQueueStatus("owner-1")).resolves.toEqual({
      pending: 0,
      processing: 0,
      failed: 1,
      outstanding: 1,
    });
    await expect(syncManager.getFailures("owner-1")).resolves.toEqual([
      expect.objectContaining({ id: "failed-1", retryable: true }),
    ]);
    await expect(syncManager.getFailureExport("owner-1", "failed-1"))
      .resolves.toContain('"format": "pathify-sync-failure-v1"');
    await expect(syncManager.retryFailure("owner-1", "failed-1")).resolves.toBe("retried");
    expect(mockRetryFailed).toHaveBeenCalledWith(
      "owner-1",
      "failed-1",
      expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/)
    );
  });

  it("fails closed when durable storage is unavailable", async () => {
    mockCountOutstanding.mockRejectedValueOnce(new Error("SQLite unavailable"));

    await expect(syncManager.getQueueCount("owner-1")).rejects.toThrow("SQLite unavailable");
  });
});
