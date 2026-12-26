import AsyncStorage from "@react-native-async-storage/async-storage";

import {
  LEGACY_SYNC_QUEUE_KEY,
  syncQueueKey,
} from "@/utils/accountNamespace";
import { migrateLegacySyncQueues } from "@/utils/legacySyncQueueStorage";
import type { EnqueueApiMutationInput } from "@/utils/syncQueueTypes";

const mockImportLegacySource = jest.fn();

jest.mock("@/utils/syncOutbox", () => ({
  syncOutbox: {
    enqueueApiMutation: jest.fn(),
    importLegacySource: (...args: unknown[]) => mockImportLegacySource(...args),
    listApiMutations: jest.fn(),
    countOutstanding: jest.fn(),
  },
}));

function legacyRequest(ownerId: string, id: string, title: string) {
  return {
    id,
    ownerId,
    endpoint: "/hike/hikes",
    method: "POST",
    body: { title },
    timestamp: Date.parse("2026-08-17T09:00:00.000Z"),
  };
}

describe("legacy JSON queue to SQLite outbox migration", () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    const keys = await AsyncStorage.getAllKeys();
    if (keys.length > 0) await AsyncStorage.multiRemove(keys);
    mockImportLegacySource.mockResolvedValue("imported");
  });

  it("imports every account key before removing the source bytes", async () => {
    const globalRaw = JSON.stringify([legacyRequest("owner-1", "one", "First")]);
    const ownerTwoKey = syncQueueKey("owner-2");
    const scopedRaw = JSON.stringify([legacyRequest("owner-2", "two", "Second")]);
    await AsyncStorage.setItem(LEGACY_SYNC_QUEUE_KEY, globalRaw);
    await AsyncStorage.setItem(ownerTwoKey, scopedRaw);

    await migrateLegacySyncQueues();

    const batches = mockImportLegacySource.mock.calls.map(
      ([source]) => (source as { mutations: EnqueueApiMutationInput[] }).mutations
    );
    expect(batches).toEqual([
      [expect.objectContaining({
        id: "legacy-api:one",
        idempotencyKey: "legacy-api:one",
        ownerId: "owner-1",
      })],
      [expect.objectContaining({
        id: "legacy-api:two",
        idempotencyKey: "legacy-api:two",
        ownerId: "owner-2",
      })],
    ]);
    await expect(AsyncStorage.getItem(LEGACY_SYNC_QUEUE_KEY)).resolves.toBeNull();
    await expect(AsyncStorage.getItem(ownerTwoKey)).resolves.toBeNull();
  });

  it("retains JSON when the transactional import fails", async () => {
    const raw = JSON.stringify([legacyRequest("owner-1", "one", "Keep")]);
    await AsyncStorage.setItem(LEGACY_SYNC_QUEUE_KEY, raw);
    mockImportLegacySource.mockRejectedValueOnce(new Error("transaction rolled back"));

    await expect(migrateLegacySyncQueues()).rejects.toThrow("transaction rolled back");
    await expect(AsyncStorage.getItem(LEGACY_SYNC_QUEUE_KEY)).resolves.toBe(raw);
  });

  it("retries with the same stable identities after a crash between commit and delete", async () => {
    const raw = JSON.stringify([legacyRequest("owner-1", "stable", "Stable")]);
    await AsyncStorage.setItem(LEGACY_SYNC_QUEUE_KEY, raw);
    const removeItem = AsyncStorage.removeItem as jest.MockedFunction<typeof AsyncStorage.removeItem>;
    const originalRemove = removeItem.getMockImplementation();
    expect(originalRemove).toBeDefined();
    removeItem.mockImplementationOnce(async () => {
      throw new Error("simulated crash");
    });

    await expect(migrateLegacySyncQueues()).rejects.toThrow("simulated crash");
    await expect(AsyncStorage.getItem(LEGACY_SYNC_QUEUE_KEY)).resolves.toBe(raw);
    await migrateLegacySyncQueues();

    expect(mockImportLegacySource).toHaveBeenCalledTimes(2);
    const first = mockImportLegacySource.mock.calls[0][0] as {
      sourceHash: string;
      mutations: EnqueueApiMutationInput[];
    };
    const second = mockImportLegacySource.mock.calls[1][0] as typeof first;
    expect(second.sourceHash).toBe(first.sourceHash);
    expect(second.mutations).toEqual(first.mutations);
    await expect(AsyncStorage.getItem(LEGACY_SYNC_QUEUE_KEY)).resolves.toBeNull();
  });

  it("does not delete a source changed after its committed import", async () => {
    const key = syncQueueKey("owner-1");
    const firstRaw = JSON.stringify([legacyRequest("owner-1", "one", "First")]);
    const changedRaw = JSON.stringify([
      legacyRequest("owner-1", "one", "First"),
      legacyRequest("owner-1", "two", "Arrived concurrently"),
    ]);
    await AsyncStorage.setItem(key, firstRaw);
    mockImportLegacySource.mockImplementationOnce(async () => {
      await AsyncStorage.setItem(key, changedRaw);
      return "imported";
    });

    await migrateLegacySyncQueues();

    await expect(AsyncStorage.getItem(key)).resolves.toBe(changedRaw);
  });

  it("quarantines malformed and cross-owner entries instead of importing them", async () => {
    const key = syncQueueKey("owner-1");
    const valid = legacyRequest("owner-1", "valid", "Valid");
    const wrongOwner = legacyRequest("owner-2", "wrong", "Wrong owner");
    await AsyncStorage.setItem(key, JSON.stringify([valid, wrongOwner, { nope: true }]));

    await migrateLegacySyncQueues();

    expect(mockImportLegacySource).toHaveBeenCalledWith(expect.objectContaining({
      sourceRaw: expect.any(String),
      mutations: [expect.objectContaining({ ownerId: "owner-1", id: "legacy-api:valid" })],
      evidence: expect.any(Array),
    }));
    const source = mockImportLegacySource.mock.calls[0][0] as {
      evidence: { reason: string }[];
    };
    expect(source.evidence.map(({ reason }) => reason)).toEqual(
      expect.arrayContaining(["owner_key_mismatch", "unowned_legacy_entry"])
    );
    await expect(AsyncStorage.getItem(key)).resolves.toBeNull();
  });

  it("quarantines invalid IDs and endpoints without blocking valid entries", async () => {
    const key = syncQueueKey("owner-1");
    await AsyncStorage.setItem(key, JSON.stringify([
      legacyRequest("owner-1", "valid", "Valid"),
      { ...legacyRequest("owner-1", " bad ", "Bad ID") },
      { ...legacyRequest("owner-1", "bad-endpoint", "Bad endpoint"), endpoint: "relative" },
      { ...legacyRequest("owner-1", "scheme-relative", "Bad endpoint"), endpoint: "//evil" },
      { ...legacyRequest("owner-1", "query", "Bad endpoint"), endpoint: "/x?y" },
      { ...legacyRequest("owner-1", "fragment", "Bad endpoint"), endpoint: "/x#y" },
      { ...legacyRequest("owner-1", "backslash", "Bad endpoint"), endpoint: "/x\\y" },
      { ...legacyRequest("owner-1", "control", "Bad endpoint"), endpoint: "/x\u0000y" },
    ]));

    await migrateLegacySyncQueues();

    const source = mockImportLegacySource.mock.calls[0][0] as {
      mutations: EnqueueApiMutationInput[];
      evidence: { reason: string }[];
    };
    expect(source.mutations).toEqual([
      expect.objectContaining({ id: "legacy-api:valid" }),
    ]);
    expect(source.evidence.filter(({ reason }) => reason === "malformed_entry")).toHaveLength(7);
    await expect(AsyncStorage.getItem(key)).resolves.toBeNull();
  });
});
