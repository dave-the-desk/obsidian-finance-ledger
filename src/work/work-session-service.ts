import { DEFAULT_CURRENCY } from "../constants";
import type { FinanceDatabase } from "../database/database";
import {
  queryOne,
  queryRows,
  requireNumber,
  requireString,
  type SqlRow,
} from "../database/query";
import { isValidIsoDate, isValidTime } from "../dates";
import { roundMoneyRatio } from "../money";
import type { SourceService } from "../sources/source-service";
import {
  ClearingStatus,
  EntryStatus,
  EntryType,
  IncomeType,
  type IncomeExpectation,
  type SavedWorkSession,
  type WorkSessionInput,
  type WorkSourceWeekSummary,
  type WorkWeekSummary,
} from "../types";
import { createUuid } from "../uuid";
import { budgetWeekForDate } from "../budget/budget-period";
import type { IncomeExpectationService } from "./income-expectation-service";

export interface MissingTipSession {
  readonly sessionUuid: string;
  readonly sourceName: string;
  readonly workDate: string;
  readonly hoursWorked: number;
}

export class WorkSessionService {
  constructor(
    private readonly database: FinanceDatabase,
    private readonly sources: SourceService,
    private readonly expectations: IncomeExpectationService,
    private readonly uuid: () => string = createUuid,
    private readonly nowSeconds: () => number = () =>
      Math.floor(Date.now() / 1000),
  ) {}

  async save(input: WorkSessionInput): Promise<SavedWorkSession> {
    const minutesWorked = validateWorkSession(input);
    const sessionUuid = this.uuid();
    return this.database.write((database) => {
      const source = this.sources.requireByIdInTransaction(
        database,
        input.incomeSourceId,
      );
      if (source.incomeType !== IncomeType.Work)
        throw new Error("Work sessions require a Work income source.");
      const expectation = this.expectations.requireForSourceDateInTransaction(
        database,
        source.id,
        input.workDate,
      );
      const grossWageCents = roundMoneyRatio(
        expectation.hourlyRateCents,
        minutesWorked,
        60,
      );
      const createdAt = this.nowSeconds();
      let tipIncomeEntryUuid: string | null = null;
      let tipIncomeEntryId: number | null = null;
      if (input.tipsEarnedCents !== null && input.tipsEarnedCents > 0) {
        const tipSource = this.sources.getOrCreateInTransaction(database, {
          name: source.name,
          incomeType: IncomeType.Tip,
        });
        tipIncomeEntryUuid = this.uuid();
        database.run(
          `INSERT INTO ledger_entries (
            entry_uuid, entry_type, income_type, source_id, account_id,
            transaction_date, transaction_time, amount_cents, currency,
            status, clearing_status, note, created_at
          ) VALUES (?, ?, ?, ?, 2, ?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            tipIncomeEntryUuid,
            EntryType.Income,
            IncomeType.Tip,
            tipSource.id,
            input.workDate,
            input.endTime ?? input.startTime ?? null,
            input.tipsEarnedCents,
            DEFAULT_CURRENCY,
            EntryStatus.Normal,
            ClearingStatus.Posted,
            `Cash tips earned during ${source.name} work session`,
            createdAt,
          ],
        );
        const tipEntry = queryOne(
          database,
          "SELECT id FROM ledger_entries WHERE entry_uuid = ?;",
          [tipIncomeEntryUuid],
        );
        if (tipEntry === null)
          throw new Error("Tip income entry could not be read.");
        tipIncomeEntryId = requireNumber(tipEntry, "id");
      }
      database.run(
        `INSERT INTO work_sessions (
          session_uuid, income_source_id, income_type, work_date,
          start_time, end_time, minutes_worked, hourly_rate_cents,
          gross_wage_cents, tips_earned_cents, tips_confirmed,
          scheduled_shift, tip_income_ledger_entry_id, note, created_at
        ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          sessionUuid,
          source.id,
          input.workDate,
          input.startTime ?? null,
          input.endTime ?? null,
          minutesWorked,
          expectation.hourlyRateCents,
          grossWageCents,
          input.tipsEarnedCents,
          input.tipsEarnedCents === null ? 0 : 1,
          input.scheduledShift === true ? 1 : 0,
          tipIncomeEntryId,
          cleanNote(input.note),
          createdAt,
        ],
      );
      return {
        sessionUuid,
        incomeSourceId: source.id,
        sourceName: source.name,
        minutesWorked,
        grossWageCents,
        tipsEarnedCents: input.tipsEarnedCents,
        tipIncomeEntryUuid,
      };
    });
  }

  async saveThriveShift(
    input: Omit<WorkSessionInput, "incomeSourceId">,
  ): Promise<SavedWorkSession> {
    await this.expectations.ensureBaselineExpectations();
    const sourceId = await this.requireWorkSourceId("thrive");
    return this.save({ ...input, incomeSourceId: sourceId });
  }

  async saveWprSession(
    input: Omit<WorkSessionInput, "incomeSourceId" | "tipsEarnedCents">,
  ): Promise<SavedWorkSession> {
    await this.expectations.ensureBaselineExpectations();
    const sourceId = await this.requireWorkSourceId("wolf pack radio");
    return this.save({
      ...input,
      incomeSourceId: sourceId,
      tipsEarnedCents: null,
    });
  }

  missingTipSessions(): Promise<readonly MissingTipSession[]> {
    return this.database.read((database) =>
      queryRows(
        database,
        `SELECT w.session_uuid, s.name AS source_name, w.work_date, w.hours_worked
         FROM work_sessions w JOIN income_sources s ON s.id = w.income_source_id
         WHERE w.tips_earned_cents IS NULL
         ORDER BY w.work_date DESC, w.created_at DESC;`,
      ).map((row) => ({
        sessionUuid: requireString(row, "session_uuid"),
        sourceName: requireString(row, "source_name"),
        workDate: requireString(row, "work_date"),
        hoursWorked: requireNumber(row, "hours_worked"),
      })),
    );
  }

  confirmTips(sessionUuid: string, tipsEarnedCents: number): Promise<void> {
    if (!Number.isSafeInteger(tipsEarnedCents) || tipsEarnedCents < 0)
      return Promise.reject(
        new Error("Tips must use nonnegative whole cents."),
      );
    return this.database.write((database) => {
      const row = queryOne(
        database,
        `SELECT w.*, s.name AS source_name
         FROM work_sessions w JOIN income_sources s ON s.id = w.income_source_id
         WHERE w.session_uuid = ?;`,
        [sessionUuid],
      );
      if (row === null) throw new Error("Work session was not found.");
      if (row.tips_earned_cents !== null)
        throw new Error("Tips have already been confirmed for this session.");
      const createdAt = this.nowSeconds();
      let tipEntryId: number | null = null;
      if (tipsEarnedCents > 0) {
        const tipSource = this.sources.getOrCreateInTransaction(database, {
          name: requireString(row, "source_name"),
          incomeType: IncomeType.Tip,
        });
        const tipUuid = this.uuid();
        database.run(
          `INSERT INTO ledger_entries (
            entry_uuid, entry_type, income_type, source_id, account_id,
            transaction_date, transaction_time, amount_cents, currency,
            status, clearing_status, note, created_at
          ) VALUES (?, ?, ?, ?, 2, ?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            tipUuid,
            EntryType.Income,
            IncomeType.Tip,
            tipSource.id,
            requireString(row, "work_date"),
            row.end_time ?? row.start_time ?? null,
            tipsEarnedCents,
            DEFAULT_CURRENCY,
            EntryStatus.Normal,
            ClearingStatus.Posted,
            `Cash tips earned during ${requireString(row, "source_name")} work session`,
            createdAt,
          ],
        );
        const entry = queryOne(
          database,
          "SELECT id FROM ledger_entries WHERE entry_uuid = ?;",
          [tipUuid],
        );
        if (entry === null)
          throw new Error("Tip income entry could not be read.");
        tipEntryId = requireNumber(entry, "id");
      }
      database.run(
        `UPDATE work_sessions SET tips_earned_cents = ?, tips_confirmed = 1,
          tip_income_ledger_entry_id = ?, updated_at = ?
         WHERE session_uuid = ?;`,
        [tipsEarnedCents, tipEntryId, createdAt, sessionUuid],
      );
    });
  }

  async weekSummary(date: string, today = date): Promise<WorkWeekSummary> {
    if (!isValidIsoDate(date) || !isValidIsoDate(today))
      throw new Error("Work summary date is invalid.");
    const week = budgetWeekForDate(date);
    const expectations = await this.expectations.listForDate(week.end);
    return this.database.read((database) => {
      const sessions = queryRows(
        database,
        `SELECT income_source_id, minutes_worked, gross_wage_cents,
                tips_earned_cents, tips_confirmed
         FROM work_sessions WHERE work_date BETWEEN ? AND ?;`,
        [week.start, week.end],
      );
      const sources = expectations.map((expectation) =>
        summarizeSource(expectation, sessions),
      );
      const cash = queryOne(
        database,
        `SELECT calculated_balance_cents AS balance FROM account_balances
         WHERE account_id = 2;`,
      );
      const deposited = queryOne(
        database,
        `SELECT COALESCE(SUM(amount_cents), 0) AS amount
         FROM account_transfers
         WHERE source_account_id = 2 AND destination_account_id = 1
           AND transaction_date BETWEEN ? AND ?;`,
        [week.start, week.end],
      );
      if (cash === null || deposited === null)
        throw new Error("Tip account summary could not be calculated.");
      const expectedPlanningValueCents = sources.reduce(
        (total, source) => total + source.expectedPlanningValueCents,
        0,
      );
      const actualPlanningValueCents = sources.reduce(
        (total, source) => total + source.actualPlanningValueCents,
        0,
      );
      const weekClosed = today > week.end;
      const hasMissingTips = sources.some(
        (source) => source.missingTipCount > 0,
      );
      return {
        weekStart: week.start,
        weekEnd: week.end,
        weekClosed,
        sources,
        tipsEarnedCents: sources.reduce(
          (total, source) => total + source.confirmedTipCents,
          0,
        ),
        cashTipsHeldCents: requireNumber(cash, "balance"),
        tipsDepositedCents: requireNumber(deposited, "amount"),
        expectedPlanningValueCents,
        actualPlanningValueCents,
        incomeVarianceCents:
          weekClosed && !hasMissingTips
            ? actualPlanningValueCents - expectedPlanningValueCents
            : null,
      };
    });
  }

  private requireWorkSourceId(normalizedName: string): Promise<number> {
    return this.database.read((database) => {
      const row = queryOne(
        database,
        `SELECT id FROM income_sources
         WHERE normalized_name = ? AND income_type = ?;`,
        [normalizedName, IncomeType.Work],
      );
      if (row === null)
        throw new Error("Required work source is not configured.");
      return requireNumber(row, "id");
    });
  }
}

export function validateWorkSession(input: WorkSessionInput): number {
  if (!Number.isSafeInteger(input.incomeSourceId) || input.incomeSourceId < 1)
    throw new Error("Work source is invalid.");
  if (!isValidIsoDate(input.workDate)) throw new Error("Work date is invalid.");
  for (const time of [input.startTime, input.endTime]) {
    if (time !== undefined && time !== null && !isValidTime(time))
      throw new Error("Work session time is invalid.");
  }
  if (!Number.isFinite(input.hoursWorked) || input.hoursWorked <= 0)
    throw new Error("Hours worked must be greater than zero.");
  const minutes = Math.round(input.hoursWorked * 60);
  if (Math.abs(minutes / 60 - input.hoursWorked) > 0.000_001)
    throw new Error("Hours worked must use whole-minute precision.");
  if (!Number.isSafeInteger(minutes) || minutes < 1)
    throw new Error("Hours worked are invalid.");
  if (
    input.tipsEarnedCents !== null &&
    (!Number.isSafeInteger(input.tipsEarnedCents) || input.tipsEarnedCents < 0)
  )
    throw new Error("Tips must use nonnegative whole cents.");
  return minutes;
}

function summarizeSource(
  expectation: IncomeExpectation,
  rows: readonly SqlRow[],
): WorkSourceWeekSummary {
  const sourceRows = rows.filter(
    (row) =>
      requireNumber(row, "income_source_id") === expectation.incomeSourceId,
  );
  const actualMinutes = sourceRows.reduce(
    (total, row) => total + requireNumber(row, "minutes_worked"),
    0,
  );
  const actualWageCents = sourceRows.reduce(
    (total, row) => total + requireNumber(row, "gross_wage_cents"),
    0,
  );
  const tippedSource = expectation.minimumTipCentsPerShift !== null;
  const confirmed = tippedSource
    ? sourceRows.filter((row) => requireNumber(row, "tips_confirmed") === 1)
    : [];
  const confirmedTipCents = confirmed.reduce(
    (total, row) => total + requireNumber(row, "tips_earned_cents"),
    0,
  );
  const missingTipCount = tippedSource
    ? sourceRows.length - confirmed.length
    : 0;
  const expectedWageCents = roundMoneyRatio(
    expectation.hourlyRateCents,
    expectation.expectedMinutesPerWeek,
    60,
  );
  const expectedTipCents =
    (expectation.expectedShiftsPerWeek ?? 0) *
    (expectation.minimumTipCentsPerShift ?? 0);
  const expectedConfirmedTips =
    confirmed.length * (expectation.minimumTipCentsPerShift ?? 0);
  const tipGrossVarianceCents = confirmedTipCents - expectedConfirmedTips;
  const multiplier = 10_000 - expectation.planningReserveBasisPoints;
  const wageVariance = roundMoneyRatio(
    expectation.hourlyRateCents,
    actualMinutes - expectation.expectedMinutesPerWeek,
    60,
  );
  return {
    incomeSourceId: expectation.incomeSourceId,
    sourceName: expectation.incomeSourceName,
    expectedMinutes: expectation.expectedMinutesPerWeek,
    actualMinutes,
    expectedShifts: expectation.expectedShiftsPerWeek,
    completedShifts: sourceRows.length,
    hourlyRateCents: expectation.hourlyRateCents,
    expectedWageCents,
    actualWageCents,
    expectedTipCents,
    confirmedTipCents,
    missingTipCount,
    tipGrossVarianceCents,
    tipPlanningVarianceCents: roundMoneyRatio(
      tipGrossVarianceCents,
      multiplier,
      10_000,
    ),
    hoursPlanningVarianceCents: roundMoneyRatio(
      wageVariance,
      multiplier,
      10_000,
    ),
    expectedPlanningValueCents: roundMoneyRatio(
      expectedWageCents + expectedTipCents,
      multiplier,
      10_000,
    ),
    actualPlanningValueCents: roundMoneyRatio(
      actualWageCents + confirmedTipCents,
      multiplier,
      10_000,
    ),
  };
}

function cleanNote(value: string | null | undefined): string | null {
  const clean = value?.trim() ?? "";
  return clean.length === 0 ? null : clean;
}
