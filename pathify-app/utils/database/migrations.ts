export type SqlExecutor = {
  execAsync(sql: string): Promise<void>;
};

export type MigrationDatabase = SqlExecutor & {
  getFirstAsync<T>(sql: string): Promise<T | null>;
  withExclusiveTransactionAsync(task: (transaction: SqlExecutor) => Promise<void>): Promise<void>;
};

export type SqlMigration = {
  version: number;
  name: string;
  sql: string;
};

export class MigrationConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MigrationConfigurationError";
  }
}

export class UnsupportedDatabaseVersionError extends Error {
  constructor(currentVersion: number, latestVersion: number) {
    super(
      `The local database is at version ${currentVersion}, but this app supports up to version ${latestVersion}.`
    );
    this.name = "UnsupportedDatabaseVersionError";
  }
}

function validateMigrations(migrations: readonly SqlMigration[]): void {
  migrations.forEach((migration, index) => {
    const expectedVersion = index + 1;
    if (migration.version !== expectedVersion) {
      throw new MigrationConfigurationError(
        `Migration ${migration.name} must be version ${expectedVersion}, received ${migration.version}.`
      );
    }

    if (!migration.sql.trim()) {
      throw new MigrationConfigurationError(`Migration ${migration.name} has no SQL.`);
    }
  });
}

/**
 * Applies immutable, contiguous migrations in isolated write transactions.
 * `PRAGMA user_version` is updated in the same transaction as the schema SQL,
 * so an interrupted migration is retried safely on the next launch.
 */
export async function runMigrations(
  database: MigrationDatabase,
  migrations: readonly SqlMigration[]
): Promise<number> {
  validateMigrations(migrations);

  const versionRow = await database.getFirstAsync<{ user_version: number }>("PRAGMA user_version");
  let currentVersion = versionRow?.user_version ?? 0;
  const latestVersion = migrations.length;

  if (currentVersion < 0 || !Number.isInteger(currentVersion)) {
    throw new MigrationConfigurationError(`Invalid local database version: ${currentVersion}.`);
  }

  if (currentVersion > latestVersion) {
    throw new UnsupportedDatabaseVersionError(currentVersion, latestVersion);
  }

  for (const migration of migrations) {
    if (migration.version <= currentVersion) continue;

    await database.withExclusiveTransactionAsync(async (transaction) => {
      await transaction.execAsync(migration.sql);
      await transaction.execAsync(`PRAGMA user_version = ${migration.version}`);
    });

    currentVersion = migration.version;
  }

  return currentVersion;
}
