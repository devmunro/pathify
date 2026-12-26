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
  {
    version: 3,
    name: "namespace-local-recorder-data-by-account",
    sql: `
      CREATE TABLE hikes_owner_v3 (
        client_hike_id TEXT PRIMARY KEY NOT NULL,
        server_hike_id TEXT UNIQUE,
        owner_id TEXT NOT NULL,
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
        UNIQUE (owner_id, client_hike_id),
        CHECK (
          owner_id = '__pathify_quarantined_legacy__'
          OR (
            typeof(owner_id) = 'text'
            AND length(owner_id) BETWEEN 1 AND 512
            AND unicode(substr(owner_id, 1, 1)) NOT IN (
              9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
              8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
            )
            AND unicode(substr(owner_id, -1, 1)) NOT IN (
              9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
              8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
            )
            AND substr(owner_id, 1, 10) <> '__pathify_'
          )
        ),
        CHECK (lifecycle IN ('draft', 'preparing', 'recording', 'paused', 'interrupted', 'completed_local', 'sync_pending', 'synced', 'start_failed', 'discarded', 'deleted'))
      );

      CREATE TABLE observed_points_owner_v3 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id TEXT NOT NULL,
        hike_id TEXT NOT NULL,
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
        FOREIGN KEY (owner_id, hike_id)
          REFERENCES hikes_owner_v3(owner_id, client_hike_id) ON DELETE CASCADE,
        UNIQUE (owner_id, hike_id, device_session_id, sequence),
        CHECK (
          owner_id = '__pathify_quarantined_legacy__'
          OR (
            typeof(owner_id) = 'text'
            AND length(owner_id) BETWEEN 1 AND 512
            AND unicode(substr(owner_id, 1, 1)) NOT IN (
              9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
              8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
            )
            AND unicode(substr(owner_id, -1, 1)) NOT IN (
              9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
              8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
            )
            AND substr(owner_id, 1, 10) <> '__pathify_'
          )
        )
      );

      CREATE TABLE segment_events_owner_v3 (
        id TEXT PRIMARY KEY NOT NULL,
        owner_id TEXT NOT NULL,
        hike_id TEXT NOT NULL,
        segment_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        lifecycle_from TEXT,
        lifecycle_to TEXT NOT NULL,
        occurred_at TEXT NOT NULL,
        recorded_at TEXT NOT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        FOREIGN KEY (owner_id, hike_id)
          REFERENCES hikes_owner_v3(owner_id, client_hike_id) ON DELETE CASCADE,
        CHECK (
          owner_id = '__pathify_quarantined_legacy__'
          OR (
            typeof(owner_id) = 'text'
            AND length(owner_id) BETWEEN 1 AND 512
            AND unicode(substr(owner_id, 1, 1)) NOT IN (
              9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
              8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
            )
            AND unicode(substr(owner_id, -1, 1)) NOT IN (
              9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
              8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
            )
            AND substr(owner_id, 1, 10) <> '__pathify_'
          )
        ),
        CHECK (event_type IN ('recording_started', 'paused', 'resumed', 'completed', 'interrupted'))
      );

      CREATE TABLE hike_summaries_owner_v3 (
        owner_id TEXT NOT NULL,
        hike_id TEXT PRIMARY KEY NOT NULL,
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
        FOREIGN KEY (owner_id, hike_id)
          REFERENCES hikes_owner_v3(owner_id, client_hike_id) ON DELETE CASCADE,
        CHECK (
          owner_id = '__pathify_quarantined_legacy__'
          OR (
            typeof(owner_id) = 'text'
            AND length(owner_id) BETWEEN 1 AND 512
            AND unicode(substr(owner_id, 1, 1)) NOT IN (
              9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
              8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
            )
            AND unicode(substr(owner_id, -1, 1)) NOT IN (
              9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
              8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
            )
            AND substr(owner_id, 1, 10) <> '__pathify_'
          )
        ),
        CHECK (metric_state IN ('provisional', 'canonical'))
      );

      CREATE TABLE sync_outbox_owner_v3 (
        id TEXT PRIMARY KEY NOT NULL,
        owner_id TEXT NOT NULL,
        hike_id TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        operation TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        attempt_count INTEGER NOT NULL DEFAULT 0,
        next_attempt_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (owner_id, hike_id)
          REFERENCES hikes_owner_v3(owner_id, client_hike_id) ON DELETE CASCADE,
        CHECK (
          owner_id = '__pathify_quarantined_legacy__'
          OR (
            typeof(owner_id) = 'text'
            AND length(owner_id) BETWEEN 1 AND 512
            AND unicode(substr(owner_id, 1, 1)) NOT IN (
              9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
              8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
            )
            AND unicode(substr(owner_id, -1, 1)) NOT IN (
              9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
              8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
            )
            AND substr(owner_id, 1, 10) <> '__pathify_'
          )
        ),
        CHECK (status IN ('pending', 'processing', 'failed')),
        UNIQUE (owner_id, entity_type, entity_id, operation)
      );

      INSERT INTO hikes_owner_v3 (
        client_hike_id, server_hike_id, owner_id, route_id, lifecycle, title, notes,
        started_at, finished_at, latest_sequence, metadata_json, created_at, updated_at
      )
      SELECT
        client_hike_id,
        server_hike_id,
        CASE
          WHEN typeof(owner_id) = 'text'
            AND length(owner_id) BETWEEN 1 AND 512
            AND unicode(substr(owner_id, 1, 1)) NOT IN (
              9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
              8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
            )
            AND unicode(substr(owner_id, -1, 1)) NOT IN (
              9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
              8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
            )
            AND substr(owner_id, 1, 10) <> '__pathify_'
          THEN owner_id
          ELSE '__pathify_quarantined_legacy__'
        END,
        route_id,
        lifecycle,
        title,
        notes,
        started_at,
        finished_at,
        latest_sequence,
        metadata_json,
        created_at,
        updated_at
      FROM hikes;

      INSERT INTO observed_points_owner_v3 (
        id, owner_id, hike_id, device_session_id, sequence, segment_id, latitude, longitude,
        altitude_m, observed_at, received_at, horizontal_accuracy_m, vertical_accuracy_m,
        speed_m_s, heading_degrees, accepted, rejection_reason, processing_version, metadata_json
      )
      SELECT
        point.id,
        hike.owner_id,
        point.hike_id,
        point.device_session_id,
        point.sequence,
        point.segment_id,
        point.latitude,
        point.longitude,
        point.altitude_m,
        point.observed_at,
        point.received_at,
        point.horizontal_accuracy_m,
        point.vertical_accuracy_m,
        point.speed_m_s,
        point.heading_degrees,
        point.accepted,
        point.rejection_reason,
        point.processing_version,
        point.metadata_json
      FROM observed_points AS point
      INNER JOIN hikes_owner_v3 AS hike ON hike.client_hike_id = point.hike_id;

      INSERT INTO segment_events_owner_v3 (
        id, owner_id, hike_id, segment_id, event_type, lifecycle_from, lifecycle_to,
        occurred_at, recorded_at, metadata_json
      )
      SELECT
        event.id,
        hike.owner_id,
        event.hike_id,
        event.segment_id,
        event.event_type,
        event.lifecycle_from,
        event.lifecycle_to,
        event.occurred_at,
        event.recorded_at,
        event.metadata_json
      FROM segment_events AS event
      INNER JOIN hikes_owner_v3 AS hike ON hike.client_hike_id = event.hike_id;

      INSERT INTO hike_summaries_owner_v3 (
        owner_id, hike_id, distance_m, elapsed_time_s, moving_time_s, paused_time_s,
        elevation_gain_m, elevation_loss_m, highest_altitude_m, lowest_altitude_m,
        point_count, metric_state, metric_version_json, updated_at
      )
      SELECT
        hike.owner_id,
        summary.hike_id,
        summary.distance_m,
        summary.elapsed_time_s,
        summary.moving_time_s,
        summary.paused_time_s,
        summary.elevation_gain_m,
        summary.elevation_loss_m,
        summary.highest_altitude_m,
        summary.lowest_altitude_m,
        summary.point_count,
        summary.metric_state,
        summary.metric_version_json,
        summary.updated_at
      FROM hike_summaries AS summary
      INNER JOIN hikes_owner_v3 AS hike ON hike.client_hike_id = summary.hike_id;

      INSERT INTO sync_outbox_owner_v3 (
        id, owner_id, hike_id, entity_type, entity_id, operation, payload_json, status,
        attempt_count, next_attempt_at, created_at, updated_at
      )
      SELECT
        outbox.id,
        hike.owner_id,
        outbox.hike_id,
        outbox.entity_type,
        outbox.entity_id,
        outbox.operation,
        outbox.payload_json,
        outbox.status,
        outbox.attempt_count,
        outbox.next_attempt_at,
        outbox.created_at,
        outbox.updated_at
      FROM sync_outbox AS outbox
      INNER JOIN hikes_owner_v3 AS hike ON hike.client_hike_id = outbox.hike_id;

      DROP TABLE sync_outbox;
      DROP TABLE hike_summaries;
      DROP TABLE segment_events;
      DROP TABLE observed_points;
      DROP TABLE hikes;

      ALTER TABLE hikes_owner_v3 RENAME TO hikes;
      ALTER TABLE observed_points_owner_v3 RENAME TO observed_points;
      ALTER TABLE segment_events_owner_v3 RENAME TO segment_events;
      ALTER TABLE hike_summaries_owner_v3 RENAME TO hike_summaries;
      ALTER TABLE sync_outbox_owner_v3 RENAME TO sync_outbox;

      CREATE INDEX hikes_lifecycle_started_at_idx
        ON hikes (owner_id, lifecycle, started_at DESC);
      CREATE INDEX observed_points_hike_sequence_idx
        ON observed_points (owner_id, hike_id, sequence);
      CREATE INDEX segment_events_hike_occurred_at_idx
        ON segment_events (owner_id, hike_id, occurred_at);
      CREATE INDEX hike_summaries_owner_hike_idx
        ON hike_summaries (owner_id, hike_id);
      CREATE INDEX sync_outbox_status_created_at_idx
        ON sync_outbox (owner_id, status, created_at);

      CREATE TRIGGER hikes_owner_id_immutable
      BEFORE UPDATE OF owner_id ON hikes
      FOR EACH ROW WHEN NEW.owner_id IS NOT OLD.owner_id
      BEGIN
        SELECT RAISE(ABORT, 'hikes.owner_id is immutable');
      END;

      CREATE TRIGGER observed_points_owner_id_immutable
      BEFORE UPDATE OF owner_id ON observed_points
      FOR EACH ROW WHEN NEW.owner_id IS NOT OLD.owner_id
      BEGIN
        SELECT RAISE(ABORT, 'observed_points.owner_id is immutable');
      END;

      CREATE TRIGGER segment_events_owner_id_immutable
      BEFORE UPDATE OF owner_id ON segment_events
      FOR EACH ROW WHEN NEW.owner_id IS NOT OLD.owner_id
      BEGIN
        SELECT RAISE(ABORT, 'segment_events.owner_id is immutable');
      END;

      CREATE TRIGGER hike_summaries_owner_id_immutable
      BEFORE UPDATE OF owner_id ON hike_summaries
      FOR EACH ROW WHEN NEW.owner_id IS NOT OLD.owner_id
      BEGIN
        SELECT RAISE(ABORT, 'hike_summaries.owner_id is immutable');
      END;

      CREATE TRIGGER sync_outbox_owner_id_immutable
      BEFORE UPDATE OF owner_id ON sync_outbox
      FOR EACH ROW WHEN NEW.owner_id IS NOT OLD.owner_id
      BEGIN
        SELECT RAISE(ABORT, 'sync_outbox.owner_id is immutable');
      END;

      CREATE TEMP TABLE valid_active_recording_session_v3 (
        owner_id TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      INSERT INTO valid_active_recording_session_v3 (owner_id, value, updated_at)
      SELECT
        hike.owner_id,
        json_set(metadata.value, '$.ownerId', hike.owner_id),
        metadata.updated_at
      FROM local_database_metadata AS metadata
      INNER JOIN hikes AS hike
        ON hike.client_hike_id = json_extract(
          CASE WHEN json_valid(metadata.value) THEN metadata.value ELSE '{}' END,
          '$.hikeId'
        )
      WHERE metadata.key = 'active_recording_session'
        AND json_valid(metadata.value)
        AND json_type(metadata.value) = 'object'
        AND hike.owner_id <> '__pathify_quarantined_legacy__'
        AND hike.lifecycle IN ('preparing', 'recording', 'paused', 'interrupted')
        AND json_type(metadata.value, '$.hikeId') = 'text'
        AND length(json_extract(metadata.value, '$.hikeId')) BETWEEN 1 AND 128
        AND trim(json_extract(metadata.value, '$.hikeId')) = json_extract(metadata.value, '$.hikeId')
        AND json_type(metadata.value, '$.deviceSessionId') = 'text'
        AND length(trim(json_extract(metadata.value, '$.deviceSessionId'))) > 0
        AND json_type(metadata.value, '$.segmentId') = 'text'
        AND length(trim(json_extract(metadata.value, '$.segmentId'))) > 0
        AND json_type(metadata.value, '$.nextSequence') = 'integer'
        AND json_extract(metadata.value, '$.nextSequence') >= 0
        AND (
          json_type(metadata.value, '$.ownerId') IS NULL
          OR (
            json_type(metadata.value, '$.ownerId') = 'text'
            AND json_extract(metadata.value, '$.ownerId') = hike.owner_id
          )
        )
        AND (
          json_type(metadata.value, '$.pendingOperation') IS NULL
          OR (
            json_type(metadata.value, '$.pendingOperation') = 'object'
            AND json_type(metadata.value, '$.pendingOperation.id') = 'text'
            AND length(trim(json_extract(metadata.value, '$.pendingOperation.id'))) > 0
            AND json_type(metadata.value, '$.pendingOperation.eventId') = 'text'
            AND length(trim(json_extract(metadata.value, '$.pendingOperation.eventId'))) > 0
            AND json_type(metadata.value, '$.pendingOperation.requestedAt') = 'text'
            AND julianday(json_extract(metadata.value, '$.pendingOperation.requestedAt')) IS NOT NULL
            AND (
              json_extract(metadata.value, '$.pendingOperation.type') = 'start'
              OR (
                json_extract(metadata.value, '$.pendingOperation.type') = 'finish'
                AND json_extract(metadata.value, '$.pendingOperation.priorLifecycle')
                  IN ('recording', 'paused', 'interrupted')
              )
            )
          )
        );

      INSERT INTO local_database_metadata (key, value, updated_at)
      SELECT 'active_recording_session:' || owner_id, value, updated_at
      FROM valid_active_recording_session_v3
      WHERE 1
      ON CONFLICT(key) DO UPDATE SET
        value = excluded.value,
        updated_at = excluded.updated_at
      WHERE excluded.updated_at >= local_database_metadata.updated_at;

      INSERT INTO local_database_metadata (key, value, updated_at)
      SELECT
        'active_recording_session:__pathify_quarantined_legacy__',
        metadata.value,
        metadata.updated_at
      FROM local_database_metadata AS metadata
      WHERE metadata.key = 'active_recording_session'
        AND NOT EXISTS (SELECT 1 FROM valid_active_recording_session_v3)
      ON CONFLICT(key) DO UPDATE SET
        value = excluded.value,
        updated_at = excluded.updated_at
      WHERE excluded.updated_at >= local_database_metadata.updated_at;

      DELETE FROM local_database_metadata WHERE key = 'active_recording_session';
      DROP TABLE valid_active_recording_session_v3;
    `,
  },
  {
    version: 4,
    name: "replace-recorder-queue-with-typed-transactional-outbox",
    sql: `
      CREATE TABLE sync_outbox_v4 (
        owner_id TEXT NOT NULL,
        id TEXT NOT NULL,
        idempotency_key TEXT NOT NULL,
        hike_id TEXT,
        command_kind TEXT NOT NULL,
        payload_version INTEGER NOT NULL,
        payload_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        attempt_count INTEGER NOT NULL DEFAULT 0,
        next_attempt_at TEXT,
        lease_token TEXT,
        lease_expires_at TEXT,
        last_error TEXT,
        depends_on_id TEXT,
        priority INTEGER NOT NULL DEFAULT 100,
        sequence_number INTEGER,
        completed_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (owner_id, id),
        UNIQUE (owner_id, idempotency_key),
        FOREIGN KEY (owner_id, hike_id)
          REFERENCES hikes(owner_id, client_hike_id) ON DELETE RESTRICT,
        CHECK (
          typeof(owner_id) = 'text'
          AND length(owner_id) BETWEEN 1 AND 512
          AND unicode(substr(owner_id, 1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
          AND unicode(substr(owner_id, -1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
          AND substr(owner_id, 1, 10) <> '__pathify_'
        ),
        CHECK (
          length(id) BETWEEN 1 AND 512
          AND unicode(substr(id, 1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
          AND unicode(substr(id, -1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
        ),
        CHECK (
          length(idempotency_key) BETWEEN 1 AND 1024
          AND unicode(substr(idempotency_key, 1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
          AND unicode(substr(idempotency_key, -1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
        ),
        CHECK (
          hike_id IS NULL OR (
            length(hike_id) BETWEEN 1 AND 512
            AND unicode(substr(hike_id, 1, 1)) NOT IN (
              9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
              8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
            )
            AND unicode(substr(hike_id, -1, 1)) NOT IN (
              9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
              8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
            )
          )
        ),
        CHECK (command_kind IN (
          'recorder_hike_create', 'recorder_hike_update', 'recorder_point_create',
          'recorder_segment_event_create', 'recorder_summary_update', 'api_mutation'
        )),
        CHECK (payload_version = 1),
        CHECK (
          json_valid(payload_json)
          AND json_type(CASE WHEN json_valid(payload_json) THEN payload_json ELSE '{}' END) = 'object'
        ),
        CHECK (
          strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL
          AND created_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at)
        ),
        CHECK (
          strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) IS NOT NULL
          AND updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', updated_at)
        ),
        CHECK (
          next_attempt_at IS NULL OR (
            strftime('%Y-%m-%dT%H:%M:%fZ', next_attempt_at) IS NOT NULL
            AND next_attempt_at = strftime('%Y-%m-%dT%H:%M:%fZ', next_attempt_at)
          )
        ),
        CHECK (
          lease_expires_at IS NULL OR (
            strftime('%Y-%m-%dT%H:%M:%fZ', lease_expires_at) IS NOT NULL
            AND lease_expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', lease_expires_at)
          )
        ),
        CHECK (
          completed_at IS NULL OR (
            strftime('%Y-%m-%dT%H:%M:%fZ', completed_at) IS NOT NULL
            AND completed_at = strftime('%Y-%m-%dT%H:%M:%fZ', completed_at)
          )
        ),
        CHECK (status IN ('pending', 'processing', 'succeeded', 'failed')),
        CHECK (attempt_count >= 0),
        CHECK (priority >= 0),
        CHECK (sequence_number IS NULL OR sequence_number >= 0),
        CHECK (
          (status = 'processing' AND lease_token IS NOT NULL AND lease_expires_at IS NOT NULL)
          OR (status <> 'processing' AND lease_token IS NULL AND lease_expires_at IS NULL)
        ),
        CHECK (
          (status = 'succeeded' AND completed_at IS NOT NULL)
          OR (status <> 'succeeded' AND completed_at IS NULL)
        ),
        CHECK (
          (command_kind = 'api_mutation' AND hike_id IS NULL AND depends_on_id IS NULL)
          OR (command_kind <> 'api_mutation' AND hike_id IS NOT NULL)
        ),
        CHECK (depends_on_id IS NULL OR depends_on_id <> id)
      );

      CREATE TABLE IF NOT EXISTS sync_outbox_quarantine (
        owner_id TEXT NOT NULL,
        source_id TEXT NOT NULL,
        raw_record_json TEXT NOT NULL,
        reason TEXT NOT NULL,
        quarantined_at TEXT NOT NULL,
        PRIMARY KEY (owner_id, source_id),
        CHECK (json_valid(raw_record_json) AND json_type(raw_record_json) = 'object')
      );

      CREATE TABLE legacy_sync_queue_imports (
        source_key TEXT NOT NULL,
        source_hash TEXT NOT NULL,
        owner_id TEXT,
        source_raw TEXT NOT NULL,
        accepted_count INTEGER NOT NULL,
        rejected_count INTEGER NOT NULL,
        imported_at TEXT NOT NULL,
        PRIMARY KEY (source_key, source_hash),
        CHECK (
          length(source_key) BETWEEN 1 AND 2048
          AND unicode(substr(source_key, 1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
          AND unicode(substr(source_key, -1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
        ),
        CHECK (length(source_hash) = 64 AND source_hash NOT GLOB '*[^0-9a-f]*'),
        CHECK (
          owner_id IS NULL OR (
            typeof(owner_id) = 'text'
            AND length(owner_id) BETWEEN 1 AND 512
            AND unicode(substr(owner_id, 1, 1)) NOT IN (
              9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
              8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
            )
            AND unicode(substr(owner_id, -1, 1)) NOT IN (
              9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
              8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
            )
            AND substr(owner_id, 1, 10) <> '__pathify_'
          )
        ),
        CHECK (typeof(source_raw) = 'text'),
        CHECK (accepted_count >= 0 AND rejected_count >= 0),
        CHECK (
          strftime('%Y-%m-%dT%H:%M:%fZ', imported_at) IS NOT NULL
          AND imported_at = strftime('%Y-%m-%dT%H:%M:%fZ', imported_at)
        )
      );

      CREATE TABLE legacy_sync_queue_import_evidence (
        source_key TEXT NOT NULL,
        source_hash TEXT NOT NULL,
        entry_index INTEGER NOT NULL,
        reason TEXT NOT NULL,
        raw_entry TEXT NOT NULL,
        PRIMARY KEY (source_key, source_hash, entry_index),
        FOREIGN KEY (source_key, source_hash)
          REFERENCES legacy_sync_queue_imports(source_key, source_hash) ON DELETE RESTRICT,
        CHECK (entry_index >= 0),
        CHECK (length(reason) BETWEEN 1 AND 1024),
        CHECK (typeof(raw_entry) = 'text')
      );

      CREATE TEMP TABLE sync_outbox_v4_candidates AS
      SELECT
        legacy.*,
        CASE
          WHEN entity_type = 'hike' AND operation = 'create' THEN 'recorder_hike_create'
          WHEN entity_type = 'hike' AND operation = 'update' THEN 'recorder_hike_update'
          WHEN entity_type = 'point' AND operation = 'create' THEN 'recorder_point_create'
          WHEN entity_type = 'segment_event' AND operation = 'create' THEN 'recorder_segment_event_create'
          WHEN entity_type = 'summary' AND operation = 'update' THEN 'recorder_summary_update'
          ELSE NULL
        END AS mapped_kind,
        CASE WHEN json_valid(payload_json) THEN payload_json ELSE '{}' END AS safe_payload_json,
        (SELECT hike.title FROM hikes AS hike
          WHERE hike.owner_id = legacy.owner_id AND hike.client_hike_id = legacy.hike_id) AS hike_title,
        (SELECT hike.notes FROM hikes AS hike
          WHERE hike.owner_id = legacy.owner_id AND hike.client_hike_id = legacy.hike_id) AS hike_notes,
        (SELECT hike.started_at FROM hikes AS hike
          WHERE hike.owner_id = legacy.owner_id AND hike.client_hike_id = legacy.hike_id) AS hike_started_at,
        (SELECT hike.route_id FROM hikes AS hike
          WHERE hike.owner_id = legacy.owner_id AND hike.client_hike_id = legacy.hike_id) AS hike_route_id,
        (SELECT hike.finished_at FROM hikes AS hike
          WHERE hike.owner_id = legacy.owner_id AND hike.client_hike_id = legacy.hike_id) AS hike_finished_at,
        (SELECT hike.latest_sequence FROM hikes AS hike
          WHERE hike.owner_id = legacy.owner_id AND hike.client_hike_id = legacy.hike_id) AS hike_latest_sequence,
        (SELECT json_extract(event.metadata_json, '$.operation_id')
          FROM segment_events AS event
          WHERE event.owner_id = legacy.owner_id
            AND event.hike_id = legacy.hike_id
            AND event.event_type = 'completed'
            AND json_valid(event.metadata_json)
            AND json_type(
              CASE WHEN json_valid(event.metadata_json) THEN event.metadata_json ELSE '{}' END,
              '$.operation_id'
            ) = 'text'
          ORDER BY event.occurred_at DESC, event.id DESC
          LIMIT 1) AS completed_operation_id,
        CASE WHEN
          length(id) BETWEEN 1 AND 512
          AND unicode(substr(id, 1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
          AND unicode(substr(id, -1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
          AND length(hike_id) BETWEEN 1 AND 512
          AND unicode(substr(hike_id, 1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
          AND unicode(substr(hike_id, -1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
          AND length(hike_id) = 36
          AND substr(hike_id, 9, 1) = '-'
          AND substr(hike_id, 14, 1) = '-'
          AND substr(hike_id, 19, 1) = '-'
          AND substr(hike_id, 24, 1) = '-'
          AND replace(lower(hike_id), '-', '') NOT GLOB '*[^0-9a-f]*'
          AND substr(lower(hike_id), 15, 1) IN ('1', '2', '3', '4', '5', '6', '7', '8')
          AND substr(lower(hike_id), 20, 1) IN ('8', '9', 'a', 'b')
          AND length(entity_id) BETWEEN 1 AND 2048
          AND unicode(substr(entity_id, 1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
          AND unicode(substr(entity_id, -1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
          AND (
            entity_type NOT IN ('hike', 'summary')
            OR entity_id = hike_id
          )
        THEN 1 ELSE 0 END AS identity_is_valid,
        CASE WHEN
          julianday(created_at) IS NOT NULL
          AND (
            upper(substr(created_at, -1, 1)) = 'Z'
            OR (
              substr(created_at, -6, 1) IN ('+', '-')
              AND substr(created_at, -3, 1) = ':'
            )
          )
          AND strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL
          AND julianday(updated_at) IS NOT NULL
          AND (
            upper(substr(updated_at, -1, 1)) = 'Z'
            OR (
              substr(updated_at, -6, 1) IN ('+', '-')
              AND substr(updated_at, -3, 1) = ':'
            )
          )
          AND strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) IS NOT NULL
          AND (
            next_attempt_at IS NULL
            OR (
              julianday(next_attempt_at) IS NOT NULL
              AND (
                upper(substr(next_attempt_at, -1, 1)) = 'Z'
                OR (
                  substr(next_attempt_at, -6, 1) IN ('+', '-')
                  AND substr(next_attempt_at, -3, 1) = ':'
                )
              )
              AND strftime('%Y-%m-%dT%H:%M:%fZ', next_attempt_at) IS NOT NULL
            )
          )
        THEN 1 ELSE 0 END AS timestamps_are_valid
      FROM sync_outbox AS legacy;

      ALTER TABLE sync_outbox_v4_candidates ADD COLUMN projected_hike_title TEXT;
      UPDATE sync_outbox_v4_candidates
      SET projected_hike_title = CASE
        WHEN length(trim(
          coalesce(hike_title, ''),
          char(9) || char(10) || char(11) || char(12) || char(13) || char(32)
          || char(160) || char(5760) || char(8192) || char(8193) || char(8194)
          || char(8195) || char(8196) || char(8197) || char(8198) || char(8199)
          || char(8200) || char(8201) || char(8202) || char(8232) || char(8233)
          || char(8239) || char(8287) || char(12288) || char(65279)
        )) > 0 THEN hike_title
        ELSE 'Recorded hike'
      END;

      ALTER TABLE sync_outbox_v4_candidates ADD COLUMN domain_is_valid INTEGER NOT NULL DEFAULT 0;
      UPDATE sync_outbox_v4_candidates AS candidate
      SET domain_is_valid = CASE
        WHEN candidate.mapped_kind = 'recorder_hike_create' THEN CASE WHEN
          length(candidate.hike_id) = 36
          AND substr(candidate.hike_id, 9, 1) = '-'
          AND substr(candidate.hike_id, 14, 1) = '-'
          AND substr(candidate.hike_id, 19, 1) = '-'
          AND substr(candidate.hike_id, 24, 1) = '-'
          AND replace(lower(candidate.hike_id), '-', '') NOT GLOB '*[^0-9a-f]*'
          AND substr(lower(candidate.hike_id), 15, 1) IN ('1', '2', '3', '4', '5', '6', '7', '8')
          AND substr(lower(candidate.hike_id), 20, 1) IN ('8', '9', 'a', 'b')
          AND length(candidate.projected_hike_title) BETWEEN 1 AND 120
          AND length(coalesce(candidate.hike_notes, '')) <= 5000
          AND julianday(candidate.hike_started_at) IS NOT NULL
          AND (
            upper(substr(candidate.hike_started_at, -1, 1)) = 'Z'
            OR (
              substr(candidate.hike_started_at, -6, 1) IN ('+', '-')
              AND substr(candidate.hike_started_at, -3, 1) = ':'
            )
          )
          AND (
            candidate.hike_route_id IS NULL
            OR (
              length(candidate.hike_route_id) BETWEEN 1 AND 128
              AND unicode(substr(candidate.hike_route_id, 1, 1)) NOT IN (
                9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
                8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
              )
              AND unicode(substr(candidate.hike_route_id, -1, 1)) NOT IN (
                9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
                8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
              )
            )
          )
          AND NOT EXISTS (
            SELECT 1 FROM json_each(candidate.safe_payload_json)
            WHERE key NOT IN (
              'owner_id', 'ownerId', 'client_hike_id', 'hike_id', 'hikeId',
              'title', 'description', 'start_time', 'route_id', 'route_version',
              'lifecycle', 'notes', 'finished_at'
            )
          )
          AND (
            json_type(candidate.safe_payload_json, '$.title') IS NULL
            OR (
              json_type(candidate.safe_payload_json, '$.title') = 'text'
              AND json_extract(candidate.safe_payload_json, '$.title') = candidate.projected_hike_title
            )
          )
          AND (
            json_type(candidate.safe_payload_json, '$.description') IS NULL
            OR (
              json_type(candidate.safe_payload_json, '$.description') = 'text'
              AND json_extract(candidate.safe_payload_json, '$.description') = coalesce(candidate.hike_notes, '')
            )
          )
          AND (
            json_type(candidate.safe_payload_json, '$.start_time') IS NULL
            OR (
              json_type(candidate.safe_payload_json, '$.start_time') = 'text'
              AND json_extract(candidate.safe_payload_json, '$.start_time') = candidate.hike_started_at
            )
          )
          AND (
            json_type(candidate.safe_payload_json, '$.route_id') IS NULL
            OR (
              candidate.hike_route_id IS NULL
              AND json_type(candidate.safe_payload_json, '$.route_id') = 'null'
            )
            OR (
              candidate.hike_route_id IS NOT NULL
              AND json_type(candidate.safe_payload_json, '$.route_id') = 'text'
              AND json_extract(candidate.safe_payload_json, '$.route_id') = candidate.hike_route_id
            )
          )
          AND json_type(candidate.safe_payload_json, '$.route_version') IS NULL
        THEN 1 ELSE 0 END
        WHEN candidate.mapped_kind = 'recorder_hike_update' THEN CASE WHEN
          length(candidate.hike_id) = 36
          AND substr(candidate.hike_id, 9, 1) = '-'
          AND substr(candidate.hike_id, 14, 1) = '-'
          AND substr(candidate.hike_id, 19, 1) = '-'
          AND substr(candidate.hike_id, 24, 1) = '-'
          AND replace(lower(candidate.hike_id), '-', '') NOT GLOB '*[^0-9a-f]*'
          AND substr(lower(candidate.hike_id), 15, 1) IN ('1', '2', '3', '4', '5', '6', '7', '8')
          AND substr(lower(candidate.hike_id), 20, 1) IN ('8', '9', 'a', 'b')
          AND length(candidate.completed_operation_id) = 36
          AND substr(candidate.completed_operation_id, 9, 1) = '-'
          AND substr(candidate.completed_operation_id, 14, 1) = '-'
          AND substr(candidate.completed_operation_id, 19, 1) = '-'
          AND substr(candidate.completed_operation_id, 24, 1) = '-'
          AND replace(lower(candidate.completed_operation_id), '-', '') NOT GLOB '*[^0-9a-f]*'
          AND substr(lower(candidate.completed_operation_id), 15, 1) IN ('1', '2', '3', '4', '5', '6', '7', '8')
          AND substr(lower(candidate.completed_operation_id), 20, 1) IN ('8', '9', 'a', 'b')
          AND julianday(candidate.hike_finished_at) IS NOT NULL
          AND (
            upper(substr(candidate.hike_finished_at, -1, 1)) = 'Z'
            OR (
              substr(candidate.hike_finished_at, -6, 1) IN ('+', '-')
              AND substr(candidate.hike_finished_at, -3, 1) = ':'
            )
          )
          AND candidate.hike_latest_sequence >= -1
          AND NOT EXISTS (
            SELECT 1 FROM json_each(candidate.safe_payload_json)
            WHERE key NOT IN (
              'owner_id', 'ownerId', 'client_hike_id', 'hike_id', 'hikeId',
              'finalization_id', 'finalization_version', 'expected_hike_version',
              'end_time', 'final_sequence', 'lifecycle', 'finished_at'
            )
          )
          AND (
            json_type(candidate.safe_payload_json, '$.finalization_id') IS NULL
            OR (
              json_type(candidate.safe_payload_json, '$.finalization_id') = 'text'
              AND json_extract(candidate.safe_payload_json, '$.finalization_id') = candidate.completed_operation_id
            )
          )
          AND (
            json_type(candidate.safe_payload_json, '$.finalization_version') IS NULL
            OR json_extract(candidate.safe_payload_json, '$.finalization_version') = 1
          )
          AND (
            json_type(candidate.safe_payload_json, '$.expected_hike_version') IS NULL
            OR json_extract(candidate.safe_payload_json, '$.expected_hike_version') = 1
          )
          AND (
            json_type(candidate.safe_payload_json, '$.end_time') IS NULL
            OR (
              json_type(candidate.safe_payload_json, '$.end_time') = 'text'
              AND json_extract(candidate.safe_payload_json, '$.end_time') = candidate.hike_finished_at
            )
          )
          AND (
            json_type(candidate.safe_payload_json, '$.final_sequence') IS NULL
            OR (
              candidate.hike_latest_sequence < 0
              AND json_type(candidate.safe_payload_json, '$.final_sequence') = 'null'
            )
            OR (
              candidate.hike_latest_sequence >= 0
              AND json_type(candidate.safe_payload_json, '$.final_sequence') = 'integer'
              AND json_extract(candidate.safe_payload_json, '$.final_sequence') = candidate.hike_latest_sequence
            )
          )
        THEN 1 ELSE 0 END
        ELSE 1
      END;

      INSERT INTO sync_outbox_v4 (
        owner_id, id, idempotency_key, hike_id, command_kind, payload_version,
        payload_json, status, attempt_count, next_attempt_at, lease_token,
        lease_expires_at, last_error, depends_on_id, priority, sequence_number,
        completed_at, created_at, updated_at
      )
      SELECT
        candidate.owner_id,
        candidate.id,
        candidate.id,
        candidate.hike_id,
        candidate.mapped_kind,
        1,
        json_object(
          'version', 1,
          'kind', candidate.mapped_kind,
          'ownerId', candidate.owner_id,
          'hikeId', candidate.hike_id,
          'body', json(
            CASE candidate.mapped_kind
              WHEN 'recorder_hike_create' THEN json_set(
                json_remove(candidate.safe_payload_json, '$.lifecycle', '$.notes', '$.finished_at'),
                '$.owner_id', candidate.owner_id,
                '$.client_hike_id', candidate.hike_id,
                '$.title', candidate.projected_hike_title,
                '$.description', coalesce(candidate.hike_notes, ''),
                '$.start_time', candidate.hike_started_at,
                '$.route_id', candidate.hike_route_id,
                '$.route_version', NULL
              )
              WHEN 'recorder_hike_update' THEN json_set(
                json_remove(candidate.safe_payload_json, '$.lifecycle', '$.finished_at'),
                '$.owner_id', candidate.owner_id,
                '$.client_hike_id', candidate.hike_id,
                '$.finalization_id', candidate.completed_operation_id,
                '$.finalization_version', 1,
                '$.expected_hike_version', 1,
                '$.end_time', candidate.hike_finished_at,
                '$.final_sequence', CASE
                  WHEN candidate.hike_latest_sequence >= 0 THEN candidate.hike_latest_sequence
                  ELSE NULL
                END
              )
              WHEN 'recorder_summary_update' THEN json_set(
                candidate.safe_payload_json,
                '$.owner_id', candidate.owner_id,
                '$.hike_id', candidate.hike_id
              )
              ELSE json_set(
                candidate.safe_payload_json,
                '$.owner_id', candidate.owner_id,
                '$.hikeId', candidate.hike_id
              )
            END
          )
        ),
        CASE WHEN candidate.status = 'processing' THEN 'pending' ELSE candidate.status END,
        candidate.attempt_count,
        CASE WHEN candidate.next_attempt_at IS NULL THEN NULL
          ELSE strftime('%Y-%m-%dT%H:%M:%fZ', candidate.next_attempt_at)
        END,
        NULL,
        NULL,
        NULL,
        CASE
          WHEN candidate.mapped_kind <> 'recorder_hike_create' THEN (
            SELECT dependency.id
            FROM sync_outbox_v4_candidates AS dependency
            WHERE dependency.owner_id = candidate.owner_id
              AND dependency.hike_id = candidate.hike_id
              AND dependency.mapped_kind = 'recorder_hike_create'
            ORDER BY julianday(dependency.created_at) ASC, dependency.id ASC
            LIMIT 1
          )
          ELSE NULL
        END,
        CASE candidate.mapped_kind
          WHEN 'recorder_hike_create' THEN 0
          WHEN 'recorder_segment_event_create' THEN 100
          WHEN 'recorder_point_create' THEN 100
          WHEN 'recorder_summary_update' THEN 200
          WHEN 'recorder_hike_update' THEN 300
          ELSE 100
        END,
        CASE
          WHEN candidate.mapped_kind = 'recorder_point_create'
            AND json_type(candidate.safe_payload_json, '$.sequence') = 'integer'
            AND json_extract(candidate.safe_payload_json, '$.sequence') >= 0
          THEN json_extract(candidate.safe_payload_json, '$.sequence')
          ELSE NULL
        END,
        NULL,
        strftime('%Y-%m-%dT%H:%M:%fZ', candidate.created_at),
        strftime('%Y-%m-%dT%H:%M:%fZ', candidate.updated_at)
      FROM sync_outbox_v4_candidates AS candidate
      WHERE candidate.mapped_kind IS NOT NULL
        AND candidate.identity_is_valid = 1
        AND candidate.timestamps_are_valid = 1
        AND candidate.domain_is_valid = 1
        AND substr(candidate.owner_id, 1, 10) <> '__pathify_'
        AND json_valid(candidate.payload_json)
        AND json_type(candidate.safe_payload_json) = 'object'
        AND (
          json_type(candidate.safe_payload_json, '$.owner_id') IS NULL
          OR (
            json_type(candidate.safe_payload_json, '$.owner_id') = 'text'
            AND json_extract(candidate.safe_payload_json, '$.owner_id') = candidate.owner_id
          )
        )
        AND (
          json_type(candidate.safe_payload_json, '$.ownerId') IS NULL
          OR (
            json_type(candidate.safe_payload_json, '$.ownerId') = 'text'
            AND json_extract(candidate.safe_payload_json, '$.ownerId') = candidate.owner_id
          )
        )
        AND (
          json_type(candidate.safe_payload_json, '$.hike_id') IS NULL
          OR (
            json_type(candidate.safe_payload_json, '$.hike_id') = 'text'
            AND json_extract(candidate.safe_payload_json, '$.hike_id') = candidate.hike_id
          )
        )
        AND (
          json_type(candidate.safe_payload_json, '$.hikeId') IS NULL
          OR (
            json_type(candidate.safe_payload_json, '$.hikeId') = 'text'
            AND json_extract(candidate.safe_payload_json, '$.hikeId') = candidate.hike_id
          )
        )
        AND (
          json_type(candidate.safe_payload_json, '$.client_hike_id') IS NULL
          OR (
            json_type(candidate.safe_payload_json, '$.client_hike_id') = 'text'
            AND json_extract(candidate.safe_payload_json, '$.client_hike_id') = candidate.hike_id
          )
        );

      INSERT INTO sync_outbox_quarantine (
        owner_id, source_id, raw_record_json, reason, quarantined_at
      )
      SELECT
        candidate.owner_id,
        candidate.id,
        json_object(
          'id', candidate.id,
          'owner_id', candidate.owner_id,
          'hike_id', candidate.hike_id,
          'entity_type', candidate.entity_type,
          'entity_id', candidate.entity_id,
          'operation', candidate.operation,
          'payload_json', candidate.payload_json,
          'status', candidate.status,
          'attempt_count', candidate.attempt_count,
          'next_attempt_at', candidate.next_attempt_at,
          'created_at', candidate.created_at,
          'updated_at', candidate.updated_at
        ),
        CASE
          WHEN candidate.mapped_kind IS NULL THEN 'unsupported_legacy_command'
          WHEN candidate.identity_is_valid <> 1 THEN 'invalid_legacy_identity'
          WHEN candidate.timestamps_are_valid <> 1 THEN 'invalid_legacy_timestamp'
          WHEN candidate.domain_is_valid <> 1 THEN 'invalid_domain_contract'
          WHEN NOT json_valid(candidate.payload_json) THEN 'invalid_payload_json'
          WHEN json_type(candidate.safe_payload_json) <> 'object' THEN 'invalid_payload_shape'
          ELSE 'identity_mismatch'
        END,
        candidate.updated_at
      FROM sync_outbox_v4_candidates AS candidate
      WHERE NOT EXISTS (
        SELECT 1 FROM sync_outbox_v4 AS migrated
        WHERE migrated.owner_id = candidate.owner_id AND migrated.id = candidate.id
      );

      DROP TABLE sync_outbox;
      ALTER TABLE sync_outbox_v4 RENAME TO sync_outbox;
      DROP TABLE sync_outbox_v4_candidates;

      CREATE INDEX sync_outbox_status_created_at_idx
        ON sync_outbox (owner_id, status, priority, next_attempt_at, created_at);
      CREATE INDEX sync_outbox_hike_status_idx
        ON sync_outbox (owner_id, hike_id, status);
      CREATE INDEX sync_outbox_dependency_idx
        ON sync_outbox (owner_id, depends_on_id, status);
      CREATE INDEX sync_outbox_point_sequence_idx
        ON sync_outbox (owner_id, hike_id, command_kind, sequence_number);
      CREATE INDEX legacy_sync_queue_imports_owner_idx
        ON legacy_sync_queue_imports (owner_id, imported_at);

      CREATE TRIGGER sync_outbox_identity_immutable_v4
      BEFORE UPDATE OF owner_id, id, idempotency_key, hike_id, command_kind,
        payload_version, payload_json, depends_on_id, priority, sequence_number
      ON sync_outbox
      FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'sync_outbox command identity is immutable');
      END;

      CREATE TRIGGER sync_outbox_processing_delete_guard_v4
      BEFORE DELETE ON sync_outbox
      FOR EACH ROW WHEN OLD.status = 'processing'
      BEGIN
        SELECT RAISE(ABORT, 'processing sync_outbox commands cannot be discarded');
      END;

      CREATE TRIGGER sync_outbox_quarantine_immutable_v4
      BEFORE UPDATE ON sync_outbox_quarantine
      FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'sync_outbox quarantine is immutable');
      END;

      CREATE TRIGGER sync_outbox_quarantine_append_only_v4
      BEFORE DELETE ON sync_outbox_quarantine
      FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'sync_outbox quarantine is append-only');
      END;

      CREATE TRIGGER legacy_sync_queue_imports_immutable_v4
      BEFORE UPDATE ON legacy_sync_queue_imports
      FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'legacy sync queue import receipts are immutable');
      END;

      CREATE TRIGGER legacy_sync_queue_imports_append_only_v4
      BEFORE DELETE ON legacy_sync_queue_imports
      FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'legacy sync queue import receipts are append-only');
      END;

      CREATE TRIGGER legacy_sync_queue_import_evidence_immutable_v4
      BEFORE UPDATE ON legacy_sync_queue_import_evidence
      FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'legacy sync queue import evidence is immutable');
      END;

      CREATE TRIGGER legacy_sync_queue_import_evidence_append_only_v4
      BEFORE DELETE ON legacy_sync_queue_import_evidence
      FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'legacy sync queue import evidence is append-only');
      END;
    `,
  },
  {
    version: 5,
    name: "add-durable-recorder-point-batches",
    sql: `
      CREATE TABLE sync_point_batches (
        owner_id TEXT NOT NULL,
        batch_id TEXT NOT NULL,
        hike_id TEXT NOT NULL,
        device_session_id TEXT NOT NULL,
        first_sequence INTEGER NOT NULL,
        last_sequence INTEGER NOT NULL,
        point_count INTEGER NOT NULL,
        accepted_count INTEGER NOT NULL,
        rejected_count INTEGER NOT NULL,
        checksum TEXT NOT NULL,
        request_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'ready',
        last_error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        proven_at TEXT,
        PRIMARY KEY (owner_id, batch_id),
        UNIQUE (owner_id, hike_id, first_sequence),
        FOREIGN KEY (owner_id, hike_id)
          REFERENCES hikes(owner_id, client_hike_id) ON DELETE RESTRICT,
        CHECK (
          typeof(owner_id) = 'text'
          AND length(owner_id) BETWEEN 1 AND 512
          AND unicode(substr(owner_id, 1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
          AND unicode(substr(owner_id, -1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
          AND substr(owner_id, 1, 10) <> '__pathify_'
        ),
        CHECK (
          length(batch_id) = 36
          AND substr(batch_id, 9, 1) = '-'
          AND substr(batch_id, 14, 1) = '-'
          AND substr(batch_id, 19, 1) = '-'
          AND substr(batch_id, 24, 1) = '-'
          AND batch_id = lower(batch_id)
          AND replace(batch_id, '-', '') NOT GLOB '*[^0-9a-f]*'
          AND substr(batch_id, 15, 1) IN ('1', '2', '3', '4', '5', '6', '7', '8')
          AND substr(batch_id, 20, 1) IN ('8', '9', 'a', 'b')
        ),
        CHECK (
          length(device_session_id) BETWEEN 1 AND 128
          AND unicode(substr(device_session_id, 1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
          AND unicode(substr(device_session_id, -1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
        ),
        CHECK (
          first_sequence >= 0
          AND last_sequence >= first_sequence
          AND last_sequence <= 9007199254740990
          AND point_count BETWEEN 1 AND 200
          AND last_sequence - first_sequence + 1 = point_count
          AND accepted_count >= 0
          AND rejected_count >= 0
          AND accepted_count + rejected_count = point_count
        ),
        CHECK (length(checksum) = 64 AND checksum NOT GLOB '*[^0-9a-f]*'),
        CHECK (
          json_valid(request_json)
          AND json_type(CASE WHEN json_valid(request_json) THEN request_json ELSE '{}' END) = 'object'
          AND json_extract(request_json, '$.batch_id') = batch_id
          AND json_extract(request_json, '$.device_session_id') = device_session_id
          AND json_extract(request_json, '$.first_sequence') = first_sequence
          AND json_extract(request_json, '$.last_sequence') = last_sequence
          AND json_extract(request_json, '$.checksum') = checksum
          AND json_array_length(request_json, '$.points') = point_count
        ),
        CHECK (status IN ('ready', 'processing', 'proof_pending', 'succeeded', 'failed')),
        CHECK (
          strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL
          AND created_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at)
        ),
        CHECK (
          strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) IS NOT NULL
          AND updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', updated_at)
        ),
        CHECK (
          proven_at IS NULL OR (
            strftime('%Y-%m-%dT%H:%M:%fZ', proven_at) IS NOT NULL
            AND proven_at = strftime('%Y-%m-%dT%H:%M:%fZ', proven_at)
          )
        ),
        CHECK (
          (status = 'succeeded' AND proven_at IS NOT NULL)
          OR (status <> 'succeeded' AND proven_at IS NULL)
        )
      );

      CREATE TABLE sync_point_batch_members (
        owner_id TEXT NOT NULL,
        batch_id TEXT NOT NULL,
        outbox_id TEXT NOT NULL,
        sequence_number INTEGER NOT NULL,
        PRIMARY KEY (owner_id, batch_id, outbox_id),
        UNIQUE (owner_id, outbox_id),
        UNIQUE (owner_id, batch_id, sequence_number),
        FOREIGN KEY (owner_id, batch_id)
          REFERENCES sync_point_batches(owner_id, batch_id) ON DELETE RESTRICT,
        FOREIGN KEY (owner_id, outbox_id)
          REFERENCES sync_outbox(owner_id, id) ON DELETE RESTRICT,
        CHECK (sequence_number BETWEEN 0 AND 9007199254740990)
      );

      CREATE INDEX sync_point_batches_status_range_idx
        ON sync_point_batches (owner_id, status, hike_id, first_sequence);
      CREATE INDEX sync_point_batch_members_outbox_idx
        ON sync_point_batch_members (owner_id, outbox_id);

      CREATE TRIGGER sync_point_batches_identity_immutable_v5
      BEFORE UPDATE OF owner_id, batch_id, hike_id, device_session_id,
        first_sequence, last_sequence, point_count, accepted_count,
        rejected_count, checksum, request_json, created_at
      ON sync_point_batches
      FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'sync point batch identity is immutable');
      END;

      CREATE TRIGGER sync_point_batches_processing_delete_guard_v5
      BEFORE DELETE ON sync_point_batches
      FOR EACH ROW WHEN OLD.status = 'processing'
      BEGIN
        SELECT RAISE(ABORT, 'processing sync point batches cannot be discarded');
      END;

      CREATE TRIGGER sync_point_batch_members_immutable_v5
      BEFORE UPDATE ON sync_point_batch_members
      FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'sync point batch membership is immutable');
      END;
    `,
  },
  {
    version: 6,
    name: "add-local-first-planned-routes",
    sql: `
      CREATE TABLE sync_point_batches_v6_backup AS
        SELECT * FROM sync_point_batches;
      CREATE TABLE sync_point_batch_members_v6_backup AS
        SELECT * FROM sync_point_batch_members;

      DROP TABLE sync_point_batch_members;
      DROP TABLE sync_point_batches;

      CREATE TABLE sync_outbox_v6 (
        owner_id TEXT NOT NULL,
        id TEXT NOT NULL,
        idempotency_key TEXT NOT NULL,
        hike_id TEXT,
        command_kind TEXT NOT NULL,
        payload_version INTEGER NOT NULL,
        payload_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        attempt_count INTEGER NOT NULL DEFAULT 0,
        next_attempt_at TEXT,
        lease_token TEXT,
        lease_expires_at TEXT,
        last_error TEXT,
        depends_on_id TEXT,
        priority INTEGER NOT NULL DEFAULT 100,
        sequence_number INTEGER,
        completed_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (owner_id, id),
        UNIQUE (owner_id, idempotency_key),
        FOREIGN KEY (owner_id, hike_id)
          REFERENCES hikes(owner_id, client_hike_id) ON DELETE RESTRICT,
        CHECK (
          typeof(owner_id) = 'text'
          AND length(owner_id) BETWEEN 1 AND 512
          AND unicode(substr(owner_id, 1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
          AND unicode(substr(owner_id, -1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
          AND substr(owner_id, 1, 10) <> '__pathify_'
        ),
        CHECK (
          length(id) BETWEEN 1 AND 512
          AND unicode(substr(id, 1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
          AND unicode(substr(id, -1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
        ),
        CHECK (
          length(idempotency_key) BETWEEN 1 AND 1024
          AND unicode(substr(idempotency_key, 1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
          AND unicode(substr(idempotency_key, -1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
        ),
        CHECK (
          hike_id IS NULL OR (
            length(hike_id) BETWEEN 1 AND 512
            AND unicode(substr(hike_id, 1, 1)) NOT IN (
              9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
              8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
            )
            AND unicode(substr(hike_id, -1, 1)) NOT IN (
              9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
              8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
            )
          )
        ),
        CHECK (command_kind IN (
          'recorder_hike_create', 'recorder_hike_update', 'recorder_point_create',
          'recorder_segment_event_create', 'recorder_summary_update',
          'planned_route_create', 'planned_route_delete', 'api_mutation'
        )),
        CHECK (payload_version = 1),
        CHECK (
          json_valid(payload_json)
          AND json_type(CASE WHEN json_valid(payload_json) THEN payload_json ELSE '{}' END) = 'object'
        ),
        CHECK (
          strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL
          AND created_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at)
        ),
        CHECK (
          strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) IS NOT NULL
          AND updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', updated_at)
        ),
        CHECK (
          next_attempt_at IS NULL OR (
            strftime('%Y-%m-%dT%H:%M:%fZ', next_attempt_at) IS NOT NULL
            AND next_attempt_at = strftime('%Y-%m-%dT%H:%M:%fZ', next_attempt_at)
          )
        ),
        CHECK (
          lease_expires_at IS NULL OR (
            strftime('%Y-%m-%dT%H:%M:%fZ', lease_expires_at) IS NOT NULL
            AND lease_expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', lease_expires_at)
          )
        ),
        CHECK (
          completed_at IS NULL OR (
            strftime('%Y-%m-%dT%H:%M:%fZ', completed_at) IS NOT NULL
            AND completed_at = strftime('%Y-%m-%dT%H:%M:%fZ', completed_at)
          )
        ),
        CHECK (status IN ('pending', 'processing', 'succeeded', 'failed')),
        CHECK (attempt_count >= 0),
        CHECK (priority >= 0),
        CHECK (sequence_number IS NULL OR sequence_number >= 0),
        CHECK (
          (status = 'processing' AND lease_token IS NOT NULL AND lease_expires_at IS NOT NULL)
          OR (status <> 'processing' AND lease_token IS NULL AND lease_expires_at IS NULL)
        ),
        CHECK (
          (status = 'succeeded' AND completed_at IS NOT NULL)
          OR (status <> 'succeeded' AND completed_at IS NULL)
        ),
        CHECK (
          (command_kind = 'api_mutation' AND hike_id IS NULL AND depends_on_id IS NULL)
          OR (
            command_kind IN ('planned_route_create', 'planned_route_delete')
            AND hike_id IS NULL
            AND sequence_number IS NULL
          )
          OR (
            command_kind IN (
              'recorder_hike_create', 'recorder_hike_update', 'recorder_point_create',
              'recorder_segment_event_create', 'recorder_summary_update'
            )
            AND hike_id IS NOT NULL
          )
        ),
        CHECK (depends_on_id IS NULL OR depends_on_id <> id)
      );

      INSERT INTO sync_outbox_v6 SELECT * FROM sync_outbox;
      DROP TABLE sync_outbox;
      ALTER TABLE sync_outbox_v6 RENAME TO sync_outbox;

      CREATE INDEX sync_outbox_status_created_at_idx
        ON sync_outbox (owner_id, status, priority, next_attempt_at, created_at);
      CREATE INDEX sync_outbox_hike_status_idx
        ON sync_outbox (owner_id, hike_id, status);
      CREATE INDEX sync_outbox_dependency_idx
        ON sync_outbox (owner_id, depends_on_id, status);
      CREATE INDEX sync_outbox_point_sequence_idx
        ON sync_outbox (owner_id, hike_id, command_kind, sequence_number);

      CREATE TRIGGER sync_outbox_identity_immutable_v6
      BEFORE UPDATE OF owner_id, id, idempotency_key, hike_id, command_kind,
        payload_version, payload_json, depends_on_id, priority, sequence_number
      ON sync_outbox
      FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'sync_outbox command identity is immutable');
      END;

      CREATE TRIGGER sync_outbox_processing_delete_guard_v6
      BEFORE DELETE ON sync_outbox
      FOR EACH ROW WHEN OLD.status = 'processing'
      BEGIN
        SELECT RAISE(ABORT, 'processing sync_outbox commands cannot be discarded');
      END;

      CREATE TABLE sync_point_batches (
        owner_id TEXT NOT NULL,
        batch_id TEXT NOT NULL,
        hike_id TEXT NOT NULL,
        device_session_id TEXT NOT NULL,
        first_sequence INTEGER NOT NULL,
        last_sequence INTEGER NOT NULL,
        point_count INTEGER NOT NULL,
        accepted_count INTEGER NOT NULL,
        rejected_count INTEGER NOT NULL,
        checksum TEXT NOT NULL,
        request_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'ready',
        last_error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        proven_at TEXT,
        PRIMARY KEY (owner_id, batch_id),
        UNIQUE (owner_id, hike_id, first_sequence),
        FOREIGN KEY (owner_id, hike_id)
          REFERENCES hikes(owner_id, client_hike_id) ON DELETE RESTRICT,
        CHECK (
          typeof(owner_id) = 'text'
          AND length(owner_id) BETWEEN 1 AND 512
          AND unicode(substr(owner_id, 1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
          AND unicode(substr(owner_id, -1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
          AND substr(owner_id, 1, 10) <> '__pathify_'
        ),
        CHECK (
          length(batch_id) = 36
          AND substr(batch_id, 9, 1) = '-'
          AND substr(batch_id, 14, 1) = '-'
          AND substr(batch_id, 19, 1) = '-'
          AND substr(batch_id, 24, 1) = '-'
          AND batch_id = lower(batch_id)
          AND replace(batch_id, '-', '') NOT GLOB '*[^0-9a-f]*'
          AND substr(batch_id, 15, 1) IN ('1', '2', '3', '4', '5', '6', '7', '8')
          AND substr(batch_id, 20, 1) IN ('8', '9', 'a', 'b')
        ),
        CHECK (
          length(device_session_id) BETWEEN 1 AND 128
          AND unicode(substr(device_session_id, 1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
          AND unicode(substr(device_session_id, -1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
        ),
        CHECK (
          first_sequence >= 0
          AND last_sequence >= first_sequence
          AND last_sequence <= 9007199254740990
          AND point_count BETWEEN 1 AND 200
          AND last_sequence - first_sequence + 1 = point_count
          AND accepted_count >= 0
          AND rejected_count >= 0
          AND accepted_count + rejected_count = point_count
        ),
        CHECK (length(checksum) = 64 AND checksum NOT GLOB '*[^0-9a-f]*'),
        CHECK (
          json_valid(request_json)
          AND json_type(CASE WHEN json_valid(request_json) THEN request_json ELSE '{}' END) = 'object'
          AND json_extract(request_json, '$.batch_id') = batch_id
          AND json_extract(request_json, '$.device_session_id') = device_session_id
          AND json_extract(request_json, '$.first_sequence') = first_sequence
          AND json_extract(request_json, '$.last_sequence') = last_sequence
          AND json_extract(request_json, '$.checksum') = checksum
          AND json_array_length(request_json, '$.points') = point_count
        ),
        CHECK (status IN ('ready', 'processing', 'proof_pending', 'succeeded', 'failed')),
        CHECK (
          strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL
          AND created_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at)
        ),
        CHECK (
          strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) IS NOT NULL
          AND updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', updated_at)
        ),
        CHECK (
          proven_at IS NULL OR (
            strftime('%Y-%m-%dT%H:%M:%fZ', proven_at) IS NOT NULL
            AND proven_at = strftime('%Y-%m-%dT%H:%M:%fZ', proven_at)
          )
        ),
        CHECK (
          (status = 'succeeded' AND proven_at IS NOT NULL)
          OR (status <> 'succeeded' AND proven_at IS NULL)
        )
      );

      CREATE TABLE sync_point_batch_members (
        owner_id TEXT NOT NULL,
        batch_id TEXT NOT NULL,
        outbox_id TEXT NOT NULL,
        sequence_number INTEGER NOT NULL,
        PRIMARY KEY (owner_id, batch_id, outbox_id),
        UNIQUE (owner_id, outbox_id),
        UNIQUE (owner_id, batch_id, sequence_number),
        FOREIGN KEY (owner_id, batch_id)
          REFERENCES sync_point_batches(owner_id, batch_id) ON DELETE RESTRICT,
        FOREIGN KEY (owner_id, outbox_id)
          REFERENCES sync_outbox(owner_id, id) ON DELETE RESTRICT,
        CHECK (sequence_number BETWEEN 0 AND 9007199254740990)
      );

      INSERT INTO sync_point_batches SELECT * FROM sync_point_batches_v6_backup;
      INSERT INTO sync_point_batch_members SELECT * FROM sync_point_batch_members_v6_backup;
      DROP TABLE sync_point_batch_members_v6_backup;
      DROP TABLE sync_point_batches_v6_backup;

      CREATE INDEX sync_point_batches_status_range_idx
        ON sync_point_batches (owner_id, status, hike_id, first_sequence);
      CREATE INDEX sync_point_batch_members_outbox_idx
        ON sync_point_batch_members (owner_id, outbox_id);

      CREATE TRIGGER sync_point_batches_identity_immutable_v5
      BEFORE UPDATE OF owner_id, batch_id, hike_id, device_session_id,
        first_sequence, last_sequence, point_count, accepted_count,
        rejected_count, checksum, request_json, created_at
      ON sync_point_batches
      FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'sync point batch identity is immutable');
      END;

      CREATE TRIGGER sync_point_batches_processing_delete_guard_v5
      BEFORE DELETE ON sync_point_batches
      FOR EACH ROW WHEN OLD.status = 'processing'
      BEGIN
        SELECT RAISE(ABORT, 'processing sync point batches cannot be discarded');
      END;

      CREATE TRIGGER sync_point_batch_members_immutable_v5
      BEFORE UPDATE ON sync_point_batch_members
      FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'sync point batch membership is immutable');
      END;

      CREATE TABLE planned_routes (
        owner_id TEXT NOT NULL,
        route_key TEXT NOT NULL,
        client_route_id TEXT,
        server_route_id TEXT,
        route_version INTEGER,
        geometry_source TEXT,
        routing_profile TEXT,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        difficulty INTEGER NOT NULL,
        terrain_tags_json TEXT NOT NULL,
        estimated_duration_minutes INTEGER NOT NULL,
        distance_km REAL NOT NULL,
        elevation_gain_m REAL NOT NULL,
        path_json TEXT NOT NULL,
        start_location_json TEXT,
        image_url TEXT,
        create_payload_json TEXT,
        create_outbox_id TEXT,
        delete_outbox_id TEXT,
        deleted_at TEXT,
        local_created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        server_created_at TEXT,
        last_reconciled_at TEXT,
        PRIMARY KEY (owner_id, route_key),
        UNIQUE (owner_id, client_route_id),
        UNIQUE (owner_id, server_route_id),
        FOREIGN KEY (owner_id, create_outbox_id)
          REFERENCES sync_outbox(owner_id, id) ON DELETE RESTRICT,
        FOREIGN KEY (owner_id, delete_outbox_id)
          REFERENCES sync_outbox(owner_id, id) ON DELETE RESTRICT,
        CHECK (
          typeof(owner_id) = 'text'
          AND length(owner_id) BETWEEN 1 AND 512
          AND unicode(substr(owner_id, 1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
          AND unicode(substr(owner_id, -1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
          AND substr(owner_id, 1, 10) <> '__pathify_'
        ),
        CHECK (
          length(route_key) BETWEEN 1 AND 519
          AND unicode(substr(route_key, 1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
          AND unicode(substr(route_key, -1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
        ),
        CHECK (
          (
            client_route_id IS NOT NULL
            AND route_key = client_route_id
            AND length(client_route_id) = 36
            AND substr(client_route_id, 9, 1) = '-'
            AND substr(client_route_id, 14, 1) = '-'
            AND substr(client_route_id, 19, 1) = '-'
            AND substr(client_route_id, 24, 1) = '-'
            AND client_route_id = lower(client_route_id)
            AND replace(client_route_id, '-', '') NOT GLOB '*[^0-9a-f]*'
            AND substr(client_route_id, 15, 1) IN ('1', '2', '3', '4', '5', '6', '7', '8')
            AND substr(client_route_id, 20, 1) IN ('8', '9', 'a', 'b')
            AND route_version = 1
            AND geometry_source = 'mapbox_directions'
            AND routing_profile = 'walking'
            AND create_payload_json IS NOT NULL
            AND start_location_json IS NOT NULL
          )
          OR (
            client_route_id IS NULL
            AND server_route_id IS NOT NULL
            AND route_key = 'server:' || server_route_id
            AND route_version IS NULL
            AND geometry_source IS NULL
            AND routing_profile IS NULL
            AND create_payload_json IS NULL
            AND create_outbox_id IS NULL
          )
        ),
        CHECK (
          server_route_id IS NULL OR (
            length(server_route_id) = 24
            AND server_route_id = lower(server_route_id)
            AND server_route_id NOT GLOB '*[^0-9a-f]*'
          )
        ),
        CHECK (
          length(title) BETWEEN 1 AND 120
          AND unicode(substr(title, 1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
          AND unicode(substr(title, -1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
        ),
        CHECK (
          length(description) BETWEEN 1 AND 5000
          AND unicode(substr(description, 1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
          AND unicode(substr(description, -1, 1)) NOT IN (
            9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
            8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279
          )
        ),
        CHECK (typeof(difficulty) = 'integer' AND difficulty BETWEEN 1 AND 5),
        CHECK (
          json_valid(terrain_tags_json)
          AND json_type(CASE WHEN json_valid(terrain_tags_json) THEN terrain_tags_json ELSE '[]' END) = 'array'
          AND json_array_length(terrain_tags_json) <= 20
        ),
        CHECK (
          typeof(estimated_duration_minutes) = 'integer'
          AND estimated_duration_minutes BETWEEN 1 AND 100800
        ),
        CHECK (
          typeof(distance_km) IN ('integer', 'real')
          AND distance_km >= 0 AND distance_km <= 2000
        ),
        CHECK (
          typeof(elevation_gain_m) IN ('integer', 'real')
          AND elevation_gain_m >= 0 AND elevation_gain_m <= 20000
        ),
        CHECK (
          json_valid(path_json)
          AND json_type(CASE WHEN json_valid(path_json) THEN path_json ELSE '[]' END) = 'array'
          AND json_array_length(path_json) BETWEEN 2 AND 2000
        ),
        CHECK (
          start_location_json IS NULL OR (
            json_valid(start_location_json)
            AND json_type(
              CASE WHEN json_valid(start_location_json) THEN start_location_json ELSE '{}'
              END
            ) = 'object'
          )
        ),
        CHECK (
          create_payload_json IS NULL OR (
            json_valid(create_payload_json)
            AND json_type(
              CASE WHEN json_valid(create_payload_json) THEN create_payload_json ELSE '{}'
              END
            ) = 'object'
          )
        ),
        CHECK (image_url IS NULL OR length(image_url) BETWEEN 1 AND 2048),
        CHECK (
          (delete_outbox_id IS NULL AND deleted_at IS NULL)
          OR (delete_outbox_id IS NOT NULL AND deleted_at IS NOT NULL)
        ),
        CHECK (
          strftime('%Y-%m-%dT%H:%M:%fZ', local_created_at) IS NOT NULL
          AND local_created_at = strftime('%Y-%m-%dT%H:%M:%fZ', local_created_at)
        ),
        CHECK (
          strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) IS NOT NULL
          AND updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', updated_at)
        ),
        CHECK (
          server_created_at IS NULL OR (
            strftime('%Y-%m-%dT%H:%M:%fZ', server_created_at) IS NOT NULL
            AND server_created_at = strftime('%Y-%m-%dT%H:%M:%fZ', server_created_at)
          )
        ),
        CHECK (
          last_reconciled_at IS NULL OR (
            strftime('%Y-%m-%dT%H:%M:%fZ', last_reconciled_at) IS NOT NULL
            AND last_reconciled_at = strftime('%Y-%m-%dT%H:%M:%fZ', last_reconciled_at)
          )
        ),
        CHECK (
          deleted_at IS NULL OR (
            strftime('%Y-%m-%dT%H:%M:%fZ', deleted_at) IS NOT NULL
            AND deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', deleted_at)
          )
        )
      );

      CREATE INDEX planned_routes_active_updated_idx
        ON planned_routes (owner_id, deleted_at, updated_at DESC);
      CREATE INDEX planned_routes_create_outbox_idx
        ON planned_routes (owner_id, create_outbox_id);
      CREATE INDEX planned_routes_delete_outbox_idx
        ON planned_routes (owner_id, delete_outbox_id);

      CREATE TRIGGER planned_routes_content_immutable_v6
      BEFORE UPDATE OF owner_id, route_key, client_route_id, route_version,
        geometry_source, routing_profile, title, description, difficulty,
        terrain_tags_json, estimated_duration_minutes, distance_km,
        elevation_gain_m, path_json, start_location_json, image_url,
        create_payload_json, create_outbox_id, local_created_at
      ON planned_routes
      FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'planned route identity and geometry are immutable');
      END;

      CREATE TRIGGER planned_routes_server_identity_immutable_v6
      BEFORE UPDATE OF server_route_id, server_created_at
      ON planned_routes
      FOR EACH ROW WHEN
        (OLD.server_route_id IS NOT NULL AND NEW.server_route_id IS NOT OLD.server_route_id)
        OR (OLD.server_created_at IS NOT NULL AND NEW.server_created_at IS NOT OLD.server_created_at)
      BEGIN
        SELECT RAISE(ABORT, 'planned route server identity is immutable once reconciled');
      END;

      CREATE TRIGGER planned_routes_delete_identity_immutable_v6
      BEFORE UPDATE OF delete_outbox_id, deleted_at
      ON planned_routes
      FOR EACH ROW WHEN OLD.delete_outbox_id IS NOT NULL OR OLD.deleted_at IS NOT NULL
      BEGIN
        SELECT RAISE(ABORT, 'planned route delete identity is immutable');
      END;
    `,
  },
];
