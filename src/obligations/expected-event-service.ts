import type { Database } from "sql.js";
import { addLocalDays, calendarDayDifference } from "../budget/budget-period";
import type { FinanceDatabase } from "../database/database";
import {
  nullableNumber,
  nullableString,
  queryOne,
  queryRows,
  requireNumber,
  requireString,
  type SqlRow,
} from "../database/query";
import { isValidIsoDate } from "../dates";
import { normalizeMerchant, normalizeSourceName } from "../normalization";
import {
  IncomeType,
  type ExpectedEventState,
  type ExpectedIncomeEvent,
  type ExpectedIncomePlanAllocation,
  type ExpectedIncomeStatus,
  type ObligationCadence,
  type RecurringObligation,
  type RecurringObligationStatus,
} from "../types";

export interface RecurringObligationInput {
  readonly id?: number;
  readonly name: string;
  readonly cadence: ObligationCadence;
  readonly intervalDays?: number | null;
  readonly anchorDate?: string | null;
  readonly expectedAmountCents: number;
  readonly amountToleranceCents: number;
  readonly windowBeforeDays: number;
  readonly windowAfterDays: number;
  readonly accountId?: number | null;
  readonly expenseCategoryId?: number | null;
  readonly merchantPattern?: string | null;
  readonly active?: boolean;
}

export interface ExpectedIncomeEventInput {
  readonly id?: number;
  readonly name: string;
  readonly sourceName?: string | null;
  readonly incomeType?: IncomeType | null;
  readonly expectedAmountCents: number;
  readonly amountToleranceCents: number;
  readonly windowStart?: string | null;
  readonly windowEnd?: string | null;
  readonly oneTime?: boolean;
  readonly planAllocation: ExpectedIncomePlanAllocation;
  readonly active?: boolean;
}

export class ExpectedEventService {
  constructor(
    private readonly database: FinanceDatabase,
    private readonly nowSeconds: () => number = () =>
      Math.floor(Date.now() / 1000),
  ) {}

  obligations(): Promise<readonly RecurringObligation[]> {
    return this.database.read((database) =>
      queryRows(
        database,
        "SELECT * FROM recurring_obligations ORDER BY id;",
      ).map(obligationFromRow),
    );
  }

  incomeEvents(): Promise<readonly ExpectedIncomeEvent[]> {
    return this.database.read((database) =>
      queryRows(
        database,
        "SELECT * FROM expected_income_events ORDER BY id;",
      ).map(incomeEventFromRow),
    );
  }

  saveObligation(input: RecurringObligationInput): Promise<number> {
    validateObligation(input);
    return this.database.write((database) => {
      const now = this.nowSeconds();
      const values = [
        cleanName(input.name),
        input.cadence,
        input.cadence === "CUSTOM" ? (input.intervalDays ?? null) : null,
        input.anchorDate ?? null,
        input.expectedAmountCents,
        input.amountToleranceCents,
        input.windowBeforeDays,
        input.windowAfterDays,
        input.accountId ?? null,
        input.expenseCategoryId ?? null,
        cleanOptional(input.merchantPattern),
        input.active === false ? 0 : 1,
        now,
      ];
      if (input.id === undefined) {
        database.run(
          `INSERT INTO recurring_obligations (
            name, cadence, interval_days, anchor_date,
            expected_amount_cents, amount_tolerance_cents,
            window_before_days, window_after_days, account_id,
            expense_category_id, merchant_pattern, active, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
          values,
        );
        return lastId(database);
      }
      database.run(
        `UPDATE recurring_obligations SET name = ?, cadence = ?,
          interval_days = ?, anchor_date = ?, expected_amount_cents = ?,
          amount_tolerance_cents = ?, window_before_days = ?,
          window_after_days = ?, account_id = ?, expense_category_id = ?,
          merchant_pattern = ?, active = ?, updated_at = ? WHERE id = ?;`,
        [...values, input.id],
      );
      return input.id;
    });
  }

  saveIncomeEvent(input: ExpectedIncomeEventInput): Promise<number> {
    validateIncomeEvent(input);
    return this.database.write((database) => {
      const now = this.nowSeconds();
      const values = [
        cleanName(input.name),
        cleanOptional(input.sourceName),
        input.incomeType ?? null,
        input.expectedAmountCents,
        input.amountToleranceCents,
        input.windowStart ?? null,
        input.windowEnd ?? null,
        input.oneTime === false ? 0 : 1,
        input.planAllocation,
        input.active === false ? 0 : 1,
        now,
      ];
      if (input.id === undefined) {
        database.run(
          `INSERT INTO expected_income_events (
            name, source_name, income_type, expected_amount_cents,
            amount_tolerance_cents, window_start, window_end, one_time,
            plan_allocation, active, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
          values,
        );
        return lastId(database);
      }
      database.run(
        `UPDATE expected_income_events SET name = ?, source_name = ?,
          income_type = ?, expected_amount_cents = ?, amount_tolerance_cents = ?,
          window_start = ?, window_end = ?, one_time = ?, plan_allocation = ?,
          active = ?, updated_at = ? WHERE id = ?;`,
        [...values, input.id],
      );
      return input.id;
    });
  }

  saveCanceledCharge(
    name: string,
    merchantPattern: string,
    canceledOn: string,
    active = true,
    note: string | null = null,
  ): Promise<number> {
    validateDate(canceledOn, "Cancellation");
    const cleanPattern = normalizeMerchant(merchantPattern);
    if (cleanPattern.length === 0)
      return Promise.reject(new Error("Merchant watch pattern is required."));
    return this.database.write((database) => {
      database.run(
        `INSERT INTO canceled_charge_watchlist (
          name, normalized_merchant_pattern, canceled_on,
          active, note, created_at
        ) VALUES (?, ?, ?, ?, ?, ?);`,
        [
          cleanName(name),
          cleanPattern,
          canceledOn,
          active ? 1 : 0,
          cleanOptional(note),
          this.nowSeconds(),
        ],
      );
      return lastId(database);
    });
  }

  obligationStatuses(
    today: string,
  ): Promise<readonly RecurringObligationStatus[]> {
    validateDate(today, "Obligation status");
    return this.database.read((database) =>
      queryRows(
        database,
        "SELECT * FROM recurring_obligations WHERE active = 1 ORDER BY id;",
      ).map((row) => obligationStatus(database, obligationFromRow(row), today)),
    );
  }

  incomeStatuses(today: string): Promise<readonly ExpectedIncomeStatus[]> {
    validateDate(today, "Expected-income status");
    return this.database.read((database) =>
      queryRows(
        database,
        "SELECT * FROM expected_income_events WHERE active = 1 ORDER BY id;",
      ).map((row) => incomeStatus(database, incomeEventFromRow(row), today)),
    );
  }
}

function obligationStatus(
  database: Database,
  obligation: RecurringObligation,
  today: string,
): RecurringObligationStatus {
  if (obligation.anchorDate === null)
    return {
      obligation,
      expectedDate: null,
      windowStart: null,
      windowEnd: null,
      matchedAmountCents: 0,
      state: "UNCONFIGURED",
    };
  const expected = expectedOccurrence(obligation, today);
  const start = addLocalDays(expected, -obligation.windowBeforeDays);
  const end = addLocalDays(expected, obligation.windowAfterDays);
  const candidates = queryRows(
    database,
    `SELECT amount_cents, account_id, expense_category_id, merchant
     FROM economic_expenses WHERE transaction_date BETWEEN ? AND ?;`,
    [start, end],
  );
  const matched = candidates
    .filter((row) => matchesObligation(row, obligation))
    .reduce((total, row) => total + requireNumber(row, "amount_cents"), 0);
  return {
    obligation,
    expectedDate: expected,
    windowStart: start,
    windowEnd: end,
    matchedAmountCents: matched,
    state: expectedState(
      today,
      end,
      matched,
      obligation.expectedAmountCents,
      obligation.amountToleranceCents,
    ),
  };
}

function incomeStatus(
  database: Database,
  event: ExpectedIncomeEvent,
  today: string,
): ExpectedIncomeStatus {
  const tracking = queryOne(
    database,
    "SELECT value FROM finance_settings WHERE key = 'tracking_start_date';",
  );
  const start =
    event.windowStart ??
    (tracking === null ? "0000-00-00" : requireString(tracking, "value"));
  const end = event.windowEnd ?? today;
  const rows = queryRows(
    database,
    `SELECT e.amount_cents, e.income_type, s.name AS source_name
     FROM deposits e JOIN income_sources s ON s.id = e.source_id
     WHERE e.transaction_date BETWEEN ? AND ?
       AND e.clearing_status IN (2, 3);`,
    [start, end],
  );
  const received = rows
    .filter(
      (row) =>
        (event.incomeType === null ||
          requireNumber(row, "income_type") === Number(event.incomeType)) &&
        (event.sourceName === null ||
          normalizeSourceName(requireString(row, "source_name")) ===
            normalizeSourceName(event.sourceName)),
    )
    .reduce((total, row) => total + requireNumber(row, "amount_cents"), 0);
  const remaining = Math.max(0, event.expectedAmountCents - received);
  let state: ExpectedEventState =
    remaining <= event.amountToleranceCents ? "RECEIVED" : "UPCOMING";
  if (
    state !== "RECEIVED" &&
    event.windowEnd !== null &&
    today > event.windowEnd
  )
    state = "MISSING";
  return {
    event,
    receivedAmountCents: received,
    remainingAmountCents: remaining,
    state,
  };
}

function expectedOccurrence(
  obligation: RecurringObligation,
  today: string,
): string {
  const anchor = obligation.anchorDate;
  if (anchor === null) throw new Error("Obligation anchor date is missing.");
  if (obligation.cadence === "MONTHLY") {
    const [yearText, monthText] = today.split("-");
    const day = Number(anchor.slice(8, 10));
    const year = Number(yearText);
    const month = Number(monthText);
    const finalDay = new Date(year, month, 0).getDate();
    return `${yearText}-${monthText}-${Math.min(day, finalDay).toString().padStart(2, "0")}`;
  }
  const interval =
    obligation.cadence === "WEEKLY"
      ? 7
      : obligation.cadence === "BIWEEKLY"
        ? 14
        : (obligation.intervalDays ?? 1);
  const elapsed = calendarDayDifference(today, anchor);
  if (elapsed < 0) return anchor;
  return addLocalDays(anchor, Math.floor(elapsed / interval) * interval);
}

function matchesObligation(row: SqlRow, value: RecurringObligation): boolean {
  const amount = requireNumber(row, "amount_cents");
  if (Math.abs(amount - value.expectedAmountCents) > value.amountToleranceCents)
    return false;
  if (
    value.accountId !== null &&
    nullableNumber(row, "account_id") !== value.accountId
  )
    return false;
  if (
    value.expenseCategoryId !== null &&
    nullableNumber(row, "expense_category_id") !== value.expenseCategoryId
  )
    return false;
  if (value.merchantPattern !== null) {
    const merchant = nullableString(row, "merchant");
    if (
      merchant === null ||
      !normalizeMerchant(merchant).includes(
        normalizeMerchant(value.merchantPattern),
      )
    )
      return false;
  }
  return true;
}

function expectedState(
  today: string,
  windowEnd: string,
  matched: number,
  expected: number,
  tolerance: number,
): ExpectedEventState {
  if (Math.abs(matched - expected) <= tolerance) return "RECEIVED";
  return today > windowEnd ? "MISSING" : "UPCOMING";
}

function obligationFromRow(row: SqlRow): RecurringObligation {
  return {
    id: requireNumber(row, "id"),
    name: requireString(row, "name"),
    cadence: requireString(row, "cadence") as ObligationCadence,
    intervalDays: nullableNumber(row, "interval_days"),
    anchorDate: nullableString(row, "anchor_date"),
    expectedAmountCents: requireNumber(row, "expected_amount_cents"),
    amountToleranceCents: requireNumber(row, "amount_tolerance_cents"),
    windowBeforeDays: requireNumber(row, "window_before_days"),
    windowAfterDays: requireNumber(row, "window_after_days"),
    accountId: nullableNumber(row, "account_id"),
    expenseCategoryId: nullableNumber(row, "expense_category_id"),
    merchantPattern: nullableString(row, "merchant_pattern"),
    active: requireNumber(row, "active") === 1,
  };
}

function incomeEventFromRow(row: SqlRow): ExpectedIncomeEvent {
  return {
    id: requireNumber(row, "id"),
    name: requireString(row, "name"),
    sourceName: nullableString(row, "source_name"),
    incomeType: nullableNumber(row, "income_type"),
    expectedAmountCents: requireNumber(row, "expected_amount_cents"),
    amountToleranceCents: requireNumber(row, "amount_tolerance_cents"),
    windowStart: nullableString(row, "window_start"),
    windowEnd: nullableString(row, "window_end"),
    oneTime: requireNumber(row, "one_time") === 1,
    planAllocation: requireString(
      row,
      "plan_allocation",
    ) as ExpectedIncomePlanAllocation,
    active: requireNumber(row, "active") === 1,
  };
}

function validateObligation(input: RecurringObligationInput): void {
  cleanName(input.name);
  if (
    !(["WEEKLY", "BIWEEKLY", "MONTHLY", "CUSTOM"] as const).includes(
      input.cadence,
    )
  )
    throw new Error("Obligation cadence is invalid.");
  if (
    input.cadence === "CUSTOM" &&
    (!Number.isSafeInteger(input.intervalDays) || (input.intervalDays ?? 0) < 1)
  )
    throw new Error("Custom cadence requires positive interval days.");
  if (input.anchorDate !== undefined && input.anchorDate !== null)
    validateDate(input.anchorDate, "Obligation anchor");
  validateNonnegativeMoney(input.expectedAmountCents, "Expected obligation");
  validateNonnegativeMoney(input.amountToleranceCents, "Obligation tolerance");
  for (const value of [input.windowBeforeDays, input.windowAfterDays])
    if (!Number.isSafeInteger(value) || value < 0)
      throw new Error("Obligation windows require nonnegative whole days.");
}

function validateIncomeEvent(input: ExpectedIncomeEventInput): void {
  cleanName(input.name);
  validateNonnegativeMoney(input.expectedAmountCents, "Expected income");
  validateNonnegativeMoney(input.amountToleranceCents, "Income tolerance");
  if (input.windowStart !== undefined && input.windowStart !== null)
    validateDate(input.windowStart, "Income window start");
  if (input.windowEnd !== undefined && input.windowEnd !== null)
    validateDate(input.windowEnd, "Income window end");
  if (
    input.windowStart !== undefined &&
    input.windowStart !== null &&
    input.windowEnd !== undefined &&
    input.windowEnd !== null &&
    input.windowEnd < input.windowStart
  )
    throw new Error("Income window end cannot precede its start.");
  const types: readonly number[] = Object.values(IncomeType).filter(
    (value): value is number => typeof value === "number",
  );
  if (
    input.incomeType !== undefined &&
    input.incomeType !== null &&
    !types.includes(input.incomeType)
  )
    throw new Error("Expected income type is invalid.");
}

function validateNonnegativeMoney(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0)
    throw new Error(`${label} must use nonnegative whole cents.`);
}

function validateDate(value: string, label: string): void {
  if (!isValidIsoDate(value)) throw new Error(`${label} date is invalid.`);
}

function cleanName(value: string): string {
  const clean = value.trim().replace(/\s+/gu, " ");
  if (clean.length < 1 || clean.length > 120)
    throw new Error("Expectation name must be 1–120 characters.");
  return clean;
}

function cleanOptional(value: string | null | undefined): string | null {
  const clean = value?.trim().replace(/\s+/gu, " ") ?? "";
  return clean.length === 0 ? null : clean;
}

function lastId(database: Database): number {
  const row = queryOne(database, "SELECT last_insert_rowid() AS id;");
  if (row === null) throw new Error("SQLite did not return the saved ID.");
  return requireNumber(row, "id");
}
