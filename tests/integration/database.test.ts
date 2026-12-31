import { describe, expect, it } from "vitest";
import {
  CURRENT_SCHEMA_VERSION,
  DATABASE_NEXT_PATH,
  DATABASE_PATH,
} from "../../src/constants";
import {
  FinanceDatabase,
  ReadOnlyDatabaseError,
} from "../../src/database/database";
import { queryRows } from "../../src/database/query";
import { readSchemaVersion } from "../../src/database/schema";
import {
  createTestDatabase,
  MemoryBinaryStore,
  testSql,
} from "../helpers/database";

describe("clean SQLite schema, constraints, indexes, and views", () => {
  it("creates the current schema and only the four requested initial categories", async () => {
    const { database } = await createTestDatabase();
    await database.read((sqlite) => {
      expect(readSchemaVersion(sqlite)).toBe(CURRENT_SCHEMA_VERSION);
      expect(sqlite.exec("PRAGMA foreign_keys;")[0]?.values[0]?.[0]).toBe(1);
      const tables = new Set(
        queryRows(
          sqlite,
          "SELECT name FROM sqlite_master WHERE type = 'table';",
        ).map((row) => row.name),
      );
      expect([...tables]).toEqual(
        expect.arrayContaining([
          "expense_categories",
          "income_sources",
          "ledger_entries",
          "monthly_finance_plans",
          "accounts",
          "account_opening_balances",
          "finance_settings",
          "ledger_entry_revisions",
          "receipt_items",
          "budget_buckets",
          "budget_bucket_configs",
          "budget_category_mappings",
          "budget_periods",
          "budget_period_adjustments",
          "income_expectations",
          "work_sessions",
          "work_schedule_patterns",
          "debt_payoff_plans",
          "payment_milestones",
          "payment_milestone_revisions",
          "payment_funding_allocations",
          "account_reconciliations",
          "account_reconciliation_adjustments",
          "plan_variance_periods",
          "budget_recovery_caps",
          "plan_variance_allocations",
          "recurring_obligations",
          "expected_income_events",
          "canceled_charge_watchlist",
        ]),
      );
      expect(
        queryRows(
          sqlite,
          "SELECT name FROM expense_categories ORDER BY id;",
        ).map((row) => row.name),
      ).toEqual(["Groceries", "Gas", "Credit Card Payment", "Rent"]);
      const indexes = queryRows(
        sqlite,
        "SELECT name FROM sqlite_master WHERE type = 'index';",
      ).map((row) => row.name);
      expect(indexes).toEqual(
        expect.arrayContaining([
          "idx_ledger_date",
          "idx_ledger_type",
          "idx_ledger_income_type",
          "idx_ledger_source",
          "idx_ledger_category",
          "idx_ledger_payment_method",
          "idx_ledger_account",
          "idx_ledger_source_account",
          "idx_ledger_destination_account",
          "idx_ledger_clearing_status",
          "idx_ledger_voided",
          "idx_budget_config_effective",
          "idx_budget_mapping_category",
          "idx_budget_period_week",
          "idx_expectations_effective",
          "idx_work_sessions_date",
          "idx_work_sessions_source",
          "idx_work_schedule_effective",
          "idx_payoff_plan_active",
          "idx_payment_milestones_due",
          "idx_plan_variance_week",
          "idx_plan_variance_allocation_period",
          "idx_budget_recovery_week",
          "idx_recurring_obligation_active",
          "idx_expected_income_window",
          "idx_canceled_charge_active",
          "idx_payment_funding_milestone",
          "idx_reconciliations_account_date",
          "idx_reconciliation_adjustments_account_date",
          "idx_source_name",
          "idx_category_name",
          "unique_receipt",
        ]),
      );
      const views = new Set(
        queryRows(
          sqlite,
          "SELECT name FROM sqlite_master WHERE type = 'view';",
        ).map((row) => row.name),
      );
      expect(views).toEqual(
        new Set([
          "expenses",
          "deposits",
          "work_income",
          "tip_income",
          "ledger",
          "items",
          "economic_expenses",
          "account_transfers",
          "debt_payments",
          "account_ledger",
          "account_balances",
          "receipt_item_analytics",
          "weekly_variable_spending",
          "work_session_summary",
          "tip_shift_analytics",
          "weekly_work_summary",
          "weekly_income_expectation",
          "payment_milestone_effective",
          "account_reconciliation_status",
          "weekly_plan_variance",
          "spending_analytics",
          "merchant_analytics",
          "receipt_item_summary",
          "work_source_analytics",
          "payoff_variance_analytics",
        ]),
      );
    });
  });

  it("enforces integer cents, debit/credit values, directions, and foreign keys", async () => {
    const { database } = await createTestDatabase();
    await database.read((sqlite) => {
      expect(() =>
        sqlite.run(
          `INSERT INTO ledger_entries
            (entry_uuid, entry_type, transaction_date, amount_cents, created_at)
           VALUES ('00000000-0000-4000-8000-000000000001', 0, '2026-08-08', 1.5, 1);`,
        ),
      ).toThrow();
      expect(() =>
        sqlite.run(
          `INSERT INTO ledger_entries
            (entry_uuid, entry_type, transaction_date, amount_cents, payment_method, created_at)
           VALUES ('00000000-0000-4000-8000-000000000002', 0, '2026-08-08', 100, 3, 1);`,
        ),
      ).toThrow();
      expect(() =>
        sqlite.run(
          `INSERT INTO ledger_entries
            (entry_uuid, entry_type, transaction_date, amount_cents, expense_category_id, created_at)
           VALUES ('00000000-0000-4000-8000-000000000003', 0, '2026-08-08', 100, 999, 1);`,
        ),
      ).toThrow();
      sqlite.run(
        `INSERT INTO income_sources
          (name, normalized_name, income_type, created_at)
         VALUES ('Studio', 'studio', 1, 1);`,
      );
      expect(() =>
        sqlite.run(
          `INSERT INTO ledger_entries
            (entry_uuid, entry_type, income_type, source_id, transaction_date, amount_cents, created_at)
           VALUES ('00000000-0000-4000-8000-000000000004', 1, 2, 1, '2026-08-08', 100, 1);`,
        ),
      ).toThrow();
      expect(() =>
        sqlite.run(
          `INSERT INTO ledger_entries
            (entry_uuid, entry_type, income_type, source_id, transaction_date, amount_cents, payment_method, created_at)
           VALUES ('00000000-0000-4000-8000-000000000005', 1, 1, 1, '2026-08-08', 100, 1, 1);`,
        ),
      ).toThrow();
      expect(() =>
        sqlite.run(
          `INSERT INTO monthly_finance_plans
            (month, expected_rent_cents, initial_credit_debt_cents, payoff_goal_cents, debt_adjustment_cents, updated_at)
           VALUES ('2026-13', 95000, 0, 0, 0, 1);`,
        ),
      ).toThrow();
    });
  });

  it("allows direction-specific UI fields to remain nullable at database level", async () => {
    const { database } = await createTestDatabase();
    await database.write((sqlite) => {
      sqlite.run(
        `INSERT INTO ledger_entries
          (entry_uuid, entry_type, transaction_date, amount_cents, created_at)
         VALUES ('00000000-0000-4000-8000-000000000006', 0, '2026-08-08', 100, 1);`,
      );
    });
    await database.read((sqlite) => {
      expect(
        queryRows(
          sqlite,
          "SELECT payment_method, expense_category_id FROM ledger_entries;",
        )[0],
      ).toEqual({ payment_method: null, expense_category_id: null });
    });
  });

  it("rejects a database newer than this plugin without replacing it", async () => {
    const SQL = await testSql();
    const old = new SQL.Database();
    old.run("PRAGMA user_version = 7;");
    const bytes = old.export();
    old.close();
    const store = new MemoryBinaryStore();
    store.seed(DATABASE_PATH, bytes);
    const database = new FinanceDatabase(testSql, store, true);

    await expect(database.initialize()).rejects.toThrow(
      "newer than supported schema",
    );
    expect(store.events).not.toContain(`write:${DATABASE_PATH}`);
  });
});

describe("recoverable database writes", () => {
  it("uses .next verification and verified replacement for every modification", async () => {
    const { database, store } = await createTestDatabase();
    store.clearEvents();
    await insertSource(database, "Acme", "acme");
    expect(store.events).toEqual([
      `read:${DATABASE_PATH}`,
      `write:${DATABASE_NEXT_PATH}`,
      `read:${DATABASE_NEXT_PATH}`,
      `write:${DATABASE_PATH}`,
      `read:${DATABASE_PATH}`,
      `remove:${DATABASE_NEXT_PATH}`,
    ]);
    await expect(database.checkIntegrity()).resolves.toBeUndefined();
  });

  it("retains valid .next when replacement verification fails and recovers it on startup", async () => {
    const { database, store } = await createTestDatabase();
    store.transformWrite = (path, bytes) =>
      path === DATABASE_PATH && store.bytes(DATABASE_NEXT_PATH) !== null
        ? new Uint8Array([1, 2, 3])
        : bytes;
    await expect(
      insertSource(database, "Recovery", "recovery"),
    ).rejects.toThrow();
    expect(store.bytes(DATABASE_NEXT_PATH)).not.toBeNull();
    store.transformWrite = null;

    const recovered = new FinanceDatabase(testSql, store, true);
    await expect(recovered.initialize()).resolves.toBe("next-restored");
    await recovered.read((sqlite) => {
      expect(
        queryRows(sqlite, "SELECT name FROM income_sources;")[0]?.name,
      ).toBe("Recovery");
    });
    expect(store.bytes(DATABASE_NEXT_PATH)).toBeNull();
  });

  it("keeps valid main and discards stale .next", async () => {
    const { store } = await createTestDatabase();
    store.seed(DATABASE_NEXT_PATH, new Uint8Array([9, 9, 9]));
    const reopened = new FinanceDatabase(testSql, store, true);
    await expect(reopened.initialize()).resolves.toBe("main-valid");
    expect(store.bytes(DATABASE_NEXT_PATH)).toBeNull();
  });

  it("restores a valid .next when the main file is missing", async () => {
    const initialized = await createTestDatabase();
    const valid = initialized.store.bytes(DATABASE_PATH);
    expect(valid).not.toBeNull();
    if (valid === null) return;
    const store = new MemoryBinaryStore();
    store.seed(DATABASE_NEXT_PATH, valid);
    const reopened = new FinanceDatabase(testSql, store, true);
    await expect(reopened.initialize()).resolves.toBe("next-restored");
    expect(store.bytes(DATABASE_PATH)).not.toBeNull();
    expect(store.bytes(DATABASE_NEXT_PATH)).toBeNull();
  });

  it("fails safely when both main and .next are corrupt", async () => {
    const store = new MemoryBinaryStore();
    store.seed(DATABASE_PATH, new Uint8Array([1]));
    store.seed(DATABASE_NEXT_PATH, new Uint8Array([2]));
    const database = new FinanceDatabase(testSql, store, true);
    await expect(database.initialize()).rejects.toThrow(
      "Neither finances.sqlite",
    );
  });

  it("allows Mac-style reads but rejects all writes", async () => {
    const writer = await createTestDatabase();
    const bytes = writer.store.bytes(DATABASE_PATH);
    expect(bytes).not.toBeNull();
    if (bytes === null) return;
    const store = new MemoryBinaryStore();
    store.seed(DATABASE_PATH, bytes);
    const reader = new FinanceDatabase(testSql, store, false);
    await reader.initialize();
    await expect(
      reader.read((sqlite) => readSchemaVersion(sqlite)),
    ).resolves.toBe(CURRENT_SCHEMA_VERSION);
    await expect(reader.write(() => undefined)).rejects.toBeInstanceOf(
      ReadOnlyDatabaseError,
    );
  });

  it("does not remove or recover .next on a read-only device", async () => {
    const writer = await createTestDatabase();
    const bytes = writer.store.bytes(DATABASE_PATH);
    expect(bytes).not.toBeNull();
    if (bytes === null) return;
    const store = new MemoryBinaryStore();
    store.seed(DATABASE_PATH, bytes);
    store.seed(DATABASE_NEXT_PATH, bytes);
    const reader = new FinanceDatabase(testSql, store, false);
    await reader.initialize();
    expect(store.bytes(DATABASE_NEXT_PATH)).not.toBeNull();
    expect(store.events).not.toContain(`remove:${DATABASE_NEXT_PATH}`);
  });

  it("serializes overlapping writes without losing either operation", async () => {
    const { database } = await createTestDatabase();
    await Promise.all([
      insertSource(database, "One", "one"),
      insertSource(database, "Two", "two"),
    ]);
    await database.read((sqlite) => {
      expect(
        queryRows(sqlite, "SELECT name FROM income_sources ORDER BY name;").map(
          (row) => row.name,
        ),
      ).toEqual(["One", "Two"]);
    });
  });
});

function insertSource(
  database: FinanceDatabase,
  name: string,
  normalized: string,
): Promise<void> {
  return database.write((sqlite) => {
    sqlite.run(
      `INSERT INTO income_sources
        (name, normalized_name, income_type, created_at)
       VALUES (?, ?, 1, 1);`,
      [name, normalized],
    );
  });
}
