-- Schema-v2 inspection: use sqlite3 -readonly against a disposable database copy.
-- Amounts are integer cents; these existing views exclude voided entries.
SELECT account_id, name, account_type, calculated_balance_cents
FROM account_balances
ORDER BY account_id;

SELECT transaction_date, amount_cents, expense_category_name
FROM economic_expenses
ORDER BY transaction_date DESC, id DESC
LIMIT 20;

SELECT transaction_date, amount_cents, source_name
FROM deposits
ORDER BY transaction_date DESC, id DESC
LIMIT 20;
