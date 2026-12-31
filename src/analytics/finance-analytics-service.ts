import type { Database } from "sql.js";
import { calendarDayDifference } from "../budget/budget-period";
import type { FinanceDatabase } from "../database/database";
import {
  nullableNumber,
  queryOne,
  queryRows,
  requireNumber,
  requireString,
  type SqlRow,
} from "../database/query";
import { roundMoneyRatio } from "../money";
import { PayoffPlanService } from "../payoff/payoff-plan-service";
import type {
  BudgetAdherenceAnalytics,
  ItemAnalytics,
  MerchantAnalytics,
  NamedAmount,
  PayoffAnalyticsSummary,
  SpendingAnalyticsSummary,
  WorkSourceAnalytics,
} from "../types";

export class FinanceAnalyticsService {
  private readonly payoff: PayoffPlanService;

  constructor(private readonly database: FinanceDatabase) {
    this.payoff = new PayoffPlanService(database);
  }

  spending(month: string | null = null): Promise<SpendingAnalyticsSummary> {
    const filter = month === null ? "%" : `${month}%`;
    return this.database.read((database) => {
      const transactions = queryRows(
        database,
        `SELECT * FROM spending_analytics WHERE transaction_date LIKE ?;`,
        [filter],
      );
      return {
        byCategory: groupedAmounts(
          transactions,
          "expense_category_name",
          "Uncategorized",
        ),
        byBudgetBucket: groupedAmounts(
          transactions,
          "budget_bucket",
          "UNMAPPED",
        ),
        byWeekday: groupedAmounts(transactions, "weekday", "Unknown"),
        byWeek: groupedAmounts(transactions, "week_start", "Unknown"),
        byMonth: groupedAmounts(transactions, "month", "Unknown"),
        bySeason: groupedAmounts(transactions, "season", "Unknown"),
        averageTransactionCents:
          transactions.length === 0
            ? null
            : Math.round(
                transactions.reduce(
                  (total, row) => total + requireNumber(row, "amount_cents"),
                  0,
                ) / transactions.length,
              ),
        largestPurchases: [...transactions]
          .sort(
            (first, second) =>
              requireNumber(second, "amount_cents") -
              requireNumber(first, "amount_cents"),
          )
          .slice(0, 10)
          .map((row) => ({
            name: `${requireString(row, "transaction_date")} · ${String(row.merchant ?? row.expense_category_name ?? "Expense")}`,
            amountCents: requireNumber(row, "amount_cents"),
          })),
        highestSpendMerchants: merchantRows(database, filter, "total DESC"),
        mostFrequentMerchants: merchantRows(database, filter, "count DESC"),
        topItems: itemRows(database, filter),
        budgetAdherence: budgetAdherence(database),
      };
    });
  }

  work(month: string | null = null): Promise<readonly WorkSourceAnalytics[]> {
    const filter = month === null ? "%" : `${month}%`;
    return this.database.read((database) =>
      queryRows(
        database,
        `SELECT s.name, COUNT(w.id) AS sessions,
          COALESCE(SUM(w.minutes_worked), 0) AS minutes,
          COALESCE(SUM(w.gross_wage_cents), 0) AS wages,
          COALESCE(SUM(CASE WHEN w.tips_confirmed = 1 THEN w.tips_earned_cents ELSE 0 END), 0) AS tips
         FROM income_sources s LEFT JOIN work_sessions w
           ON w.income_source_id = s.id AND w.work_date LIKE ?
         WHERE s.income_type = 1 GROUP BY s.id ORDER BY s.name COLLATE NOCASE;`,
        [filter],
      ).map((row) => {
        const minutes = requireNumber(row, "minutes");
        const wages = requireNumber(row, "wages");
        const tips = requireNumber(row, "tips");
        return {
          sourceName: requireString(row, "name"),
          sessionCount: requireNumber(row, "sessions"),
          totalMinutes: minutes,
          grossWageCents: wages,
          tipsCents: tips,
          combinedGrossCents: wages + tips,
          grossPerHourCents: hourly(wages, minutes),
          tipsPerHourCents: hourly(tips, minutes),
          combinedPerHourCents: hourly(wages + tips, minutes),
        };
      }),
    );
  }

  async payoffSummary(today: string): Promise<PayoffAnalyticsSummary> {
    const payoff = await this.payoff.summary(today);
    return this.database.read((database) => {
      const totals = queryOne(
        database,
        `SELECT
          COALESCE(SUM(income_variance_cents), 0) AS income_variance,
          COALESCE(SUM(spending_variance_cents), 0) AS spending_variance,
          COALESCE(SUM(fixed_variance_cents), 0) AS fixed_variance,
          COALESCE(SUM(other_adjustments_cents), 0) AS other_variance
         FROM plan_variance_periods;`,
      );
      const allocations = queryOne(
        database,
        `SELECT COALESCE(SUM(amount_cents), 0) AS amount
         FROM plan_variance_allocations
         WHERE allocation_type = 'EXTRA_DEBT_PAYMENT';`,
      );
      const reductions = queryOne(
        database,
        `SELECT COALESCE(SUM(MAX(0,
          COALESCE(m.original_planned_amount_cents, 0) -
          COALESCE(m.effective_planned_amount_cents, 0))), 0) AS amount
         FROM payment_milestone_effective m;`,
      );
      if (totals === null || allocations === null || reductions === null)
        throw new Error("Payoff analytics could not be calculated.");
      return {
        originalTargetDate: payoff.targetPayoffDate,
        projectedTargetDate: payoff.projectedPayoffDate,
        daysAheadOfPlan:
          payoff.projectedPayoffDate === null
            ? null
            : calendarDayDifference(
                payoff.targetPayoffDate,
                payoff.projectedPayoffDate,
              ),
        originalPlannedPaymentsCents: payoff.originalPlanTotalCents,
        actualPaymentsCents: payoff.paymentsCompletedCents,
        cumulativeIncomeVarianceCents: requireNumber(totals, "income_variance"),
        cumulativeSpendingVarianceCents: requireNumber(
          totals,
          "spending_variance",
        ),
        cumulativePlanVarianceCents:
          requireNumber(totals, "income_variance") +
          requireNumber(totals, "spending_variance") +
          requireNumber(totals, "fixed_variance") +
          requireNumber(totals, "other_variance"),
        payoffSurplusAllocationsCents: requireNumber(allocations, "amount"),
        milestoneReductionCents: requireNumber(reductions, "amount"),
        estimatedInterestAvoidedCents: null,
      };
    });
  }
}

function groupedAmounts(
  rows: readonly SqlRow[],
  key: string,
  fallback: string,
): readonly NamedAmount[] {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const name = String(row[key] ?? fallback);
    totals.set(
      name,
      (totals.get(name) ?? 0) + requireNumber(row, "amount_cents"),
    );
  }
  return [...totals]
    .map(([name, amountCents]) => ({ name, amountCents }))
    .sort((first, second) => second.amountCents - first.amountCents);
}

function merchantRows(
  database: Database,
  filter: string,
  order: "total DESC" | "count DESC",
): readonly MerchantAnalytics[] {
  return queryRows(
    database,
    `SELECT merchant, COUNT(*) AS count, SUM(amount_cents) AS total,
       CAST(ROUND(AVG(amount_cents)) AS INTEGER) AS average
     FROM economic_expenses
     WHERE merchant IS NOT NULL AND transaction_date LIKE ?
     GROUP BY merchant ORDER BY ${order}, merchant COLLATE NOCASE LIMIT 10;`,
    [filter],
  ).map((row) => ({
    merchant: requireString(row, "merchant"),
    transactionCount: requireNumber(row, "count"),
    totalSpentCents: requireNumber(row, "total"),
    averageTransactionCents: requireNumber(row, "average"),
  }));
}

function itemRows(
  database: Database,
  filter: string,
): readonly ItemAnalytics[] {
  return queryRows(
    database,
    `SELECT i.normalized_description, MIN(i.description) AS description,
      COUNT(*) AS count, SUM(i.quantity) AS quantity,
      SUM(i.total_cents) AS total,
      CAST(ROUND(AVG(i.total_cents)) AS INTEGER) AS average,
      MIN(i.unit_price_cents) AS minimum, MAX(i.unit_price_cents) AS maximum
     FROM receipt_items i JOIN ledger_entries e ON e.id = i.ledger_entry_id
     WHERE e.voided_at IS NULL AND e.transaction_date LIKE ?
     GROUP BY i.normalized_description ORDER BY total DESC LIMIT 25;`,
    [filter],
  ).map((row) => ({
    normalizedDescription: requireString(row, "normalized_description"),
    exampleDescription: requireString(row, "description"),
    purchaseCount: requireNumber(row, "count"),
    totalQuantity: requireNumber(row, "quantity"),
    totalSpentCents: requireNumber(row, "total"),
    averageLineTotalCents: requireNumber(row, "average"),
    minimumUnitPriceCents: nullableNumber(row, "minimum"),
    maximumUnitPriceCents: nullableNumber(row, "maximum"),
  }));
}

function budgetAdherence(database: Database): BudgetAdherenceAnalytics {
  const weeks = queryRows(
    database,
    `SELECT s.week_start, SUM(s.spent_cents) AS spent,
      (SELECT COALESCE(SUM(c.normal_cap_cents), 0)
       FROM budget_buckets b JOIN budget_bucket_configs c
         ON c.budget_bucket_id = b.id
       WHERE b.code IN ('GAS', 'FOOD', 'MISCELLANEOUS')
         AND c.effective_start <= s.week_start
         AND (c.effective_end IS NULL OR c.effective_end >= s.week_start)) AS cap
     FROM weekly_variable_spending s GROUP BY s.week_start;`,
  );
  const surplus = weeks
    .map((row) => requireNumber(row, "cap") - requireNumber(row, "spent"))
    .filter((value) => value > 0);
  const deficits = weeks
    .map((row) => requireNumber(row, "spent") - requireNumber(row, "cap"))
    .filter((value) => value > 0);
  return {
    trackedWeekCount: weeks.length,
    overBudgetWeekCount: deficits.length,
    overBudgetPercent:
      weeks.length === 0 ? null : (deficits.length / weeks.length) * 100,
    averageWeeklySurplusCents: average(surplus),
    averageWeeklyDeficitCents: average(deficits),
  };
}

function hourly(cents: number, minutes: number): number | null {
  return minutes === 0 ? null : roundMoneyRatio(cents, 60, minutes);
}

function average(values: readonly number[]): number | null {
  return values.length === 0
    ? null
    : Math.round(
        values.reduce((total, value) => total + value, 0) / values.length,
      );
}
