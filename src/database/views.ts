export const DROP_VIEWS_SQL = `
DROP VIEW IF EXISTS account_reconciliation_status;
DROP VIEW IF EXISTS payoff_variance_analytics;
DROP VIEW IF EXISTS work_source_analytics;
DROP VIEW IF EXISTS receipt_item_summary;
DROP VIEW IF EXISTS merchant_analytics;
DROP VIEW IF EXISTS spending_analytics;
DROP VIEW IF EXISTS weekly_plan_variance;
DROP VIEW IF EXISTS payment_milestone_effective;
DROP VIEW IF EXISTS weekly_variable_spending;
DROP VIEW IF EXISTS weekly_income_expectation;
DROP VIEW IF EXISTS weekly_work_summary;
DROP VIEW IF EXISTS tip_shift_analytics;
DROP VIEW IF EXISTS work_session_summary;
DROP VIEW IF EXISTS account_balances;
DROP VIEW IF EXISTS account_ledger;
DROP VIEW IF EXISTS debt_payments;
DROP VIEW IF EXISTS account_transfers;
DROP VIEW IF EXISTS economic_expenses;
DROP VIEW IF EXISTS receipt_item_analytics;
DROP VIEW IF EXISTS items;
DROP VIEW IF EXISTS ledger;
DROP VIEW IF EXISTS tip_income;
DROP VIEW IF EXISTS work_income;
DROP VIEW IF EXISTS deposits;
DROP VIEW IF EXISTS expenses;
`;

export const CREATE_VIEWS_SQL = `
${DROP_VIEWS_SQL}

CREATE VIEW expenses AS
SELECT e.*, c.name AS expense_category_name
FROM ledger_entries e
LEFT JOIN expense_categories c ON c.id = e.expense_category_id
WHERE e.entry_type = 0 AND e.voided_at IS NULL;

CREATE VIEW economic_expenses AS
SELECT e.*, c.name AS expense_category_name
FROM ledger_entries e
LEFT JOIN expense_categories c ON c.id = e.expense_category_id
WHERE e.entry_type = 0 AND e.voided_at IS NULL
  AND COALESCE(c.normalized_name, '') <> 'credit card payment';

CREATE VIEW deposits AS
SELECT e.*, s.name AS source_name
FROM ledger_entries e
JOIN income_sources s ON s.id = e.source_id
WHERE e.entry_type = 1 AND e.voided_at IS NULL;

CREATE VIEW work_income AS
SELECT e.*, s.name AS source_name
FROM ledger_entries e
JOIN income_sources s ON s.id = e.source_id
WHERE e.entry_type = 1 AND e.income_type = 1 AND e.voided_at IS NULL;

CREATE VIEW tip_income AS
SELECT e.*, s.name AS source_name
FROM ledger_entries e
JOIN income_sources s ON s.id = e.source_id
WHERE e.entry_type = 1 AND e.income_type = 2 AND e.voided_at IS NULL;

CREATE VIEW account_transfers AS
SELECT e.*,
  source.name AS source_account_name,
  destination.name AS destination_account_name
FROM ledger_entries e
JOIN accounts source ON source.id = e.source_account_id
JOIN accounts destination ON destination.id = e.destination_account_id
WHERE e.entry_type = 2 AND e.voided_at IS NULL;

CREATE VIEW debt_payments AS
SELECT e.id AS ledger_entry_id, e.entry_uuid, e.transaction_date,
  e.transaction_time, e.amount_cents, e.clearing_status, e.note,
  e.account_id AS source_account_id, NULL AS destination_account_id,
  1 AS historical_compatibility
FROM ledger_entries e
JOIN expense_categories c ON c.id = e.expense_category_id
WHERE e.entry_type = 0 AND e.voided_at IS NULL
  AND c.normalized_name = 'credit card payment'
UNION ALL
SELECT e.id, e.entry_uuid, e.transaction_date, e.transaction_time,
  e.amount_cents, e.clearing_status, e.note, e.source_account_id,
  e.destination_account_id, 0
FROM ledger_entries e
JOIN accounts destination ON destination.id = e.destination_account_id
WHERE e.entry_type = 2 AND e.voided_at IS NULL
  AND destination.account_type = 'CREDIT_CARD';

CREATE VIEW ledger AS
SELECT e.*,
  CASE
    WHEN e.entry_type = 1 THEN e.amount_cents
    WHEN e.entry_type = 0 AND COALESCE(c.normalized_name, '') <> 'credit card payment'
      THEN -e.amount_cents
    ELSE 0
  END AS signed_amount_cents
FROM ledger_entries e
LEFT JOIN expense_categories c ON c.id = e.expense_category_id
WHERE e.voided_at IS NULL;

CREATE VIEW items AS
SELECT
  i.ledger_entry_id AS transaction_id,
  i.description,
  i.quantity,
  i.unit_price_cents,
  i.total_cents
FROM receipt_items i
JOIN ledger_entries e ON e.id = i.ledger_entry_id
WHERE e.entry_type = 0 AND e.voided_at IS NULL;

CREATE VIEW receipt_item_analytics AS
SELECT i.*, e.transaction_date, e.transaction_time, e.merchant,
  e.expense_category_id, c.name AS expense_category_name,
  e.account_id, e.clearing_status
FROM receipt_items i
JOIN ledger_entries e ON e.id = i.ledger_entry_id
LEFT JOIN expense_categories c ON c.id = e.expense_category_id
WHERE e.entry_type = 0 AND e.voided_at IS NULL;

CREATE VIEW spending_analytics AS
SELECT e.id AS ledger_entry_id, e.entry_uuid, e.transaction_date,
  e.amount_cents, e.merchant, e.expense_category_id,
  c.name AS expense_category_name,
  COALESCE((SELECT b.code FROM budget_category_mappings m
    JOIN budget_buckets b ON b.id = m.budget_bucket_id
    WHERE m.expense_category_id = e.expense_category_id
      AND m.effective_start <= e.transaction_date
      AND (m.effective_end IS NULL OR m.effective_end >= e.transaction_date)
    ORDER BY m.effective_start DESC LIMIT 1), 'UNMAPPED') AS budget_bucket,
  date(e.transaction_date,
    '-' || ((CAST(strftime('%w', e.transaction_date) AS INTEGER) + 6) % 7) || ' days'
  ) AS week_start,
  substr(e.transaction_date, 1, 7) AS month,
  CASE strftime('%w', e.transaction_date)
    WHEN '0' THEN 'Sunday' WHEN '1' THEN 'Monday' WHEN '2' THEN 'Tuesday'
    WHEN '3' THEN 'Wednesday' WHEN '4' THEN 'Thursday' WHEN '5' THEN 'Friday'
    ELSE 'Saturday' END AS weekday,
  CASE CAST(substr(e.transaction_date, 6, 2) AS INTEGER)
    WHEN 12 THEN 'winter' WHEN 1 THEN 'winter' WHEN 2 THEN 'winter'
    WHEN 3 THEN 'spring' WHEN 4 THEN 'spring' WHEN 5 THEN 'spring'
    WHEN 6 THEN 'summer' WHEN 7 THEN 'summer' WHEN 8 THEN 'summer'
    ELSE 'fall' END AS season
FROM economic_expenses e
LEFT JOIN expense_categories c ON c.id = e.expense_category_id;

CREATE VIEW merchant_analytics AS
SELECT merchant, COUNT(*) AS transaction_count,
  SUM(amount_cents) AS total_spent_cents,
  CAST(ROUND(AVG(amount_cents)) AS INTEGER) AS average_transaction_cents,
  MIN(transaction_date) AS first_purchase_date,
  MAX(transaction_date) AS latest_purchase_date
FROM economic_expenses WHERE merchant IS NOT NULL
GROUP BY merchant;

CREATE VIEW receipt_item_summary AS
SELECT i.normalized_description, MIN(i.description) AS example_description,
  COUNT(*) AS purchase_count, SUM(i.quantity) AS total_quantity,
  SUM(i.total_cents) AS total_spent_cents,
  CAST(ROUND(AVG(i.total_cents)) AS INTEGER) AS average_line_total_cents,
  MIN(i.unit_price_cents) AS minimum_unit_price_cents,
  MAX(i.unit_price_cents) AS maximum_unit_price_cents
FROM receipt_items i JOIN ledger_entries e ON e.id = i.ledger_entry_id
WHERE e.voided_at IS NULL GROUP BY i.normalized_description;

CREATE VIEW weekly_variable_spending AS
SELECT
  date(e.transaction_date,
    '-' || ((CAST(strftime('%w', e.transaction_date) AS INTEGER) + 6) % 7) || ' days'
  ) AS week_start,
  b.code AS budget_bucket,
  SUM(e.amount_cents) AS spent_cents,
  SUM(CASE WHEN e.clearing_status = 1 THEN e.amount_cents ELSE 0 END) AS pending_cents,
  COUNT(*) AS transaction_count
FROM ledger_entries e
JOIN budget_category_mappings m ON m.expense_category_id = e.expense_category_id
  AND m.effective_start <= e.transaction_date
  AND (m.effective_end IS NULL OR m.effective_end >= e.transaction_date)
JOIN budget_buckets b ON b.id = m.budget_bucket_id
WHERE e.entry_type = 0 AND e.voided_at IS NULL
  AND b.code IN ('GAS', 'FOOD', 'MISCELLANEOUS')
GROUP BY week_start, b.id;

CREATE VIEW work_session_summary AS
SELECT w.*, s.name AS income_source_name,
  CASE WHEN w.hours_worked = 0 THEN NULL
    ELSE w.tips_earned_cents / w.hours_worked END AS tips_per_hour_cents,
  w.gross_wage_cents + COALESCE(w.tips_earned_cents, 0) AS combined_gross_cents
FROM work_sessions w
JOIN income_sources s ON s.id = w.income_source_id;

CREATE VIEW tip_shift_analytics AS
SELECT w.id AS work_session_id, w.work_date, s.name AS income_source_name,
  w.hours_worked, w.tips_earned_cents,
  CASE WHEN w.hours_worked = 0 THEN NULL
    ELSE w.tips_earned_cents / w.hours_worked END AS tips_per_hour_cents,
  CASE strftime('%w', w.work_date)
    WHEN '0' THEN 'Sunday' WHEN '1' THEN 'Monday' WHEN '2' THEN 'Tuesday'
    WHEN '3' THEN 'Wednesday' WHEN '4' THEN 'Thursday' WHEN '5' THEN 'Friday'
    ELSE 'Saturday' END AS weekday,
  substr(w.work_date, 1, 7) AS month,
  CAST((CAST(substr(w.work_date, 6, 2) AS INTEGER) + 2) / 3 AS INTEGER) AS quarter,
  CAST(substr(w.work_date, 1, 4) AS INTEGER) AS calendar_year,
  CASE CAST(substr(w.work_date, 6, 2) AS INTEGER)
    WHEN 12 THEN 'winter' WHEN 1 THEN 'winter' WHEN 2 THEN 'winter'
    WHEN 3 THEN 'spring' WHEN 4 THEN 'spring' WHEN 5 THEN 'spring'
    WHEN 6 THEN 'summer' WHEN 7 THEN 'summer' WHEN 8 THEN 'summer'
    ELSE 'fall' END AS season
FROM work_sessions w
JOIN income_sources s ON s.id = w.income_source_id
WHERE w.tips_confirmed = 1;

CREATE VIEW weekly_work_summary AS
SELECT date(w.work_date,
    '-' || ((CAST(strftime('%w', w.work_date) AS INTEGER) + 6) % 7) || ' days'
  ) AS week_start,
  w.income_source_id, s.name AS income_source_name,
  SUM(w.minutes_worked) / 60.0 AS hours_worked,
  COUNT(*) AS completed_sessions,
  SUM(w.gross_wage_cents) AS gross_wage_cents,
  SUM(CASE WHEN w.tips_confirmed = 1 THEN w.tips_earned_cents ELSE 0 END) AS confirmed_tips_cents,
  SUM(CASE WHEN w.tips_earned_cents IS NULL THEN 1 ELSE 0 END) AS missing_tip_count
FROM work_sessions w
JOIN income_sources s ON s.id = w.income_source_id
GROUP BY week_start, w.income_source_id;

CREATE VIEW work_source_analytics AS
SELECT s.id AS income_source_id, s.name AS income_source_name,
  COUNT(w.id) AS session_count, COALESCE(SUM(w.minutes_worked), 0) AS total_minutes,
  COALESCE(SUM(w.gross_wage_cents), 0) AS gross_wage_cents,
  COALESCE(SUM(CASE WHEN w.tips_confirmed = 1 THEN w.tips_earned_cents ELSE 0 END), 0) AS tips_cents,
  COALESCE(SUM(w.gross_wage_cents), 0) +
    COALESCE(SUM(CASE WHEN w.tips_confirmed = 1 THEN w.tips_earned_cents ELSE 0 END), 0)
    AS combined_gross_cents
FROM income_sources s LEFT JOIN work_sessions w ON w.income_source_id = s.id
WHERE s.income_type = 1 GROUP BY s.id;

CREATE VIEW weekly_income_expectation AS
SELECT x.*, s.name AS income_source_name
FROM income_expectations x
JOIN income_sources s ON s.id = x.income_source_id;

CREATE VIEW payment_milestone_effective AS
SELECT m.*,
  COALESCE((
    SELECT r.revised_amount_cents
    FROM payment_milestone_revisions r
    WHERE r.payment_milestone_id = m.id
    ORDER BY r.revision_number DESC LIMIT 1
  ), m.original_planned_amount_cents) AS effective_planned_amount_cents,
  COALESCE((
    SELECT SUM(f.amount_cents) FROM payment_funding_allocations f
    WHERE f.payment_milestone_id = m.id
  ), 0) AS funded_cents
FROM payment_milestones m;

CREATE VIEW account_reconciliation_status AS
SELECT a.id AS account_id, a.name, b.calculated_balance_cents,
  r.reconciliation_date, r.actual_balance_cents, r.difference_cents,
  r.note AS reconciliation_note
FROM accounts a
JOIN account_balances b ON b.account_id = a.id
LEFT JOIN account_reconciliations r ON r.id = (
  SELECT r2.id FROM account_reconciliations r2
  WHERE r2.account_id = a.id
  ORDER BY r2.reconciliation_date DESC, r2.created_at DESC LIMIT 1
);

CREATE VIEW weekly_plan_variance AS
SELECT p.*,
  COALESCE((SELECT SUM(a.amount_cents) FROM plan_variance_allocations a
    WHERE a.variance_period_id = p.id AND a.allocation_type <> 'RECOVERY'), 0)
    AS allocated_surplus_cents,
  COALESCE((SELECT SUM(c.recovery_amount_cents) FROM budget_recovery_caps c
    WHERE c.source_variance_period_id = p.id), 0)
    AS recommended_budget_recovery_cents
FROM plan_variance_periods p;

CREATE VIEW payoff_variance_analytics AS
SELECT p.week_start, p.income_variance_cents, p.spending_variance_cents,
  p.fixed_variance_cents, p.other_adjustments_cents,
  p.weekly_plan_variance_cents,
  SUM(p.weekly_plan_variance_cents) OVER (
    ORDER BY p.week_start ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
  ) AS running_plan_variance_cents,
  p.closing_unrecovered_deficit_cents
FROM plan_variance_periods p ORDER BY p.week_start;

CREATE VIEW account_ledger AS
SELECT b.account_id, b.opening_date AS transaction_date, NULL AS transaction_time,
  NULL AS ledger_entry_id, 'OPENING_BALANCE' AS event_type,
  b.balance_cents AS effect_cents, b.note
FROM account_opening_balances b
UNION ALL
SELECT a.account_id, a.adjustment_date, NULL, NULL,
  'RECONCILIATION_ADJUSTMENT', a.effect_cents,
  a.reason || CASE WHEN a.note IS NULL THEN '' ELSE ': ' || a.note END
FROM account_reconciliation_adjustments a
UNION ALL
SELECT e.account_id, e.transaction_date, e.transaction_time, e.id, 'EXPENSE',
  CASE WHEN a.account_type IN ('CREDIT_CARD', 'OTHER_LIABILITY')
    THEN e.amount_cents ELSE -e.amount_cents END,
  e.note
FROM ledger_entries e
JOIN accounts a ON a.id = e.account_id
LEFT JOIN account_opening_balances ob ON ob.account_id = e.account_id
WHERE e.entry_type = 0 AND e.voided_at IS NULL
  AND (ob.account_id IS NULL OR e.transaction_date >= ob.opening_date)
UNION ALL
SELECT card.id, e.transaction_date, e.transaction_time, e.id,
  'HISTORICAL_DEBT_PAYMENT', -e.amount_cents, e.note
FROM ledger_entries e
JOIN expense_categories c ON c.id = e.expense_category_id
JOIN debt_payoff_plans p ON p.active = 1
JOIN accounts card ON card.id = p.debt_account_id
LEFT JOIN account_opening_balances ob ON ob.account_id = card.id
WHERE e.entry_type = 0 AND e.voided_at IS NULL
  AND c.normalized_name = 'credit card payment'
  AND (ob.account_id IS NULL OR e.transaction_date >= ob.opening_date)
UNION ALL
SELECT e.account_id, e.transaction_date, e.transaction_time, e.id, 'INCOME',
  CASE WHEN a.account_type IN ('CREDIT_CARD', 'OTHER_LIABILITY')
    THEN -e.amount_cents ELSE e.amount_cents END,
  e.note
FROM ledger_entries e
JOIN accounts a ON a.id = e.account_id
LEFT JOIN account_opening_balances ob ON ob.account_id = e.account_id
WHERE e.entry_type = 1 AND e.voided_at IS NULL
  AND (ob.account_id IS NULL OR e.transaction_date >= ob.opening_date)
UNION ALL
SELECT e.source_account_id, e.transaction_date, e.transaction_time, e.id,
  'TRANSFER_OUT',
  CASE WHEN a.account_type IN ('CREDIT_CARD', 'OTHER_LIABILITY')
    THEN e.amount_cents ELSE -e.amount_cents END,
  e.note
FROM ledger_entries e
JOIN accounts a ON a.id = e.source_account_id
LEFT JOIN account_opening_balances ob ON ob.account_id = e.source_account_id
WHERE e.entry_type = 2 AND e.voided_at IS NULL
  AND (ob.account_id IS NULL OR e.transaction_date >= ob.opening_date)
UNION ALL
SELECT e.destination_account_id, e.transaction_date, e.transaction_time, e.id,
  'TRANSFER_IN',
  CASE WHEN a.account_type IN ('CREDIT_CARD', 'OTHER_LIABILITY')
    THEN -e.amount_cents ELSE e.amount_cents END,
  e.note
FROM ledger_entries e
JOIN accounts a ON a.id = e.destination_account_id
LEFT JOIN account_opening_balances ob ON ob.account_id = e.destination_account_id
WHERE e.entry_type = 2 AND e.voided_at IS NULL
  AND (ob.account_id IS NULL OR e.transaction_date >= ob.opening_date);

CREATE VIEW account_balances AS
SELECT a.id AS account_id, a.name, a.account_type,
  COALESCE(SUM(l.effect_cents), 0) AS calculated_balance_cents
FROM accounts a
LEFT JOIN account_ledger l ON l.account_id = a.id
GROUP BY a.id;
`;
