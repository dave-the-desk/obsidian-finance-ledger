import type { Database } from "sql.js";
import type { FinanceDatabase } from "../database/database";
import {
  queryOne,
  queryRows,
  requireNumber,
  requireString,
} from "../database/query";
import { localDateTime } from "../dates";
import { formatCents } from "../money";
import type {
  CreditPayoffMonth,
  DashboardSummary,
  ExpectedProfit,
  NamedAmount,
} from "../types";

export class DashboardService {
  constructor(private readonly database: FinanceDatabase) {}

  summary(month: string, today = new Date()): Promise<DashboardSummary> {
    requireMonth(month);
    return this.database.read((database) => {
      const prefix = `${month}%`;
      const totals = queryOne(
        database,
        `SELECT
           COALESCE(SUM(CASE WHEN entry_type = 1 THEN amount_cents ELSE 0 END), 0) AS income,
           COALESCE(SUM(CASE WHEN entry_type = 0 THEN amount_cents ELSE 0 END), 0) AS expenses,
           COALESCE(SUM(signed_amount_cents), 0) AS net
         FROM ledger WHERE transaction_date LIKE ?;`,
        [prefix],
      );
      if (totals === null)
        throw new Error("Dashboard totals query returned no row.");
      return {
        month,
        incomeCents: requireNumber(totals, "income"),
        expenseCents: requireNumber(totals, "expenses"),
        netCents: requireNumber(totals, "net"),
        byIncomeType: namedAmounts(
          database,
          `SELECT CASE income_type
             WHEN 1 THEN 'Work' WHEN 2 THEN 'Tips' WHEN 3 THEN 'Reimbursement'
             WHEN 4 THEN 'Freelance' WHEN 5 THEN 'Gift' WHEN 6 THEN 'Refund' ELSE 'Other'
           END AS name, SUM(amount_cents) AS amount
           FROM ledger_entries
           WHERE entry_type = 1 AND transaction_date LIKE ?
           GROUP BY income_type ORDER BY amount DESC;`,
          prefix,
        ),
        bySource: namedAmounts(
          database,
          `SELECT s.name, SUM(e.amount_cents) AS amount
           FROM ledger_entries e JOIN income_sources s ON s.id = e.source_id
           WHERE e.entry_type = 1 AND e.transaction_date LIKE ?
           GROUP BY s.id ORDER BY amount DESC, s.name COLLATE NOCASE;`,
          prefix,
        ),
        workBySource: bySourceAndType(database, prefix, 1),
        tipsBySource: bySourceAndType(database, prefix, 2),
        byCategory: namedAmounts(
          database,
          `SELECT COALESCE(c.name, 'Uncategorized') AS name,
                  SUM(e.amount_cents) AS amount
           FROM ledger_entries e
           LEFT JOIN expense_categories c ON c.id = e.expense_category_id
           WHERE e.entry_type = 0 AND e.transaction_date LIKE ?
           GROUP BY e.expense_category_id ORDER BY amount DESC;`,
          prefix,
        ),
        byMerchant: namedAmounts(
          database,
          `SELECT merchant AS name, SUM(amount_cents) AS amount
           FROM ledger_entries
           WHERE entry_type = 0 AND merchant IS NOT NULL AND transaction_date LIKE ?
           GROUP BY merchant ORDER BY amount DESC, merchant COLLATE NOCASE LIMIT 10;`,
          prefix,
        ),
        expectedProfit: expectedProfit(database, today),
        creditPayoff: creditPayoffMonths(database, month),
      };
    });
  }
}

export function renderDashboard(summary: DashboardSummary): string {
  return [
    "# Finance Dashboard",
    "",
    `## ${monthName(summary.month)}`,
    "",
    "| Cash flow | Amount |",
    "|---|---:|",
    `| Income | ${formatCents(summary.incomeCents)} |`,
    `| Expenses | ${formatCents(summary.expenseCents)} |`,
    `| Net | ${formatSigned(summary.netCents)} |`,
    "",
    renderExpectedProfit(summary.expectedProfit),
    renderCreditPayoff(summary.creditPayoff),
    renderSection("Income Type", summary.byIncomeType),
    renderSection("Income by Source", summary.bySource),
    renderSection("Work Income", summary.workBySource),
    renderSection("Tip Income", summary.tipsBySource),
    renderSection("Spending", summary.byCategory),
    renderSection("Most-used Merchants", summary.byMerchant),
    "_Generated from `finances.sqlite`, the authoritative ledger._",
    "",
  ].join("\n");
}

function expectedProfit(database: Database, today: Date): ExpectedProfit {
  const currentMonth = localDateTime(today).date.slice(0, 7);
  const targetMonth = rentPaidForMonth(database, currentMonth)
    ? nextMonth(currentMonth)
    : currentMonth;
  const plan = queryOne(
    database,
    "SELECT expected_rent_cents FROM monthly_finance_plans WHERE month = ?;",
    [targetMonth],
  );
  const expectedRentCents =
    plan === null ? 95_000 : requireNumber(plan, "expected_rent_cents");
  const net = queryOne(
    database,
    `SELECT COALESCE(SUM(signed_amount_cents), 0) AS net
     FROM ledger WHERE transaction_date LIKE ?;`,
    [`${targetMonth}%`],
  );
  if (net === null) throw new Error("Expected-profit query returned no row.");
  const netBeforeExpectedRentCents = requireNumber(net, "net");
  return {
    month: targetMonth,
    netBeforeExpectedRentCents,
    expectedRentCents,
    expectedProfitCents: netBeforeExpectedRentCents - expectedRentCents,
  };
}

function rentPaidForMonth(database: Database, month: string): boolean {
  const previous = previousMonth(month);
  const result = queryOne(
    database,
    `SELECT 1 AS paid
     FROM ledger_entries e
     JOIN expense_categories c ON c.id = e.expense_category_id
     WHERE e.entry_type = 0 AND c.normalized_name = 'rent'
       AND e.transaction_date BETWEEN ? AND ?
     LIMIT 1;`,
    [`${previous}-20`, `${month}-10`],
  );
  return result !== null;
}

function creditPayoffMonths(
  database: Database,
  currentMonth: string,
): readonly CreditPayoffMonth[] {
  const months = queryRows(
    database,
    `SELECT month FROM (
       SELECT DISTINCT substr(transaction_date, 1, 7) AS month FROM ledger_entries
       UNION SELECT month FROM monthly_finance_plans
       UNION SELECT ? AS month
     ) ORDER BY month;`,
    [currentMonth],
  ).map((row) => requireString(row, "month"));
  return months.map((month) => creditPayoffMonth(database, month));
}

function creditPayoffMonth(
  database: Database,
  month: string,
): CreditPayoffMonth {
  const plan = queryOne(
    database,
    "SELECT * FROM monthly_finance_plans WHERE month = ?;",
    [month],
  );
  const initialDebtCents =
    plan === null ? 0 : requireNumber(plan, "initial_credit_debt_cents");
  const payoffGoalCents =
    plan === null ? 0 : requireNumber(plan, "payoff_goal_cents");
  const debtAdjustmentCents =
    plan === null ? 0 : requireNumber(plan, "debt_adjustment_cents");
  const activity = queryOne(
    database,
    `SELECT
       COALESCE(SUM(CASE
         WHEN e.entry_type = 0 AND e.payment_method = 2 AND
              COALESCE(c.normalized_name, '') <> 'credit card payment'
         THEN e.amount_cents ELSE 0 END), 0) AS purchases,
       COALESCE(SUM(CASE
         WHEN e.entry_type = 0 AND c.normalized_name = 'credit card payment'
         THEN e.amount_cents ELSE 0 END), 0) AS paid
     FROM ledger_entries e
     LEFT JOIN expense_categories c ON c.id = e.expense_category_id
     WHERE e.transaction_date LIKE ?;`,
    [`${month}%`],
  );
  if (activity === null)
    throw new Error("Credit payoff query returned no row.");
  const creditPurchasesCents = requireNumber(activity, "purchases");
  const paidCents = requireNumber(activity, "paid");
  const available = queryOne(
    database,
    `SELECT COALESCE(SUM(CASE
       WHEN e.entry_type = 1 THEN e.amount_cents
       WHEN e.entry_type = 0 AND c.normalized_name IN ('rent', 'credit card payment')
         THEN -e.amount_cents
       ELSE 0 END), 0) AS available
     FROM ledger_entries e
     LEFT JOIN expense_categories c ON c.id = e.expense_category_id
     WHERE e.transaction_date <= ?;`,
    [`${month}-31`],
  );
  if (available === null)
    throw new Error("Available-to-pay query returned no row.");
  return {
    month,
    initialDebtCents,
    creditPurchasesCents,
    debtAdjustmentCents,
    currentDebtCents: Math.max(
      0,
      initialDebtCents + creditPurchasesCents - paidCents + debtAdjustmentCents,
    ),
    payoffGoalCents,
    paidCents,
    progressPercent:
      payoffGoalCents === 0
        ? null
        : Math.min(100, (paidCents / payoffGoalCents) * 100),
    availableToPayCents: requireNumber(available, "available"),
  };
}

function namedAmounts(
  database: Database,
  sql: string,
  prefix: string,
): readonly NamedAmount[] {
  return queryRows(database, sql, [prefix]).map((row) => ({
    name: requireString(row, "name"),
    amountCents: requireNumber(row, "amount"),
  }));
}

function bySourceAndType(
  database: Database,
  prefix: string,
  incomeType: number,
): readonly NamedAmount[] {
  return queryRows(
    database,
    `SELECT s.name, SUM(e.amount_cents) AS amount
     FROM ledger_entries e JOIN income_sources s ON s.id = e.source_id
     WHERE e.entry_type = 1 AND e.income_type = ? AND e.transaction_date LIKE ?
     GROUP BY s.id ORDER BY amount DESC, s.name COLLATE NOCASE;`,
    [incomeType, prefix],
  ).map((row) => ({
    name: requireString(row, "name"),
    amountCents: requireNumber(row, "amount"),
  }));
}

function renderExpectedProfit(value: ExpectedProfit): string {
  return [
    "## Expected Profits",
    "",
    `Rent reserve advances after a Rent expense is logged near the start of its month. Current target: **${monthName(value.month)}**.`,
    "",
    "| Expected profit | Amount |",
    "|---|---:|",
    `| Net before expected rent | ${formatSigned(value.netBeforeExpectedRentCents)} |`,
    `| Expected rent | -${formatCents(value.expectedRentCents)} |`,
    `| Expected profit | ${formatSigned(value.expectedProfitCents)} |`,
    "",
  ].join("\n");
}

function renderCreditPayoff(rows: readonly CreditPayoffMonth[]): string {
  const body = rows
    .map(
      (row) =>
        `| ${row.month} | ${formatCents(row.initialDebtCents)} | ${formatCents(row.creditPurchasesCents)} | ${formatCents(row.currentDebtCents)} | ${formatCents(row.payoffGoalCents)} | ${formatCents(row.paidCents)} | ${row.progressPercent === null ? "—" : `${row.progressPercent.toFixed(1)}%`} | ${formatSigned(row.availableToPayCents)} |`,
    )
    .join("\n");
  return [
    "## Credit Card Debt Payoff",
    "",
    "Use `Finance: Configure monthly plan` to set starting debt, payoff target, expected rent, or correct the calculated debt.",
    "",
    "| Month | Initial debt | Credit purchases | Current debt | Target | Paid | Progress | Available to pay |",
    "|---|---:|---:|---:|---:|---:|---:|---:|",
    body,
    "",
  ].join("\n");
}

function renderSection(title: string, rows: readonly NamedAmount[]): string {
  const body =
    rows.length === 0
      ? "| None | $0.00 |"
      : rows
          .map(
            (row) =>
              `| ${escapeCell(row.name)} | ${formatCents(row.amountCents)} |`,
          )
          .join("\n");
  return `## ${title}\n\n| Category | Amount |\n|---|---:|\n${body}\n`;
}

function requireMonth(month: string): void {
  if (!/^\d{4}-(?:0[1-9]|1[0-2])$/u.test(month))
    throw new Error("Dashboard month must use YYYY-MM.");
}

function nextMonth(month: string): string {
  const [year, value] = month.split("-").map(Number);
  return monthFromDate(new Date(year ?? 0, value ?? 0, 1));
}

function previousMonth(month: string): string {
  const [year, value] = month.split("-").map(Number);
  return monthFromDate(new Date(year ?? 0, (value ?? 1) - 2, 1));
}

function monthFromDate(date: Date): string {
  return `${date.getFullYear().toString().padStart(4, "0")}-${(date.getMonth() + 1).toString().padStart(2, "0")}`;
}

function monthName(month: string): string {
  const [yearText, monthText] = month.split("-");
  const name = new Intl.DateTimeFormat(undefined, { month: "long" }).format(
    new Date(2020, Number(monthText) - 1, 1),
  );
  return `${name} ${yearText}`;
}

function formatSigned(cents: number): string {
  return cents > 0 ? `+${formatCents(cents)}` : formatCents(cents);
}

function escapeCell(value: string): string {
  return value.replace(/\|/gu, "\\|");
}
