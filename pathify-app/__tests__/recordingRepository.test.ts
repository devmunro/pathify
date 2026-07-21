import { LOCAL_DATABASE_MIGRATIONS } from "@/utils/database/schema";
import {
  ActiveLocationBatchPersistenceError,
  createLocalPointId,
  LifecycleTransitionConflictError,
  MissingActiveRecordingSessionError,
  RecordingRepository,
  type RecordingDatabase,
  type RecordingTransaction,
  type SqlResult,
} from "@/utils/database/recordingRepository";
import { recoverDurableRecording } from "@/utils/recording/recordingRecoveryCoordinator";

const result: SqlResult = { changes: 1, lastInsertRowId: 1 };

class FakeRecordingDatabase implements RecordingDatabase {
  public statements: Array<{ sql: string; params: unknown[] }> = [];
  public reads: Array<{ sql: string; params: unknown[] }> = [];
  public outboxCount = 0;
  public session: string | null = null;
  public completionReviews = new Map<string, string>();
  public transactionCount = 0;
  public hikeRow: Record<string, unknown> | null = null;
  public activeRows: Record<string, unknown>[] | null = null;
  public pointRows: Record<string, unknown>[] = [];
  public eventRows: Record<string, unknown>[] = [];
  public draftRows: Record<string, unknown>[] = [];
  public lifecycleRow: Record<string, unknown> | null = { lifecycle: "recording" };
  public summaryRow: Record<string, unknown> | null = null;

  async runAsync(sql: string, ...params: unknown[]): Promise<SqlResult> {
    this.statements.push({ sql, params });
    if (sql.includes("SET distance_m = ?, elevation_gain_m = ?, elevation_loss_m = ?")) {
      this.summaryRow = {
        ...(this.summaryRow ?? {}),
        distance_m: params[0],
        elevation_gain_m: params[1],
        elevation_loss_m: params[2],
        highest_altitude_m: params[3],
        lowest_altitude_m: params[4],
        point_count: params[5],
        metric_state: "provisional",
        metric_version_json: params[6],
        updated_at: params[7],
      };
    }
    if (sql.includes("UPDATE hikes") && sql.includes("AND lifecycle = ?")) {
      const expected = params.at(-1);
      if (this.lifecycleRow?.lifecycle !== expected) return { ...result, changes: 0 };
      this.lifecycleRow = { ...this.lifecycleRow, lifecycle: params[0] };
      if (this.hikeRow) this.hikeRow = { ...this.hikeRow, lifecycle: params[0] };
    }
    if (sql.includes("INSERT INTO sync_outbox")) this.outboxCount += 1;
    if (sql.includes("local_database_metadata") && sql.includes("INSERT")) {
      const key = String(params[0]);
      if (key === "active_recording_session") this.session = String(params[1]);
      else this.completionReviews.set(key, String(params[1]));
    }
    if (sql.includes("UPDATE local_database_metadata")) {
      const key = String(params[2]);
      if (key === "active_recording_session") this.session = String(params[0]);
      else this.completionReviews.set(key, String(params[0]));
    }
    if (sql.includes("DELETE FROM local_database_metadata")) {
      const key = String(params[0]);
      if (key === "active_recording_session") {
        const existed = this.session !== null;
        this.session = null;
        return { ...result, changes: existed ? 1 : 0 };
      }
      const current = this.completionReviews.get(key);
      if (sql.includes("AND value = ?") && current !== params[1]) return { ...result, changes: 0 };
      const existed = this.completionReviews.delete(key);
      return { ...result, changes: existed ? 1 : 0 };
    }
    if (sql.includes("SET lifecycle = 'start_failed'")) {
      this.lifecycleRow = { lifecycle: "start_failed" };
      if (this.hikeRow) this.hikeRow = { ...this.hikeRow, lifecycle: "start_failed" };
    }
    return result;
  }

  async getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null> {
    this.reads.push({ sql, params });
    if (sql.includes("SELECT value")) {
      const key = String(params[0]);
      const value = key === "active_recording_session" ? this.session : this.completionReviews.get(key);
      return value ? ({ value } as T) : null;
    }
    if (sql.includes("SELECT lifecycle, owner_id")) {
      if (sql.includes("AND owner_id = ?") && this.hikeRow?.owner_id !== params[1]) return null;
      return this.hikeRow as T | null;
    }
    if (sql.includes("SELECT lifecycle")) return this.lifecycleRow as T | null;
    if (sql.includes("FROM hike_summaries")) return this.summaryRow as T | null;
    if (sql.includes("FROM hikes")) {
      if (sql.includes("AND owner_id = ?") && this.hikeRow?.owner_id !== params[1]) return null;
      return this.hikeRow as T | null;
    }
    return { count: this.outboxCount } as T;
  }

  async getAllAsync<T>(sql: string, ...params: unknown[]): Promise<T[]> {
    if (sql.includes("FROM observed_points")) return this.pointRows as T[];
    if (sql.includes("FROM segment_events")) return this.eventRows as T[];
    if (sql.includes("WHERE lifecycle IN ('preparing', 'recording', 'paused', 'interrupted')")) {
      const rows = this.activeRows ?? (this.hikeRow ? [this.hikeRow] : []);
      return rows.filter((row) => (
        !sql.includes("AND owner_id = ?") || row.owner_id === params[0]
      )) as T[];
    }
    if (sql.includes("SELECT client_hike_id FROM hikes")) return this.draftRows as T[];
    return [];
  }

  async withExclusiveTransactionAsync(task: (transaction: RecordingTransaction) => Promise<void>): Promise<void> {
    this.transactionCount += 1;
    await task(this);
  }
}

class RollbackRecordingDatabase extends FakeRecordingDatabase {
  private pointWriteCount = 0;

  override async runAsync(sql: string, ...params: unknown[]): Promise<SqlResult> {
    if (sql.includes("INSERT INTO observed_points")) {
      this.pointWriteCount += 1;
      if (this.pointWriteCount === 2) throw new Error("simulated storage failure");
    }
    return super.runAsync(sql, ...params);
  }

  override async withExclusiveTransactionAsync(
    task: (transaction: RecordingTransaction) => Promise<void>
  ): Promise<void> {
    const statementCount = this.statements.length;
    const outboxCount = this.outboxCount;
    const session = this.session;
    this.transactionCount += 1;
    try {
      await task(this);
    } catch (error) {
      this.statements.length = statementCount;
      this.outboxCount = outboxCount;
      this.session = session;
      throw error;
    }
  }
}

class TransitionRollbackDatabase extends FakeRecordingDatabase {
  override async runAsync(sql: string, ...params: unknown[]): Promise<SqlResult> {
    if (sql.includes("INSERT INTO segment_events")) throw new Error("simulated transition failure");
    return super.runAsync(sql, ...params);
  }

  override async withExclusiveTransactionAsync(
    task: (transaction: RecordingTransaction) => Promise<void>
  ): Promise<void> {
    const statementCount = this.statements.length;
    const outboxCount = this.outboxCount;
    const session = this.session;
    const lifecycleRow = this.lifecycleRow ? { ...this.lifecycleRow } : null;
    this.transactionCount += 1;
    try {
      await task(this);
    } catch (error) {
      this.statements.length = statementCount;
      this.outboxCount = outboxCount;
      this.session = session;
      this.lifecycleRow = lifecycleRow;
      throw error;
    }
  }
}

class StartRollbackDatabase extends FakeRecordingDatabase {
  override async runAsync(sql: string, ...params: unknown[]): Promise<SqlResult> {
    if (sql.includes("INSERT INTO hike_summaries")) throw new Error("simulated start preparation failure");
    return super.runAsync(sql, ...params);
  }

  override async withExclusiveTransactionAsync(
    task: (transaction: RecordingTransaction) => Promise<void>
  ): Promise<void> {
    const statementCount = this.statements.length;
    const outboxCount = this.outboxCount;
    const session = this.session;
    this.transactionCount += 1;
    try {
      await task(this);
    } catch (error) {
      this.statements.length = statementCount;
      this.outboxCount = outboxCount;
      this.session = session;
      throw error;
    }
  }
}

describe("PATH-014 recorder schema", () => {
  it("defines normalized hike, point, event, summary, and outbox tables with query indexes", () => {
    const sql = LOCAL_DATABASE_MIGRATIONS.find((migration) => migration.version === 2)?.sql ?? "";

    for (const table of ["hikes", "observed_points", "segment_events", "hike_summaries", "sync_outbox"]) {
      expect(sql).toContain(`CREATE TABLE IF NOT EXISTS ${table}`);
    }
    expect(sql).toContain("UNIQUE (hike_id, device_session_id, sequence)");
    expect(sql).toContain("CREATE INDEX IF NOT EXISTS observed_points_hike_sequence_idx");
    expect(sql).toContain("CREATE INDEX IF NOT EXISTS sync_outbox_status_created_at_idx");
  });

  it("inserts a hike and its provisional summary before adding an outbox record", async () => {
    const database = new FakeRecordingDatabase();
    const repository = new RecordingRepository(database);

    await repository.createHike({
      clientHikeId: "hike-1",
      lifecycle: "recording",
      startedAt: "2026-07-12T09:00:00.000Z",
      createdAt: "2026-07-12T09:00:00.000Z",
      metadata: { source: "mobile" },
    });
    await repository.enqueue({
      id: "outbox-1",
      hikeId: "hike-1",
      entityType: "hike",
      entityId: "hike-1",
      operation: "create",
      payload: { client_hike_id: "hike-1" },
      createdAt: "2026-07-12T09:00:00.000Z",
    });

    expect(database.statements).toHaveLength(3);
    expect(database.statements[0].sql).toContain("INSERT INTO hikes");
    expect(database.statements[1].sql).toContain("INSERT INTO hike_summaries");
    expect(database.statements[2].params).toContain('{"client_hike_id":"hike-1"}');
    await expect(repository.getPendingOutboxCount()).resolves.toBe(1);
  });

  it("commits a delivered location batch, its point outbox records, and sequence checkpoint together", async () => {
    const database = new FakeRecordingDatabase();
    const repository = new RecordingRepository(database);
    await repository.activateRecordingSession(
      { hikeId: "hike-1", deviceSessionId: "session-1", segmentId: "segment-1", nextSequence: 4 },
      "2026-07-12T09:00:00.000Z"
    );

    const saved = await repository.persistActiveLocationBatch([
      {
        latitude: 54.1,
        longitude: -2.1,
        altitudeM: 120,
        observedAt: "2026-07-12T09:01:00.000Z",
        receivedAt: "2026-07-12T09:01:01.000Z",
        horizontalAccuracyM: 3.5,
        verticalAccuracyM: 7,
        speedMps: 1.2,
        headingDegrees: 84,
      },
      {
        latitude: 54.2,
        longitude: -2.2,
        altitudeM: null,
        observedAt: "2026-07-12T09:01:05.000Z",
        receivedAt: "2026-07-12T09:01:06.000Z",
        horizontalAccuracyM: null,
        verticalAccuracyM: null,
        speedMps: null,
        headingDegrees: null,
      },
    ]);

    expect(saved.map((point) => point.sequence)).toEqual([4, 5]);
    expect(database.transactionCount).toBe(1);
    expect(database.statements.filter(({ sql }) => sql.includes("INSERT INTO observed_points"))).toHaveLength(2);
    const firstPointWrite = database.statements.find(({ sql }) => sql.includes("INSERT INTO observed_points"));
    expect(firstPointWrite?.sql).toContain("horizontal_accuracy_m");
    expect(firstPointWrite?.params).toEqual(expect.arrayContaining([3.5, 7, 1.2, 84]));
    expect(database.statements.filter(({ sql }) => sql.includes("INSERT INTO sync_outbox"))).toHaveLength(2);
    const pointOutboxWrites = database.statements.filter(({ sql }) => sql.includes("INSERT INTO sync_outbox"));
    expect(pointOutboxWrites[0].params).toContain(createLocalPointId("hike-1", "session-1", 4));
    expect(database.statements.at(-1)?.sql).toContain("UPDATE local_database_metadata");
    expect(database.statements.some(({ sql }) => sql.includes("UPDATE hike_summaries"))).toBe(true);
    expect(JSON.parse(database.session ?? "{}")).toMatchObject({
      nextSequence: 6,
      metricProcessorVersion: "local-metrics-v2",
      metricAccumulator: { pointCount: 1 },
    });
  });

  it("advances the compact metric checkpoint cumulatively across callback batches", async () => {
    const database = new FakeRecordingDatabase();
    const repository = new RecordingRepository(database);
    await repository.activateRecordingSession(
      { hikeId: "hike-metrics", deviceSessionId: "session-1", segmentId: "segment-1", nextSequence: 0 },
      "2026-07-12T09:00:00.000Z"
    );

    await repository.persistActiveLocationBatch([{
      latitude: 0,
      longitude: 0,
      altitudeM: 100,
      observedAt: "2026-07-12T09:00:00.000Z",
      receivedAt: "2026-07-12T09:00:00.100Z",
      horizontalAccuracyM: 3,
      verticalAccuracyM: 5,
      speedMps: 1.9,
      headingDegrees: 90,
    }]);
    await repository.persistActiveLocationBatch([{
      latitude: 0,
      longitude: 0.001,
      altitudeM: 104,
      observedAt: "2026-07-12T09:01:00.000Z",
      receivedAt: "2026-07-12T09:01:00.100Z",
      horizontalAccuracyM: 3,
      verticalAccuracyM: 5,
      speedMps: 1.9,
      headingDegrees: 90,
    }]);

    const session = JSON.parse(database.session ?? "{}") as {
      metricAccumulator?: { distanceM: number; elevationGainM: number; pointCount: number };
    };
    expect(session.metricAccumulator).toMatchObject({ elevationGainM: 4, pointCount: 2 });
    expect(session.metricAccumulator?.distanceM).toBeCloseTo(111.195, 2);
    const summaryWrites = database.statements.filter(({ sql }) => sql.includes("UPDATE hike_summaries SET"));
    expect(summaryWrites.at(-1)?.params[0]).toBeCloseTo(111.195, 2);
  });

  it("retains rejected duplicate and speed-spike observations with their validation outcome", async () => {
    const database = new FakeRecordingDatabase();
    const repository = new RecordingRepository(database);
    await repository.activateRecordingSession(
      { hikeId: "hike-1", deviceSessionId: "session-1", segmentId: "segment-1", nextSequence: 0 },
      "2026-07-12T09:00:00.000Z"
    );
    const saved = await repository.persistActiveLocationBatch([
      { latitude: 54, longitude: -2, altitudeM: null, observedAt: "2026-07-12T09:00:00.000Z", receivedAt: "2026-07-12T09:00:01.000Z", horizontalAccuracyM: null, verticalAccuracyM: null, speedMps: null, headingDegrees: null },
      { latitude: 54, longitude: -2, altitudeM: null, observedAt: "2026-07-12T09:00:00.000Z", receivedAt: "2026-07-12T09:00:02.000Z", horizontalAccuracyM: null, verticalAccuracyM: null, speedMps: null, headingDegrees: null },
      { latitude: 54.0001, longitude: -2, altitudeM: null, observedAt: "2026-07-12T09:00:05.000Z", receivedAt: "2026-07-12T09:00:06.000Z", horizontalAccuracyM: null, verticalAccuracyM: null, speedMps: 9, headingDegrees: null },
    ]);

    expect(saved.map(({ accepted, rejectionReason }) => [accepted, rejectionReason])).toEqual([
      [true, null],
      [false, "duplicate_observation"],
      [false, "speed_spike"],
    ]);
    const pointWrites = database.statements.filter(({ sql }) => sql.includes("INSERT INTO observed_points"));
    expect(pointWrites).toHaveLength(3);
    expect(pointWrites[1].params).toEqual(expect.arrayContaining([0, "duplicate_observation", "gps-filter-v2"]));
  });

  it("starts a deterministic new segment after a long observation gap", async () => {
    const database = new FakeRecordingDatabase();
    const repository = new RecordingRepository(database);
    await repository.activateRecordingSession(
      { hikeId: "hike-1", deviceSessionId: "session-1", segmentId: "segment-1", nextSequence: 0 },
      "2026-07-12T09:00:00.000Z"
    );

    const saved = await repository.persistActiveLocationBatch([
      { latitude: 54, longitude: -2, altitudeM: 100, observedAt: "2026-07-12T09:00:00.000Z", receivedAt: "2026-07-12T09:00:00.100Z", horizontalAccuracyM: 4, verticalAccuracyM: 8, speedMps: 1, headingDegrees: 90 },
      { latitude: 54.01, longitude: -2, altitudeM: 105, observedAt: "2026-07-12T09:06:00.000Z", receivedAt: "2026-07-12T09:06:00.100Z", horizontalAccuracyM: 4, verticalAccuracyM: 8, speedMps: 1, headingDegrees: 90 },
    ]);

    expect(saved.map(({ accepted, segmentId }) => [accepted, segmentId])).toEqual([
      [true, "segment-1"],
      [true, "session-1:gap:1"],
    ]);
    expect(JSON.parse(database.session ?? "{}")).toMatchObject({
      segmentId: "session-1:gap:1",
      nextSequence: 2,
      lastObservedAt: "2026-07-12T09:06:00.000Z",
    });
  });

  it("retains malformed timestamps and late paused callbacks as rejected evidence", async () => {
    const database = new FakeRecordingDatabase();
    const repository = new RecordingRepository(database);
    await repository.activateRecordingSession(
      { hikeId: "hike-1", deviceSessionId: "session-1", segmentId: "segment-1", nextSequence: 0 },
      "2026-07-12T09:00:00.000Z"
    );

    const malformed = await repository.persistActiveLocationBatch([{
      latitude: 54,
      longitude: -2,
      altitudeM: null,
      observedAt: "2026-07-12T09:00:01.000Z",
      receivedAt: "2026-07-12T09:00:01.000Z",
      horizontalAccuracyM: null,
      verticalAccuracyM: null,
      speedMps: null,
      headingDegrees: null,
      providerTimestampRaw: "NaN",
      normalizationError: "invalid_timestamp",
    }]);
    database.lifecycleRow = { lifecycle: "paused" };
    const late = await repository.persistActiveLocationBatch([{
      latitude: 54.0001,
      longitude: -2,
      altitudeM: null,
      observedAt: "2026-07-12T09:00:02.000Z",
      receivedAt: "2026-07-12T09:00:02.000Z",
      horizontalAccuracyM: null,
      verticalAccuracyM: null,
      speedMps: null,
      headingDegrees: null,
    }]);

    expect(malformed[0]).toMatchObject({ accepted: false, rejectionReason: "invalid_timestamp", sequence: 0 });
    expect(late[0]).toMatchObject({ accepted: false, rejectionReason: "inactive_lifecycle", sequence: 1 });
    const writes = database.statements.filter(({ sql }) => sql.includes("INSERT INTO observed_points"));
    expect(writes).toHaveLength(2);
    expect(writes[0].params.at(-1)).toBe('{"provider_timestamp_raw":"NaN","normalization_error":"invalid_timestamp"}');
  });

  it("fails explicitly when a delivered batch has no durable active session", async () => {
    const repository = new RecordingRepository(new FakeRecordingDatabase());
    await expect(repository.persistActiveLocationBatch([{
      latitude: 54,
      longitude: -2,
      altitudeM: null,
      observedAt: "2026-07-12T09:00:00.000Z",
      receivedAt: "2026-07-12T09:00:00.000Z",
      horizontalAccuracyM: null,
      verticalAccuracyM: null,
      speedMps: null,
      headingDegrees: null,
    }])).rejects.toBeInstanceOf(MissingActiveRecordingSessionError);
  });

  it("rolls back points, outbox writes, and sequence when any batch statement fails", async () => {
    const database = new RollbackRecordingDatabase();
    const repository = new RecordingRepository(database);
    await repository.activateRecordingSession(
      { hikeId: "hike-1", deviceSessionId: "session-1", segmentId: "segment-1", nextSequence: 0 },
      "2026-07-12T09:00:00.000Z"
    );
    const sessionBefore = database.session;
    const point = (second: number) => ({
      latitude: 54 + second / 100_000,
      longitude: -2,
      altitudeM: null,
      observedAt: `2026-07-12T09:00:${String(second).padStart(2, "0")}.000Z`,
      receivedAt: `2026-07-12T09:00:${String(second).padStart(2, "0")}.100Z`,
      horizontalAccuracyM: null,
      verticalAccuracyM: null,
      speedMps: null,
      headingDegrees: null,
    });

    await expect(repository.persistActiveLocationBatch([point(1), point(2)])).rejects.toMatchObject({
      name: ActiveLocationBatchPersistenceError.name,
      message: "simulated storage failure",
      hikeId: "hike-1",
      deviceSessionId: "session-1",
    });

    expect(database.statements.filter(({ sql }) => sql.includes("INSERT INTO observed_points"))).toHaveLength(0);
    expect(database.statements.filter(({ sql }) => sql.includes("INSERT INTO sync_outbox"))).toHaveLength(0);
    expect(database.session).toBe(sessionBefore);
  });

  it("persists a pause/resume timing boundary and assigns the resumed segment atomically", async () => {
    const database = new FakeRecordingDatabase();
    database.lifecycleRow = { lifecycle: "paused" };
    const repository = new RecordingRepository(database);
    await repository.activateRecordingSession(
      { hikeId: "hike-1", deviceSessionId: "session-1", segmentId: "segment-1", nextSequence: 0 },
      "2026-07-12T09:00:00.000Z"
    );

    await expect(
      repository.recordPauseResumeTransition({
        id: "event-resume-1",
        eventType: "resumed",
        lifecycleFrom: "paused",
        lifecycleTo: "recording",
        occurredAt: "2026-07-12T09:10:00.000Z",
        recordedAt: "2026-07-12T09:10:01.000Z",
        nextSegmentId: "segment-2",
      })
    ).resolves.toBe("applied");

    expect(database.statements.some(({ sql }) => sql.includes("INSERT INTO segment_events"))).toBe(true);
    expect(database.statements.some(({ sql }) => sql.includes("SET lifecycle"))).toBe(true);
    expect(database.statements.filter(({ sql }) => sql.includes("INSERT INTO sync_outbox"))).toHaveLength(1);
    expect(JSON.parse(database.session ?? "{}")).toMatchObject({ segmentId: "segment-2" });
  });

  it("compare-and-sets pause/resume lifecycle and treats a repeated command idempotently", async () => {
    const database = new FakeRecordingDatabase();
    database.lifecycleRow = { lifecycle: "paused" };
    const repository = new RecordingRepository(database);
    await repository.activateRecordingSession(
      { hikeId: "hike-1", deviceSessionId: "session-1", segmentId: "segment-1", nextSequence: 0 },
      "2026-07-12T09:00:00.000Z"
    );
    const transition = {
      id: "event-resume-idempotent",
      eventType: "resumed" as const,
      lifecycleFrom: "paused" as const,
      lifecycleTo: "recording" as const,
      occurredAt: "2026-07-12T09:10:00.000Z",
      recordedAt: "2026-07-12T09:10:01.000Z",
      nextSegmentId: "segment-2",
    };

    await expect(repository.recordPauseResumeTransition(transition)).resolves.toBe("applied");
    await expect(repository.recordPauseResumeTransition(transition)).resolves.toBe("already_applied");

    expect(database.statements.filter(({ sql }) => sql.includes("INSERT INTO segment_events"))).toHaveLength(1);
    expect(database.statements.filter(({ sql }) => sql.includes("AND lifecycle = ?"))).toHaveLength(1);
    expect(JSON.parse(database.session ?? "{}")).toMatchObject({ segmentId: "segment-2" });
  });

  it("rejects stale pause/resume commands without appending audit facts", async () => {
    const database = new FakeRecordingDatabase();
    database.lifecycleRow = { lifecycle: "interrupted" };
    const repository = new RecordingRepository(database);
    await repository.activateRecordingSession(
      { hikeId: "hike-1", deviceSessionId: "session-1", segmentId: "segment-1", nextSequence: 0 },
      "2026-07-12T09:00:00.000Z"
    );

    await expect(repository.recordPauseResumeTransition({
      id: "event-stale-pause",
      eventType: "paused",
      lifecycleFrom: "recording",
      lifecycleTo: "paused",
      occurredAt: "2026-07-12T09:10:00.000Z",
      recordedAt: "2026-07-12T09:10:01.000Z",
    })).rejects.toBeInstanceOf(LifecycleTransitionConflictError);

    expect(database.statements.some(({ sql }) => sql.includes("INSERT INTO segment_events"))).toBe(false);
    expect(database.statements.some(({ sql }) => sql.includes("INSERT INTO sync_outbox"))).toBe(false);
  });

  it("rolls back the lifecycle compare-and-set when a transition fact cannot persist", async () => {
    const database = new TransitionRollbackDatabase();
    database.lifecycleRow = { lifecycle: "recording" };
    const repository = new RecordingRepository(database);
    await repository.activateRecordingSession(
      { hikeId: "hike-1", deviceSessionId: "session-1", segmentId: "segment-1", nextSequence: 0 },
      "2026-07-12T09:00:00.000Z"
    );
    const sessionBefore = database.session;

    await expect(repository.recordPauseResumeTransition({
      id: "event-pause-rollback",
      eventType: "paused",
      lifecycleFrom: "recording",
      lifecycleTo: "paused",
      occurredAt: "2026-07-12T09:10:00.000Z",
      recordedAt: "2026-07-12T09:10:01.000Z",
    })).rejects.toThrow("simulated transition failure");

    expect(database.lifecycleRow).toEqual({ lifecycle: "recording" });
    expect(database.session).toBe(sessionBefore);
    expect(database.statements.some(({ sql }) => sql.includes("INSERT INTO sync_outbox"))).toBe(false);
  });

  it("projects local rows as canonical v1 hike and point DTOs for the UI", async () => {
    const database = new FakeRecordingDatabase();
    database.hikeRow = {
      client_hike_id: "hike-1", server_hike_id: null, owner_id: null, route_id: null, lifecycle: "completed_local",
      title: "Morning hike", notes: null, started_at: "2026-07-12T09:00:00.000Z", finished_at: "2026-07-12T09:01:00.000Z",
      latest_sequence: 1, created_at: "2026-07-12T09:00:00.000Z", updated_at: "2026-07-12T09:01:00.000Z",
    };
    database.pointRows = [
      { id: 1, hike_id: "hike-1", device_session_id: "session-1", sequence: 0, segment_id: "segment-1", latitude: 0, longitude: 0, altitude_m: 100, observed_at: "2026-07-12T09:00:00.000Z", received_at: "2026-07-12T09:00:01.000Z", horizontal_accuracy_m: 3, vertical_accuracy_m: null, speed_m_s: 1, heading_degrees: null, accepted: 1, rejection_reason: null, processing_version: "gps-filter-v1" },
      { id: 2, hike_id: "hike-1", device_session_id: "session-1", sequence: 1, segment_id: "segment-1", latitude: 0, longitude: 0.001, altitude_m: 104, observed_at: "2026-07-12T09:01:00.000Z", received_at: "2026-07-12T09:01:01.000Z", horizontal_accuracy_m: 3, vertical_accuracy_m: null, speed_m_s: 1, heading_degrees: null, accepted: 1, rejection_reason: null, processing_version: "gps-filter-v1" },
    ];
    database.eventRows = [
      { event_type: "recording_started", occurred_at: "2026-07-12T09:00:00.000Z" },
      { event_type: "completed", occurred_at: "2026-07-12T09:01:00.000Z" },
    ];

    const snapshot = await new RecordingRepository(database).getHikeSnapshot("hike-1");
    expect(snapshot?.hike).toMatchObject({ schema_version: 1, client_hike_id: "hike-1", owner_id: "local-device" });
    expect(snapshot?.hike.metrics).toMatchObject({ elapsed_time_s: 60, elevation_gain_m: 4 });
    expect(snapshot?.hike.metrics.distance_m).toBeCloseTo(111.195, 2);
    expect(snapshot?.points[0]).toMatchObject({ schema_version: 1, lat: 0, lng: 0, accepted: true });
    expect(snapshot?.points[0].id).toBe(createLocalPointId("hike-1", "session-1", 0));
  });

  it("scopes finish-screen snapshot reads to the authenticated owner", async () => {
    const database = new FakeRecordingDatabase();
    database.hikeRow = {
      client_hike_id: "hike-owned", server_hike_id: null, owner_id: "owner-1", route_id: null,
      lifecycle: "completed_local", title: "Owned hike", notes: null,
      started_at: "2026-07-12T09:00:00.000Z", finished_at: "2026-07-12T09:01:00.000Z",
      latest_sequence: -1, created_at: "2026-07-12T09:00:00.000Z", updated_at: "2026-07-12T09:01:00.000Z",
    };
    database.eventRows = [
      { event_type: "recording_started", occurred_at: "2026-07-12T09:00:00.000Z" },
      { event_type: "completed", occurred_at: "2026-07-12T09:01:00.000Z" },
    ];
    const repository = new RecordingRepository(database);

    await expect(repository.getOwnedHikeSnapshot("hike-owned", "owner-1")).resolves.toMatchObject({
      hike: { client_hike_id: "hike-owned", owner_id: "owner-1" },
    });
    await expect(repository.getOwnedHikeSnapshot("hike-owned", "owner-2")).resolves.toBeNull();
    expect(database.statements).toEqual([]);
    expect(database.reads).toEqual(expect.arrayContaining([
      expect.objectContaining({
        sql: expect.stringContaining("AND owner_id = ?"),
        params: ["hike-owned", "owner-1"],
      }),
      expect.objectContaining({
        sql: expect.stringContaining("AND owner_id = ?"),
        params: ["hike-owned", "owner-2"],
      }),
    ]));
  });

  it("projects active and paused duration at an injected clock while completed time stays terminal", async () => {
    const database = new FakeRecordingDatabase();
    database.hikeRow = {
      client_hike_id: "hike-clock", server_hike_id: null, owner_id: null, route_id: null, lifecycle: "recording",
      title: "Clock", notes: null, started_at: "2026-07-12T09:00:00.000Z", finished_at: null,
      latest_sequence: -1, created_at: "2026-07-12T09:00:00.000Z", updated_at: "2026-07-12T09:02:00.000Z",
    };
    database.eventRows = [{ event_type: "recording_started", occurred_at: "2026-07-12T09:00:00.000Z" }];
    const repository = new RecordingRepository(database);

    const active = await repository.getHikeSnapshot("hike-clock", "2026-07-12T09:10:00.000Z");
    expect(active?.hike.metrics).toMatchObject({ elapsed_time_s: 600, moving_time_s: 600, paused_time_s: 0 });

    database.hikeRow.lifecycle = "paused";
    database.eventRows.push({ event_type: "paused", occurred_at: "2026-07-12T09:02:00.000Z" });
    const paused = await repository.getHikeSnapshot("hike-clock", "2026-07-12T09:10:00.000Z");
    expect(paused?.hike.metrics).toMatchObject({ elapsed_time_s: 600, moving_time_s: 120, paused_time_s: 480 });

    database.hikeRow.lifecycle = "completed_local";
    database.hikeRow.finished_at = "2026-07-12T09:05:00.000Z";
    database.eventRows.push({ event_type: "resumed", occurred_at: "2026-07-12T09:03:00.000Z" });
    database.eventRows.push({ event_type: "completed", occurred_at: "2026-07-12T09:05:00.000Z" });
    const completed = await repository.getHikeSnapshot("hike-clock", "2026-07-12T10:00:00.000Z");
    expect(completed?.hike.metrics).toMatchObject({ elapsed_time_s: 300, moving_time_s: 240, paused_time_s: 60 });
  });

  it("uses a current durable metric checkpoint instead of recalculating the route", async () => {
    const database = new FakeRecordingDatabase();
    database.hikeRow = {
      client_hike_id: "hike-summary", server_hike_id: null, owner_id: null, route_id: null, lifecycle: "completed_local",
      title: "Summary", notes: null, started_at: "2026-07-12T09:00:00.000Z", finished_at: "2026-07-12T09:01:00.000Z",
      latest_sequence: 0, created_at: "2026-07-12T09:00:00.000Z", updated_at: "2026-07-12T09:01:00.000Z",
    };
    database.pointRows = [
      { id: 1, hike_id: "hike-summary", device_session_id: "session-1", sequence: 0, segment_id: "segment-1", latitude: 54, longitude: -2, altitude_m: 100, observed_at: "2026-07-12T09:00:00.000Z", received_at: "2026-07-12T09:00:00.100Z", horizontal_accuracy_m: 4, vertical_accuracy_m: 8, speed_m_s: 1, heading_degrees: 90, accepted: 1, rejection_reason: null, processing_version: "gps-filter-v2" },
    ];
    database.eventRows = [
      { event_type: "recording_started", occurred_at: "2026-07-12T09:00:00.000Z" },
      { event_type: "completed", occurred_at: "2026-07-12T09:01:00.000Z" },
    ];
    database.summaryRow = {
      distance_m: 42, elapsed_time_s: 60, moving_time_s: 60, paused_time_s: 0,
      elevation_gain_m: 7, elevation_loss_m: 2, highest_altitude_m: 107, lowest_altitude_m: 100,
      point_count: 1, metric_state: "provisional",
      metric_version_json: JSON.stringify({
        distance_algorithm: "haversine-segments-v2",
        elevation_algorithm: "noise-gate-vertical-accuracy-v2",
        moving_time_algorithm: "segment-events-v1",
        point_sequence: 0,
      }),
      updated_at: "2026-07-12T09:01:00.000Z",
    };

    const snapshot = await new RecordingRepository(database).getHikeSnapshot("hike-summary");

    expect(snapshot?.hike.metrics).toMatchObject({
      distance_m: 42,
      elevation_gain_m: 7,
      elevation_loss_m: 2,
      point_count: 1,
    });
    expect(snapshot?.hike.metrics.version.elevation_source).toBe("device");
  });

  it("round-trips unknown altitude separately from sea-level altitude and all nullable telemetry", async () => {
    const database = new FakeRecordingDatabase();
    database.hikeRow = {
      client_hike_id: "hike-nullable", server_hike_id: null, owner_id: null, route_id: null, lifecycle: "completed_local",
      title: "Nullable metadata", notes: null, started_at: "2026-07-12T09:00:00.000Z", finished_at: "2026-07-12T09:00:05.000Z",
      latest_sequence: 1, created_at: "2026-07-12T09:00:00.000Z", updated_at: "2026-07-12T09:00:05.000Z",
    };
    database.pointRows = [
      { id: 40, hike_id: "hike-nullable", device_session_id: "session-nullable", sequence: 0, segment_id: "segment-1", latitude: 54, longitude: -2, altitude_m: null, observed_at: "2026-07-12T09:00:00.000Z", received_at: "2026-07-12T09:00:00.100Z", horizontal_accuracy_m: null, vertical_accuracy_m: null, speed_m_s: null, heading_degrees: null, accepted: 0, rejection_reason: "poor_accuracy", processing_version: "gps-filter-v1" },
      { id: 41, hike_id: "hike-nullable", device_session_id: "session-nullable", sequence: 1, segment_id: "segment-1", latitude: 54, longitude: -2, altitude_m: 0, observed_at: "2026-07-12T09:00:05.000Z", received_at: "2026-07-12T09:00:05.100Z", horizontal_accuracy_m: 4, vertical_accuracy_m: 8, speed_m_s: 1.1, heading_degrees: 0, accepted: 1, rejection_reason: null, processing_version: "gps-filter-v1" },
    ];
    database.eventRows = [
      { event_type: "recording_started", occurred_at: "2026-07-12T09:00:00.000Z" },
      { event_type: "completed", occurred_at: "2026-07-12T09:00:05.000Z" },
    ];

    const snapshot = await new RecordingRepository(database).getHikeSnapshot("hike-nullable");

    expect(snapshot?.points[0]).toMatchObject({
      id: createLocalPointId("hike-nullable", "session-nullable", 0),
      altitude: null,
      horizontal_accuracy_m: null,
      vertical_accuracy_m: null,
      speed_m_s: null,
      heading_degrees: null,
      accepted: false,
    });
    expect(snapshot?.points[1]).toMatchObject({
      id: createLocalPointId("hike-nullable", "session-nullable", 1),
      altitude: 0,
      horizontal_accuracy_m: 4,
      vertical_accuracy_m: 8,
      speed_m_s: 1.1,
      heading_degrees: 0,
      accepted: true,
    });
  });

  it("rehydrates the most recent active hike and recreates a missing background session checkpoint", async () => {
    const database = new FakeRecordingDatabase();
    database.hikeRow = {
      client_hike_id: "hike-recover", server_hike_id: null, owner_id: null, route_id: null, lifecycle: "recording",
      title: "Recovered hike", notes: null, started_at: "2026-07-12T09:00:00.000Z", finished_at: null,
      latest_sequence: 7, created_at: "2026-07-12T09:00:00.000Z", updated_at: "2026-07-12T09:10:00.000Z",
    };
    database.pointRows = [
      { id: 8, hike_id: "hike-recover", device_session_id: "session-recovered", sequence: 7, segment_id: "segment-recovered", latitude: 54, longitude: -2, altitude_m: 110, observed_at: "2026-07-12T09:10:00.000Z", received_at: "2026-07-12T09:10:01.000Z", horizontal_accuracy_m: null, vertical_accuracy_m: null, speed_m_s: null, heading_degrees: null, accepted: 1, rejection_reason: null, processing_version: "gps-filter-v1" },
    ];
    database.eventRows = [{ event_type: "recording_started", occurred_at: "2026-07-12T09:00:00.000Z" }];

    const recovery = await new RecordingRepository(database).recoverActiveRecording();
    expect(recovery?.hike.client_hike_id).toBe("hike-recover");
    expect(recovery?.session).toMatchObject({ deviceSessionId: "session-recovered", segmentId: "segment-recovered", nextSequence: 8 });
    expect(JSON.parse(database.session ?? "{}")).toMatchObject({ hikeId: "hike-recover", nextSequence: 8 });
    expect(database.transactionCount).toBe(1);
    expect(recovery?.sequenceGapDetected).toBe(true);
  });

  it("rebuilds the observation high-water mark from time rather than last arrival sequence", async () => {
    const database = new FakeRecordingDatabase();
    database.hikeRow = {
      client_hike_id: "hike-order", server_hike_id: null, owner_id: null, route_id: null, lifecycle: "recording",
      title: "Ordered recovery", notes: null, started_at: "2026-07-12T09:00:00.000Z", finished_at: null,
      latest_sequence: 1, created_at: "2026-07-12T09:00:00.000Z", updated_at: "2026-07-12T09:10:01.000Z",
    };
    database.pointRows = [
      { id: 1, hike_id: "hike-order", device_session_id: "session-order", sequence: 0, segment_id: "segment-order", latitude: 54, longitude: -2, altitude_m: 100, observed_at: "2026-07-12T09:10:00.000Z", received_at: "2026-07-12T09:10:00.100Z", horizontal_accuracy_m: 4, vertical_accuracy_m: 8, speed_m_s: 1, heading_degrees: 90, accepted: 1, rejection_reason: null, processing_version: "gps-filter-v2" },
      { id: 2, hike_id: "hike-order", device_session_id: "session-order", sequence: 1, segment_id: "segment-order", latitude: 53, longitude: -2, altitude_m: 100, observed_at: "2026-07-12T09:05:00.000Z", received_at: "2026-07-12T09:10:01.000Z", horizontal_accuracy_m: 4, vertical_accuracy_m: 8, speed_m_s: 1, heading_degrees: 90, accepted: 0, rejection_reason: "non_monotonic_timestamp", processing_version: "gps-filter-v2" },
    ];
    database.eventRows = [{ event_type: "recording_started", occurred_at: "2026-07-12T09:00:00.000Z" }];
    database.session = JSON.stringify({
      hikeId: "hike-order",
      deviceSessionId: "session-order",
      segmentId: "segment-order",
      nextSequence: 2,
      lastObservedAt: "2026-07-12T09:05:00.000Z",
    });

    const recovery = await new RecordingRepository(database).recoverActiveRecording();

    expect(recovery?.session).toMatchObject({
      nextSequence: 2,
      lastObservedAt: "2026-07-12T09:10:00.000Z",
      lastObservedPoint: { latitude: 54, longitude: -2, observedAt: "2026-07-12T09:10:00.000Z" },
    });
  });

  it("never regresses the durable sequence high-water mark during recovery", async () => {
    const database = new FakeRecordingDatabase();
    database.hikeRow = {
      client_hike_id: "hike-high-water", server_hike_id: null, owner_id: "owner-1", route_id: null,
      lifecycle: "recording", title: "", notes: null, started_at: "2026-07-12T09:00:00.000Z",
      finished_at: null, latest_sequence: 5, created_at: "2026-07-12T09:00:00.000Z",
      updated_at: "2026-07-12T09:01:00.000Z",
    };
    database.pointRows = [{
      id: 1, hike_id: "hike-high-water", device_session_id: "session-1", sequence: 0,
      segment_id: "segment-1", latitude: 54, longitude: -2, altitude_m: 100,
      observed_at: "2026-07-12T09:00:00.000Z", received_at: "2026-07-12T09:00:00.100Z",
      horizontal_accuracy_m: 3, vertical_accuracy_m: 5, speed_m_s: 0, heading_degrees: null,
      accepted: 1, rejection_reason: null, processing_version: "gps-filter-v2",
    }];
    database.eventRows = [{
      segment_id: "segment-1", event_type: "recording_started", occurred_at: "2026-07-12T09:00:00.000Z",
    }];

    const recovery = await new RecordingRepository(database).recoverActiveRecording({
      fallbackDeviceSessionId: "fallback-session",
      fallbackSegmentId: "fallback-segment",
      recoveredAt: "2026-07-12T09:10:00.000Z",
    });

    expect(recovery?.session.nextSequence).toBe(6);
    expect(recovery?.sequenceGapDetected).toBe(true);
    expect(database.hikeRow?.latest_sequence).toBe(5);
  });

  it("does not emit the same durable sequence-gap interruption on every relaunch", async () => {
    const database = new FakeRecordingDatabase();
    database.hikeRow = {
      client_hike_id: "hike-gap-reconciled", server_hike_id: null, owner_id: "owner-1", route_id: null,
      lifecycle: "recording", title: "", notes: null, started_at: "2026-07-12T09:00:00.000Z",
      finished_at: null, latest_sequence: 3, created_at: "2026-07-12T09:00:00.000Z",
      updated_at: "2026-07-12T09:10:00.000Z",
    };
    database.pointRows = [{
      id: 1, hike_id: "hike-gap-reconciled", device_session_id: "session-1", sequence: 0,
      segment_id: "segment-1", latitude: 54, longitude: -2, altitude_m: 100,
      observed_at: "2026-07-12T09:01:00.000Z", received_at: "2026-07-12T09:01:00.100Z",
      horizontal_accuracy_m: 3, vertical_accuracy_m: 5, speed_m_s: 1, heading_degrees: 90,
      accepted: 1, rejection_reason: null, processing_version: "gps-filter-v2",
    }];
    database.eventRows = [
      { segment_id: "segment-1", event_type: "recording_started", occurred_at: "2026-07-12T09:00:00.000Z" },
      {
        segment_id: "segment-1", event_type: "interrupted", occurred_at: "2026-07-12T09:01:00.100Z",
        metadata_json: JSON.stringify({
          reason: "durable_sequence_gap",
          sequence_gap_device_session_id: "session-1",
          sequence_gap_high_water: 3,
          sequence_gap_fingerprint: "v1:session-1:3",
        }),
      },
      { segment_id: "segment-2", event_type: "resumed", occurred_at: "2026-07-12T09:02:00.000Z" },
    ];

    const recovery = await new RecordingRepository(database).recoverActiveRecording({
      fallbackDeviceSessionId: "fallback-session",
      fallbackSegmentId: "fallback-segment",
    });

    expect(recovery?.session.nextSequence).toBe(4);
    expect(recovery?.sequenceGapDetected).toBe(false);
    expect(recovery?.hasInterruptionHistory).toBe(true);
  });

  it("does not let a prior acknowledged boundary hide a later sequence loss", async () => {
    const database = new FakeRecordingDatabase();
    database.hikeRow = {
      client_hike_id: "hike-gap-later", server_hike_id: null, owner_id: "owner-1", route_id: null,
      lifecycle: "recording", title: "", notes: null, started_at: "2026-07-12T09:00:00.000Z",
      finished_at: null, latest_sequence: 6, created_at: "2026-07-12T09:00:00.000Z",
      updated_at: "2026-07-12T09:10:00.000Z",
    };
    database.pointRows = [0, 4, 6].map((sequence) => ({
      id: sequence + 1, hike_id: "hike-gap-later", device_session_id: "session-1", sequence,
      segment_id: sequence < 4 ? "segment-1" : "segment-2", latitude: 54, longitude: -2,
      altitude_m: 100, observed_at: `2026-07-12T09:0${sequence}:00.000Z`,
      received_at: `2026-07-12T09:0${sequence}:00.100Z`, horizontal_accuracy_m: 3,
      vertical_accuracy_m: 5, speed_m_s: 1, heading_degrees: 90, accepted: 1,
      rejection_reason: null, processing_version: "gps-filter-v2",
    }));
    database.eventRows = [
      { event_order: 1, segment_id: "segment-1", event_type: "recording_started", occurred_at: "2026-07-12T09:00:00.000Z" },
      {
        event_order: 2, segment_id: "segment-1", event_type: "interrupted",
        occurred_at: "2026-07-12T09:03:00.000Z",
        metadata_json: JSON.stringify({
          reason: "durable_sequence_gap",
          sequence_gap_device_session_id: "session-1",
          sequence_gap_high_water: 3,
          sequence_gap_fingerprint: "v1:session-1:3",
        }),
      },
      { event_order: 3, segment_id: "segment-2", event_type: "resumed", occurred_at: "2026-07-12T09:04:00.000Z" },
    ];

    const recovery = await new RecordingRepository(database).recoverActiveRecording();

    expect(recovery).toMatchObject({
      sequenceGapHighWater: 5,
      sequenceGapFingerprint: "v1:session-1:5",
      sequenceGapDetected: true,
    });
  });

  it("does not treat legacy or malformed sequence-gap metadata as an acknowledgement", async () => {
    const database = new FakeRecordingDatabase();
    database.hikeRow = {
      client_hike_id: "hike-gap-legacy", server_hike_id: null, owner_id: "owner-1", route_id: null,
      lifecycle: "recording", title: "", notes: null, started_at: "2026-07-12T09:00:00.000Z",
      finished_at: null, latest_sequence: 2, created_at: "2026-07-12T09:00:00.000Z",
      updated_at: "2026-07-12T09:10:00.000Z",
    };
    database.pointRows = [{
      id: 1, hike_id: "hike-gap-legacy", device_session_id: "session-1", sequence: 0,
      segment_id: "segment-1", latitude: 54, longitude: -2, altitude_m: 100,
      observed_at: "2026-07-12T09:01:00.000Z", received_at: "2026-07-12T09:01:00.100Z",
      horizontal_accuracy_m: 3, vertical_accuracy_m: 5, speed_m_s: 1, heading_degrees: 90,
      accepted: 1, rejection_reason: null, processing_version: "gps-filter-v2",
    }];
    database.eventRows = [
      { event_order: 1, segment_id: "segment-1", event_type: "recording_started", occurred_at: "2026-07-12T09:00:00.000Z" },
      {
        event_order: 2, segment_id: "segment-1", event_type: "interrupted",
        occurred_at: "2026-07-12T09:01:00.100Z",
        metadata_json: JSON.stringify({ reason: "durable_sequence_gap" }),
      },
      { event_order: 3, segment_id: "segment-2", event_type: "resumed", occurred_at: "2026-07-12T09:02:00.000Z" },
    ];

    await expect(new RecordingRepository(database).recoverActiveRecording()).resolves.toMatchObject({
      sequenceGapHighWater: 2,
      sequenceGapDetected: true,
    });
  });

  it("restores the latest resumed segment even when no point arrived after resume", async () => {
    const database = new FakeRecordingDatabase();
    database.hikeRow = {
      client_hike_id: "hike-resumed", server_hike_id: null, owner_id: "owner-1", route_id: null,
      lifecycle: "recording", title: "", notes: null, started_at: "2026-07-12T09:00:00.000Z",
      finished_at: null, latest_sequence: 0, created_at: "2026-07-12T09:00:00.000Z",
      updated_at: "2026-07-12T09:05:00.000Z",
    };
    database.pointRows = [{
      id: 1, hike_id: "hike-resumed", device_session_id: "session-1", sequence: 0,
      segment_id: "segment-before-pause", latitude: 54, longitude: -2, altitude_m: 100,
      observed_at: "2026-07-12T09:01:00.000Z", received_at: "2026-07-12T09:01:00.100Z",
      horizontal_accuracy_m: 3, vertical_accuracy_m: 5, speed_m_s: 1, heading_degrees: 90,
      accepted: 1, rejection_reason: null, processing_version: "gps-filter-v2",
    }];
    database.eventRows = [
      { segment_id: "segment-before-pause", event_type: "recording_started", occurred_at: "2026-07-12T09:00:00.000Z" },
      { segment_id: "segment-after-resume", event_type: "resumed", occurred_at: "2026-07-12T09:05:00.000Z" },
    ];

    const recovery = await new RecordingRepository(database).recoverActiveRecording({
      fallbackDeviceSessionId: "fallback-session",
      fallbackSegmentId: "fallback-segment",
      recoveredAt: "2026-07-12T09:05:01.000Z",
    });

    expect(recovery?.session.segmentId).toBe("segment-after-resume");
  });

  it("preserves an automatic long-gap segment and relaunches without bridging its interruption", async () => {
    const database = new FakeRecordingDatabase();
    database.hikeRow = {
      client_hike_id: "hike-auto-gap", server_hike_id: null, owner_id: "owner-1", route_id: null,
      lifecycle: "recording", title: "", notes: null, started_at: "2026-07-12T09:00:00.000Z",
      finished_at: null, latest_sequence: 1, created_at: "2026-07-12T09:00:00.000Z",
      updated_at: "2026-07-12T09:26:00.100Z",
    };
    database.lifecycleRow = { lifecycle: "recording" };
    database.pointRows = [
      {
        id: 1, hike_id: "hike-auto-gap", device_session_id: "session-1", sequence: 0,
        segment_id: "segment-1", latitude: 54, longitude: -2, altitude_m: 100,
        observed_at: "2026-07-12T09:01:00.000Z", received_at: "2026-07-12T09:01:00.100Z",
        horizontal_accuracy_m: 3, vertical_accuracy_m: 5, speed_m_s: 1, heading_degrees: 90,
        accepted: 1, rejection_reason: null, processing_version: "gps-filter-v2",
      },
      {
        id: 2, hike_id: "hike-auto-gap", device_session_id: "session-1", sequence: 1,
        segment_id: "session-1:gap:1", latitude: 54.01, longitude: -2, altitude_m: 105,
        observed_at: "2026-07-12T09:26:00.000Z", received_at: "2026-07-12T09:26:00.100Z",
        horizontal_accuracy_m: 3, vertical_accuracy_m: 5, speed_m_s: 1, heading_degrees: 90,
        accepted: 1, rejection_reason: null, processing_version: "gps-filter-v2",
      },
    ];
    database.eventRows = [
      { event_order: 1, segment_id: "segment-1", event_type: "recording_started", occurred_at: "2026-07-12T09:00:00.000Z" },
      { event_order: 2, segment_id: "segment-1", event_type: "paused", occurred_at: "2026-07-12T09:10:00.000Z" },
      { event_order: 3, segment_id: "segment-2", event_type: "resumed", occurred_at: "2026-07-12T09:20:00.000Z" },
    ];
    database.session = JSON.stringify({
      hikeId: "hike-auto-gap", deviceSessionId: "session-1", segmentId: "session-1:gap:1",
      nextSequence: 2, lastObservedAt: "2026-07-12T09:26:00.000Z",
    });
    const repository = new RecordingRepository(database);
    const checkpoint = await repository.recoverActiveRecording({ ownerId: "owner-1" });
    expect(checkpoint).toMatchObject({
      session: { segmentId: "session-1:gap:1" },
      recordingIntervalStartedAt: "2026-07-12T09:20:00.000Z",
      lastCurrentSegmentReceivedAt: "2026-07-12T09:26:00.100Z",
    });

    const interruption = jest.spyOn(repository, "recordActiveSegmentTransition");
    let running = false;
    let id = 0;
    const result = await recoverDurableRecording({
      ownerId: "owner-1",
      repository,
      location: {
        async isBackgroundUpdatesRunning() { return running; },
        async startBackgroundUpdates() { running = true; },
        async stopBackgroundUpdates() { running = false; },
      },
      createId: (prefix) => `${prefix}-${++id}`,
      now: () => "2026-07-12T09:30:00.000Z",
    });

    expect(interruption).toHaveBeenCalledWith(expect.objectContaining({
      eventType: "interrupted",
      occurredAt: "2026-07-12T09:26:00.100Z",
    }));
    expect(result).toMatchObject({
      kind: "active",
      recording: { session: { segmentId: expect.stringMatching(/^segment-/) } },
      interruptionRecovered: true,
    });
    expect(running).toBe(true);
  });

  it("rejects ambiguous or mismatched active recovery facts without overwriting metadata", async () => {
    const ambiguous = new FakeRecordingDatabase();
    ambiguous.activeRows = [
      { client_hike_id: "hike-a", lifecycle: "recording", latest_sequence: 0, updated_at: "2026-07-12T09:00:00.000Z" },
      { client_hike_id: "hike-b", lifecycle: "paused", latest_sequence: 0, updated_at: "2026-07-12T09:00:00.000Z" },
    ];
    await expect(new RecordingRepository(ambiguous).recoverActiveRecording()).rejects.toThrow(
      "Multiple durable active hikes"
    );

    const mismatched = new FakeRecordingDatabase();
    mismatched.hikeRow = {
      client_hike_id: "hike-a", lifecycle: "recording", latest_sequence: 0,
      owner_id: "owner-1", updated_at: "2026-07-12T09:00:00.000Z",
    };
    mismatched.session = JSON.stringify({
      hikeId: "hike-b", deviceSessionId: "session-b", segmentId: "segment-b", nextSequence: 1,
    });
    const originalSession = mismatched.session;
    await expect(new RecordingRepository(mismatched).recoverActiveRecording()).rejects.toThrow(
      "conflicts with durable hike"
    );
    expect(mismatched.session).toBe(originalSession);
    expect(mismatched.statements).toHaveLength(0);
  });

  it("does not expose or delete another owner's recoverable active checkpoint", async () => {
    const database = new FakeRecordingDatabase();
    database.hikeRow = {
      client_hike_id: "other-hike", lifecycle: "recording", latest_sequence: 0,
      owner_id: "owner-other", updated_at: "2026-07-12T09:00:00.000Z",
    };
    database.session = JSON.stringify({
      hikeId: "other-hike", deviceSessionId: "other-session", segmentId: "other-segment", nextSequence: 1,
    });
    const originalSession = database.session;

    await expect(new RecordingRepository(database).recoverActiveRecording({
      ownerId: "owner-current",
      fallbackDeviceSessionId: "fallback-session",
      fallbackSegmentId: "fallback-segment",
    })).resolves.toBeNull();

    expect(database.session).toBe(originalSession);
    expect(database.statements.some(({ sql }) => sql.includes("DELETE FROM local_database_metadata"))).toBe(false);
  });

  it("loads a Preparing hike with its stable pending-start operation", async () => {
    const database = new FakeRecordingDatabase();
    database.hikeRow = {
      client_hike_id: "hike-preparing", server_hike_id: null, owner_id: "owner-1", route_id: null,
      lifecycle: "preparing", title: "", notes: null, started_at: "2026-07-12T09:00:00.000Z",
      finished_at: null, latest_sequence: 0, created_at: "2026-07-12T09:00:00.000Z",
      updated_at: "2026-07-12T09:00:00.100Z",
    };
    database.pointRows = [{
      id: 1, hike_id: "hike-preparing", device_session_id: "session-1", sequence: 0,
      segment_id: "segment-1", latitude: 54, longitude: -2, altitude_m: 100,
      observed_at: "2026-07-12T09:00:00.000Z", received_at: "2026-07-12T09:00:00.100Z",
      horizontal_accuracy_m: 3, vertical_accuracy_m: 5, speed_m_s: 0, heading_degrees: null,
      accepted: 1, rejection_reason: null, processing_version: "gps-filter-v2",
    }];
    database.session = JSON.stringify({
      hikeId: "hike-preparing", deviceSessionId: "session-1", segmentId: "segment-1", nextSequence: 1,
      pendingOperation: {
        id: "start-operation", type: "start", eventId: "start-event",
        requestedAt: "2026-07-12T09:00:00.000Z",
      },
    });

    const recovery = await new RecordingRepository(database).recoverActiveRecording({ ownerId: "owner-1" });

    expect(recovery).toMatchObject({
      hike: { lifecycle: "preparing" },
      session: { pendingOperation: { id: "start-operation", type: "start", eventId: "start-event" } },
    });
  });

  it("prunes stale draft children transactionally while preserving any active session", async () => {
    const database = new FakeRecordingDatabase();
    database.draftRows = [{ client_hike_id: "draft-old" }, { client_hike_id: "draft-active" }];
    database.lifecycleRow = { lifecycle: "discarded" };
    database.session = JSON.stringify({ hikeId: "draft-active", deviceSessionId: "session-1", segmentId: "segment-1", nextSequence: 0 });

    await expect(new RecordingRepository(database).pruneAbandonedDrafts("2026-07-05T00:00:00.000Z")).resolves.toBe(1);
    const deletedTables = database.statements.filter(({ sql }) => sql.startsWith("DELETE FROM")).map(({ sql }) => sql.match(/DELETE FROM (\w+)/)?.[1]);
    expect(deletedTables).toEqual(["sync_outbox", "observed_points", "segment_events", "hike_summaries", "hikes"]);
  });
});

describe("PATH-022 atomic recorder lifecycle", () => {
  const seed = {
    latitude: 54,
    longitude: -2,
    altitudeM: 100,
    observedAt: "2026-07-12T09:00:00.000Z",
    receivedAt: "2026-07-12T09:00:00.100Z",
    horizontalAccuracyM: 3,
    verticalAccuracyM: 5,
    speedMps: 0,
    headingDegrees: null,
  };

  it("prepares the hike, seed, summary, and pending start session in one transaction", async () => {
    const database = new FakeRecordingDatabase();
    const repository = new RecordingRepository(database);

    const saved = await repository.prepareRecordingStart({
      operationId: "operation-start",
      startEventId: "event-start",
      hike: {
        clientHikeId: "hike-start",
        ownerId: "owner-1",
        startedAt: "2026-07-12T09:00:00.000Z",
        createdAt: "2026-07-12T09:00:00.000Z",
      },
      deviceSessionId: "session-start",
      segmentId: "segment-start",
      seed,
    });

    expect(database.transactionCount).toBe(1);
    expect(saved).toMatchObject({ hikeId: "hike-start", sequence: 0, accepted: true });
    expect(database.statements.find(({ sql }) => sql.includes("INSERT INTO hikes"))?.sql).toContain("'preparing'");
    expect(database.statements.filter(({ sql }) => sql.includes("INSERT INTO observed_points"))).toHaveLength(1);
    expect(JSON.parse(database.session ?? "{}")).toMatchObject({
      hikeId: "hike-start",
      nextSequence: 1,
      metricAccumulator: { pointCount: 1 },
      pendingOperation: { id: "operation-start", type: "start", eventId: "event-start" },
    });
  });

  it("rolls every prepared-start row back when any preparation statement fails", async () => {
    const database = new StartRollbackDatabase();
    const repository = new RecordingRepository(database);

    await expect(repository.prepareRecordingStart({
      operationId: "operation-start",
      startEventId: "event-start",
      hike: { clientHikeId: "hike-start", ownerId: "owner-1", startedAt: seed.observedAt, createdAt: seed.observedAt },
      deviceSessionId: "session-start",
      segmentId: "segment-start",
      seed,
    })).rejects.toThrow("simulated start preparation failure");

    expect(database.statements).toHaveLength(0);
    expect(database.session).toBeNull();
    expect(database.outboxCount).toBe(0);
  });

  it("never overwrites an existing active session during start preparation", async () => {
    const database = new FakeRecordingDatabase();
    database.session = JSON.stringify({
      hikeId: "existing-hike", deviceSessionId: "existing-session", segmentId: "existing-segment", nextSequence: 3,
    });
    const repository = new RecordingRepository(database);

    await expect(repository.prepareRecordingStart({
      operationId: "operation-start",
      startEventId: "event-start",
      hike: { clientHikeId: "hike-start", ownerId: "owner-1", startedAt: seed.observedAt, createdAt: seed.observedAt },
      deviceSessionId: "session-start",
      segmentId: "segment-start",
      seed,
    })).rejects.toThrow("active recording session");

    expect(database.statements).toHaveLength(0);
    expect(JSON.parse(database.session ?? "{}")).toMatchObject({ hikeId: "existing-hike", nextSequence: 3 });
  });

  it("confirms start with one lifecycle/event/outbox transaction and clears intent", async () => {
    const database = new FakeRecordingDatabase();
    const repository = new RecordingRepository(database);
    await repository.prepareRecordingStart({
      operationId: "operation-start",
      startEventId: "event-start",
      hike: { clientHikeId: "hike-start", ownerId: "owner-1", startedAt: seed.observedAt, createdAt: seed.observedAt },
      deviceSessionId: "session-start",
      segmentId: "segment-start",
      seed,
    });
    database.lifecycleRow = { lifecycle: "preparing" };

    await expect(repository.confirmPreparedStart({
      hikeId: "hike-start",
      operationId: "operation-start",
      occurredAt: "2026-07-12T09:00:01.000Z",
      recordedAt: "2026-07-12T09:00:01.000Z",
    })).resolves.toBe("hike-start");

    expect(database.lifecycleRow).toEqual({ lifecycle: "recording" });
    expect(JSON.parse(database.session ?? "{}")).not.toHaveProperty("pendingOperation");
    expect(database.statements.filter(({ sql }) => sql.includes("INSERT INTO segment_events"))).toHaveLength(1);
    expect(database.statements.filter(({ sql }) => sql.includes("'hike'") && sql.includes("'create'"))).toHaveLength(1);
  });

  it("rolls Recording publication back when its start event cannot persist", async () => {
    const database = new TransitionRollbackDatabase();
    const repository = new RecordingRepository(database);
    await repository.prepareRecordingStart({
      operationId: "operation-start",
      startEventId: "event-start",
      hike: { clientHikeId: "hike-start", ownerId: "owner-1", startedAt: seed.observedAt, createdAt: seed.observedAt },
      deviceSessionId: "session-start",
      segmentId: "segment-start",
      seed,
    });
    database.lifecycleRow = { lifecycle: "preparing" };
    const sessionWithIntent = database.session;

    await expect(repository.confirmPreparedStart({
      hikeId: "hike-start",
      operationId: "operation-start",
      occurredAt: "2026-07-12T09:00:01.000Z",
      recordedAt: "2026-07-12T09:00:01.000Z",
    })).rejects.toThrow("simulated transition failure");

    expect(database.lifecycleRow).toEqual({ lifecycle: "preparing" });
    expect(database.session).toBe(sessionWithIntent);
    expect(database.statements.some(({ sql }) => sql.includes("'hike'") && sql.includes("'create'"))).toBe(false);
  });

  it("commits finish intent before completion and removes the matching session atomically", async () => {
    const database = new FakeRecordingDatabase();
    database.lifecycleRow = { lifecycle: "recording" };
    database.hikeRow = { owner_id: "owner-1", lifecycle: "recording" };
    database.eventRows = [{ event_type: "recording_started", occurred_at: "2026-07-12T09:00:00.000Z" }];
    database.summaryRow = {
      distance_m: 0, elapsed_time_s: 0, moving_time_s: 0, paused_time_s: 0,
      elevation_gain_m: 0, elevation_loss_m: 0, highest_altitude_m: 100, lowest_altitude_m: 100,
      point_count: 1, metric_state: "provisional", metric_version_json: null, updated_at: seed.receivedAt,
    };
    const repository = new RecordingRepository(database);
    await repository.activateRecordingSession({
      hikeId: "hike-finish",
      deviceSessionId: "session-finish",
      segmentId: "segment-finish",
      nextSequence: 1,
      metricProcessorVersion: "local-metrics-v2",
      metricAccumulator: {
        distanceM: 0, elevationGainM: 0, elevationLossM: 0, highestAltitudeM: 100, lowestAltitudeM: 100,
        pointCount: 1, lastAcceptedSequence: 0, lastDistancePoint: null, elevationSegmentId: "segment-finish",
        elevationBaselineM: 100, elevationCandidateHighM: 100, elevationCandidateLowM: 100,
      },
    }, seed.receivedAt);

    const intent = await repository.beginRecordingFinish({
      operationId: "operation-finish",
      finishEventId: "event-finish",
      requestedAt: "2026-07-12T09:10:00.000Z",
    });
    expect(JSON.parse(database.session ?? "{}")).toMatchObject({
      pendingOperation: { type: "finish", priorLifecycle: "recording" },
    });

    await expect(repository.finalizeRecordingFinish({
      ...intent,
      occurredAt: "2026-07-12T09:10:01.000Z",
      recordedAt: "2026-07-12T09:10:01.000Z",
    })).resolves.toBe("hike-finish");

    expect(database.lifecycleRow).toEqual({ lifecycle: "completed_local" });
    expect(database.session).toBeNull();
    expect(database.statements.some(({ sql }) => sql.includes("'summary'") && sql.includes("'update'"))).toBe(true);
    expect(database.statements.some(({ sql }) => sql.includes("'hike'") && sql.includes("'update'"))).toBe(true);
    await expect(repository.getPendingCompletionReview("owner-1")).resolves.toBe("hike-finish");
    await expect(repository.acknowledgePendingCompletionReview("different-hike", "owner-1")).resolves.toEqual({
      status: "superseded",
      hikeId: "hike-finish",
    });
    await expect(repository.getPendingCompletionReview("owner-1")).resolves.toBe("hike-finish");
    await expect(repository.acknowledgePendingCompletionReview("hike-finish", "owner-1")).resolves.toEqual({
      status: "acknowledged",
    });
    await expect(repository.getPendingCompletionReview("owner-1")).resolves.toBeNull();
    await expect(repository.acknowledgePendingCompletionReview("hike-finish", "owner-1")).resolves.toEqual({
      status: "already_absent",
    });
  });

  it("rewrites stale numeric summary fields when finalization rebuilds the metric accumulator", async () => {
    const database = new FakeRecordingDatabase();
    database.lifecycleRow = { lifecycle: "recording" };
    database.hikeRow = { owner_id: "owner-1", lifecycle: "recording" };
    database.pointRows = [{
      id: 1, hike_id: "hike-rebuild", device_session_id: "session-rebuild", sequence: 0,
      segment_id: "segment-rebuild", latitude: 54, longitude: -2, altitude_m: 100,
      observed_at: seed.observedAt, received_at: seed.receivedAt, horizontal_accuracy_m: 3,
      vertical_accuracy_m: 5, speed_m_s: 0, heading_degrees: null, accepted: 1,
      rejection_reason: null, processing_version: "gps-filter-v2",
    }];
    database.summaryRow = {
      distance_m: 999, elapsed_time_s: 0, moving_time_s: 0, paused_time_s: 0,
      elevation_gain_m: 999, elevation_loss_m: 999, highest_altitude_m: 999,
      lowest_altitude_m: -999, point_count: 99, metric_state: "provisional",
      metric_version_json: null, updated_at: seed.receivedAt,
    };
    const repository = new RecordingRepository(database);
    await repository.activateRecordingSession({
      hikeId: "hike-rebuild",
      deviceSessionId: "session-rebuild",
      segmentId: "segment-rebuild",
      nextSequence: 1,
    }, seed.receivedAt);
    const intent = await repository.beginRecordingFinish({
      operationId: "operation-rebuild",
      finishEventId: "event-rebuild",
      requestedAt: "2026-07-12T09:10:00.000Z",
    });

    await repository.finalizeRecordingFinish({
      ...intent,
      occurredAt: "2026-07-12T09:10:01.000Z",
      recordedAt: "2026-07-12T09:10:01.000Z",
    });

    expect(database.summaryRow).toMatchObject({
      distance_m: 0,
      elevation_gain_m: 0,
      elevation_loss_m: 0,
      highest_altitude_m: 100,
      lowest_altitude_m: 100,
      point_count: 1,
      metric_state: "provisional",
    });
    const summaryOutbox = database.statements.find(
      ({ sql }) => sql.includes("INSERT INTO sync_outbox") && sql.includes("'summary'")
    );
    expect(JSON.parse(String(summaryOutbox?.params[3]))).toMatchObject({
      distance_m: 0,
      elevation_gain_m: 0,
      elevation_loss_m: 0,
      highest_altitude_m: 100,
      lowest_altitude_m: 100,
      point_count: 1,
    });
  });

  it("rolls lifecycle back and preserves finish intent when a completion fact fails", async () => {
    const database = new TransitionRollbackDatabase();
    database.lifecycleRow = { lifecycle: "recording" };
    database.hikeRow = { owner_id: "owner-1", lifecycle: "recording" };
    const repository = new RecordingRepository(database);
    await repository.activateRecordingSession(
      { hikeId: "hike-finish", deviceSessionId: "session-finish", segmentId: "segment-finish", nextSequence: 0 },
      seed.receivedAt
    );
    const intent = await repository.beginRecordingFinish({
      operationId: "operation-finish",
      finishEventId: "event-finish",
      requestedAt: "2026-07-12T09:10:00.000Z",
    });
    const sessionWithIntent = database.session;

    await expect(repository.finalizeRecordingFinish({
      ...intent,
      occurredAt: "2026-07-12T09:10:01.000Z",
      recordedAt: "2026-07-12T09:10:01.000Z",
    })).rejects.toThrow("simulated transition failure");

    expect(database.lifecycleRow).toEqual({ lifecycle: "recording" });
    expect(database.session).toBe(sessionWithIntent);
  });

  it("preserves pending operation and rebuilds a malformed metric checkpoint during recovery", async () => {
    const database = new FakeRecordingDatabase();
    database.hikeRow = {
      client_hike_id: "hike-recover-intent", server_hike_id: null, owner_id: "owner-1", route_id: null,
      lifecycle: "recording", title: "", notes: null, started_at: seed.observedAt, finished_at: null,
      latest_sequence: 0, created_at: seed.observedAt, updated_at: seed.receivedAt,
    };
    database.pointRows = [{
      id: 1, hike_id: "hike-recover-intent", device_session_id: "session-recover", sequence: 0,
      segment_id: "segment-recover", latitude: 54, longitude: -2, altitude_m: 100,
      observed_at: seed.observedAt, received_at: seed.receivedAt, horizontal_accuracy_m: 3,
      vertical_accuracy_m: 5, speed_m_s: 0, heading_degrees: null, accepted: 1,
      rejection_reason: null, processing_version: "gps-filter-v2",
    }];
    database.eventRows = [{ event_type: "recording_started", occurred_at: seed.observedAt }];
    database.session = JSON.stringify({
      hikeId: "hike-recover-intent", deviceSessionId: "session-recover", segmentId: "segment-recover",
      nextSequence: 1, metricProcessorVersion: "local-metrics-v2",
      metricAccumulator: { pointCount: 1, lastAcceptedSequence: 0 },
      pendingOperation: {
        id: "finish-operation", type: "finish", eventId: "finish-event",
        requestedAt: "2026-07-12T09:10:00.000Z", priorLifecycle: "recording",
      },
    });

    const recovered = await new RecordingRepository(database).recoverActiveRecording();

    expect(recovered?.session).toMatchObject({
      nextSequence: 1,
      metricProcessorVersion: "local-metrics-v2",
      metricAccumulator: {
        distanceM: 0,
        elevationGainM: 0,
        pointCount: 1,
        lastAcceptedSequence: 0,
        lastDistancePoint: { segmentId: "segment-recover", latitude: 54, longitude: -2 },
      },
      pendingOperation: { id: "finish-operation", type: "finish", priorLifecycle: "recording" },
    });
  });

  it("rebuilds finite but incorrect session and summary metrics from the retained point log", async () => {
    const database = new FakeRecordingDatabase();
    database.hikeRow = {
      client_hike_id: "hike-recover-numeric", server_hike_id: null, owner_id: "owner-1", route_id: null,
      lifecycle: "recording", title: "", notes: null, started_at: seed.observedAt, finished_at: null,
      latest_sequence: 0, created_at: seed.observedAt, updated_at: seed.receivedAt,
    };
    database.pointRows = [{
      id: 1, hike_id: "hike-recover-numeric", device_session_id: "session-recover", sequence: 0,
      segment_id: "segment-recover", latitude: 54, longitude: -2, altitude_m: 100,
      observed_at: seed.observedAt, received_at: seed.receivedAt, horizontal_accuracy_m: 3,
      vertical_accuracy_m: 5, speed_m_s: 0, heading_degrees: null, accepted: 1,
      rejection_reason: null, processing_version: "gps-filter-v2",
    }];
    database.eventRows = [{
      segment_id: "segment-recover", event_type: "recording_started", occurred_at: seed.observedAt,
    }];
    const wrongAccumulator = {
      distanceM: 999, elevationGainM: 999, elevationLossM: 999,
      highestAltitudeM: 999, lowestAltitudeM: -999, pointCount: 1, lastAcceptedSequence: 0,
      lastDistancePoint: { segmentId: "segment-recover", latitude: 54, longitude: -2 },
      elevationSegmentId: "segment-recover", elevationBaselineM: 999,
      elevationCandidateHighM: 999, elevationCandidateLowM: -999,
    };
    database.session = JSON.stringify({
      hikeId: "hike-recover-numeric", deviceSessionId: "session-recover", segmentId: "segment-recover",
      nextSequence: 1, metricProcessorVersion: "local-metrics-v2", metricAccumulator: wrongAccumulator,
    });
    database.summaryRow = {
      distance_m: 999, elapsed_time_s: 0, moving_time_s: 0, paused_time_s: 0,
      elevation_gain_m: 999, elevation_loss_m: 999, highest_altitude_m: 999,
      lowest_altitude_m: -999, point_count: 1, metric_state: "provisional",
      metric_version_json: JSON.stringify({
        distance_algorithm: "haversine-segments-v2",
        elevation_algorithm: "noise-gate-vertical-accuracy-v2",
        moving_time_algorithm: "segment-events-v1",
        point_sequence: 0,
      }),
      updated_at: seed.receivedAt,
    };

    const recovered = await new RecordingRepository(database).recoverActiveRecording();

    expect(recovered?.session.metricAccumulator).toMatchObject({
      distanceM: 0,
      elevationGainM: 0,
      elevationLossM: 0,
      highestAltitudeM: 100,
      lowestAltitudeM: 100,
      pointCount: 1,
    });
    expect(database.summaryRow).toMatchObject({
      distance_m: 0,
      elevation_gain_m: 0,
      elevation_loss_m: 0,
      highest_altitude_m: 100,
      lowest_altitude_m: 100,
      point_count: 1,
    });
    expect(recovered?.hike.metrics).toMatchObject({
      distance_m: 0,
      elevation_gain_m: 0,
      elevation_loss_m: 0,
    });
  });

  it("retains but rejects callbacks delivered after durable finish intent", async () => {
    const database = new FakeRecordingDatabase();
    database.lifecycleRow = { lifecycle: "recording" };
    database.session = JSON.stringify({
      hikeId: "hike-finishing", deviceSessionId: "session-finishing", segmentId: "segment-finishing",
      nextSequence: 4,
      pendingOperation: {
        id: "finish-operation", type: "finish", eventId: "finish-event",
        requestedAt: "2026-07-12T09:10:00.000Z", priorLifecycle: "recording",
      },
    });
    const repository = new RecordingRepository(database);

    const [saved] = await repository.persistActiveLocationBatch([{
      latitude: 54, longitude: -2, altitudeM: 100,
      observedAt: "2026-07-12T09:10:01.000Z", receivedAt: "2026-07-12T09:10:01.100Z",
      horizontalAccuracyM: 3, verticalAccuracyM: 5, speedMps: 1, headingDegrees: 90,
    }]);

    expect(saved).toMatchObject({ sequence: 4, accepted: false, rejectionReason: "inactive_lifecycle" });
    expect(JSON.parse(database.session ?? "{}")).toMatchObject({
      nextSequence: 5,
      pendingOperation: { id: "finish-operation", type: "finish" },
    });
  });
});
