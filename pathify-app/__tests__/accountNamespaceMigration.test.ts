import { isValidAccountId } from "@/utils/accountNamespace";
import { LOCAL_DATABASE_MIGRATIONS } from "@/utils/database/schema";

const QUARANTINED_OWNER = "__pathify_quarantined_legacy__";
const TRIM_CODE_POINTS = [
  9, 10, 11, 12, 13, 32, 160, 5760,
  8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199, 8200, 8201, 8202,
  8232, 8233, 8239, 8287, 12288, 65279,
] as const;
const TRIM_CODE_POINTS_SQL = TRIM_CODE_POINTS.join(", ");

function productionMigration(version: number): string {
  const migration = LOCAL_DATABASE_MIGRATIONS.find((candidate) => candidate.version === version);
  if (!migration) throw new Error(`Missing production migration v${version}.`);
  return migration.sql.replace(/\s+/g, " ").trim();
}

describe("PATH-027 account namespace migration", () => {
  const sql = productionMigration(3);

  it("is append-only and backfills an owner onto every recorder table", () => {
    expect(LOCAL_DATABASE_MIGRATIONS.map(({ version }) => version).slice(0, 4))
      .toEqual([1, 2, 3, 4]);
    expect(LOCAL_DATABASE_MIGRATIONS.find(({ version }) => version === 3)?.name)
      .toBe("namespace-local-recorder-data-by-account");
    expect(LOCAL_DATABASE_MIGRATIONS.find(({ version }) => version === 4)?.name)
      .toBe("replace-recorder-queue-with-typed-transactional-outbox");

    for (const table of [
      "hikes",
      "observed_points",
      "segment_events",
      "hike_summaries",
      "sync_outbox",
    ]) {
      expect(sql).toContain(`CREATE TABLE ${table}_owner_v3`);
      expect(sql).toMatch(new RegExp(
        `CREATE TABLE ${table}_owner_v3 \\(.*? owner_id TEXT NOT NULL`
      ));
      expect(sql).toContain(`ALTER TABLE ${table}_owner_v3 RENAME TO ${table}`);
    }

    expect(sql).toContain("INSERT INTO hikes_owner_v3");
    expect(sql).toContain(`ELSE '${QUARANTINED_OWNER}' END`);
    expect(sql.match(/INNER JOIN hikes_owner_v3 AS hike ON hike\.client_hike_id =/g))
      .toHaveLength(4);
    expect(sql.match(new RegExp(QUARANTINED_OWNER, "g"))?.length).toBeGreaterThanOrEqual(8);
  });

  it("enforces matching immutable owners and owner-first lookup paths", () => {
    expect(sql.match(
      /FOREIGN KEY \(owner_id, hike_id\) REFERENCES hikes_owner_v3\(owner_id, client_hike_id\) ON DELETE CASCADE/g
    )).toHaveLength(4);
    expect(sql).toContain("UNIQUE (owner_id, client_hike_id)");
    expect(sql).toContain("UNIQUE (owner_id, hike_id, device_session_id, sequence)");
    expect(sql).toContain("UNIQUE (owner_id, entity_type, entity_id, operation)");

    expect(sql).toContain("ON hikes (owner_id, lifecycle, started_at DESC)");
    expect(sql).toContain("ON observed_points (owner_id, hike_id, sequence)");
    expect(sql).toContain("ON segment_events (owner_id, hike_id, occurred_at)");
    expect(sql).toContain("ON sync_outbox (owner_id, status, created_at)");

    expect(sql).toContain("ON hike_summaries (owner_id, hike_id)");
    for (const table of [
      "hikes",
      "observed_points",
      "segment_events",
      "hike_summaries",
      "sync_outbox",
    ]) {
      expect(sql).toContain(`CREATE TRIGGER ${table}_owner_id_immutable`);
      expect(sql).toContain(`RAISE(ABORT, '${table}.owner_id is immutable')`);
    }

    expect(sql).toContain("substr(owner_id, 1, 10) <> '__pathify_'");

    const leadingWhitespacePredicate =
      `unicode(substr(owner_id, 1, 1)) NOT IN ( ${TRIM_CODE_POINTS_SQL} )`;
    const trailingWhitespacePredicate =
      `unicode(substr(owner_id, -1, 1)) NOT IN ( ${TRIM_CODE_POINTS_SQL} )`;
    expect(sql.split(leadingWhitespacePredicate)).toHaveLength(7);
    expect(sql.split(trailingWhitespacePredicate)).toHaveLength(7);
    expect(sql).not.toContain("trim(owner_id)");
  });

  it("keeps SQL owner validation aligned with JavaScript edge whitespace", () => {
    for (const codePoint of TRIM_CODE_POINTS) {
      const whitespace = String.fromCodePoint(codePoint);
      expect(isValidAccountId(`${whitespace}owner`)).toBe(false);
      expect(isValidAccountId(`owner${whitespace}`)).toBe(false);
    }
  });

  it("moves only a valid active pointer into its owner scope and quarantines every other pointer", () => {
    expect(sql).toContain("CREATE TEMP TABLE valid_active_recording_session_v3");
    expect(sql).toContain("json_set(metadata.value, '$.ownerId', hike.owner_id)");
    expect(sql).toContain("hike.lifecycle IN ('preparing', 'recording', 'paused', 'interrupted')");
    expect(sql).toContain("json_type(metadata.value, '$.deviceSessionId') = 'text'");
    expect(sql).toContain("json_type(metadata.value, '$.segmentId') = 'text'");
    expect(sql).toContain("json_type(metadata.value, '$.nextSequence') = 'integer'");
    expect(sql).toContain("json_extract(metadata.value, '$.ownerId') = hike.owner_id");
    expect(sql).toContain("SELECT 'active_recording_session:' || owner_id, value, updated_at");
    expect(sql).toContain(
      `'active_recording_session:${QUARANTINED_OWNER}'`
    );
    expect(sql).toContain("AND NOT EXISTS (SELECT 1 FROM valid_active_recording_session_v3)");
    expect(sql).toContain(
      "DELETE FROM local_database_metadata WHERE key = 'active_recording_session'"
    );

    const validInsert = sql.indexOf("SELECT 'active_recording_session:' || owner_id");
    const legacyDelete = sql.indexOf(
      "DELETE FROM local_database_metadata WHERE key = 'active_recording_session'"
    );
    expect(validInsert).toBeGreaterThan(-1);
    expect(legacyDelete).toBeGreaterThan(validInsert);
  });
});
