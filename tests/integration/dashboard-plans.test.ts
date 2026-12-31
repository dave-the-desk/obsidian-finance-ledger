import { beforeEach, describe, expect, it } from "vitest";
import { DashboardService } from "../../src/dashboard/dashboard-service";
import { AccountService } from "../../src/accounts/account-service";
import { TransferService } from "../../src/accounts/transfer-service";
import { FinancePlanService } from "../../src/dashboard/finance-plan-service";
import type { FinanceDatabase } from "../../src/database/database";
import { DepositService } from "../../src/deposit/deposit-service";
import { ExpenseCategoryService } from "../../src/expense/category-service";
import { ExpenseService } from "../../src/expense/expense-service";
import { MerchantService } from "../../src/expense/merchant-service";
import { SourceService } from "../../src/sources/source-service";
import { IncomeType, PaymentMethod } from "../../src/types";
import { createTestDatabase, uuidSequence } from "../helpers/database";

describe("expected profits and monthly credit-card payoff", () => {
  let database: FinanceDatabase;
  let dashboard: DashboardService;
  let plans: FinancePlanService;
  let deposits: DepositService;
  let expenses: ExpenseService;
  let categories: ExpenseCategoryService;
  let transfers: TransferService;

  beforeEach(async () => {
    ({ database } = await createTestDatabase());
    let now = 1_700_000_000;
    const uuids = uuidSequence();
    const sources = new SourceService(database, () => now++);
    categories = new ExpenseCategoryService(database, () => now++);
    const accounts = new AccountService(database, () => now++);
    transfers = new TransferService(database, accounts, uuids, () => now++);
    deposits = new DepositService(database, sources, uuids, () => now++);
    expenses = new ExpenseService(
      database,
      categories,
      new MerchantService(database),
      uuids,
      () => now++,
    );
    plans = new FinancePlanService(database, () => now++);
    dashboard = new DashboardService(database);
  });

  it("tracks debt, payoff progress, and cumulative available deposits by month", async () => {
    await deposit(200_000, "2026-07-10");
    await expense(95_000, "Rent", PaymentMethod.Debit, "2026-07-15");
    await payment(20_000, "2026-07-20");
    await deposit(100_000, "2026-08-08");
    await expense(30_000, "Groceries", PaymentMethod.Credit, "2026-08-08");
    await payment(20_000, "2026-08-09");
    await deposit(10_000, "2026-09-01");
    await plans.save({
      month: "2026-08",
      expectedRentCents: 100_000,
      initialCreditDebtCents: 100_000,
      payoffGoalCents: 50_000,
    });

    const summary = await dashboard.summary("2026-08", new Date(2026, 7, 15));
    expect(summary.expectedProfit).toEqual({
      month: "2026-08",
      netBeforeExpectedRentCents: 70_000,
      expectedRentCents: 100_000,
      expectedProfitCents: -30_000,
    });
    expect(summary.creditPayoff).toEqual([
      {
        month: "2026-07",
        initialDebtCents: 0,
        creditPurchasesCents: 0,
        debtAdjustmentCents: 0,
        currentDebtCents: 0,
        payoffGoalCents: 0,
        paidCents: 20_000,
        progressPercent: null,
        availableToPayCents: 10_000,
      },
      {
        month: "2026-08",
        initialDebtCents: 100_000,
        creditPurchasesCents: 30_000,
        debtAdjustmentCents: 0,
        currentDebtCents: 110_000,
        payoffGoalCents: 50_000,
        paidCents: 20_000,
        progressPercent: 40,
        availableToPayCents: -30_000,
      },
      {
        month: "2026-09",
        initialDebtCents: 0,
        creditPurchasesCents: 0,
        debtAdjustmentCents: 0,
        currentDebtCents: 0,
        payoffGoalCents: 0,
        paidCents: 0,
        progressPercent: null,
        availableToPayCents: -85_000,
      },
    ]);
  });

  it("supports debt correction without carrying debt into the next month", async () => {
    await expense(30_000, "Groceries", PaymentMethod.Credit, "2026-08-08");
    await payment(20_000, "2026-08-09");
    const plan = await plans.save({
      month: "2026-08",
      expectedRentCents: 95_000,
      initialCreditDebtCents: 100_000,
      payoffGoalCents: 50_000,
      correctedCurrentDebtCents: 90_000,
    });
    expect(plan.debtAdjustmentCents).toBe(-20_000);
    await plans.save({
      month: "2026-09",
      expectedRentCents: 95_000,
      initialCreditDebtCents: 0,
      payoffGoalCents: 0,
    });
    const summary = await dashboard.summary("2026-08", new Date(2026, 7, 15));
    expect(
      summary.creditPayoff.find(({ month }) => month === "2026-08")
        ?.currentDebtCents,
    ).toBe(90_000);
    expect(
      summary.creditPayoff.find(({ month }) => month === "2026-09")
        ?.currentDebtCents,
    ).toBe(0);
  });

  it("advances expected profits after a Rent expense near the month boundary", async () => {
    await deposit(100_000, "2026-08-01");
    await expense(95_000, "Rent", PaymentMethod.Debit, "2026-08-05");
    await plans.save({
      month: "2026-09",
      expectedRentCents: 97_500,
      initialCreditDebtCents: 0,
      payoffGoalCents: 0,
    });
    const summary = await dashboard.summary("2026-08", new Date(2026, 7, 15));
    expect(summary.expectedProfit).toEqual({
      month: "2026-09",
      netBeforeExpectedRentCents: 0,
      expectedRentCents: 97_500,
      expectedProfitCents: -97_500,
    });
  });

  it("uses the default rent and recognizes a prior-month-end Rent payment", async () => {
    const beforeRent = await dashboard.summary(
      "2026-08",
      new Date(2026, 7, 15),
    );
    expect(beforeRent.expectedProfit).toEqual({
      month: "2026-08",
      netBeforeExpectedRentCents: 0,
      expectedRentCents: 95_000,
      expectedProfitCents: -95_000,
    });

    await expense(95_000, "Rent", PaymentMethod.Debit, "2026-07-25");
    const afterRent = await dashboard.summary("2026-08", new Date(2026, 7, 15));
    expect(afterRent.expectedProfit).toEqual({
      month: "2026-09",
      netBeforeExpectedRentCents: 0,
      expectedRentCents: 95_000,
      expectedProfitCents: -95_000,
    });
  });

  async function deposit(amountCents: number, transactionDate: string) {
    return deposits.save({
      amountCents,
      source: {
        kind: "new",
        name: "Employer",
        incomeType: IncomeType.Work,
      },
      transactionDate,
      transactionTime: "12:00",
    });
  }

  async function expense(
    amountCents: number,
    categoryName: string,
    paymentMethod: PaymentMethod,
    transactionDate: string,
  ) {
    const category = await categories.getOrCreate(categoryName);
    return expenses.saveManual({
      amountCents,
      categoryId: category.id,
      paymentMethod,
      transactionDate,
      transactionTime: null,
    });
  }

  async function payment(amountCents: number, transactionDate: string) {
    return transfers.payCreditCard({
      amountCents,
      transactionDate,
      transactionTime: null,
    });
  }
});
