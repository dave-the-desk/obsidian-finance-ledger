import { beforeEach, describe, expect, it } from "vitest";
import { AccountService } from "../../src/accounts/account-service";
import { TransferService } from "../../src/accounts/transfer-service";
import { FinanceAnalyticsService } from "../../src/analytics/finance-analytics-service";
import { RecentTransactionService } from "../../src/analytics/recent-transaction-service";
import type { FinanceDatabase } from "../../src/database/database";
import { queryRows } from "../../src/database/query";
import { DepositService } from "../../src/deposit/deposit-service";
import { ExpenseCategoryService } from "../../src/expense/category-service";
import { ExpenseService } from "../../src/expense/expense-service";
import { MerchantService } from "../../src/expense/merchant-service";
import { SourceService } from "../../src/sources/source-service";
import { ClearingStatus, IncomeType, PaymentMethod } from "../../src/types";
import { IncomeExpectationService } from "../../src/work/income-expectation-service";
import { WorkSessionService } from "../../src/work/work-session-service";
import { createTestDatabase, uuidSequence } from "../helpers/database";

describe("raw-record finance analytics", () => {
  let database: FinanceDatabase;
  let now: number;
  let uuids: () => string;
  let categories: ExpenseCategoryService;
  let expenses: ExpenseService;

  beforeEach(async () => {
    ({ database } = await createTestDatabase());
    now = 1_900_000_000;
    uuids = uuidSequence();
    categories = new ExpenseCategoryService(database, () => now++);
    expenses = new ExpenseService(
      database,
      categories,
      new MerchantService(database),
      uuids,
      () => now++,
    );
  });

  it("derives category, bucket, merchant, item, calendar, budget, and work metrics", async () => {
    const groceries = await categories.getOrCreate("Groceries");
    await expenses.saveItemized({
      transactionDate: "2026-08-07",
      transactionTime: "12:00",
      merchantName: "Safeway",
      items: [
        {
          name: "Old Fashioned Oats",
          quantity: 2,
          unitPriceCents: 500,
          priceCents: 1_000,
        },
      ],
      taxCents: 0,
      categoryId: groceries.id,
      paymentMethod: PaymentMethod.Debit,
    });
    await expenses.saveItemized({
      transactionDate: "2026-08-08",
      transactionTime: "13:00",
      merchantName: "Safeway",
      items: [
        {
          name: "Old Fashioned Oats",
          quantity: 1,
          unitPriceCents: 500,
          priceCents: 500,
        },
      ],
      taxCents: 0,
      categoryId: groceries.id,
      paymentMethod: PaymentMethod.Debit,
    });
    await expenses.saveItemized({
      transactionDate: "2026-08-09",
      transactionTime: "14:00",
      merchantName: "Costco",
      items: [{ name: "Bulk Rice", priceCents: 3_000 }],
      taxCents: 0,
      categoryId: groceries.id,
      paymentMethod: PaymentMethod.Debit,
    });

    const sources = new SourceService(database, () => now++);
    const expectations = new IncomeExpectationService(
      database,
      sources,
      () => now++,
    );
    const work = new WorkSessionService(
      database,
      sources,
      expectations,
      uuids,
      () => now++,
    );
    await work.saveThriveShift({
      workDate: "2026-08-08",
      hoursWorked: 2,
      tipsEarnedCents: 1_200,
    });
    await work.saveWprSession({ workDate: "2026-08-09", hoursWorked: 3 });

    const analytics = new FinanceAnalyticsService(database);
    const spending = await analytics.spending("2026-08");
    expect(spending.byCategory).toEqual([
      { name: "Groceries", amountCents: 4_500 },
    ]);
    expect(spending.byBudgetBucket).toEqual([
      { name: "FOOD", amountCents: 4_500 },
    ]);
    expect(spending.byWeek).toEqual([
      { name: "2026-08-03", amountCents: 4_500 },
    ]);
    expect(spending.byMonth).toEqual([{ name: "2026-08", amountCents: 4_500 }]);
    expect(spending.bySeason).toEqual([{ name: "summer", amountCents: 4_500 }]);
    expect(spending.averageTransactionCents).toBe(1_500);
    expect(
      spending.highestSpendMerchants.map(({ merchant }) => merchant),
    ).toEqual(["Costco", "Safeway"]);
    expect(
      spending.mostFrequentMerchants.map(({ merchant }) => merchant),
    ).toEqual(["Safeway", "Costco"]);
    expect(
      spending.topItems.find(
        ({ normalizedDescription }) =>
          normalizedDescription === "old fashioned oats",
      ),
    ).toMatchObject({
      exampleDescription: "Old Fashioned Oats",
      purchaseCount: 2,
      totalQuantity: 3,
      totalSpentCents: 1_500,
      averageLineTotalCents: 750,
      minimumUnitPriceCents: 500,
      maximumUnitPriceCents: 500,
    });
    expect(spending.budgetAdherence).toEqual({
      trackedWeekCount: 1,
      overBudgetWeekCount: 0,
      overBudgetPercent: 0,
      averageWeeklySurplusCents: 6_500,
      averageWeeklyDeficitCents: null,
    });

    const workAnalytics = await analytics.work("2026-08");
    expect(
      workAnalytics.find(({ sourceName }) => sourceName === "Thrive"),
    ).toMatchObject({
      sessionCount: 1,
      totalMinutes: 120,
      grossWageCents: 2_800,
      tipsCents: 1_200,
      combinedGrossCents: 4_000,
      grossPerHourCents: 1_400,
      tipsPerHourCents: 600,
      combinedPerHourCents: 2_000,
    });
    expect(
      workAnalytics.find(({ sourceName }) => sourceName === "Wolf Pack Radio"),
    ).toMatchObject({
      sessionCount: 1,
      totalMinutes: 180,
      grossWageCents: 3_600,
      tipsCents: 0,
      combinedPerHourCents: 1_200,
    });

    await database.read((sqlite) => {
      expect(
        queryRows(
          sqlite,
          "SELECT merchant, transaction_count, total_spent_cents FROM merchant_analytics ORDER BY merchant;",
        ),
      ).toEqual([
        {
          merchant: "Costco",
          transaction_count: 1,
          total_spent_cents: 3_000,
        },
        {
          merchant: "Safeway",
          transaction_count: 2,
          total_spent_cents: 1_500,
        },
      ]);
      expect(
        queryRows(
          sqlite,
          "SELECT normalized_description, purchase_count, total_quantity FROM receipt_item_summary WHERE normalized_description = 'old fashioned oats';",
        ),
      ).toEqual([
        {
          normalized_description: "old fashioned oats",
          purchase_count: 2,
          total_quantity: 3,
        },
      ]);
      expect(
        queryRows(
          sqlite,
          "SELECT income_source_name, total_minutes, combined_gross_cents FROM work_source_analytics WHERE session_count > 0 ORDER BY income_source_name;",
        ),
      ).toEqual([
        {
          income_source_name: "Thrive",
          total_minutes: 120,
          combined_gross_cents: 4_000,
        },
        {
          income_source_name: "Wolf Pack Radio",
          total_minutes: 180,
          combined_gross_cents: 3_600,
        },
      ]);
    });
  });

  it("filters recent expenses, income, transfers, pending entries, week, and month", async () => {
    const groceries = await categories.getOrCreate("Groceries");
    await expenses.saveManual({
      amountCents: 1_000,
      categoryId: groceries.id,
      paymentMethod: PaymentMethod.Debit,
      transactionDate: "2026-07-31",
      transactionTime: "10:00",
    });
    await expenses.saveManual({
      amountCents: 2_000,
      categoryId: groceries.id,
      paymentMethod: PaymentMethod.Debit,
      transactionDate: "2026-08-09",
      transactionTime: "10:00",
      clearingStatus: ClearingStatus.Pending,
    });
    const sources = new SourceService(database, () => now++);
    await new DepositService(database, sources, uuids, () => now++).save({
      amountCents: 5_000,
      source: {
        kind: "new",
        name: "Paycheck",
        incomeType: IncomeType.Work,
      },
      transactionDate: "2026-08-08",
      transactionTime: "09:00",
    });
    const accounts = new AccountService(database, () => now++);
    await new TransferService(database, accounts, uuids, () => now++).save({
      sourceAccountId: 1,
      destinationAccountId: 2,
      amountCents: 750,
      transactionDate: "2026-08-07",
      transactionTime: "08:00",
    });

    const recent = new RecentTransactionService(database);
    const today = new Date(2026, 7, 9, 12);
    expect(await recent.list(20, "ALL", today)).toHaveLength(4);
    expect(await recent.list(20, "EXPENSES", today)).toHaveLength(2);
    expect(await recent.list(20, "INCOME", today)).toMatchObject([
      { displayName: "Paycheck", type: "INCOME", amountCents: 5_000 },
    ]);
    expect(await recent.list(20, "TRANSFERS", today)).toMatchObject([
      {
        accountName: "Capital One Checking → Cash / Undeposited Tips",
        type: "TRANSFER",
        amountCents: 750,
      },
    ]);
    expect(await recent.list(20, "PENDING", today)).toMatchObject([
      {
        displayName: "Groceries",
        type: "EXPENSE",
        clearingStatus: ClearingStatus.Pending,
      },
    ]);
    expect(await recent.list(20, "THIS_WEEK", today)).toHaveLength(3);
    expect(await recent.list(20, "THIS_MONTH", today)).toHaveLength(3);
  });
});
