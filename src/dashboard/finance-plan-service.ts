import type { FinanceDatabase } from "../database/database";
import { queryOne, requireNumber, requireString } from "../database/query";
import type { MonthlyFinancePlan, MonthlyPlanInput } from "../types";

export class FinancePlanService {
  constructor(
    private readonly database: FinanceDatabase,
    private readonly nowSeconds: () => number = () =>
      Math.floor(Date.now() / 1000),
  ) {}

  get(month: string): Promise<MonthlyFinancePlan> {
    requireMonth(month);
    return this.database.read((database) => {
      const row = queryOne(
        database,
        "SELECT * FROM monthly_finance_plans WHERE month = ?;",
        [month],
      );
      return row === null
        ? defaultPlan(month)
        : {
            month: requireString(row, "month"),
            expectedRentCents: requireNumber(row, "expected_rent_cents"),
            initialCreditDebtCents: requireNumber(
              row,
              "initial_credit_debt_cents",
            ),
            payoffGoalCents: requireNumber(row, "payoff_goal_cents"),
            debtAdjustmentCents: requireNumber(row, "debt_adjustment_cents"),
            updatedAt: requireNumber(row, "updated_at"),
          };
    });
  }

  async currentDebtCents(month: string): Promise<number> {
    const plan = await this.get(month);
    const activity = await this.creditActivity(month);
    return Math.max(
      0,
      plan.initialCreditDebtCents +
        activity.purchasesCents -
        activity.paymentsCents +
        plan.debtAdjustmentCents,
    );
  }

  async save(input: MonthlyPlanInput): Promise<MonthlyFinancePlan> {
    validatePlanInput(input);
    const existing = await this.get(input.month);
    const activity = await this.creditActivity(input.month);
    const automaticDebt =
      input.initialCreditDebtCents +
      activity.purchasesCents -
      activity.paymentsCents;
    const debtAdjustmentCents =
      input.correctedCurrentDebtCents === undefined
        ? existing.debtAdjustmentCents
        : input.correctedCurrentDebtCents === null
          ? 0
          : input.correctedCurrentDebtCents - automaticDebt;
    const updatedAt = this.nowSeconds();
    await this.database.write((database) => {
      database.run(
        `INSERT INTO monthly_finance_plans (
           month, expected_rent_cents, initial_credit_debt_cents,
           payoff_goal_cents, debt_adjustment_cents, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(month) DO UPDATE SET
           expected_rent_cents = excluded.expected_rent_cents,
           initial_credit_debt_cents = excluded.initial_credit_debt_cents,
           payoff_goal_cents = excluded.payoff_goal_cents,
           debt_adjustment_cents = excluded.debt_adjustment_cents,
           updated_at = excluded.updated_at;`,
        [
          input.month,
          input.expectedRentCents,
          input.initialCreditDebtCents,
          input.payoffGoalCents,
          debtAdjustmentCents,
          updatedAt,
        ],
      );
    });
    return {
      month: input.month,
      expectedRentCents: input.expectedRentCents,
      initialCreditDebtCents: input.initialCreditDebtCents,
      payoffGoalCents: input.payoffGoalCents,
      debtAdjustmentCents,
      updatedAt,
    };
  }

  private creditActivity(month: string): Promise<{
    readonly purchasesCents: number;
    readonly paymentsCents: number;
  }> {
    return this.database.read((database) => {
      const row = queryOne(
        database,
        `SELECT
           COALESCE(SUM(CASE
             WHEN e.entry_type = 0 AND e.payment_method = 2 AND
                  COALESCE(c.normalized_name, '') <> 'credit card payment' AND
                  e.voided_at IS NULL
             THEN e.amount_cents ELSE 0 END), 0) AS purchases,
           (SELECT COALESCE(SUM(amount_cents), 0) FROM debt_payments
             WHERE transaction_date LIKE ?) AS payments
         FROM ledger_entries e
         LEFT JOIN expense_categories c ON c.id = e.expense_category_id
         WHERE e.transaction_date LIKE ?;`,
        [`${month}%`, `${month}%`],
      );
      if (row === null)
        throw new Error("Credit activity query returned no row.");
      return {
        purchasesCents: requireNumber(row, "purchases"),
        paymentsCents: requireNumber(row, "payments"),
      };
    });
  }
}

export function requireMonth(value: string): void {
  if (!/^\d{4}-(?:0[1-9]|1[0-2])$/u.test(value))
    throw new Error("Month must use YYYY-MM.");
}

function validatePlanInput(input: MonthlyPlanInput): void {
  requireMonth(input.month);
  for (const [label, value] of [
    ["Expected rent", input.expectedRentCents],
    ["Initial credit-card debt", input.initialCreditDebtCents],
    ["Payoff goal", input.payoffGoalCents],
  ] as const) {
    if (!Number.isSafeInteger(value) || value < 0)
      throw new Error(`${label} must be zero or a positive amount.`);
  }
  const corrected = input.correctedCurrentDebtCents ?? null;
  if (corrected !== null && (!Number.isSafeInteger(corrected) || corrected < 0))
    throw new Error("Corrected current debt cannot be negative.");
}

function defaultPlan(month: string): MonthlyFinancePlan {
  return {
    month,
    expectedRentCents: 95_000,
    initialCreditDebtCents: 0,
    payoffGoalCents: 0,
    debtAdjustmentCents: 0,
    updatedAt: 0,
  };
}
