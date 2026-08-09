import type { Database, SqlJsStatic } from "sql.js";

export function enableForeignKeys(database: Database): void {
  database.run("PRAGMA foreign_keys = ON;");
  const value = database.exec("PRAGMA foreign_keys;")[0]?.values[0]?.[0];
  if (value !== 1)
    throw new Error("SQLite foreign-key enforcement could not be enabled.");
}

export function assertDatabaseIntegrity(database: Database): void {
  const result = database.exec("PRAGMA integrity_check;");
  const value = result[0]?.values[0]?.[0];
  if (value !== "ok")
    throw new Error(`SQLite integrity check failed: ${String(value)}`);

  const foreignKeys = database.exec("PRAGMA foreign_key_check;");
  if ((foreignKeys[0]?.values.length ?? 0) > 0) {
    throw new Error("SQLite foreign-key integrity check failed.");
  }
}

export function assertBytesIntegrity(SQL: SqlJsStatic, data: Uint8Array): void {
  const expectedHeader = "SQLite format 3\u0000";
  if (data.byteLength < expectedHeader.length) {
    throw new Error("SQLite file is truncated.");
  }
  const actualHeader = new TextDecoder().decode(
    data.slice(0, expectedHeader.length),
  );
  if (actualHeader !== expectedHeader)
    throw new Error("SQLite file header is invalid.");
  const database = new SQL.Database(data);
  try {
    enableForeignKeys(database);
    assertDatabaseIntegrity(database);
  } finally {
    database.close();
  }
}
