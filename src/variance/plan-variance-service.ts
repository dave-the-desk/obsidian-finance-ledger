import type { Database } from "sql.js";
import { BudgetService } from "../budget/budget-service";
import {
  addLocalDays,
  budgetWeekForDate,
  calendarDayDifference,
} from "../budget/budget-period";
import type { FinanceDatabase } from "../database/database";
import {
  nullableString,
  queryOne,
  queryRows,
  requireNumber,
  requireString,
  type SqlRow,
} from "../database/query";
import { isValidIsoDate } from "../dates";
import { SourceService } from "../sources/source-service";
import { BudgetCompleteness, type WeeklyPlanVarianceSummary } from "../types";
import { IncomeExpectationService } from "../work/income-expectation-service";
import { WorkSessionService } from "../work/work-session-service";

const WPR_PLANNING_VALUE_PER_HOUR_CENTS = 960;

export interface ReconcileWeekInput {
  readonly weekDate: string;
  readonly reconciliationDate: string;
  readonly plannedFixedObligationsCents: number;
  readonly actualFixedObligationsCents: number;
  readonly otherAdjustmentsCents: number;
  readonly note?: string | null;
}

export class PlanVarianceService {
  private readonly budgets: BudgetService;
  private readonly work: WorkSessionService;

  constructor(
    private readonly database: FinanceDatabase,
    dependencies: {
      readonly budgets?: BudgetService;
      readonly work?: WorkSessionService;
    } = {},
    private readonly nowSeconds: () => number = () =>
      Math.floor(Date.now() / 1000),
  ) {
    this.budgets = dependencies.budgets ?? new BudgetService(database);
    if (dependencies.work !== undefined) {
      this.work = dependencies.work;
    } else {
      const sources = new SourceService(database);
      this.work = new WorkSessionService(
        database,
        sources,
        new IncomeExpectationService(database, sources),
      );
    }
  }

  async summary(
    date: string,
    today: string = date,
  ): Promise<WeeklyPlanVarianceSummary> {
    validateDate(date, "Variance date");
    validateDate(today, "Current date");
    const week = budgetWeekForDate(date);
    const stored = await this.database.read((database) =>
      queryOne(
        database,
        "SELECT * FROM weekly_plan_variance WHERE week_start = ?;",
        [week.start],
      ),
    );
    if (stored !== null) return storedSummary(stored);
    const [budget, work] = await Promise.all([
      this.budgets.summary(date),
      this.work.weekSummary(date, today),
    ]);
    const opening = await this.database.read((database) =>
      priorDeficit(database, week.start),
    );
    return {
      id: null,
      weekStart: week.start,
      weekEnd: week.end,
      reconciled: false,
      needsRecalculation: false,
      incomeVarianceCents: work.incomeVarianceCents,
      spendingVarianceCents: budget.spendingVarianceCents,
      fixedVarianceCents: 0,
      otherAdjustmentsCents: 0,
      weeklyPlanVarianceCents:
        work.incomeVarianceCents === null
          ? null
          : work.incomeVarianceCents + budget.spendingVarianceCents,
      openingUnrecoveredDeficitCents: opening,
      recoveredDeficitCents: 0,
      closingUnrecoveredDeficitCents: opening,
      allocatedSurplusCents: 0,
      unallocatedSurplusCents: 0,
      wprEquivalentMinutes: equivalentWprMinutes(opening),
      recommendedNextWeekCapCents: budget.baselineCapCents,
      recommendedBudgetRecoveryCents: 0,
      note: null,
    };
  }

  async reconcileWeek(
    input: ReconcileWeekInput,
  ): Promise<WeeklyPlanVarianceSummary> {
    validateReconcileInput(input);
    const week = budgetWeekForDate(input.weekDate);
    if (input.reconciliationDate < week.end)
      throw new Error(
        `Week ${week.start}–${week.end} cannot be reconciled before Sunday.`,
      );
    const [budget, nextBudget, work] = await Promise.all([
      this.budgets.summary(input.weekDate),
      this.budgets.summary(addLocalDays(week.start, 7)),
      this.work.weekSummary(input.weekDate, addLocalDays(week.end, 1)),
    ]);
    if (
      budget.completeness === BudgetCompleteness.UnknownPretracking ||
      budget.completeness === BudgetCompleteness.PartialTracking
    )
      throw new Error(
        "Pretracking spending must be fully reconciled before closing this week.",
      );
    if (budget.unmappedExpenseCents > 0)
      throw new Error(
        "Every expense category must be mapped before closing this week.",
      );
    if (work.incomeVarianceCents === null)
      throw new Error(
        "Income variance cannot be finalized while a completed shift has missing tips.",
      );
    const fixedVariance =
      input.plannedFixedObligationsCents - input.actualFixedObligationsCents;
    const weeklyVariance =
      work.incomeVarianceCents +
      budget.spendingVarianceCents +
      fixedVariance +
      input.otherAdjustmentsCents;
    const now = this.nowSeconds();
    await this.database.write((database) => {
      const opening = priorDeficit(database, week.start);
      const recovered = Math.min(opening, Math.max(0, weeklyVariance));
      const closing =
        weeklyVariance < 0
          ? opening - weeklyVariance
          : Math.max(0, opening - weeklyVariance);
      const surplus = Math.max(0, weeklyVariance - opening);
      database.run(
        `INSERT INTO plan_variance_periods (
          week_start, week_end, income_variance_cents,
          spending_variance_cents, fixed_variance_cents,
          other_adjustments_cents, weekly_plan_variance_cents,
          opening_unrecovered_deficit_cents, recovered_deficit_cents,
          closing_unrecovered_deficit_cents, unallocated_surplus_cents,
          wpr_equivalent_minutes, recommended_next_week_baseline_cents,
          note, reconciled_at,
          needs_recalculation, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL)
        ON CONFLICT(week_start) DO UPDATE SET
          week_end = excluded.week_end,
          income_variance_cents = excluded.income_variance_cents,
          spending_variance_cents = excluded.spending_variance_cents,
          fixed_variance_cents = excluded.fixed_variance_cents,
          other_adjustments_cents = excluded.other_adjustments_cents,
          weekly_plan_variance_cents = excluded.weekly_plan_variance_cents,
          opening_unrecovered_deficit_cents = excluded.opening_unrecovered_deficit_cents,
          recovered_deficit_cents = excluded.recovered_deficit_cents,
          closing_unrecovered_deficit_cents = excluded.closing_unrecovered_deficit_cents,
          unallocated_surplus_cents = excluded.unallocated_surplus_cents,
          wpr_equivalent_minutes = excluded.wpr_equivalent_minutes,
          recommended_next_week_baseline_cents = excluded.recommended_next_week_baseline_cents,
          note = excluded.note, reconciled_at = excluded.reconciled_at,
          needs_recalculation = 0, updated_at = excluded.reconciled_at;`,
        [
          week.start,
          week.end,
          work.incomeVarianceCents,
          budget.spendingVarianceCents,
          fixedVariance,
          input.otherAdjustmentsCents,
          weeklyVariance,
          opening,
          recovered,
          closing,
          surplus,
          equivalentWprMinutes(closing),
          nextBudget.baselineCapCents,
          cleanNote(input.note),
          now,
        ],
      );
      const period = requirePeriod(database, week.start);
      database.run(
        "DELETE FROM plan_variance_allocations WHERE variance_period_id = ?;",
        [period.id],
      );
      database.run(
        "DELETE FROM budget_recovery_caps WHERE source_variance_period_id = ?;",
        [period.id],
      );
      if (recovered > 0)
        insertAllocation(
          database,
          period.id,
          recovered,
          "RECOVERY",
          null,
          "Recovered prior unrecovered plan variance",
          now,
        );
      if (surplus > 0) {
        const nextMilestone = nextMilestoneId(database, week.end);
        insertAllocation(
          database,
          period.id,
          surplus,
          "EXTRA_DEBT_PAYMENT",
          nextMilestone,
          "Positive weekly variance reserved for payoff; spending caps remain at baseline",
          now,
        );
        database.run(
          "UPDATE plan_variance_periods SET unallocated_surplus_cents = 0 WHERE id = ?;",
          [period.id],
        );
      }
      createNextWeekRecoveryCaps(
        database,
        period.id,
        week.start,
        week.end,
        closing,
        now,
      );
      database.run(
        `UPDATE plan_variance_periods SET needs_recalculation = 1
         WHERE week_start > ?;`,
        [week.start],
      );
    });
    return this.summary(input.weekDate, input.reconciliationDate);
  }

  history(): Promise<readonly WeeklyPlanVarianceSummary[]> {
    return this.database.read((database) =>
      queryRows(
        database,
        "SELECT * FROM weekly_plan_variance ORDER BY week_start;",
      ).map(storedSummary),
    );
  }
}

function createNextWeekRecoveryCaps(
  database: Database,
  periodId: number,
  weekStart: string,
  weekEnd: string,
  deficit: number,
  now: number,
): void {
  if (deficit <= 0) return;
  const targetWeek = addLocalDays(weekStart, 7);
  const milestone = queryOne(
    database,
    `SELECT due_date FROM payment_milestone_effective
     WHERE due_date > ? AND effective_planned_amount_cents IS NOT NULL
     ORDER BY due_date LIMIT 1;`,
    [weekEnd],
  );
  const weeks =
    milestone === null
      ? 1
      : Math.max(
          1,
          Math.ceil(
            (calendarDayDifference(
              requireString(milestone, "due_date"),
              targetWeek,
            ) +
              1) /
              7,
          ),
        );
  let reductionRemaining = Math.ceil(deficit / weeks);
  const configs = queryRows(
    database,
    `SELECT b.id AS bucket_id, c.normal_cap_cents, c.minimum_floor_cents
     FROM budget_buckets b
     JOIN budget_bucket_configs c ON c.budget_bucket_id = b.id
     WHERE b.code IN ('GAS', 'FOOD', 'MISCELLANEOUS')
       AND c.effective_start <= ?
       AND (c.effective_end IS NULL OR c.effective_end >= ?)
       AND c.effective_start = (
         SELECT MAX(c2.effective_start) FROM budget_bucket_configs c2
         WHERE c2.budget_bucket_id = b.id AND c2.effective_start <= ?
           AND (c2.effective_end IS NULL OR c2.effective_end >= ?)
       )
     ORDER BY c.recovery_priority, b.id;`,
    [targetWeek, targetWeek, targetWeek, targetWeek],
  );
  for (const config of configs) {
    const baseline = requireNumber(config, "normal_cap_cents");
    const floor = requireNumber(config, "minimum_floor_cents");
    const reduction = Math.min(
      reductionRemaining,
      Math.max(0, baseline - floor),
    );
    database.run(
      `INSERT INTO budget_recovery_caps (
        source_variance_period_id, target_week_start, budget_bucket_id,
        baseline_cap_cents, adjusted_cap_cents, recovery_amount_cents,
        created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(target_week_start, budget_bucket_id) DO UPDATE SET
        source_variance_period_id = excluded.source_variance_period_id,
        baseline_cap_cents = excluded.baseline_cap_cents,
        adjusted_cap_cents = excluded.adjusted_cap_cents,
        recovery_amount_cents = excluded.recovery_amount_cents,
        created_at = excluded.created_at;`,
      [
        periodId,
        targetWeek,
        requireNumber(config, "bucket_id"),
        baseline,
        baseline - reduction,
        reduction,
        now,
      ],
    );
    reductionRemaining -= reduction;
  }
}

function storedSummary(row: SqlRow): WeeklyPlanVarianceSummary {
  return {
    id: requireNumber(row, "id"),
    weekStart: requireString(row, "week_start"),
    weekEnd: requireString(row, "week_end"),
    reconciled: true,
    needsRecalculation: requireNumber(row, "needs_recalculation") === 1,
    incomeVarianceCents: requireNumber(row, "income_variance_cents"),
    spendingVarianceCents: requireNumber(row, "spending_variance_cents"),
    fixedVarianceCents: requireNumber(row, "fixed_variance_cents"),
    otherAdjustmentsCents: requireNumber(row, "other_adjustments_cents"),
    weeklyPlanVarianceCents: requireNumber(row, "weekly_plan_variance_cents"),
    openingUnrecoveredDeficitCents: requireNumber(
      row,
      "opening_unrecovered_deficit_cents",
    ),
    recoveredDeficitCents: requireNumber(row, "recovered_deficit_cents"),
    closingUnrecoveredDeficitCents: requireNumber(
      row,
      "closing_unrecovered_deficit_cents",
    ),
    allocatedSurplusCents: requireNumber(row, "allocated_surplus_cents"),
    unallocatedSurplusCents: requireNumber(row, "unallocated_surplus_cents"),
    wprEquivalentMinutes: requireNumber(row, "wpr_equivalent_minutes"),
    recommendedNextWeekCapCents:
      requireNumber(row, "recommended_next_week_baseline_cents") -
      requireNumber(row, "recommended_budget_recovery_cents"),
    recommendedBudgetRecoveryCents: requireNumber(
      row,
      "recommended_budget_recovery_cents",
    ),
    note: nullableString(row, "note"),
  };
}

function priorDeficit(database: Database, weekStart: string): number {
  const row = queryOne(
    database,
    `SELECT closing_unrecovered_deficit_cents AS deficit
     FROM plan_variance_periods WHERE week_start < ?
     ORDER BY week_start DESC LIMIT 1;`,
    [weekStart],
  );
  return row === null ? 0 : requireNumber(row, "deficit");
}

function requirePeriod(
  database: Database,
  weekStart: string,
): { readonly id: number } {
  const row = queryOne(
    database,
    "SELECT id FROM plan_variance_periods WHERE week_start = ?;",
    [weekStart],
  );
  if (row === null) throw new Error("Variance period could not be saved.");
  return { id: requireNumber(row, "id") };
}

function nextMilestoneId(database: Database, after: string): number | null {
  const row = queryOne(
    database,
    `SELECT id FROM payment_milestone_effective
     WHERE due_date > ? ORDER BY due_date LIMIT 1;`,
    [after],
  );
  return row === null ? null : requireNumber(row, "id");
}

function insertAllocation(
  database: Database,
  periodId: number,
  amount: number,
  type: string,
  milestoneId: number | null,
  note: string,
  now: number,
): void {
  database.run(
    `INSERT INTO plan_variance_allocations (
      variance_period_id, amount_cents, allocation_type,
      payment_milestone_id, note, created_at
    ) VALUES (?, ?, ?, ?, ?, ?);`,
    [periodId, amount, type, milestoneId, note, now],
  );
}

function equivalentWprMinutes(deficitCents: number): number {
  return Math.ceil((deficitCents * 60) / WPR_PLANNING_VALUE_PER_HOUR_CENTS);
}

function validateReconcileInput(input: ReconcileWeekInput): void {
  validateDate(input.weekDate, "Week");
  validateDate(input.reconciliationDate, "Reconciliation");
  for (const [label, value] of [
    ["Planned fixed obligations", input.plannedFixedObligationsCents],
    ["Actual fixed obligations", input.actualFixedObligationsCents],
  ] as const) {
    if (!Number.isSafeInteger(value) || value < 0)
      throw new Error(`${label} must use nonnegative whole cents.`);
  }
  if (!Number.isSafeInteger(input.otherAdjustmentsCents))
    throw new Error("Other adjustments must use whole cents.");
}

function validateDate(value: string, label: string): void {
  if (!isValidIsoDate(value)) throw new Error(`${label} date is invalid.`);
}

function cleanNote(value: string | null | undefined): string | null {
  const clean = value?.trim() ?? "";
  return clean.length === 0 ? null : clean;
}
