import type { HikeDTO, HikeLifecycle, PointDTO } from "@/types/contracts/v1";
import {
  POINT_VALIDATION_VERSION,
  validateObservedPoint,
  type PointValidationResult,
} from "@/utils/recording/pointValidation";
import {
  accumulateMetricPoint,
  calculateCumulativeMetrics,
  calculateDurationMetrics,
  DISTANCE_ALGORITHM_VERSION,
  ELEVATION_ALGORITHM_VERSION,
  initialMetricAccumulator,
  METRIC_PROCESSOR_VERSION,
  MOVING_TIME_ALGORITHM_VERSION,
  type MetricAccumulator,
  type MetricEvent,
  type MetricPoint,
} from "@/utils/recording/metrics";

export type SqlResult = { changes: number; lastInsertRowId: number };

export type RecordingTransaction = {
  runAsync(sql: string, ...params: unknown[]): Promise<SqlResult>;
  getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null>;
  getAllAsync<T>(sql: string, ...params: unknown[]): Promise<T[]>;
};

export type RecordingDatabase = RecordingTransaction & {
  getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null>;
  getAllAsync<T>(sql: string, ...params: unknown[]): Promise<T[]>;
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
export const LOCAL_DRAFT_RETENTION_DAYS = 7;
const PRUNABLE_LIFECYCLES: readonly HikeLifecycle[] = ["draft", "preparing", "start_failed", "discarded", "deleted"];

export type ActiveRecordingSession = {
  hikeId: string;
  deviceSessionId: string;
  segmentId: string;
  nextSequence: number;
  lastObservedAt?: string;
  lastObservedPoint?: Pick<ObservedPointInput, "latitude" | "longitude" | "observedAt">;
  lastAcceptedPoint?: Pick<ObservedPointInput, "latitude" | "longitude" | "observedAt">
    & { speedMps?: number | null };
  metricProcessorVersion?: string;
  metricAccumulator?: MetricAccumulator;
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
  providerTimestampRaw?: string | null;
  normalizationError?: "invalid_timestamp" | null;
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

export type PauseResumeTransitionInput =
  | (SegmentTransitionInput & {
      eventType: "paused";
      lifecycleFrom: "recording";
      lifecycleTo: "paused";
      nextSegmentId?: never;
    })
  | (SegmentTransitionInput & {
      eventType: "resumed";
      lifecycleFrom: "paused" | "interrupted";
      lifecycleTo: "recording";
      nextSegmentId: string;
    });

export type PauseResumeTransitionResult = "applied" | "already_applied";

type LocalHikeRow = {
  client_hike_id: string;
  server_hike_id: string | null;
  owner_id: string | null;
  route_id: string | null;
  lifecycle: HikeLifecycle;
  title: string;
  notes: string | null;
  started_at: string;
  finished_at: string | null;
  latest_sequence: number;
  created_at: string;
  updated_at: string;
};

type LocalPointRow = {
  id: number;
  hike_id: string;
  device_session_id: string;
  sequence: number;
  segment_id: string;
  latitude: number;
  longitude: number;
  altitude_m: number | null;
  observed_at: string;
  received_at: string;
  horizontal_accuracy_m: number | null;
  vertical_accuracy_m: number | null;
  speed_m_s: number | null;
  heading_degrees: number | null;
  accepted: number | null;
  rejection_reason: string | null;
  processing_version: string | null;
};

type LocalSegmentEventRow = Pick<MetricEvent, "eventType" | "occurredAt"> & {
  event_type: MetricEvent["eventType"];
  occurred_at: string;
};

type LocalSummaryRow = {
  distance_m: number;
  elapsed_time_s: number;
  moving_time_s: number;
  paused_time_s: number;
  elevation_gain_m: number;
  elevation_loss_m: number;
  highest_altitude_m: number | null;
  lowest_altitude_m: number | null;
  point_count: number;
  metric_state: "provisional" | "canonical";
  metric_version_json: string | null;
  updated_at: string;
};

export type LocalHikeSnapshot = {
  hike: HikeDTO;
  points: PointDTO[];
};

export type RecoveredRecording = LocalHikeSnapshot & {
  session: ActiveRecordingSession;
};

export class MissingActiveRecordingSessionError extends Error {
  constructor() {
    super("A delivered location batch has no active recording session.");
    this.name = "MissingActiveRecordingSessionError";
  }
}

export class MissingActiveHikeError extends Error {
  constructor(hikeId: string) {
    super(`The active recording session references missing hike ${hikeId}.`);
    this.name = "MissingActiveHikeError";
  }
}

export class LifecycleTransitionConflictError extends Error {
  constructor(
    public readonly expected: HikeLifecycle,
    public readonly actual: HikeLifecycle
  ) {
    super(`Expected active hike lifecycle ${expected}, but found ${actual}.`);
    this.name = "LifecycleTransitionConflictError";
  }
}

export class InvalidPauseResumeTransitionError extends Error {
  constructor() {
    super("Pause/resume transitions must use a canonical lifecycle pair and a fresh resume segment.");
    this.name = "InvalidPauseResumeTransitionError";
  }
}

export function createLocalPointId(hikeId: string, deviceSessionId: string, sequence: number): string {
  return `${hikeId}:${deviceSessionId}:${sequence}`;
}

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

  /** Reads SQLite records through the canonical v1 DTO boundary used by UI. */
  async getHikeSnapshot(hikeId: string, asOf = new Date().toISOString()): Promise<LocalHikeSnapshot | null> {
    const hike = await this.database.getFirstAsync<LocalHikeRow>(
      `SELECT client_hike_id, server_hike_id, owner_id, route_id, lifecycle, title, notes,
        started_at, finished_at, latest_sequence, created_at, updated_at
       FROM hikes WHERE client_hike_id = ?`,
      hikeId
    );
    if (!hike) return null;

    const [pointRows, eventRows, summaryRow] = await Promise.all([
      this.database.getAllAsync<LocalPointRow>(
        `SELECT id, hike_id, device_session_id, sequence, segment_id, latitude, longitude, altitude_m,
          observed_at, received_at, horizontal_accuracy_m, vertical_accuracy_m, speed_m_s, heading_degrees,
          accepted, rejection_reason, processing_version
         FROM observed_points WHERE hike_id = ? ORDER BY sequence ASC`,
        hikeId
      ),
      this.database.getAllAsync<LocalSegmentEventRow>(
        "SELECT event_type, occurred_at FROM segment_events WHERE hike_id = ? ORDER BY occurred_at ASC",
        hikeId
      ),
      this.database.getFirstAsync<LocalSummaryRow>(
        `SELECT distance_m, elapsed_time_s, moving_time_s, paused_time_s, elevation_gain_m,
          elevation_loss_m, highest_altitude_m, lowest_altitude_m, point_count, metric_state,
          metric_version_json, updated_at
         FROM hike_summaries WHERE hike_id = ?`,
        hikeId
      ),
    ]);
    const points = pointRows.map(toPointDto);
    const metricEvents = eventRows.map((event) => ({ eventType: event.event_type, occurredAt: event.occurred_at }));
    const duration = calculateDurationMetrics(metricEvents, hike.finished_at ?? asOf);
    const acceptedPointCount = points.filter((point) => point.accepted === true).length;
    const lastAcceptedPoint = points.filter((point) => point.accepted).at(-1);
    const useCheckpoint = summaryRow !== null
      && summaryRow.point_count === acceptedPointCount
      && summaryUsesCurrentAlgorithms(summaryRow.metric_version_json, lastAcceptedPoint?.sequence ?? null);
    const calculatedMetrics = useCheckpoint
      ? null
      : calculateCumulativeMetrics(points.map(toMetricPoint), metricEvents, hike.finished_at ?? asOf);
    const distanceM = useCheckpoint ? summaryRow.distance_m : (calculatedMetrics?.distanceM ?? 0);
    const elevationGainM = useCheckpoint ? summaryRow.elevation_gain_m : (calculatedMetrics?.elevationGainM ?? 0);
    const elevationLossM = useCheckpoint ? summaryRow.elevation_loss_m : (calculatedMetrics?.elevationLossM ?? 0);
    const highestAltitudeM = useCheckpoint ? summaryRow.highest_altitude_m : (calculatedMetrics?.highestAltitudeM ?? null);
    const lowestAltitudeM = useCheckpoint ? summaryRow.lowest_altitude_m : (calculatedMetrics?.lowestAltitudeM ?? null);

    return {
      hike: {
        schema_version: 1,
        id: hike.server_hike_id,
        client_hike_id: hike.client_hike_id,
        owner_id: hike.owner_id ?? "local-device",
        route_id: hike.route_id,
        route_version: null,
        title: hike.title,
        notes: hike.notes,
        lifecycle: hike.lifecycle,
        start_time: hike.started_at,
        end_time: hike.finished_at,
        metrics: {
          schema_version: 1,
          state: summaryRow?.metric_state ?? "provisional",
          distance_m: distanceM,
          elapsed_time_s: duration.elapsedTimeS,
          moving_time_s: duration.movingTimeS,
          paused_time_s: duration.pausedTimeS,
          elevation_gain_m: elevationGainM,
          elevation_loss_m: elevationLossM,
          highest_altitude_m: highestAltitudeM,
          lowest_altitude_m: lowestAltitudeM,
          point_count: acceptedPointCount,
          version: {
            distance_algorithm: DISTANCE_ALGORITHM_VERSION,
            elevation_algorithm: ELEVATION_ALGORITHM_VERSION,
            elevation_source: "device",
            moving_time_algorithm: MOVING_TIME_ALGORITHM_VERSION,
            simplification_algorithm: "none-v1",
            calculated_at: asOf,
            point_sequence: lastAcceptedPoint?.sequence ?? null,
          },
        },
        latest_sequence: hike.latest_sequence >= 0 ? hike.latest_sequence : null,
        terrain_tags: [],
        created_at: hike.created_at,
        updated_at: hike.updated_at,
      },
      points,
    };
  }

  /** Rebuilds a native recording checkpoint after an app process interruption. */
  async recoverActiveRecording(): Promise<RecoveredRecording | null> {
    const active = await this.database.getFirstAsync<Pick<LocalHikeRow, "client_hike_id">>(
      `SELECT client_hike_id FROM hikes
       WHERE lifecycle IN ('recording', 'paused')
       ORDER BY started_at DESC LIMIT 1`
    );
    if (!active) return null;

    const snapshot = await this.getHikeSnapshot(active.client_hike_id);
    if (!snapshot) return null;

    const currentSession = await this.getActiveSession(this.database);
    const lastPoint = snapshot.points.at(-1);
    const lastAcceptedPoint = snapshot.points.filter((point) => point.accepted === true).at(-1);
    const lastObservedPoint = snapshot.points
      .filter((point) => !["invalid_timestamp", "implausible_timestamp"].includes(point.rejection_reason ?? ""))
      .filter((point) => Number.isFinite(Date.parse(point.observed_at)))
      .sort((left, right) => Date.parse(left.observed_at) - Date.parse(right.observed_at))
      .at(-1);
    const matchingSession = currentSession?.hikeId === active.client_hike_id ? currentSession : null;
    const session: ActiveRecordingSession = {
      hikeId: active.client_hike_id,
      deviceSessionId: matchingSession?.deviceSessionId
        ?? lastPoint?.device_session_id
        ?? `recovered-${active.client_hike_id}`,
      segmentId: matchingSession?.segmentId
        ?? lastPoint?.segment_id
        ?? `recovered-${active.client_hike_id}`,
      nextSequence: Math.max(matchingSession?.nextSequence ?? 0, (lastPoint?.sequence ?? -1) + 1),
      lastObservedAt: lastObservedPoint?.observed_at,
      lastObservedPoint: lastObservedPoint
        ? {
            latitude: lastObservedPoint.lat,
            longitude: lastObservedPoint.lng,
            observedAt: lastObservedPoint.observed_at,
          }
        : undefined,
      lastAcceptedPoint: lastAcceptedPoint
        ? {
            latitude: lastAcceptedPoint.lat,
            longitude: lastAcceptedPoint.lng,
            observedAt: lastAcceptedPoint.observed_at,
            speedMps: lastAcceptedPoint.speed_m_s,
          }
        : undefined,
    };
    await this.activateRecordingSession(session, snapshot.hike.updated_at);
    return { ...snapshot, session };
  }

  /** Permanently removes a non-active local draft and all its bounded children. */
  async deleteLocalDraft(hikeId: string): Promise<boolean> {
    let deleted = false;
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      deleted = await this.deletePrunableHike(transaction, hikeId);
    });
    return deleted;
  }

  /** Removes stale local drafts and terminal placeholders after the retention window. */
  async pruneAbandonedDrafts(cutoffAt: string): Promise<number> {
    let deleted = 0;
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      const rows = await transaction.getAllAsync<{ client_hike_id: string }>(
        `SELECT client_hike_id FROM hikes
         WHERE lifecycle IN ('draft', 'preparing', 'start_failed', 'discarded', 'deleted')
           AND updated_at < ?`,
        cutoffAt
      );
      for (const row of rows) {
        if (await this.deletePrunableHike(transaction, row.client_hike_id)) deleted += 1;
      }
    });
    return deleted;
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
      if (!session) throw new MissingActiveRecordingSessionError();
      const hike = await transaction.getFirstAsync<Pick<LocalHikeRow, "lifecycle">>(
        "SELECT lifecycle FROM hikes WHERE client_hike_id = ?",
        session.hikeId
      );
      if (!hike) throw new MissingActiveHikeError(session.hikeId);
      let metricAccumulator = session.metricProcessorVersion === METRIC_PROCESSOR_VERSION
        && session.metricAccumulator
        ? session.metricAccumulator
        : await rebuildMetricAccumulator(transaction, session.hikeId);

      for (const point of points) {
        const sequence = session.nextSequence++;
        const validation = validationForDeliveredPoint(point, session, hike.lifecycle);
        if (validation.startsNewSegment) {
          session.segmentId = `${session.deviceSessionId}:gap:${sequence}`;
        }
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
        metricAccumulator = accumulateMetricPoint(metricAccumulator, toMetricPointFromPersisted(saved));
        await transaction.runAsync(
          `INSERT INTO observed_points (
            hike_id, device_session_id, sequence, segment_id, latitude, longitude, altitude_m, observed_at, received_at,
            horizontal_accuracy_m, vertical_accuracy_m, speed_m_s, heading_degrees, accepted, rejection_reason,
            processing_version, metadata_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
          saved.processingVersion,
          JSON.stringify({
            provider_timestamp_raw: saved.providerTimestampRaw ?? null,
            normalization_error: saved.normalizationError ?? null,
          })
        );
        await transaction.runAsync(
          `INSERT INTO sync_outbox (
            id, hike_id, entity_type, entity_id, operation, payload_json, created_at, updated_at
          ) VALUES (?, ?, 'point', ?, 'create', ?, ?, ?)`,
          `${saved.hikeId}:point:${saved.deviceSessionId}:${saved.sequence}`,
          saved.hikeId,
          createLocalPointId(saved.hikeId, saved.deviceSessionId, saved.sequence),
          JSON.stringify(saved),
          saved.receivedAt,
          saved.receivedAt
        );
        persisted.push(saved);
        if (
          !point.normalizationError
          && (!session.lastObservedAt || Date.parse(point.observedAt) > Date.parse(session.lastObservedAt))
        ) {
          session.lastObservedAt = point.observedAt;
          session.lastObservedPoint = {
            latitude: point.latitude,
            longitude: point.longitude,
            observedAt: point.observedAt,
          };
        }
        if (saved.accepted) {
          session.lastAcceptedPoint = {
            latitude: point.latitude,
            longitude: point.longitude,
            observedAt: point.observedAt,
            speedMps: point.speedMps,
          };
        }
      }

      const last = persisted.at(-1);
      if (!last) return;
      session.metricProcessorVersion = METRIC_PROCESSOR_VERSION;
      session.metricAccumulator = metricAccumulator;
      const eventRows = await transaction.getAllAsync<LocalSegmentEventRow>(
        "SELECT event_type, occurred_at FROM segment_events WHERE hike_id = ? ORDER BY occurred_at ASC",
        last.hikeId
      );
      const duration = calculateDurationMetrics(
        eventRows.map((event) => ({ eventType: event.event_type, occurredAt: event.occurred_at })),
        last.receivedAt
      );
      await transaction.runAsync(
        `UPDATE hike_summaries SET
          distance_m = ?, elapsed_time_s = ?, moving_time_s = ?, paused_time_s = ?,
          elevation_gain_m = ?, elevation_loss_m = ?, highest_altitude_m = ?, lowest_altitude_m = ?,
          point_count = ?, metric_state = 'provisional', metric_version_json = ?, updated_at = ?
         WHERE hike_id = ?`,
        metricAccumulator.distanceM,
        duration.elapsedTimeS,
        duration.movingTimeS,
        duration.pausedTimeS,
        metricAccumulator.elevationGainM,
        metricAccumulator.elevationLossM,
        metricAccumulator.highestAltitudeM,
        metricAccumulator.lowestAltitudeM,
        metricAccumulator.pointCount,
        JSON.stringify(metricVersion(last.receivedAt, metricAccumulator.lastAcceptedSequence)),
        last.receivedAt,
        last.hikeId
      );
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

  /**
   * Compare-and-sets a pause/resume boundary. Repeated delivery is idempotent
   * once the requested target lifecycle has already committed.
   */
  async recordPauseResumeTransition(
    event: PauseResumeTransitionInput
  ): Promise<PauseResumeTransitionResult> {
    const isPause = event.eventType === "paused"
      && event.lifecycleFrom === "recording"
      && event.lifecycleTo === "paused"
      && event.nextSegmentId === undefined;
    const isResume = event.eventType === "resumed"
      && (event.lifecycleFrom === "paused" || event.lifecycleFrom === "interrupted")
      && event.lifecycleTo === "recording"
      && event.nextSegmentId.length > 0;
    if (!isPause && !isResume) throw new InvalidPauseResumeTransitionError();

    const result = await this.recordSegmentTransition(event, event.lifecycleFrom);
    if (result === "missing_session") throw new MissingActiveRecordingSessionError();
    return result;
  }

  /** Records a non-pause lifecycle boundary and its audit facts atomically. */
  async recordActiveSegmentTransition(event: SegmentTransitionInput): Promise<boolean> {
    return (await this.recordSegmentTransition(event)) !== "missing_session";
  }

  private async recordSegmentTransition(
    event: SegmentTransitionInput,
    expectedLifecycle?: HikeLifecycle
  ): Promise<PauseResumeTransitionResult | "missing_session"> {
    let result: PauseResumeTransitionResult | "missing_session" = "missing_session";
    await this.database.withExclusiveTransactionAsync(async (transaction) => {
      const session = await this.getActiveSession(transaction);
      if (!session) return;

      const segmentId = event.nextSegmentId ?? session.segmentId;
      if (expectedLifecycle) {
        const current = await transaction.getFirstAsync<Pick<LocalHikeRow, "lifecycle">>(
          "SELECT lifecycle FROM hikes WHERE client_hike_id = ?",
          session.hikeId
        );
        if (!current) throw new MissingActiveHikeError(session.hikeId);
        if (current.lifecycle === event.lifecycleTo) {
          result = "already_applied";
          return;
        }
        if (current.lifecycle !== expectedLifecycle) {
          throw new LifecycleTransitionConflictError(expectedLifecycle, current.lifecycle);
        }
        const update = await transaction.runAsync(
          `UPDATE hikes
           SET lifecycle = ?, finished_at = CASE WHEN ? = 'completed_local' THEN ? ELSE finished_at END, updated_at = ?
           WHERE client_hike_id = ? AND lifecycle = ?`,
          event.lifecycleTo,
          event.lifecycleTo,
          event.occurredAt,
          event.recordedAt,
          session.hikeId,
          expectedLifecycle
        );
        if (update.changes !== 1) {
          throw new LifecycleTransitionConflictError(expectedLifecycle, current.lifecycle);
        }
      } else {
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
      }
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
      const eventRows = await transaction.getAllAsync<LocalSegmentEventRow>(
        "SELECT event_type, occurred_at FROM segment_events WHERE hike_id = ? ORDER BY occurred_at ASC",
        session.hikeId
      );
      const duration = calculateDurationMetrics(
        eventRows.map((row) => ({ eventType: row.event_type, occurredAt: row.occurred_at })),
        event.occurredAt
      );
      await transaction.runAsync(
        `UPDATE hike_summaries
         SET elapsed_time_s = ?, moving_time_s = ?, paused_time_s = ?, updated_at = ?
         WHERE hike_id = ?`,
        duration.elapsedTimeS,
        duration.movingTimeS,
        duration.pausedTimeS,
        event.recordedAt,
        session.hikeId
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
      result = "applied";
    });
    return result;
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

  private async deletePrunableHike(transaction: RecordingTransaction, hikeId: string): Promise<boolean> {
    const hike = await transaction.getFirstAsync<{ lifecycle: HikeLifecycle }>(
      "SELECT lifecycle FROM hikes WHERE client_hike_id = ?",
      hikeId
    );
    if (!hike || !PRUNABLE_LIFECYCLES.includes(hike.lifecycle)) return false;

    const activeSession = await this.getActiveSession(transaction);
    if (activeSession?.hikeId === hikeId) return false;

    await transaction.runAsync("DELETE FROM sync_outbox WHERE hike_id = ?", hikeId);
    await transaction.runAsync("DELETE FROM observed_points WHERE hike_id = ?", hikeId);
    await transaction.runAsync("DELETE FROM segment_events WHERE hike_id = ?", hikeId);
    await transaction.runAsync("DELETE FROM hike_summaries WHERE hike_id = ?", hikeId);
    await transaction.runAsync("DELETE FROM hikes WHERE client_hike_id = ?", hikeId);
    return true;
  }
}

function validationForDeliveredPoint(
  point: ObservedPointInput,
  session: ActiveRecordingSession,
  lifecycle: HikeLifecycle
): PointValidationResult {
  if (point.normalizationError === "invalid_timestamp") {
    return {
      accepted: false,
      rejectionReason: "invalid_timestamp",
      processingVersion: POINT_VALIDATION_VERSION,
    };
  }
  if (lifecycle !== "recording") {
    return {
      accepted: false,
      rejectionReason: "inactive_lifecycle",
      processingVersion: POINT_VALIDATION_VERSION,
    };
  }
  return validateObservedPoint(point, session);
}

function metricVersion(calculatedAt: string, pointSequence: number | null) {
  return {
    distance_algorithm: DISTANCE_ALGORITHM_VERSION,
    elevation_algorithm: ELEVATION_ALGORITHM_VERSION,
    elevation_source: "device",
    moving_time_algorithm: MOVING_TIME_ALGORITHM_VERSION,
    simplification_algorithm: "none-v1",
    calculated_at: calculatedAt,
    point_sequence: pointSequence,
  };
}

function summaryUsesCurrentAlgorithms(
  serializedVersion: string | null,
  pointSequence: number | null
): boolean {
  if (!serializedVersion) return false;
  try {
    const version = JSON.parse(serializedVersion) as Record<string, unknown>;
    return version.distance_algorithm === DISTANCE_ALGORITHM_VERSION
      && version.elevation_algorithm === ELEVATION_ALGORITHM_VERSION
      && version.moving_time_algorithm === MOVING_TIME_ALGORITHM_VERSION
      && version.point_sequence === pointSequence;
  } catch {
    return false;
  }
}

async function rebuildMetricAccumulator(
  transaction: Pick<RecordingTransaction, "getAllAsync">,
  hikeId: string
): Promise<MetricAccumulator> {
  const rows = await transaction.getAllAsync<LocalPointRow>(
    `SELECT id, hike_id, device_session_id, sequence, segment_id, latitude, longitude, altitude_m,
      observed_at, received_at, horizontal_accuracy_m, vertical_accuracy_m, speed_m_s, heading_degrees,
      accepted, rejection_reason, processing_version
     FROM observed_points WHERE hike_id = ? ORDER BY sequence ASC`,
    hikeId
  );
  return rows
    .map(toPointDto)
    .map(toMetricPoint)
    .reduce(accumulateMetricPoint, initialMetricAccumulator());
}

function toMetricPointFromPersisted(point: PersistedObservedPoint): MetricPoint {
  return {
    sequence: point.sequence,
    segmentId: point.segmentId,
    latitude: point.latitude,
    longitude: point.longitude,
    altitudeM: point.altitudeM,
    verticalAccuracyM: point.verticalAccuracyM,
    accepted: point.accepted,
  };
}

function toPointDto(row: LocalPointRow): PointDTO {
  return {
    schema_version: 1,
    id: createLocalPointId(row.hike_id, row.device_session_id, row.sequence),
    hike_id: row.hike_id,
    device_session_id: row.device_session_id,
    sequence: row.sequence,
    segment_id: row.segment_id,
    lat: row.latitude,
    lng: row.longitude,
    altitude: row.altitude_m,
    observed_at: row.observed_at,
    received_at: row.received_at,
    horizontal_accuracy_m: row.horizontal_accuracy_m,
    vertical_accuracy_m: row.vertical_accuracy_m,
    speed_m_s: row.speed_m_s,
    heading_degrees: row.heading_degrees,
    accepted: row.accepted === null ? null : row.accepted === 1,
    rejection_reason: row.rejection_reason,
    processing_version: row.processing_version,
  };
}

function toMetricPoint(point: PointDTO): MetricPoint {
  return {
    sequence: point.sequence,
    segmentId: point.segment_id,
    latitude: point.lat,
    longitude: point.lng,
    altitudeM: point.altitude,
    verticalAccuracyM: point.vertical_accuracy_m,
    accepted: point.accepted === true,
  };
}
