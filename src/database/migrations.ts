import type { Database } from "sql.js";
import { CURRENT_SCHEMA_VERSION } from "../constants";
import { queryOne, requireNumber } from "./query";
import { readSchemaVersion } from "./schema";
import { CREATE_VIEWS_SQL, DROP_VIEWS_SQL } from "./views";

interface PreservationSnapshot {
  readonly ledgerEntryCount: number;
  readonly expenseTotalCents: number;
  readonly incomeTotalCents: number;
  readonly creditCardPaymentTotalCents: number;
  readonly receiptCount: number;
  readonly receiptItemCount: number;
  readonly depositCount: number;
  readonly sourceCount: number;
  readonly categoryCount: number;
}

export function migrateToCurrentSchema(database: Database): void {
  let version = readSchemaVersion(database);
  if (version > CURRENT_SCHEMA_VERSION) {
    throw new Error(
      `Database schema ${version.toString()} is newer than supported schema ${CURRENT_SCHEMA_VERSION.toString()}.`,
    );
  }
  while (version < CURRENT_SCHEMA_VERSION) {
    if (version === 1) migrateVersion1To2(database);
    else
      throw new Error(
        `No migration is available from database schema ${version.toString()}.`,
      );
    version = readSchemaVersion(database);
  }
}

function migrateVersion1To2(database: Database): void {
  const before = preservationSnapshot(database, "ledger_entries");
  database.run(DROP_VIEWS_SQL);
  database.run(`
    DROP INDEX IF EXISTS unique_receipt;
    DROP INDEX IF EXISTS idx_ledger_date;
    DROP INDEX IF EXISTS idx_ledger_type;
    DROP INDEX IF EXISTS idx_ledger_income_type;
    DROP INDEX IF EXISTS idx_ledger_source;
    DROP INDEX IF EXISTS idx_ledger_category;
    DROP INDEX IF EXISTS idx_ledger_payment_method;

    CREATE TABLE accounts (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
      normalized_name TEXT NOT NULL UNIQUE CHECK(length(trim(normalized_name)) BETWEEN 1 AND 120),
      account_type TEXT NOT NULL CHECK(account_type IN (
        'CHECKING', 'CASH', 'CREDIT_CARD', 'SAVINGS', 'OTHER_ASSET', 'OTHER_LIABILITY'
      )),
      institution TEXT,
      active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
      include_in_liquid_cash INTEGER NOT NULL DEFAULT 0 CHECK(include_in_liquid_cash IN (0, 1)),
      include_in_net_worth INTEGER NOT NULL DEFAULT 1 CHECK(include_in_net_worth IN (0, 1)),
      created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0),
      updated_at INTEGER CHECK(updated_at IS NULL OR (typeof(updated_at) = 'integer' AND updated_at > 0))
    );
    INSERT INTO accounts (
      id, name, normalized_name, account_type, institution,
      include_in_liquid_cash, include_in_net_worth, created_at
    ) VALUES
      (1, 'Capital One Checking', 'capital one checking', 'CHECKING', 'Capital One', 1, 1, 1),
      (2, 'Cash / Undeposited Tips', 'cash / undeposited tips', 'CASH', NULL, 1, 1, 1),
      (3, 'Capital One Credit Card', 'capital one credit card', 'CREDIT_CARD', 'Capital One', 0, 1, 1);

    CREATE TABLE account_opening_balances (
      account_id INTEGER PRIMARY KEY,
      opening_date TEXT NOT NULL CHECK(length(opening_date) = 10),
      balance_cents INTEGER NOT NULL CHECK(typeof(balance_cents) = 'integer'),
      note TEXT,
      created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0),
      updated_at INTEGER CHECK(updated_at IS NULL OR (typeof(updated_at) = 'integer' AND updated_at > 0)),
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT
    );
    CREATE TABLE finance_settings (
      key TEXT PRIMARY KEY CHECK(length(trim(key)) BETWEEN 1 AND 80),
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL CHECK(typeof(updated_at) = 'integer' AND updated_at > 0)
    );
    INSERT INTO finance_settings (key, value, updated_at)
    VALUES
      ('tracking_start_date', '2026-08-07', 1),
      ('reconciliation_tolerance_cents', '500', 1),
      ('stale_pending_days', '5', 1);

    ALTER TABLE ledger_entries RENAME TO ledger_entries_v1;
    CREATE TABLE ledger_entries (
      id INTEGER PRIMARY KEY,
      entry_uuid TEXT NOT NULL UNIQUE CHECK(length(entry_uuid) = 36),
      entry_type INTEGER NOT NULL CHECK(entry_type IN (0, 1, 2)),
      income_type INTEGER CHECK(income_type IN (1, 2, 3, 4, 5, 6, 7)),
      source_id INTEGER,
      account_id INTEGER DEFAULT 1,
      source_account_id INTEGER,
      destination_account_id INTEGER,
      transfer_uuid TEXT,
      transaction_date TEXT NOT NULL CHECK(length(transaction_date) = 10),
      transaction_time TEXT CHECK(transaction_time IS NULL OR length(transaction_time) = 5),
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
      clearing_status INTEGER NOT NULL DEFAULT 2 CHECK(clearing_status IN (0, 1, 2, 3)),
      raw_ocr BLOB,
      fingerprint BLOB,
      note TEXT,
      voided_at INTEGER CHECK(voided_at IS NULL OR (typeof(voided_at) = 'integer' AND voided_at > 0)),
      void_reason TEXT,
      created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0),
      updated_at INTEGER CHECK(updated_at IS NULL OR (typeof(updated_at) = 'integer' AND updated_at > 0)),
      FOREIGN KEY (source_id, income_type) REFERENCES income_sources(id, income_type) ON UPDATE CASCADE ON DELETE RESTRICT,
      FOREIGN KEY (expense_category_id) REFERENCES expense_categories(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      FOREIGN KEY (source_account_id) REFERENCES accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      FOREIGN KEY (destination_account_id) REFERENCES accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      CHECK((voided_at IS NULL AND void_reason IS NULL) OR
        (voided_at IS NOT NULL AND length(trim(void_reason)) > 0)),
      CHECK(
        (entry_type = 0 AND income_type IS NULL AND source_id IS NULL AND account_id IS NOT NULL AND
          source_account_id IS NULL AND destination_account_id IS NULL AND transfer_uuid IS NULL) OR
        (entry_type = 1 AND income_type IS NOT NULL AND source_id IS NOT NULL AND account_id IS NOT NULL AND
          source_account_id IS NULL AND destination_account_id IS NULL AND transfer_uuid IS NULL AND
          payment_method IS NULL AND expense_category_id IS NULL AND merchant IS NULL AND merchant_address IS NULL AND
          subtotal_cents IS NULL AND purchase_tax_cents IS NULL AND purchase_tip_cents IS NULL AND discount_cents IS NULL AND
          items_json IS NULL AND receipt_number IS NULL AND confidence IS NULL AND raw_ocr IS NULL AND fingerprint IS NULL) OR
        (entry_type = 2 AND income_type IS NULL AND source_id IS NULL AND account_id IS NULL AND
          source_account_id IS NOT NULL AND destination_account_id IS NOT NULL AND source_account_id <> destination_account_id AND
          transfer_uuid IS NOT NULL AND payment_method IS NULL AND expense_category_id IS NULL AND merchant IS NULL AND
          merchant_address IS NULL AND subtotal_cents IS NULL AND purchase_tax_cents IS NULL AND purchase_tip_cents IS NULL AND
          discount_cents IS NULL AND items_json IS NULL AND receipt_number IS NULL AND confidence IS NULL AND raw_ocr IS NULL AND
          fingerprint IS NULL)
      )
    );
    INSERT INTO ledger_entries (
      id, entry_uuid, entry_type, income_type, source_id, account_id,
      transaction_date, transaction_time, amount_cents, currency,
      payment_method, expense_category_id, merchant, merchant_address,
      subtotal_cents, purchase_tax_cents, purchase_tip_cents, discount_cents,
      items_json, receipt_number, confidence, status, clearing_status,
      raw_ocr, fingerprint, note, created_at, updated_at
    )
    SELECT e.id, e.entry_uuid, e.entry_type, e.income_type, e.source_id,
      CASE
        WHEN e.entry_type = 1 THEN 1
        WHEN e.entry_type = 0 AND e.payment_method = 2 AND
          COALESCE(c.normalized_name, '') <> 'credit card payment' THEN 3
        ELSE 1
      END,
      e.transaction_date, e.transaction_time, e.amount_cents, e.currency,
      e.payment_method, e.expense_category_id, e.merchant, e.merchant_address,
      e.subtotal_cents, e.purchase_tax_cents, e.purchase_tip_cents, e.discount_cents,
      e.items_json, e.receipt_number, e.confidence, e.status, 2,
      e.raw_ocr, e.fingerprint, e.note, e.created_at, e.updated_at
    FROM ledger_entries_v1 e
    LEFT JOIN expense_categories c ON c.id = e.expense_category_id;
    DROP TABLE ledger_entries_v1;

    CREATE TABLE ledger_entry_revisions (
      id INTEGER PRIMARY KEY,
      ledger_entry_id INTEGER NOT NULL,
      revision_number INTEGER NOT NULL CHECK(typeof(revision_number) = 'integer' AND revision_number > 0),
      previous_values_json TEXT NOT NULL CHECK(json_valid(previous_values_json)),
      changed_at INTEGER NOT NULL CHECK(typeof(changed_at) = 'integer' AND changed_at > 0),
      reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 500),
      FOREIGN KEY (ledger_entry_id) REFERENCES ledger_entries(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      UNIQUE(ledger_entry_id, revision_number)
    );

    CREATE TABLE receipt_items (
      id INTEGER PRIMARY KEY,
      ledger_entry_id INTEGER NOT NULL,
      position INTEGER NOT NULL CHECK(typeof(position) = 'integer' AND position >= 0),
      description TEXT NOT NULL CHECK(length(trim(description)) BETWEEN 1 AND 160),
      normalized_description TEXT NOT NULL CHECK(length(trim(normalized_description)) BETWEEN 1 AND 160),
      quantity REAL NOT NULL CHECK(typeof(quantity) IN ('integer', 'real') AND quantity > 0),
      unit_price_cents INTEGER CHECK(unit_price_cents IS NULL OR typeof(unit_price_cents) = 'integer'),
      total_cents INTEGER NOT NULL CHECK(typeof(total_cents) = 'integer'),
      created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0),
      updated_at INTEGER CHECK(updated_at IS NULL OR (typeof(updated_at) = 'integer' AND updated_at > 0)),
      FOREIGN KEY (ledger_entry_id) REFERENCES ledger_entries(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      UNIQUE(ledger_entry_id, position)
    );
    INSERT INTO receipt_items (
      ledger_entry_id, position, description, normalized_description,
      quantity, unit_price_cents, total_cents, created_at, updated_at
    )
    SELECT e.id, CAST(j.key AS INTEGER), json_extract(j.value, '$[0]'),
      lower(trim(json_extract(j.value, '$[0]'))), json_extract(j.value, '$[1]'),
      json_extract(j.value, '$[2]'), json_extract(j.value, '$[3]'),
      e.created_at, e.updated_at
    FROM ledger_entries e, json_each(e.items_json) j
    WHERE e.items_json IS NOT NULL;

    CREATE TABLE budget_buckets (
      id INTEGER PRIMARY KEY,
      code TEXT NOT NULL UNIQUE CHECK(code IN ('GAS', 'FOOD', 'MISCELLANEOUS', 'FIXED', 'EXCLUDED')),
      name TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
      created_at INTEGER NOT NULL, updated_at INTEGER
    );
    INSERT INTO budget_buckets (id, code, name, created_at) VALUES
      (1, 'GAS', 'Gas', 1), (2, 'FOOD', 'Food', 1),
      (3, 'MISCELLANEOUS', 'Miscellaneous', 1), (4, 'FIXED', 'Fixed', 1),
      (5, 'EXCLUDED', 'Excluded', 1);
    CREATE TABLE budget_bucket_configs (
      id INTEGER PRIMARY KEY, budget_bucket_id INTEGER NOT NULL,
      effective_start TEXT NOT NULL, effective_end TEXT,
      normal_cap_cents INTEGER NOT NULL, minimum_floor_cents INTEGER NOT NULL,
      recovery_priority INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER,
      FOREIGN KEY (budget_bucket_id) REFERENCES budget_buckets(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      UNIQUE(budget_bucket_id, effective_start),
      CHECK(minimum_floor_cents <= normal_cap_cents)
    );
    INSERT INTO budget_bucket_configs (
      budget_bucket_id, effective_start, normal_cap_cents,
      minimum_floor_cents, recovery_priority, created_at
    ) VALUES
      (1, '2026-08-03', 1500, 1000, 2, 1), (2, '2026-08-03', 7500, 5000, 3, 1),
      (3, '2026-08-03', 2000, 0, 1, 1), (4, '2026-08-03', 0, 0, 0, 1),
      (5, '2026-08-03', 0, 0, 0, 1);
    CREATE TABLE budget_category_mappings (
      id INTEGER PRIMARY KEY, expense_category_id INTEGER NOT NULL,
      budget_bucket_id INTEGER NOT NULL, effective_start TEXT NOT NULL,
      effective_end TEXT, created_at INTEGER NOT NULL, updated_at INTEGER,
      FOREIGN KEY (expense_category_id) REFERENCES expense_categories(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      FOREIGN KEY (budget_bucket_id) REFERENCES budget_buckets(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      UNIQUE(expense_category_id, effective_start)
    );
    INSERT INTO budget_category_mappings (
      expense_category_id, budget_bucket_id, effective_start, created_at
    ) VALUES (1, 2, '2000-01-01', 1), (2, 1, '2000-01-01', 1),
      (3, 5, '2000-01-01', 1), (4, 4, '2000-01-01', 1);
    CREATE TABLE budget_periods (
      id INTEGER PRIMARY KEY, week_start TEXT NOT NULL UNIQUE, week_end TEXT NOT NULL,
      completeness_state TEXT NOT NULL CHECK(completeness_state IN (
        'FULL_TRACKING', 'RECONCILED_PRETRACKING', 'PARTIAL_TRACKING', 'UNKNOWN_PRETRACKING'
      )), close_status TEXT NOT NULL DEFAULT 'OPEN' CHECK(close_status IN ('OPEN', 'RECONCILED', 'NEEDS_RECALCULATION')),
      reconciled_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER
    );
    CREATE TABLE budget_period_adjustments (
      id INTEGER PRIMARY KEY, budget_period_id INTEGER NOT NULL,
      budget_bucket_id INTEGER NOT NULL, adjustment_type TEXT NOT NULL,
      amount_cents INTEGER NOT NULL, note TEXT, created_at INTEGER NOT NULL,
      updated_at INTEGER,
      FOREIGN KEY (budget_period_id) REFERENCES budget_periods(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      FOREIGN KEY (budget_bucket_id) REFERENCES budget_buckets(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      UNIQUE(budget_period_id, budget_bucket_id, adjustment_type)
    );

    CREATE TABLE income_expectations (
      id INTEGER PRIMARY KEY, income_source_id INTEGER NOT NULL,
      income_type INTEGER NOT NULL DEFAULT 1 CHECK(income_type = 1),
      effective_start TEXT NOT NULL, effective_end TEXT,
      expected_minutes_per_week INTEGER NOT NULL,
      expected_hours_per_week REAL GENERATED ALWAYS AS (expected_minutes_per_week / 60.0) STORED,
      expected_shifts_per_week INTEGER, minutes_per_shift INTEGER,
      hours_per_shift REAL GENERATED ALWAYS AS (minutes_per_shift / 60.0) STORED,
      hourly_rate_cents INTEGER NOT NULL, minimum_tip_cents_per_shift INTEGER,
      planning_reserve_basis_points INTEGER NOT NULL,
      notes TEXT, created_at INTEGER NOT NULL, updated_at INTEGER,
      FOREIGN KEY (income_source_id, income_type) REFERENCES income_sources(id, income_type) ON UPDATE CASCADE ON DELETE RESTRICT,
      UNIQUE(income_source_id, effective_start)
    );
    CREATE TABLE work_sessions (
      id INTEGER PRIMARY KEY, session_uuid TEXT NOT NULL UNIQUE,
      income_source_id INTEGER NOT NULL, income_type INTEGER NOT NULL DEFAULT 1 CHECK(income_type = 1),
      work_date TEXT NOT NULL, start_time TEXT, end_time TEXT,
      minutes_worked INTEGER NOT NULL,
      hours_worked REAL GENERATED ALWAYS AS (minutes_worked / 60.0) STORED,
      hourly_rate_cents INTEGER NOT NULL, gross_wage_cents INTEGER NOT NULL,
      tips_earned_cents INTEGER, tips_confirmed INTEGER NOT NULL DEFAULT 0,
      scheduled_shift INTEGER NOT NULL DEFAULT 0, tip_income_ledger_entry_id INTEGER UNIQUE,
      note TEXT, created_at INTEGER NOT NULL, updated_at INTEGER,
      FOREIGN KEY (income_source_id, income_type) REFERENCES income_sources(id, income_type) ON UPDATE CASCADE ON DELETE RESTRICT,
      FOREIGN KEY (tip_income_ledger_entry_id) REFERENCES ledger_entries(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      CHECK(
        (tips_earned_cents IS NULL AND tips_confirmed = 0 AND tip_income_ledger_entry_id IS NULL) OR
        (tips_earned_cents = 0 AND tips_confirmed = 1 AND tip_income_ledger_entry_id IS NULL) OR
        (tips_earned_cents > 0 AND tips_confirmed = 1 AND tip_income_ledger_entry_id IS NOT NULL)
      )
    );
    CREATE TABLE work_schedule_patterns (
      id INTEGER PRIMARY KEY, income_source_id INTEGER NOT NULL,
      weekday INTEGER NOT NULL, expected_minutes INTEGER NOT NULL,
      start_time TEXT, effective_start TEXT NOT NULL, effective_end TEXT,
      active INTEGER NOT NULL DEFAULT 1, note TEXT, created_at INTEGER NOT NULL,
      updated_at INTEGER,
      FOREIGN KEY (income_source_id) REFERENCES income_sources(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      UNIQUE(income_source_id, weekday, effective_start)
    );

    CREATE TABLE debt_payoff_plans (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, debt_account_id INTEGER NOT NULL,
      tracking_start_date TEXT NOT NULL, target_payoff_date TEXT NOT NULL,
      latest_safe_payoff_date TEXT NOT NULL, protected_cushion_cents INTEGER NOT NULL,
      planning_tax_reserve_basis_points INTEGER NOT NULL,
      active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER,
      FOREIGN KEY (debt_account_id) REFERENCES accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT
    );
    INSERT INTO debt_payoff_plans VALUES (
      1, 'Capital One Credit Card Payoff', 3, '2026-08-07', '2026-10-30',
      '2026-11-13', 30000, 2000, 1, 1, NULL
    );
    CREATE TABLE payment_milestones (
      id INTEGER PRIMARY KEY, payoff_plan_id INTEGER NOT NULL, due_date TEXT NOT NULL,
      original_planned_amount_cents INTEGER, issuer_exact_payoff_required INTEGER NOT NULL DEFAULT 0,
      note TEXT, created_at INTEGER NOT NULL, updated_at INTEGER,
      FOREIGN KEY (payoff_plan_id) REFERENCES debt_payoff_plans(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      UNIQUE(payoff_plan_id, due_date)
    );
    INSERT INTO payment_milestones (
      payoff_plan_id, due_date, original_planned_amount_cents,
      issuer_exact_payoff_required, note, created_at
    ) VALUES
      (1, '2026-08-07', 67000, 0, NULL, 1), (1, '2026-08-21', 32600, 0, NULL, 1),
      (1, '2026-08-31', 11100, 0, NULL, 1), (1, '2026-09-04', 67000, 0, NULL, 1),
      (1, '2026-09-18', 76100, 0, NULL, 1), (1, '2026-10-02', 67000, 0, NULL, 1),
      (1, '2026-10-16', 76100, 0, NULL, 1),
      (1, '2026-10-30', NULL, 1, 'Final amount is controlled by the issuer exact payoff quote.', 1);
    CREATE TABLE payment_milestone_revisions (
      id INTEGER PRIMARY KEY, payment_milestone_id INTEGER NOT NULL,
      revision_number INTEGER NOT NULL, revised_amount_cents INTEGER,
      reason TEXT NOT NULL, note TEXT, created_at INTEGER NOT NULL,
      FOREIGN KEY (payment_milestone_id) REFERENCES payment_milestones(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      UNIQUE(payment_milestone_id, revision_number)
    );
    CREATE TABLE payment_funding_allocations (
      id INTEGER PRIMARY KEY, payment_milestone_id INTEGER NOT NULL,
      account_id INTEGER NOT NULL, amount_cents INTEGER NOT NULL,
      note TEXT, created_at INTEGER NOT NULL,
      FOREIGN KEY (payment_milestone_id) REFERENCES payment_milestones(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT
    );
    CREATE TABLE account_reconciliations (
      id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL,
      reconciliation_date TEXT NOT NULL, calculated_balance_cents INTEGER NOT NULL,
      actual_balance_cents INTEGER NOT NULL, difference_cents INTEGER NOT NULL,
      note TEXT, created_at INTEGER NOT NULL,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      UNIQUE(account_id, reconciliation_date)
    );
    CREATE TABLE account_reconciliation_adjustments (
      id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL,
      adjustment_date TEXT NOT NULL, effect_cents INTEGER NOT NULL,
      reason TEXT NOT NULL, note TEXT, created_at INTEGER NOT NULL,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT
    );
    CREATE TABLE recurring_obligations (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, cadence TEXT NOT NULL,
      interval_days INTEGER, anchor_date TEXT, expected_amount_cents INTEGER NOT NULL,
      amount_tolerance_cents INTEGER NOT NULL DEFAULT 0,
      window_before_days INTEGER NOT NULL DEFAULT 0, window_after_days INTEGER NOT NULL DEFAULT 0,
      account_id INTEGER, expense_category_id INTEGER, merchant_pattern TEXT,
      active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      FOREIGN KEY (expense_category_id) REFERENCES expense_categories(id) ON UPDATE CASCADE ON DELETE RESTRICT
    );
    INSERT INTO recurring_obligations (
      name, cadence, expected_amount_cents, amount_tolerance_cents,
      expense_category_id, active, created_at
    ) VALUES
      ('Rent / utilities', 'MONTHLY', 95000, 0, 4, 1, 1),
      ('Therapy', 'BIWEEKLY', 3000, 0, NULL, 1, 1),
      ('Psychiatry', 'MONTHLY', 3000, 0, NULL, 1, 1),
      ('Medication', 'MONTHLY', 2000, 0, NULL, 1, 1);
    CREATE TABLE expected_income_events (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, source_name TEXT, income_type INTEGER,
      expected_amount_cents INTEGER NOT NULL, amount_tolerance_cents INTEGER NOT NULL DEFAULT 0,
      window_start TEXT, window_end TEXT, one_time INTEGER NOT NULL DEFAULT 1,
      plan_allocation TEXT NOT NULL DEFAULT 'UNALLOCATED', active INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL, updated_at INTEGER
    );
    INSERT INTO expected_income_events (
      name, source_name, income_type, expected_amount_cents,
      amount_tolerance_cents, one_time, plan_allocation, active, created_at
    ) VALUES ('Mom assistance', 'Mom Help', 5, 150000, 0, 1, 'PAYOFF', 1, 1);
    CREATE TABLE canceled_charge_watchlist (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, normalized_merchant_pattern TEXT NOT NULL,
      canceled_on TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
      note TEXT, created_at INTEGER NOT NULL, updated_at INTEGER
    );
    INSERT INTO canceled_charge_watchlist (
      name, normalized_merchant_pattern, canceled_on, active, note, created_at
    ) VALUES
      ('Google Cloud', 'google cloud', '2026-08-07', 1, 'Canceled-subscription watch from payoff plan', 1),
      ('Peacock', 'peacock', '2026-08-07', 1, 'Canceled-subscription watch from payoff plan', 1);

    CREATE TABLE plan_variance_periods (
      id INTEGER PRIMARY KEY, week_start TEXT NOT NULL UNIQUE, week_end TEXT NOT NULL,
      income_variance_cents INTEGER NOT NULL, spending_variance_cents INTEGER NOT NULL,
      fixed_variance_cents INTEGER NOT NULL, other_adjustments_cents INTEGER NOT NULL,
      weekly_plan_variance_cents INTEGER NOT NULL,
      opening_unrecovered_deficit_cents INTEGER NOT NULL,
      recovered_deficit_cents INTEGER NOT NULL,
      closing_unrecovered_deficit_cents INTEGER NOT NULL,
      unallocated_surplus_cents INTEGER NOT NULL, wpr_equivalent_minutes INTEGER NOT NULL,
      recommended_next_week_baseline_cents INTEGER NOT NULL,
      note TEXT, reconciled_at INTEGER NOT NULL, needs_recalculation INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER
    );
    CREATE TABLE budget_recovery_caps (
      id INTEGER PRIMARY KEY, source_variance_period_id INTEGER NOT NULL,
      target_week_start TEXT NOT NULL, budget_bucket_id INTEGER NOT NULL,
      baseline_cap_cents INTEGER NOT NULL, adjusted_cap_cents INTEGER NOT NULL,
      recovery_amount_cents INTEGER NOT NULL, created_at INTEGER NOT NULL,
      FOREIGN KEY (source_variance_period_id) REFERENCES plan_variance_periods(id) ON UPDATE CASCADE ON DELETE CASCADE,
      FOREIGN KEY (budget_bucket_id) REFERENCES budget_buckets(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      UNIQUE(target_week_start, budget_bucket_id)
    );
    CREATE TABLE plan_variance_allocations (
      id INTEGER PRIMARY KEY, variance_period_id INTEGER NOT NULL,
      amount_cents INTEGER NOT NULL, allocation_type TEXT NOT NULL,
      payment_milestone_id INTEGER, note TEXT, created_at INTEGER NOT NULL,
      FOREIGN KEY (variance_period_id) REFERENCES plan_variance_periods(id) ON UPDATE CASCADE ON DELETE CASCADE,
      FOREIGN KEY (payment_milestone_id) REFERENCES payment_milestones(id) ON UPDATE CASCADE ON DELETE RESTRICT
    );
    CREATE TRIGGER mark_variance_dirty_after_ledger_insert AFTER INSERT ON ledger_entries BEGIN
      UPDATE plan_variance_periods SET needs_recalculation = 1
      WHERE NEW.transaction_date BETWEEN week_start AND week_end;
    END;
    CREATE TRIGGER mark_variance_dirty_after_ledger_update AFTER UPDATE ON ledger_entries BEGIN
      UPDATE plan_variance_periods SET needs_recalculation = 1
      WHERE OLD.transaction_date BETWEEN week_start AND week_end OR NEW.transaction_date BETWEEN week_start AND week_end;
    END;
    CREATE TRIGGER mark_variance_dirty_after_work_insert AFTER INSERT ON work_sessions BEGIN
      UPDATE plan_variance_periods SET needs_recalculation = 1
      WHERE NEW.work_date BETWEEN week_start AND week_end;
    END;
    CREATE TRIGGER mark_variance_dirty_after_work_update AFTER UPDATE ON work_sessions BEGIN
      UPDATE plan_variance_periods SET needs_recalculation = 1
      WHERE OLD.work_date BETWEEN week_start AND week_end OR NEW.work_date BETWEEN week_start AND week_end;
    END;

    CREATE INDEX idx_ledger_date ON ledger_entries(transaction_date);
    CREATE INDEX idx_ledger_type ON ledger_entries(entry_type);
    CREATE INDEX idx_ledger_income_type ON ledger_entries(income_type);
    CREATE INDEX idx_ledger_source ON ledger_entries(source_id);
    CREATE INDEX idx_ledger_account ON ledger_entries(account_id);
    CREATE INDEX idx_ledger_source_account ON ledger_entries(source_account_id);
    CREATE INDEX idx_ledger_destination_account ON ledger_entries(destination_account_id);
    CREATE INDEX idx_ledger_category ON ledger_entries(expense_category_id);
    CREATE INDEX idx_ledger_payment_method ON ledger_entries(payment_method);
    CREATE INDEX idx_ledger_clearing_status ON ledger_entries(clearing_status);
    CREATE INDEX idx_ledger_voided ON ledger_entries(voided_at);
    CREATE INDEX idx_account_name ON accounts(normalized_name);
    CREATE INDEX idx_receipt_items_entry ON receipt_items(ledger_entry_id);
    CREATE INDEX idx_receipt_items_normalized ON receipt_items(normalized_description);
    CREATE INDEX idx_budget_config_effective ON budget_bucket_configs(budget_bucket_id, effective_start, effective_end);
    CREATE INDEX idx_budget_mapping_category ON budget_category_mappings(expense_category_id, effective_start, effective_end);
    CREATE INDEX idx_budget_period_week ON budget_periods(week_start, week_end);
    CREATE INDEX idx_expectations_effective ON income_expectations(income_source_id, effective_start, effective_end);
    CREATE INDEX idx_work_sessions_date ON work_sessions(work_date);
    CREATE INDEX idx_work_sessions_source ON work_sessions(income_source_id, work_date);
    CREATE INDEX idx_work_schedule_effective ON work_schedule_patterns(income_source_id, effective_start, effective_end);
    CREATE INDEX idx_payoff_plan_active ON debt_payoff_plans(active);
    CREATE INDEX idx_payment_milestones_due ON payment_milestones(payoff_plan_id, due_date);
    CREATE INDEX idx_plan_variance_week ON plan_variance_periods(week_start);
    CREATE INDEX idx_plan_variance_allocation_period ON plan_variance_allocations(variance_period_id);
    CREATE INDEX idx_budget_recovery_week ON budget_recovery_caps(target_week_start, budget_bucket_id);
    CREATE INDEX idx_payment_funding_milestone ON payment_funding_allocations(payment_milestone_id);
    CREATE INDEX idx_reconciliations_account_date ON account_reconciliations(account_id, reconciliation_date);
    CREATE INDEX idx_reconciliation_adjustments_account_date ON account_reconciliation_adjustments(account_id, adjustment_date);
    CREATE INDEX idx_recurring_obligation_active ON recurring_obligations(active, anchor_date);
    CREATE INDEX idx_expected_income_window ON expected_income_events(active, window_end);
    CREATE INDEX idx_canceled_charge_active ON canceled_charge_watchlist(active, canceled_on);
    CREATE UNIQUE INDEX unique_receipt ON ledger_entries(fingerprint)
      WHERE entry_type = 0 AND fingerprint IS NOT NULL AND voided_at IS NULL;
    CREATE UNIQUE INDEX unique_transfer ON ledger_entries(transfer_uuid)
      WHERE entry_type = 2 AND transfer_uuid IS NOT NULL;
  `);
  database.run(CREATE_VIEWS_SQL);
  database.run("PRAGMA user_version = 2;");
  const after = preservationSnapshot(database, "ledger_entries");
  if (JSON.stringify(after) !== JSON.stringify(before)) {
    throw new Error(
      `Schema migration changed authoritative financial records: before=${JSON.stringify(before)} after=${JSON.stringify(after)}`,
    );
  }
  const normalizedItems = queryOne(
    database,
    "SELECT COUNT(*) AS count FROM receipt_items;",
  );
  if (
    normalizedItems === null ||
    requireNumber(normalizedItems, "count") !== before.receiptItemCount
  ) {
    throw new Error(
      "Schema migration did not backfill every recorded receipt item.",
    );
  }
}

function preservationSnapshot(
  database: Database,
  ledgerTable: "ledger_entries" | "ledger_entries_v1",
): PreservationSnapshot {
  const row = queryOne(
    database,
    `SELECT
      COUNT(*) AS ledger_entry_count,
      COALESCE(SUM(CASE WHEN e.entry_type = 0 THEN e.amount_cents ELSE 0 END), 0) AS expense_total,
      COALESCE(SUM(CASE WHEN e.entry_type = 1 THEN e.amount_cents ELSE 0 END), 0) AS income_total,
      COALESCE(SUM(CASE WHEN e.entry_type = 0 AND c.normalized_name = 'credit card payment'
        THEN e.amount_cents ELSE 0 END), 0) AS credit_card_payment_total,
      COALESCE(SUM(CASE WHEN e.fingerprint IS NOT NULL THEN 1 ELSE 0 END), 0) AS receipt_count,
      COALESCE(SUM(CASE WHEN e.items_json IS NOT NULL THEN json_array_length(e.items_json) ELSE 0 END), 0) AS receipt_item_count,
      COALESCE(SUM(CASE WHEN e.entry_type = 1 THEN 1 ELSE 0 END), 0) AS deposit_count,
      (SELECT COUNT(*) FROM income_sources) AS source_count,
      (SELECT COUNT(*) FROM expense_categories) AS category_count
    FROM ${ledgerTable} e
    LEFT JOIN expense_categories c ON c.id = e.expense_category_id;`,
  );
  if (row === null) throw new Error("Could not capture migration totals.");
  return {
    ledgerEntryCount: requireNumber(row, "ledger_entry_count"),
    expenseTotalCents: requireNumber(row, "expense_total"),
    incomeTotalCents: requireNumber(row, "income_total"),
    creditCardPaymentTotalCents: requireNumber(
      row,
      "credit_card_payment_total",
    ),
    receiptCount: requireNumber(row, "receipt_count"),
    receiptItemCount: requireNumber(row, "receipt_item_count"),
    depositCount: requireNumber(row, "deposit_count"),
    sourceCount: requireNumber(row, "source_count"),
    categoryCount: requireNumber(row, "category_count"),
  };
}
