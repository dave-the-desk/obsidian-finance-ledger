import type { Database } from "sql.js";
import type { FinanceDatabase } from "../database/database";
import {
  nullableNumber,
  nullableString,
  queryOne,
  queryRows,
  requireNumber,
  requireString,
} from "../database/query";
import { isValidIsoDate } from "../dates";
import { requirePositiveCents } from "../money";
import { normalizeSourceName } from "../normalization";
import type {
  DebtPayoffSummary,
  PaymentMilestoneStatus,
  PaymentMilestoneSummary,
  PayoffPlanConfiguration,
  PayoffPlanConfigurationInput,
  PayoffOverallStatus,
} from "../types";
import { addLocalDays, calendarDayDifference } from "../budget/budget-period";

interface ActivePlan {
  readonly id: number;
  readonly name: string;
  readonly debtAccountId: number;
  readonly trackingStartDate: string;
  readonly targetPayoffDate: string;
  readonly latestSafePayoffDate: string;
  readonly protectedCushionCents: number;
}

export class PayoffPlanService {
  constructor(
    private readonly database: FinanceDatabase,
    private readonly nowSeconds: () => number = () =>
      Math.floor(Date.now() / 1000),
  ) {}

  summary(today: string): Promise<DebtPayoffSummary> {
    if (!isValidIsoDate(today))
      return Promise.reject(new Error("Payoff summary date is invalid."));
    return this.database.read((database) => summarize(database, today));
  }

  configuration(): Promise<PayoffPlanConfiguration> {
    return this.database.read((database) => {
      const plan = activePlan(database);
      const row = queryOne(
        database,
        "SELECT planning_tax_reserve_basis_points FROM debt_payoff_plans WHERE id = ?;",
        [plan.id],
      );
      if (row === null)
        throw new Error("Payoff plan configuration is missing.");
      return {
        id: plan.id,
        name: plan.name,
        debtAccountId: plan.debtAccountId,
        trackingStartDate: plan.trackingStartDate,
        targetPayoffDate: plan.targetPayoffDate,
        latestSafePayoffDate: plan.latestSafePayoffDate,
        protectedCushionCents: plan.protectedCushionCents,
        planningTaxReserveBasisPoints: requireNumber(
          row,
          "planning_tax_reserve_basis_points",
        ),
      };
    });
  }

  updateConfiguration(input: PayoffPlanConfigurationInput): Promise<void> {
    const name = input.name.trim().replace(/\s+/gu, " ");
    if (name.length < 1 || name.length > 120)
      return Promise.reject(new Error("Plan name must be 1–120 characters."));
    for (const [label, value] of [
      ["Tracking start", input.trackingStartDate],
      ["Target payoff", input.targetPayoffDate],
      ["Latest-safe payoff", input.latestSafePayoffDate],
    ] as const) {
      if (!isValidIsoDate(value))
        return Promise.reject(new Error(`${label} date is invalid.`));
    }
    if (input.targetPayoffDate < input.trackingStartDate)
      return Promise.reject(
        new Error("Target payoff cannot precede the tracking start."),
      );
    if (input.latestSafePayoffDate < input.targetPayoffDate)
      return Promise.reject(
        new Error("Latest-safe payoff cannot precede the target payoff."),
      );
    if (
      !Number.isSafeInteger(input.protectedCushionCents) ||
      input.protectedCushionCents < 0
    )
      return Promise.reject(
        new Error("Protected cushion must use nonnegative whole cents."),
      );
    if (
      !Number.isSafeInteger(input.planningTaxReserveBasisPoints) ||
      input.planningTaxReserveBasisPoints < 0 ||
      input.planningTaxReserveBasisPoints > 10_000
    )
      return Promise.reject(
        new Error("Planning tax reserve must be between 0% and 100%."),
      );
    return this.database.write((database) => {
      const plan = activePlan(database);
      database.run(
        `UPDATE debt_payoff_plans SET
          name = ?, tracking_start_date = ?, target_payoff_date = ?,
          latest_safe_payoff_date = ?, protected_cushion_cents = ?,
          planning_tax_reserve_basis_points = ?, updated_at = ?
         WHERE id = ?;`,
        [
          name,
          input.trackingStartDate,
          input.targetPayoffDate,
          input.latestSafePayoffDate,
          input.protectedCushionCents,
          input.planningTaxReserveBasisPoints,
          this.nowSeconds(),
          plan.id,
        ],
      );
    });
  }

  reconcileDebt(
    reconciliationDate: string,
    actualBalanceCents: number,
    note: string | null = null,
  ): Promise<void> {
    if (!isValidIsoDate(reconciliationDate))
      return Promise.reject(new Error("Debt reconciliation date is invalid."));
    if (!Number.isSafeInteger(actualBalanceCents) || actualBalanceCents < 0)
      return Promise.reject(
        new Error("Actual debt balance must use nonnegative whole cents."),
      );
    return this.database.write((database) => {
      const plan = activePlan(database);
      const modeled = modeledDebtAt(
        database,
        plan.debtAccountId,
        reconciliationDate,
      );
      const now = this.nowSeconds();
      database.run(
        `INSERT INTO account_reconciliations (
          account_id, reconciliation_date, calculated_balance_cents,
          actual_balance_cents, difference_cents, note, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(account_id, reconciliation_date) DO UPDATE SET
          calculated_balance_cents = excluded.calculated_balance_cents,
          actual_balance_cents = excluded.actual_balance_cents,
          difference_cents = excluded.difference_cents,
          note = excluded.note,
          created_at = excluded.created_at;`,
        [
          plan.debtAccountId,
          reconciliationDate,
          modeled,
          actualBalanceCents,
          actualBalanceCents - modeled,
          cleanNote(note),
          now,
        ],
      );
    });
  }

  reviseMilestone(
    milestoneId: number,
    revisedAmountCents: number | null,
    reason: string,
    note: string | null = null,
  ): Promise<number> {
    if (!Number.isSafeInteger(milestoneId) || milestoneId < 1)
      return Promise.reject(new Error("Payment milestone is invalid."));
    if (
      revisedAmountCents !== null &&
      (!Number.isSafeInteger(revisedAmountCents) || revisedAmountCents < 0)
    )
      return Promise.reject(new Error("Revised amount is invalid."));
    const cleanReason = requireReason(reason);
    return this.database.write((database) => {
      const milestone = queryOne(
        database,
        "SELECT id, issuer_exact_payoff_required FROM payment_milestones WHERE id = ?;",
        [milestoneId],
      );
      if (milestone === null)
        throw new Error("Payment milestone was not found.");
      if (
        revisedAmountCents === null &&
        requireNumber(milestone, "issuer_exact_payoff_required") !== 1
      )
        throw new Error(
          "Only the issuer-exact milestone may have no modeled amount.",
        );
      const revision = queryOne(
        database,
        `SELECT COALESCE(MAX(revision_number), 0) + 1 AS revision
         FROM payment_milestone_revisions WHERE payment_milestone_id = ?;`,
        [milestoneId],
      );
      if (revision === null)
        throw new Error("Milestone revision could not be created.");
      const number = requireNumber(revision, "revision");
      database.run(
        `INSERT INTO payment_milestone_revisions (
          payment_milestone_id, revision_number, revised_amount_cents,
          reason, note, created_at
        ) VALUES (?, ?, ?, ?, ?, ?);`,
        [
          milestoneId,
          number,
          revisedAmountCents,
          cleanReason,
          cleanNote(note),
          this.nowSeconds(),
        ],
      );
      return number;
    });
  }

  allocateFunding(
    milestoneId: number,
    accountId: number,
    amountCents: number,
    note: string | null = null,
  ): Promise<void> {
    requirePositiveCents(amountCents);
    if (!Number.isSafeInteger(milestoneId) || milestoneId < 1)
      return Promise.reject(new Error("Payment milestone is invalid."));
    if (!Number.isSafeInteger(accountId) || accountId < 1)
      return Promise.reject(new Error("Funding account is invalid."));
    return this.database.write((database) => {
      database.run(
        `INSERT INTO payment_funding_allocations (
          payment_milestone_id, account_id, amount_cents, note, created_at
        ) VALUES (?, ?, ?, ?, ?);`,
        [
          milestoneId,
          accountId,
          amountCents,
          cleanNote(note),
          this.nowSeconds(),
        ],
      );
    });
  }
}

function summarize(database: Database, today: string): DebtPayoffSummary {
  const plan = activePlan(database);
  const modeledDebtCents = modeledDebt(database, plan.debtAccountId);
  const reconciliation = queryOne(
    database,
    `SELECT * FROM account_reconciliations WHERE account_id = ?
     ORDER BY reconciliation_date DESC, created_at DESC LIMIT 1;`,
    [plan.debtAccountId],
  );
  const reconciledDebtCents =
    reconciliation === null
      ? null
      : requireNumber(reconciliation, "actual_balance_cents") +
        postedAccountEffectsAfter(
          database,
          plan.debtAccountId,
          requireString(reconciliation, "reconciliation_date"),
        );
  const pendingDebtEffectCents = pendingAccountEffect(
    database,
    plan.debtAccountId,
    reconciliation === null
      ? null
      : requireNumber(reconciliation, "created_at"),
  );
  const effectiveReconciledDebtCents =
    reconciledDebtCents === null
      ? null
      : reconciledDebtCents + pendingDebtEffectCents;
  const reconciliationDate =
    reconciliation === null
      ? null
      : requireString(reconciliation, "reconciliation_date");
  const payments = queryOne(
    database,
    `SELECT COALESCE(SUM(amount_cents), 0) AS amount FROM debt_payments
     WHERE transaction_date BETWEEN ? AND ?;`,
    [plan.trackingStartDate, today],
  );
  if (payments === null)
    throw new Error("Debt payments could not be calculated.");
  const totalPaid = requireNumber(payments, "amount");
  const rows = queryRows(
    database,
    `SELECT * FROM payment_milestone_effective
     WHERE payoff_plan_id = ? ORDER BY due_date;`,
    [plan.id],
  );
  let cumulativeTarget = 0;
  let previousTarget = 0;
  const milestones: PaymentMilestoneSummary[] = rows.map((row) => {
    const planned = nullableNumber(row, "effective_planned_amount_cents");
    const original = nullableNumber(row, "original_planned_amount_cents");
    if (planned !== null) cumulativeTarget += planned;
    const paid =
      planned === null
        ? effectiveReconciledDebtCents === 0
          ? 0
          : 0
        : Math.min(planned, Math.max(0, totalPaid - previousTarget));
    if (planned !== null) previousTarget = cumulativeTarget;
    const funded = requireNumber(row, "funded_cents");
    const gap = planned === null ? null : Math.max(0, planned - paid - funded);
    const dueDate = requireString(row, "due_date");
    return {
      id: requireNumber(row, "id"),
      dueDate,
      originalPlannedAmountCents: original,
      plannedAmountCents: planned,
      issuerExactPayoffRequired:
        requireNumber(row, "issuer_exact_payoff_required") === 1,
      paidCents: paid,
      fundedCents: funded,
      fundingGapCents: gap,
      cumulativeTargetCents: cumulativeTarget,
      cumulativePaidCents: totalPaid,
      status: milestoneStatus(
        dueDate,
        today,
        planned,
        paid,
        funded,
        effectiveReconciledDebtCents,
      ),
    };
  });
  const originalPlanTotalCents = rows.reduce(
    (total, row) =>
      total + (nullableNumber(row, "original_planned_amount_cents") ?? 0),
    0,
  );
  const projectedPayoffDate = projectPayoffDate(
    database,
    today,
    reconciliationDate,
    effectiveReconciledDebtCents,
    milestones,
    plan,
  );
  const debtReconciliationDifferenceCents =
    effectiveReconciledDebtCents === null
      ? null
      : effectiveReconciledDebtCents - modeledDebtCents;
  const status = overallStatus(
    projectedPayoffDate,
    effectiveReconciledDebtCents,
    debtReconciliationDifferenceCents,
    reconciliationTolerance(database),
    plan.targetPayoffDate,
    plan.latestSafePayoffDate,
  );
  return {
    planId: plan.id,
    planName: plan.name,
    status,
    trackingStartDate: plan.trackingStartDate,
    targetPayoffDate: plan.targetPayoffDate,
    latestSafePayoffDate: plan.latestSafePayoffDate,
    projectedPayoffDate,
    projectionIsEstimate: true,
    protectedCushionCents: plan.protectedCushionCents,
    modeledDebtCents,
    reconciledDebtCents,
    pendingDebtEffectCents,
    debtReconciliationDifferenceCents,
    debtReconciliationDate: reconciliationDate,
    originalPlanTotalCents,
    paymentsCompletedCents: totalPaid,
    remainingPlannedPaymentCents: Math.max(
      0,
      milestones.reduce(
        (total, milestone) => total + (milestone.plannedAmountCents ?? 0),
        0,
      ) - totalPaid,
    ),
    nextPayment:
      milestones.find((milestone) => milestone.status !== "PAID") ?? null,
    milestones,
  };
}

function activePlan(database: Database): ActivePlan {
  const row = queryOne(
    database,
    "SELECT * FROM debt_payoff_plans WHERE active = 1 ORDER BY id LIMIT 1;",
  );
  if (row === null)
    throw new Error("No active debt payoff plan is configured.");
  return {
    id: requireNumber(row, "id"),
    name: requireString(row, "name"),
    debtAccountId: requireNumber(row, "debt_account_id"),
    trackingStartDate: requireString(row, "tracking_start_date"),
    targetPayoffDate: requireString(row, "target_payoff_date"),
    latestSafePayoffDate: requireString(row, "latest_safe_payoff_date"),
    protectedCushionCents: requireNumber(row, "protected_cushion_cents"),
  };
}

function modeledDebt(database: Database, accountId: number): number {
  const row = queryOne(
    database,
    "SELECT calculated_balance_cents FROM account_balances WHERE account_id = ?;",
    [accountId],
  );
  if (row === null)
    throw new Error("Modeled debt account balance is unavailable.");
  return requireNumber(row, "calculated_balance_cents");
}

function modeledDebtAt(
  database: Database,
  accountId: number,
  date: string,
): number {
  const row = queryOne(
    database,
    `SELECT COALESCE(SUM(effect_cents), 0) AS balance
     FROM account_ledger WHERE account_id = ? AND transaction_date <= ?;`,
    [accountId, date],
  );
  if (row === null) throw new Error("Modeled debt balance is unavailable.");
  return requireNumber(row, "balance");
}

function postedAccountEffectsAfter(
  database: Database,
  accountId: number,
  date: string,
): number {
  const row = queryOne(
    database,
    `SELECT COALESCE(SUM(effect_cents), 0) AS effect
     FROM account_ledger l LEFT JOIN ledger_entries e ON e.id = l.ledger_entry_id
     WHERE l.account_id = ? AND l.transaction_date > ?
       AND (l.ledger_entry_id IS NULL OR e.clearing_status <> 1);`,
    [accountId, date],
  );
  return row === null ? 0 : requireNumber(row, "effect");
}

function pendingAccountEffect(
  database: Database,
  accountId: number,
  reconciledAt: number | null,
): number {
  const row = queryOne(
    database,
    `SELECT COALESCE(SUM(l.effect_cents), 0) AS effect
     FROM account_ledger l JOIN ledger_entries e ON e.id = l.ledger_entry_id
     WHERE l.account_id = ? AND e.clearing_status = 1
       AND (? IS NULL OR e.created_at > ?);`,
    [accountId, reconciledAt, reconciledAt],
  );
  return row === null ? 0 : requireNumber(row, "effect");
}

function milestoneStatus(
  dueDate: string,
  today: string,
  planned: number | null,
  paid: number,
  funded: number,
  reconciledDebt: number | null,
): PaymentMilestoneStatus {
  if (planned === null) return reconciledDebt === 0 ? "PAID" : "PLANNED";
  if (paid >= planned) return "PAID";
  if (dueDate < today) return paid > 0 || funded > 0 ? "SHORTFALL" : "OVERDUE";
  if (paid > 0) return "PARTIALLY_PAID";
  if (funded >= planned) return "FUNDED";
  if (funded > 0) return "PARTIALLY_FUNDED";
  return "PLANNED";
}

function projectPayoffDate(
  database: Database,
  today: string,
  reconciliationDate: string | null,
  reconciledDebt: number | null,
  milestones: readonly PaymentMilestoneSummary[],
  plan: ActivePlan,
): string | null {
  if (reconciledDebt === null || reconciliationDate === null) return null;
  if (reconciledDebt <= 0) return reconciliationDate;
  const variance = forecastVarianceAdjustment(database, today);
  const weeklyCapRow = queryOne(
    database,
    `SELECT COALESCE(SUM(normal_cap_cents), 0) AS cap
     FROM budget_bucket_configs c JOIN budget_buckets b ON b.id = c.budget_bucket_id
     WHERE b.code IN ('GAS', 'FOOD', 'MISCELLANEOUS')
       AND c.effective_start <= ? AND (c.effective_end IS NULL OR c.effective_end >= ?);`,
    [today, today],
  );
  const weeklyCap =
    weeklyCapRow === null ? 0 : requireNumber(weeklyCapRow, "cap");
  let balance = Math.max(
    0,
    reconciledDebt +
      variance.unrecoveredDeficitCents -
      variance.payoffSurplusCents +
      variance.missingPayoffAssistanceCents,
  );
  let previousDate = reconciliationDate > today ? reconciliationDate : today;
  for (const milestone of milestones) {
    if (milestone.dueDate < today) continue;
    const elapsedDays = Math.max(
      0,
      calendarDayDifference(milestone.dueDate, previousDate),
    );
    const recovery = queryOne(
      database,
      `SELECT COALESCE(SUM(recovery_amount_cents), 0) AS amount
       FROM budget_recovery_caps
       WHERE target_week_start > ? AND target_week_start <= ?;`,
      [previousDate, milestone.dueDate],
    );
    const recoveryAmount =
      recovery === null ? 0 : requireNumber(recovery, "amount");
    balance += Math.max(
      0,
      Math.ceil(elapsedDays / 7) * weeklyCap - recoveryAmount,
    );
    if (milestone.plannedAmountCents === null) return milestone.dueDate;
    balance -= Math.max(0, milestone.plannedAmountCents - milestone.paidCents);
    if (balance <= 0) return milestone.dueDate;
    previousDate = milestone.dueDate;
  }
  return addLocalDays(plan.latestSafePayoffDate, 1);
}

function forecastVarianceAdjustment(
  database: Database,
  today: string,
): {
  readonly unrecoveredDeficitCents: number;
  readonly payoffSurplusCents: number;
  readonly missingPayoffAssistanceCents: number;
} {
  const deficit = queryOne(
    database,
    `SELECT closing_unrecovered_deficit_cents AS amount
     FROM plan_variance_periods
     WHERE needs_recalculation = 0 ORDER BY week_start DESC LIMIT 1;`,
  );
  const surplus = queryOne(
    database,
    `SELECT COALESCE(SUM(a.amount_cents), 0) AS amount
     FROM plan_variance_allocations a
     JOIN plan_variance_periods p ON p.id = a.variance_period_id
     WHERE a.allocation_type = 'EXTRA_DEBT_PAYMENT'
       AND p.needs_recalculation = 0
       AND p.week_end > COALESCE((
         SELECT MAX(transaction_date) FROM debt_payments
       ), '0000-00-00');`,
  );
  return {
    unrecoveredDeficitCents:
      deficit === null ? 0 : requireNumber(deficit, "amount"),
    payoffSurplusCents: surplus === null ? 0 : requireNumber(surplus, "amount"),
    missingPayoffAssistanceCents: missingPayoffAssistance(database, today),
  };
}

function missingPayoffAssistance(database: Database, today: string): number {
  const tracking = queryOne(
    database,
    "SELECT value FROM finance_settings WHERE key = 'tracking_start_date';",
  );
  const trackingStart =
    tracking === null ? "0000-00-00" : requireString(tracking, "value");
  return queryRows(
    database,
    `SELECT * FROM expected_income_events
     WHERE active = 1 AND plan_allocation = 'PAYOFF'
       AND window_end IS NOT NULL AND window_end < ?;`,
    [today],
  ).reduce((total, event) => {
    const sourceName = nullableString(event, "source_name");
    const incomeType = nullableNumber(event, "income_type");
    const received = queryRows(
      database,
      `SELECT e.amount_cents, e.income_type, s.name AS source_name
       FROM deposits e JOIN income_sources s ON s.id = e.source_id
       WHERE e.transaction_date BETWEEN ? AND ?
         AND e.clearing_status IN (2, 3);`,
      [nullableString(event, "window_start") ?? trackingStart, today],
    )
      .filter(
        (row) =>
          (incomeType === null ||
            requireNumber(row, "income_type") === incomeType) &&
          (sourceName === null ||
            normalizeSourceName(requireString(row, "source_name")) ===
              normalizeSourceName(sourceName)),
      )
      .reduce(
        (receivedTotal, row) =>
          receivedTotal + requireNumber(row, "amount_cents"),
        0,
      );
    const remaining = Math.max(
      0,
      requireNumber(event, "expected_amount_cents") - received,
    );
    return (
      total +
      (remaining <= requireNumber(event, "amount_tolerance_cents")
        ? 0
        : remaining)
    );
  }, 0);
}

function reconciliationTolerance(database: Database): number {
  const row = queryOne(
    database,
    "SELECT value FROM finance_settings WHERE key = 'reconciliation_tolerance_cents';",
  );
  const value = row === null ? 500 : Number(requireString(row, "value"));
  if (!Number.isSafeInteger(value) || value < 0)
    throw new Error("Reconciliation tolerance setting is invalid.");
  return value;
}

function overallStatus(
  projection: string | null,
  reconciledDebt: number | null,
  reconciliationDifference: number | null,
  reconciliationToleranceCents: number,
  target: string,
  latestSafe: string,
): PayoffOverallStatus {
  if (projection === null || reconciledDebt === null)
    return "NEEDS_RECONCILIATION";
  if (
    reconciliationDifference === null ||
    Math.abs(reconciliationDifference) > reconciliationToleranceCents
  )
    return "NEEDS_RECONCILIATION";
  if (calendarDayDifference(target, projection) >= 7) return "AHEAD";
  if (projection <= target) return "ON_TRACK";
  if (projection <= latestSafe) return "RECOVERY_NEEDED";
  return "OFF_TRACK";
}

function requireReason(value: string): string {
  const clean = value.trim().replace(/\s+/gu, " ");
  if (clean.length === 0) throw new Error("A revision reason is required.");
  if (clean.length > 500) throw new Error("Revision reason is too long.");
  return clean;
}

function cleanNote(value: string | null): string | null {
  const clean = value?.trim() ?? "";
  return clean.length === 0 ? null : clean;
}
