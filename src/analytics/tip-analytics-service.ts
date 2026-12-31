import type { FinanceDatabase } from "../database/database";
import {
  queryRows,
  requireNumber,
  requireString,
  type SqlRow,
} from "../database/query";
import { isValidIsoDate } from "../dates";
import { roundMoneyRatio } from "../money";
import type { TipAnalyticsSummary, TipPeriodAnalytics } from "../types";
import { addLocalDays } from "../budget/budget-period";

export class TipAnalyticsService {
  constructor(private readonly database: FinanceDatabase) {}

  summary(asOfDate: string): Promise<TipAnalyticsSummary> {
    if (!isValidIsoDate(asOfDate))
      return Promise.reject(new Error("Tip analytics date is invalid."));
    return this.database.read((database) => {
      const rows = queryRows(
        database,
        `SELECT t.tips_earned_cents, w.minutes_worked, t.weekday, t.work_date,
                t.month, t.season
         FROM tip_shift_analytics t
         JOIN work_sessions w ON w.id = t.work_session_id
         WHERE t.work_date <= ? ORDER BY t.tips_earned_cents;`,
        [asOfDate],
      );
      const tips = rows.map((row) => requireNumber(row, "tips_earned_cents"));
      const totalTipsCents = tips.reduce((total, value) => total + value, 0);
      const totalMinutes = rows.reduce(
        (total, row) => total + requireNumber(row, "minutes_worked"),
        0,
      );
      const weekdayValues = new Map<string, number[]>();
      for (const row of rows) {
        const weekday = requireString(row, "weekday");
        const values = weekdayValues.get(weekday) ?? [];
        values.push(requireNumber(row, "tips_earned_cents"));
        weekdayValues.set(weekday, values);
      }
      const weekdayAverages = [...weekdayValues].map(([weekday, values]) => ({
        weekday,
        average: roundedAverage(values),
      }));
      const fourWeekTips = rows
        .filter(
          (row) =>
            requireString(row, "work_date") >= addLocalDays(asOfDate, -27),
        )
        .map((row) => requireNumber(row, "tips_earned_cents"));
      const currentMonthTips = rows
        .filter((row) =>
          requireString(row, "work_date").startsWith(asOfDate.slice(0, 7)),
        )
        .map((row) => requireNumber(row, "tips_earned_cents"));
      return {
        shiftCount: rows.length,
        totalTipsCents,
        averageTipsPerShiftCents:
          rows.length === 0
            ? null
            : roundMoneyRatio(totalTipsCents, 1, rows.length),
        medianTipsPerShiftCents: median(tips),
        averageTipsPerHourCents:
          totalMinutes === 0
            ? null
            : roundMoneyRatio(totalTipsCents, 60, totalMinutes),
        minimumTipsCents: tips[0] ?? null,
        maximumTipsCents: tips[tips.length - 1] ?? null,
        belowMinimumPercent:
          tips.length === 0
            ? null
            : (tips.filter((value) => value < 3_000).length / tips.length) *
              100,
        bestWeekday:
          weekdayAverages.sort((a, b) => b.average - a.average)[0]?.weekday ??
          null,
        lowestWeekday:
          weekdayAverages.sort((a, b) => a.average - b.average)[0]?.weekday ??
          null,
        fourWeekAverageCents:
          fourWeekTips.length === 0 ? null : roundedAverage(fourWeekTips),
        currentMonthAverageCents:
          currentMonthTips.length === 0
            ? null
            : roundedAverage(currentMonthTips),
        byWeekday: groupedTipAnalytics(rows, "weekday"),
        byMonth: groupedTipAnalytics(rows, "month"),
        bySeason: groupedTipAnalytics(rows, "season"),
      };
    });
  }
}

function groupedTipAnalytics(
  rows: readonly SqlRow[],
  key: string,
): readonly TipPeriodAnalytics[] {
  const grouped = new Map<
    string,
    { shiftCount: number; tips: number; minutes: number }
  >();
  for (const row of rows) {
    const name = requireString(row, key);
    const current = grouped.get(name) ?? {
      shiftCount: 0,
      tips: 0,
      minutes: 0,
    };
    current.shiftCount += 1;
    current.tips += requireNumber(row, "tips_earned_cents");
    current.minutes += requireNumber(row, "minutes_worked");
    grouped.set(name, current);
  }
  return [...grouped]
    .map(([name, value]) => ({
      name,
      shiftCount: value.shiftCount,
      totalTipsCents: value.tips,
      averageTipsPerShiftCents: roundMoneyRatio(
        value.tips,
        1,
        value.shiftCount,
      ),
      averageTipsPerHourCents: roundMoneyRatio(value.tips, 60, value.minutes),
    }))
    .sort((first, second) => first.name.localeCompare(second.name));
}

function roundedAverage(values: readonly number[]): number {
  return roundMoneyRatio(
    values.reduce((total, value) => total + value, 0),
    1,
    values.length,
  );
}

function median(sortedValues: readonly number[]): number | null {
  if (sortedValues.length === 0) return null;
  const middle = Math.floor(sortedValues.length / 2);
  if (sortedValues.length % 2 === 1) return sortedValues[middle] ?? null;
  return roundMoneyRatio(
    (sortedValues[middle - 1] ?? 0) + (sortedValues[middle] ?? 0),
    1,
    2,
  );
}
