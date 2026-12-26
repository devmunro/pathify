import type { OutboxCommandKind, OutboxCommandV1 } from "@/utils/database/outboxCodec";
import type {
  ClaimNextOutboxInput,
  ClaimPointBatchInput,
  OutboxLeaseFence,
  OutboxRecord,
  PointBatchLeaseFence,
  ReactivateSupportedOutboxCommandsInput,
  RecoverExpiredOutboxClaimsInput,
} from "@/utils/database/outboxRepository";
import type { PointBatchReceiptV1 } from "@/utils/pointBatchProtocol";
import type { CompletedHikeSyncProof } from "@/utils/completionPublication";
import {
  calculateFullJitterDelay,
  getGlobalSyncWorkerMutex,
  SerialSyncWorker,
  type SyncCommandRegistry,
  type SyncWorkerOutbox,
} from "@/utils/syncWorker";

const NOW = Date.parse("2026-08-17T09:00:00.000Z");
const HIKE_ID = "b39ca3a8-29b8-4fcf-836a-eba8e4b213e0";

function command(kind: "recorder_hike_create" | "recorder_point_create" = "recorder_hike_create"): OutboxCommandV1 {
  if (kind === "recorder_point_create") {
    return {
      version: 1,
      kind,
      ownerId: "owner-a",
      hikeId: HIKE_ID,
      body: { owner_id: "owner-a", hikeId: HIKE_ID, sequence: 0 },
    };
  }
  return {
    version: 1,
    kind,
    ownerId: "owner-a",
    hikeId: HIKE_ID,
    body: {
      owner_id: "owner-a",
      client_hike_id: HIKE_ID,
      title: "Recorded hike",
      description: "",
      start_time: "2026-08-17T09:00:00.000Z",
      route_id: null,
      route_version: null,
    },
  };
}

function row(
  id: string,
  kind: "recorder_hike_create" | "recorder_point_create" = "recorder_hike_create",
  status: "pending" | "processing" | "succeeded" | "failed" = "pending"
): OutboxRecord {
  const payload = command(kind);
  return {
    id,
    ownerId: "owner-a",
    idempotencyKey: id,
    hikeId: HIKE_ID,
    commandKind: kind,
    payloadVersion: 1,
    command: payload,
    status,
    attemptCount: status === "processing" ? 1 : 0,
    nextAttemptAt: null,
    leaseToken: status === "processing" ? "old-lease" : null,
    leaseExpiresAt: status === "processing" ? "2026-08-17T08:59:00.000Z" : null,
    lastError: null,
    dependsOnId: null,
    priority: kind === "recorder_hike_create" ? 0 : 100,
    sequenceNumber: kind === "recorder_point_create" ? 0 : null,
    completedAt: status === "succeeded" ? "2026-08-17T09:00:00.000Z" : null,
    createdAt: "2026-08-17T08:00:00.000Z",
    updatedAt: "2026-08-17T08:00:00.000Z",
  };
}

class MemoryWorkerOutbox implements SyncWorkerOutbox {
  recoverCalls = 0;
  claimCalls = 0;
  acknowledgeCalls = 0;
  finalizationGroupAcknowledgeCalls = 0;
  rescheduleCalls = 0;
  failCalls = 0;

  constructor(readonly rows: OutboxRecord[]) {}

  async recoverExpiredClaims(input: RecoverExpiredOutboxClaimsInput): Promise<number> {
    this.recoverCalls += 1;
    let recovered = 0;
    for (const candidate of this.rows) {
      if (
        candidate.ownerId === input.ownerId
        && candidate.status === "processing"
        && candidate.leaseExpiresAt !== null
        && candidate.leaseExpiresAt <= input.now
      ) {
        candidate.status = "pending";
        candidate.leaseToken = null;
        candidate.leaseExpiresAt = null;
        candidate.nextAttemptAt = input.now;
        candidate.lastError = input.error ?? "sync lease expired before the attempt completed";
        candidate.updatedAt = input.now;
        recovered += 1;
      }
    }
    return recovered;
  }

  async reactivateSupportedCommands(input: ReactivateSupportedOutboxCommandsInput): Promise<number> {
    let reactivated = 0;
    for (const candidate of this.rows) {
      if (
        candidate.ownerId === input.ownerId
        && candidate.status === "failed"
        && input.commandKinds.includes(candidate.commandKind)
        && candidate.lastError === `unsupported_command_kind:${candidate.commandKind}`
      ) {
        candidate.status = "pending";
        candidate.lastError = null;
        candidate.nextAttemptAt = input.now;
        candidate.updatedAt = input.now;
        reactivated += 1;
      }
    }
    return reactivated;
  }

  async claimNext(input: ClaimNextOutboxInput): Promise<OutboxRecord | null> {
    this.claimCalls += 1;
    const candidate = this.rows
      .filter((entry) => entry.ownerId === input.ownerId && entry.status === "pending")
      .filter((entry) => entry.nextAttemptAt === null || entry.nextAttemptAt <= input.now)
      .sort((left, right) => left.priority - right.priority || left.id.localeCompare(right.id))[0];
    if (!candidate) return null;
    candidate.status = "processing";
    candidate.attemptCount += 1;
    candidate.leaseToken = input.leaseToken;
    candidate.leaseExpiresAt = input.leaseExpiresAt;
    candidate.lastError = null;
    candidate.updatedAt = input.now;
    return candidate;
  }

  async claimPointBatch(_input: ClaimPointBatchInput): Promise<null> {
    return null;
  }

  async acknowledgePointBatch(
    _fence: PointBatchLeaseFence,
    _proof: PointBatchReceiptV1
  ): Promise<void> {
    throw new Error("This single-command test outbox does not claim point batches.");
  }

  async reschedulePointBatch(
    _fence: PointBatchLeaseFence,
    _nextAttemptAt: string,
    _error: string,
    _proofPending: boolean
  ): Promise<void> {
    throw new Error("This single-command test outbox does not claim point batches.");
  }

  async failPointBatch(_fence: PointBatchLeaseFence, _error: string): Promise<void> {
    throw new Error("This single-command test outbox does not claim point batches.");
  }

  async acknowledge(fence: OutboxLeaseFence): Promise<void> {
    const candidate = this.fenced(fence);
    this.acknowledgeCalls += 1;
    candidate.status = "succeeded";
    candidate.leaseToken = null;
    candidate.leaseExpiresAt = null;
    candidate.completedAt = fence.updatedAt;
    candidate.updatedAt = fence.updatedAt;
  }

  async acknowledgeRecorderFinalizationGroup(
    fence: OutboxLeaseFence,
    _proof: CompletedHikeSyncProof
  ): Promise<void> {
    const candidate = this.fenced(fence);
    this.finalizationGroupAcknowledgeCalls += 1;
    candidate.status = "succeeded";
    candidate.leaseToken = null;
    candidate.leaseExpiresAt = null;
    candidate.completedAt = fence.updatedAt;
    candidate.updatedAt = fence.updatedAt;
  }

  async reschedule(fence: OutboxLeaseFence, nextAttemptAt: string, error: string): Promise<void> {
    const candidate = this.fenced(fence);
    this.rescheduleCalls += 1;
    candidate.status = "pending";
    candidate.leaseToken = null;
    candidate.leaseExpiresAt = null;
    candidate.nextAttemptAt = nextAttemptAt;
    candidate.lastError = error;
    candidate.updatedAt = fence.updatedAt;
  }

  async fail(fence: OutboxLeaseFence, error: string): Promise<void> {
    const candidate = this.fenced(fence);
    this.failCalls += 1;
    candidate.status = "failed";
    candidate.leaseToken = null;
    candidate.leaseExpiresAt = null;
    candidate.nextAttemptAt = null;
    candidate.lastError = error;
    candidate.updatedAt = fence.updatedAt;
  }

  async countOutstanding(ownerId: string): Promise<number> {
    return this.rows.filter((entry) => (
      entry.ownerId === ownerId && ["pending", "processing", "failed"].includes(entry.status)
    )).length;
  }

  private fenced(fence: OutboxLeaseFence): OutboxRecord {
    const candidate = this.rows.find((entry) => entry.ownerId === fence.ownerId && entry.id === fence.id);
    if (
      !candidate
      || candidate.status !== "processing"
      || candidate.leaseToken !== fence.leaseToken
      || candidate.attemptCount !== fence.attemptCount
    ) {
      throw new Error("stale attempt fence");
    }
    return candidate;
  }
}

function createWorker(
  outbox: MemoryWorkerOutbox,
  options: {
    registry?: SyncCommandRegistry;
    isOwnerCurrent?: (ownerId: string) => Promise<boolean>;
    isAppActive?: () => boolean;
    isNetworkReachable?: () => Promise<boolean>;
    now?: () => number;
    random?: () => number;
    mutex?: { active: null };
    publish?: (notification: { ownerId: string; count: number; state?: string }) => void;
  } = {}
): SerialSyncWorker {
  return new SerialSyncWorker({
    outbox,
    registry: options.registry ?? {
      recorder_hike_create: jest.fn().mockResolvedValue({ kind: "success", status: 200 }),
    },
    isOwnerCurrent: options.isOwnerCurrent ?? (async () => true),
    isAppActive: options.isAppActive ?? (() => true),
    isNetworkReachable: options.isNetworkReachable ?? (async () => true),
    now: options.now ?? (() => NOW),
    random: options.random ?? (() => 0.5),
    createLeaseToken: () => "lease-new",
    publish: options.publish,
    mutex: options.mutex ?? { active: null },
    retryBaseMs: 1_000,
    retryCapMs: 5_000,
  });
}

describe("PATH-029 serial sync worker", () => {
  it("uses one global lease across worker instances and coalesces concurrent runs", async () => {
    const globalMutex = getGlobalSyncWorkerMutex();
    globalMutex.active = null;
    const outbox = new MemoryWorkerOutbox([row("create")]);
    let resolveTransport!: () => void;
    const transportGate = new Promise<void>((resolve) => { resolveTransport = resolve; });
    const handler = jest.fn(async () => {
      await transportGate;
      return { kind: "success", status: 200 } as const;
    });
    const dependencies = {
      outbox,
      registry: { recorder_hike_create: handler },
      isOwnerCurrent: async () => true,
      isAppActive: () => true,
      isNetworkReachable: async () => true,
      now: () => NOW,
      random: () => 0.5,
      createLeaseToken: () => "global-lease",
    };
    const firstWorker = new SerialSyncWorker(dependencies);
    const secondWorker = new SerialSyncWorker(dependencies);
    const first = firstWorker.processQueue("owner-a");
    const second = secondWorker.processQueue("owner-a");
    await Promise.resolve();
    resolveTransport();

    await expect(Promise.all([first, second])).resolves.toEqual([
      expect.objectContaining({ synced: 1, remaining: 0 }),
      expect.objectContaining({ synced: 1, remaining: 0 }),
    ]);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(outbox.acknowledgeCalls).toBe(1);
    globalMutex.active = null;
  });

  it("uses the atomic grouped acknowledgement supplied by a v2 completion response", async () => {
    const outbox = new MemoryWorkerOutbox([row("finalize")]);
    const proof = { client_hike_id: HIKE_ID } as CompletedHikeSyncProof;
    const worker = createWorker(outbox, {
      registry: {
        recorder_hike_create: jest.fn().mockResolvedValue({
          kind: "success",
          status: 200,
          acknowledgement: { kind: "recorder_finalization_v2", proof },
        }),
      },
    });

    await expect(worker.processQueue("owner-a")).resolves.toMatchObject({ synced: 1, remaining: 0 });
    expect(outbox.finalizationGroupAcknowledgeCalls).toBe(1);
    expect(outbox.acknowledgeCalls).toBe(0);
  });

  it("recovers only an expired lease and invalidates its old attempt fence", async () => {
    const stale = row("create", "recorder_hike_create", "processing");
    const outbox = new MemoryWorkerOutbox([stale]);
    const worker = createWorker(outbox);

    await expect(worker.processQueue("owner-a")).resolves.toMatchObject({
      recovered: 1, attempted: 1, synced: 1, remaining: 0,
    });
    expect(stale.attemptCount).toBe(2);
    await expect(outbox.acknowledge({
      ownerId: "owner-a",
      id: "create",
      leaseToken: "old-lease",
      attemptCount: 1,
      updatedAt: "2026-08-17T09:01:00.000Z",
    })).rejects.toThrow("stale attempt fence");
  });

  it("uses capped exponential full jitter and persists the exact retry time", async () => {
    expect(calculateFullJitterDelay(1, 1_000, 5_000, 0.5)).toBe(500);
    expect(calculateFullJitterDelay(20, 1_000, 5_000, 0.999)).toBe(4_995);
    const retrying = row("create");
    retrying.attemptCount = 10;
    const outbox = new MemoryWorkerOutbox([retrying]);
    const worker = createWorker(outbox, {
      random: () => 0.999,
      registry: {
        recorder_hike_create: jest.fn().mockResolvedValue({
          kind: "retryable", error: "durable_sync_transport_network_failure",
        }),
      },
    });

    await expect(worker.processQueue("owner-a")).resolves.toMatchObject({
      status: "retry_scheduled",
      reason: "retryable_error",
      nextRetryAt: NOW + 4_995,
    });
    expect(retrying.nextAttemptAt).toBe(new Date(NOW + 4_995).toISOString());
  });

  it.each([
    { label: "before recovery", switchAt: 2, claims: 0, sends: 0 },
    { label: "before claim", switchAt: 4, claims: 0, sends: 0 },
    { label: "before transport", switchAt: 5, claims: 1, sends: 0 },
    { label: "before acknowledge", switchAt: 6, claims: 1, sends: 1 },
  ])("stops safely when owner changes $label", async ({ switchAt, claims, sends }) => {
    let checks = 0;
    const outbox = new MemoryWorkerOutbox([row("create")]);
    const handler = jest.fn().mockResolvedValue({ kind: "success", status: 200 });
    const worker = createWorker(outbox, {
      registry: { recorder_hike_create: handler },
      isOwnerCurrent: async () => {
        checks += 1;
        return checks < switchAt;
      },
    });

    await expect(worker.processQueue("owner-a")).resolves.toMatchObject({
      status: "owner_changed", reason: "owner_changed", synced: 0,
    });
    expect(outbox.claimCalls).toBe(claims);
    expect(handler).toHaveBeenCalledTimes(sends);
    expect(outbox.acknowledgeCalls).toBe(0);
    expect(outbox.rows[0].status).toBe("pending");
  });

  it("does not recover or claim while inactive/offline and stops further sends on backgrounding", async () => {
    const inactiveOutbox = new MemoryWorkerOutbox([row("inactive")]);
    await expect(createWorker(inactiveOutbox, { isAppActive: () => false }).processQueue("owner-a"))
      .resolves.toMatchObject({ status: "paused", reason: "inactive" });
    expect(inactiveOutbox.recoverCalls).toBe(0);
    expect(inactiveOutbox.claimCalls).toBe(0);

    const offlineOutbox = new MemoryWorkerOutbox([row("offline")]);
    await expect(createWorker(offlineOutbox, { isNetworkReachable: async () => false }).processQueue("owner-a"))
      .resolves.toMatchObject({ status: "paused", reason: "offline" });
    expect(offlineOutbox.recoverCalls).toBe(0);
    expect(offlineOutbox.claimCalls).toBe(0);

    let active = true;
    const backgroundOutbox = new MemoryWorkerOutbox([row("one"), row("two")]);
    const handler = jest.fn(async () => {
      active = false;
      return { kind: "success", status: 200 } as const;
    });
    const result = await createWorker(backgroundOutbox, {
      isAppActive: () => active,
      registry: { recorder_hike_create: handler },
    }).processQueue("owner-a");
    expect(result).toMatchObject({ status: "paused", reason: "inactive", synced: 1, remaining: 1 });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("publishes owner-tagged truthful count and paused/synced states", async () => {
    const publish = jest.fn();
    const offlineOutbox = new MemoryWorkerOutbox([row("offline-event")]);
    await createWorker(offlineOutbox, {
      isNetworkReachable: async () => false,
      publish,
    }).processQueue("owner-a");
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({
      ownerId: "owner-a", count: 1, state: "paused",
    }));

    const successOutbox = new MemoryWorkerOutbox([row("success-event")]);
    await createWorker(successOutbox, { publish }).processQueue("owner-a");
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({
      ownerId: "owner-a", count: 0, state: "synced",
    }));
  });

  it("retries the same idempotent identity after a lost response and then acknowledges", async () => {
    let now = NOW;
    const outbox = new MemoryWorkerOutbox([row("stable-command")]);
    const handler = jest.fn()
      .mockResolvedValueOnce({ kind: "retryable", error: "durable_sync_transport_network_failure" })
      .mockResolvedValueOnce({ kind: "success", status: 200 });
    const worker = createWorker(outbox, {
      registry: { recorder_hike_create: handler },
      now: () => now,
      random: () => 0.5,
    });

    const first = await worker.processQueue("owner-a");
    expect(first).toMatchObject({ status: "retry_scheduled", synced: 0 });
    now = first.nextRetryAt!;
    await expect(worker.processQueue("owner-a")).resolves.toMatchObject({
      status: "completed", synced: 1, remaining: 0,
    });
    expect(handler.mock.calls.map(([entry]: [OutboxRecord]) => entry.id)).toEqual([
      "stable-command", "stable-command",
    ]);
    expect(outbox.rows[0].attemptCount).toBe(2);
  });

  it("keeps unsupported facts visible and reactivates them when a handler is registered", async () => {
    const point = row("point", "recorder_point_create");
    const outbox = new MemoryWorkerOutbox([point]);
    await expect(createWorker(outbox).processQueue("owner-a")).resolves.toMatchObject({
      status: "blocked", reason: "unsupported_command", remaining: 1,
    });
    expect(point).toMatchObject({
      status: "failed", lastError: "unsupported_command_kind:recorder_point_create",
    });
    expect(outbox.acknowledgeCalls).toBe(0);

    const pointHandler = jest.fn().mockResolvedValue({ kind: "success", status: 200 });
    await expect(createWorker(outbox, {
      registry: { recorder_point_create: pointHandler },
    }).processQueue("owner-a")).resolves.toMatchObject({ synced: 1, remaining: 0 });
    expect(pointHandler).toHaveBeenCalledTimes(1);
  });
});
