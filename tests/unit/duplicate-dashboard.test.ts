import { describe, expect, it } from "vitest";
import { renderDashboard } from "../../src/dashboard/dashboard-service";
import { receiptFingerprint } from "../../src/validation/duplicate";
import { BudgetBucketCode, BudgetCompleteness } from "../../src/types";

describe("receipt fingerprints", () => {
  it("normalizes merchant identity and distinguishes receipt-specific fields", async () => {
    const base = {
      merchant: "  SAFEWAY ",
      transactionDate: "2026-08-08",
      transactionTime: "12:43",
      amountCents: 1067,
      receiptNumber: "ABC-1",
    };
    const first = await receiptFingerprint(base);
    const normalized = await receiptFingerprint({
      ...base,
      merchant: "safeway",
    });
    const differentTime = await receiptFingerprint({
      ...base,
      transactionTime: "12:44",
    });
    expect(normalized).toEqual(first);
    expect(differentTime).not.toEqual(first);
    expect(first.byteLength).toBe(32);
  });
});

describe("dashboard Markdown", () => {
  it("renders both cash-flow directions and all MVP analysis sections", () => {
    const markdown = renderDashboard({
      month: "2026-08",
      incomeCents: 100_000,
      expenseCents: 25_000,
      netCents: 75_000,
      byIncomeType: [{ name: "Work", amountCents: 80_000 }],
      bySource: [{ name: "ATLAS", amountCents: 80_000 }],
      workBySource: [{ name: "ATLAS", amountCents: 80_000 }],
      tipsBySource: [{ name: "Thrive", amountCents: 20_000 }],
      byCategory: [{ name: "Groceries", amountCents: 15_000 }],
      byMerchant: [{ name: "Safeway", amountCents: 15_000 }],
      expectedProfit: {
        month: "2026-08",
        netBeforeExpectedRentCents: 75_000,
        expectedRentCents: 95_000,
        expectedProfitCents: -20_000,
      },
      creditPayoff: [
        {
          month: "2026-08",
          initialDebtCents: 100_000,
          creditPurchasesCents: 20_000,
          debtAdjustmentCents: 0,
          currentDebtCents: 90_000,
          payoffGoalCents: 30_000,
          paidCents: 30_000,
          progressPercent: 100,
          availableToPayCents: 25_000,
        },
      ],
      weeklyBudget: {
        weekStart: "2026-08-03",
        weekEnd: "2026-08-09",
        daysRemaining: 0,
        completeness: BudgetCompleteness.UnknownPretracking,
        buckets: [
          {
            code: BudgetBucketCode.Gas,
            name: "Gas",
            baselineCapCents: 1_500,
            adjustedCapCents: 1_500,
            minimumFloorCents: 1_000,
            recoveryPriority: 2,
            spentCents: 2_200,
            pendingCents: 0,
            remainingCents: -700,
          },
          {
            code: BudgetBucketCode.Food,
            name: "Food",
            baselineCapCents: 7_500,
            adjustedCapCents: 7_500,
            minimumFloorCents: 5_000,
            recoveryPriority: 3,
            spentCents: 5_000,
            pendingCents: 1_000,
            remainingCents: 2_500,
          },
          {
            code: BudgetBucketCode.Miscellaneous,
            name: "Miscellaneous",
            baselineCapCents: 2_000,
            adjustedCapCents: 2_000,
            minimumFloorCents: 0,
            recoveryPriority: 1,
            spentCents: 2_300,
            pendingCents: 0,
            remainingCents: -300,
          },
        ],
        baselineCapCents: 11_000,
        adjustedCapCents: 11_000,
        spentCents: 9_500,
        pendingCents: 1_000,
        remainingCents: 1_500,
        spendingVarianceCents: 1_500,
        unmappedExpenseCents: 0,
      },
      workWeek: {
        weekStart: "2026-08-03",
        weekEnd: "2026-08-09",
        weekClosed: false,
        sources: [],
        tipsEarnedCents: 0,
        cashTipsHeldCents: 0,
        tipsDepositedCents: 0,
        expectedPlanningValueCents: 0,
        actualPlanningValueCents: 0,
        incomeVarianceCents: null,
      },
      tipAnalytics: {
        shiftCount: 0,
        totalTipsCents: 0,
        averageTipsPerShiftCents: null,
        medianTipsPerShiftCents: null,
        averageTipsPerHourCents: null,
        minimumTipsCents: null,
        maximumTipsCents: null,
        belowMinimumPercent: null,
        bestWeekday: null,
        lowestWeekday: null,
        fourWeekAverageCents: null,
        currentMonthAverageCents: null,
        byWeekday: [],
        byMonth: [],
        bySeason: [],
      },
      debtPayoff: {
        planId: 1,
        planName: "Capital One Credit Card Payoff",
        status: "NEEDS_RECONCILIATION",
        trackingStartDate: "2026-08-07",
        targetPayoffDate: "2026-10-30",
        latestSafePayoffDate: "2026-11-13",
        projectedPayoffDate: null,
        projectionIsEstimate: true,
        protectedCushionCents: 30_000,
        modeledDebtCents: 100_000,
        reconciledDebtCents: null,
        pendingDebtEffectCents: 0,
        debtReconciliationDifferenceCents: null,
        debtReconciliationDate: null,
        originalPlanTotalCents: 397_900,
        paymentsCompletedCents: 0,
        remainingPlannedPaymentCents: 397_900,
        nextPayment: null,
        milestones: [],
      },
      planVariance: {
        id: null,
        weekStart: "2026-08-03",
        weekEnd: "2026-08-09",
        reconciled: false,
        needsRecalculation: false,
        incomeVarianceCents: null,
        spendingVarianceCents: 1_500,
        fixedVarianceCents: 0,
        otherAdjustmentsCents: 0,
        weeklyPlanVarianceCents: null,
        openingUnrecoveredDeficitCents: 0,
        recoveredDeficitCents: 0,
        closingUnrecoveredDeficitCents: 0,
        allocatedSurplusCents: 0,
        unallocatedSurplusCents: 0,
        wprEquivalentMinutes: 0,
        recommendedNextWeekCapCents: 11_000,
        recommendedBudgetRecoveryCents: 0,
        note: null,
      },
      accounts: [],
      safeToPay: {
        eligibleClearedLiquidCashCents: 50_000,
        protectedCushionTargetCents: 30_000,
        protectedCushionAvailableCents: 30_000,
        cushionProtected: true,
        nearTermObligationsCents: 0,
        pendingDebitOutflowsCents: 0,
        essentialSpendingReserveCents: 6_000,
        negativeReconciliationGuardCents: 0,
        safeToPayNowCents: 14_000,
        safeToPayReliable: false,
        checkingReconciliationDifferenceCents: null,
        remainingPlanTargetCents: 396_900,
        fundedForNextPaymentCents: 0,
      },
      stalePending: [],
      expectedIncome: [
        {
          event: {
            id: 1,
            name: "Mom assistance",
            sourceName: "Mom Help",
            incomeType: 5,
            expectedAmountCents: 150_000,
            amountToleranceCents: 0,
            windowStart: null,
            windowEnd: null,
            oneTime: true,
            planAllocation: "PAYOFF",
            active: true,
          },
          receivedAmountCents: 0,
          remainingAmountCents: 150_000,
          state: "UPCOMING",
        },
      ],
      alerts: [],
      debtPaymentsCents: 50_000,
      transfersCents: 7_500,
      spendingAnalytics: {
        byCategory: [{ name: "Groceries", amountCents: 15_000 }],
        byBudgetBucket: [{ name: "FOOD", amountCents: 15_000 }],
        byWeekday: [],
        byWeek: [],
        byMonth: [],
        bySeason: [],
        averageTransactionCents: 15_000,
        largestPurchases: [{ name: "Safeway", amountCents: 15_000 }],
        highestSpendMerchants: [
          {
            merchant: "Safeway",
            transactionCount: 1,
            totalSpentCents: 15_000,
            averageTransactionCents: 15_000,
          },
        ],
        mostFrequentMerchants: [
          {
            merchant: "Safeway",
            transactionCount: 1,
            totalSpentCents: 15_000,
            averageTransactionCents: 15_000,
          },
        ],
        topItems: [],
        budgetAdherence: {
          trackedWeekCount: 0,
          overBudgetWeekCount: 0,
          overBudgetPercent: null,
          averageWeeklySurplusCents: null,
          averageWeeklyDeficitCents: null,
        },
      },
      workAnalytics: [],
      payoffAnalytics: {
        originalTargetDate: "2026-10-30",
        projectedTargetDate: null,
        daysAheadOfPlan: null,
        originalPlannedPaymentsCents: 396_900,
        actualPaymentsCents: 0,
        cumulativeIncomeVarianceCents: 0,
        cumulativeSpendingVarianceCents: 0,
        cumulativePlanVarianceCents: 0,
        payoffSurplusAllocationsCents: 0,
        milestoneReductionCents: 0,
        estimatedInterestAvoidedCents: null,
      },
      recentTransactions: [],
    });
    expect(markdown).toContain("Income | $1,000.00");
    expect(markdown).toContain("Economic expenses | $250.00");
    expect(markdown).toContain("Economic net | +$750.00");
    expect(markdown).toContain("### Expected Profits");
    expect(markdown).toContain("Expected profit | -$200.00");
    expect(markdown).toContain("## Debt Payoff Schedule");
    expect(markdown).toContain("## This Week");
    expect(markdown).toContain("## Weekly Plan Variance");
    expect(markdown).toContain("### Payment Capacity");
    expect(markdown).toContain("## Accounts & Reconciliation");
    expect(markdown).toContain("Current incl. Pending");
    expect(markdown).toContain("New credit-card purchases stay pending");
    expect(markdown).toContain("### Expected Income & Assistance");
    expect(markdown).toContain("## Needs Attention");
    expect(markdown).toContain("Gas is $7.00 over its category target");
    expect(markdown).toContain("Overall week remains $15.00 under");
    expect(markdown).toContain("## Work & Income");
    expect(markdown).toContain("## Tip Analytics");
    expect(markdown).toContain("## Payoff Status");
    expect(markdown).toContain("100.0%");
    expect(markdown).toContain("### By Source");
    expect(markdown).toContain("### Work Income");
    expect(markdown).toContain("### Tip Income");
    expect(markdown).toContain("## Spending");
    expect(markdown).toContain("### Highest Spend Merchants");
    expect(markdown).toContain("### Most Frequent Merchants");
    expect(markdown).toContain("## Monthly Cash Flow");
    expect(markdown).toContain("## Recent Transactions");
    expect(markdown).toContain("Completeness: UNKNOWN PRETRACKING");
    expect(markdown).toContain("Cumulative plan variance: $0.00");
    const orderedHeadings = [
      "## Payoff Status",
      "## Next Payment",
      "## This Week",
      "## Weekly Plan Variance",
      "## Work & Income",
      "## Tips",
      "## Accounts & Reconciliation",
      "## Needs Attention",
      "## Debt Payoff Schedule",
      "## Monthly Cash Flow",
      "## Spending",
      "## Income",
      "## Tip Analytics",
      "## Recent Transactions",
    ];
    for (let index = 1; index < orderedHeadings.length; index += 1) {
      expect(markdown.indexOf(orderedHeadings[index] ?? "")).toBeGreaterThan(
        markdown.indexOf(orderedHeadings[index - 1] ?? ""),
      );
    }
  });
});
