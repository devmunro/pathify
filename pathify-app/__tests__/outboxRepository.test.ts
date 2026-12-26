import {
  OutboxConflictError,
  OutboxFenceError,
  OutboxRepository,
  type EnqueueOutboxCommandInput,
  type OutboxDatabase,
  type OutboxSqlResult,
  type OutboxTransaction,
} from "@/utils/database/outboxRepository";
import type { OutboxCommandV1 } from "@/utils/database/outboxCodec";
import { createHash } from "node:crypto";

const mockCreateHash = createHash;
jest.mock("expo-crypto", () => ({
  CryptoDigestAlgorithm: { SHA256: "SHA-256" },
  digestStringAsync: async (_algorithm: string, value: string) =>
    mockCreateHash("sha256").update(value, "utf8").digest("hex"),
}));

const NOW = "2026-07-12T09:00:00.000Z";
const LATER = "2026-07-12T09:01:00.000Z";
const HIKE_ID = "b39ca3a8-29b8-4fcf-836a-eba8e4b213e0";

type TestRow = {
  owner_id: string;
  id: string;
  idempotency_key: string;
  hike_id: string | null;
  command_kind: string;
  payload_version: number;
  payload_json: string;
  status: "pending" | "processing" | "succeeded" | "failed";
  attempt_count: number;
  next_attempt_at: string | null;
  lease_token: string | null;
  lease_expires_at: string | null;
  last_error: string | null;
  depends_on_id: string | null;
  priority: number;
  sequence_number: number | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
};

type Receipt = {
  source_key: string;
  source_hash: string;
  owner_id: string | null;
  source_raw: string;
  accepted_count: number;
  rejected_count: number;
  imported_at: string;
};

type Evidence = {
  source_key: string;
  source_hash: string;
  entry_index: number;
  reason: string;
  raw_entry: string;
};

type TestBatch = {
  owner_id: string;
  batch_id: string;
  hike_id: string;
  device_session_id: string;
  first_sequence: number;
  last_sequence: number;
  point_count: number;
  accepted_count: number;
  rejected_count: number;
  checksum: string;
  request_json: string;
  status: "ready" | "processing" | "proof_pending" | "succeeded" | "failed";
  last_error: string | null;
  created_at: string;
  updated_at: string;
  proven_at: string | null;
};

type TestBatchMember = {
  owner_id: string;
  batch_id: string;
  outbox_id: string;
  sequence_number: number;
};

const changed = (changes: number): OutboxSqlResult => ({ changes, lastInsertRowId: 0 });

class MemoryOutboxDatabase implements OutboxDatabase {
  rows: TestRow[] = [];
  receipts: Receipt[] = [];
  evidence: Evidence[] = [];
  transactionCount = 0;
  failOnEvidence = false;

  async runAsync(sql: string, ...params: unknown[]): Promise<OutboxSqlResult> {
    if (sql.includes("INSERT INTO sync_outbox")) {
      const ownerId = String(params[0]);
      const id = String(params[1]);
      const idempotencyKey = String(params[2]);
      if (this.rows.some((row) => (
        row.owner_id === ownerId && (row.id === id || row.idempotency_key === idempotencyKey)
      ))) return changed(0);
      this.rows.push({
        owner_id: ownerId,
        id,
        idempotency_key: idempotencyKey,
        hike_id: params[3] === null ? null : String(params[3]),
        command_kind: String(params[4]),
        payload_version: Number(params[5]),
        payload_json: String(params[6]),
        status: "pending",
        attempt_count: 0,
        next_attempt_at: params[7] === null ? null : String(params[7]),
        lease_token: null,
        lease_expires_at: null,
        last_error: null,
        depends_on_id: params[8] === null ? null : String(params[8]),
        priority: Number(params[9]),
        sequence_number: params[10] === null ? null : Number(params[10]),
        completed_at: null,
        created_at: String(params[11]),
        updated_at: String(params[12]),
      });
      return changed(1);
    }
    if (sql.includes("lease_expires_at <= ?")) {
      let changes = 0;
      for (const row of this.rows) {
        if (
          row.owner_id === params[3]
          && row.status === "processing"
          && row.lease_expires_at !== null
          && row.lease_expires_at <= String(params[4])
        ) {
          row.status = "pending";
          row.lease_token = null;
          row.lease_expires_at = null;
          row.last_error = String(params[0]);
          row.next_attempt_at = String(params[1]);
          row.updated_at = String(params[2]);
          changes += 1;
        }
      }
      return changed(changes);
    }
    if (sql.includes("unsupported_command_kind:' || command_kind")) {
      const commandKinds = params.slice(3).map(String);
      let changes = 0;
      for (const row of this.rows) {
        if (
          row.owner_id === params[2]
          && row.status === "failed"
          && commandKinds.includes(row.command_kind)
          && row.last_error === `unsupported_command_kind:${row.command_kind}`
        ) {
          row.status = "pending";
          row.last_error = null;
          row.next_attempt_at = String(params[0]);
          row.updated_at = String(params[1]);
          changes += 1;
        }
      }
      return changed(changes);
    }
    if (sql.includes("completed_at = NULL") && sql.includes("status = 'failed'")) {
      const row = this.rows.find((candidate) => (
        candidate.owner_id === params[2]
        && candidate.id === params[3]
        && candidate.status === "failed"
      ));
      if (!row) return changed(0);
      row.status = "pending";
      row.lease_token = null;
      row.lease_expires_at = null;
      row.last_error = null;
      row.next_attempt_at = String(params[0]);
      row.completed_at = null;
      row.updated_at = String(params[1]);
      return changed(1);
    }
    if (sql.includes("SET status = 'processing'")) {
      const row = this.rows.find((candidate) => (
        candidate.owner_id === params[3]
        && candidate.id === params[4]
        && candidate.status === "pending"
        && candidate.attempt_count === params[5]
      ));
      if (!row) return changed(0);
      row.status = "processing";
      row.attempt_count += 1;
      row.lease_token = String(params[0]);
      row.lease_expires_at = String(params[1]);
      row.last_error = null;
      row.updated_at = String(params[2]);
      return changed(1);
    }
    if (sql.includes("SET status = 'succeeded'")) {
      const row = this.fencedRow(params, 2);
      if (!row) return changed(0);
      row.status = "succeeded";
      row.lease_token = null;
      row.lease_expires_at = null;
      row.last_error = null;
      row.next_attempt_at = null;
      row.completed_at = String(params[0]);
      row.updated_at = String(params[1]);
      return changed(1);
    }
    if (sql.includes("SET status = 'pending'")) {
      const row = this.fencedRow(params, 3);
      if (!row) return changed(0);
      row.status = "pending";
      row.lease_token = null;
      row.lease_expires_at = null;
      row.last_error = String(params[0]);
      row.next_attempt_at = String(params[1]);
      row.updated_at = String(params[2]);
      return changed(1);
    }
    if (sql.includes("SET status = 'failed'")) {
      const row = this.fencedRow(params, 2);
      if (!row) return changed(0);
      row.status = "failed";
      row.lease_token = null;
      row.lease_expires_at = null;
      row.last_error = String(params[0]);
      row.next_attempt_at = null;
      row.updated_at = String(params[1]);
      return changed(1);
    }
    if (sql.includes("INSERT INTO legacy_sync_queue_imports")) {
      this.receipts.push({
        source_key: String(params[0]),
        source_hash: String(params[1]),
        owner_id: params[2] === null ? null : String(params[2]),
        source_raw: String(params[3]),
        accepted_count: Number(params[4]),
        rejected_count: Number(params[5]),
        imported_at: String(params[6]),
      });
      return changed(1);
    }
    if (sql.includes("INSERT INTO legacy_sync_queue_import_evidence")) {
      if (this.failOnEvidence) throw new Error("simulated evidence storage failure");
      this.evidence.push({
        source_key: String(params[0]),
        source_hash: String(params[1]),
        entry_index: Number(params[2]),
        reason: String(params[3]),
        raw_entry: String(params[4]),
      });
      return changed(1);
    }
    throw new Error(`Unsupported test SQL: ${sql}`);
  }

  private fencedRow(params: readonly unknown[], prefixCount: number): TestRow | undefined {
    return this.rows.find((candidate) => (
      candidate.owner_id === params[prefixCount]
      && candidate.id === params[prefixCount + 1]
      && candidate.status === "processing"
      && candidate.lease_token === params[prefixCount + 2]
      && candidate.attempt_count === params[prefixCount + 3]
    ));
  }

  async getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null> {
    if (sql.includes("FROM legacy_sync_queue_imports")) {
      return (this.receipts.find((receipt) => (
        receipt.source_key === params[0] && receipt.source_hash === params[1]
      )) ?? null) as T | null;
    }
    if (sql.includes("SUM(CASE WHEN status")) {
      const owned = this.rows.filter((row) => row.owner_id === params[0]);
      return ({
        pending: owned.filter((row) => row.status === "pending").length,
        processing: owned.filter((row) => row.status === "processing").length,
        failed: owned.filter((row) => row.status === "failed").length,
      } as T);
    }
    if (sql.includes("COUNT(*)")) {
      const statuses = params.slice(1).map(String);
      return ({ count: this.rows.filter((row) => (
        row.owner_id === params[0] && statuses.includes(row.status)
      )).length } as T);
    }
    if (sql.includes("FROM sync_outbox AS candidate")) {
      const ownerId = String(params[0]);
      const now = String(params[1]);
      const skipPoints = params[2] === 1;
      const candidates = this.rows.filter((row) => {
        const dependency = row.depends_on_id === null
          ? null
          : this.rows.find((other) => other.owner_id === row.owner_id && other.id === row.depends_on_id);
        const hasUnresolvedChild = row.command_kind === "recorder_hike_update"
          && this.rows.some((other) => (
            other.owner_id === row.owner_id
            && other.hike_id === row.hike_id
            && other.command_kind === "recorder_point_create"
            && other.status !== "succeeded"
          ));
        return row.owner_id === ownerId
          && row.status === "pending"
          && (!skipPoints || row.command_kind !== "recorder_point_create")
          && (row.next_attempt_at === null || row.next_attempt_at <= now)
          && (row.depends_on_id === null || dependency?.status === "succeeded")
          && !hasUnresolvedChild;
      }).sort((left, right) => (
        left.priority - right.priority
        || (left.sequence_number ?? -1) - (right.sequence_number ?? -1)
        || left.created_at.localeCompare(right.created_at)
        || left.id.localeCompare(right.id)
      ));
      return (candidates[0] ?? null) as T | null;
    }
    if (sql.includes("FROM sync_outbox") && sql.includes("owner_id = ? AND id = ?")) {
      return (this.rows.find((row) => row.owner_id === params[0] && row.id === params[1]) ?? null) as T | null;
    }
    return null;
  }

  async getAllAsync<T>(sql: string, ...params: unknown[]): Promise<T[]> {
    if (sql.includes("id = ? OR idempotency_key = ?")) {
      return this.rows.filter((row) => (
        row.owner_id === params[0] && (row.id === params[1] || row.idempotency_key === params[2])
      )) as T[];
    }
    if (sql.includes("FROM legacy_sync_queue_import_evidence")) {
      return this.evidence.filter((entry) => (
        entry.source_key === params[0] && entry.source_hash === params[1]
      )).sort((left, right) => left.entry_index - right.entry_index) as T[];
    }
    if (sql.includes("FROM sync_outbox") && sql.includes("status IN")) {
      const statuses = params.slice(1, -1).map(String);
      return this.rows.filter((row) => (
        row.owner_id === params[0] && statuses.includes(row.status)
      )).sort((left, right) => left.priority - right.priority) as T[];
    }
    return [];
  }

  async withExclusiveTransactionAsync(
    task: (transaction: OutboxTransaction) => Promise<void>
  ): Promise<void> {
    const snapshot = JSON.stringify({ rows: this.rows, receipts: this.receipts, evidence: this.evidence });
    this.transactionCount += 1;
    try {
      await task(this);
    } catch (error) {
      const restored = JSON.parse(snapshot) as {
        rows: TestRow[];
        receipts: Receipt[];
        evidence: Evidence[];
      };
      this.rows = restored.rows;
      this.receipts = restored.receipts;
      this.evidence = restored.evidence;
      throw error;
    }
  }
}

class MemoryPointBatchDatabase extends MemoryOutboxDatabase {
  batches: TestBatch[] = [];
  members: TestBatchMember[] = [];
  failSucceededMemberAt: number | null = null;
  private succeededMemberWrites = 0;

  override async runAsync(sql: string, ...params: unknown[]): Promise<OutboxSqlResult> {
    if (sql.includes("UPDATE sync_outbox") && sql.includes("SET status = 'succeeded'")) {
      this.succeededMemberWrites += 1;
      if (this.succeededMemberWrites === this.failSucceededMemberAt) {
        this.failSucceededMemberAt = null;
        throw new Error("simulated point batch member acknowledgement failure");
      }
    }
    if (sql.includes("INSERT INTO sync_point_batches")) {
      this.batches.push({
        owner_id: String(params[0]),
        batch_id: String(params[1]),
        hike_id: String(params[2]),
        device_session_id: String(params[3]),
        first_sequence: Number(params[4]),
        last_sequence: Number(params[5]),
        point_count: Number(params[6]),
        accepted_count: Number(params[7]),
        rejected_count: Number(params[8]),
        checksum: String(params[9]),
        request_json: String(params[10]),
        status: "ready",
        last_error: null,
        created_at: String(params[11]),
        updated_at: String(params[12]),
        proven_at: null,
      });
      return changed(1);
    }
    if (sql.includes("INSERT INTO sync_point_batch_members")) {
      this.members.push({
        owner_id: String(params[0]),
        batch_id: String(params[1]),
        outbox_id: String(params[2]),
        sequence_number: Number(params[3]),
      });
      return changed(1);
    }
    if (sql.includes("UPDATE sync_point_batches") && sql.includes("status = 'proof_pending'")) {
      let count = 0;
      for (const batch of this.batches) {
        const hasExpired = this.members.some((member) => {
          const row = this.rows.find((candidate) => (
            candidate.owner_id === member.owner_id && candidate.id === member.outbox_id
          ));
          return member.owner_id === batch.owner_id
            && member.batch_id === batch.batch_id
            && row?.status === "processing"
            && row.lease_expires_at !== null
            && row.lease_expires_at <= String(params[3]);
        });
        if (batch.owner_id === params[2] && batch.status === "processing" && hasExpired) {
          batch.status = "proof_pending";
          batch.last_error = String(params[0]);
          batch.updated_at = String(params[1]);
          count += 1;
        }
      }
      return changed(count);
    }
    if (sql.includes("UPDATE sync_point_batches") && sql.includes("SET status = 'ready'")) {
      const batch = this.batches.find((candidate) => (
        candidate.owner_id === params[1]
        && candidate.batch_id === params[2]
        && candidate.status === "failed"
      ));
      if (!batch) return changed(0);
      batch.status = "ready";
      batch.last_error = null;
      batch.updated_at = String(params[0]);
      return changed(1);
    }
    if (sql.includes("UPDATE sync_point_batches") && sql.includes("SET status = 'processing'")) {
      const batch = this.batches.find((candidate) => (
        candidate.owner_id === params[1]
        && candidate.batch_id === params[2]
        && candidate.status === params[3]
      ));
      if (!batch) return changed(0);
      batch.status = "processing";
      batch.last_error = null;
      batch.updated_at = String(params[0]);
      return changed(1);
    }
    if (sql.includes("UPDATE sync_point_batches") && sql.includes("SET status = 'succeeded'")) {
      const batch = this.processingBatch(params[2], params[3]);
      if (!batch) return changed(0);
      batch.status = "succeeded";
      batch.last_error = null;
      batch.proven_at = String(params[0]);
      batch.updated_at = String(params[1]);
      return changed(1);
    }
    if (sql.includes("UPDATE sync_point_batches") && sql.includes("SET status = ?")) {
      const batch = this.processingBatch(params[3], params[4]);
      if (!batch) return changed(0);
      batch.status = String(params[0]) as TestBatch["status"];
      batch.last_error = String(params[1]);
      batch.updated_at = String(params[2]);
      return changed(1);
    }
    if (sql.includes("UPDATE sync_point_batches") && sql.includes("SET status = 'failed'")) {
      const batch = this.processingBatch(params[2], params[3]);
      if (!batch) return changed(0);
      batch.status = "failed";
      batch.last_error = String(params[0]);
      batch.updated_at = String(params[1]);
      return changed(1);
    }
    return super.runAsync(sql, ...params);
  }

  override async getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null> {
    if (sql.includes("FROM sync_point_batch_members AS member") && sql.includes("batch_status")) {
      const member = this.members.find((candidate) => (
        candidate.owner_id === params[0] && candidate.outbox_id === params[1]
      ));
      if (!member) return null;
      const batch = this.batches.find((candidate) => (
        candidate.owner_id === member.owner_id && candidate.batch_id === member.batch_id
      ));
      return (batch ? { batch_id: batch.batch_id, batch_status: batch.status } : null) as T | null;
    }
    if (sql.includes("FROM sync_point_batches AS batch")) {
      const ownerId = String(params[0]);
      const now = String(params[1]);
      return (this.batches.filter((batch) => (
        batch.owner_id === ownerId
        && ["ready", "proof_pending"].includes(batch.status)
        && this.batchRows(batch).every((row) => (
          row.status === "pending" && (row.next_attempt_at === null || row.next_attempt_at <= now)
        ))
      )).sort((left, right) => left.first_sequence - right.first_sequence)[0] ?? null) as T | null;
    }
    if (sql.includes("FROM sync_point_batches") && sql.includes("status = 'processing'")) {
      return (this.processingBatch(params[0], params[1]) ?? null) as T | null;
    }
    if (
      sql.includes("FROM sync_outbox AS candidate")
      && sql.includes("NOT EXISTS")
      && sql.includes("sync_point_batch_members")
    ) {
      const ownerId = String(params[0]);
      const now = String(params[1]);
      const candidates = this.rows.filter((row) => {
        const dependency = this.rows.find((candidate) => (
          candidate.owner_id === row.owner_id && candidate.id === row.depends_on_id
        ));
        const alreadyMember = this.members.some((member) => (
          member.owner_id === row.owner_id && member.outbox_id === row.id
        ));
        const earlierUnresolved = this.rows.some((candidate) => (
          candidate.owner_id === row.owner_id
          && candidate.hike_id === row.hike_id
          && candidate.command_kind === "recorder_point_create"
          && Number(candidate.sequence_number) < Number(row.sequence_number)
          && candidate.status !== "succeeded"
        ));
        return row.owner_id === ownerId
          && row.command_kind === "recorder_point_create"
          && row.status === "pending"
          && row.sequence_number !== null
          && (row.next_attempt_at === null || row.next_attempt_at <= now)
          && dependency?.status === "succeeded"
          && !alreadyMember
          && !earlierUnresolved;
      }).sort((left, right) => Number(left.sequence_number) - Number(right.sequence_number));
      return (candidates[0] ?? null) as T | null;
    }
    return super.getFirstAsync<T>(sql, ...params);
  }

  override async getAllAsync<T>(sql: string, ...params: unknown[]): Promise<T[]> {
    if (
      sql.includes("FROM sync_point_batch_members AS member")
      && sql.includes("INNER JOIN sync_outbox AS outbox")
    ) {
      return this.members.filter((member) => (
        member.owner_id === params[0] && member.batch_id === params[1]
      )).sort((left, right) => left.sequence_number - right.sequence_number)
        .map((member) => this.rows.find((row) => (
          row.owner_id === member.owner_id && row.id === member.outbox_id
        ))!) as T[];
    }
    if (
      sql.includes("FROM sync_outbox AS candidate")
      && sql.includes("sequence_number BETWEEN")
    ) {
      const [ownerId, hikeId, minimum, maximum, now, deviceSessionId] = params;
      return this.rows.filter((row) => {
        const body = JSON.parse(row.payload_json) as { body?: { deviceSessionId?: string } };
        const dependency = this.rows.find((candidate) => (
          candidate.owner_id === row.owner_id && candidate.id === row.depends_on_id
        ));
        return row.owner_id === ownerId
          && row.hike_id === hikeId
          && row.command_kind === "recorder_point_create"
          && row.status === "pending"
          && Number(row.sequence_number) >= Number(minimum)
          && Number(row.sequence_number) <= Number(maximum)
          && (row.next_attempt_at === null || row.next_attempt_at <= String(now))
          && body.body?.deviceSessionId === deviceSessionId
          && dependency?.status === "succeeded"
          && !this.members.some((member) => member.owner_id === row.owner_id && member.outbox_id === row.id);
      }).sort((left, right) => Number(left.sequence_number) - Number(right.sequence_number)) as T[];
    }
    return super.getAllAsync<T>(sql, ...params);
  }

  override async withExclusiveTransactionAsync(
    task: (transaction: OutboxTransaction) => Promise<void>
  ): Promise<void> {
    const snapshot = JSON.stringify({
      rows: this.rows,
      receipts: this.receipts,
      evidence: this.evidence,
      batches: this.batches,
      members: this.members,
    });
    this.transactionCount += 1;
    try {
      await task(this);
    } catch (error) {
      const restored = JSON.parse(snapshot) as {
        rows: TestRow[];
        receipts: Receipt[];
        evidence: Evidence[];
        batches: TestBatch[];
        members: TestBatchMember[];
      };
      this.rows = restored.rows;
      this.receipts = restored.receipts;
      this.evidence = restored.evidence;
      this.batches = restored.batches;
      this.members = restored.members;
      throw error;
    }
  }

  private batchRows(batch: TestBatch): TestRow[] {
    return this.members.filter((member) => (
      member.owner_id === batch.owner_id && member.batch_id === batch.batch_id
    )).map((member) => this.rows.find((row) => (
      row.owner_id === member.owner_id && row.id === member.outbox_id
    ))!);
  }

  private processingBatch(ownerId: unknown, batchId: unknown): TestBatch | undefined {
    return this.batches.find((batch) => (
      batch.owner_id === ownerId && batch.batch_id === batchId && batch.status === "processing"
    ));
  }
}

function apiInput(
  id: string,
  ownerId = "owner-a",
  body: Record<string, string> = { title: id }
): EnqueueOutboxCommandInput {
  const command: OutboxCommandV1 = {
    version: 1,
    kind: "api_mutation",
    ownerId,
    hikeId: null,
    method: "POST",
    endpoint: "/hike/hikes",
    body,
  };
  return { id, idempotencyKey: id, command, createdAt: NOW };
}

function recorderInput(kind: "create" | "point" | "final"): EnqueueOutboxCommandInput {
  if (kind === "create") {
    return {
      id: `${HIKE_ID}:hike:create`,
      idempotencyKey: `${HIKE_ID}:hike:create`,
      createdAt: NOW,
      command: {
        version: 1,
        kind: "recorder_hike_create",
        ownerId: "owner-a",
        hikeId: HIKE_ID,
        body: {
          owner_id: "owner-a",
          client_hike_id: HIKE_ID,
          title: "Morning circuit",
          description: "",
          start_time: NOW,
          route_id: null,
          route_version: null,
        },
      },
    };
  }
  if (kind === "final") {
    return {
      id: `${HIKE_ID}:hike:complete`,
      idempotencyKey: `${HIKE_ID}:hike:complete`,
      createdAt: NOW,
      command: {
        version: 1,
        kind: "recorder_hike_update",
        ownerId: "owner-a",
        hikeId: HIKE_ID,
        body: {
          owner_id: "owner-a",
          client_hike_id: HIKE_ID,
          finalization_id: "86bf938d-399d-4ea0-a574-c5a8077b5595",
          finalization_version: 1,
          expected_hike_version: 1,
          end_time: LATER,
          final_sequence: 1,
        },
      },
    };
  }
  return {
    id: `${HIKE_ID}:point:session:1`,
    idempotencyKey: `${HIKE_ID}:point:session:1`,
    createdAt: NOW,
    command: {
      version: 1,
      kind: "recorder_point_create",
      ownerId: "owner-a",
      hikeId: HIKE_ID,
      body: { owner_id: "owner-a", hikeId: HIKE_ID, sequence: 1 },
    },
  };
}

function batchPointInput(sequence: number, ownerId = "owner-a"): EnqueueOutboxCommandInput {
  const deviceSessionId = "3ab763ef-9e4b-4e39-899f-63dd813a1037";
  const id = `${HIKE_ID}:point:${deviceSessionId}:${sequence}`;
  return {
    id,
    idempotencyKey: id,
    createdAt: new Date(Date.parse(NOW) + sequence).toISOString(),
    command: {
      version: 1,
      kind: "recorder_point_create",
      ownerId,
      hikeId: HIKE_ID,
      body: {
        owner_id: ownerId,
        ownerId,
        hikeId: HIKE_ID,
        deviceSessionId,
        segmentId: "3a56a109-fca7-4e92-9066-86ad91209e31",
        sequence,
        latitude: 51.5074 + sequence * 0.000001,
        longitude: -0.1278,
        altitudeM: 45.2,
        observedAt: new Date(Date.parse(NOW) + sequence * 1_000).toISOString(),
        receivedAt: new Date(Date.parse(NOW) + sequence * 1_000).toISOString(),
        horizontalAccuracyM: 8,
        verticalAccuracyM: 12,
        speedMps: 1.2,
        headingDegrees: 90,
        accepted: true,
        rejectionReason: null,
        processingVersion: "point-validation-v2",
        providerTimestampRaw: String(Date.parse(NOW) + sequence * 1_000),
        normalizationError: null,
      },
    },
  };
}

describe("PATH-028 transactional outbox repository", () => {
  it("deduplicates only byte-equivalent immutable commands and scopes identity by owner", async () => {
    const database = new MemoryOutboxDatabase();
    const repository = new OutboxRepository(database);
    const first = apiInput("request-1");

    await expect(repository.enqueue(first)).resolves.toBe("inserted");
    await expect(repository.enqueue(first)).resolves.toBe("already_present");
    await expect(repository.enqueue(apiInput("request-1", "owner-a", { title: "changed" })))
      .rejects.toBeInstanceOf(OutboxConflictError);
    await expect(repository.enqueue(apiInput("request-1", "owner-b"))).resolves.toBe("inserted");

    await expect(repository.count("owner-a")).resolves.toBe(1);
    await expect(repository.count("owner-b")).resolves.toBe(1);
    await expect(repository.list("owner-a")).resolves.toMatchObject([
      { id: "request-1", ownerId: "owner-a", status: "pending" },
    ]);
  });

  it("rejects every same-owner identity collision variant without masking it", async () => {
    const database = new MemoryOutboxDatabase();
    const repository = new OutboxRepository(database);
    await repository.enqueue(apiInput("existing"));

    const sameKeyDifferentId = apiInput("other-id");
    sameKeyDifferentId.idempotencyKey = "existing";
    await expect(repository.enqueue(sameKeyDifferentId)).rejects.toBeInstanceOf(OutboxConflictError);

    const sameIdDifferentKey = apiInput("existing");
    sameIdDifferentKey.idempotencyKey = "other-key";
    await expect(repository.enqueue(sameIdDifferentKey)).rejects.toBeInstanceOf(OutboxConflictError);

    const create = recorderInput("create");
    await repository.enqueue(create);
    const otherHikeId = "b31e4f04-bc2a-4124-8f45-68dd7f72caf8";
    const sameIdDifferentHike = recorderInput("create");
    if (sameIdDifferentHike.command.kind !== "recorder_hike_create") {
      throw new Error("Recorder create fixture produced the wrong command kind.");
    }
    sameIdDifferentHike.command = {
      ...sameIdDifferentHike.command,
      hikeId: otherHikeId,
      body: {
        ...sameIdDifferentHike.command.body,
        client_hike_id: otherHikeId,
      },
    };
    await expect(repository.enqueue(sameIdDifferentHike)).rejects.toBeInstanceOf(OutboxConflictError);

    const sameIdDifferentKind = recorderInput("point");
    sameIdDifferentKind.id = create.id;
    sameIdDifferentKind.idempotencyKey = create.idempotencyKey;
    sameIdDifferentKind.dependsOnId = null;
    await expect(repository.enqueue(sameIdDifferentKind)).rejects.toBeInstanceOf(OutboxConflictError);

    expect(database.rows).toHaveLength(2);
  });

  it("rolls back an entire enqueueMany batch when a later identity collides", async () => {
    const database = new MemoryOutboxDatabase();
    const repository = new OutboxRepository(database);
    await repository.enqueue(apiInput("existing"));

    await expect(repository.enqueueMany([
      apiInput("new-command"),
      apiInput("existing", "owner-a", { title: "different" }),
    ])).rejects.toBeInstanceOf(OutboxConflictError);

    expect(database.rows.map((row) => row.id)).toEqual(["existing"]);
  });

  it("blocks child claims until create succeeds and fences stale completion attempts", async () => {
    const database = new MemoryOutboxDatabase();
    const repository = new OutboxRepository(database);
    await repository.enqueue(recorderInput("point"));
    await repository.enqueue(recorderInput("create"));

    const create = await repository.claimNext({
      ownerId: "owner-a", leaseToken: "lease-create", now: NOW, leaseExpiresAt: LATER,
    });
    expect(create).toMatchObject({ commandKind: "recorder_hike_create", attemptCount: 1 });
    await expect(repository.acknowledge({
      ownerId: "owner-a", id: create!.id, leaseToken: "lease-create", attemptCount: 2, updatedAt: LATER,
    })).rejects.toBeInstanceOf(OutboxFenceError);
    await repository.acknowledge({
      ownerId: "owner-a", id: create!.id, leaseToken: "lease-create", attemptCount: 1, updatedAt: LATER,
    });

    const point = await repository.claimNext({
      ownerId: "owner-a",
      leaseToken: "lease-point",
      now: "2026-07-12T09:02:00.000Z",
      leaseExpiresAt: "2026-07-12T09:03:00.000Z",
    });
    expect(point).toMatchObject({ commandKind: "recorder_point_create", sequenceNumber: 1 });
    await expect(repository.list("owner-a", ["succeeded"])).resolves.toHaveLength(1);
  });

  it("fences wrong-owner reschedule and stale fail transitions", async () => {
    const database = new MemoryOutboxDatabase();
    const repository = new OutboxRepository(database);
    await repository.enqueue(apiInput("retry-me"));
    const claimed = await repository.claimNext({
      ownerId: "owner-a", leaseToken: "lease-one", now: NOW, leaseExpiresAt: LATER,
    });

    await expect(repository.reschedule({
      ownerId: "owner-b",
      id: claimed!.id,
      leaseToken: "lease-one",
      attemptCount: 1,
      updatedAt: LATER,
    }, "2026-07-12T09:02:00.000Z", "temporary failure")).rejects.toBeInstanceOf(OutboxFenceError);

    await repository.reschedule({
      ownerId: "owner-a",
      id: claimed!.id,
      leaseToken: "lease-one",
      attemptCount: 1,
      updatedAt: LATER,
    }, "2026-07-12T09:02:00.000Z", "temporary failure");

    const retried = await repository.claimNext({
      ownerId: "owner-a",
      leaseToken: "lease-two",
      now: "2026-07-12T09:02:00.000Z",
      leaseExpiresAt: "2026-07-12T09:03:00.000Z",
    });
    expect(retried).toMatchObject({ id: "retry-me", attemptCount: 2 });

    await expect(repository.fail({
      ownerId: "owner-a",
      id: retried!.id,
      leaseToken: "lease-one",
      attemptCount: 1,
      updatedAt: "2026-07-12T09:03:00.000Z",
    }, "permanent failure")).rejects.toBeInstanceOf(OutboxFenceError);
    await repository.fail({
      ownerId: "owner-a",
      id: retried!.id,
      leaseToken: "lease-two",
      attemptCount: 2,
      updatedAt: "2026-07-12T09:03:00.000Z",
    }, "permanent failure");

    await expect(repository.list("owner-a", ["failed"])).resolves.toMatchObject([
      { id: "retry-me", status: "failed", attemptCount: 2, lastError: "permanent failure" },
    ]);
  });

  it("recovers only explicitly expired leases and makes stale attempts unfenceable", async () => {
    const database = new MemoryOutboxDatabase();
    const repository = new OutboxRepository(database);
    await repository.enqueue(apiInput("stale-lease"));
    await repository.claimNext({
      ownerId: "owner-a", leaseToken: "old-lease", now: NOW, leaseExpiresAt: LATER,
    });

    await expect(repository.recoverExpiredClaims({
      ownerId: "owner-a", now: "2026-07-12T09:00:59.999Z",
    })).resolves.toBe(0);
    await expect(repository.recoverExpiredClaims({ ownerId: "owner-b", now: LATER }))
      .resolves.toBe(0);
    await expect(repository.recoverExpiredClaims({ ownerId: "owner-a", now: LATER }))
      .resolves.toBe(1);

    await expect(repository.acknowledge({
      ownerId: "owner-a",
      id: "stale-lease",
      leaseToken: "old-lease",
      attemptCount: 1,
      updatedAt: LATER,
    })).rejects.toBeInstanceOf(OutboxFenceError);
    await expect(repository.claimNext({
      ownerId: "owner-a",
      leaseToken: "new-lease",
      now: LATER,
      leaseExpiresAt: "2026-07-12T09:02:00.000Z",
    })).resolves.toMatchObject({ id: "stale-lease", attemptCount: 2, leaseToken: "new-lease" });
  });

  it("reactivates only exact protocol-block markers for newly supported kinds", async () => {
    const database = new MemoryOutboxDatabase();
    const repository = new OutboxRepository(database);
    const pointInput = recorderInput("point");
    pointInput.dependsOnId = null;
    await repository.enqueue(pointInput);
    const claimed = await repository.claimNext({
      ownerId: "owner-a", leaseToken: "point-lease", now: NOW, leaseExpiresAt: LATER,
    });
    await repository.fail({
      ownerId: "owner-a",
      id: claimed!.id,
      leaseToken: "point-lease",
      attemptCount: 1,
      updatedAt: LATER,
    }, "unsupported_command_kind:recorder_point_create");

    await expect(repository.reactivateSupportedCommands({
      ownerId: "owner-a",
      commandKinds: ["recorder_hike_create"],
      now: "2026-07-12T09:02:00.000Z",
    })).resolves.toBe(0);
    await expect(repository.reactivateSupportedCommands({
      ownerId: "owner-a",
      commandKinds: ["recorder_point_create"],
      now: "2026-07-12T09:02:00.000Z",
    })).resolves.toBe(1);
    await expect(repository.list("owner-a", ["pending"])).resolves.toMatchObject([
      { id: claimed!.id, status: "pending", lastError: null },
    ]);
  });

  it("reports truthful status counts and retries only owner-selected supported failures", async () => {
    const database = new MemoryOutboxDatabase();
    const repository = new OutboxRepository(database);
    await repository.enqueueMany([
      apiInput("failed-supported"),
      apiInput("failed-unsupported"),
      apiInput("still-pending"),
    ]);

    for (const [id, lease, error] of [
      ["failed-supported", "lease-supported", "permanent_http_status:422"],
      ["failed-unsupported", "lease-unsupported", "unsupported_command_kind:api_mutation"],
    ] as const) {
      const claimed = await repository.claimNext({
        ownerId: "owner-a",
        leaseToken: lease,
        now: NOW,
        leaseExpiresAt: LATER,
      });
      expect(claimed?.id).toBe(id);
      await repository.fail({
        ownerId: "owner-a",
        id,
        leaseToken: lease,
        attemptCount: 1,
        updatedAt: LATER,
      }, error);
    }

    await expect(repository.getStatusBreakdown("owner-a")).resolves.toEqual({
      pending: 1,
      processing: 0,
      failed: 2,
      outstanding: 3,
    });
    await expect(repository.listFailed("owner-a")).resolves.toMatchObject([
      { id: "failed-supported", status: "failed" },
      { id: "failed-unsupported", status: "failed" },
    ]);
    await expect(repository.retryFailed("owner-b", "failed-supported", LATER))
      .resolves.toBe("not_found");
    await expect(repository.retryFailed("owner-a", "failed-unsupported", LATER))
      .resolves.toBe("unsupported");
    await expect(repository.retryFailed("owner-a", "failed-supported", LATER))
      .resolves.toBe("retried");
    await expect(repository.getStatusBreakdown("owner-a")).resolves.toEqual({
      pending: 2,
      processing: 0,
      failed: 1,
      outstanding: 3,
    });
  });

  it("never claims finalisation while same-hike point facts remain unresolved", async () => {
    const database = new MemoryOutboxDatabase();
    const repository = new OutboxRepository(database);
    await repository.enqueueMany([
      recorderInput("create"),
      recorderInput("point"),
      recorderInput("final"),
    ]);
    const create = await repository.claimNext({
      ownerId: "owner-a", leaseToken: "create-lease", now: NOW, leaseExpiresAt: LATER,
    });
    await repository.acknowledge({
      ownerId: "owner-a", id: create!.id, leaseToken: "create-lease",
      attemptCount: 1, updatedAt: LATER,
    });
    const point = await repository.claimNext({
      ownerId: "owner-a", leaseToken: "point-lease", now: LATER,
      leaseExpiresAt: "2026-07-12T09:02:00.000Z",
    });
    await repository.fail({
      ownerId: "owner-a", id: point!.id, leaseToken: "point-lease",
      attemptCount: 1, updatedAt: "2026-07-12T09:02:00.000Z",
    }, "unsupported_command_kind:recorder_point_create");

    await expect(repository.claimNext({
      ownerId: "owner-a", leaseToken: "final-lease", now: "2026-07-12T09:02:00.000Z",
      leaseExpiresAt: "2026-07-12T09:03:00.000Z",
    })).resolves.toBeNull();

    await repository.reactivateSupportedCommands({
      ownerId: "owner-a",
      commandKinds: ["recorder_point_create"],
      now: "2026-07-12T09:02:00.000Z",
    });
    const retriedPoint = await repository.claimNext({
      ownerId: "owner-a", leaseToken: "point-lease-2", now: "2026-07-12T09:02:00.000Z",
      leaseExpiresAt: "2026-07-12T09:03:00.000Z",
    });
    await repository.acknowledge({
      ownerId: "owner-a", id: retriedPoint!.id, leaseToken: "point-lease-2",
      attemptCount: 2, updatedAt: "2026-07-12T09:03:00.000Z",
    });
    await expect(repository.claimNext({
      ownerId: "owner-a", leaseToken: "final-lease", now: "2026-07-12T09:03:00.000Z",
      leaseExpiresAt: "2026-07-12T09:04:00.000Z",
    })).resolves.toMatchObject({ commandKind: "recorder_hike_update" });
  });

  it("does not deadlock finalisation behind unsupported segment and summary facts", async () => {
    const database = new MemoryOutboxDatabase();
    const repository = new OutboxRepository(database);
    const create = recorderInput("create");
    const final = recorderInput("final");
    await repository.enqueueMany([
      create,
      {
        id: `${HIKE_ID}:segment:completed`,
        idempotencyKey: `${HIKE_ID}:segment:completed`,
        createdAt: NOW,
        command: {
          version: 1,
          kind: "recorder_segment_event_create",
          ownerId: "owner-a",
          hikeId: HIKE_ID,
          body: { owner_id: "owner-a", hikeId: HIKE_ID, event_type: "completed" },
        },
      },
      {
        id: `${HIKE_ID}:summary:final`,
        idempotencyKey: `${HIKE_ID}:summary:final`,
        createdAt: NOW,
        command: {
          version: 1,
          kind: "recorder_summary_update",
          ownerId: "owner-a",
          hikeId: HIKE_ID,
          body: { owner_id: "owner-a", hike_id: HIKE_ID, distance_m: 1_000 },
        },
      },
      final,
    ]);
    const claimedCreate = await repository.claimNext({
      ownerId: "owner-a", leaseToken: "create-lease", now: NOW, leaseExpiresAt: LATER,
    });
    await repository.acknowledge({
      ownerId: "owner-a", id: claimedCreate!.id, leaseToken: "create-lease",
      attemptCount: 1, updatedAt: LATER,
    });
    for (const [leaseToken, expectedKind] of [
      ["segment-lease", "recorder_segment_event_create"],
      ["summary-lease", "recorder_summary_update"],
    ] as const) {
      const unsupported = await repository.claimNext({
        ownerId: "owner-a", leaseToken, now: LATER,
        leaseExpiresAt: "2026-07-12T09:02:00.000Z",
      });
      expect(unsupported).toMatchObject({ commandKind: expectedKind });
      await repository.fail({
        ownerId: "owner-a", id: unsupported!.id, leaseToken,
        attemptCount: 1, updatedAt: "2026-07-12T09:02:00.000Z",
      }, `unsupported_command_kind:${expectedKind}`);
    }

    await expect(repository.claimNext({
      ownerId: "owner-a", leaseToken: "final-lease", now: "2026-07-12T09:02:00.000Z",
      leaseExpiresAt: "2026-07-12T09:03:00.000Z",
    })).resolves.toMatchObject({ commandKind: "recorder_hike_update" });
    await expect(repository.list("owner-a", ["failed"])).resolves.toHaveLength(2);
  });

  it("atomically claims at most 200 contiguous points and preserves batch identity across proof retries", async () => {
    const database = new MemoryPointBatchDatabase();
    const repository = new OutboxRepository(database);
    await repository.enqueue(recorderInput("create"));
    const create = await repository.claimNext({
      ownerId: "owner-a", leaseToken: "create-lease", now: NOW, leaseExpiresAt: LATER,
    });
    await repository.acknowledge({
      ownerId: "owner-a", id: create!.id, leaseToken: "create-lease",
      attemptCount: 1, updatedAt: LATER,
    });
    await repository.enqueueMany(Array.from({ length: 201 }, (_, sequence) => batchPointInput(sequence)));

    const first = await repository.claimPointBatch({
      ownerId: "owner-a",
      batchId: "ed6e8b7d-ea98-4fe9-9480-fbc73ea5904f",
      leaseToken: "batch-lease-1",
      now: LATER,
      leaseExpiresAt: "2026-07-12T09:02:00.000Z",
    });
    expect(first).toMatchObject({ requiresProof: false });
    expect(first?.records).toHaveLength(200);
    expect(first?.batch).toMatchObject({ first_sequence: 0, last_sequence: 199 });
    expect(database.members).toHaveLength(200);
    const stableIdentity = {
      batchId: first!.batch.batch_id,
      checksum: first!.batch.checksum,
      request: JSON.stringify(first!.batch),
    };
    const firstFence = {
      ownerId: "owner-a",
      batchId: first!.batch.batch_id,
      leaseToken: "batch-lease-1",
      members: first!.records.map((record) => ({ id: record.id, attemptCount: record.attemptCount })),
      updatedAt: "2026-07-12T09:02:00.000Z",
    };
    await repository.reschedulePointBatch(
      firstFence,
      "2026-07-12T09:03:00.000Z",
      "durable_sync_transport_network_failure",
      true
    );

    const retry = await repository.claimPointBatch({
      ownerId: "owner-a",
      batchId: "61c28652-48a2-493a-b635-1cfe55523137",
      leaseToken: "batch-lease-2",
      now: "2026-07-12T09:03:00.000Z",
      leaseExpiresAt: "2026-07-12T09:04:00.000Z",
    });
    expect(retry).toMatchObject({ requiresProof: true });
    expect({
      batchId: retry!.batch.batch_id,
      checksum: retry!.batch.checksum,
      request: JSON.stringify(retry!.batch),
    }).toEqual(stableIdentity);
    await expect(repository.acknowledgePointBatch(firstFence, {
      batch_id: first!.batch.batch_id,
      device_session_id: first!.batch.device_session_id,
      first_sequence: 0,
      last_sequence: 199,
      point_count: 200,
      accepted_count: 200,
      rejected_count: 0,
      checksum: first!.batch.checksum,
    })).rejects.toBeInstanceOf(OutboxFenceError);

    const retryFence = {
      ownerId: "owner-a",
      batchId: retry!.batch.batch_id,
      leaseToken: "batch-lease-2",
      members: retry!.records.map((record) => ({ id: record.id, attemptCount: record.attemptCount })),
      updatedAt: "2026-07-12T09:04:00.000Z",
    };
    const proof = {
      batch_id: retry!.batch.batch_id,
      device_session_id: retry!.batch.device_session_id,
      first_sequence: 0,
      last_sequence: 199,
      point_count: 200,
      accepted_count: 200,
      rejected_count: 0,
      checksum: retry!.batch.checksum,
    };
    await expect(repository.acknowledgePointBatch(retryFence, {
      ...proof,
      checksum: "f".repeat(64),
    })).rejects.toBeInstanceOf(OutboxConflictError);
    expect(database.batches[0].status).toBe("processing");
    await repository.acknowledgePointBatch(retryFence, proof);
    expect(database.batches[0]).toMatchObject({ status: "succeeded", proven_at: retryFence.updatedAt });
    expect(database.rows.filter((row) => row.status === "succeeded")).toHaveLength(201);
    expect(database.rows.find((row) => row.sequence_number === 200)?.status).toBe("pending");
  });

  it("claims finalisation only after exact server proof succeeds every point member", async () => {
    const database = new MemoryPointBatchDatabase();
    const repository = new OutboxRepository(database);
    await repository.enqueueMany([
      recorderInput("create"),
      batchPointInput(0),
      batchPointInput(1),
      recorderInput("final"),
    ]);
    const create = await repository.claimNext({
      ownerId: "owner-a", leaseToken: "create", now: NOW, leaseExpiresAt: LATER,
    });
    await repository.acknowledge({
      ownerId: "owner-a", id: create!.id, leaseToken: "create",
      attemptCount: 1, updatedAt: LATER,
    });
    const batch = await repository.claimPointBatch({
      ownerId: "owner-a",
      batchId: "ed6e8b7d-ea98-4fe9-9480-fbc73ea5904f",
      leaseToken: "batch-lease",
      now: LATER,
      leaseExpiresAt: "2026-07-12T09:02:00.000Z",
    });
    await expect(repository.claimNext({
      ownerId: "owner-a",
      leaseToken: "final-before-proof",
      now: LATER,
      leaseExpiresAt: "2026-07-12T09:02:00.000Z",
      skipPointCommands: true,
    })).resolves.toBeNull();

    const fence = {
      ownerId: "owner-a",
      batchId: batch!.batch.batch_id,
      leaseToken: "batch-lease",
      members: batch!.records.map((record) => ({
        id: record.id,
        attemptCount: record.attemptCount,
      })),
      updatedAt: "2026-07-12T09:02:00.000Z",
    };
    const proof = {
      batch_id: batch!.batch.batch_id,
      device_session_id: batch!.batch.device_session_id,
      first_sequence: 0,
      last_sequence: 1,
      point_count: 2,
      accepted_count: 2,
      rejected_count: 0,
      checksum: batch!.batch.checksum,
    };
    database.failSucceededMemberAt = 3;
    await expect(repository.acknowledgePointBatch(fence, proof))
      .rejects.toThrow("simulated point batch member acknowledgement failure");
    expect(database.batches[0].status).toBe("processing");
    expect(database.rows.filter((row) => row.command_kind === "recorder_point_create"))
      .toEqual(expect.arrayContaining([
        expect.objectContaining({ status: "processing" }),
        expect.objectContaining({ status: "processing" }),
      ]));
    await repository.acknowledgePointBatch(fence, proof);
    await expect(repository.claimNext({
      ownerId: "owner-a",
      leaseToken: "final-after-proof",
      now: fence.updatedAt,
      leaseExpiresAt: "2026-07-12T09:03:00.000Z",
      skipPointCommands: true,
    })).resolves.toMatchObject({ commandKind: "recorder_hike_update" });
  });

  it("recovers an expired multi-row lease as proof-pending without crossing owner scope", async () => {
    const database = new MemoryPointBatchDatabase();
    const repository = new OutboxRepository(database);
    await repository.enqueue(recorderInput("create"));
    const create = await repository.claimNext({
      ownerId: "owner-a", leaseToken: "create", now: NOW, leaseExpiresAt: LATER,
    });
    await repository.acknowledge({
      ownerId: "owner-a", id: create!.id, leaseToken: "create", attemptCount: 1, updatedAt: LATER,
    });
    await repository.enqueueMany([batchPointInput(0), batchPointInput(1)]);
    const batch = await repository.claimPointBatch({
      ownerId: "owner-a",
      batchId: "ed6e8b7d-ea98-4fe9-9480-fbc73ea5904f",
      leaseToken: "expired-batch",
      now: LATER,
      leaseExpiresAt: "2026-07-12T09:02:00.000Z",
    });
    expect(batch?.records).toHaveLength(2);
    await expect(repository.claimPointBatch({
      ownerId: "owner-b",
      batchId: "61c28652-48a2-493a-b635-1cfe55523137",
      leaseToken: "wrong-owner",
      now: "2026-07-12T09:02:00.000Z",
      leaseExpiresAt: "2026-07-12T09:03:00.000Z",
    })).resolves.toBeNull();
    await expect(repository.recoverExpiredClaims({
      ownerId: "owner-b", now: "2026-07-12T09:02:00.000Z",
    })).resolves.toBe(0);
    await expect(repository.recoverExpiredClaims({
      ownerId: "owner-a", now: "2026-07-12T09:02:00.000Z",
    })).resolves.toBe(2);
    expect(database.batches[0].status).toBe("proof_pending");
    await expect(repository.claimPointBatch({
      ownerId: "owner-a",
      batchId: "51302301-1f8e-4b07-90da-c332e8c644a1",
      leaseToken: "recovered-batch",
      now: "2026-07-12T09:02:00.000Z",
      leaseExpiresAt: "2026-07-12T09:03:00.000Z",
    })).resolves.toMatchObject({
      requiresProof: true,
      batch: { batch_id: batch!.batch.batch_id },
      records: [
        expect.objectContaining({ attemptCount: 2 }),
        expect.objectContaining({ attemptCount: 2 }),
      ],
    });
  });

  it("retries a failed point batch atomically instead of splitting immutable members", async () => {
    const database = new MemoryPointBatchDatabase();
    const repository = new OutboxRepository(database);
    await repository.enqueue(recorderInput("create"));
    const create = await repository.claimNext({
      ownerId: "owner-a", leaseToken: "create", now: NOW, leaseExpiresAt: LATER,
    });
    await repository.acknowledge({
      ownerId: "owner-a", id: create!.id, leaseToken: "create", attemptCount: 1, updatedAt: LATER,
    });
    await repository.enqueueMany([batchPointInput(0), batchPointInput(1)]);
    const batch = await repository.claimPointBatch({
      ownerId: "owner-a",
      batchId: "ed6e8b7d-ea98-4fe9-9480-fbc73ea5904f",
      leaseToken: "batch-lease",
      now: LATER,
      leaseExpiresAt: "2026-07-12T09:02:00.000Z",
    });
    const fence = {
      ownerId: "owner-a",
      batchId: batch!.batch.batch_id,
      leaseToken: "batch-lease",
      members: batch!.records.map((record) => ({ id: record.id, attemptCount: record.attemptCount })),
      updatedAt: "2026-07-12T09:02:00.000Z",
    };
    await repository.failPointBatch(fence, "permanent_http_status:422");
    expect(database.batches[0].status).toBe("failed");
    expect(database.rows.filter((row) => row.command_kind === "recorder_point_create"))
      .toEqual(expect.arrayContaining([
        expect.objectContaining({ status: "failed" }),
        expect.objectContaining({ status: "failed" }),
      ]));

    await expect(repository.retryFailed("owner-b", batch!.records[0].id, fence.updatedAt))
      .resolves.toBe("not_found");
    await expect(repository.retryFailed("owner-a", batch!.records[0].id, fence.updatedAt))
      .resolves.toBe("retried");
    expect(database.batches[0].status).toBe("ready");
    expect(database.rows.filter((row) => row.command_kind === "recorder_point_create"))
      .toEqual(expect.arrayContaining([
        expect.objectContaining({ status: "pending", last_error: null }),
        expect.objectContaining({ status: "pending", last_error: null }),
      ]));
    await expect(repository.claimPointBatch({
      ownerId: "owner-a",
      batchId: "61c28652-48a2-493a-b635-1cfe55523137",
      leaseToken: "batch-retry",
      now: fence.updatedAt,
      leaseExpiresAt: "2026-07-12T09:03:00.000Z",
    })).resolves.toMatchObject({
      batch: { batch_id: batch!.batch.batch_id },
      records: [
        expect.objectContaining({ attemptCount: 2 }),
        expect.objectContaining({ attemptCount: 2 }),
      ],
    });
  });

  it("requires canonical UTC timestamps so SQLite text order matches time order", async () => {
    const database = new MemoryOutboxDatabase();
    const repository = new OutboxRepository(database);
    await expect(repository.enqueue({ ...apiInput("numeric-date"), createdAt: "1" }))
      .rejects.toThrow(/canonical UTC ISO/);
    await expect(repository.enqueue({
      ...apiInput("offset-date"), createdAt: "2026-07-12T10:00:00.000+01:00",
    })).rejects.toThrow(/canonical UTC ISO/);

    await repository.enqueue({
      ...apiInput("ready"),
      createdAt: "2026-07-12T08:59:00.000Z",
    });
    await repository.enqueue({
      ...apiInput("delayed"),
      createdAt: "2026-07-12T08:58:00.000Z",
      nextAttemptAt: "2026-07-12T09:02:00.000Z",
    });

    await expect(repository.claimNext({
      ownerId: "owner-a", leaseToken: "lease-ready", now: NOW, leaseExpiresAt: LATER,
    })).resolves.toMatchObject({ id: "ready" });
    await expect(repository.claimNext({
      ownerId: "owner-a",
      leaseToken: "lease-delayed",
      now: "2026-07-12T09:02:00.000Z",
      leaseExpiresAt: "2026-07-12T09:03:00.000Z",
    })).resolves.toMatchObject({ id: "delayed" });
  });

  it("atomically receipts mixed-owner legacy sources and quarantines identity collisions", async () => {
    const database = new MemoryOutboxDatabase();
    const repository = new OutboxRepository(database);
    await repository.enqueue(apiInput("collision", "owner-a", { title: "existing" }));
    const raw = '[{"id":"collision"},{"id":"valid"},null]';
    const input = {
      sourceKey: "pathify_sync_queue",
      sourceHash: "a".repeat(64),
      sourceRaw: raw,
      ownerId: null,
      commands: [
        apiInput("collision", "owner-a", { title: "legacy" }),
        apiInput("valid", "owner-b"),
      ],
      commandSources: [
        { entryIndex: 0, rawEntry: '{"id":"collision"}' },
        { entryIndex: 1, rawEntry: '{"id":"valid"}' },
      ],
      rejected: [{ entryIndex: 2, reason: "invalid_entry", rawEntry: "null" }],
      importedAt: NOW,
    } as const;

    await expect(repository.importLegacySyncQueue(input)).resolves.toBe("imported");
    expect(database.receipts).toMatchObject([{ accepted_count: 1, rejected_count: 2, owner_id: null }]);
    expect(database.evidence.map(({ entry_index, reason }) => ({ entry_index, reason }))).toEqual([
      { entry_index: 0, reason: "identity_conflict" },
      { entry_index: 2, reason: "invalid_entry" },
    ]);
    await expect(repository.importLegacySyncQueue({ ...input, importedAt: LATER }))
      .resolves.toBe("already_imported");
  });

  it("rolls back commands and receipt when durable rejection evidence cannot commit", async () => {
    const database = new MemoryOutboxDatabase();
    const repository = new OutboxRepository(database);
    database.failOnEvidence = true;

    await expect(repository.importLegacySyncQueue({
      sourceKey: "pathify_sync_queue:account:owner-a",
      sourceHash: "b".repeat(64),
      sourceRaw: "[null]",
      ownerId: "owner-a",
      commands: [apiInput("valid-import")],
      commandSources: [{ entryIndex: 0, rawEntry: '{"id":"valid-import"}' }],
      rejected: [{ entryIndex: 1, reason: "invalid_entry", rawEntry: "null" }],
      importedAt: NOW,
    })).rejects.toThrow("simulated evidence storage failure");

    expect(database.rows).toEqual([]);
    expect(database.receipts).toEqual([]);
    expect(database.evidence).toEqual([]);
  });
});
