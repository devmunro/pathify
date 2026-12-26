import type { OutboxCommandV1 } from "@/utils/database/outboxCodec";
import type {
  ClaimNextOutboxInput,
  ClaimPointBatchInput,
  OutboxLeaseFence,
  OutboxRecord,
  PointBatchClaim,
  PointBatchLeaseFence,
  ReactivateSupportedOutboxCommandsInput,
  RecoverExpiredOutboxClaimsInput,
} from "@/utils/database/outboxRepository";
import type {
  PointBatchReceiptV1,
  PointBatchRequestV1,
} from "@/utils/pointBatchProtocol";
import {
  SerialSyncWorker,
  type SyncWorkerOutbox,
} from "@/utils/syncWorker";

const NOW = Date.parse("2026-08-17T09:00:00.000Z");
const HIKE_ID = "b39ca3a8-29b8-4fcf-836a-eba8e4b213e0";
const DEVICE_ID = "3ab763ef-9e4b-4e39-899f-63dd813a1037";

function pointCommand(sequence: number): OutboxCommandV1 {
  return {
    version: 1,
    kind: "recorder_point_create",
    ownerId: "owner-a",
    hikeId: HIKE_ID,
    body: { owner_id: "owner-a", hikeId: HIKE_ID, sequence },
  };
}

function pointRow(sequence: number): OutboxRecord {
  return {
    id: `point-${sequence}`,
    ownerId: "owner-a",
    idempotencyKey: `point-${sequence}`,
    hikeId: HIKE_ID,
    commandKind: "recorder_point_create",
    payloadVersion: 1,
    command: pointCommand(sequence),
    status: "pending",
    attemptCount: 0,
    nextAttemptAt: null,
    leaseToken: null,
    leaseExpiresAt: null,
    lastError: null,
    dependsOnId: "create",
    priority: 100,
    sequenceNumber: sequence,
    completedAt: null,
    createdAt: "2026-08-17T08:00:00.000Z",
    updatedAt: "2026-08-17T08:00:00.000Z",
  };
}

function request(batchId: string): PointBatchRequestV1 {
  return {
    batch_id: batchId,
    device_session_id: DEVICE_ID,
    first_sequence: 0,
    last_sequence: 1,
    checksum: "a".repeat(64),
    points: [0, 1].map((sequence) => ({
      schema_version: 1 as const,
      id: `${HIKE_ID}:${DEVICE_ID}:${sequence}`,
      hike_id: HIKE_ID,
      device_session_id: DEVICE_ID,
      sequence,
      segment_id: "segment-a",
      lat: 51.5,
      lng: -0.12,
      altitude: null,
      observed_at: new Date(NOW + sequence * 1_000).toISOString(),
      received_at: new Date(NOW + sequence * 1_000).toISOString(),
      horizontal_accuracy_m: null,
      vertical_accuracy_m: null,
      speed_m_s: null,
      heading_degrees: null,
      accepted: true,
      rejection_reason: null,
      processing_version: "point-validation-v2",
      provider_timestamp_raw: null,
      normalization_error: null,
    })),
  };
}

function receipt(batch: PointBatchRequestV1): PointBatchReceiptV1 {
  return {
    batch_id: batch.batch_id,
    device_session_id: batch.device_session_id,
    first_sequence: batch.first_sequence,
    last_sequence: batch.last_sequence,
    point_count: batch.points.length,
    accepted_count: batch.points.length,
    rejected_count: 0,
    checksum: batch.checksum,
  };
}

class BatchWorkerOutbox implements SyncWorkerOutbox {
  readonly rows = [pointRow(0), pointRow(1)];
  readonly proposedBatchIds: string[] = [];
  readonly proofPendingWrites: boolean[] = [];
  stableBatch: PointBatchRequestV1 | null = null;
  requiresProof = false;
  acknowledgeCalls = 0;

  async recoverExpiredClaims(_input: RecoverExpiredOutboxClaimsInput): Promise<number> {
    return 0;
  }

  async reactivateSupportedCommands(_input: ReactivateSupportedOutboxCommandsInput): Promise<number> {
    return 0;
  }

  async claimPointBatch(input: ClaimPointBatchInput): Promise<PointBatchClaim | null> {
    this.proposedBatchIds.push(input.batchId);
    const eligible = this.rows.filter((row) => (
      row.status === "pending"
      && (row.nextAttemptAt === null || row.nextAttemptAt <= input.now)
    ));
    if (eligible.length === 0) return null;
    this.stableBatch ??= request(input.batchId);
    for (const row of eligible) {
      row.status = "processing";
      row.attemptCount += 1;
      row.leaseToken = input.leaseToken;
      row.leaseExpiresAt = input.leaseExpiresAt;
      row.nextAttemptAt = null;
      row.updatedAt = input.now;
    }
    return {
      ownerId: "owner-a",
      hikeId: HIKE_ID,
      batch: this.stableBatch,
      records: eligible,
      requiresProof: this.requiresProof,
    };
  }

  async claimNext(_input: ClaimNextOutboxInput): Promise<OutboxRecord | null> {
    return null;
  }

  async acknowledgePointBatch(
    fence: PointBatchLeaseFence,
    proof: PointBatchReceiptV1
  ): Promise<void> {
    this.fenced(fence);
    if (!this.stableBatch || proof.batch_id !== this.stableBatch.batch_id) {
      throw new Error("wrong proof");
    }
    this.acknowledgeCalls += 1;
    for (const row of this.rows) {
      row.status = "succeeded";
      row.leaseToken = null;
      row.leaseExpiresAt = null;
      row.completedAt = fence.updatedAt;
      row.updatedAt = fence.updatedAt;
    }
  }

  async reschedulePointBatch(
    fence: PointBatchLeaseFence,
    nextAttemptAt: string,
    error: string,
    proofPending: boolean
  ): Promise<void> {
    this.fenced(fence);
    this.proofPendingWrites.push(proofPending);
    this.requiresProof = proofPending;
    for (const row of this.rows) {
      row.status = "pending";
      row.leaseToken = null;
      row.leaseExpiresAt = null;
      row.nextAttemptAt = nextAttemptAt;
      row.lastError = error;
      row.updatedAt = fence.updatedAt;
    }
  }

  async failPointBatch(fence: PointBatchLeaseFence, error: string): Promise<void> {
    this.fenced(fence);
    for (const row of this.rows) {
      row.status = "failed";
      row.leaseToken = null;
      row.leaseExpiresAt = null;
      row.nextAttemptAt = null;
      row.lastError = error;
      row.updatedAt = fence.updatedAt;
    }
  }

  async acknowledge(_fence: OutboxLeaseFence): Promise<void> {
    throw new Error("single-row acknowledgement was not expected");
  }

  async reschedule(
    _fence: OutboxLeaseFence,
    _nextAttemptAt: string,
    _error: string
  ): Promise<void> {
    throw new Error("single-row reschedule was not expected");
  }

  async fail(_fence: OutboxLeaseFence, _error: string): Promise<void> {
    throw new Error("single-row failure was not expected");
  }

  async countOutstanding(ownerId: string): Promise<number> {
    return this.rows.filter((row) => (
      row.ownerId === ownerId && row.status !== "succeeded"
    )).length;
  }

  private fenced(fence: PointBatchLeaseFence): void {
    if (
      !this.stableBatch
      || fence.ownerId !== "owner-a"
      || fence.batchId !== this.stableBatch.batch_id
      || fence.members.length !== this.rows.length
      || this.rows.some((row) => (
        row.status !== "processing"
        || row.leaseToken !== fence.leaseToken
        || !fence.members.some((member) => (
          member.id === row.id && member.attemptCount === row.attemptCount
        ))
      ))
    ) {
      throw new Error("stale point batch fence");
    }
  }
}

function worker(
  outbox: BatchWorkerOutbox,
  handler: jest.Mock,
  options: {
    now?: () => number;
    isOwnerCurrent?: () => Promise<boolean>;
  } = {}
): SerialSyncWorker {
  let batchCounter = 0;
  return new SerialSyncWorker({
    outbox,
    registry: {},
    pointBatchHandler: handler,
    isOwnerCurrent: options.isOwnerCurrent ?? (async () => true),
    isAppActive: () => true,
    isNetworkReachable: async () => true,
    now: options.now ?? (() => NOW),
    random: () => 0.5,
    createLeaseToken: () => "batch-lease",
    createBatchId: () => `${++batchCounter === 1
      ? "ed6e8b7d-ea98-4fe9-9480-fbc73ea5904f"
      : "7cc2e363-dbc6-4cec-936d-2a58da22bed4"}`,
    mutex: { active: null },
    retryBaseMs: 1_000,
    retryCapMs: 5_000,
  });
}

describe("PATH-033 point batch worker fencing", () => {
  it("acknowledges every member atomically from one exact receipt", async () => {
    const outbox = new BatchWorkerOutbox();
    const handler = jest.fn(async (claim: PointBatchClaim) => ({
      kind: "success" as const,
      status: 200,
      proof: receipt(claim.batch),
    }));

    await expect(worker(outbox, handler).processQueue("owner-a")).resolves.toMatchObject({
      attempted: 2, synced: 2, remaining: 0, status: "completed",
    });
    expect(outbox.acknowledgeCalls).toBe(1);
    expect(outbox.rows.every((row) => row.status === "succeeded")).toBe(true);
  });

  it("keeps the batch UUID stable and proof-pending across a lost response retry", async () => {
    let now = NOW;
    const outbox = new BatchWorkerOutbox();
    const seen: string[] = [];
    const handler = jest.fn(async (claim: PointBatchClaim) => {
      seen.push(claim.batch.batch_id);
      return seen.length === 1
        ? { kind: "retryable" as const, error: "durable_sync_transport_timeout" }
        : { kind: "success" as const, status: 200, proof: receipt(claim.batch) };
    });
    const syncWorker = worker(outbox, handler, { now: () => now });

    const first = await syncWorker.processQueue("owner-a");
    expect(first).toMatchObject({ status: "retry_scheduled", synced: 0 });
    now = first.nextRetryAt!;
    await expect(syncWorker.processQueue("owner-a")).resolves.toMatchObject({
      status: "completed", synced: 2, remaining: 0,
    });
    expect(outbox.proposedBatchIds).toEqual([
      "ed6e8b7d-ea98-4fe9-9480-fbc73ea5904f",
      "7cc2e363-dbc6-4cec-936d-2a58da22bed4",
      "7cc2e363-dbc6-4cec-936d-2a58da22bed4",
    ]);
    expect(seen).toEqual([
      "ed6e8b7d-ea98-4fe9-9480-fbc73ea5904f",
      "ed6e8b7d-ea98-4fe9-9480-fbc73ea5904f",
    ]);
    expect(outbox.proofPendingWrites).toEqual([true]);
    expect(outbox.rows.map((row) => row.attemptCount)).toEqual([2, 2]);
  });

  it.each([
    { boundary: "before send", switchAt: 5, sends: 0, proofPending: false },
    { boundary: "after response/proof", switchAt: 6, sends: 1, proofPending: true },
  ])("owner-fences a point batch $boundary", async ({ switchAt, sends, proofPending }) => {
    let ownerChecks = 0;
    const outbox = new BatchWorkerOutbox();
    const handler = jest.fn(async (claim: PointBatchClaim) => ({
      kind: "success" as const,
      status: 200,
      proof: receipt(claim.batch),
    }));
    const syncWorker = worker(outbox, handler, {
      isOwnerCurrent: async () => ++ownerChecks < switchAt,
    });

    await expect(syncWorker.processQueue("owner-a")).resolves.toMatchObject({
      status: "owner_changed", synced: 0,
    });
    expect(handler).toHaveBeenCalledTimes(sends);
    expect(outbox.acknowledgeCalls).toBe(0);
    expect(outbox.proofPendingWrites).toEqual([proofPending]);
    expect(outbox.rows.every((row) => row.status === "pending")).toBe(true);
  });
});
