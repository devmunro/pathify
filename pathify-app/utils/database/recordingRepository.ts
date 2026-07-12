import type { HikeLifecycle } from "@/types/contracts/v1";
import { validateObservedPoint } from "@/utils/recording/pointValidation";

export type SqlResult = { changes: number; lastInsertRowId: number };

export type RecordingTransaction = {
  runAsync(sql: string, ...params: unknown[]): Promise<SqlResult>;
  getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null>;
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

const ACTIVE_RECORDING_SESSION_KEY = "active_recording_session";

export type ActiveRecordingSession = {
  hikeId: string;
  deviceSessionId: string;
  segmentId: string;
  nextSequence: number;
  lastObservedAt?: string;
  lastAcceptedPoint?: Pick<ObservedPointInput, "latitude" | "longitude" | "observedAt">;
};

export type ObservedPointInput = {
  latitude: number;
  longitude: number;
  altitudeM: number | null;
  observedAt: string;
  receivedAt: string;
  horizontalAccuracyM: number | null;
  verticalAccuracyM: number | null;
  speedMps: number | null;
  headingDegrees: number | null;
};

export type PersistedObservedPoint = ObservedPointInput & {
  hikeId: string;
  deviceSessionId: string;
  segmentId: string;
  sequence: number;
  accepted: boolean;
  rejectionReason: string | null;
  processingVersion: string;
};

export type SegmentTransitionInput = {
  id: string;
  eventType: "recording_started" | "paused" | "resumed" | "completed" | "interrupted";
  lifecycleFrom: HikeLifecycle | null;
  lifecycleTo: HikeLifecycle;
  occurredAt: string;
  recordedAt: string;
  nextSegmentId?: string;
  metadata?: Record<string, unknown>;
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

  async activateRecordingSession(session: ActiveRecordingSession, updatedAt: string): Promise<void> {
    await this.database.runAsync(
      `INSERT INTO local_database_metadata (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      ACTIVE_RECORDING_SESSION_KEY,
      JSON.stringify(session),
      updatedAt
    );
  }

  async clearActiveRecordingSession(): Promise<void> {
    await this.database.runAsync("DELETE FROM local_database_metadata WHERE key = ?", ACTIVE_RECORDING_SESSION_KEY);
  }

  /** Writes a callback batch, its outbox records, and sequence checkpoint atomically. */
  async persistActiveLocationBatch(points: readonly ObservedPointInput[]): Promise<PersistedObservedPoint[]> {
    if (points.length === 0) return [];

    const persisted: PersistedObservedPoint[] = [];
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      const session = await this.getActiveSession(transaction);
      if (!session) return;

      for (const point of points) {
        const sequence = session.nextSequence++;
        const validation = validateObservedPoint(point, session);
        const saved: PersistedObservedPoint = {
          ...point,
          hikeId: session.hikeId,
          deviceSessionId: session.deviceSessionId,
          segmentId: session.segmentId,
          sequence,
          accepted: validation.accepted,
          rejectionReason: validation.rejectionReason,
          processingVersion: validation.processingVersion,
        };
        await transaction.runAsync(
          `INSERT INTO observed_points (
            hike_id, device_session_id, sequence, segment_id, latitude, longitude, altitude_m, observed_at, received_at,
            horizontal_accuracy_m, vertical_accuracy_m, speed_m_s, heading_degrees, accepted, rejection_reason, processing_version
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          saved.hikeId,
          saved.deviceSessionId,
          saved.sequence,
          saved.segmentId,
          saved.latitude,
          saved.longitude,
          saved.altitudeM,
          saved.observedAt,
          saved.receivedAt,
          saved.horizontalAccuracyM,
          saved.verticalAccuracyM,
          saved.speedMps,
          saved.headingDegrees,
          saved.accepted ? 1 : 0,
          saved.rejectionReason,
          saved.processingVersion
        );
        await transaction.runAsync(
          `INSERT INTO sync_outbox (
            id, hike_id, entity_type, entity_id, operation, payload_json, created_at, updated_at
          ) VALUES (?, ?, 'point', ?, 'create', ?, ?, ?)`,
          `${saved.hikeId}:point:${saved.deviceSessionId}:${saved.sequence}`,
          saved.hikeId,
          `${saved.deviceSessionId}:${saved.sequence}`,
          JSON.stringify(saved),
          saved.receivedAt,
          saved.receivedAt
        );
        persisted.push(saved);
        if (!session.lastObservedAt || Date.parse(point.observedAt) > Date.parse(session.lastObservedAt)) {
          session.lastObservedAt = point.observedAt;
        }
        if (saved.accepted) {
          session.lastAcceptedPoint = {
            latitude: point.latitude,
            longitude: point.longitude,
            observedAt: point.observedAt,
          };
        }
      }

      const last = persisted.at(-1);
      if (!last) return;
      await transaction.runAsync(
        "UPDATE hikes SET latest_sequence = ?, updated_at = ? WHERE client_hike_id = ?",
        last.sequence,
        last.receivedAt,
        last.hikeId
      );
      await transaction.runAsync(
        "UPDATE local_database_metadata SET value = ?, updated_at = ? WHERE key = ?",
        JSON.stringify(session),
        last.receivedAt,
        ACTIVE_RECORDING_SESSION_KEY
      );
    });

    return persisted;
  }

  /** Records a timing boundary and lifecycle update in the same durable write. */
  async recordActiveSegmentTransition(event: SegmentTransitionInput): Promise<boolean> {
    let recorded = false;
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      const session = await this.getActiveSession(transaction);
      if (!session) return;

      const segmentId = event.nextSegmentId ?? session.segmentId;
      await transaction.runAsync(
        `INSERT INTO segment_events (
          id, hike_id, segment_id, event_type, lifecycle_from, lifecycle_to, occurred_at, recorded_at, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        event.id,
        session.hikeId,
        segmentId,
        event.eventType,
        event.lifecycleFrom,
        event.lifecycleTo,
        event.occurredAt,
        event.recordedAt,
        JSON.stringify(event.metadata ?? {})
      );
      await transaction.runAsync(
        `UPDATE hikes
         SET lifecycle = ?, finished_at = CASE WHEN ? = 'completed_local' THEN ? ELSE finished_at END, updated_at = ?
         WHERE client_hike_id = ?`,
        event.lifecycleTo,
        event.lifecycleTo,
        event.occurredAt,
        event.recordedAt,
        session.hikeId
      );
      await transaction.runAsync(
        `INSERT INTO sync_outbox (
          id, hike_id, entity_type, entity_id, operation, payload_json, created_at, updated_at
        ) VALUES (?, ?, 'segment_event', ?, 'create', ?, ?, ?)`,
        `${session.hikeId}:segment-event:${event.id}`,
        session.hikeId,
        event.id,
        JSON.stringify({ ...event, hikeId: session.hikeId, segmentId }),
        event.recordedAt,
        event.recordedAt
      );

      if (event.nextSegmentId) {
        session.segmentId = event.nextSegmentId;
        await transaction.runAsync(
          "UPDATE local_database_metadata SET value = ?, updated_at = ? WHERE key = ?",
          JSON.stringify(session),
          event.recordedAt,
          ACTIVE_RECORDING_SESSION_KEY
        );
      }
      recorded = true;
    });
    return recorded;
  }

  private async getActiveSession(transaction: Pick<RecordingTransaction, "getFirstAsync">): Promise<ActiveRecordingSession | null> {
    const row = await transaction.getFirstAsync<{ value: string }>(
      "SELECT value FROM local_database_metadata WHERE key = ?",
      ACTIVE_RECORDING_SESSION_KEY
    );
    if (!row) return null;

    try {
      const session = JSON.parse(row.value) as ActiveRecordingSession;
      if (!session.hikeId || !session.deviceSessionId || !session.segmentId || !Number.isInteger(session.nextSequence)) {
        return null;
      }
      return session;
    } catch {
      return null;
    }
  }
}
