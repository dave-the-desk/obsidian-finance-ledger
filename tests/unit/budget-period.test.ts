import { describe, expect, it } from "vitest";
import { budgetWeekForDate } from "../../src/budget/budget-period";

describe("Monday through Sunday budget periods", () => {
  it.each([
    ["2026-08-03", "2026-08-03", "2026-08-09"],
    ["2026-08-09", "2026-08-03", "2026-08-09"],
    ["2026-08-01", "2026-07-27", "2026-08-02"],
    ["2027-01-01", "2026-12-28", "2027-01-03"],
  ])("places %s in %s through %s", (date, start, end) => {
    expect(budgetWeekForDate(date)).toEqual({ start, end });
  });
});
