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
    opening_date TEXT NOT NULL CHECK(
      length(opening_date) = 10 AND
      opening_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
    ),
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
    clearing_status INTEGER NOT NULL DEFAULT 2 CHECK(clearing_status IN (0, 1, 2, 3)),
    raw_ocr BLOB,
    fingerprint BLOB,
    note TEXT,
    voided_at INTEGER CHECK(voided_at IS NULL OR (typeof(voided_at) = 'integer' AND voided_at > 0)),
    void_reason TEXT,
    created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0),
    updated_at INTEGER CHECK(updated_at IS NULL OR (typeof(updated_at) = 'integer' AND updated_at > 0)),
    FOREIGN KEY (source_id, income_type) REFERENCES income_sources(id, income_type)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    FOREIGN KEY (expense_category_id) REFERENCES expense_categories(id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    FOREIGN KEY (account_id) REFERENCES accounts(id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    FOREIGN KEY (source_account_id) REFERENCES accounts(id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    FOREIGN KEY (destination_account_id) REFERENCES accounts(id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    CHECK((voided_at IS NULL AND void_reason IS NULL) OR
      (voided_at IS NOT NULL AND length(trim(void_reason)) > 0)),
    CHECK(
      (
        entry_type = 0 AND income_type IS NULL AND source_id IS NULL AND
        account_id IS NOT NULL AND source_account_id IS NULL AND
        destination_account_id IS NULL AND transfer_uuid IS NULL
      ) OR
      (
        entry_type = 1 AND income_type IS NOT NULL AND source_id IS NOT NULL AND
        account_id IS NOT NULL AND source_account_id IS NULL AND
        destination_account_id IS NULL AND transfer_uuid IS NULL AND
        payment_method IS NULL AND expense_category_id IS NULL AND merchant IS NULL AND
        merchant_address IS NULL AND subtotal_cents IS NULL AND purchase_tax_cents IS NULL AND
        purchase_tip_cents IS NULL AND discount_cents IS NULL AND items_json IS NULL AND
        receipt_number IS NULL AND confidence IS NULL AND raw_ocr IS NULL AND fingerprint IS NULL
      ) OR
      (
        entry_type = 2 AND income_type IS NULL AND source_id IS NULL AND
        account_id IS NULL AND source_account_id IS NOT NULL AND
        destination_account_id IS NOT NULL AND source_account_id <> destination_account_id AND
        transfer_uuid IS NOT NULL AND payment_method IS NULL AND
        expense_category_id IS NULL AND merchant IS NULL AND merchant_address IS NULL AND
        subtotal_cents IS NULL AND purchase_tax_cents IS NULL AND purchase_tip_cents IS NULL AND
        discount_cents IS NULL AND items_json IS NULL AND receipt_number IS NULL AND
        confidence IS NULL AND raw_ocr IS NULL AND fingerprint IS NULL
      )
    )
  );

  CREATE TABLE ledger_entry_revisions (
    id INTEGER PRIMARY KEY,
    ledger_entry_id INTEGER NOT NULL,
    revision_number INTEGER NOT NULL CHECK(typeof(revision_number) = 'integer' AND revision_number > 0),
    previous_values_json TEXT NOT NULL CHECK(json_valid(previous_values_json)),
    changed_at INTEGER NOT NULL CHECK(typeof(changed_at) = 'integer' AND changed_at > 0),
    reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 500),
    FOREIGN KEY (ledger_entry_id) REFERENCES ledger_entries(id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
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
    FOREIGN KEY (ledger_entry_id) REFERENCES ledger_entries(id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    UNIQUE(ledger_entry_id, position)
  );

  CREATE TABLE budget_buckets (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE CHECK(code IN ('GAS', 'FOOD', 'MISCELLANEOUS', 'FIXED', 'EXCLUDED')),
    name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 80),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0),
    updated_at INTEGER CHECK(updated_at IS NULL OR (typeof(updated_at) = 'integer' AND updated_at > 0))
  );

  INSERT INTO budget_buckets (id, code, name, created_at) VALUES
    (1, 'GAS', 'Gas', 1),
    (2, 'FOOD', 'Food', 1),
    (3, 'MISCELLANEOUS', 'Miscellaneous', 1),
    (4, 'FIXED', 'Fixed', 1),
    (5, 'EXCLUDED', 'Excluded', 1);

  CREATE TABLE budget_bucket_configs (
    id INTEGER PRIMARY KEY,
    budget_bucket_id INTEGER NOT NULL,
    effective_start TEXT NOT NULL CHECK(length(effective_start) = 10),
    effective_end TEXT CHECK(effective_end IS NULL OR length(effective_end) = 10),
    normal_cap_cents INTEGER NOT NULL CHECK(typeof(normal_cap_cents) = 'integer' AND normal_cap_cents >= 0),
    minimum_floor_cents INTEGER NOT NULL CHECK(typeof(minimum_floor_cents) = 'integer' AND minimum_floor_cents >= 0),
    recovery_priority INTEGER NOT NULL CHECK(typeof(recovery_priority) = 'integer' AND recovery_priority >= 0),
    created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0),
    updated_at INTEGER CHECK(updated_at IS NULL OR (typeof(updated_at) = 'integer' AND updated_at > 0)),
    FOREIGN KEY (budget_bucket_id) REFERENCES budget_buckets(id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    UNIQUE(budget_bucket_id, effective_start),
    CHECK(minimum_floor_cents <= normal_cap_cents),
    CHECK(effective_end IS NULL OR effective_end >= effective_start)
  );

  INSERT INTO budget_bucket_configs (
    budget_bucket_id, effective_start, normal_cap_cents,
    minimum_floor_cents, recovery_priority, created_at
  ) VALUES
    (1, '2026-08-03', 1500, 1000, 2, 1),
    (2, '2026-08-03', 7500, 5000, 3, 1),
    (3, '2026-08-03', 2000, 0, 1, 1),
    (4, '2026-08-03', 0, 0, 0, 1),
    (5, '2026-08-03', 0, 0, 0, 1);

  CREATE TABLE budget_category_mappings (
    id INTEGER PRIMARY KEY,
    expense_category_id INTEGER NOT NULL,
    budget_bucket_id INTEGER NOT NULL,
    effective_start TEXT NOT NULL CHECK(length(effective_start) = 10),
    effective_end TEXT CHECK(effective_end IS NULL OR length(effective_end) = 10),
    created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0),
    updated_at INTEGER CHECK(updated_at IS NULL OR (typeof(updated_at) = 'integer' AND updated_at > 0)),
    FOREIGN KEY (expense_category_id) REFERENCES expense_categories(id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    FOREIGN KEY (budget_bucket_id) REFERENCES budget_buckets(id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    UNIQUE(expense_category_id, effective_start),
    CHECK(effective_end IS NULL OR effective_end >= effective_start)
  );

  INSERT INTO budget_category_mappings (
    expense_category_id, budget_bucket_id, effective_start, created_at
  ) VALUES
    (1, 2, '2000-01-01', 1),
    (2, 1, '2000-01-01', 1),
    (3, 5, '2000-01-01', 1),
    (4, 4, '2000-01-01', 1);

  CREATE TABLE budget_periods (
    id INTEGER PRIMARY KEY,
    week_start TEXT NOT NULL UNIQUE CHECK(length(week_start) = 10),
    week_end TEXT NOT NULL CHECK(length(week_end) = 10 AND week_end >= week_start),
    completeness_state TEXT NOT NULL CHECK(completeness_state IN (
      'FULL_TRACKING', 'RECONCILED_PRETRACKING', 'PARTIAL_TRACKING', 'UNKNOWN_PRETRACKING'
    )),
    close_status TEXT NOT NULL DEFAULT 'OPEN' CHECK(close_status IN ('OPEN', 'RECONCILED', 'NEEDS_RECALCULATION')),
    reconciled_at INTEGER CHECK(reconciled_at IS NULL OR (typeof(reconciled_at) = 'integer' AND reconciled_at > 0)),
    created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0),
    updated_at INTEGER CHECK(updated_at IS NULL OR (typeof(updated_at) = 'integer' AND updated_at > 0))
  );

  CREATE TABLE budget_period_adjustments (
    id INTEGER PRIMARY KEY,
    budget_period_id INTEGER NOT NULL,
    budget_bucket_id INTEGER NOT NULL,
    adjustment_type TEXT NOT NULL CHECK(adjustment_type = 'PRETRACKING_SPENDING'),
    amount_cents INTEGER NOT NULL CHECK(typeof(amount_cents) = 'integer' AND amount_cents >= 0),
    note TEXT,
    created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0),
    updated_at INTEGER CHECK(updated_at IS NULL OR (typeof(updated_at) = 'integer' AND updated_at > 0)),
    FOREIGN KEY (budget_period_id) REFERENCES budget_periods(id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    FOREIGN KEY (budget_bucket_id) REFERENCES budget_buckets(id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    UNIQUE(budget_period_id, budget_bucket_id, adjustment_type)
  );

  CREATE TABLE income_expectations (
    id INTEGER PRIMARY KEY,
    income_source_id INTEGER NOT NULL,
    income_type INTEGER NOT NULL DEFAULT 1 CHECK(income_type = 1),
    effective_start TEXT NOT NULL CHECK(length(effective_start) = 10),
    effective_end TEXT CHECK(effective_end IS NULL OR length(effective_end) = 10),
    expected_minutes_per_week INTEGER NOT NULL CHECK(typeof(expected_minutes_per_week) = 'integer' AND expected_minutes_per_week >= 0),
    expected_hours_per_week REAL GENERATED ALWAYS AS (expected_minutes_per_week / 60.0) STORED,
    expected_shifts_per_week INTEGER CHECK(expected_shifts_per_week IS NULL OR (typeof(expected_shifts_per_week) = 'integer' AND expected_shifts_per_week >= 0)),
    minutes_per_shift INTEGER CHECK(minutes_per_shift IS NULL OR (typeof(minutes_per_shift) = 'integer' AND minutes_per_shift > 0)),
    hours_per_shift REAL GENERATED ALWAYS AS (minutes_per_shift / 60.0) STORED,
    hourly_rate_cents INTEGER NOT NULL CHECK(typeof(hourly_rate_cents) = 'integer' AND hourly_rate_cents >= 0),
    minimum_tip_cents_per_shift INTEGER CHECK(minimum_tip_cents_per_shift IS NULL OR (typeof(minimum_tip_cents_per_shift) = 'integer' AND minimum_tip_cents_per_shift >= 0)),
    planning_reserve_basis_points INTEGER NOT NULL CHECK(typeof(planning_reserve_basis_points) = 'integer' AND planning_reserve_basis_points BETWEEN 0 AND 10000),
    notes TEXT,
    created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0),
    updated_at INTEGER CHECK(updated_at IS NULL OR (typeof(updated_at) = 'integer' AND updated_at > 0)),
    FOREIGN KEY (income_source_id, income_type) REFERENCES income_sources(id, income_type)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    UNIQUE(income_source_id, effective_start),
    CHECK(effective_end IS NULL OR effective_end >= effective_start)
  );

  CREATE TABLE work_sessions (
    id INTEGER PRIMARY KEY,
    session_uuid TEXT NOT NULL UNIQUE CHECK(length(session_uuid) = 36),
    income_source_id INTEGER NOT NULL,
    income_type INTEGER NOT NULL DEFAULT 1 CHECK(income_type = 1),
    work_date TEXT NOT NULL CHECK(length(work_date) = 10),
    start_time TEXT CHECK(start_time IS NULL OR length(start_time) = 5),
    end_time TEXT CHECK(end_time IS NULL OR length(end_time) = 5),
    minutes_worked INTEGER NOT NULL CHECK(typeof(minutes_worked) = 'integer' AND minutes_worked > 0),
    hours_worked REAL GENERATED ALWAYS AS (minutes_worked / 60.0) STORED,
    hourly_rate_cents INTEGER NOT NULL CHECK(typeof(hourly_rate_cents) = 'integer' AND hourly_rate_cents >= 0),
    gross_wage_cents INTEGER NOT NULL CHECK(typeof(gross_wage_cents) = 'integer' AND gross_wage_cents >= 0),
    tips_earned_cents INTEGER CHECK(tips_earned_cents IS NULL OR (typeof(tips_earned_cents) = 'integer' AND tips_earned_cents >= 0)),
    tips_confirmed INTEGER NOT NULL DEFAULT 0 CHECK(tips_confirmed IN (0, 1)),
    scheduled_shift INTEGER NOT NULL DEFAULT 0 CHECK(scheduled_shift IN (0, 1)),
    tip_income_ledger_entry_id INTEGER UNIQUE,
    note TEXT,
    created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0),
    updated_at INTEGER CHECK(updated_at IS NULL OR (typeof(updated_at) = 'integer' AND updated_at > 0)),
    FOREIGN KEY (income_source_id, income_type) REFERENCES income_sources(id, income_type)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    FOREIGN KEY (tip_income_ledger_entry_id) REFERENCES ledger_entries(id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    CHECK(
      (tips_earned_cents IS NULL AND tips_confirmed = 0 AND tip_income_ledger_entry_id IS NULL) OR
      (tips_earned_cents = 0 AND tips_confirmed = 1 AND tip_income_ledger_entry_id IS NULL) OR
      (tips_earned_cents > 0 AND tips_confirmed = 1 AND tip_income_ledger_entry_id IS NOT NULL)
    )
  );

  CREATE TABLE work_schedule_patterns (
    id INTEGER PRIMARY KEY,
    income_source_id INTEGER NOT NULL,
    weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6),
    expected_minutes INTEGER NOT NULL CHECK(typeof(expected_minutes) = 'integer' AND expected_minutes > 0),
    start_time TEXT,
    effective_start TEXT NOT NULL CHECK(length(effective_start) = 10),
    effective_end TEXT CHECK(effective_end IS NULL OR length(effective_end) = 10),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    note TEXT,
    created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0),
    updated_at INTEGER CHECK(updated_at IS NULL OR (typeof(updated_at) = 'integer' AND updated_at > 0)),
    FOREIGN KEY (income_source_id) REFERENCES income_sources(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    UNIQUE(income_source_id, weekday, effective_start),
    CHECK(effective_end IS NULL OR effective_end >= effective_start)
  );

  CREATE TABLE debt_payoff_plans (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
    debt_account_id INTEGER NOT NULL,
    tracking_start_date TEXT NOT NULL CHECK(length(tracking_start_date) = 10),
    target_payoff_date TEXT NOT NULL CHECK(length(target_payoff_date) = 10),
    latest_safe_payoff_date TEXT NOT NULL CHECK(length(latest_safe_payoff_date) = 10),
    protected_cushion_cents INTEGER NOT NULL CHECK(typeof(protected_cushion_cents) = 'integer' AND protected_cushion_cents >= 0),
    planning_tax_reserve_basis_points INTEGER NOT NULL CHECK(typeof(planning_tax_reserve_basis_points) = 'integer' AND planning_tax_reserve_basis_points BETWEEN 0 AND 10000),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0),
    updated_at INTEGER CHECK(updated_at IS NULL OR (typeof(updated_at) = 'integer' AND updated_at > 0)),
    FOREIGN KEY (debt_account_id) REFERENCES accounts(id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    CHECK(latest_safe_payoff_date >= target_payoff_date)
  );

  INSERT INTO debt_payoff_plans (
    id, name, debt_account_id, tracking_start_date, target_payoff_date,
    latest_safe_payoff_date, protected_cushion_cents,
    planning_tax_reserve_basis_points, active, created_at
  ) VALUES (
    1, 'Capital One Credit Card Payoff', 3, '2026-08-07', '2026-10-30',
    '2026-11-13', 30000, 2000, 1, 1
  );

  CREATE TABLE payment_milestones (
    id INTEGER PRIMARY KEY,
    payoff_plan_id INTEGER NOT NULL,
    due_date TEXT NOT NULL CHECK(length(due_date) = 10),
    original_planned_amount_cents INTEGER CHECK(original_planned_amount_cents IS NULL OR (typeof(original_planned_amount_cents) = 'integer' AND original_planned_amount_cents >= 0)),
    issuer_exact_payoff_required INTEGER NOT NULL DEFAULT 0 CHECK(issuer_exact_payoff_required IN (0, 1)),
    note TEXT,
    created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0),
    updated_at INTEGER CHECK(updated_at IS NULL OR (typeof(updated_at) = 'integer' AND updated_at > 0)),
    FOREIGN KEY (payoff_plan_id) REFERENCES debt_payoff_plans(id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    UNIQUE(payoff_plan_id, due_date),
    CHECK(original_planned_amount_cents IS NOT NULL OR issuer_exact_payoff_required = 1)
  );

  INSERT INTO payment_milestones (
    payoff_plan_id, due_date, original_planned_amount_cents,
    issuer_exact_payoff_required, note, created_at
  ) VALUES
    (1, '2026-08-07', 67000, 0, NULL, 1),
    (1, '2026-08-21', 32600, 0, NULL, 1),
    (1, '2026-08-31', 11100, 0, NULL, 1),
    (1, '2026-09-04', 67000, 0, NULL, 1),
    (1, '2026-09-18', 76100, 0, NULL, 1),
    (1, '2026-10-02', 67000, 0, NULL, 1),
    (1, '2026-10-16', 76100, 0, NULL, 1),
    (1, '2026-10-30', NULL, 1, 'Final amount is controlled by the issuer exact payoff quote.', 1);

  CREATE TABLE payment_milestone_revisions (
    id INTEGER PRIMARY KEY,
    payment_milestone_id INTEGER NOT NULL,
    revision_number INTEGER NOT NULL CHECK(typeof(revision_number) = 'integer' AND revision_number > 0),
    revised_amount_cents INTEGER CHECK(revised_amount_cents IS NULL OR (typeof(revised_amount_cents) = 'integer' AND revised_amount_cents >= 0)),
    reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 500),
    note TEXT,
    created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0),
    FOREIGN KEY (payment_milestone_id) REFERENCES payment_milestones(id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    UNIQUE(payment_milestone_id, revision_number)
  );

  CREATE TABLE payment_funding_allocations (
    id INTEGER PRIMARY KEY,
    payment_milestone_id INTEGER NOT NULL,
    account_id INTEGER NOT NULL,
    amount_cents INTEGER NOT NULL CHECK(typeof(amount_cents) = 'integer' AND amount_cents > 0),
    note TEXT,
    created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0),
    FOREIGN KEY (payment_milestone_id) REFERENCES payment_milestones(id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    FOREIGN KEY (account_id) REFERENCES accounts(id)
      ON UPDATE CASCADE ON DELETE RESTRICT
  );

  CREATE TABLE account_reconciliations (
    id INTEGER PRIMARY KEY,
    account_id INTEGER NOT NULL,
    reconciliation_date TEXT NOT NULL CHECK(length(reconciliation_date) = 10),
    calculated_balance_cents INTEGER NOT NULL CHECK(typeof(calculated_balance_cents) = 'integer'),
    actual_balance_cents INTEGER NOT NULL CHECK(typeof(actual_balance_cents) = 'integer'),
    difference_cents INTEGER NOT NULL CHECK(typeof(difference_cents) = 'integer'),
    note TEXT,
    created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0),
    FOREIGN KEY (account_id) REFERENCES accounts(id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    UNIQUE(account_id, reconciliation_date)
  );

  CREATE TABLE account_reconciliation_adjustments (
    id INTEGER PRIMARY KEY,
    account_id INTEGER NOT NULL,
    adjustment_date TEXT NOT NULL CHECK(length(adjustment_date) = 10),
    effect_cents INTEGER NOT NULL CHECK(typeof(effect_cents) = 'integer' AND effect_cents <> 0),
    reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 500),
    note TEXT,
    created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0),
    FOREIGN KEY (account_id) REFERENCES accounts(id)
      ON UPDATE CASCADE ON DELETE RESTRICT
  );

  CREATE TABLE recurring_obligations (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
    cadence TEXT NOT NULL CHECK(cadence IN ('WEEKLY', 'BIWEEKLY', 'MONTHLY', 'CUSTOM')),
    interval_days INTEGER CHECK(interval_days IS NULL OR (typeof(interval_days) = 'integer' AND interval_days > 0)),
    anchor_date TEXT CHECK(anchor_date IS NULL OR length(anchor_date) = 10),
    expected_amount_cents INTEGER NOT NULL CHECK(typeof(expected_amount_cents) = 'integer' AND expected_amount_cents >= 0),
    amount_tolerance_cents INTEGER NOT NULL DEFAULT 0 CHECK(typeof(amount_tolerance_cents) = 'integer' AND amount_tolerance_cents >= 0),
    window_before_days INTEGER NOT NULL DEFAULT 0 CHECK(typeof(window_before_days) = 'integer' AND window_before_days >= 0),
    window_after_days INTEGER NOT NULL DEFAULT 0 CHECK(typeof(window_after_days) = 'integer' AND window_after_days >= 0),
    account_id INTEGER,
    expense_category_id INTEGER,
    merchant_pattern TEXT,
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0),
    updated_at INTEGER CHECK(updated_at IS NULL OR (typeof(updated_at) = 'integer' AND updated_at > 0)),
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    FOREIGN KEY (expense_category_id) REFERENCES expense_categories(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    CHECK(cadence <> 'CUSTOM' OR interval_days IS NOT NULL)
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
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
    source_name TEXT,
    income_type INTEGER CHECK(income_type IS NULL OR income_type IN (1, 2, 3, 4, 5, 6, 7)),
    expected_amount_cents INTEGER NOT NULL CHECK(typeof(expected_amount_cents) = 'integer' AND expected_amount_cents >= 0),
    amount_tolerance_cents INTEGER NOT NULL DEFAULT 0 CHECK(typeof(amount_tolerance_cents) = 'integer' AND amount_tolerance_cents >= 0),
    window_start TEXT CHECK(window_start IS NULL OR length(window_start) = 10),
    window_end TEXT CHECK(window_end IS NULL OR length(window_end) = 10),
    one_time INTEGER NOT NULL DEFAULT 1 CHECK(one_time IN (0, 1)),
    plan_allocation TEXT NOT NULL DEFAULT 'UNALLOCATED' CHECK(plan_allocation IN ('PAYOFF', 'CUSHION', 'OBLIGATION', 'UNALLOCATED')),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0),
    updated_at INTEGER CHECK(updated_at IS NULL OR (typeof(updated_at) = 'integer' AND updated_at > 0)),
    CHECK(window_end IS NULL OR window_start IS NULL OR window_end >= window_start)
  );

  INSERT INTO expected_income_events (
    name, source_name, income_type, expected_amount_cents,
    amount_tolerance_cents, one_time, plan_allocation, active, created_at
  ) VALUES ('Mom assistance', 'Mom Help', 5, 150000, 0, 1, 'PAYOFF', 1, 1);

  CREATE TABLE canceled_charge_watchlist (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
    normalized_merchant_pattern TEXT NOT NULL CHECK(length(trim(normalized_merchant_pattern)) BETWEEN 1 AND 160),
    canceled_on TEXT NOT NULL CHECK(length(canceled_on) = 10),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    note TEXT,
    created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0),
    updated_at INTEGER CHECK(updated_at IS NULL OR (typeof(updated_at) = 'integer' AND updated_at > 0))
  );

  INSERT INTO canceled_charge_watchlist (
    name, normalized_merchant_pattern, canceled_on, active, note, created_at
  ) VALUES
    ('Google Cloud', 'google cloud', '2026-08-07', 1, 'Canceled-subscription watch from payoff plan', 1),
    ('Peacock', 'peacock', '2026-08-07', 1, 'Canceled-subscription watch from payoff plan', 1);

  CREATE TABLE plan_variance_periods (
    id INTEGER PRIMARY KEY,
    week_start TEXT NOT NULL UNIQUE CHECK(length(week_start) = 10),
    week_end TEXT NOT NULL CHECK(length(week_end) = 10),
    income_variance_cents INTEGER NOT NULL CHECK(typeof(income_variance_cents) = 'integer'),
    spending_variance_cents INTEGER NOT NULL CHECK(typeof(spending_variance_cents) = 'integer'),
    fixed_variance_cents INTEGER NOT NULL CHECK(typeof(fixed_variance_cents) = 'integer'),
    other_adjustments_cents INTEGER NOT NULL CHECK(typeof(other_adjustments_cents) = 'integer'),
    weekly_plan_variance_cents INTEGER NOT NULL CHECK(typeof(weekly_plan_variance_cents) = 'integer'),
    opening_unrecovered_deficit_cents INTEGER NOT NULL CHECK(typeof(opening_unrecovered_deficit_cents) = 'integer' AND opening_unrecovered_deficit_cents >= 0),
    recovered_deficit_cents INTEGER NOT NULL CHECK(typeof(recovered_deficit_cents) = 'integer' AND recovered_deficit_cents >= 0),
    closing_unrecovered_deficit_cents INTEGER NOT NULL CHECK(typeof(closing_unrecovered_deficit_cents) = 'integer' AND closing_unrecovered_deficit_cents >= 0),
    unallocated_surplus_cents INTEGER NOT NULL CHECK(typeof(unallocated_surplus_cents) = 'integer' AND unallocated_surplus_cents >= 0),
    wpr_equivalent_minutes INTEGER NOT NULL CHECK(typeof(wpr_equivalent_minutes) = 'integer' AND wpr_equivalent_minutes >= 0),
    recommended_next_week_baseline_cents INTEGER NOT NULL CHECK(typeof(recommended_next_week_baseline_cents) = 'integer' AND recommended_next_week_baseline_cents >= 0),
    note TEXT,
    reconciled_at INTEGER NOT NULL CHECK(typeof(reconciled_at) = 'integer' AND reconciled_at > 0),
    needs_recalculation INTEGER NOT NULL DEFAULT 0 CHECK(needs_recalculation IN (0, 1)),
    updated_at INTEGER CHECK(updated_at IS NULL OR (typeof(updated_at) = 'integer' AND updated_at > 0)),
    CHECK(week_end >= week_start),
    CHECK(weekly_plan_variance_cents = income_variance_cents + spending_variance_cents + fixed_variance_cents + other_adjustments_cents)
  );

  CREATE TABLE budget_recovery_caps (
    id INTEGER PRIMARY KEY,
    source_variance_period_id INTEGER NOT NULL,
    target_week_start TEXT NOT NULL CHECK(length(target_week_start) = 10),
    budget_bucket_id INTEGER NOT NULL,
    baseline_cap_cents INTEGER NOT NULL CHECK(typeof(baseline_cap_cents) = 'integer' AND baseline_cap_cents >= 0),
    adjusted_cap_cents INTEGER NOT NULL CHECK(typeof(adjusted_cap_cents) = 'integer' AND adjusted_cap_cents >= 0),
    recovery_amount_cents INTEGER NOT NULL CHECK(typeof(recovery_amount_cents) = 'integer' AND recovery_amount_cents >= 0),
    created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0),
    FOREIGN KEY (source_variance_period_id) REFERENCES plan_variance_periods(id)
      ON UPDATE CASCADE ON DELETE CASCADE,
    FOREIGN KEY (budget_bucket_id) REFERENCES budget_buckets(id)
      ON UPDATE CASCADE ON DELETE RESTRICT,
    UNIQUE(target_week_start, budget_bucket_id),
    CHECK(adjusted_cap_cents <= baseline_cap_cents),
    CHECK(recovery_amount_cents = baseline_cap_cents - adjusted_cap_cents)
  );

  CREATE TABLE plan_variance_allocations (
    id INTEGER PRIMARY KEY,
    variance_period_id INTEGER NOT NULL,
    amount_cents INTEGER NOT NULL CHECK(typeof(amount_cents) = 'integer' AND amount_cents > 0),
    allocation_type TEXT NOT NULL CHECK(allocation_type IN ('RECOVERY', 'EXTRA_DEBT_PAYMENT', 'MILESTONE_ADJUSTMENT', 'OTHER')),
    payment_milestone_id INTEGER,
    note TEXT,
    created_at INTEGER NOT NULL CHECK(typeof(created_at) = 'integer' AND created_at > 0),
    FOREIGN KEY (variance_period_id) REFERENCES plan_variance_periods(id)
      ON UPDATE CASCADE ON DELETE CASCADE,
    FOREIGN KEY (payment_milestone_id) REFERENCES payment_milestones(id)
      ON UPDATE CASCADE ON DELETE RESTRICT
  );

  CREATE TRIGGER mark_variance_dirty_after_ledger_insert
  AFTER INSERT ON ledger_entries
  BEGIN
    UPDATE plan_variance_periods SET needs_recalculation = 1
    WHERE NEW.transaction_date BETWEEN week_start AND week_end;
  END;

  CREATE TRIGGER mark_variance_dirty_after_ledger_update
  AFTER UPDATE ON ledger_entries
  BEGIN
    UPDATE plan_variance_periods SET needs_recalculation = 1
    WHERE OLD.transaction_date BETWEEN week_start AND week_end
       OR NEW.transaction_date BETWEEN week_start AND week_end;
  END;

  CREATE TRIGGER mark_variance_dirty_after_work_insert
  AFTER INSERT ON work_sessions
  BEGIN
    UPDATE plan_variance_periods SET needs_recalculation = 1
    WHERE NEW.work_date BETWEEN week_start AND week_end;
  END;

  CREATE TRIGGER mark_variance_dirty_after_work_update
  AFTER UPDATE ON work_sessions
  BEGIN
    UPDATE plan_variance_periods SET needs_recalculation = 1
    WHERE OLD.work_date BETWEEN week_start AND week_end
       OR NEW.work_date BETWEEN week_start AND week_end;
  END;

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
  CREATE INDEX idx_ledger_account ON ledger_entries(account_id);
  CREATE INDEX idx_ledger_source_account ON ledger_entries(source_account_id);
  CREATE INDEX idx_ledger_destination_account ON ledger_entries(destination_account_id);
  CREATE INDEX idx_ledger_category ON ledger_entries(expense_category_id);
  CREATE INDEX idx_ledger_payment_method ON ledger_entries(payment_method);
  CREATE INDEX idx_ledger_clearing_status ON ledger_entries(clearing_status);
  CREATE INDEX idx_ledger_voided ON ledger_entries(voided_at);
  CREATE INDEX idx_source_name ON income_sources(normalized_name);
  CREATE INDEX idx_category_name ON expense_categories(normalized_name);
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
      `Database schema ${version.toString()} requires migration to schema ${CURRENT_SCHEMA_VERSION.toString()} on the iPhone writer.`,
    );
  }
}
