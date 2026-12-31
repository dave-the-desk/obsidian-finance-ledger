import type { Database } from "sql.js";
import { BudgetService } from "../budget/budget-service";
import { TipAnalyticsService } from "../analytics/tip-analytics-service";
import type { FinanceDatabase } from "../database/database";
import {
  queryOne,
  queryRows,
  requireNumber,
  requireString,
} from "../database/query";
import { localDateTime } from "../dates";
import { formatCents } from "../money";
import { SourceService } from "../sources/source-service";
import type {
  CreditPayoffMonth,
  DashboardSummary,
  ExpectedProfit,
  NamedAmount,
} from "../types";
import { BudgetCompleteness, ClearingStatus } from "../types";
import { IncomeExpectationService } from "../work/income-expectation-service";
import { WorkSessionService } from "../work/work-session-service";
import { PayoffPlanService } from "../payoff/payoff-plan-service";
import { PlanVarianceService } from "../variance/plan-variance-service";
import { AccountReconciliationService } from "../accounts/account-reconciliation-service";
import { ExpectedEventService } from "../obligations/expected-event-service";
import { FinanceAlertService } from "../alerts/finance-alert-service";
import { addLocalDays, calendarDayDifference } from "../budget/budget-period";
import { FinanceAnalyticsService } from "../analytics/finance-analytics-service";
import { RecentTransactionService } from "../analytics/recent-transaction-service";

export class DashboardService {
  private readonly budgets: BudgetService;
  private readonly work: WorkSessionService;
  private readonly tips: TipAnalyticsService;
  private readonly payoff: PayoffPlanService;
  private readonly variance: PlanVarianceService;
  private readonly reconciliation: AccountReconciliationService;
  private readonly events: ExpectedEventService;
  private readonly alertService: FinanceAlertService;
  private readonly analytics: FinanceAnalyticsService;
  private readonly recent: RecentTransactionService;

  constructor(private readonly database: FinanceDatabase) {
    this.budgets = new BudgetService(database);
    const sources = new SourceService(database);
    const expectations = new IncomeExpectationService(database, sources);
    this.work = new WorkSessionService(database, sources, expectations);
    this.tips = new TipAnalyticsService(database);
    this.payoff = new PayoffPlanService(database);
    this.variance = new PlanVarianceService(database, {
      budgets: this.budgets,
      work: this.work,
    });
    this.reconciliation = new AccountReconciliationService(
      database,
      this.budgets,
    );
    this.events = new ExpectedEventService(database);
    this.alertService = new FinanceAlertService(database);
    this.analytics = new FinanceAnalyticsService(database);
    this.recent = new RecentTransactionService(database);
  }

  async summary(month: string, today = new Date()): Promise<DashboardSummary> {
    requireMonth(month);
    const localDate = localDateTime(today).date;
    const [
      weeklyBudget,
      workWeek,
      tipAnalytics,
      debtPayoff,
      planVariance,
      accounts,
      safeToPay,
      stalePending,
      expectedIncome,
      alerts,
      spendingAnalytics,
      workAnalytics,
      payoffAnalytics,
      recentTransactions,
    ] = await Promise.all([
      this.budgets.summary(localDate),
      this.work.weekSummary(localDate, localDate),
      this.tips.summary(localDate),
      this.payoff.summary(localDate),
      this.variance.summary(localDate, localDate),
      this.reconciliation.list(),
      this.reconciliation.safeToPay(localDate),
      this.reconciliation.stalePending(localDate),
      this.events.incomeStatuses(localDate),
      this.alertService.alerts(localDate),
      this.analytics.spending(month),
      this.analytics.work(month),
      this.analytics.payoffSummary(localDate),
      this.recent.list(),
    ]);
    return this.database.read((database) => {
      const prefix = `${month}%`;
      const totals = queryOne(
        database,
        `SELECT
           COALESCE(SUM(CASE WHEN entry_type = 1 THEN amount_cents ELSE 0 END), 0) AS income,
           COALESCE(SUM(CASE WHEN entry_type = 0 AND signed_amount_cents < 0 THEN amount_cents ELSE 0 END), 0) AS expenses,
           COALESCE(SUM(signed_amount_cents), 0) AS net,
           (SELECT COALESCE(SUM(amount_cents), 0) FROM debt_payments
             WHERE transaction_date LIKE ?) AS debt_payments,
           (SELECT COALESCE(SUM(t.amount_cents), 0)
             FROM account_transfers t JOIN accounts destination
               ON destination.id = t.destination_account_id
             WHERE t.transaction_date LIKE ?
               AND destination.account_type <> 'CREDIT_CARD') AS transfers
         FROM ledger WHERE transaction_date LIKE ?;`,
        [prefix, prefix, prefix],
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
           WHERE entry_type = 1 AND voided_at IS NULL AND transaction_date LIKE ?
           GROUP BY income_type ORDER BY amount DESC;`,
          prefix,
        ),
        bySource: namedAmounts(
          database,
          `SELECT s.name, SUM(e.amount_cents) AS amount
           FROM ledger_entries e JOIN income_sources s ON s.id = e.source_id
           WHERE e.entry_type = 1 AND e.voided_at IS NULL AND e.transaction_date LIKE ?
           GROUP BY s.id ORDER BY amount DESC, s.name COLLATE NOCASE;`,
          prefix,
        ),
        workBySource: bySourceAndType(database, prefix, 1),
        tipsBySource: bySourceAndType(database, prefix, 2),
        byCategory: namedAmounts(
          database,
          `SELECT COALESCE(c.name, 'Uncategorized') AS name,
                  SUM(e.amount_cents) AS amount
           FROM economic_expenses e
           LEFT JOIN expense_categories c ON c.id = e.expense_category_id
           WHERE e.transaction_date LIKE ?
           GROUP BY e.expense_category_id ORDER BY amount DESC;`,
          prefix,
        ),
        byMerchant: namedAmounts(
          database,
          `SELECT merchant AS name, SUM(amount_cents) AS amount
           FROM economic_expenses
           WHERE merchant IS NOT NULL AND transaction_date LIKE ?
           GROUP BY merchant ORDER BY amount DESC, merchant COLLATE NOCASE LIMIT 10;`,
          prefix,
        ),
        expectedProfit: expectedProfit(database, today),
        creditPayoff: creditPayoffMonths(database, month),
        weeklyBudget,
        workWeek,
        tipAnalytics,
        debtPayoff,
        planVariance,
        accounts,
        safeToPay,
        stalePending,
        expectedIncome,
        alerts,
        debtPaymentsCents: requireNumber(totals, "debt_payments"),
        transfersCents: requireNumber(totals, "transfers"),
        spendingAnalytics,
        workAnalytics,
        payoffAnalytics,
        recentTransactions,
      };
    });
  }
}

export function renderDashboard(summary: DashboardSummary): string {
  return [
    "# Finance Dashboard",
    "",
    renderPayoffStatus(summary.debtPayoff, summary.payoffAnalytics),
    renderNextPayment(
      summary.debtPayoff,
      addLocalDays(
        summary.weeklyBudget.weekEnd,
        -summary.weeklyBudget.daysRemaining,
      ),
    ),
    renderSafeToPay(summary.safeToPay),
    renderWeeklyBudget(summary.weeklyBudget),
    renderPlanVariance(summary.planVariance),
    renderWorkWeek(summary.workWeek, summary.workAnalytics),
    renderTipStatus(summary.workWeek),
    renderAccountReconciliation(summary.accounts),
    renderNeedsAttention(summary.alerts),
    renderExpectedIncome(summary.expectedIncome),
    renderDebtPayoffSchedule(
      summary.debtPayoff,
      summary.payoffAnalytics,
      summary.creditPayoff,
    ),
    renderMonthlyCashFlow(summary),
    renderSpendingAnalytics(summary.spendingAnalytics),
    renderIncomeSummary(summary),
    renderTipAnalytics(summary.tipAnalytics),
    renderRecentTransactions(summary.recentTransactions),
    "_Generated from `finances.sqlite`, the authoritative ledger._",
    "",
  ].join("\n");
}

function renderExpectedIncome(
  values: DashboardSummary["expectedIncome"],
): string {
  if (values.length === 0) return "";
  const rows = values
    .map(
      (value) =>
        `| ${escapeCell(value.event.name)} | ${formatCents(value.event.expectedAmountCents)} | ${formatCents(value.receivedAmountCents)} | ${formatCents(value.remainingAmountCents)} | ${value.state} |`,
    )
    .join("\n");
  return [
    "### Expected Income & Assistance",
    "",
    "Expected income is forecast-only until a deposit is actually recorded.",
    "",
    "| Event | Expected | Received | Remaining | Status |",
    "|---|---:|---:|---:|---|",
    rows,
    "",
  ].join("\n");
}

function renderNeedsAttention(alerts: DashboardSummary["alerts"]): string {
  if (alerts.length === 0) return "## Needs Attention\n\nNo active alerts.\n";
  return [
    "## Needs Attention",
    "",
    ...alerts.flatMap((alert) => [
      `- **${alert.severity} — ${alert.title}:** ${alert.message}`,
      "",
    ]),
  ].join("\n");
}

function renderSafeToPay(value: DashboardSummary["safeToPay"]): string {
  const lines = [
    "### Payment Capacity",
    "",
    `Remaining plan target: ${formatCents(value.remainingPlanTargetCents)}`,
    `Funded for next payment: ${formatCents(value.fundedForNextPaymentCents)}`,
    `Safe to pay now: ${formatCents(value.safeToPayNowCents)}`,
    "",
    `Eligible cleared liquid cash: ${formatCents(value.eligibleClearedLiquidCashCents)}`,
    `Protected cushion: ${formatCents(value.protectedCushionAvailableCents)} / ${formatCents(value.protectedCushionTargetCents)} · ${value.cushionProtected ? "Protected" : "Shortfall"}`,
    `Pending debit outflows: ${formatCents(value.pendingDebitOutflowsCents)}`,
    `Essential spending reserve: ${formatCents(value.essentialSpendingReserveCents)}`,
    "",
  ];
  if (!value.safeToPayReliable) {
    lines.push(
      value.checkingReconciliationDifferenceCents === null
        ? "⚠ Checking has not been reconciled. Safe-to-pay may be unreliable."
        : `⚠ Checking is unreconciled by ${formatCents(Math.abs(value.checkingReconciliationDifferenceCents))}. Safe-to-pay may be unreliable.`,
      "",
    );
  }
  return lines.join("\n");
}

function renderAccountReconciliation(
  accounts: DashboardSummary["accounts"],
): string {
  const rows = accounts
    .map((account) => {
      const currentWithPending =
        account.derivedActualBalanceCents === null
          ? null
          : account.derivedActualBalanceCents + account.pendingEffectCents;
      return `| ${escapeCell(account.accountName)} | ${formatCents(account.calculatedBalanceCents)} | ${account.derivedActualBalanceCents === null ? "—" : formatCents(account.derivedActualBalanceCents)} | ${formatSigned(account.pendingEffectCents)} | ${currentWithPending === null ? "—" : formatCents(currentWithPending)} | ${account.differenceCents === null ? "—" : formatSigned(account.differenceCents)} | ${account.state === "MATCHED" ? "✓" : "⚠ " + account.state.replace(/_/gu, " ")} |`;
    })
    .join("\n");
  return [
    "## Accounts & Reconciliation",
    "",
    "New credit-card purchases stay pending by default. The current balance includes them until the next official balance reconciliation.",
    "",
    "| Account | Ledger Balance | Current Posted Balance | Pending | Current incl. Pending | Unexplained Difference | Status |",
    "|---|---:|---:|---:|---:|---:|---|",
    rows,
    "",
  ].join("\n");
}

function renderPayoffStatus(
  value: DashboardSummary["debtPayoff"],
  analytics: DashboardSummary["payoffAnalytics"],
): string {
  return [
    "## Payoff Status",
    "",
    `Status: **${value.status.replace(/_/gu, " ")}**`,
    `Target payoff: ${value.targetPayoffDate}`,
    `Projected payoff (estimate): ${value.projectedPayoffDate ?? "Needs debt reconciliation"}`,
    `Latest-safe payoff: ${value.latestSafePayoffDate}`,
    "",
    `Current posted card debt: ${value.reconciledDebtCents === null ? "Not reconciled" : formatCents(value.reconciledDebtCents)}`,
    `Pending card activity: ${formatSigned(value.pendingDebtEffectCents)}`,
    `Modeled card debt (posted + pending): ${formatCents(value.modeledDebtCents)}`,
    `Unexplained difference: ${value.debtReconciliationDifferenceCents === null ? "—" : formatSigned(value.debtReconciliationDifferenceCents)}`,
    "",
    `Original payment-plan target: ${formatCents(value.originalPlanTotalCents)} plus issuer exact final payoff`,
    `Payments completed: ${formatCents(value.paymentsCompletedCents)}`,
    `Remaining known planned payments: ${formatCents(value.remainingPlannedPaymentCents)}`,
    `Cumulative plan variance: ${formatSigned(analytics.cumulativePlanVarianceCents)}`,
    `Protected emergency cushion: ${formatCents(value.protectedCushionCents)}`,
    "",
  ].join("\n");
}

function renderNextPayment(
  value: DashboardSummary["debtPayoff"],
  today: string,
): string {
  const next = value.nextPayment;
  if (next === null)
    return "## Next Payment\n\nAll plan milestones are paid.\n";
  const target =
    next.plannedAmountCents === null
      ? "Issuer exact payoff"
      : formatCents(next.plannedAmountCents);
  const gap =
    next.fundingGapCents === null
      ? "Determined by issuer"
      : formatCents(next.fundingGapCents);
  const days = calendarDayDifference(next.dueDate, today);
  return [
    "## Next Payment",
    "",
    `Date: ${next.dueDate}`,
    `Status: ${next.status.replace(/_/gu, " ")}`,
    `Target: ${target}`,
    `Funded: ${formatCents(next.fundedCents)}`,
    `Paid: ${formatCents(next.paidCents)}`,
    `Funding gap: ${gap}`,
    `Days remaining: ${Math.max(0, days).toString()}`,
    "",
  ].join("\n");
}

function renderWorkWeek(
  value: DashboardSummary["workWeek"],
  analytics: DashboardSummary["workAnalytics"],
): string {
  const sections = value.sources.flatMap((source) => {
    const hours = `${(source.actualMinutes / 60).toFixed(2)} / ${(source.expectedMinutes / 60).toFixed(2)} hours`;
    const rows = [
      `Expected wages: ${formatCents(source.expectedWageCents)}`,
      `Logged wages: ${formatCents(source.actualWageCents)}`,
      `Planning value after reserve: ${formatCents(source.actualPlanningValueCents)}`,
    ];
    if (source.expectedShifts !== null) {
      rows.unshift(
        `Completed shifts: ${source.completedShifts.toString()} / ${source.expectedShifts.toString()}`,
      );
      rows.push(
        `Expected tips: ${formatCents(source.expectedTipCents)}`,
        `Tips entered: ${formatCents(source.confirmedTipCents)}`,
        `Tip variance: ${formatSigned(source.tipGrossVarianceCents)} gross / ${formatSigned(source.tipPlanningVarianceCents)} planning`,
      );
      if (source.missingTipCount > 0) {
        rows.push(
          `⚠ Tips have not been entered for ${source.missingTipCount.toString()} completed shift(s).`,
        );
      }
    } else if (
      value.weekClosed &&
      source.actualMinutes < source.expectedMinutes
    ) {
      rows.push(
        `WPR shortfall: ${((source.expectedMinutes - source.actualMinutes) / 60).toFixed(2)} hours · Plan impact ${formatSigned(source.hoursPlanningVarianceCents)}`,
      );
    } else {
      rows.push(
        `${Math.max(0, (source.expectedMinutes - source.actualMinutes) / 60).toFixed(2)} hours remaining this week.`,
      );
    }
    return [`### ${source.sourceName}`, "", hours, "", ...rows, ""];
  });
  return [
    "## Work & Income",
    "",
    ...sections,
    "### Monthly Work Efficiency",
    "",
    ...(analytics.length === 0
      ? ["No work sessions logged this month."]
      : analytics.map(
          (source) =>
            `${source.sourceName}: ${(source.totalMinutes / 60).toFixed(2)} hours · ${formatCents(source.combinedGrossCents)} combined · ${source.combinedPerHourCents === null ? "—" : formatCents(source.combinedPerHourCents)}/hour`,
        )),
    "",
    `Expected weekly planning value: ${formatCents(value.expectedPlanningValueCents)}`,
    `Logged weekly planning value: ${formatCents(value.actualPlanningValueCents)}`,
    `Income variance: ${value.incomeVarianceCents === null ? "Not finalized" : formatSigned(value.incomeVarianceCents)}`,
    "",
  ].join("\n");
}

function renderTipStatus(value: DashboardSummary["workWeek"]): string {
  return [
    "## Tips",
    "",
    `Tips earned this week: ${formatCents(value.tipsEarnedCents)}`,
    `Cash awaiting deposit: ${formatCents(value.cashTipsHeldCents)}`,
    `Transferred to checking: ${formatCents(value.tipsDepositedCents)}`,
    ...(value.cashTipsHeldCents > 0
      ? [
          `⚠ ${formatCents(value.cashTipsHeldCents)} in tracked cash tips has not been deposited.`,
        ]
      : []),
    "",
  ].join("\n");
}

function renderPlanVariance(value: DashboardSummary["planVariance"]): string {
  const total =
    value.weeklyPlanVarianceCents === null
      ? "Not finalized"
      : formatSigned(value.weeklyPlanVarianceCents);
  const lines = [
    "## Weekly Plan Variance",
    "",
    `${value.weekStart} through ${value.weekEnd}${value.reconciled ? " · Reconciled" : " · Open"}`,
    "",
    "| Component | Amount |",
    "|---|---:|",
    `| Income | ${value.incomeVarianceCents === null ? "Not finalized" : formatSigned(value.incomeVarianceCents)} |`,
    `| Spending | ${formatSigned(value.spendingVarianceCents)} |`,
    `| Fixed costs | ${formatSigned(value.fixedVarianceCents)} |`,
    `| Other adjustments | ${formatSigned(value.otherAdjustmentsCents)} |`,
    `| **Weekly variance** | **${total}** |`,
    "",
  ];
  if (value.needsRecalculation)
    lines.push("⚠ This reconciled week changed and needs recalculation.", "");
  if (value.closingUnrecoveredDeficitCents > 0) {
    lines.push(
      `Recovery required: ${formatCents(value.closingUnrecoveredDeficitCents)}.`,
      `Recommended next-week cap: ${formatCents(value.recommendedNextWeekCapCents)} (${formatCents(value.recommendedBudgetRecoveryCents)} below baseline).`,
      `Equivalent option: approximately ${(value.wprEquivalentMinutes / 60).toFixed(2)} additional WPR hours, optional and combinable with spending reductions.`,
      "",
    );
  } else if (value.allocatedSurplusCents > 0) {
    lines.push(
      `${formatCents(value.allocatedSurplusCents)} of positive variance is allocated toward payoff; next week's spending cap remains at baseline.`,
      "",
    );
  } else {
    lines.push("No unrecovered plan deficit.", "");
  }
  return lines.join("\n");
}

function renderTipAnalytics(value: DashboardSummary["tipAnalytics"]): string {
  if (value.shiftCount === 0) {
    return "## Tip Analytics\n\nNo confirmed tip history yet.\n";
  }
  return [
    "## Tip Analytics",
    "",
    `Confirmed shifts: ${value.shiftCount.toString()}`,
    `Average tips per shift: ${formatCents(value.averageTipsPerShiftCents ?? 0)}`,
    `Median tips per shift: ${formatCents(value.medianTipsPerShiftCents ?? 0)}`,
    `Average tips per hour: ${formatCents(value.averageTipsPerHourCents ?? 0)}`,
    `Best weekday: ${value.bestWeekday ?? "—"}`,
    `Lowest weekday: ${value.lowestWeekday ?? "—"}`,
    `Shifts below $30: ${value.belowMinimumPercent?.toFixed(1) ?? "—"}%`,
    `Four-week average: ${value.fourWeekAverageCents === null ? "—" : formatCents(value.fourWeekAverageCents)}`,
    `Current-month average: ${value.currentMonthAverageCents === null ? "—" : formatCents(value.currentMonthAverageCents)}`,
    "",
    value.shiftCount < 12
      ? "Not enough history for meaningful seasonal comparison."
      : `Seasonal averages: ${value.bySeason.map((season) => `${season.name} ${formatCents(season.averageTipsPerShiftCents)}/shift`).join(" · ")}`,
    "",
  ].join("\n");
}

function renderWeeklyBudget(value: DashboardSummary["weeklyBudget"]): string {
  const rows = value.buckets
    .map(
      (bucket) =>
        `| ${escapeCell(bucket.name)} | ${formatCents(bucket.baselineCapCents)} | ${formatCents(bucket.adjustedCapCents)} | ${formatCents(bucket.spentCents)} | ${formatCents(bucket.remainingCents)} |`,
    )
    .join("\n");
  const notices: string[] = [];
  if (
    value.completeness === BudgetCompleteness.UnknownPretracking ||
    value.completeness === BudgetCompleteness.PartialTracking
  ) {
    notices.push(
      "⚠ August 3–6 spending is not fully reconciled. The displayed weekly remaining amount may be overstated.",
    );
  }
  for (const bucket of value.buckets) {
    if (bucket.remainingCents < 0) {
      notices.push(
        `⚠ ${bucket.name} is ${formatCents(-bucket.remainingCents)} over its category target.`,
      );
    }
  }
  notices.push(
    value.remainingCents < 0
      ? `⚠ Overall week is ${formatCents(-value.remainingCents)} over budget.`
      : `Overall week remains ${formatCents(value.remainingCents)} under the total cap.`,
  );
  if (value.unmappedExpenseCents > 0) {
    notices.push(
      `⚠ ${formatCents(value.unmappedExpenseCents)} of expenses use unmapped categories.`,
    );
  }
  return [
    "## This Week",
    "",
    `${value.weekStart} through ${value.weekEnd} · ${value.daysRemaining.toString()} days remaining`,
    `Completeness: ${value.completeness.replace(/_/gu, " ")}`,
    "",
    "| Bucket | Baseline | Adjusted Cap | Spent | Remaining |",
    "|---|---:|---:|---:|---:|",
    rows,
    `| **Total** | **${formatCents(value.baselineCapCents)}** | **${formatCents(value.adjustedCapCents)}** | **${formatCents(value.spentCents)}** | **${formatCents(value.remainingCents)}** |`,
    "",
    `Pending purchases included: ${formatCents(value.pendingCents)}.`,
    "",
    ...notices,
    "",
  ].join("\n");
}

function renderDebtPayoffSchedule(
  payoff: DashboardSummary["debtPayoff"],
  analytics: DashboardSummary["payoffAnalytics"],
  legacy: DashboardSummary["creditPayoff"],
): string {
  const rows = payoff.milestones
    .map(
      (milestone) =>
        `| ${milestone.dueDate} | ${milestone.originalPlannedAmountCents === null ? "Issuer exact" : formatCents(milestone.originalPlannedAmountCents)} | ${milestone.plannedAmountCents === null ? "Issuer exact" : formatCents(milestone.plannedAmountCents)} | ${formatCents(milestone.paidCents)} | ${formatCents(milestone.fundedCents)} | ${milestone.status.replace(/_/gu, " ")} |`,
    )
    .join("\n");
  return [
    "## Debt Payoff Schedule",
    "",
    "| Due | Original | Current Plan | Paid | Funded | Status |",
    "|---|---:|---:|---:|---:|---|",
    rows,
    "",
    `Days ahead/behind plan: ${analytics.daysAheadOfPlan === null ? "Needs reconciliation" : analytics.daysAheadOfPlan >= 0 ? `${analytics.daysAheadOfPlan.toString()} ahead` : `${Math.abs(analytics.daysAheadOfPlan).toString()} behind`}`,
    `Cumulative income variance: ${formatSigned(analytics.cumulativeIncomeVarianceCents)}`,
    `Cumulative spending variance: ${formatSigned(analytics.cumulativeSpendingVarianceCents)}`,
    `Payoff surplus allocations: ${formatCents(analytics.payoffSurplusAllocationsCents)}`,
    `Payment reductions from revisions: ${formatCents(analytics.milestoneReductionCents)}`,
    "Estimated interest avoided: Not calculated without issuer statement/APR data.",
    "",
    renderCreditPayoff(legacy),
  ].join("\n");
}

function renderMonthlyCashFlow(summary: DashboardSummary): string {
  return [
    "## Monthly Cash Flow",
    "",
    `### ${monthName(summary.month)}`,
    "",
    "| Flow | Amount |",
    "|---|---:|",
    `| Income | ${formatCents(summary.incomeCents)} |`,
    `| Economic expenses | ${formatCents(summary.expenseCents)} |`,
    `| Economic net | ${formatSigned(summary.netCents)} |`,
    `| Debt payments | ${formatCents(summary.debtPaymentsCents)} |`,
    `| Other transfers | ${formatCents(summary.transfersCents)} |`,
    "",
    renderExpectedProfit(summary.expectedProfit),
  ].join("\n");
}

function renderSpendingAnalytics(
  value: DashboardSummary["spendingAnalytics"],
): string {
  const merchantSpend = value.highestSpendMerchants
    .map(
      (merchant) =>
        `| ${escapeCell(merchant.merchant)} | ${formatCents(merchant.totalSpentCents)} | ${merchant.transactionCount.toString()} | ${formatCents(merchant.averageTransactionCents)} |`,
    )
    .join("\n");
  const merchantFrequency = value.mostFrequentMerchants
    .map(
      (merchant) =>
        `| ${escapeCell(merchant.merchant)} | ${merchant.transactionCount.toString()} | ${formatCents(merchant.totalSpentCents)} |`,
    )
    .join("\n");
  const items = value.topItems
    .slice(0, 10)
    .map(
      (item) =>
        `| ${escapeCell(item.exampleDescription)} | ${item.purchaseCount.toString()} | ${formatCents(item.totalSpentCents)} | ${formatCents(item.averageLineTotalCents)} |`,
    )
    .join("\n");
  const adherence = value.budgetAdherence;
  return [
    "## Spending",
    "",
    `Average transaction: ${value.averageTransactionCents === null ? "—" : formatCents(value.averageTransactionCents)}`,
    `Weeks over budget: ${adherence.overBudgetPercent === null ? "—" : `${adherence.overBudgetWeekCount.toString()} / ${adherence.trackedWeekCount.toString()} (${adherence.overBudgetPercent.toFixed(1)}%)`}`,
    `Average weekly surplus: ${adherence.averageWeeklySurplusCents === null ? "—" : formatCents(adherence.averageWeeklySurplusCents)}`,
    `Average weekly deficit: ${adherence.averageWeeklyDeficitCents === null ? "—" : formatCents(adherence.averageWeeklyDeficitCents)}`,
    "",
    "### By Category",
    "",
    renderNamedTable(value.byCategory),
    "### By Budget Bucket",
    "",
    renderNamedTable(value.byBudgetBucket),
    "### Highest Spend Merchants",
    "",
    "| Merchant | Spend | Transactions | Average |",
    "|---|---:|---:|---:|",
    merchantSpend || "| None | $0.00 | 0 | $0.00 |",
    "",
    "### Most Frequent Merchants",
    "",
    "| Merchant | Transactions | Spend |",
    "|---|---:|---:|",
    merchantFrequency || "| None | 0 | $0.00 |",
    "",
    "### Top Receipt Items",
    "",
    "| Item | Purchases | Total | Average line |",
    "|---|---:|---:|---:|",
    items || "| None | 0 | $0.00 | $0.00 |",
    "",
  ].join("\n");
}

function renderIncomeSummary(summary: DashboardSummary): string {
  return [
    "## Income",
    "",
    "### By Type",
    "",
    renderNamedTable(summary.byIncomeType),
    "### By Source",
    "",
    renderNamedTable(summary.bySource),
    "### Work Income",
    "",
    renderNamedTable(summary.workBySource),
    "### Tip Income",
    "",
    renderNamedTable(summary.tipsBySource),
  ].join("\n");
}

function renderRecentTransactions(
  values: DashboardSummary["recentTransactions"],
): string {
  const rows = values
    .map((value) => {
      const amount =
        value.type === "EXPENSE"
          ? `-${formatCents(value.amountCents)}`
          : value.type === "INCOME"
            ? `+${formatCents(value.amountCents)}`
            : formatCents(value.amountCents);
      return `| ${value.transactionDate} | ${escapeCell(value.displayName)} | ${escapeCell(value.accountName)} | ${value.type} | ${escapeCell(value.categoryName ?? "—")} | ${escapeCell(value.budgetBucket ?? "—")} | ${amount} | ${clearingLabel(value.clearingStatus)} |`;
    })
    .join("\n");
  return [
    "## Recent Transactions",
    "",
    "| Date | Merchant / Source | Account | Type | Category | Bucket | Amount | Clearing |",
    "|---|---|---|---|---|---|---:|---|",
    rows || "| — | None | — | — | — | — | $0.00 | — |",
    "",
  ].join("\n");
}

function renderNamedTable(rows: readonly NamedAmount[]): string {
  const body =
    rows.length === 0
      ? "| None | $0.00 |"
      : rows
          .map(
            (row) =>
              `| ${escapeCell(row.name)} | ${formatCents(row.amountCents)} |`,
          )
          .join("\n");
  return `| Name | Amount |\n|---|---:|\n${body}\n`;
}

function clearingLabel(value: ClearingStatus): string {
  return value === ClearingStatus.Pending
    ? "Pending"
    : value === ClearingStatus.Posted
      ? "Posted"
      : value === ClearingStatus.Reconciled
        ? "Reconciled"
        : "Unknown";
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
       AND e.voided_at IS NULL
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
              AND e.voided_at IS NULL
         THEN e.amount_cents ELSE 0 END), 0) AS purchases
     FROM ledger_entries e
     LEFT JOIN expense_categories c ON c.id = e.expense_category_id
     WHERE e.transaction_date LIKE ?;`,
    [`${month}%`],
  );
  if (activity === null)
    throw new Error("Credit payoff query returned no row.");
  const creditPurchasesCents = requireNumber(activity, "purchases");
  const payments = queryOne(
    database,
    `SELECT COALESCE(SUM(amount_cents), 0) AS paid
     FROM debt_payments WHERE transaction_date LIKE ?;`,
    [`${month}%`],
  );
  if (payments === null) throw new Error("Debt-payment query returned no row.");
  const paidCents = requireNumber(payments, "paid");
  const monthlyPlan = queryOne(
    database,
    "SELECT expected_rent_cents FROM monthly_finance_plans WHERE month = ?;",
    [month],
  );
  const expectedRentCents =
    monthlyPlan === null
      ? 95_000
      : requireNumber(monthlyPlan, "expected_rent_cents");
  const available = queryOne(
    database,
    `SELECT COALESCE(SUM(signed_amount_cents), 0) - ? AS available
     FROM ledger WHERE transaction_date LIKE ?;`,
    [expectedRentCents, `${month}%`],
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
     WHERE e.entry_type = 1 AND e.voided_at IS NULL AND e.income_type = ? AND e.transaction_date LIKE ?
     GROUP BY s.id ORDER BY amount DESC, s.name COLLATE NOCASE;`,
    [incomeType, prefix],
  ).map((row) => ({
    name: requireString(row, "name"),
    amountCents: requireNumber(row, "amount"),
  }));
}

function renderExpectedProfit(value: ExpectedProfit): string {
  return [
    "### Expected Profits",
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
        `| ${row.month} | ${formatCents(row.initialDebtCents)} | ${formatCents(row.creditPurchasesCents)} | ${formatCents(row.currentDebtCents)} | ${formatCents(row.payoffGoalCents)} | ${formatCents(row.paidCents)} | ${row.progressPercent === null ? "—" : `${row.progressPercent.toFixed(1)}%`} | ${formatSigned(row.availableToPayCents)}${row.availableToPayCents < 0 ? " — ⚠ Not possible" : ""} |`,
    )
    .join("\n");
  return [
    "### Legacy Monthly Credit Card Debt Payoff Tracking",
    "",
    "Use `Finance: Configure monthly plan` to set starting debt, payoff target, expected rent, or correct the calculated debt.",
    "",
    "Available to pay uses Expected Profit for the month; a negative value means the planned payment is not currently possible.",
    "",
    "| Month | Initial debt | Credit purchases | Current debt | Target | Paid | Progress | Available to pay |",
    "|---|---:|---:|---:|---:|---:|---:|---:|",
    body,
    "",
  ].join("\n");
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
