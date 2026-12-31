import { beforeEach, describe, expect, it } from "vitest";
import { AccountService } from "../../src/accounts/account-service";
import { TransferService } from "../../src/accounts/transfer-service";
import { TipAnalyticsService } from "../../src/analytics/tip-analytics-service";
import type { FinanceDatabase } from "../../src/database/database";
import { queryRows } from "../../src/database/query";
import { SourceService } from "../../src/sources/source-service";
import { IncomeType } from "../../src/types";
import { IncomeExpectationService } from "../../src/work/income-expectation-service";
import { WorkSessionService } from "../../src/work/work-session-service";
import { createTestDatabase, uuidSequence } from "../helpers/database";

describe("work sessions, expectations, and tip accounting", () => {
  let database: FinanceDatabase;
  let expectations: IncomeExpectationService;
  let work: WorkSessionService;
  let transfers: TransferService;
  let tips: TipAnalyticsService;

  beforeEach(async () => {
    ({ database } = await createTestDatabase());
    let now = 1_700_000_000;
    const uuids = uuidSequence();
    const sources = new SourceService(database, () => now++);
    expectations = new IncomeExpectationService(database, sources, () => now++);
    work = new WorkSessionService(
      database,
      sources,
      expectations,
      uuids,
      () => now++,
    );
    const accounts = new AccountService(database, () => now++);
    transfers = new TransferService(database, accounts, uuids, () => now++);
    tips = new TipAnalyticsService(database);
    await expectations.ensureBaselineExpectations();
  });

  it("stores the Thrive and WPR assumptions with a combined $576 planning value", async () => {
    const configured = await expectations.listForDate("2026-08-09");
    expect(configured).toEqual([
      expect.objectContaining({
        incomeSourceName: "Thrive",
        expectedMinutesPerWeek: 1_800,
        expectedShiftsPerWeek: 4,
        minutesPerShift: 450,
        hourlyRateCents: 1_400,
        minimumTipCentsPerShift: 3_000,
        planningReserveBasisPoints: 2_000,
      }),
      expect.objectContaining({
        incomeSourceName: "Wolf Pack Radio",
        expectedMinutesPerWeek: 900,
        expectedShiftsPerWeek: null,
        hourlyRateCents: 1_200,
        minimumTipCentsPerShift: null,
        planningReserveBasisPoints: 2_000,
      }),
    ]);
    const summary = await work.weekSummary("2026-08-09");
    expect(
      summary.sources.reduce(
        (total, source) => total + source.expectedPlanningValueCents,
        0,
      ),
    ).toBe(57_600);
  });

  it("keeps missing tips distinct from zero, then records confirmed tips as cash income once", async () => {
    const session = await work.saveThriveShift({
      workDate: "2026-08-07",
      hoursWorked: 7.5,
      startTime: "14:00",
      endTime: "21:30",
      tipsEarnedCents: null,
      scheduledShift: true,
    });
    expect(session.grossWageCents).toBe(10_500);
    expect(session.tipIncomeEntryUuid).toBeNull();
    let summary = await work.weekSummary("2026-08-09");
    expect(
      summary.sources.find(({ sourceName }) => sourceName === "Thrive"),
    ).toMatchObject({
      completedShifts: 1,
      confirmedTipCents: 0,
      missingTipCount: 1,
      tipGrossVarianceCents: 0,
      tipPlanningVarianceCents: 0,
    });

    await work.confirmTips(session.sessionUuid, 5_000);
    summary = await work.weekSummary("2026-08-09");
    expect(
      summary.sources.find(({ sourceName }) => sourceName === "Thrive"),
    ).toMatchObject({
      confirmedTipCents: 5_000,
      missingTipCount: 0,
      tipGrossVarianceCents: 2_000,
      tipPlanningVarianceCents: 1_600,
    });
    expect(summary.tipsEarnedCents).toBe(5_000);
    expect(summary.cashTipsHeldCents).toBe(5_000);
    await database.read((sqlite) => {
      expect(
        queryRows(
          sqlite,
          `SELECT amount_cents, account_id, income_type
           FROM deposits WHERE income_type = ?;`,
          [IncomeType.Tip],
        ),
      ).toEqual([
        { amount_cents: 5_000, account_id: 2, income_type: IncomeType.Tip },
      ]);
    });

    await transfers.save({
      sourceAccountId: 2,
      destinationAccountId: 1,
      amountCents: 5_000,
      transactionDate: "2026-08-09",
      transactionTime: null,
    });
    summary = await work.weekSummary("2026-08-09");
    expect(summary.cashTipsHeldCents).toBe(0);
    expect(summary.tipsDepositedCents).toBe(5_000);
    await database.read((sqlite) => {
      expect(
        queryRows(sqlite, "SELECT SUM(amount_cents) AS total FROM deposits;")[0]
          ?.total,
      ).toBe(5_000);
    });
  });

  it("calculates WPR hour variance at $9.60 planning value per hour", async () => {
    await work.saveWprSession({ workDate: "2026-08-08", hoursWorked: 12 });
    let summary = await work.weekSummary("2026-08-09", "2026-08-10");
    expect(
      summary.sources.find(({ sourceName }) => sourceName === "Wolf Pack Radio")
        ?.hoursPlanningVarianceCents,
    ).toBe(-2_880);

    ({ database } = await createTestDatabase());
    let now = 1_800_000_000;
    const sources = new SourceService(database, () => now++);
    expectations = new IncomeExpectationService(database, sources, () => now++);
    work = new WorkSessionService(
      database,
      sources,
      expectations,
      uuidSequence(),
      () => now++,
    );
    await expectations.ensureBaselineExpectations();
    await work.saveWprSession({ workDate: "2026-08-08", hoursWorked: 18 });
    summary = await work.weekSummary("2026-08-09", "2026-08-10");
    expect(
      summary.sources.find(({ sourceName }) => sourceName === "Wolf Pack Radio")
        ?.hoursPlanningVarianceCents,
    ).toBe(2_880);
  });

  it("values one missed standard Thrive shift at negative $108", async () => {
    for (const date of ["2026-08-10", "2026-08-11", "2026-08-12"]) {
      await work.saveThriveShift({
        workDate: date,
        hoursWorked: 7.5,
        tipsEarnedCents: 3_000,
      });
    }
    const summary = await work.weekSummary("2026-08-16", "2026-08-17");
    const thrive = summary.sources.find(
      ({ sourceName }) => sourceName === "Thrive",
    );
    expect(
      (thrive?.actualPlanningValueCents ?? 0) -
        (thrive?.expectedPlanningValueCents ?? 0),
    ).toBe(-10_800);
  });

  it("derives shift, hour, weekday, rolling, and below-minimum tip analytics", async () => {
    for (const [date, amount] of [
      ["2026-08-07", 2_000],
      ["2026-08-08", 3_000],
      ["2026-08-09", 5_000],
    ] as const) {
      await work.saveThriveShift({
        workDate: date,
        hoursWorked: 7.5,
        tipsEarnedCents: amount,
      });
    }
    expect(await tips.summary("2026-08-09")).toMatchObject({
      shiftCount: 3,
      totalTipsCents: 10_000,
      averageTipsPerShiftCents: 3_333,
      medianTipsPerShiftCents: 3_000,
      averageTipsPerHourCents: 444,
      minimumTipsCents: 2_000,
      maximumTipsCents: 5_000,
      belowMinimumPercent: 33.33333333333333,
      bestWeekday: "Sunday",
      lowestWeekday: "Friday",
      fourWeekAverageCents: 3_333,
      currentMonthAverageCents: 3_333,
    });
    const analytics = await tips.summary("2026-08-09");
    expect(analytics.byWeekday).toEqual([
      expect.objectContaining({ name: "Friday", shiftCount: 1 }),
      expect.objectContaining({ name: "Saturday", shiftCount: 1 }),
      expect.objectContaining({ name: "Sunday", shiftCount: 1 }),
    ]);
    expect(analytics.byMonth).toEqual([
      expect.objectContaining({
        name: "2026-08",
        shiftCount: 3,
        averageTipsPerShiftCents: 3_333,
      }),
    ]);
    expect(analytics.bySeason).toEqual([
      expect.objectContaining({ name: "summer", shiftCount: 3 }),
    ]);
  });
});
