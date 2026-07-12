import {
  MigrationConfigurationError,
  runMigrations,
  type MigrationDatabase,
  type SqlExecutor,
  type SqlMigration,
} from "@/utils/database/migrations";

class FakeMigrationDatabase implements MigrationDatabase {
  public transactionCount = 0;
  public executedTransactions: string[][] = [];

  constructor(private userVersion = 0) {}

  async getFirstAsync<T>(): Promise<T | null> {
    return { user_version: this.userVersion } as T;
  }

  async execAsync(): Promise<void> {
    throw new Error("Schema statements must run inside an exclusive transaction.");
  }

  async withExclusiveTransactionAsync(task: (transaction: SqlExecutor) => Promise<void>): Promise<void> {
    this.transactionCount += 1;
    const statements: string[] = [];
    const transaction: SqlExecutor = {
      execAsync: async (sql: string) => {
        statements.push(sql);
      },
    };

    await task(transaction);
    const versionStatement = statements.at(-1) ?? "";
    const match = /^PRAGMA user_version = (\d+)$/.exec(versionStatement);
    if (!match) throw new Error("Migration did not atomically update PRAGMA user_version.");

    this.userVersion = Number(match[1]);
    this.executedTransactions.push(statements);
  }

  version(): number {
    return this.userVersion;
  }
}

const migrations: readonly SqlMigration[] = [
  { version: 1, name: "metadata", sql: "CREATE TABLE local_database_metadata (key TEXT);" },
  { version: 2, name: "metadata-index", sql: "CREATE INDEX local_database_metadata_key_idx ON local_database_metadata (key);" },
];

describe("runMigrations", () => {
  it("applies every pending schema state in version order and advances the version in each transaction", async () => {
    const database = new FakeMigrationDatabase();

    await expect(runMigrations(database, migrations)).resolves.toBe(2);

    expect(database.version()).toBe(2);
    expect(database.transactionCount).toBe(2);
    expect(database.executedTransactions).toEqual([
      [migrations[0].sql, "PRAGMA user_version = 1"],
      [migrations[1].sql, "PRAGMA user_version = 2"],
    ]);
  });

  it("skips already-applied migrations on subsequent startup", async () => {
    const database = new FakeMigrationDatabase(1);

    await expect(runMigrations(database, migrations)).resolves.toBe(2);
    await expect(runMigrations(database, migrations)).resolves.toBe(2);

    expect(database.transactionCount).toBe(1);
    expect(database.executedTransactions[0]).toEqual([migrations[1].sql, "PRAGMA user_version = 2"]);
  });

  it("rejects gaps in immutable migration versions before changing the database", async () => {
    const database = new FakeMigrationDatabase();

    await expect(
      runMigrations(database, [{ version: 2, name: "skipped-version", sql: "CREATE TABLE skipped (id INTEGER);" }])
    ).rejects.toBeInstanceOf(MigrationConfigurationError);

    expect(database.version()).toBe(0);
    expect(database.transactionCount).toBe(0);
  });
});
