import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createCurrentSchema } from "../../src/database/schema";
import { testSql } from "../helpers/database";

it("runs inspection examples against schema v2 without allowing writes", async () => {
  const SQL = await testSql();
  const database = new SQL.Database();
  try {
    createCurrentSchema(database);
    database.run("PRAGMA query_only = ON;");
    const results = database.exec(
      readFileSync(
        new URL("../../examples/inspect-ledger.sql", import.meta.url),
        "utf8",
      ),
    );
    expect(results[0]?.columns).toEqual([
      "account_id",
      "name",
      "account_type",
      "calculated_balance_cents",
    ]);
    expect(results[0]?.values).toHaveLength(3);
    expect(() => database.run("DELETE FROM accounts;")).toThrow(/readonly/iu);
  } finally {
    database.close();
  }
});
