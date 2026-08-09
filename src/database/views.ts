export const CREATE_VIEWS_SQL = `
DROP VIEW IF EXISTS items;
DROP VIEW IF EXISTS ledger;
DROP VIEW IF EXISTS tip_income;
DROP VIEW IF EXISTS work_income;
DROP VIEW IF EXISTS deposits;
DROP VIEW IF EXISTS expenses;

CREATE VIEW expenses AS
SELECT e.*, c.name AS expense_category_name
FROM ledger_entries e
LEFT JOIN expense_categories c ON c.id = e.expense_category_id
WHERE e.entry_type = 0;

CREATE VIEW deposits AS
SELECT e.*, s.name AS source_name
FROM ledger_entries e
JOIN income_sources s ON s.id = e.source_id
WHERE e.entry_type = 1;

CREATE VIEW work_income AS
SELECT e.*, s.name AS source_name
FROM ledger_entries e
JOIN income_sources s ON s.id = e.source_id
WHERE e.entry_type = 1 AND e.income_type = 1;

CREATE VIEW tip_income AS
SELECT e.*, s.name AS source_name
FROM ledger_entries e
JOIN income_sources s ON s.id = e.source_id
WHERE e.entry_type = 1 AND e.income_type = 2;

CREATE VIEW ledger AS
SELECT e.*,
  CASE WHEN e.entry_type = 1 THEN e.amount_cents ELSE -e.amount_cents END
    AS signed_amount_cents
FROM ledger_entries e;

CREATE VIEW items AS
SELECT
  e.id AS transaction_id,
  json_extract(j.value, '$[0]') AS description,
  json_extract(j.value, '$[1]') AS quantity,
  json_extract(j.value, '$[2]') AS unit_price_cents,
  json_extract(j.value, '$[3]') AS total_cents
FROM ledger_entries e, json_each(e.items_json) AS j
WHERE e.entry_type = 0;
`;
