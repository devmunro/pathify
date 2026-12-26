import {
  OutboxUnavailableError,
  syncOutbox,
} from "@/utils/syncOutbox.native";

const mockInitializeLocalDatabase = jest.fn();
const mockRepository = {
  enqueue: jest.fn(),
  importLegacySyncQueue: jest.fn(),
  list: jest.fn(),
  count: jest.fn(),
  getStatusBreakdown: jest.fn(),
  listFailed: jest.fn(),
  retryFailed: jest.fn(),
  recoverExpiredClaims: jest.fn(),
  reactivateSupportedCommands: jest.fn(),
  claimNext: jest.fn(),
  acknowledge: jest.fn(),
  reschedule: jest.fn(),
  fail: jest.fn(),
};

jest.mock("@/utils/database/index.native", () => ({
  initializeLocalDatabase: (...args: unknown[]) => mockInitializeLocalDatabase(...args),
}));

jest.mock("@/utils/database/outboxRepository", () => ({
  OutboxRepository: jest.fn().mockImplementation(() => mockRepository),
}));

describe("native sync outbox adapter", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockInitializeLocalDatabase.mockResolvedValue({});
    mockRepository.enqueue.mockResolvedValue("inserted");
    mockRepository.importLegacySyncQueue.mockResolvedValue("imported");
    mockRepository.list.mockResolvedValue([]);
    mockRepository.count.mockResolvedValue(0);
    mockRepository.getStatusBreakdown.mockResolvedValue({
      pending: 0, processing: 0, failed: 0, outstanding: 0,
    });
    mockRepository.listFailed.mockResolvedValue([]);
    mockRepository.retryFailed.mockResolvedValue("not_found");
    mockRepository.recoverExpiredClaims.mockResolvedValue(0);
    mockRepository.reactivateSupportedCommands.mockResolvedValue(0);
    mockRepository.claimNext.mockResolvedValue(null);
    mockRepository.acknowledge.mockResolvedValue(undefined);
    mockRepository.reschedule.mockResolvedValue(undefined);
    mockRepository.fail.mockResolvedValue(undefined);
  });

  it("passes exact source receipt, typed commands, and rejection evidence to one repository import", async () => {
    const result = await syncOutbox.importLegacySource({
      sourceKey: "pathify_sync_queue",
      sourceHash: "a".repeat(64),
      sourceRaw: "exact bytes",
      ownerId: null,
      importedAt: "2026-08-17T10:00:00.000Z",
      mutations: [{
        id: "legacy-api:one",
        idempotencyKey: "legacy-api:one",
        ownerId: "owner-1",
        endpoint: "/hike/hikes",
        method: "POST",
        body: { title: "Legacy" },
        timestamp: Date.parse("2026-08-17T09:00:00.000Z"),
      }],
      mutationSources: [{ entryIndex: 0, rawEntry: "{\"id\":\"one\"}" }],
      evidence: [{
        entryIndex: 1,
        reason: "malformed_entry",
        rawEntry: "{\"bad\":true}",
      }],
    });

    expect(result).toBe("imported");
    expect(mockRepository.importLegacySyncQueue).toHaveBeenCalledWith({
      sourceKey: "pathify_sync_queue",
      sourceHash: "a".repeat(64),
      sourceRaw: "exact bytes",
      ownerId: null,
      importedAt: "2026-08-17T10:00:00.000Z",
      commands: [{
        id: "legacy-api:one",
        idempotencyKey: "legacy-api:one",
        createdAt: "2026-08-17T09:00:00.000Z",
        command: {
          version: 1,
          kind: "api_mutation",
          ownerId: "owner-1",
          hikeId: null,
          endpoint: "/hike/hikes",
          method: "POST",
          body: { title: "Legacy" },
        },
      }],
      commandSources: [{ entryIndex: 0, rawEntry: "{\"id\":\"one\"}" }],
      rejected: [{
        entryIndex: 1,
        reason: "malformed_entry",
        rawEntry: "{\"bad\":true}",
      }],
    });
  });

  it("exposes API commands as blocked and never projects recorder commands", async () => {
    mockRepository.list.mockResolvedValue([
      {
        id: "api-1",
        ownerId: "owner-1",
        command: {
          version: 1,
          kind: "api_mutation",
          ownerId: "owner-1",
          hikeId: null,
          endpoint: "/hike/hikes",
          method: "POST",
          body: { title: "Blocked" },
        },
        status: "pending",
        attemptCount: 0,
        lastError: null,
        nextAttemptAt: null,
        createdAt: "2026-08-17T09:00:00.000Z",
      },
      {
        id: "recorder-1",
        ownerId: "owner-1",
        command: {
          version: 1,
          kind: "recorder_hike_create",
          ownerId: "owner-1",
          hikeId: "hike-1",
          body: { owner_id: "owner-1", client_hike_id: "hike-1" },
        },
        status: "pending",
        attemptCount: 0,
        lastError: null,
        nextAttemptAt: null,
        createdAt: "2026-08-17T09:00:00.000Z",
      },
    ]);

    await expect(syncOutbox.listApiMutations("owner-1")).resolves.toEqual([
      expect.objectContaining({ id: "api-1", state: "blocked" }),
    ]);
  });

  it("fails with an explicit unavailable error when SQLite cannot open", async () => {
    mockInitializeLocalDatabase.mockRejectedValueOnce(new Error("open failed"));

    await expect(syncOutbox.countOutstanding("owner-1"))
      .rejects.toBeInstanceOf(OutboxUnavailableError);
  });

  it("passes owner-scoped failure status and retry operations through unchanged", async () => {
    const now = "2026-08-17T09:00:00.000Z";
    mockRepository.getStatusBreakdown.mockResolvedValue({
      pending: 1, processing: 0, failed: 2, outstanding: 3,
    });
    mockRepository.retryFailed.mockResolvedValue("retried");

    await expect(syncOutbox.getStatusBreakdown("owner-1")).resolves.toEqual({
      pending: 1, processing: 0, failed: 2, outstanding: 3,
    });
    await syncOutbox.listFailed("owner-1", 20);
    await expect(syncOutbox.retryFailed("owner-1", "failed-1", now))
      .resolves.toBe("retried");
    expect(mockRepository.listFailed).toHaveBeenCalledWith("owner-1", 20);
    expect(mockRepository.retryFailed).toHaveBeenCalledWith("owner-1", "failed-1", now);
  });

  it("passes lease recovery, activation, claim, and attempt fences through unchanged", async () => {
    const now = "2026-08-17T09:00:00.000Z";
    const fence = {
      ownerId: "owner-1",
      id: "command-1",
      leaseToken: "lease-1",
      attemptCount: 2,
      updatedAt: now,
    };
    await syncOutbox.recoverExpiredClaims({ ownerId: "owner-1", now });
    await syncOutbox.reactivateSupportedCommands({
      ownerId: "owner-1", commandKinds: ["recorder_hike_create"], now,
    });
    await syncOutbox.claimNext({
      ownerId: "owner-1", leaseToken: "lease-1", now,
      leaseExpiresAt: "2026-08-17T09:01:00.000Z",
    });
    await syncOutbox.acknowledge(fence);
    await syncOutbox.reschedule(fence, "2026-08-17T09:02:00.000Z", "retry");
    await syncOutbox.fail(fence, "failed");

    expect(mockRepository.recoverExpiredClaims).toHaveBeenCalledWith({ ownerId: "owner-1", now });
    expect(mockRepository.reactivateSupportedCommands).toHaveBeenCalledWith({
      ownerId: "owner-1", commandKinds: ["recorder_hike_create"], now,
    });
    expect(mockRepository.acknowledge).toHaveBeenCalledWith(fence);
    expect(mockRepository.reschedule).toHaveBeenCalledWith(
      fence, "2026-08-17T09:02:00.000Z", "retry"
    );
    expect(mockRepository.fail).toHaveBeenCalledWith(fence, "failed");
  });
});
