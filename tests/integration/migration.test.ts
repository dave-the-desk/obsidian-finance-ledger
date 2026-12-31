import { describe, expect, it } from "vitest";
import { AccountService } from "../../src/accounts/account-service";
import {
  CURRENT_SCHEMA_VERSION,
  DATABASE_NEXT_PATH,
  DATABASE_PATH,
} from "../../src/constants";
import { FinanceDatabase } from "../../src/database/database";
import { queryRows } from "../../src/database/query";
import { readSchemaVersion } from "../../src/database/schema";
import { EntryType } from "../../src/types";
import { MemoryBinaryStore, testSql } from "../helpers/database";

describe("v1 to v2 schema migration", () => {
  it("preserves detailed records and exact financial totals through verified replacement", async () => {
    const store = new MemoryBinaryStore();
    store.seed(DATABASE_PATH, await legacyVersion1Bytes());
    const database = new FinanceDatabase(testSql, store, true);

    await expect(database.initialize()).resolves.toBe("main-valid");
    expect(store.bytes(DATABASE_NEXT_PATH)).toBeNull();
    expect(store.events).toContain(`write:${DATABASE_NEXT_PATH}`);
    expect(store.events).toContain(`write:${DATABASE_PATH}`);

    await database.read((sqlite) => {
      expect(readSchemaVersion(sqlite)).toBe(CURRENT_SCHEMA_VERSION);
      expect(
        queryRows(sqlite, "SELECT COUNT(*) AS count FROM ledger_entries;")[0]
          ?.count,
      ).toBe(6);
      expect(
        queryRows(
          sqlite,
          `SELECT
             SUM(CASE WHEN entry_type = 0 THEN amount_cents ELSE 0 END) AS expenses,
             SUM(CASE WHEN entry_type = 1 THEN amount_cents ELSE 0 END) AS income
           FROM ledger_entries;`,
        )[0],
      ).toEqual({ expenses: 12_575, income: 105_000 });
      expect(
        queryRows(
          sqlite,
          "SELECT SUM(amount_cents) AS total FROM debt_payments;",
        )[0]?.total,
      ).toBe(7_500);
      expect(
        queryRows(
          sqlite,
          "SELECT SUM(amount_cents) AS total FROM economic_expenses;",
        )[0]?.total,
      ).toBe(5_075);
      expect(
        queryRows(
          sqlite,
          `SELECT e.entry_uuid, e.entry_type, e.amount_cents, e.account_id,
                  e.transaction_date, e.transaction_time, e.items_json,
                  e.merchant, e.merchant_address, e.subtotal_cents,
                  e.purchase_tax_cents, e.purchase_tip_cents,
                  e.discount_cents, e.receipt_number, e.confidence,
                  e.status, e.raw_ocr, e.payment_method, c.name AS category
           FROM ledger_entries e
           LEFT JOIN expense_categories c ON c.id = e.expense_category_id
           ORDER BY e.id;`,
        ),
      ).toEqual([
        expect.objectContaining({
          entry_uuid: uuid(1),
          entry_type: EntryType.Income,
          amount_cents: 100_000,
          account_id: 1,
        }),
        expect.objectContaining({
          entry_uuid: uuid(2),
          entry_type: EntryType.Income,
          amount_cents: 5_000,
          account_id: 1,
        }),
        expect.objectContaining({
          entry_uuid: uuid(3),
          entry_type: EntryType.Expense,
          amount_cents: 1_500,
          account_id: 1,
          category: "Gas",
        }),
        expect.objectContaining({
          entry_uuid: uuid(4),
          entry_type: EntryType.Expense,
          amount_cents: 2_500,
          account_id: 3,
          category: "Groceries",
        }),
        expect.objectContaining({
          entry_uuid: uuid(5),
          entry_type: EntryType.Expense,
          amount_cents: 7_500,
          account_id: 1,
          category: "Credit Card Payment",
        }),
        expect.objectContaining({
          entry_uuid: uuid(6),
          entry_type: EntryType.Expense,
          amount_cents: 1_075,
          account_id: 3,
          items_json: '[["Milk",2,500,1000]]',
          merchant: "Corner Market",
          merchant_address: "1 Main St",
          transaction_date: "2026-08-09",
          transaction_time: "10:15",
          subtotal_cents: 1_000,
          purchase_tax_cents: 75,
          purchase_tip_cents: 100,
          discount_cents: 100,
          receipt_number: "R-1",
          confidence: 0.91,
          status: 2,
          raw_ocr: new Uint8Array([79, 67, 82]),
          payment_method: 2,
          category: "Groceries",
        }),
      ]);
      expect(queryRows(sqlite, "SELECT * FROM items;")).toEqual([
        {
          transaction_id: 6,
          description: "Milk",
          quantity: 2,
          unit_price_cents: 500,
          total_cents: 1_000,
        },
      ]);
      expect(
        queryRows(
          sqlite,
          `SELECT description, normalized_description, quantity,
                  unit_price_cents, total_cents
           FROM receipt_items;`,
        ),
      ).toEqual([
        {
          description: "Milk",
          normalized_description: "milk",
          quantity: 2,
          unit_price_cents: 500,
          total_cents: 1_000,
        },
      ]);
      expect(
        queryRows(
          sqlite,
          "SELECT month, expected_rent_cents, initial_credit_debt_cents, payoff_goal_cents FROM monthly_finance_plans;",
        ),
      ).toEqual([
        {
          month: "2026-08",
          expected_rent_cents: 95_000,
          initial_credit_debt_cents: 200_000,
          payoff_goal_cents: 67_000,
        },
      ]);
      expect(
        queryRows(
          sqlite,
          "SELECT name, income_type FROM income_sources ORDER BY id;",
        ),
      ).toEqual([
        { name: "Employer", income_type: 1 },
        { name: "Employer", income_type: 2 },
      ]);
      expect(
        queryRows(
          sqlite,
          "SELECT value FROM finance_settings WHERE key = 'tracking_start_date';",
        )[0]?.value,
      ).toBe("2026-08-07");
      expect(
        queryRows(
          sqlite,
          "SELECT COUNT(*) AS count FROM account_opening_balances;",
        )[0]?.count,
      ).toBe(0);
    });
    await new AccountService(database).setOpeningBalance(
      3,
      "2026-08-07",
      100_000,
      "Migration accounting check",
    );
    await database.read((sqlite) => {
      expect(
        queryRows(
          sqlite,
          `SELECT calculated_balance_cents FROM account_balances
           WHERE account_id = 3;`,
        )[0]?.calculated_balance_cents,
      ).toBe(96_075);
      expect(
        queryRows(
          sqlite,
          `SELECT event_type, effect_cents FROM account_ledger
           WHERE account_id = 3 ORDER BY transaction_date, event_type;`,
        ),
      ).toEqual([
        { event_type: "OPENING_BALANCE", effect_cents: 100_000 },
        { event_type: "EXPENSE", effect_cents: 2_500 },
        { event_type: "EXPENSE", effect_cents: 1_075 },
        { event_type: "HISTORICAL_DEBT_PAYMENT", effect_cents: -7_500 },
      ]);
    });
  });

  it("requires the iPhone writer to migrate and leaves a v1 file untouched on readers", async () => {
    const original = await legacyVersion1Bytes();
    const store = new MemoryBinaryStore();
    store.seed(DATABASE_PATH, original);
    const database = new FinanceDatabase(testSql, store, false);

    await expect(database.initialize()).rejects.toThrow("requires migration");
    expect(store.events).not.toContain(`write:${DATABASE_PATH}`);
    expect(store.events).not.toContain(`write:${DATABASE_NEXT_PATH}`);
    expect(store.bytes(DATABASE_PATH)).toEqual(original);
  });
});

async function legacyVersion1Bytes(): Promise<Uint8Array> {
  const SQL = await testSql();
  const database = new SQL.Database();
  database.run(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE expense_categories (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, normalized_name TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL
    );
    INSERT INTO expense_categories (id, name, normalized_name, created_at) VALUES
      (1, 'Groceries', 'groceries', 1), (2, 'Gas', 'gas', 1),
      (3, 'Credit Card Payment', 'credit card payment', 1), (4, 'Rent', 'rent', 1);
    CREATE TABLE income_sources (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, normalized_name TEXT NOT NULL,
      income_type INTEGER NOT NULL, favorite INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1, note TEXT, created_at INTEGER NOT NULL,
      UNIQUE(normalized_name, income_type), UNIQUE(id, income_type)
    );
    INSERT INTO income_sources (id, name, normalized_name, income_type, created_at)
    VALUES (1, 'Employer', 'employer', 1, 1), (2, 'Employer', 'employer', 2, 1);
    CREATE TABLE ledger_entries (
      id INTEGER PRIMARY KEY, entry_uuid TEXT NOT NULL UNIQUE, entry_type INTEGER NOT NULL,
      income_type INTEGER, source_id INTEGER, transaction_date TEXT NOT NULL,
      transaction_time TEXT, amount_cents INTEGER NOT NULL, currency TEXT NOT NULL DEFAULT 'USD',
      payment_method INTEGER, expense_category_id INTEGER, merchant TEXT,
      merchant_address TEXT, subtotal_cents INTEGER, purchase_tax_cents INTEGER,
      purchase_tip_cents INTEGER, discount_cents INTEGER, items_json TEXT,
      receipt_number TEXT, confidence REAL, status INTEGER NOT NULL DEFAULT 0,
      raw_ocr BLOB, fingerprint BLOB, note TEXT, created_at INTEGER NOT NULL,
      updated_at INTEGER,
      FOREIGN KEY (source_id, income_type) REFERENCES income_sources(id, income_type),
      FOREIGN KEY (expense_category_id) REFERENCES expense_categories(id)
    );
    CREATE TABLE monthly_finance_plans (
      month TEXT PRIMARY KEY, expected_rent_cents INTEGER NOT NULL,
      initial_credit_debt_cents INTEGER NOT NULL, payoff_goal_cents INTEGER NOT NULL,
      debt_adjustment_cents INTEGER NOT NULL, updated_at INTEGER NOT NULL
    );
    INSERT INTO monthly_finance_plans VALUES ('2026-08', 95000, 200000, 67000, 0, 1);
    CREATE INDEX idx_ledger_date ON ledger_entries(transaction_date);
    CREATE INDEX idx_ledger_type ON ledger_entries(entry_type);
    CREATE INDEX idx_ledger_income_type ON ledger_entries(income_type);
    CREATE INDEX idx_ledger_source ON ledger_entries(source_id);
    CREATE INDEX idx_ledger_category ON ledger_entries(expense_category_id);
    CREATE INDEX idx_ledger_payment_method ON ledger_entries(payment_method);
    CREATE UNIQUE INDEX unique_receipt ON ledger_entries(fingerprint)
      WHERE entry_type = 0 AND fingerprint IS NOT NULL;
    PRAGMA user_version = 1;
  `);
  database.run(
    `INSERT INTO ledger_entries (
      id, entry_uuid, entry_type, income_type, source_id, transaction_date,
      transaction_time, amount_cents, status, created_at
    ) VALUES
      (1, ?, 1, 1, 1, '2026-08-07', '12:00', 100000, 0, 10),
      (2, ?, 1, 2, 2, '2026-08-07', '22:00', 5000, 0, 11);`,
    [uuid(1), uuid(2)],
  );
  database.run(
    `INSERT INTO ledger_entries (
      id, entry_uuid, entry_type, transaction_date, amount_cents,
      payment_method, expense_category_id, status, created_at
    ) VALUES
      (3, ?, 0, '2026-08-08', 1500, 1, 2, 0, 12),
      (4, ?, 0, '2026-08-08', 2500, 2, 1, 0, 13),
      (5, ?, 0, '2026-08-09', 7500, 1, 3, 0, 14);`,
    [uuid(3), uuid(4), uuid(5)],
  );
  database.run(
    `INSERT INTO ledger_entries (
      id, entry_uuid, entry_type, transaction_date, transaction_time,
      amount_cents, payment_method, expense_category_id, merchant,
      merchant_address, subtotal_cents, purchase_tax_cents,
      purchase_tip_cents, discount_cents, items_json,
      receipt_number, confidence, status, raw_ocr, fingerprint, note,
      created_at, updated_at
    ) VALUES (?, ?, 0, '2026-08-09', '10:15', 1075, 2, 1,
      'Corner Market', '1 Main St', 1000, 75, 100, 100, ?, 'R-1', 0.91, 2,
      ?, ?, 'Reviewed', 15, 16);`,
    [
      6,
      uuid(6),
      '[["Milk",2,500,1000]]',
      new Uint8Array([79, 67, 82]),
      new Uint8Array([1, 2, 3]),
    ],
  );
  const bytes = database.export();
  database.close();
  return bytes;
}

function uuid(value: number): string {
  return `00000000-0000-4000-8000-${value.toString().padStart(12, "0")}`;
}
