import { beforeEach, describe, expect, it } from "vitest";
import { BudgetService } from "../../src/budget/budget-service";
import { FinanceAnalyticsService } from "../../src/analytics/finance-analytics-service";
import type { FinanceDatabase } from "../../src/database/database";
import { queryRows } from "../../src/database/query";
import { ExpenseCategoryService } from "../../src/expense/category-service";
import { ExpenseService } from "../../src/expense/expense-service";
import { MerchantService } from "../../src/expense/merchant-service";
import { SourceService } from "../../src/sources/source-service";
import {
  BudgetBucketCode,
  ClearingStatus,
  PaymentMethod,
} from "../../src/types";
import { PlanVarianceService } from "../../src/variance/plan-variance-service";
import { IncomeExpectationService } from "../../src/work/income-expectation-service";
import { WorkSessionService } from "../../src/work/work-session-service";
import { createTestDatabase, uuidSequence } from "../helpers/database";

describe("weekly plan variance and adaptive recovery", () => {
  let database: FinanceDatabase;
  let budgets: BudgetService;
  let work: WorkSessionService;
  let variance: PlanVarianceService;
  let expenses: ExpenseService;
  let groceryCategoryId: number;

  beforeEach(async () => {
    ({ database } = await createTestDatabase());
    let now = 1_700_000_000;
    const uuids = uuidSequence();
    budgets = new BudgetService(database, () => now++);
    const sources = new SourceService(database, () => now++);
    const expectations = new IncomeExpectationService(
      database,
      sources,
      () => now++,
    );
    work = new WorkSessionService(
      database,
      sources,
      expectations,
      uuids,
      () => now++,
    );
    variance = new PlanVarianceService(
      database,
      { budgets, work },
      () => now++,
    );
    const categories = new ExpenseCategoryService(database, () => now++);
    expenses = new ExpenseService(
      database,
      categories,
      new MerchantService(database),
      uuids,
      () => now++,
    );
    groceryCategoryId = (await categories.getOrCreate("Groceries")).id;
    await expectations.ensureBaselineExpectations();
    await budgets.setPretrackingTotals({
      gasCents: 0,
      foodCents: 0,
      miscellaneousCents: 0,
    });
  });

  it("persists the exact -$18 example from $576 expected, $540 actual, and $92 spending", async () => {
    await logThriveBaseline();
    await work.saveWprSession({
      workDate: "2026-08-09",
      hoursWorked: 11.25,
    });
    await saveFoodExpense(9_200, "2026-08-09");

    const closed = await variance.reconcileWeek({
      weekDate: "2026-08-09",
      reconciliationDate: "2026-08-09",
      plannedFixedObligationsCents: 0,
      actualFixedObligationsCents: 0,
      otherAdjustmentsCents: 0,
    });
    expect(closed).toMatchObject({
      incomeVarianceCents: -3_600,
      spendingVarianceCents: 1_800,
      fixedVarianceCents: 0,
      weeklyPlanVarianceCents: -1_800,
      closingUnrecoveredDeficitCents: 1_800,
      wprEquivalentMinutes: 113,
      reconciled: true,
    });
  });

  it("spreads recovery to the next milestone, respects floors, carries deficits, and never rolls surplus into spending", async () => {
    await logFullExpectedIncome();
    await saveFoodExpense(11_000, "2026-08-09");
    const first = await variance.reconcileWeek({
      weekDate: "2026-08-09",
      reconciliationDate: "2026-08-09",
      plannedFixedObligationsCents: 0,
      actualFixedObligationsCents: 0,
      otherAdjustmentsCents: -6_000,
      note: "Unexpected cost",
    });
    expect(first).toMatchObject({
      weeklyPlanVarianceCents: -6_000,
      closingUnrecoveredDeficitCents: 6_000,
      recommendedBudgetRecoveryCents: 3_000,
      recommendedNextWeekCapCents: 8_000,
      wprEquivalentMinutes: 375,
    });
    const recoveryWeek = await budgets.summary("2026-08-16");
    expect(recoveryWeek).toMatchObject({
      baselineCapCents: 11_000,
      adjustedCapCents: 8_000,
    });
    expect(
      recoveryWeek.buckets.map(({ code, adjustedCapCents }) => [
        code,
        adjustedCapCents,
      ]),
    ).toEqual([
      [BudgetBucketCode.Gas, 1_000],
      [BudgetBucketCode.Food, 7_000],
      [BudgetBucketCode.Miscellaneous, 0],
    ]);

    const second = await variance.reconcileWeek({
      weekDate: "2026-08-16",
      reconciliationDate: "2026-08-16",
      plannedFixedObligationsCents: 0,
      actualFixedObligationsCents: 0,
      otherAdjustmentsCents: 54_600,
    });
    expect(second).toMatchObject({
      openingUnrecoveredDeficitCents: 6_000,
      weeklyPlanVarianceCents: 8_000,
      recoveredDeficitCents: 6_000,
      closingUnrecoveredDeficitCents: 0,
      allocatedSurplusCents: 2_000,
      unallocatedSurplusCents: 0,
      recommendedNextWeekCapCents: 11_000,
    });
    expect((await budgets.summary("2026-08-23")).adjustedCapCents).toBe(11_000);
    await variance.reconcileWeek({
      weekDate: "2026-08-16",
      reconciliationDate: "2026-08-16",
      plannedFixedObligationsCents: 0,
      actualFixedObligationsCents: 0,
      otherAdjustmentsCents: 54_600,
    });
    await database.read((sqlite) => {
      expect(
        queryRows(
          sqlite,
          `SELECT allocation_type, amount_cents
           FROM plan_variance_allocations ORDER BY id;`,
        ),
      ).toEqual([
        { allocation_type: "RECOVERY", amount_cents: 6_000 },
        { allocation_type: "EXTRA_DEBT_PAYMENT", amount_cents: 2_000 },
      ]);
      expect(
        queryRows(
          sqlite,
          `SELECT week_start, weekly_plan_variance_cents,
                  running_plan_variance_cents
           FROM payoff_variance_analytics ORDER BY week_start;`,
        ),
      ).toEqual([
        {
          week_start: "2026-08-03",
          weekly_plan_variance_cents: -6_000,
          running_plan_variance_cents: -6_000,
        },
        {
          week_start: "2026-08-10",
          weekly_plan_variance_cents: 8_000,
          running_plan_variance_cents: 2_000,
        },
      ]);
    });
    expect(
      await new FinanceAnalyticsService(database).payoffSummary("2026-08-16"),
    ).toMatchObject({
      cumulativeIncomeVarianceCents: -57_600,
      cumulativeSpendingVarianceCents: 11_000,
      cumulativePlanVarianceCents: 2_000,
      payoffSurplusAllocationsCents: 2_000,
      milestoneReductionCents: 0,
    });

    await saveFoodExpense(100, "2026-08-09");
    expect((await variance.summary("2026-08-09")).needsRecalculation).toBe(
      true,
    );
  });

  it("refuses to close a week while completed-shift tips are unknown", async () => {
    await work.saveThriveShift({
      workDate: "2026-08-09",
      hoursWorked: 7.5,
      tipsEarnedCents: null,
    });
    await expect(
      variance.reconcileWeek({
        weekDate: "2026-08-09",
        reconciliationDate: "2026-08-09",
        plannedFixedObligationsCents: 0,
        actualFixedObligationsCents: 0,
        otherAdjustmentsCents: 0,
      }),
    ).rejects.toThrow("missing tips");
  });

  async function logThriveBaseline(): Promise<void> {
    for (let index = 0; index < 4; index += 1) {
      await work.saveThriveShift({
        workDate: index < 2 ? "2026-08-07" : "2026-08-08",
        hoursWorked: 7.5,
        tipsEarnedCents: 3_000,
        scheduledShift: true,
      });
    }
  }

  async function logFullExpectedIncome(): Promise<void> {
    await logThriveBaseline();
    await work.saveWprSession({
      workDate: "2026-08-09",
      hoursWorked: 15,
    });
  }

  function saveFoodExpense(amountCents: number, transactionDate: string) {
    return expenses.saveManual({
      amountCents,
      categoryId: groceryCategoryId,
      paymentMethod: PaymentMethod.Credit,
      clearingStatus: ClearingStatus.Posted,
      transactionDate,
      transactionTime: null,
    });
  }
});
