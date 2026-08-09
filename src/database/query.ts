import type { Database, SqlValue } from "sql.js";

export type SqlRow = Readonly<Record<string, SqlValue>>;

export function queryRows(
  database: Database,
  sql: string,
  parameters: readonly SqlValue[] = [],
): readonly SqlRow[] {
  const statement = database.prepare(sql);
  try {
    statement.bind([...parameters]);
    const rows: SqlRow[] = [];
    while (statement.step()) rows.push(statement.getAsObject());
    return rows;
  } finally {
    statement.free();
  }
}

export function queryOne(
  database: Database,
  sql: string,
  parameters: readonly SqlValue[] = [],
): SqlRow | null {
  return queryRows(database, sql, parameters)[0] ?? null;
}

export function requireNumber(row: SqlRow, column: string): number {
  const value = row[column];
  if (typeof value !== "number")
    throw new Error(`Expected numeric SQLite column ${column}.`);
  return value;
}

export function requireString(row: SqlRow, column: string): string {
  const value = row[column];
  if (typeof value !== "string")
    throw new Error(`Expected text SQLite column ${column}.`);
  return value;
}

export function nullableNumber(row: SqlRow, column: string): number | null {
  const value = row[column];
  if (value === null) return null;
  if (typeof value !== "number")
    throw new Error(`Expected nullable numeric SQLite column ${column}.`);
  return value;
}

export function nullableString(row: SqlRow, column: string): string | null {
  const value = row[column];
  if (value === null) return null;
  if (typeof value !== "string")
    throw new Error(`Expected nullable text SQLite column ${column}.`);
  return value;
}

export function nullableBytes(row: SqlRow, column: string): Uint8Array | null {
  const value = row[column];
  if (value === null) return null;
  if (!(value instanceof Uint8Array))
    throw new Error(`Expected nullable blob SQLite column ${column}.`);
  return value;
}
