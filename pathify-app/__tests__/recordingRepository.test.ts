import { LOCAL_DATABASE_MIGRATIONS } from "@/utils/database/schema";
import {
  RecordingRepository,
  type RecordingDatabase,
  type RecordingTransaction,
  type SqlResult,
} from "@/utils/database/recordingRepository";

const result: SqlResult = { changes: 1, lastInsertRowId: 1 };

class FakeRecordingDatabase implements RecordingDatabase {
  public statements: Array<{ sql: string; params: unknown[] }> = [];
  public outboxCount = 0;
  public session: string | null = null;
  public transactionCount = 0;

  async runAsync(sql: string, ...params: unknown[]): Promise<SqlResult> {
    this.statements.push({ sql, params });
    if (sql.includes("INSERT INTO sync_outbox")) this.outboxCount += 1;
    if (sql.includes("local_database_metadata") && sql.includes("INSERT")) this.session = String(params[1]);
    if (sql.includes("UPDATE local_database_metadata")) this.session = String(params[0]);
    return result;
  }

  async getFirstAsync<T>(sql: string): Promise<T | null> {
    if (sql.includes("SELECT value")) return this.session ? ({ value: this.session } as T) : null;
    return { count: this.outboxCount } as T;
  }

  async withExclusiveTransactionAsync(task: (transaction: RecordingTransaction) => Promise<void>): Promise<void> {
    this.transactionCount += 1;
    await task(this);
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
    expect(database.statements.at(-1)?.sql).toContain("UPDATE local_database_metadata");
    expect(JSON.parse(database.session ?? "{}")).toMatchObject({ nextSequence: 6 });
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
      [false, "duplicate_timestamp"],
      [false, "speed_spike"],
    ]);
    const pointWrites = database.statements.filter(({ sql }) => sql.includes("INSERT INTO observed_points"));
    expect(pointWrites).toHaveLength(3);
    expect(pointWrites[1].params).toEqual(expect.arrayContaining([0, "duplicate_timestamp", "gps-filter-v1"]));
  });

  it("persists a pause/resume timing boundary and assigns the resumed segment atomically", async () => {
    const database = new FakeRecordingDatabase();
    const repository = new RecordingRepository(database);
    await repository.activateRecordingSession(
      { hikeId: "hike-1", deviceSessionId: "session-1", segmentId: "segment-1", nextSequence: 0 },
      "2026-07-12T09:00:00.000Z"
    );

    await expect(
      repository.recordActiveSegmentTransition({
        id: "event-resume-1",
        eventType: "resumed",
        lifecycleFrom: "paused",
        lifecycleTo: "recording",
        occurredAt: "2026-07-12T09:10:00.000Z",
        recordedAt: "2026-07-12T09:10:01.000Z",
        nextSegmentId: "segment-2",
      })
    ).resolves.toBe(true);

    expect(database.statements.some(({ sql }) => sql.includes("INSERT INTO segment_events"))).toBe(true);
    expect(database.statements.some(({ sql }) => sql.includes("SET lifecycle"))).toBe(true);
    expect(database.statements.filter(({ sql }) => sql.includes("INSERT INTO sync_outbox"))).toHaveLength(1);
    expect(JSON.parse(database.session ?? "{}")).toMatchObject({ segmentId: "segment-2" });
  });
});
