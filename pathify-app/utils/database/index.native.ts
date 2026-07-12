import * as SQLite from "expo-sqlite";

import { runMigrations } from "./migrations";
import { LOCAL_DATABASE_MIGRATIONS, LOCAL_DATABASE_NAME } from "./schema";

export type LocalDatabase = SQLite.SQLiteDatabase;

let databasePromise: Promise<LocalDatabase> | null = null;

/** Opens one process-wide durable database and runs all pending migrations. */
export function initializeLocalDatabase(): Promise<LocalDatabase> {
  if (!databasePromise) {
    databasePromise = (async () => {
      const database = await SQLite.openDatabaseAsync(LOCAL_DATABASE_NAME);
      await database.execAsync("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
      await runMigrations(database, LOCAL_DATABASE_MIGRATIONS);
      return database;
    })().catch((error: unknown) => {
      databasePromise = null;
      throw error;
    });
  }

  return databasePromise;
}
