import { fileURLToPath } from "node:url";
import initSqlJs, { type SqlJsStatic } from "sql.js";
import { FinanceDatabase } from "../../src/database/database";
import type { BinaryStore } from "../../src/database/store";

const sqlPromise = initSqlJs({
  locateFile: () =>
    fileURLToPath(
      new URL("../../node_modules/sql.js/dist/sql-wasm.wasm", import.meta.url),
    ),
});

export class MemoryBinaryStore implements BinaryStore {
  readonly events: string[] = [];
  private readonly files = new Map<string, Uint8Array>();
  transformWrite: ((path: string, bytes: Uint8Array) => Uint8Array) | null =
    null;

  exists(path: string): Promise<boolean> {
    this.events.push(`exists:${path}`);
    return Promise.resolve(this.files.has(path));
  }

  readBinary(path: string): Promise<ArrayBuffer> {
    this.events.push(`read:${path}`);
    const value = this.files.get(path);
    if (value === undefined)
      return Promise.reject(new Error(`Missing in-memory file ${path}.`));
    return Promise.resolve(Uint8Array.from(value).buffer);
  }

  writeBinary(path: string, data: ArrayBuffer): Promise<void> {
    this.events.push(`write:${path}`);
    const bytes = new Uint8Array(data);
    this.files.set(
      path,
      Uint8Array.from(this.transformWrite?.(path, bytes) ?? bytes),
    );
    return Promise.resolve();
  }

  remove(path: string): Promise<void> {
    this.events.push(`remove:${path}`);
    this.files.delete(path);
    return Promise.resolve();
  }

  seed(path: string, bytes: Uint8Array): void {
    this.files.set(path, Uint8Array.from(bytes));
  }

  bytes(path: string): Uint8Array | null {
    const value = this.files.get(path);
    return value === undefined ? null : Uint8Array.from(value);
  }

  clearEvents(): void {
    this.events.length = 0;
  }
}

export async function testSql(): Promise<SqlJsStatic> {
  return sqlPromise;
}

export async function createTestDatabase(
  writer = true,
  store = new MemoryBinaryStore(),
): Promise<{
  readonly database: FinanceDatabase;
  readonly store: MemoryBinaryStore;
}> {
  const database = new FinanceDatabase(testSql, store, writer);
  await database.initialize();
  return { database, store };
}

export function uuidSequence(): () => string {
  let value = 0;
  return () => {
    value += 1;
    return `00000000-0000-4000-8000-${value.toString().padStart(12, "0")}`;
  };
}
