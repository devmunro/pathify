import type { SqlMigration } from "./migrations";

export const LOCAL_DATABASE_NAME = "pathify-local.db";

/**
 * PATH-013 owns the migration mechanism only. Entity tables for hikes, points,
 * events, summaries, and the outbox are deliberately introduced by PATH-014.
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
];
