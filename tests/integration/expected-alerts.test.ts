import { beforeEach, describe, expect, it } from "vitest";
import { FinanceAlertService } from "../../src/alerts/finance-alert-service";
import type { FinanceDatabase } from "../../src/database/database";
import { LedgerEntryService } from "../../src/database/ledger-entry-service";
import { DepositService } from "../../src/deposit/deposit-service";
import { ExpenseCategoryService } from "../../src/expense/category-service";
import { ExpenseService } from "../../src/expense/expense-service";
import { MerchantService } from "../../src/expense/merchant-service";
import { ExpectedEventService } from "../../src/obligations/expected-event-service";
import { SourceService } from "../../src/sources/source-service";
import { ClearingStatus, IncomeType, PaymentMethod } from "../../src/types";
import { DuplicateDetectionService } from "../../src/validation/duplicate-detection-service";
import { IncomeExpectationService } from "../../src/work/income-expectation-service";
import { WorkSessionService } from "../../src/work/work-session-service";
import { WorkScheduleService } from "../../src/work/work-schedule-service";
import { createTestDatabase, uuidSequence } from "../helpers/database";

describe("expected events, duplicates, canceled charges, and centralized alerts", () => {
  let database: FinanceDatabase;
  let events: ExpectedEventService;
  let expenses: ExpenseService;
  let deposits: DepositService;
  let work: WorkSessionService;
  let alerts: FinanceAlertService;
  let schedules: WorkScheduleService;
  let sources: SourceService;
  let groceriesId: number;

  beforeEach(async () => {
    ({ database } = await createTestDatabase());
    let now = 1_700_000_000;
    const uuids = uuidSequence();
    sources = new SourceService(database, () => now++);
    const expectations = new IncomeExpectationService(
      database,
      sources,
      () => now++,
    );
    await expectations.ensureBaselineExpectations();
    work = new WorkSessionService(
      database,
      sources,
      expectations,
      uuids,
      () => now++,
    );
    events = new ExpectedEventService(database, () => now++);
    const categories = new ExpenseCategoryService(database, () => now++);
    groceriesId = (await categories.getOrCreate("Groceries")).id;
    expenses = new ExpenseService(
      database,
      categories,
      new MerchantService(database),
      uuids,
      () => now++,
    );
    deposits = new DepositService(database, sources, uuids, () => now++);
    alerts = new FinanceAlertService(database);
    schedules = new WorkScheduleService(database, sources, () => now++);
  });

  it("keeps undated planning assumptions unconfigured, then detects and matches a configured obligation", async () => {
    const obligations = await events.obligations();
    expect(
      obligations.map(({ name, expectedAmountCents }) => [
        name,
        expectedAmountCents,
      ]),
    ).toEqual([
      ["Rent / utilities", 95_000],
      ["Therapy", 3_000],
      ["Psychiatry", 3_000],
      ["Medication", 2_000],
    ]);
    expect(
      (await events.obligationStatuses("2026-08-18")).every(
        ({ state }) => state === "UNCONFIGURED",
      ),
    ).toBe(true);
    const therapy = obligations.find(({ name }) => name === "Therapy");
    expect(therapy).toBeDefined();
    if (therapy === undefined) return;
    await events.saveObligation({
      id: therapy.id,
      name: therapy.name,
      cadence: "BIWEEKLY",
      anchorDate: "2026-08-01",
      expectedAmountCents: 3_000,
      amountToleranceCents: 100,
      windowBeforeDays: 1,
      windowAfterDays: 2,
      accountId: null,
      expenseCategoryId: null,
      merchantPattern: null,
    });
    expect(
      (await events.obligationStatuses("2026-08-18")).find(
        ({ obligation }) => obligation.id === therapy.id,
      ),
    ).toMatchObject({
      expectedDate: "2026-08-15",
      windowStart: "2026-08-14",
      windowEnd: "2026-08-17",
      state: "MISSING",
    });
    await saveManual(3_000, "2026-08-16", "10:00");
    expect(
      (await events.obligationStatuses("2026-08-18")).find(
        ({ obligation }) => obligation.id === therapy.id,
      ),
    ).toMatchObject({ matchedAmountCents: 3_000, state: "RECEIVED" });
  });

  it("tracks received and remaining assistance without treating an expectation as cash", async () => {
    const assistance = (await events.incomeEvents())[0];
    expect(assistance).toBeDefined();
    if (assistance === undefined) return;
    await events.saveIncomeEvent({
      id: assistance.id,
      name: assistance.name,
      sourceName: assistance.sourceName,
      incomeType: IncomeType.Gift,
      expectedAmountCents: 150_000,
      amountToleranceCents: 0,
      windowStart: "2026-08-07",
      windowEnd: "2026-08-10",
      oneTime: true,
      planAllocation: "PAYOFF",
    });
    expect((await events.incomeStatuses("2026-08-11"))[0]).toMatchObject({
      receivedAmountCents: 0,
      remainingAmountCents: 150_000,
      state: "MISSING",
    });
    const received = await deposits.save({
      amountCents: 60_000,
      source: {
        kind: "new",
        name: "Mom Help",
        incomeType: IncomeType.Gift,
      },
      transactionDate: "2026-08-09",
      transactionTime: "12:00",
      clearingStatus: ClearingStatus.Pending,
    });
    expect((await events.incomeStatuses("2026-08-11"))[0]).toMatchObject({
      receivedAmountCents: 0,
      remainingAmountCents: 150_000,
      state: "MISSING",
    });
    await new LedgerEntryService(database).revise(
      received.entryUuid,
      { clearingStatus: ClearingStatus.Posted },
      "Expected assistance cleared",
    );
    expect((await events.incomeStatuses("2026-08-11"))[0]).toMatchObject({
      receivedAmountCents: 60_000,
      remainingAmountCents: 90_000,
      state: "MISSING",
    });
  });

  it("warns rather than rejecting legitimate lookalikes and centralizes ranked actionable alerts", async () => {
    await saveManual(4_219, "2026-08-18", "10:00");
    await saveManual(4_219, "2026-08-18", "10:12");
    const duplicates = await new DuplicateDetectionService(database).findAll();
    expect(duplicates).toEqual([
      expect.objectContaining({
        transactionDate: "2026-08-18",
        amountCents: 4_219,
      }),
    ]);
    await expenses.saveItemized({
      transactionDate: "2026-08-18",
      transactionTime: "11:00",
      merchantName: "Peacock",
      items: [{ name: "Subscription", priceCents: 5_000 }],
      taxCents: 0,
      categoryId: groceriesId,
      paymentMethod: PaymentMethod.Credit,
    });
    for (const date of ["2026-06-18", "2026-07-18", "2026-08-18"]) {
      await expenses.saveItemized({
        transactionDate: date,
        transactionTime: "08:00",
        merchantName: "Mystery Stream",
        items: [{ name: "Monthly charge", priceCents: 999 }],
        taxCents: 0,
        categoryId: groceriesId,
        paymentMethod: PaymentMethod.Credit,
      });
    }
    await expenses.saveManual({
      amountCents: 20_000,
      categoryId: groceriesId,
      paymentMethod: PaymentMethod.Debit,
      clearingStatus: ClearingStatus.Pending,
      transactionDate: "2026-08-10",
      transactionTime: "09:00",
    });
    await work.saveThriveShift({
      workDate: "2026-08-18",
      hoursWorked: 7.5,
      tipsEarnedCents: null,
    });
    const thrive = (await sources.list(false, IncomeType.Work)).find(
      ({ name }) => name === "Thrive",
    );
    expect(thrive).toBeDefined();
    if (thrive === undefined) return;
    await schedules.save({
      incomeSourceId: thrive.id,
      weekday: 1,
      expectedMinutes: 450,
      effectiveStart: "2026-08-07",
    });

    const values = await alerts.alerts("2026-08-18");
    const codes = new Set(values.map(({ code }) => code));
    expect(codes.has("POSSIBLE_DUPLICATE")).toBe(true);
    expect(codes.has("CANCELED_SUBSCRIPTION_REAPPEARED")).toBe(true);
    expect(codes.has("UNEXPECTED_RECURRING_CHARGE")).toBe(true);
    expect(codes.has("STALE_PENDING_TRANSACTION")).toBe(true);
    expect(codes.has("TIP_AMOUNT_MISSING")).toBe(true);
    expect(codes.has("SCHEDULED_WORK_MISSING")).toBe(true);
    expect(codes.has("WEEKLY_BUDGET_EXCEEDED")).toBe(true);
    expect(codes.has("PAYMENT_MILESTONE_OVERDUE")).toBe(true);
    expect(values[0]?.severity).toBe("CRITICAL");
  });

  function saveManual(
    amountCents: number,
    transactionDate: string,
    transactionTime: string,
  ) {
    return expenses.saveManual({
      amountCents,
      categoryId: groceriesId,
      paymentMethod: PaymentMethod.Debit,
      clearingStatus: ClearingStatus.Posted,
      transactionDate,
      transactionTime,
    });
  }
});
