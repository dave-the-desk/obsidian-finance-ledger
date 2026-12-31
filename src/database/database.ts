import type { Database, SqlJsStatic } from "sql.js";
import {
  CURRENT_SCHEMA_VERSION,
  DATABASE_NEXT_PATH,
  DATABASE_PATH,
} from "../constants";
import {
  assertBytesIntegrity,
  assertDatabaseIntegrity,
  enableForeignKeys,
} from "./integrity";
import { recoverDatabaseFiles, type RecoveryResult } from "./recovery";
import {
  createCurrentSchema,
  readSchemaVersion,
  requireCurrentSchema,
} from "./schema";
import { migrateToCurrentSchema } from "./migrations";
import type { SqlJsFactory } from "./sql-loader";
import type { BinaryStore } from "./store";
import { toArrayBuffer } from "./store";

export class ReadOnlyDatabaseError extends Error {
  constructor(
    message = "Financial writes are allowed only on the iPhone writer device.",
  ) {
    super(message);
    this.name = "ReadOnlyDatabaseError";
  }
}

export class FinanceDatabase {
  private SQL: SqlJsStatic | null = null;
  private initialized = false;
  private writeTail: Promise<void> = Promise.resolve();

  constructor(
    private readonly sqlFactory: SqlJsFactory,
    private readonly store: BinaryStore,
    private readonly writer: boolean,
    private readonly mainPath = DATABASE_PATH,
    private readonly nextPath = DATABASE_NEXT_PATH,
  ) {}

  get isWriter(): boolean {
    return this.writer;
  }

  async initialize(): Promise<RecoveryResult> {
    this.SQL = await this.sqlFactory();
    const recovery = this.writer
      ? await recoverDatabaseFiles(
          this.SQL,
          this.store,
          this.mainPath,
          this.nextPath,
        )
      : "nothing";

    if (!(await this.store.exists(this.mainPath))) {
      if (!this.writer) {
        throw new ReadOnlyDatabaseError(
          "finances.sqlite does not exist. Open Finance Ledger on the iPhone writer first.",
        );
      }
      const database = new this.SQL.Database();
      try {
        enableForeignKeys(database);
        database.run("BEGIN IMMEDIATE;");
        createCurrentSchema(database);
        database.run("COMMIT;");
        assertDatabaseIntegrity(database);
        await this.persistVerified(database.export());
      } catch (error) {
        try {
          database.run("ROLLBACK;");
        } catch {
          // The transaction may already have committed; the original error is authoritative.
        }
        throw error;
      } finally {
        database.close();
      }
    } else {
      await this.requireExistingSchema();
    }

    this.initialized = true;
    return recovery;
  }

  async read<T>(operation: (database: Database) => T): Promise<T> {
    this.requireInitialized();
    const database = await this.openMain();
    try {
      return operation(database);
    } finally {
      database.close();
    }
  }

  write<T>(operation: (database: Database) => T): Promise<T> {
    this.requireInitialized();
    if (!this.writer) return Promise.reject(new ReadOnlyDatabaseError());
    const result = this.writeTail.then(() => this.performWrite(operation));
    this.writeTail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  async checkIntegrity(): Promise<void> {
    await this.read((database) => assertDatabaseIntegrity(database));
  }

  private async performWrite<T>(
    operation: (database: Database) => T,
  ): Promise<T> {
    const database = await this.openMain();
    try {
      database.run("BEGIN IMMEDIATE;");
      const result = operation(database);
      database.run("COMMIT;");
      assertDatabaseIntegrity(database);
      await this.persistVerified(database.export());
      return result;
    } catch (error) {
      try {
        database.run("ROLLBACK;");
      } catch {
        // Preserve the operation error when SQLite has already ended the transaction.
      }
      throw error;
    } finally {
      database.close();
    }
  }

  private async requireExistingSchema(): Promise<void> {
    const database = await this.openMain(false);
    try {
      if (readSchemaVersion(database) === CURRENT_SCHEMA_VERSION) return;
      if (!this.writer) {
        requireCurrentSchema(database);
        return;
      }
      database.run("BEGIN IMMEDIATE;");
      try {
        migrateToCurrentSchema(database);
        database.run("COMMIT;");
      } catch (error) {
        try {
          database.run("ROLLBACK;");
        } catch {
          // Preserve the migration error if SQLite already ended the transaction.
        }
        throw error;
      }
      assertDatabaseIntegrity(database);
      requireCurrentSchema(database);
      await this.persistVerified(database.export());
    } finally {
      database.close();
    }
  }

  private async openMain(requireCurrentVersion = true): Promise<Database> {
    const SQL = this.requireSql();
    const bytes = new Uint8Array(await this.store.readBinary(this.mainPath));
    const database = new SQL.Database(bytes);
    try {
      enableForeignKeys(database);
      assertDatabaseIntegrity(database);
      if (
        requireCurrentVersion &&
        readSchemaVersion(database) !== CURRENT_SCHEMA_VERSION
      ) {
        throw new Error("Database schema is not current.");
      }
      return database;
    } catch (error) {
      database.close();
      throw error;
    }
  }

  private async persistVerified(bytes: Uint8Array): Promise<void> {
    const SQL = this.requireSql();
    await this.store.writeBinary(this.nextPath, toArrayBuffer(bytes));
    const next = new Uint8Array(await this.store.readBinary(this.nextPath));
    assertBytesIntegrity(SQL, next);

    await this.store.writeBinary(this.mainPath, toArrayBuffer(next));
    const main = new Uint8Array(await this.store.readBinary(this.mainPath));
    assertBytesIntegrity(SQL, main);
    await this.store.remove(this.nextPath);
  }

  private requireSql(): SqlJsStatic {
    if (this.SQL === null)
      throw new Error("Finance database has not been initialized.");
    return this.SQL;
  }

  private requireInitialized(): void {
    if (!this.initialized)
      throw new Error("Finance database has not been initialized.");
  }
}
