import type { Database } from "sql.js";
import type { FinanceDatabase } from "../database/database";
import {
  queryOne,
  queryRows,
  requireNumber,
  requireString,
} from "../database/query";
import { isValidIsoDate } from "../dates";
import {
  BudgetBucketCode,
  BudgetCompleteness,
  ClearingStatus,
  type BudgetBucketSummary,
  type WeeklyBudgetSummary,
} from "../types";
import {
  addLocalDays,
  budgetWeekForDate,
  calendarDayDifference,
} from "./budget-period";

const VARIABLE_BUCKETS: readonly BudgetBucketCode[] = [
  BudgetBucketCode.Gas,
  BudgetBucketCode.Food,
  BudgetBucketCode.Miscellaneous,
];
const PENDING_CLEARING_STATUS: number = ClearingStatus.Pending;

export interface BucketConfigInput {
  readonly code: BudgetBucketCode;
  readonly effectiveStart: string;
  readonly normalCapCents: number;
  readonly minimumFloorCents: number;
  readonly recoveryPriority: number;
}

export interface PretrackingTotalsInput {
  readonly gasCents?: number | undefined;
  readonly foodCents?: number | undefined;
  readonly miscellaneousCents?: number | undefined;
}

export class BudgetService {
  constructor(
    private readonly database: FinanceDatabase,
    private readonly nowSeconds: () => number = () =>
      Math.floor(Date.now() / 1000),
  ) {}

  summary(date: string): Promise<WeeklyBudgetSummary> {
    if (!isValidIsoDate(date))
      return Promise.reject(new Error("Budget date is invalid."));
    return this.database.read((database) =>
      this.summaryInTransaction(database, date),
    );
  }

  summaryInTransaction(database: Database, date: string): WeeklyBudgetSummary {
    const week = budgetWeekForDate(date);
    const configs = activeConfigs(database, week.start);
    const totals = new Map<
      BudgetBucketCode,
      { spent: number; pending: number }
    >();
    let unmappedExpenseCents = 0;
    const expenses = queryRows(
      database,
      `SELECT e.amount_cents, e.clearing_status,
        COALESCE((
          SELECT b.code
          FROM budget_category_mappings m
          JOIN budget_buckets b ON b.id = m.budget_bucket_id
          WHERE m.expense_category_id = e.expense_category_id
            AND m.effective_start <= e.transaction_date
            AND (m.effective_end IS NULL OR m.effective_end >= e.transaction_date)
          ORDER BY m.effective_start DESC LIMIT 1
        ), 'UNMAPPED') AS bucket_code
       FROM ledger_entries e
       WHERE e.entry_type = 0 AND e.voided_at IS NULL
         AND e.transaction_date BETWEEN ? AND ?;`,
      [week.start, week.end],
    );
    for (const expense of expenses) {
      const amount = requireNumber(expense, "amount_cents");
      const code = requireString(expense, "bucket_code");
      if (code === "UNMAPPED") {
        unmappedExpenseCents += amount;
        continue;
      }
      if (!isVariableBucket(code)) continue;
      const current = totals.get(code) ?? { spent: 0, pending: 0 };
      current.spent += amount;
      const clearingStatus = requireNumber(expense, "clearing_status");
      if (clearingStatus === PENDING_CLEARING_STATUS) current.pending += amount;
      totals.set(code, current);
    }
    const pretracking = pretrackingAdjustments(database, week.start);
    for (const [code, amount] of pretracking) {
      const current = totals.get(code) ?? { spent: 0, pending: 0 };
      current.spent += amount;
      totals.set(code, current);
    }
    const buckets: BudgetBucketSummary[] = configs.map((config) => {
      const totalsForBucket = totals.get(config.code) ?? {
        spent: 0,
        pending: 0,
      };
      return {
        code: config.code,
        name: config.name,
        baselineCapCents: config.normalCapCents,
        adjustedCapCents: config.adjustedCapCents,
        minimumFloorCents: config.minimumFloorCents,
        recoveryPriority: config.recoveryPriority,
        spentCents: totalsForBucket.spent,
        pendingCents: totalsForBucket.pending,
        remainingCents: config.adjustedCapCents - totalsForBucket.spent,
      };
    });
    const baselineCapCents = sum(buckets, "baselineCapCents");
    const adjustedCapCents = sum(buckets, "adjustedCapCents");
    const spentCents = sum(buckets, "spentCents");
    const pendingCents = sum(buckets, "pendingCents");
    return {
      weekStart: week.start,
      weekEnd: week.end,
      daysRemaining: Math.max(0, calendarDayDifference(week.end, date)),
      completeness: completenessForWeek(database, week.start),
      buckets,
      baselineCapCents,
      adjustedCapCents,
      spentCents,
      pendingCents,
      remainingCents: adjustedCapCents - spentCents,
      spendingVarianceCents: baselineCapCents - spentCents,
      unmappedExpenseCents,
    };
  }

  saveBucketConfig(input: BucketConfigInput): Promise<void> {
    return this.saveBucketConfigs([input]);
  }

  saveBucketConfigs(inputs: readonly BucketConfigInput[]): Promise<void> {
    for (const input of inputs) validateBucketConfig(input);
    return this.database.write((database) => {
      const now = this.nowSeconds();
      for (const input of inputs)
        saveBucketConfigInTransaction(database, input, now);
    });
  }

  setPretrackingTotals(input: PretrackingTotalsInput): Promise<void> {
    for (const value of Object.values(input)) {
      if (value !== undefined && (!Number.isSafeInteger(value) || value < 0))
        return Promise.reject(
          new Error("Pretracking spending must use nonnegative whole cents."),
        );
    }
    return this.database.write((database) => {
      const tracking = trackingStart(database);
      const week = budgetWeekForDate(tracking);
      const values = new Map<BudgetBucketCode, number | undefined>([
        [BudgetBucketCode.Gas, input.gasCents],
        [BudgetBucketCode.Food, input.foodCents],
        [BudgetBucketCode.Miscellaneous, input.miscellaneousCents],
      ]);
      const known = [...values.values()].filter(
        (value) => value !== undefined,
      ).length;
      const completeness =
        known === 0
          ? BudgetCompleteness.UnknownPretracking
          : known === values.size
            ? BudgetCompleteness.ReconciledPretracking
            : BudgetCompleteness.PartialTracking;
      const now = this.nowSeconds();
      database.run(
        `INSERT INTO budget_periods (
          week_start, week_end, completeness_state, created_at
        ) VALUES (?, ?, ?, ?)
        ON CONFLICT(week_start) DO UPDATE SET
          completeness_state = excluded.completeness_state,
          updated_at = excluded.created_at;`,
        [week.start, week.end, completeness, now],
      );
      const period = queryOne(
        database,
        "SELECT id FROM budget_periods WHERE week_start = ?;",
        [week.start],
      );
      if (period === null) throw new Error("Budget period could not be saved.");
      const periodId = requireNumber(period, "id");
      for (const [code, amount] of values) {
        const bucket = requireBucket(database, code);
        if (amount === undefined) {
          database.run(
            `DELETE FROM budget_period_adjustments
             WHERE budget_period_id = ? AND budget_bucket_id = ?
               AND adjustment_type = 'PRETRACKING_SPENDING';`,
            [periodId, bucket.id],
          );
          continue;
        }
        database.run(
          `INSERT INTO budget_period_adjustments (
            budget_period_id, budget_bucket_id, adjustment_type,
            amount_cents, created_at
          ) VALUES (?, ?, 'PRETRACKING_SPENDING', ?, ?)
          ON CONFLICT(budget_period_id, budget_bucket_id, adjustment_type)
          DO UPDATE SET amount_cents = excluded.amount_cents,
            updated_at = excluded.created_at;`,
          [periodId, bucket.id, amount, now],
        );
      }
    });
  }
}

function activeConfigs(
  database: Database,
  weekStart: string,
): readonly {
  readonly code: BudgetBucketCode;
  readonly name: string;
  readonly normalCapCents: number;
  readonly adjustedCapCents: number;
  readonly minimumFloorCents: number;
  readonly recoveryPriority: number;
}[] {
  const rows = queryRows(
    database,
    `SELECT b.code, b.name, c.normal_cap_cents,
            COALESCE(r.adjusted_cap_cents, c.normal_cap_cents) AS adjusted_cap_cents,
            c.minimum_floor_cents, c.recovery_priority
     FROM budget_buckets b
     JOIN budget_bucket_configs c ON c.budget_bucket_id = b.id
     LEFT JOIN budget_recovery_caps r
       ON r.budget_bucket_id = b.id AND r.target_week_start = ?
     WHERE b.code IN ('GAS', 'FOOD', 'MISCELLANEOUS')
       AND c.effective_start <= ?
       AND (c.effective_end IS NULL OR c.effective_end >= ?)
       AND c.effective_start = (
         SELECT MAX(c2.effective_start) FROM budget_bucket_configs c2
         WHERE c2.budget_bucket_id = b.id AND c2.effective_start <= ?
           AND (c2.effective_end IS NULL OR c2.effective_end >= ?)
       )
     ORDER BY CASE b.code WHEN 'GAS' THEN 1 WHEN 'FOOD' THEN 2 ELSE 3 END;`,
    [weekStart, weekStart, weekStart, weekStart, weekStart],
  );
  if (rows.length !== VARIABLE_BUCKETS.length)
    throw new Error(`Weekly budget is not configured for ${weekStart}.`);
  return rows.map((row) => ({
    code: requireVariableBucket(requireString(row, "code")),
    name: requireString(row, "name"),
    normalCapCents: requireNumber(row, "normal_cap_cents"),
    adjustedCapCents: requireNumber(row, "adjusted_cap_cents"),
    minimumFloorCents: requireNumber(row, "minimum_floor_cents"),
    recoveryPriority: requireNumber(row, "recovery_priority"),
  }));
}

function pretrackingAdjustments(
  database: Database,
  weekStart: string,
): ReadonlyMap<BudgetBucketCode, number> {
  return new Map(
    queryRows(
      database,
      `SELECT b.code, a.amount_cents
       FROM budget_period_adjustments a
       JOIN budget_periods p ON p.id = a.budget_period_id
       JOIN budget_buckets b ON b.id = a.budget_bucket_id
       WHERE p.week_start = ? AND a.adjustment_type = 'PRETRACKING_SPENDING';`,
      [weekStart],
    ).map((row) => [
      requireVariableBucket(requireString(row, "code")),
      requireNumber(row, "amount_cents"),
    ]),
  );
}

function completenessForWeek(
  database: Database,
  weekStart: string,
): BudgetCompleteness {
  const stored = queryOne(
    database,
    "SELECT completeness_state FROM budget_periods WHERE week_start = ?;",
    [weekStart],
  );
  if (stored !== null)
    return requireCompleteness(requireString(stored, "completeness_state"));
  return budgetWeekForDate(trackingStart(database)).start === weekStart
    ? BudgetCompleteness.UnknownPretracking
    : BudgetCompleteness.FullTracking;
}

function trackingStart(database: Database): string {
  const row = queryOne(
    database,
    "SELECT value FROM finance_settings WHERE key = 'tracking_start_date';",
  );
  if (row === null) throw new Error("Tracking start date is not configured.");
  return requireString(row, "value");
}

function requireBucket(
  database: Database,
  code: BudgetBucketCode,
): { readonly id: number } {
  const row = queryOne(
    database,
    "SELECT id FROM budget_buckets WHERE code = ?;",
    [code],
  );
  if (row === null) throw new Error("Budget bucket is not configured.");
  return { id: requireNumber(row, "id") };
}

function saveBucketConfigInTransaction(
  database: Database,
  input: BucketConfigInput,
  now: number,
): void {
  const bucket = requireBucket(database, input.code);
  const next = queryOne(
    database,
    `SELECT effective_start FROM budget_bucket_configs
     WHERE budget_bucket_id = ? AND effective_start > ?
     ORDER BY effective_start LIMIT 1;`,
    [bucket.id, input.effectiveStart],
  );
  database.run(
    `UPDATE budget_bucket_configs SET effective_end = ?, updated_at = ?
     WHERE budget_bucket_id = ? AND effective_start < ?
       AND (effective_end IS NULL OR effective_end >= ?);`,
    [
      addLocalDays(input.effectiveStart, -1),
      now,
      bucket.id,
      input.effectiveStart,
      input.effectiveStart,
    ],
  );
  database.run(
    `INSERT INTO budget_bucket_configs (
      budget_bucket_id, effective_start, effective_end, normal_cap_cents,
      minimum_floor_cents, recovery_priority, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
    ON CONFLICT(budget_bucket_id, effective_start) DO UPDATE SET
      effective_end = excluded.effective_end,
      normal_cap_cents = excluded.normal_cap_cents,
      minimum_floor_cents = excluded.minimum_floor_cents,
      recovery_priority = excluded.recovery_priority,
      updated_at = ?;`,
    [
      bucket.id,
      input.effectiveStart,
      next === null
        ? null
        : addLocalDays(requireString(next, "effective_start"), -1),
      input.normalCapCents,
      input.minimumFloorCents,
      input.recoveryPriority,
      now,
      now,
    ],
  );
}

function validateBucketConfig(input: BucketConfigInput): void {
  if (!Object.values(BudgetBucketCode).includes(input.code))
    throw new Error("Budget bucket is invalid.");
  if (!isValidIsoDate(input.effectiveStart))
    throw new Error("Budget effective date is invalid.");
  for (const value of [input.normalCapCents, input.minimumFloorCents]) {
    if (!Number.isSafeInteger(value) || value < 0)
      throw new Error("Budget caps must use nonnegative whole cents.");
  }
  if (input.minimumFloorCents > input.normalCapCents)
    throw new Error("A budget floor cannot exceed its normal cap.");
  if (
    !Number.isSafeInteger(input.recoveryPriority) ||
    input.recoveryPriority < 0
  )
    throw new Error("Recovery priority must be a nonnegative integer.");
}

function isVariableBucket(value: string): value is BudgetBucketCode {
  return new Set<string>(VARIABLE_BUCKETS).has(value);
}

function requireVariableBucket(value: string): BudgetBucketCode {
  if (!isVariableBucket(value))
    throw new Error("Stored variable budget bucket is invalid.");
  return value;
}

function requireCompleteness(value: string): BudgetCompleteness {
  const values: readonly string[] = Object.values(BudgetCompleteness);
  if (!values.includes(value))
    throw new Error("Stored budget completeness is invalid.");
  return value as BudgetCompleteness;
}

function sum(
  values: readonly BudgetBucketSummary[],
  key: "baselineCapCents" | "adjustedCapCents" | "spentCents" | "pendingCents",
): number {
  return values.reduce((total, value) => total + value[key], 0);
}
