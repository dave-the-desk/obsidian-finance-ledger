import type { Database } from "sql.js";
import { BudgetService } from "../budget/budget-service";
import { addLocalDays, calendarDayDifference } from "../budget/budget-period";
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
import type {
  AccountReconciliationSummary,
  AccountReconciliationState,
  SafeToPaySummary,
  StalePendingTransaction,
} from "../types";
import { AccountType, ClearingStatus } from "../types";
import { ExpectedEventService } from "../obligations/expected-event-service";

export class AccountReconciliationService {
  private readonly budgets: BudgetService;
  private readonly events: ExpectedEventService;

  constructor(
    private readonly database: FinanceDatabase,
    budgets?: BudgetService,
    private readonly nowSeconds: () => number = () =>
      Math.floor(Date.now() / 1000),
  ) {
    this.budgets = budgets ?? new BudgetService(database);
    this.events = new ExpectedEventService(database);
  }

  list(): Promise<readonly AccountReconciliationSummary[]> {
    return this.database.read((database) => listAccounts(database));
  }

  reconcile(
    accountId: number,
    reconciliationDate: string,
    actualBalanceCents: number,
    note: string | null = null,
  ): Promise<AccountReconciliationSummary> {
    validateAccountId(accountId);
    validateDate(reconciliationDate, "Reconciliation");
    if (!Number.isSafeInteger(actualBalanceCents))
      return Promise.reject(new Error("Actual balance must use whole cents."));
    return this.database.write((database) => {
      requireAccount(database, accountId);
      const calculated = balanceAt(database, accountId, reconciliationDate);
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
          note = excluded.note, created_at = excluded.created_at;`,
        [
          accountId,
          reconciliationDate,
          calculated,
          actualBalanceCents,
          actualBalanceCents - calculated,
          cleanText(note),
          now,
        ],
      );
      return requireSummary(database, accountId);
    });
  }

  createAdjustment(
    accountId: number,
    adjustmentDate: string,
    effectCents: number,
    reason: string,
    note: string | null = null,
  ): Promise<void> {
    validateAccountId(accountId);
    validateDate(adjustmentDate, "Adjustment");
    if (!Number.isSafeInteger(effectCents) || effectCents === 0)
      return Promise.reject(
        new Error("Adjustment effect must be nonzero whole cents."),
      );
    const cleanReason = reason.trim().replace(/\s+/gu, " ");
    if (cleanReason.length < 1 || cleanReason.length > 500)
      return Promise.reject(
        new Error("A 1–500 character adjustment reason is required."),
      );
    return this.database.write((database) => {
      requireAccount(database, accountId);
      const reconciliation = queryOne(
        database,
        "SELECT id FROM account_reconciliations WHERE account_id = ? LIMIT 1;",
        [accountId],
      );
      if (reconciliation === null)
        throw new Error(
          "Reconcile the account before recording an adjustment.",
        );
      database.run(
        `INSERT INTO account_reconciliation_adjustments (
          account_id, adjustment_date, effect_cents, reason, note, created_at
        ) VALUES (?, ?, ?, ?, ?, ?);`,
        [
          accountId,
          adjustmentDate,
          effectCents,
          cleanReason,
          cleanText(note),
          this.nowSeconds(),
        ],
      );
    });
  }

  setTolerance(toleranceCents: number): Promise<void> {
    if (!Number.isSafeInteger(toleranceCents) || toleranceCents < 0)
      return Promise.reject(
        new Error("Reconciliation tolerance must use nonnegative whole cents."),
      );
    return this.database.write((database) => {
      database.run(
        `INSERT INTO finance_settings (key, value, updated_at)
         VALUES ('reconciliation_tolerance_cents', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value,
           updated_at = excluded.updated_at;`,
        [toleranceCents.toString(), this.nowSeconds()],
      );
    });
  }

  async safeToPay(date: string): Promise<SafeToPaySummary> {
    validateDate(date, "Safe-to-pay");
    const [budget, obligations] = await Promise.all([
      this.budgets.summary(date),
      this.events.obligationStatuses(date),
    ]);
    return this.database.read((database) => {
      const accounts = listAccounts(database);
      const checking = accounts.find(
        ({ accountType }) => accountType === AccountType.Checking,
      );
      const clearedCash = clearedLiquidCash(database);
      const pendingOutflows = pendingDebitOutflows(database);
      const nearTermObligations = obligations
        .filter(
          (value) =>
            value.state !== "RECEIVED" &&
            value.windowStart !== null &&
            value.windowStart <= addLocalDays(date, 14),
        )
        .reduce(
          (total, value) =>
            total +
            Math.max(
              0,
              value.obligation.expectedAmountCents - value.matchedAmountCents,
            ),
          0,
        );
      const essentialReserve = budget.buckets.reduce(
        (total, bucket) =>
          total + Math.max(0, bucket.minimumFloorCents - bucket.spentCents),
        0,
      );
      const plan = queryOne(
        database,
        `SELECT protected_cushion_cents FROM debt_payoff_plans
         WHERE active = 1 ORDER BY id LIMIT 1;`,
      );
      if (plan === null) throw new Error("Active payoff plan is missing.");
      const cushion = requireNumber(plan, "protected_cushion_cents");
      const checkingDifference = checking?.differenceCents ?? null;
      const negativeGuard = Math.max(0, -(checkingDifference ?? 0));
      const beforeCushion = Math.max(
        0,
        clearedCash - pendingOutflows - essentialReserve - nearTermObligations,
      );
      const safe = Math.max(0, beforeCushion - cushion - negativeGuard);
      const remaining = remainingPlanTarget(database);
      const funded = nextMilestoneFunding(database);
      return {
        eligibleClearedLiquidCashCents: clearedCash,
        protectedCushionTargetCents: cushion,
        protectedCushionAvailableCents: Math.min(cushion, beforeCushion),
        cushionProtected: beforeCushion >= cushion,
        nearTermObligationsCents: nearTermObligations,
        pendingDebitOutflowsCents: pendingOutflows,
        essentialSpendingReserveCents: essentialReserve,
        negativeReconciliationGuardCents: negativeGuard,
        safeToPayNowCents: safe,
        safeToPayReliable:
          checking !== undefined &&
          checking.state !== "UNRECONCILED" &&
          checking.state !== "DIFFERENCE",
        checkingReconciliationDifferenceCents: checkingDifference,
        remainingPlanTargetCents: remaining,
        fundedForNextPaymentCents: Math.min(funded, safe),
      };
    });
  }

  stalePending(today: string): Promise<readonly StalePendingTransaction[]> {
    validateDate(today, "Pending-transaction review");
    return this.database.read((database) => {
      const setting = queryOne(
        database,
        "SELECT value FROM finance_settings WHERE key = 'stale_pending_days';",
      );
      const staleDays =
        setting === null ? 5 : Number(requireString(setting, "value"));
      if (!Number.isSafeInteger(staleDays) || staleDays < 1)
        throw new Error("Stale-pending setting is invalid.");
      return queryRows(
        database,
        `SELECT e.entry_uuid, e.transaction_date, e.amount_cents,
          COALESCE(a.name, source.name, 'Unknown account') AS account_name,
          COALESCE(e.merchant, e.note, 'Pending transaction') AS description
         FROM ledger_entries e
         LEFT JOIN accounts a ON a.id = e.account_id
         LEFT JOIN accounts source ON source.id = e.source_account_id
         WHERE e.voided_at IS NULL AND e.clearing_status = ?
         ORDER BY e.transaction_date, e.created_at;`,
        [ClearingStatus.Pending],
      )
        .map((row) => ({
          entryUuid: requireString(row, "entry_uuid"),
          transactionDate: requireString(row, "transaction_date"),
          amountCents: requireNumber(row, "amount_cents"),
          accountName: requireString(row, "account_name"),
          description: requireString(row, "description"),
          daysPending: calendarDayDifference(
            today,
            requireString(row, "transaction_date"),
          ),
        }))
        .filter(({ daysPending }) => daysPending >= staleDays);
    });
  }
}

function listAccounts(
  database: Database,
): readonly AccountReconciliationSummary[] {
  const tolerance = reconciliationTolerance(database);
  return queryRows(
    database,
    `SELECT a.id, a.name, a.account_type, b.calculated_balance_cents,
      r.reconciliation_date, r.actual_balance_cents,
      CASE WHEN r.id IS NULL THEN NULL ELSE
        r.actual_balance_cents + COALESCE((
          SELECT SUM(l.effect_cents) FROM account_ledger l
          LEFT JOIN ledger_entries e ON e.id = l.ledger_entry_id
          WHERE l.account_id = a.id
            AND l.transaction_date > r.reconciliation_date
            AND (l.ledger_entry_id IS NULL OR e.clearing_status <> 1)
        ), 0)
      END AS derived_actual_balance_cents,
      COALESCE((
        SELECT SUM(l.effect_cents) FROM account_ledger l
        JOIN ledger_entries e ON e.id = l.ledger_entry_id
        WHERE l.account_id = a.id AND e.clearing_status = 1
          AND (r.id IS NULL OR e.created_at > r.created_at)
      ), 0) AS pending_effect_cents
     FROM accounts a JOIN account_balances b ON b.account_id = a.id
     LEFT JOIN account_reconciliations r ON r.id = (
       SELECT r2.id FROM account_reconciliations r2
       WHERE r2.account_id = a.id
       ORDER BY r2.reconciliation_date DESC, r2.created_at DESC LIMIT 1
     )
     WHERE a.active = 1 ORDER BY a.id;`,
  ).map((row) => {
    const calculated = requireNumber(row, "calculated_balance_cents");
    const actual = nullableNumber(row, "derived_actual_balance_cents");
    const pendingEffect = requireNumber(row, "pending_effect_cents");
    const difference =
      actual === null ? null : actual + pendingEffect - calculated;
    return {
      accountId: requireNumber(row, "id"),
      accountName: requireString(row, "name"),
      accountType: requireString(row, "account_type") as AccountType,
      calculatedBalanceCents: calculated,
      reconciliationDate: nullableString(row, "reconciliation_date"),
      lastActualBalanceCents: nullableNumber(row, "actual_balance_cents"),
      derivedActualBalanceCents: actual,
      pendingEffectCents: pendingEffect,
      differenceCents: difference,
      toleranceCents: tolerance,
      state: reconciliationState(difference, tolerance),
    };
  });
}

function requireSummary(
  database: Database,
  accountId: number,
): AccountReconciliationSummary {
  const found = listAccounts(database).find(
    (value) => value.accountId === accountId,
  );
  if (found === undefined)
    throw new Error("Reconciled account could not be read.");
  return found;
}

function reconciliationState(
  difference: number | null,
  tolerance: number,
): AccountReconciliationState {
  if (difference === null) return "UNRECONCILED";
  return Math.abs(difference) <= tolerance ? "MATCHED" : "DIFFERENCE";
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

function balanceAt(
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
  if (row === null) throw new Error("Account balance could not be calculated.");
  return requireNumber(row, "balance");
}

function clearedLiquidCash(database: Database): number {
  const row = queryOne(
    database,
    `SELECT COALESCE(SUM(CASE
       WHEN l.ledger_entry_id IS NULL OR e.clearing_status IN (2, 3)
       THEN l.effect_cents ELSE 0 END), 0) AS amount
     FROM account_ledger l
     JOIN accounts a ON a.id = l.account_id
     LEFT JOIN ledger_entries e ON e.id = l.ledger_entry_id
     WHERE a.active = 1 AND a.include_in_liquid_cash = 1
       AND a.account_type IN ('CHECKING', 'CASH', 'SAVINGS', 'OTHER_ASSET');`,
  );
  if (row === null)
    throw new Error("Cleared liquid cash could not be calculated.");
  return requireNumber(row, "amount");
}

function pendingDebitOutflows(database: Database): number {
  const row = queryOne(
    database,
    `SELECT COALESCE(SUM(amount_cents), 0) AS amount FROM (
       SELECT e.amount_cents
       FROM ledger_entries e JOIN accounts a ON a.id = e.account_id
       WHERE e.entry_type = 0 AND e.voided_at IS NULL
         AND e.clearing_status = 1 AND a.include_in_liquid_cash = 1
         AND a.account_type IN ('CHECKING', 'CASH', 'SAVINGS', 'OTHER_ASSET')
       UNION ALL
       SELECT e.amount_cents
       FROM ledger_entries e JOIN accounts a ON a.id = e.source_account_id
       WHERE e.entry_type = 2 AND e.voided_at IS NULL
         AND e.clearing_status = 1 AND a.include_in_liquid_cash = 1
         AND a.account_type IN ('CHECKING', 'CASH', 'SAVINGS', 'OTHER_ASSET')
     );`,
  );
  if (row === null)
    throw new Error("Pending debit outflows could not be calculated.");
  return requireNumber(row, "amount");
}

function remainingPlanTarget(database: Database): number {
  const row = queryOne(
    database,
    `SELECT MAX(0,
       COALESCE((SELECT SUM(effective_planned_amount_cents)
         FROM payment_milestone_effective), 0) -
       COALESCE((SELECT SUM(amount_cents) FROM debt_payments), 0)
     ) AS amount;`,
  );
  if (row === null)
    throw new Error("Remaining plan target could not be calculated.");
  return requireNumber(row, "amount");
}

function nextMilestoneFunding(database: Database): number {
  const row = queryOne(
    database,
    `SELECT funded_cents AS amount FROM payment_milestone_effective
     WHERE effective_planned_amount_cents IS NULL OR funded_cents < effective_planned_amount_cents
     ORDER BY due_date LIMIT 1;`,
  );
  return row === null ? 0 : requireNumber(row, "amount");
}

function requireAccount(database: Database, accountId: number): void {
  if (
    queryOne(database, "SELECT id FROM accounts WHERE id = ?;", [accountId]) ===
    null
  )
    throw new Error("Account was not found.");
}

function validateAccountId(value: number): void {
  if (!Number.isSafeInteger(value) || value < 1)
    throw new Error("Account is invalid.");
}

function validateDate(value: string, label: string): void {
  if (!isValidIsoDate(value)) throw new Error(`${label} date is invalid.`);
}

function cleanText(value: string | null): string | null {
  const clean = value?.trim() ?? "";
  return clean.length === 0 ? null : clean;
}
