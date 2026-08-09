import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createSqlJsFactory } from "../../src/database/sql-loader";

describe("sql.js WebAssembly bootstrap", () => {
  it("initializes from supplied bytes without fetching a resource URL", async () => {
    const path = fileURLToPath(
      new URL("../../node_modules/sql.js/dist/sql-wasm.wasm", import.meta.url),
    );
    let loads = 0;
    const factory = createSqlJsFactory(async () => {
      loads += 1;
      const bytes = await readFile(path);
      return Uint8Array.from(bytes).buffer;
    });

    const first = await factory();
    const second = await factory();
    expect(second).toBe(first);
    expect(loads).toBe(1);

    const database = new first.Database();
    try {
      expect(database.exec("SELECT 1;")[0]?.values[0]?.[0]).toBe(1);
    } finally {
      database.close();
    }
  });
});
