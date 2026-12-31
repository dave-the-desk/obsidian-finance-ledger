import type { Database } from "sql.js";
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
import type { SourceService } from "../sources/source-service";
import { IncomeType, type IncomeExpectation } from "../types";

export interface IncomeExpectationInput {
  readonly incomeSourceId: number;
  readonly effectiveStart: string;
  readonly effectiveEnd?: string | null;
  readonly expectedMinutesPerWeek: number;
  readonly expectedShiftsPerWeek: number | null;
  readonly minutesPerShift: number | null;
  readonly hourlyRateCents: number;
  readonly minimumTipCentsPerShift: number | null;
  readonly planningReserveBasisPoints: number;
  readonly notes?: string | null;
}

export class IncomeExpectationService {
  constructor(
    private readonly database: FinanceDatabase,
    private readonly sources: SourceService,
    private readonly nowSeconds: () => number = () =>
      Math.floor(Date.now() / 1000),
  ) {}

  ensureBaselineExpectations(): Promise<void> {
    return this.database.write((database) => {
      const now = this.nowSeconds();
      const thrive = this.sources.getOrCreateInTransaction(database, {
        name: "Thrive",
        incomeType: IncomeType.Work,
      });
      const wpr = this.sources.getOrCreateInTransaction(database, {
        name: "Wolf Pack Radio",
        incomeType: IncomeType.Work,
      });
      insertExpectationIfMissing(database, now, {
        incomeSourceId: thrive.id,
        effectiveStart: "2026-08-07",
        expectedMinutesPerWeek: 30 * 60,
        expectedShiftsPerWeek: 4,
        minutesPerShift: 7.5 * 60,
        hourlyRateCents: 1_400,
        minimumTipCentsPerShift: 3_000,
        planningReserveBasisPoints: 2_000,
        notes: "Baseline Thrive payoff-plan assumption",
      });
      insertExpectationIfMissing(database, now, {
        incomeSourceId: wpr.id,
        effectiveStart: "2026-08-07",
        expectedMinutesPerWeek: 15 * 60,
        expectedShiftsPerWeek: null,
        minutesPerShift: null,
        hourlyRateCents: 1_200,
        minimumTipCentsPerShift: null,
        planningReserveBasisPoints: 2_000,
        notes: "Baseline WPR payoff-plan assumption",
      });
    });
  }

  listForDate(date: string): Promise<readonly IncomeExpectation[]> {
    if (!isValidIsoDate(date))
      return Promise.reject(new Error("Expectation date is invalid."));
    return this.database.read((database) => listForDate(database, date));
  }

  save(input: IncomeExpectationInput): Promise<IncomeExpectation> {
    validateExpectation(input);
    return this.database.write((database) => {
      const source = this.sources.requireByIdInTransaction(
        database,
        input.incomeSourceId,
      );
      if (source.incomeType !== IncomeType.Work)
        throw new Error("Income expectations require a Work source.");
      const now = this.nowSeconds();
      database.run(
        `INSERT INTO income_expectations (
          income_source_id, income_type, effective_start, effective_end,
          expected_minutes_per_week, expected_shifts_per_week,
          minutes_per_shift, hourly_rate_cents,
          minimum_tip_cents_per_shift, planning_reserve_basis_points,
          notes, created_at
        ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(income_source_id, effective_start) DO UPDATE SET
          effective_end = excluded.effective_end,
          expected_minutes_per_week = excluded.expected_minutes_per_week,
          expected_shifts_per_week = excluded.expected_shifts_per_week,
          minutes_per_shift = excluded.minutes_per_shift,
          hourly_rate_cents = excluded.hourly_rate_cents,
          minimum_tip_cents_per_shift = excluded.minimum_tip_cents_per_shift,
          planning_reserve_basis_points = excluded.planning_reserve_basis_points,
          notes = excluded.notes,
          updated_at = excluded.created_at;`,
        expectationParameters(input, now),
      );
      const row = queryOne(
        database,
        `SELECT x.*, s.name AS income_source_name
         FROM income_expectations x JOIN income_sources s ON s.id = x.income_source_id
         WHERE x.income_source_id = ? AND x.effective_start = ?;`,
        [input.incomeSourceId, input.effectiveStart],
      );
      if (row === null)
        throw new Error("Income expectation could not be read.");
      return expectationFromRow(row);
    });
  }

  requireForSourceDateInTransaction(
    database: Database,
    sourceId: number,
    date: string,
  ): IncomeExpectation {
    const row = queryOne(
      database,
      `SELECT x.*, s.name AS income_source_name
       FROM income_expectations x JOIN income_sources s ON s.id = x.income_source_id
       WHERE x.income_source_id = ? AND x.effective_start <= ?
         AND (x.effective_end IS NULL OR x.effective_end >= ?)
       ORDER BY x.effective_start DESC LIMIT 1;`,
      [sourceId, date, date],
    );
    if (row === null)
      throw new Error(
        "No income expectation is configured for this source and date.",
      );
    return expectationFromRow(row);
  }
}

function insertExpectationIfMissing(
  database: Database,
  now: number,
  input: IncomeExpectationInput,
): void {
  validateExpectation(input);
  database.run(
    `INSERT INTO income_expectations (
      income_source_id, income_type, effective_start, effective_end,
      expected_minutes_per_week, expected_shifts_per_week,
      minutes_per_shift, hourly_rate_cents, minimum_tip_cents_per_shift,
      planning_reserve_basis_points, notes, created_at
    ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(income_source_id, effective_start) DO NOTHING;`,
    expectationParameters(input, now),
  );
}

function expectationParameters(
  input: IncomeExpectationInput,
  now: number,
): (string | number | null)[] {
  return [
    input.incomeSourceId,
    input.effectiveStart,
    input.effectiveEnd ?? null,
    input.expectedMinutesPerWeek,
    input.expectedShiftsPerWeek,
    input.minutesPerShift,
    input.hourlyRateCents,
    input.minimumTipCentsPerShift,
    input.planningReserveBasisPoints,
    cleanNote(input.notes),
    now,
  ];
}

function listForDate(
  database: Database,
  date: string,
): readonly IncomeExpectation[] {
  return queryRows(
    database,
    `SELECT x.*, s.name AS income_source_name
     FROM income_expectations x JOIN income_sources s ON s.id = x.income_source_id
     WHERE x.effective_start <= ? AND (x.effective_end IS NULL OR x.effective_end >= ?)
     AND x.effective_start = (
       SELECT MAX(x2.effective_start) FROM income_expectations x2
       WHERE x2.income_source_id = x.income_source_id
         AND x2.effective_start <= ?
         AND (x2.effective_end IS NULL OR x2.effective_end >= ?)
     ) ORDER BY s.name COLLATE NOCASE;`,
    [date, date, date, date],
  ).map(expectationFromRow);
}

function expectationFromRow(row: SqlRow): IncomeExpectation {
  return {
    id: requireNumber(row, "id"),
    incomeSourceId: requireNumber(row, "income_source_id"),
    incomeSourceName: requireString(row, "income_source_name"),
    effectiveStart: requireString(row, "effective_start"),
    effectiveEnd: nullableString(row, "effective_end"),
    expectedMinutesPerWeek: requireNumber(row, "expected_minutes_per_week"),
    expectedShiftsPerWeek: nullableNumber(row, "expected_shifts_per_week"),
    minutesPerShift: nullableNumber(row, "minutes_per_shift"),
    hourlyRateCents: requireNumber(row, "hourly_rate_cents"),
    minimumTipCentsPerShift: nullableNumber(row, "minimum_tip_cents_per_shift"),
    planningReserveBasisPoints: requireNumber(
      row,
      "planning_reserve_basis_points",
    ),
    notes: nullableString(row, "notes"),
  };
}

function validateExpectation(input: IncomeExpectationInput): void {
  if (!Number.isSafeInteger(input.incomeSourceId) || input.incomeSourceId < 1)
    throw new Error("Income source is invalid.");
  if (!isValidIsoDate(input.effectiveStart))
    throw new Error("Expectation start date is invalid.");
  if (input.effectiveEnd !== undefined && input.effectiveEnd !== null) {
    if (
      !isValidIsoDate(input.effectiveEnd) ||
      input.effectiveEnd < input.effectiveStart
    )
      throw new Error("Expectation end date is invalid.");
  }
  for (const value of [input.expectedMinutesPerWeek, input.hourlyRateCents]) {
    if (!Number.isSafeInteger(value) || value < 0)
      throw new Error("Expectation values must be nonnegative integers.");
  }
  for (const value of [input.expectedShiftsPerWeek, input.minutesPerShift]) {
    if (value !== null && (!Number.isSafeInteger(value) || value < 0))
      throw new Error("Shift expectations must be nonnegative integers.");
  }
  if (input.minutesPerShift === 0)
    throw new Error("Minutes per shift must be greater than zero when set.");
  if (
    input.minimumTipCentsPerShift !== null &&
    (!Number.isSafeInteger(input.minimumTipCentsPerShift) ||
      input.minimumTipCentsPerShift < 0)
  )
    throw new Error("Minimum tips must use nonnegative whole cents.");
  if (
    !Number.isSafeInteger(input.planningReserveBasisPoints) ||
    input.planningReserveBasisPoints < 0 ||
    input.planningReserveBasisPoints > 10_000
  )
    throw new Error("Planning reserve must be between 0% and 100%.");
}

function cleanNote(value: string | null | undefined): string | null {
  const clean = value?.trim() ?? "";
  return clean.length === 0 ? null : clean;
}
