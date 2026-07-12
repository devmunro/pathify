import {
  RecordingRepository,
  type RecordingDatabase,
  type RecordingTransaction,
  type SqlResult,
} from "@/utils/database/recordingRepository";
import { playMockGpsSequence } from "@/utils/recording/mockTrailSimulator";

type HikeRow = Record<string, unknown>;
type PointRow = Record<string, unknown>;
type EventRow = Record<string, unknown>;

class SimulatedRecordingDatabase implements RecordingDatabase {
  private session: string | null = null;
  private hikes = new Map<string, HikeRow>();
  private points: PointRow[] = [];
  private events: EventRow[] = [];

  async runAsync(sql: string, ...params: unknown[]): Promise<SqlResult> {
    if (sql.includes("INSERT INTO hikes")) {
      const [id, owner, route, lifecycle, title, notes, started, _metadata, created, updated] = params;
      this.hikes.set(String(id), {
        client_hike_id: id, server_hike_id: null, owner_id: owner, route_id: route, lifecycle, title, notes,
        started_at: started, finished_at: null, latest_sequence: -1, created_at: created, updated_at: updated,
      });
    } else if (sql.includes("local_database_metadata") && sql.includes("INSERT")) {
      this.session = String(params[1]);
    } else if (sql.includes("UPDATE local_database_metadata")) {
      this.session = String(params[0]);
    } else if (sql.includes("INSERT INTO observed_points")) {
      const [hikeId, deviceSessionId, sequence, segmentId, latitude, longitude, altitudeM, observedAt, receivedAt, horizontalAccuracyM, verticalAccuracyM, speedMps, headingDegrees, accepted, rejectionReason, processingVersion] = params;
      this.points.push({
        id: this.points.length + 1, hike_id: hikeId, device_session_id: deviceSessionId, sequence, segment_id: segmentId,
        latitude, longitude, altitude_m: altitudeM, observed_at: observedAt, received_at: receivedAt,
        horizontal_accuracy_m: horizontalAccuracyM, vertical_accuracy_m: verticalAccuracyM, speed_m_s: speedMps,
        heading_degrees: headingDegrees, accepted, rejection_reason: rejectionReason, processing_version: processingVersion,
      });
    } else if (sql.includes("UPDATE hikes SET latest_sequence")) {
      const [sequence, updatedAt, hikeId] = params;
      const hike = this.hikes.get(String(hikeId));
      if (hike) Object.assign(hike, { latest_sequence: sequence, updated_at: updatedAt });
    } else if (sql.includes("INSERT INTO segment_events")) {
      const [_id, hikeId, _segmentId, eventType, _from, _to, occurredAt] = params;
      this.events.push({ hike_id: hikeId, event_type: eventType, occurred_at: occurredAt });
    } else if (sql.includes("SET lifecycle")) {
      const [lifecycle, _completedLifecycle, occurredAt, updatedAt, hikeId] = params;
      const hike = this.hikes.get(String(hikeId));
      if (hike) Object.assign(hike, { lifecycle, finished_at: lifecycle === "completed_local" ? occurredAt : hike.finished_at, updated_at: updatedAt });
    }
    return { changes: 1, lastInsertRowId: this.points.length };
  }

  async getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null> {
    if (sql.includes("local_database_metadata")) return this.session ? ({ value: this.session } as T) : null;
    if (sql.includes("FROM hikes WHERE client_hike_id")) return (this.hikes.get(String(params[0])) ?? null) as T | null;
    if (sql.includes("WHERE lifecycle IN")) return (Array.from(this.hikes.values()).find((hike) => hike.lifecycle === "recording" || hike.lifecycle === "paused") ?? null) as T | null;
    return null;
  }

  async getAllAsync<T>(sql: string, ...params: unknown[]): Promise<T[]> {
    const hikeId = String(params[0]);
    if (sql.includes("FROM observed_points")) return this.points.filter((point) => point.hike_id === hikeId) as T[];
    if (sql.includes("FROM segment_events")) return this.events.filter((event) => event.hike_id === hikeId) as T[];
    return [];
  }

  async withExclusiveTransactionAsync(task: (transaction: RecordingTransaction) => Promise<void>): Promise<void> {
    await task(this);
  }
}

describe("mock GPS recording simulation", () => {
  it("persists a standard multi-batch trail and produces the expected canonical distance", async () => {
    const repository = new RecordingRepository(new SimulatedRecordingDatabase());
    const startedAt = "2026-07-12T09:00:00.000Z";
    await repository.createHike({ clientHikeId: "sim-hike", lifecycle: "recording", startedAt, createdAt: startedAt });
    await repository.activateRecordingSession({ hikeId: "sim-hike", deviceSessionId: "sim-session", segmentId: "sim-segment", nextSequence: 0 }, startedAt);
    await repository.recordActiveSegmentTransition({
      id: "sim-start", eventType: "recording_started", lifecycleFrom: "preparing", lifecycleTo: "recording", occurredAt: startedAt, recordedAt: startedAt,
    });

    const persisted = await playMockGpsSequence(repository, [
      { latitude: 0, longitude: 0, altitudeM: 100, observedAt: "2026-07-12T09:00:00.000Z", receivedAt: "2026-07-12T09:00:00.100Z", horizontalAccuracyM: 3, verticalAccuracyM: 5, speedMps: 1.9, headingDegrees: 90 },
      { latitude: 0, longitude: 0.001, altitudeM: 104, observedAt: "2026-07-12T09:01:00.000Z", receivedAt: "2026-07-12T09:01:00.100Z", horizontalAccuracyM: 3, verticalAccuracyM: 5, speedMps: 1.9, headingDegrees: 90 },
      { latitude: 0, longitude: 0.002, altitudeM: 108, observedAt: "2026-07-12T09:02:00.000Z", receivedAt: "2026-07-12T09:02:00.100Z", horizontalAccuracyM: 3, verticalAccuracyM: 5, speedMps: 1.9, headingDegrees: 90 },
    ], 2);
    await repository.recordActiveSegmentTransition({
      id: "sim-complete", eventType: "completed", lifecycleFrom: "recording", lifecycleTo: "completed_local", occurredAt: "2026-07-12T09:02:00.000Z", recordedAt: "2026-07-12T09:02:00.100Z",
    });

    const snapshot = await repository.getHikeSnapshot("sim-hike");
    expect(persisted.every((point) => point.accepted)).toBe(true);
    expect(snapshot?.points).toHaveLength(3);
    expect(snapshot?.hike.metrics.distance_m).toBeCloseTo(222.39, 1);
    expect(snapshot?.hike.metrics.elevation_gain_m).toBe(8);
    expect(snapshot?.hike.metrics).toMatchObject({ elapsed_time_s: 120, moving_time_s: 120, point_count: 3 });
  });
});
