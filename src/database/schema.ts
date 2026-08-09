import type { Database } from "sql.js";
import { CURRENT_SCHEMA_VERSION } from "../constants";
import { CREATE_VIEWS_SQL } from "./views";

const CREATE_CURRENT_SCHEMA_SQL = `
  CREATE TABLE expense_categories (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 80),
    normalized_name TEXT NOT NULL UNIQUE CHECK(length(trim(normalized_name)) BETWEEN 1 AND 80),
    created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0)
  );

  INSERT INTO expense_categories (name, normalized_name, created_at) VALUES
    ('Groceries', 'groceries', 1),
    ('Gas', 'gas', 1),
    ('Credit Card Payment', 'credit card payment', 1),
    ('Rent', 'rent', 1);

  CREATE TABLE income_sources (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
    normalized_name TEXT NOT NULL CHECK(length(trim(normalized_name)) BETWEEN 1 AND 120),
    income_type INTEGER NOT NULL CHECK(income_type IN (1, 2, 3, 4, 5, 6, 7)),
    favorite INTEGER NOT NULL DEFAULT 0 CHECK(favorite IN (0, 1)),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    note TEXT,
    created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0),
    UNIQUE(normalized_name, income_type),
    UNIQUE(id, income_type)
  );

  CREATE TABLE ledger_entries (
    id INTEGER PRIMARY KEY,
    entry_uuid TEXT NOT NULL UNIQUE CHECK(length(entry_uuid) = 36),
    entry_type INTEGER NOT NULL CHECK(entry_type IN (0, 1)),
    income_type INTEGER CHECK(income_type IN (1, 2, 3, 4, 5, 6, 7)),
    source_id INTEGER,
    transaction_date TEXT NOT NULL CHECK(
      length(transaction_date) = 10 AND
      transaction_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
    ),
    transaction_time TEXT CHECK(
      transaction_time IS NULL OR
      (length(transaction_time) = 5 AND transaction_time GLOB '[0-9][0-9]:[0-9][0-9]')
    ),
    amount_cents INTEGER NOT NULL CHECK(typeof(amount_cents) = 'integer' AND amount_cents > 0),
    currency TEXT NOT NULL DEFAULT 'USD' CHECK(length(currency) = 3 AND currency = upper(currency)),
    payment_method INTEGER CHECK(payment_method IS NULL OR payment_method IN (1, 2)),
    expense_category_id INTEGER,
    merchant TEXT,
    merchant_address TEXT,
    subtotal_cents INTEGER CHECK(subtotal_cents IS NULL OR (typeof(subtotal_cents) = 'integer' AND subtotal_cents >= 0)),
    purchase_tax_cents INTEGER CHECK(purchase_tax_cents IS NULL OR (typeof(purchase_tax_cents) = 'integer' AND purchase_tax_cents >= 0)),
    purchase_tip_cents INTEGER CHECK(purchase_tip_cents IS NULL OR (typeof(purchase_tip_cents) = 'integer' AND purchase_tip_cents >= 0)),
    discount_cents INTEGER CHECK(discount_cents IS NULL OR (typeof(discount_cents) = 'integer' AND discount_cents >= 0)),
    items_json TEXT CHECK(items_json IS NULL OR json_valid(items_json)),
    receipt_number TEXT,
    confidence REAL CHECK(confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
    status INTEGER NOT NULL DEFAULT 0 CHECK(status IN (0, 1, 2, 3)),
    raw_ocr BLOB,
    fingerprint BLOB,
    note TEXT,
    created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0),
    updated_at INTEGER CHECK(updated_at IS NULL OR (typeof(updated_at) = 'integer' AND updated_at > 0)),
    FOREIGN KEY (source_id, income_type) REFERENCES income_sources(id, income_type)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    FOREIGN KEY (expense_category_id) REFERENCES expense_categories(id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    CHECK(
      (entry_type = 0 AND income_type IS NULL AND source_id IS NULL) OR
      (
        entry_type = 1 AND income_type IS NOT NULL AND source_id IS NOT NULL AND
        payment_method IS NULL AND expense_category_id IS NULL AND merchant IS NULL AND
        merchant_address IS NULL AND subtotal_cents IS NULL AND purchase_tax_cents IS NULL AND
        purchase_tip_cents IS NULL AND discount_cents IS NULL AND items_json IS NULL AND
        receipt_number IS NULL AND confidence IS NULL AND raw_ocr IS NULL AND fingerprint IS NULL
      )
    )
  );

  CREATE TABLE monthly_finance_plans (
    month TEXT PRIMARY KEY CHECK(
      month GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND
      substr(month, 6, 2) BETWEEN '01' AND '12'
    ),
    expected_rent_cents INTEGER NOT NULL DEFAULT 95000 CHECK(typeof(expected_rent_cents) = 'integer' AND expected_rent_cents >= 0),
    initial_credit_debt_cents INTEGER NOT NULL DEFAULT 0 CHECK(typeof(initial_credit_debt_cents) = 'integer' AND initial_credit_debt_cents >= 0),
    payoff_goal_cents INTEGER NOT NULL DEFAULT 0 CHECK(typeof(payoff_goal_cents) = 'integer' AND payoff_goal_cents >= 0),
    debt_adjustment_cents INTEGER NOT NULL DEFAULT 0 CHECK(typeof(debt_adjustment_cents) = 'integer'),
    updated_at INTEGER NOT NULL CHECK(typeof(updated_at) = 'integer' AND updated_at > 0)
  );

  CREATE INDEX idx_ledger_date ON ledger_entries(transaction_date);
  CREATE INDEX idx_ledger_type ON ledger_entries(entry_type);
  CREATE INDEX idx_ledger_income_type ON ledger_entries(income_type);
  CREATE INDEX idx_ledger_source ON ledger_entries(source_id);
  CREATE INDEX idx_ledger_category ON ledger_entries(expense_category_id);
  CREATE INDEX idx_ledger_payment_method ON ledger_entries(payment_method);
  CREATE INDEX idx_source_name ON income_sources(normalized_name);
  CREATE INDEX idx_category_name ON expense_categories(normalized_name);
  CREATE UNIQUE INDEX unique_receipt ON ledger_entries(fingerprint)
    WHERE entry_type = 0 AND fingerprint IS NOT NULL;

  ${CREATE_VIEWS_SQL}
`;

export function readSchemaVersion(database: Database): number {
  const results = database.exec("PRAGMA user_version;");
  const value = results[0]?.values[0]?.[0];
  if (typeof value !== "number")
    throw new Error("Unable to read SQLite schema version.");
  return value;
}

export function createCurrentSchema(database: Database): void {
  if (readSchemaVersion(database) !== 0) {
    throw new Error("Current schema creation requires a new database.");
  }
  database.run(CREATE_CURRENT_SCHEMA_SQL);
  database.run(`PRAGMA user_version = ${CURRENT_SCHEMA_VERSION.toString()};`);
}

export function requireCurrentSchema(database: Database): void {
  const version = readSchemaVersion(database);
  if (version !== CURRENT_SCHEMA_VERSION) {
    throw new Error(
      `Database schema ${version.toString()} is incompatible with clean schema ${CURRENT_SCHEMA_VERSION.toString()}. Remove the old finances.sqlite and finances.sqlite.next, then reopen Finance Ledger.`,
    );
  }
}
