import type { HikeLifecycle } from "@/types/contracts/v1";

export type SqlResult = { changes: number; lastInsertRowId: number };

export type RecordingTransaction = {
  runAsync(sql: string, ...params: unknown[]): Promise<SqlResult>;
};

export type RecordingDatabase = RecordingTransaction & {
  getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null>;
  withExclusiveTransactionAsync(task: (transaction: RecordingTransaction) => Promise<void>): Promise<void>;
};

export type LocalHikeInsert = {
  clientHikeId: string;
  lifecycle: HikeLifecycle;
  startedAt: string;
  createdAt: string;
  title?: string;
  notes?: string | null;
  ownerId?: string | null;
  routeId?: string | null;
  metadata?: Record<string, unknown>;
};

export type OutboxEntryInsert = {
  id: string;
  hikeId: string;
  entityType: "hike" | "point" | "segment_event" | "summary";
  entityId: string;
  operation: "create" | "update" | "delete";
  payload: Record<string, unknown>;
  createdAt: string;
};

export type OutboxQueueRow = {
  id: string;
  hike_id: string;
  entity_type: string;
  entity_id: string;
  operation: string;
  payload_json: string;
  status: "pending" | "processing" | "failed";
  attempt_count: number;
  next_attempt_at: string | null;
  created_at: string;
  updated_at: string;
};

/** Persistence boundary for the durable local recorder domain. */
export class RecordingRepository {
  constructor(private readonly database: RecordingDatabase) {}

  async createHike(hike: LocalHikeInsert): Promise<void> {
    await this.database.runAsync(
      `INSERT INTO hikes (
        client_hike_id, owner_id, route_id, lifecycle, title, notes, started_at,
        metadata_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      hike.clientHikeId,
      hike.ownerId ?? null,
      hike.routeId ?? null,
      hike.lifecycle,
      hike.title ?? "",
      hike.notes ?? null,
      hike.startedAt,
      JSON.stringify(hike.metadata ?? {}),
      hike.createdAt,
      hike.createdAt
    );
    await this.database.runAsync(
      `INSERT INTO hike_summaries (hike_id, updated_at) VALUES (?, ?)`,
      hike.clientHikeId,
      hike.createdAt
    );
  }

  async enqueue(entry: OutboxEntryInsert): Promise<void> {
    await this.database.runAsync(
      `INSERT INTO sync_outbox (
        id, hike_id, entity_type, entity_id, operation, payload_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      entry.id,
      entry.hikeId,
      entry.entityType,
      entry.entityId,
      entry.operation,
      JSON.stringify(entry.payload),
      entry.createdAt,
      entry.createdAt
    );
  }

  async getPendingOutboxCount(): Promise<number> {
    const row = await this.database.getFirstAsync<{ count: number }>(
      "SELECT COUNT(*) AS count FROM sync_outbox WHERE status = 'pending'"
    );
    return row?.count ?? 0;
  }
}
