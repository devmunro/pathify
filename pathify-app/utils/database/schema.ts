import type { SqlMigration } from "./migrations";

export const LOCAL_DATABASE_NAME = "pathify-local.db";

/**
 * Migrations are append-only. Tables introduced by PATH-014 use the canonical
 * v1 naming and preserve raw observations separately from hike summaries.
 */
export const LOCAL_DATABASE_MIGRATIONS: readonly SqlMigration[] = [
  {
    version: 1,
    name: "initialize-local-database",
    sql: `
      CREATE TABLE IF NOT EXISTS local_database_metadata (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS local_database_metadata_updated_at_idx
        ON local_database_metadata (updated_at);
    `,
  },
  {
    version: 2,
    name: "create-recorder-tables",
    sql: `
      CREATE TABLE IF NOT EXISTS hikes (
        client_hike_id TEXT PRIMARY KEY NOT NULL,
        server_hike_id TEXT UNIQUE,
        owner_id TEXT,
        route_id TEXT,
        lifecycle TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        notes TEXT,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        latest_sequence INTEGER NOT NULL DEFAULT -1,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (lifecycle IN ('draft', 'preparing', 'recording', 'paused', 'interrupted', 'completed_local', 'sync_pending', 'synced', 'start_failed', 'discarded', 'deleted'))
      );

      CREATE TABLE IF NOT EXISTS observed_points (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        hike_id TEXT NOT NULL REFERENCES hikes(client_hike_id),
        device_session_id TEXT NOT NULL,
        sequence INTEGER NOT NULL,
        segment_id TEXT NOT NULL,
        latitude REAL NOT NULL,
        longitude REAL NOT NULL,
        altitude_m REAL,
        observed_at TEXT NOT NULL,
        received_at TEXT NOT NULL,
        horizontal_accuracy_m REAL,
        vertical_accuracy_m REAL,
        speed_m_s REAL,
        heading_degrees REAL,
        accepted INTEGER,
        rejection_reason TEXT,
        processing_version TEXT,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        UNIQUE (hike_id, device_session_id, sequence)
      );

      CREATE TABLE IF NOT EXISTS segment_events (
        id TEXT PRIMARY KEY NOT NULL,
        hike_id TEXT NOT NULL REFERENCES hikes(client_hike_id),
        segment_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        lifecycle_from TEXT,
        lifecycle_to TEXT NOT NULL,
        occurred_at TEXT NOT NULL,
        recorded_at TEXT NOT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        CHECK (event_type IN ('recording_started', 'paused', 'resumed', 'completed', 'interrupted'))
      );

      CREATE TABLE IF NOT EXISTS hike_summaries (
        hike_id TEXT PRIMARY KEY NOT NULL REFERENCES hikes(client_hike_id),
        distance_m REAL NOT NULL DEFAULT 0,
        elapsed_time_s INTEGER NOT NULL DEFAULT 0,
        moving_time_s INTEGER NOT NULL DEFAULT 0,
        paused_time_s INTEGER NOT NULL DEFAULT 0,
        elevation_gain_m REAL NOT NULL DEFAULT 0,
        elevation_loss_m REAL NOT NULL DEFAULT 0,
        highest_altitude_m REAL,
        lowest_altitude_m REAL,
        point_count INTEGER NOT NULL DEFAULT 0,
        metric_state TEXT NOT NULL DEFAULT 'provisional',
        metric_version_json TEXT,
        updated_at TEXT NOT NULL,
        CHECK (metric_state IN ('provisional', 'canonical'))
      );

      CREATE TABLE IF NOT EXISTS sync_outbox (
        id TEXT PRIMARY KEY NOT NULL,
        hike_id TEXT NOT NULL REFERENCES hikes(client_hike_id),
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        operation TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        attempt_count INTEGER NOT NULL DEFAULT 0,
        next_attempt_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (status IN ('pending', 'processing', 'failed')),
        UNIQUE (entity_type, entity_id, operation)
      );

      CREATE INDEX IF NOT EXISTS hikes_lifecycle_started_at_idx
        ON hikes (lifecycle, started_at DESC);
      CREATE INDEX IF NOT EXISTS observed_points_hike_sequence_idx
        ON observed_points (hike_id, sequence);
      CREATE INDEX IF NOT EXISTS segment_events_hike_occurred_at_idx
        ON segment_events (hike_id, occurred_at);
      CREATE INDEX IF NOT EXISTS sync_outbox_status_created_at_idx
        ON sync_outbox (status, created_at);
    `,
  },
];
