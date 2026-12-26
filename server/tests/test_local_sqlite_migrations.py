import json
import re
import sqlite3
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
SCHEMA_PATH = ROOT / "pathify-app" / "utils" / "database" / "schema.ts"
MIGRATION_PATTERN = re.compile(
    r'\{\s*version:\s*(\d+),\s*name:\s*"([^"]+)",\s*sql:\s*`(.*?)`\s*,?\s*\}',
    re.DOTALL,
)
QUARANTINED_OWNER = "__pathify_quarantined_legacy__"
ACTIVE_SESSION_KEY = "active_recording_session"
TRIM_CODE_POINTS = (
    9, 10, 11, 12, 13, 32, 160, 5760,
    8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199, 8200, 8201, 8202,
    8232, 8233, 8239, 8287, 12288, 65279,
)
NOW = "2026-01-01T00:00:00.000Z"
HIKE_UUID = "b39ca3a8-29b8-4fcf-836a-eba8e4b213e0"
WHITESPACE_TITLE_HIKE_UUID = "d29ca3a8-29b8-4fcf-836a-eba8e4b213e1"
WHITESPACE_ROUTE_HIKE_UUID = "e29ca3a8-29b8-4fcf-836a-eba8e4b213e2"
FINALIZATION_UUID = "86bf938d-399d-4ea0-a574-c5a8077b5595"


def load_migrations() -> list[tuple[int, str, str]]:
    source = SCHEMA_PATH.read_text(encoding="utf-8")
    migrations = [
        (int(version), name, sql)
        for version, name, sql in MIGRATION_PATTERN.findall(source)
    ]
    if [version for version, _, _ in migrations] != [1, 2, 3, 4, 5, 6]:
        raise AssertionError("Could not extract the contiguous production SQLite migrations")
    for _, _, sql in migrations:
        if "${" in sql:
            raise AssertionError("Executable migration test cannot evaluate interpolated SQL")
    return migrations


def apply_migration(
    connection: sqlite3.Connection,
    migration: tuple[int, str, str],
) -> None:
    version, _, sql = migration
    connection.executescript(
        f"BEGIN EXCLUSIVE;\n{sql}\nPRAGMA user_version = {version};\nCOMMIT;"
    )


def database_at_v2() -> tuple[sqlite3.Connection, list[tuple[int, str, str]]]:
    migrations = load_migrations()
    connection = sqlite3.connect(":memory:")
    connection.execute("PRAGMA foreign_keys = ON")
    apply_migration(connection, migrations[0])
    apply_migration(connection, migrations[1])
    return connection, migrations


def database_at_v3() -> tuple[sqlite3.Connection, list[tuple[int, str, str]]]:
    connection, migrations = database_at_v2()
    apply_migration(connection, migrations[2])
    return connection, migrations


def database_at_v4() -> tuple[sqlite3.Connection, list[tuple[int, str, str]]]:
    connection, migrations = database_at_v3()
    apply_migration(connection, migrations[3])
    return connection, migrations


def database_at_v5() -> tuple[sqlite3.Connection, list[tuple[int, str, str]]]:
    connection, migrations = database_at_v4()
    apply_migration(connection, migrations[4])
    return connection, migrations


def insert_v3_outbox(
    connection: sqlite3.Connection,
    *,
    row_id: str,
    owner_id: str,
    hike_id: str,
    entity_type: str,
    entity_id: str,
    operation: str,
    payload_json: str,
    status: str = "pending",
    attempt_count: int = 0,
    next_attempt_at: str | None = None,
    created_at: str = NOW,
    updated_at: str = NOW,
) -> None:
    connection.execute(
        """
        INSERT INTO sync_outbox (
          id, owner_id, hike_id, entity_type, entity_id, operation, payload_json,
          status, attempt_count, next_attempt_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            row_id, owner_id, hike_id, entity_type, entity_id, operation,
            payload_json, status, attempt_count, next_attempt_at, created_at, updated_at,
        ),
    )


def insert_hike(
    connection: sqlite3.Connection,
    hike_id: str,
    owner_id: str | None,
    lifecycle: str = "recording",
) -> None:
    connection.execute(
        """
        INSERT INTO hikes (
          client_hike_id, owner_id, lifecycle, started_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?)
        """,
        (hike_id, owner_id, lifecycle, NOW, NOW, NOW),
    )


def insert_hike_graph(
    connection: sqlite3.Connection,
    hike_id: str,
    owner_id: str | None,
) -> None:
    insert_hike(connection, hike_id, owner_id)
    connection.execute(
        """
        INSERT INTO observed_points (
          hike_id, device_session_id, sequence, segment_id, latitude, longitude,
          observed_at, received_at
        ) VALUES (?, ?, 0, ?, 51.5, -0.1, ?, ?)
        """,
        (hike_id, f"device-{hike_id}", f"segment-{hike_id}", NOW, NOW),
    )
    connection.execute(
        """
        INSERT INTO segment_events (
          id, hike_id, segment_id, event_type, lifecycle_to, occurred_at, recorded_at
        ) VALUES (?, ?, ?, 'recording_started', 'recording', ?, ?)
        """,
        (f"event-{hike_id}", hike_id, f"segment-{hike_id}", NOW, NOW),
    )
    connection.execute(
        "INSERT INTO hike_summaries (hike_id, updated_at) VALUES (?, ?)",
        (hike_id, NOW),
    )
    connection.execute(
        """
        INSERT INTO sync_outbox (
          id, hike_id, entity_type, entity_id, operation, payload_json,
          created_at, updated_at
        ) VALUES (?, ?, 'point', ?, 'create', '{}', ?, ?)
        """,
        (f"outbox-{hike_id}", hike_id, f"point-{hike_id}", NOW, NOW),
    )


class LocalSQLiteAccountMigrationTests(unittest.TestCase):
    def test_v1_to_v3_preserves_owned_graphs_and_quarantines_invalid_owners(self):
        connection, migrations = database_at_v2()
        self.addCleanup(connection.close)

        insert_hike_graph(connection, "hike-valid", "owner-valid")
        insert_hike_graph(connection, "hike-invalid", "\towner-invalid")
        insert_hike(connection, "hike-null", None)
        insert_hike(connection, "hike-reserved", "__pathify_claimed__")

        whitespace_hikes: list[str] = []
        for code_point in TRIM_CODE_POINTS:
            whitespace = chr(code_point)
            for label, owner_id in (
                ("leading", f"{whitespace}owner"),
                ("trailing", f"owner{whitespace}"),
            ):
                hike_id = f"hike-{code_point}-{label}"
                whitespace_hikes.append(hike_id)
                insert_hike(connection, hike_id, owner_id)

        active_session = {
            "hikeId": "hike-valid",
            "deviceSessionId": "device-valid",
            "segmentId": "segment-valid",
            "nextSequence": 1,
        }
        connection.execute(
            "INSERT INTO local_database_metadata (key, value, updated_at) VALUES (?, ?, ?)",
            (ACTIVE_SESSION_KEY, json.dumps(active_session), NOW),
        )
        connection.commit()

        apply_migration(connection, migrations[2])

        self.assertEqual(connection.execute("PRAGMA user_version").fetchone()[0], 3)
        for table in (
            "hikes", "observed_points", "segment_events", "hike_summaries", "sync_outbox"
        ):
            row = connection.execute(
                f"SELECT owner_id FROM {table} WHERE "
                + ("client_hike_id" if table == "hikes" else "hike_id")
                + " = ?",
                ("hike-valid",),
            ).fetchone()
            self.assertEqual(row, ("owner-valid",), table)

            quarantined = connection.execute(
                f"SELECT owner_id FROM {table} WHERE "
                + ("client_hike_id" if table == "hikes" else "hike_id")
                + " = ?",
                ("hike-invalid",),
            ).fetchone()
            self.assertEqual(quarantined, (QUARANTINED_OWNER,), table)

        quarantined_hikes = {
            row[0]
            for row in connection.execute(
                "SELECT client_hike_id FROM hikes WHERE owner_id = ?",
                (QUARANTINED_OWNER,),
            )
        }
        self.assertTrue(set(whitespace_hikes).issubset(quarantined_hikes))
        self.assertIn("hike-null", quarantined_hikes)
        self.assertIn("hike-reserved", quarantined_hikes)

        scoped_key = f"{ACTIVE_SESSION_KEY}:owner-valid"
        scoped_value = connection.execute(
            "SELECT value FROM local_database_metadata WHERE key = ?",
            (scoped_key,),
        ).fetchone()
        self.assertIsNotNone(scoped_value)
        self.assertEqual(json.loads(scoped_value[0])["ownerId"], "owner-valid")
        self.assertIsNone(connection.execute(
            "SELECT 1 FROM local_database_metadata WHERE key = ?",
            (ACTIVE_SESSION_KEY,),
        ).fetchone())
        self.assertEqual(connection.execute("PRAGMA foreign_key_check").fetchall(), [])


class LocalSQLiteTypedOutboxMigrationTests(unittest.TestCase):
    def populated_v3_database(self) -> tuple[sqlite3.Connection, list[tuple[int, str, str]], int]:
        connection, migrations = database_at_v2()
        insert_hike_graph(connection, HIKE_UUID, "owner-valid")
        connection.commit()
        apply_migration(connection, migrations[2])

        connection.execute(
            """
            UPDATE hikes SET title = 'Morning circuit', notes = 'Windy summit',
              route_id = 'route-1', lifecycle = 'completed_local', finished_at = ?,
              latest_sequence = 0, updated_at = ?
            WHERE owner_id = 'owner-valid' AND client_hike_id = ?
            """,
            ("2026-01-01T01:00:00Z", NOW, HIKE_UUID),
        )
        connection.execute(
            """
            INSERT INTO segment_events (
              id, owner_id, hike_id, segment_id, event_type, lifecycle_from,
              lifecycle_to, occurred_at, recorded_at, metadata_json
            ) VALUES (?, 'owner-valid', ?, 'segment-final', 'completed', 'recording',
              'completed_local', ?, ?, ?)
            """,
            (
                "event-final", HIKE_UUID, "2026-01-01T01:00:00Z", NOW,
                json.dumps({"operation_id": FINALIZATION_UUID}),
            ),
        )
        insert_v3_outbox(
            connection,
            row_id=f"{HIKE_UUID}:hike:create",
            owner_id="owner-valid",
            hike_id=HIKE_UUID,
            entity_type="hike",
            entity_id=HIKE_UUID,
            operation="create",
            payload_json=json.dumps({
                "owner_id": "owner-valid",
                "client_hike_id": HIKE_UUID,
                "lifecycle": "recording",
            }),
        )
        insert_v3_outbox(
            connection,
            row_id=f"{HIKE_UUID}:hike:complete",
            owner_id="owner-valid",
            hike_id=HIKE_UUID,
            entity_type="hike",
            entity_id=HIKE_UUID,
            operation="update",
            payload_json=json.dumps({
                "owner_id": "owner-valid",
                "client_hike_id": HIKE_UUID,
                "lifecycle": "completed_local",
                "finished_at": "2026-01-01T01:00:00Z",
            }),
        )
        insert_v3_outbox(
            connection,
            row_id="bad-entity",
            owner_id="owner-valid",
            hike_id=HIKE_UUID,
            entity_type="summary",
            entity_id="different-hike",
            operation="update",
            payload_json="{}",
        )
        insert_hike(connection, WHITESPACE_TITLE_HIKE_UUID, "owner-valid")
        connection.execute(
            "UPDATE hikes SET title = ? WHERE client_hike_id = ?",
            ("\u00a0", WHITESPACE_TITLE_HIKE_UUID),
        )
        insert_v3_outbox(
            connection,
            row_id=f"{WHITESPACE_TITLE_HIKE_UUID}:hike:create",
            owner_id="owner-valid",
            hike_id=WHITESPACE_TITLE_HIKE_UUID,
            entity_type="hike",
            entity_id=WHITESPACE_TITLE_HIKE_UUID,
            operation="create",
            payload_json="{}",
        )
        insert_hike(connection, WHITESPACE_ROUTE_HIKE_UUID, "owner-valid")
        connection.execute(
            "UPDATE hikes SET title = 'Route test', route_id = ? WHERE client_hike_id = ?",
            ("\u00a0route", WHITESPACE_ROUTE_HIKE_UUID),
        )
        insert_v3_outbox(
            connection,
            row_id=f"{WHITESPACE_ROUTE_HIKE_UUID}:hike:create",
            owner_id="owner-valid",
            hike_id=WHITESPACE_ROUTE_HIKE_UUID,
            entity_type="hike",
            entity_id=WHITESPACE_ROUTE_HIKE_UUID,
            operation="create",
            payload_json="{}",
        )
        insert_v3_outbox(
            connection,
            row_id="bad-json",
            owner_id="owner-valid",
            hike_id=HIKE_UUID,
            entity_type="point",
            entity_id="point-bad-json",
            operation="create",
            payload_json="{",
        )
        insert_v3_outbox(
            connection,
            row_id="bad-owner-alias",
            owner_id="owner-valid",
            hike_id=HIKE_UUID,
            entity_type="segment_event",
            entity_id="event-bad-owner",
            operation="create",
            payload_json=json.dumps({"owner_id": "owner-other", "hikeId": HIKE_UUID}),
        )
        insert_v3_outbox(
            connection,
            row_id="unsupported-delete",
            owner_id="owner-valid",
            hike_id=HIKE_UUID,
            entity_type="point",
            entity_id="point-delete",
            operation="delete",
            payload_json="{}",
        )
        insert_v3_outbox(
            connection,
            row_id="\u00a0whitespace-id",
            owner_id="owner-valid",
            hike_id=HIKE_UUID,
            entity_type="point",
            entity_id="point-whitespace",
            operation="create",
            payload_json="{}",
        )
        insert_hike(connection, "opaque-hike-id", "owner-valid")
        insert_v3_outbox(
            connection,
            row_id="opaque-recorder-command",
            owner_id="owner-valid",
            hike_id="opaque-hike-id",
            entity_type="point",
            entity_id="opaque-point",
            operation="create",
            payload_json="{}",
        )
        insert_v3_outbox(
            connection,
            row_id="bad-timestamp",
            owner_id="owner-valid",
            hike_id=HIKE_UUID,
            entity_type="point",
            entity_id="point-bad-timestamp",
            operation="create",
            payload_json="{}",
            created_at="1",
        )
        insert_v3_outbox(
            connection,
            row_id="offset-timestamp",
            owner_id="owner-valid",
            hike_id=HIKE_UUID,
            entity_type="point",
            entity_id="point-offset-timestamp",
            operation="create",
            payload_json="{}",
            next_attempt_at="2026-01-01T02:00:00.000+01:00",
            created_at="2026-01-01T01:00:00.000+01:00",
            updated_at="2026-01-01T01:00:00.000+01:00",
        )
        connection.execute(
            "UPDATE sync_outbox SET status = 'processing', attempt_count = 2 WHERE id = ?",
            (f"outbox-{HIKE_UUID}",),
        )
        connection.commit()
        before_count = connection.execute("SELECT COUNT(*) FROM sync_outbox").fetchone()[0]
        return connection, migrations, before_count

    def test_v1_to_v4_conserves_every_legacy_row_and_types_only_safe_commands(self):
        connection, migrations, before_count = self.populated_v3_database()
        self.addCleanup(connection.close)

        apply_migration(connection, migrations[3])

        live_count = connection.execute("SELECT COUNT(*) FROM sync_outbox").fetchone()[0]
        quarantine_count = connection.execute(
            "SELECT COUNT(*) FROM sync_outbox_quarantine"
        ).fetchone()[0]
        self.assertEqual(live_count + quarantine_count, before_count)
        self.assertEqual(connection.execute("PRAGMA user_version").fetchone()[0], 4)

        create_row = connection.execute(
            """
            SELECT command_kind, payload_version, payload_json, priority
            FROM sync_outbox WHERE owner_id = ? AND id = ?
            """,
            ("owner-valid", f"{HIKE_UUID}:hike:create"),
        ).fetchone()
        self.assertEqual(create_row[:2], ("recorder_hike_create", 1))
        self.assertEqual(create_row[3], 0)
        create_command = json.loads(create_row[2])
        self.assertEqual(create_command["hikeId"], HIKE_UUID)
        self.assertEqual(create_command["body"], {
            "owner_id": "owner-valid",
            "client_hike_id": HIKE_UUID,
            "title": "Morning circuit",
            "description": "Windy summit",
            "start_time": NOW,
            "route_id": "route-1",
            "route_version": None,
        })
        defaulted_title = json.loads(connection.execute(
            "SELECT payload_json FROM sync_outbox WHERE id = ?",
            (f"{WHITESPACE_TITLE_HIKE_UUID}:hike:create",),
        ).fetchone()[0])
        self.assertEqual(defaulted_title["body"]["title"], "Recorded hike")

        final_command = json.loads(connection.execute(
            "SELECT payload_json FROM sync_outbox WHERE owner_id = ? AND id = ?",
            ("owner-valid", f"{HIKE_UUID}:hike:complete"),
        ).fetchone()[0])
        self.assertEqual(final_command["body"], {
            "owner_id": "owner-valid",
            "client_hike_id": HIKE_UUID,
            "finalization_id": FINALIZATION_UUID,
            "finalization_version": 1,
            "expected_hike_version": 1,
            "end_time": "2026-01-01T01:00:00Z",
            "final_sequence": 0,
        })

        point_row = connection.execute(
            """
            SELECT status, attempt_count, depends_on_id
            FROM sync_outbox WHERE id = ?
            """,
            (f"outbox-{HIKE_UUID}",),
        ).fetchone()
        self.assertEqual(point_row, ("pending", 2, f"{HIKE_UUID}:hike:create"))

        reasons = dict(connection.execute(
            "SELECT source_id, reason FROM sync_outbox_quarantine"
        ).fetchall())
        self.assertEqual(reasons["bad-entity"], "invalid_legacy_identity")
        self.assertEqual(reasons["bad-json"], "invalid_payload_json")
        self.assertEqual(reasons["bad-owner-alias"], "identity_mismatch")
        self.assertEqual(reasons["unsupported-delete"], "unsupported_legacy_command")
        self.assertEqual(reasons["\u00a0whitespace-id"], "invalid_legacy_identity")
        self.assertEqual(reasons["opaque-recorder-command"], "invalid_legacy_identity")
        self.assertEqual(reasons["bad-timestamp"], "invalid_legacy_timestamp")
        self.assertEqual(
            reasons[f"{WHITESPACE_ROUTE_HIKE_UUID}:hike:create"],
            "invalid_domain_contract",
        )
        normalized_timestamp = connection.execute(
            "SELECT created_at, updated_at, next_attempt_at FROM sync_outbox WHERE id = ?",
            ("offset-timestamp",),
        ).fetchone()
        self.assertEqual(normalized_timestamp, (
            "2026-01-01T00:00:00.000Z",
            "2026-01-01T00:00:00.000Z",
            "2026-01-01T01:00:00.000Z",
        ))
        self.assertEqual(connection.execute("PRAGMA foreign_key_check").fetchall(), [])


    def test_v4_to_v5_conserves_outbox_and_enforces_owner_scoped_immutable_batches(self):
        connection, migrations = database_at_v4()
        self.addCleanup(connection.close)
        insert_hike(connection, HIKE_UUID, "owner-valid")
        create_id = f"{HIKE_UUID}:hike:create"
        point_id = f"{HIKE_UUID}:point:device-1:0"
        create_payload = json.dumps({
            "version": 1,
            "kind": "recorder_hike_create",
            "ownerId": "owner-valid",
            "hikeId": HIKE_UUID,
            "body": {
                "owner_id": "owner-valid",
                "client_hike_id": HIKE_UUID,
                "title": "Migration hike",
                "description": "",
                "start_time": NOW,
                "route_id": None,
                "route_version": None,
            },
        }, separators=(",", ":"))
        point_payload = json.dumps({
            "version": 1,
            "kind": "recorder_point_create",
            "ownerId": "owner-valid",
            "hikeId": HIKE_UUID,
            "body": {
                "owner_id": "owner-valid",
                "hikeId": HIKE_UUID,
                "deviceSessionId": "device-1",
                "segmentId": "segment-1",
                "sequence": 0,
            },
        }, separators=(",", ":"))
        for row_id, kind, payload, dependency, priority, sequence in (
            (create_id, "recorder_hike_create", create_payload, None, 0, None),
            (point_id, "recorder_point_create", point_payload, create_id, 100, 0),
        ):
            connection.execute(
                """
                INSERT INTO sync_outbox (
                  owner_id, id, idempotency_key, hike_id, command_kind,
                  payload_version, payload_json, status, attempt_count,
                  depends_on_id, priority, sequence_number, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, 1, ?, 'pending', 0, ?, ?, ?, ?, ?)
                """,
                (
                    "owner-valid", row_id, row_id, HIKE_UUID, kind, payload,
                    dependency, priority, sequence, NOW, NOW,
                ),
            )
        before = connection.execute("SELECT COUNT(*) FROM sync_outbox").fetchone()[0]
        connection.commit()

        apply_migration(connection, migrations[4])

        self.assertEqual(connection.execute("PRAGMA user_version").fetchone()[0], 5)
        self.assertEqual(connection.execute("SELECT COUNT(*) FROM sync_outbox").fetchone()[0], before)
        batch_id = "ed6e8b7d-ea98-4fe9-9480-fbc73ea5904f"
        checksum = "a" * 64
        request_json = json.dumps({
            "batch_id": batch_id,
            "device_session_id": "device-1",
            "first_sequence": 0,
            "last_sequence": 0,
            "checksum": checksum,
            "points": [{}],
        }, separators=(",", ":"))
        connection.execute(
            """
            INSERT INTO sync_point_batches (
              owner_id, batch_id, hike_id, device_session_id, first_sequence,
              last_sequence, point_count, accepted_count, rejected_count,
              checksum, request_json, status, created_at, updated_at
            ) VALUES ('owner-valid', ?, ?, 'device-1', 0, 0, 1, 1, 0,
              ?, ?, 'ready', ?, ?)
            """,
            (batch_id, HIKE_UUID, checksum, request_json, NOW, NOW),
        )
        connection.execute(
            """
            INSERT INTO sync_point_batch_members (
              owner_id, batch_id, outbox_id, sequence_number
            ) VALUES ('owner-valid', ?, ?, 0)
            """,
            (batch_id, point_id),
        )
        connection.commit()

        with self.assertRaisesRegex(sqlite3.IntegrityError, "FOREIGN KEY"):
            connection.execute(
                """
                INSERT INTO sync_point_batches (
                  owner_id, batch_id, hike_id, device_session_id, first_sequence,
                  last_sequence, point_count, accepted_count, rejected_count,
                  checksum, request_json, status, created_at, updated_at
                ) VALUES ('owner-other', '61c28652-48a2-493a-b635-1cfe55523137', ?,
                  'device-1', 0, 0, 1, 1, 0, ?, ?, 'ready', ?, ?)
                """,
                (HIKE_UUID, checksum, request_json.replace(batch_id, "61c28652-48a2-493a-b635-1cfe55523137"), NOW, NOW),
            )
        connection.rollback()

        with self.assertRaisesRegex(sqlite3.IntegrityError, "identity is immutable"):
            connection.execute(
                "UPDATE sync_point_batches SET checksum = ? WHERE owner_id = ? AND batch_id = ?",
                ("b" * 64, "owner-valid", batch_id),
            )
        connection.rollback()

        connection.execute(
            "UPDATE sync_point_batches SET status = 'processing' WHERE owner_id = ? AND batch_id = ?",
            ("owner-valid", batch_id),
        )
        with self.assertRaisesRegex(sqlite3.IntegrityError, "cannot be discarded"):
            connection.execute(
                "DELETE FROM sync_point_batches WHERE owner_id = ? AND batch_id = ?",
                ("owner-valid", batch_id),
            )
        connection.rollback()
        self.assertEqual(connection.execute("PRAGMA foreign_key_check").fetchall(), [])

    def test_v4_enforces_fences_restricts_and_immutable_import_evidence(self):
        connection, migrations, _ = self.populated_v3_database()
        self.addCleanup(connection.close)
        apply_migration(connection, migrations[3])

        with self.assertRaisesRegex(sqlite3.IntegrityError, "FOREIGN KEY"):
            connection.execute(
                "DELETE FROM hikes WHERE owner_id = 'owner-valid' AND client_hike_id = ?",
                (HIKE_UUID,),
            )
        connection.rollback()

        create_id = f"{HIKE_UUID}:hike:create"
        connection.execute(
            """
            UPDATE sync_outbox SET status = 'processing', attempt_count = attempt_count + 1,
              lease_token = 'lease-1', lease_expires_at = '2026-01-01T02:00:00.000Z',
              updated_at = ?
            WHERE owner_id = 'owner-valid' AND id = ?
            """,
            (NOW, create_id),
        )
        with self.assertRaisesRegex(sqlite3.IntegrityError, "cannot be discarded"):
            connection.execute(
                "DELETE FROM sync_outbox WHERE owner_id = 'owner-valid' AND id = ?",
                (create_id,),
            )
        connection.rollback()

        with self.assertRaisesRegex(sqlite3.IntegrityError, "command identity is immutable"):
            connection.execute(
                "UPDATE sync_outbox SET payload_json = '{}' WHERE owner_id = ? AND id = ?",
                ("owner-valid", create_id),
            )
        connection.rollback()

        source_hash = "a" * 64
        connection.execute(
            """
            INSERT INTO legacy_sync_queue_imports (
              source_key, source_hash, owner_id, source_raw, accepted_count,
              rejected_count, imported_at
            ) VALUES ('pathify_sync_queue', ?, NULL, '[bad]', 0, 1, ?)
            """,
            (source_hash, NOW),
        )
        connection.execute(
            """
            INSERT INTO legacy_sync_queue_import_evidence (
              source_key, source_hash, entry_index, reason, raw_entry
            ) VALUES ('pathify_sync_queue', ?, 0, 'invalid_entry', 'bad')
            """,
            (source_hash,),
        )
        with self.assertRaisesRegex(sqlite3.IntegrityError, "receipts are immutable"):
            connection.execute(
                "UPDATE legacy_sync_queue_imports SET source_raw = 'changed' WHERE source_key = 'pathify_sync_queue'"
            )
        connection.rollback()

        columns = [
            row[2]
            for row in connection.execute(
                "PRAGMA index_info('sync_outbox_status_created_at_idx')"
            )
        ]
        self.assertEqual(
            columns,
            ["owner_id", "status", "priority", "next_attempt_at", "created_at"],
        )

    def test_invalid_active_pointer_is_quarantined_not_claimed(self):
        connection, migrations = database_at_v2()
        self.addCleanup(connection.close)

        insert_hike_graph(connection, "hike-invalid", "\u00a0owner-invalid")
        raw_session = json.dumps({
            "hikeId": "hike-invalid",
            "deviceSessionId": "device-invalid",
            "segmentId": "segment-invalid",
            "nextSequence": 1,
        })
        connection.execute(
            "INSERT INTO local_database_metadata (key, value, updated_at) VALUES (?, ?, ?)",
            (ACTIVE_SESSION_KEY, raw_session, NOW),
        )
        connection.commit()

        apply_migration(connection, migrations[2])

        self.assertEqual(connection.execute(
            "SELECT value FROM local_database_metadata WHERE key = ?",
            (f"{ACTIVE_SESSION_KEY}:{QUARANTINED_OWNER}",),
        ).fetchone(), (raw_session,))
        self.assertIsNone(connection.execute(
            "SELECT 1 FROM local_database_metadata WHERE key = ?",
            (ACTIVE_SESSION_KEY,),
        ).fetchone())

    def test_v3_enforces_owner_constraints_triggers_and_owner_first_indexes(self):
        connection, migrations = database_at_v2()
        self.addCleanup(connection.close)
        insert_hike_graph(connection, "hike-valid", "owner-valid")
        connection.commit()
        apply_migration(connection, migrations[2])

        with self.assertRaisesRegex(sqlite3.IntegrityError, "FOREIGN KEY"):
            connection.execute(
                """
                INSERT INTO observed_points (
                  owner_id, hike_id, device_session_id, sequence, segment_id,
                  latitude, longitude, observed_at, received_at
                ) VALUES ('owner-other', 'hike-valid', 'device-cross', 1, 'segment-cross',
                          51.5, -0.1, ?, ?)
                """,
                (NOW, NOW),
            )
        connection.rollback()

        with self.assertRaisesRegex(sqlite3.IntegrityError, "owner_id is immutable"):
            connection.execute(
                "UPDATE hikes SET owner_id = 'owner-other' WHERE client_hike_id = 'hike-valid'"
            )
        connection.rollback()

        with self.assertRaises(sqlite3.IntegrityError):
            insert_hike(connection, "hike-whitespace", "owner\u2029")
        connection.rollback()

        expected_indexes = {
            "hikes_lifecycle_started_at_idx": ["owner_id", "lifecycle", "started_at"],
            "observed_points_hike_sequence_idx": ["owner_id", "hike_id", "sequence"],
            "segment_events_hike_occurred_at_idx": ["owner_id", "hike_id", "occurred_at"],
            "hike_summaries_owner_hike_idx": ["owner_id", "hike_id"],
            "sync_outbox_status_created_at_idx": ["owner_id", "status", "created_at"],
        }
        for index_name, expected_columns in expected_indexes.items():
            columns = [
                row[2]
                for row in connection.execute(f"PRAGMA index_info('{index_name}')")
            ]
            self.assertEqual(columns, expected_columns, index_name)

        self.assertEqual(connection.execute("PRAGMA foreign_key_check").fetchall(), [])


if __name__ == "__main__":
    unittest.main()
