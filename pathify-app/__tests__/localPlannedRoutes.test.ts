import { LOCAL_DATABASE_MIGRATIONS } from "@/utils/database/schema";
import { eraseSyncedRecording } from "@/utils/hikeHistory";
import { mergedPlans, persistPlan, removePlan } from "@/utils/localPlannedRoutes";
import { parsePlannedRouteCreateBody } from "@/utils/plannedRouteProtocol";
import { decodeOutboxCommand } from "@/utils/database/outboxCodec";
import { plannedRouteRegistry } from "@/utils/plannedRouteSync";
import type { OutboxRecord } from "@/utils/database/outboxRepository";

jest.mock("@/utils/database", () => ({ initializeLocalDatabase: jest.fn() }));

const key = "28722054-a29d-485a-b889-501de334ff21";
const plan = parsePlannedRouteCreateBody({
  client_route_id: key, route_version: 1, geometry_source: "mapbox_directions",
  routing_profile: "walking", title: "Ridge", description: "An easy hike", difficulty: 2,
  terrain_tags: [], estimated_duration_minutes: 60, distance_km: 4, elevation_gain_m: 100,
  start_location: {type: "Point", coordinates: [-1, 51]}, image_url: null,
  path: [{lat: 51, lng: -1, altitude: null}, {lat: 51.01, lng: -1, altitude: null}],
});

it("commits route and typed commands together in SQLite and orders deletion after creation", async () => {
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  try {
    for (const migration of LOCAL_DATABASE_MIGRATIONS) db.exec(migration.sql);
    const adapter = {
      runAsync: async (sql: string, ...args: string[]) => db.prepare(sql).run(...args),
      getAllAsync: async (sql: string, ...args: string[]) => db.prepare(sql).all(...args),
      getFirstAsync: async (sql: string, ...args: string[]) => db.prepare(sql).get(...args),
      async withExclusiveTransactionAsync(task: (tx: unknown) => Promise<void>) {
        db.exec("BEGIN");
        try { await task(this); db.exec("COMMIT"); }
        catch (error) { db.exec("ROLLBACK"); throw error; }
      },
    };
    jest.requireMock("@/utils/database").initializeLocalDatabase.mockResolvedValue(adapter);
    await persistPlan("owner", plan, []);
    expect(await mergedPlans("owner", [])).toMatchObject([{id: key, is_pending: true}]);
    expect(await mergedPlans("other", [])).toEqual([]);
    expect(await removePlan("other", key)).toBe(false);
    await removePlan("owner", key);
    expect(await mergedPlans("owner", [])).toEqual([]);
    const rows = db.prepare("SELECT * FROM sync_outbox ORDER BY rowid").all();
    expect(rows).toHaveLength(2);
    expect(rows[1].depends_on_id).toBe(rows[0].id);
    const send = jest.fn().mockResolvedValueOnce({kind: "success", status: 200, data: {
      ...plan, id: "abcdefabcdefabcdefabcdef", created_at: "2026-01-01T00:00:00.000Z",
    }}).mockResolvedValueOnce({kind: "permanent", status: 404});
    const handlers = plannedRouteRegistry({send});
    for (const row of rows) {
      const command = decodeOutboxCommand(String(row.payload_json));
      expect(await handlers[command.kind]!({command} as OutboxRecord)).toMatchObject({kind: "success"});
    }
    expect(send.mock.calls[1][0]).toMatchObject({ownerId: "owner", method: "DELETE", endpoint: "/hike/user-planned/" + key});

    // A recording and planned route can have the same identifier. Erasure must only
    // affect the synced recording and its owner's pending review.
    db.prepare(`INSERT INTO hikes (owner_id, client_hike_id, lifecycle, started_at, created_at, updated_at)
      VALUES ('owner', ?, 'completed_local', '2026-01-01', '2026-01-01', '2026-01-01')`).run(key);
    db.prepare("INSERT INTO local_database_metadata VALUES ('pending_completion_review:owner', ?, '2026-01-01')")
      .run(JSON.stringify({hikeId: key}));
    await expect(eraseSyncedRecording("owner", key)).rejects.toThrow("not finished syncing");
    db.exec("UPDATE hikes SET lifecycle = 'synced'");
    await eraseSyncedRecording("other", key);
    expect(db.prepare("SELECT * FROM hikes").all()).toHaveLength(1);
    await eraseSyncedRecording("owner", key);
    expect(db.prepare("SELECT * FROM hikes").all()).toHaveLength(0);
    expect(db.prepare("SELECT * FROM local_database_metadata WHERE key LIKE 'pending_completion_review:%'").all()).toHaveLength(0);
    expect(db.prepare("SELECT * FROM sync_outbox").all()).toHaveLength(2);
  } finally { db.close(); }
});
