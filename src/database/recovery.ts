import type { SqlJsStatic } from "sql.js";
import { DATABASE_NEXT_PATH, DATABASE_PATH } from "../constants";
import { assertBytesIntegrity } from "./integrity";
import type { BinaryStore } from "./store";
import { toArrayBuffer } from "./store";

export type RecoveryResult = "nothing" | "main-valid" | "next-restored";

async function readValid(
  SQL: SqlJsStatic,
  store: BinaryStore,
  path: string,
): Promise<Uint8Array | null> {
  if (!(await store.exists(path))) return null;
  try {
    const bytes = new Uint8Array(await store.readBinary(path));
    assertBytesIntegrity(SQL, bytes);
    return bytes;
  } catch {
    return null;
  }
}

export async function recoverDatabaseFiles(
  SQL: SqlJsStatic,
  store: BinaryStore,
  mainPath = DATABASE_PATH,
  nextPath = DATABASE_NEXT_PATH,
): Promise<RecoveryResult> {
  const mainExists = await store.exists(mainPath);
  const nextExists = await store.exists(nextPath);
  if (!mainExists && !nextExists) return "nothing";

  const main = await readValid(SQL, store, mainPath);
  if (main !== null) {
    if (nextExists) await store.remove(nextPath);
    return "main-valid";
  }

  const next = await readValid(SQL, store, nextPath);
  if (next === null) {
    throw new Error(
      "Neither finances.sqlite nor finances.sqlite.next is a valid SQLite database.",
    );
  }

  await store.writeBinary(mainPath, toArrayBuffer(next));
  const restored = new Uint8Array(await store.readBinary(mainPath));
  assertBytesIntegrity(SQL, restored);
  await store.remove(nextPath);
  return "next-restored";
}
