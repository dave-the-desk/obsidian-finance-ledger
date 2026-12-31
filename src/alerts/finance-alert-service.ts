import { AccountReconciliationService } from "../accounts/account-reconciliation-service";
import { BudgetService } from "../budget/budget-service";
import { addLocalDays } from "../budget/budget-period";
import type { FinanceDatabase } from "../database/database";
import { queryRows, requireNumber, requireString } from "../database/query";
import { isValidIsoDate } from "../dates";
import { formatCents } from "../money";
import { normalizeMerchant } from "../normalization";
import { ExpectedEventService } from "../obligations/expected-event-service";
import { PayoffPlanService } from "../payoff/payoff-plan-service";
import { SourceService } from "../sources/source-service";
import type { FinanceAlert, FinanceAlertSeverity } from "../types";
import { DuplicateDetectionService } from "../validation/duplicate-detection-service";
import { PlanVarianceService } from "../variance/plan-variance-service";
import { IncomeExpectationService } from "../work/income-expectation-service";
import { WorkSessionService } from "../work/work-session-service";
import { WorkScheduleService } from "../work/work-schedule-service";

export class FinanceAlertService {
  private readonly budgets: BudgetService;
  private readonly work: WorkSessionService;
  private readonly payoff: PayoffPlanService;
  private readonly reconciliation: AccountReconciliationService;
  private readonly events: ExpectedEventService;
  private readonly duplicates: DuplicateDetectionService;
  private readonly variance: PlanVarianceService;
  private readonly schedules: WorkScheduleService;

  constructor(private readonly database: FinanceDatabase) {
    this.budgets = new BudgetService(database);
    const sources = new SourceService(database);
    this.work = new WorkSessionService(
      database,
      sources,
      new IncomeExpectationService(database, sources),
    );
    this.schedules = new WorkScheduleService(database, sources);
    this.payoff = new PayoffPlanService(database);
    this.reconciliation = new AccountReconciliationService(
      database,
      this.budgets,
    );
    this.events = new ExpectedEventService(database);
    this.duplicates = new DuplicateDetectionService(database);
    this.variance = new PlanVarianceService(database, {
      budgets: this.budgets,
      work: this.work,
    });
  }

  async alerts(today: string): Promise<readonly FinanceAlert[]> {
    if (!isValidIsoDate(today)) throw new Error("Alert date is invalid.");
    const previousWeekDate = addLocalDays(today, -7);
    const [
      budget,
      work,
      previousWork,
      payoff,
      accounts,
      safe,
      stale,
      obligations,
      income,
      duplicates,
      variance,
      databaseFacts,
      missedSchedules,
    ] = await Promise.all([
      this.budgets.summary(today),
      this.work.weekSummary(today, today),
      this.work.weekSummary(previousWeekDate, today),
      this.payoff.summary(today),
      this.reconciliation.list(),
      this.reconciliation.safeToPay(today),
      this.reconciliation.stalePending(today),
      this.events.obligationStatuses(today),
      this.events.incomeStatuses(today),
      this.duplicates.findAll(),
      this.variance.summary(today, today),
      this.database.read((database) => ({
        missingTips: queryRows(
          database,
          `SELECT w.session_uuid, w.work_date, s.name
           FROM work_sessions w JOIN income_sources s ON s.id = w.income_source_id
           WHERE w.tips_earned_cents IS NULL AND w.work_date <= ?;`,
          [today],
        ),
        lowTips: queryRows(
          database,
          `SELECT w.session_uuid, w.work_date, s.name, w.tips_earned_cents,
                  x.minimum_tip_cents_per_shift
           FROM work_sessions w
           JOIN income_sources s ON s.id = w.income_source_id
           JOIN income_expectations x ON x.income_source_id = w.income_source_id
             AND x.effective_start <= w.work_date
             AND (x.effective_end IS NULL OR x.effective_end >= w.work_date)
           WHERE w.tips_confirmed = 1
             AND x.minimum_tip_cents_per_shift IS NOT NULL
             AND w.tips_earned_cents < x.minimum_tip_cents_per_shift;`,
        ),
        uncategorized: queryRows(
          database,
          `SELECT entry_uuid, amount_cents FROM ledger_entries
           WHERE entry_type = 0 AND voided_at IS NULL
             AND expense_category_id IS NULL;`,
        ),
        canceled: queryRows(
          database,
          `SELECT e.entry_uuid, e.merchant, e.amount_cents, w.name
           FROM economic_expenses e JOIN canceled_charge_watchlist w
             ON lower(e.merchant) LIKE '%' || w.normalized_merchant_pattern || '%'
           WHERE w.active = 1 AND e.transaction_date > w.canceled_on;`,
        ),
        recurringCandidates: queryRows(
          database,
          `SELECT MIN(merchant) AS merchant, amount_cents,
                  COUNT(*) AS occurrence_count,
                  COUNT(DISTINCT substr(transaction_date, 1, 7)) AS month_count
           FROM economic_expenses
           WHERE merchant IS NOT NULL AND transaction_date BETWEEN ? AND ?
           GROUP BY lower(trim(merchant)), amount_cents
           HAVING COUNT(*) >= 3
              AND COUNT(DISTINCT substr(transaction_date, 1, 7)) >= 3;`,
          [addLocalDays(today, -120), today],
        ),
        canceledPatterns: queryRows(
          database,
          `SELECT normalized_merchant_pattern FROM canceled_charge_watchlist
           WHERE active = 1;`,
        ),
      })),
      this.schedules.missed(today),
    ]);
    const alerts: FinanceAlert[] = [];
    const add = (
      code: string,
      severity: FinanceAlertSeverity,
      title: string,
      message: string,
      amountCents: number | null = null,
      relatedId: string | null = null,
    ) =>
      alerts.push({ code, severity, title, message, amountCents, relatedId });

    if (budget.remainingCents < 0)
      add(
        "WEEKLY_BUDGET_EXCEEDED",
        "WARNING",
        "Weekly budget exceeded",
        `The total weekly budget is ${formatCents(-budget.remainingCents)} over.`,
        -budget.remainingCents,
      );
    for (const bucket of budget.buckets)
      if (bucket.remainingCents < 0)
        add(
          `BUDGET_BUCKET_${bucket.code}`,
          "WARNING",
          `${bucket.name} target exceeded`,
          `${bucket.name} is ${formatCents(-bucket.remainingCents)} over its adjusted cap.`,
          -bucket.remainingCents,
          bucket.code,
        );
    if (budget.unmappedExpenseCents > 0)
      add(
        "UNMAPPED_CATEGORY",
        "WARNING",
        "Unmapped budget category",
        `${formatCents(budget.unmappedExpenseCents)} is excluded from mapped bucket totals.`,
        budget.unmappedExpenseCents,
      );
    for (const row of databaseFacts.uncategorized)
      add(
        "UNCATEGORIZED_EXPENSE",
        "WARNING",
        "Uncategorized expense",
        `${formatCents(requireNumber(row, "amount_cents"))} needs a category.`,
        requireNumber(row, "amount_cents"),
        requireString(row, "entry_uuid"),
      );

    if (previousWork.weekClosed) {
      for (const source of previousWork.sources) {
        if (
          source.expectedShifts !== null &&
          source.completedShifts < source.expectedShifts
        )
          add(
            "THRIVE_SHIFT_SHORTFALL",
            "WARNING",
            `Expected ${source.sourceName} shift missing`,
            `${source.completedShifts.toString()} of ${source.expectedShifts.toString()} expected shifts were logged for ${previousWork.weekStart}–${previousWork.weekEnd}.`,
            null,
            source.incomeSourceId.toString(),
          );
        if (source.actualMinutes < source.expectedMinutes)
          add(
            source.expectedShifts === null
              ? "WPR_HOURS_LOW"
              : "THRIVE_HOURS_LOW",
            "WARNING",
            `${source.sourceName} hours below target`,
            `${(source.actualMinutes / 60).toFixed(2)} of ${(source.expectedMinutes / 60).toFixed(2)} hours were logged after the week closed.`,
            null,
            source.incomeSourceId.toString(),
          );
      }
    }
    for (const missed of missedSchedules)
      add(
        "SCHEDULED_WORK_MISSING",
        "WARNING",
        `Expected ${missed.sourceName} shift has not been logged`,
        `${(missed.expectedMinutes / 60).toFixed(2)} scheduled hours were expected on ${missed.scheduledDate}.`,
        null,
        `${missed.scheduleId.toString()}:${missed.scheduledDate}`,
      );
    for (const row of databaseFacts.missingTips)
      add(
        "TIP_AMOUNT_MISSING",
        "WARNING",
        "Tip amount missing",
        `${requireString(row, "name")} tips for ${requireString(row, "work_date")} have not been confirmed.`,
        null,
        requireString(row, "session_uuid"),
      );
    for (const row of databaseFacts.lowTips) {
      const actual = requireNumber(row, "tips_earned_cents");
      const expected = requireNumber(row, "minimum_tip_cents_per_shift");
      add(
        "TIP_BELOW_MINIMUM",
        "INFO",
        "Tips below expected minimum",
        `${requireString(row, "name")} tips were ${formatCents(expected - actual)} below the configured minimum on ${requireString(row, "work_date")}.`,
        expected - actual,
        requireString(row, "session_uuid"),
      );
    }
    if (work.cashTipsHeldCents > 0)
      add(
        "CASH_TIPS_AWAITING_DEPOSIT",
        "INFO",
        "Cash tips awaiting deposit",
        `${formatCents(work.cashTipsHeldCents)} remains in the tracked cash-tip account.`,
        work.cashTipsHeldCents,
      );

    for (const value of income)
      if (value.state === "MISSING")
        add(
          value.event.oneTime
            ? "EXPECTED_ASSISTANCE_MISSING"
            : "EXPECTED_PAYCHECK_MISSING",
          "WARNING",
          `${value.event.name} missing`,
          `${formatCents(value.remainingAmountCents)} remains after the configured income window.`,
          value.remainingAmountCents,
          value.event.id.toString(),
        );
    for (const value of obligations)
      if (value.state === "MISSING")
        add(
          "EXPECTED_OBLIGATION_MISSING",
          "WARNING",
          `Expected ${value.obligation.name} payment not found`,
          `No matching ${formatCents(value.obligation.expectedAmountCents)} payment was found by ${value.windowEnd ?? "the configured window"}.`,
          value.obligation.expectedAmountCents,
          value.obligation.id.toString(),
        );

    for (const milestone of payoff.milestones) {
      if (milestone.status === "OVERDUE" || milestone.status === "SHORTFALL")
        add(
          milestone.status === "OVERDUE"
            ? "PAYMENT_MILESTONE_OVERDUE"
            : "PAYMENT_MILESTONE_SHORTFALL",
          "CRITICAL",
          `Payment milestone ${milestone.status.toLowerCase()}`,
          `${milestone.dueDate} has a ${milestone.fundingGapCents === null ? "remaining issuer-determined" : formatCents(milestone.fundingGapCents)} gap.`,
          milestone.fundingGapCents,
          milestone.id.toString(),
        );
    }
    const next = payoff.nextPayment;
    if (
      next !== null &&
      next.fundingGapCents !== null &&
      next.fundingGapCents > 0 &&
      next.status !== "OVERDUE" &&
      next.status !== "SHORTFALL"
    )
      add(
        "PAYMENT_MILESTONE_UNDERFUNDED",
        "INFO",
        "Next payment is not fully funded",
        `${formatCents(next.fundingGapCents)} remains to fund by ${next.dueDate}.`,
        next.fundingGapCents,
        next.id.toString(),
      );
    if (payoff.status === "RECOVERY_NEEDED")
      add(
        "PAYOFF_PAST_TARGET",
        "WARNING",
        "Payoff projected beyond target",
        `Estimated payoff is ${payoff.projectedPayoffDate ?? "not available"}, after ${payoff.targetPayoffDate}.`,
      );
    if (payoff.status === "OFF_TRACK")
      add(
        "PAYOFF_PAST_LATEST_SAFE",
        "CRITICAL",
        "Payoff projected beyond latest-safe date",
        `Estimated payoff is beyond ${payoff.latestSafePayoffDate}.`,
      );

    for (const account of accounts)
      if (account.state !== "MATCHED")
        add(
          `ACCOUNT_RECONCILIATION_${account.accountId.toString()}`,
          account.state === "DIFFERENCE" ? "CRITICAL" : "WARNING",
          `${account.accountName} needs reconciliation`,
          account.differenceCents === null
            ? "No actual balance has been recorded."
            : `The ledger differs by ${formatCents(Math.abs(account.differenceCents))}.`,
          account.differenceCents === null
            ? null
            : Math.abs(account.differenceCents),
          account.accountId.toString(),
        );
    for (const pending of stale)
      add(
        "STALE_PENDING_TRANSACTION",
        "WARNING",
        "Pending transaction is stale",
        `${pending.description} (${formatCents(pending.amountCents)}) has been pending for ${pending.daysPending.toString()} days.`,
        pending.amountCents,
        pending.entryUuid,
      );
    for (const duplicate of duplicates)
      add(
        "POSSIBLE_DUPLICATE",
        "WARNING",
        "Possible duplicate transaction",
        `${duplicate.merchant ?? "Expense"} — ${formatCents(duplicate.amountCents)} — ${duplicate.transactionDate}.`,
        duplicate.amountCents,
        `${duplicate.firstEntryUuid}:${duplicate.secondEntryUuid}`,
      );
    for (const row of databaseFacts.canceled)
      add(
        "CANCELED_SUBSCRIPTION_REAPPEARED",
        "CRITICAL",
        "Canceled recurring charge detected",
        `${requireString(row, "name")} charged ${formatCents(requireNumber(row, "amount_cents"))} after cancellation.`,
        requireNumber(row, "amount_cents"),
        requireString(row, "entry_uuid"),
      );
    for (const row of databaseFacts.recurringCandidates) {
      const merchant = requireString(row, "merchant");
      const normalized = normalizeMerchant(merchant);
      const configured = obligations.some(
        ({ obligation }) =>
          obligation.merchantPattern !== null &&
          normalized.includes(normalizeMerchant(obligation.merchantPattern)),
      );
      const canceled = databaseFacts.canceledPatterns.some((pattern) =>
        normalized.includes(
          requireString(pattern, "normalized_merchant_pattern"),
        ),
      );
      if (configured || canceled) continue;
      const amount = requireNumber(row, "amount_cents");
      add(
        "UNEXPECTED_RECURRING_CHARGE",
        "INFO",
        "Possible recurring charge is not configured",
        `${merchant} charged ${formatCents(amount)} in ${requireNumber(row, "month_count").toString()} distinct recent months. Review whether it is expected.`,
        amount,
        normalized,
      );
    }
    if (!safe.cushionProtected)
      add(
        "PROTECTED_CUSHION_SHORTFALL",
        "CRITICAL",
        "Protected cushion underfunded",
        `${formatCents(safe.protectedCushionTargetCents - safe.protectedCushionAvailableCents)} is needed to restore the protected cushion.`,
        safe.protectedCushionTargetCents - safe.protectedCushionAvailableCents,
      );
    if (variance.needsRecalculation)
      add(
        "WEEK_RECALCULATION_REQUIRED",
        "WARNING",
        "Reconciled week changed",
        `${variance.weekStart}–${variance.weekEnd} needs plan-variance recalculation.`,
        null,
        variance.id?.toString() ?? null,
      );

    return alerts.sort(
      (first, second) =>
        severityRank(first.severity) - severityRank(second.severity) ||
        first.title.localeCompare(second.title),
    );
  }
}

function severityRank(value: FinanceAlertSeverity): number {
  return value === "CRITICAL" ? 0 : value === "WARNING" ? 1 : 2;
}
