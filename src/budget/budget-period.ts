import { isValidIsoDate } from "../dates";

export interface BudgetWeek {
  readonly start: string;
  readonly end: string;
}

export function budgetWeekForDate(value: string): BudgetWeek {
  const date = parseLocalDate(value);
  const mondayOffset = (date.getDay() + 6) % 7;
  const start = addLocalDays(value, -mondayOffset);
  return { start, end: addLocalDays(start, 6) };
}

export function addLocalDays(value: string, days: number): string {
  const date = parseLocalDate(value);
  date.setDate(date.getDate() + days);
  return formatLocalDate(date);
}

export function calendarDayDifference(later: string, earlier: string): number {
  const left = parseLocalDate(later);
  const right = parseLocalDate(earlier);
  const leftOrdinal = Date.UTC(
    left.getFullYear(),
    left.getMonth(),
    left.getDate(),
  );
  const rightOrdinal = Date.UTC(
    right.getFullYear(),
    right.getMonth(),
    right.getDate(),
  );
  return Math.round((leftOrdinal - rightOrdinal) / 86_400_000);
}

function parseLocalDate(value: string): Date {
  if (!isValidIsoDate(value))
    throw new Error("Budget date must use YYYY-MM-DD.");
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year ?? 0, (month ?? 1) - 1, day ?? 1);
}

function formatLocalDate(date: Date): string {
  return `${date.getFullYear().toString().padStart(4, "0")}-${(
    date.getMonth() + 1
  )
    .toString()
    .padStart(2, "0")}-${date.getDate().toString().padStart(2, "0")}`;
}
