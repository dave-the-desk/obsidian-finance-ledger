import { addLocalDays } from "../budget/budget-period";
import type { FinanceDatabase } from "../database/database";
import {
  nullableString,
  queryOne,
  queryRows,
  requireNumber,
  requireString,
  type SqlRow,
} from "../database/query";
import { isValidIsoDate, isValidTime } from "../dates";
import type { SourceService } from "../sources/source-service";
import {
  IncomeType,
  type MissedScheduledWork,
  type WorkSchedulePattern,
} from "../types";

export interface WorkScheduleInput {
  readonly incomeSourceId: number;
  readonly weekday: number;
  readonly expectedMinutes: number;
  readonly startTime?: string | null;
  readonly effectiveStart: string;
  readonly effectiveEnd?: string | null;
  readonly active?: boolean;
  readonly note?: string | null;
}

export class WorkScheduleService {
  constructor(
    private readonly database: FinanceDatabase,
    private readonly sources: SourceService,
    private readonly nowSeconds: () => number = () =>
      Math.floor(Date.now() / 1000),
  ) {}

  list(): Promise<readonly WorkSchedulePattern[]> {
    return this.database.read((database) =>
      queryRows(
        database,
        `SELECT p.*, s.name AS source_name FROM work_schedule_patterns p
         JOIN income_sources s ON s.id = p.income_source_id
         ORDER BY s.name COLLATE NOCASE, p.weekday, p.effective_start;`,
      ).map(fromRow),
    );
  }

  save(input: WorkScheduleInput): Promise<number> {
    validate(input);
    return this.database.write((database) => {
      const source = this.sources.requireByIdInTransaction(
        database,
        input.incomeSourceId,
      );
      if (source.incomeType !== IncomeType.Work)
        throw new Error("Work schedules require a Work source.");
      const now = this.nowSeconds();
      database.run(
        `INSERT INTO work_schedule_patterns (
          income_source_id, weekday, expected_minutes, start_time,
          effective_start, effective_end, active, note, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(income_source_id, weekday, effective_start) DO UPDATE SET
          expected_minutes = excluded.expected_minutes,
          start_time = excluded.start_time,
          effective_end = excluded.effective_end,
          active = excluded.active, note = excluded.note,
          updated_at = excluded.created_at;`,
        [
          input.incomeSourceId,
          input.weekday,
          input.expectedMinutes,
          input.startTime ?? null,
          input.effectiveStart,
          input.effectiveEnd ?? null,
          input.active === false ? 0 : 1,
          clean(input.note),
          now,
        ],
      );
      const row = queryOne(
        database,
        `SELECT id FROM work_schedule_patterns
         WHERE income_source_id = ? AND weekday = ? AND effective_start = ?;`,
        [input.incomeSourceId, input.weekday, input.effectiveStart],
      );
      if (row === null) throw new Error("Work schedule could not be read.");
      return requireNumber(row, "id");
    });
  }

  missed(today: string): Promise<readonly MissedScheduledWork[]> {
    if (!isValidIsoDate(today))
      return Promise.reject(new Error("Work-schedule review date is invalid."));
    return this.database.read((database) => {
      const patterns = queryRows(
        database,
        `SELECT p.*, s.name AS source_name FROM work_schedule_patterns p
         JOIN income_sources s ON s.id = p.income_source_id
         WHERE p.active = 1;`,
      ).map(fromRow);
      const missed: MissedScheduledWork[] = [];
      for (let offset = 7; offset >= 1; offset -= 1) {
        const date = addLocalDays(today, -offset);
        const weekday = weekdayForDate(date);
        for (const pattern of patterns) {
          if (
            pattern.weekday !== weekday ||
            date < pattern.effectiveStart ||
            (pattern.effectiveEnd !== null && date > pattern.effectiveEnd)
          )
            continue;
          const logged = queryOne(
            database,
            `SELECT id FROM work_sessions
             WHERE income_source_id = ? AND work_date = ? LIMIT 1;`,
            [pattern.incomeSourceId, date],
          );
          if (logged === null)
            missed.push({
              scheduleId: pattern.id,
              incomeSourceId: pattern.incomeSourceId,
              sourceName: pattern.sourceName,
              scheduledDate: date,
              expectedMinutes: pattern.expectedMinutes,
            });
        }
      }
      return missed;
    });
  }
}

function fromRow(row: SqlRow): WorkSchedulePattern {
  return {
    id: requireNumber(row, "id"),
    incomeSourceId: requireNumber(row, "income_source_id"),
    sourceName: requireString(row, "source_name"),
    weekday: requireNumber(row, "weekday"),
    expectedMinutes: requireNumber(row, "expected_minutes"),
    startTime: nullableString(row, "start_time"),
    effectiveStart: requireString(row, "effective_start"),
    effectiveEnd: nullableString(row, "effective_end"),
    active: requireNumber(row, "active") === 1,
    note: nullableString(row, "note"),
  };
}

function validate(input: WorkScheduleInput): void {
  if (!Number.isSafeInteger(input.incomeSourceId) || input.incomeSourceId < 1)
    throw new Error("Work-schedule source is invalid.");
  if (
    !Number.isSafeInteger(input.weekday) ||
    input.weekday < 0 ||
    input.weekday > 6
  )
    throw new Error("Work-schedule weekday is invalid.");
  if (!Number.isSafeInteger(input.expectedMinutes) || input.expectedMinutes < 1)
    throw new Error("Expected work duration must use positive whole minutes.");
  if (
    input.startTime !== undefined &&
    input.startTime !== null &&
    !isValidTime(input.startTime)
  )
    throw new Error("Scheduled start time is invalid.");
  if (!isValidIsoDate(input.effectiveStart))
    throw new Error("Work-schedule start date is invalid.");
  if (input.effectiveEnd !== undefined && input.effectiveEnd !== null) {
    if (!isValidIsoDate(input.effectiveEnd))
      throw new Error("Work-schedule end date is invalid.");
    if (input.effectiveEnd < input.effectiveStart)
      throw new Error("Work-schedule end cannot precede its start.");
  }
}

function weekdayForDate(value: string): number {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year ?? 0, (month ?? 1) - 1, day ?? 1).getDay();
}

function clean(value: string | null | undefined): string | null {
  const result = value?.trim() ?? "";
  return result.length === 0 ? null : result;
}
