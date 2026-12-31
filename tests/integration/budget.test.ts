import { beforeEach, describe, expect, it } from "vitest";
import { AccountService } from "../../src/accounts/account-service";
import { TransferService } from "../../src/accounts/transfer-service";
import { BudgetMappingService } from "../../src/budget/budget-mapping-service";
import { BudgetService } from "../../src/budget/budget-service";
import type { FinanceDatabase } from "../../src/database/database";
import { LedgerEntryService } from "../../src/database/ledger-entry-service";
import { queryRows } from "../../src/database/query";
import { ExpenseCategoryService } from "../../src/expense/category-service";
import { ExpenseService } from "../../src/expense/expense-service";
import { MerchantService } from "../../src/expense/merchant-service";
import {
  BudgetBucketCode,
  BudgetCompleteness,
  ClearingStatus,
  PaymentMethod,
} from "../../src/types";
import { createTestDatabase, uuidSequence } from "../helpers/database";

describe("weekly budget engine", () => {
  let database: FinanceDatabase;
  let budgets: BudgetService;
  let mappings: BudgetMappingService;
  let categories: ExpenseCategoryService;
  let expenses: ExpenseService;
  let transfers: TransferService;
  let entries: LedgerEntryService;

  beforeEach(async () => {
    ({ database } = await createTestDatabase());
    let now = 1_700_000_000;
    const uuids = uuidSequence();
    budgets = new BudgetService(database, () => now++);
    mappings = new BudgetMappingService(database, () => now++);
    categories = new ExpenseCategoryService(database, () => now++);
    expenses = new ExpenseService(
      database,
      categories,
      new MerchantService(database),
      uuids,
      () => now++,
    );
    const accounts = new AccountService(database, () => now++);
    transfers = new TransferService(database, accounts, uuids, () => now++);
    entries = new LedgerEntryService(database, () => now++);
  });

  it("includes Monday/Sunday and pending spending while excluding fixed costs, transfers, and voids", async () => {
    const gas = await category("Gas");
    const food = await category("Groceries");
    const rent = await category("Rent");
    const coffee = await category("Coffee");
    await saveExpense(1_000, gas, "2026-08-03", ClearingStatus.Pending);
    await saveExpense(2_000, food, "2026-08-09", ClearingStatus.Posted);
    await saveExpense(5_000, rent, "2026-08-05", ClearingStatus.Posted);
    await saveExpense(300, coffee, "2026-08-06", ClearingStatus.Posted);
    const voided = await saveExpense(
      900,
      gas,
      "2026-08-07",
      ClearingStatus.Posted,
    );
    await entries.void(voided.entryUuid, "Duplicate pending notification");
    await transfers.payCreditCard({
      amountCents: 7_500,
      transactionDate: "2026-08-08",
      transactionTime: null,
    });

    const summary = await budgets.summary("2026-08-09");
    expect(summary).toMatchObject({
      weekStart: "2026-08-03",
      weekEnd: "2026-08-09",
      daysRemaining: 0,
      completeness: BudgetCompleteness.UnknownPretracking,
      baselineCapCents: 11_000,
      adjustedCapCents: 11_000,
      spentCents: 3_000,
      pendingCents: 1_000,
      remainingCents: 8_000,
      spendingVarianceCents: 8_000,
      unmappedExpenseCents: 300,
    });
    expect(summary.buckets).toEqual([
      expect.objectContaining({
        code: BudgetBucketCode.Gas,
        baselineCapCents: 1_500,
        minimumFloorCents: 1_000,
        spentCents: 1_000,
        pendingCents: 1_000,
        remainingCents: 500,
      }),
      expect.objectContaining({
        code: BudgetBucketCode.Food,
        baselineCapCents: 7_500,
        minimumFloorCents: 5_000,
        spentCents: 2_000,
        remainingCents: 5_500,
      }),
      expect.objectContaining({
        code: BudgetBucketCode.Miscellaneous,
        baselineCapCents: 2_000,
        minimumFloorCents: 0,
        spentCents: 0,
        remainingCents: 2_000,
      }),
    ]);
    await database.read((sqlite) => {
      expect(
        queryRows(
          sqlite,
          "SELECT budget_bucket, spent_cents, pending_cents FROM weekly_variable_spending ORDER BY budget_bucket;",
        ),
      ).toEqual([
        { budget_bucket: "FOOD", spent_cents: 2_000, pending_cents: 0 },
        { budget_bucket: "GAS", spent_cents: 1_000, pending_cents: 1_000 },
      ]);
    });
  });

  it("marks the August 3–9 week unknown, partial, then reconciled without treating unknown as zero", async () => {
    expect((await budgets.summary("2026-08-07")).completeness).toBe(
      BudgetCompleteness.UnknownPretracking,
    );
    await budgets.setPretrackingTotals({ gasCents: 500 });
    const partial = await budgets.summary("2026-08-07");
    expect(partial.completeness).toBe(BudgetCompleteness.PartialTracking);
    expect(partial.spentCents).toBe(500);

    await budgets.setPretrackingTotals({
      gasCents: 500,
      foodCents: 1_000,
      miscellaneousCents: 200,
    });
    const reconciled = await budgets.summary("2026-08-07");
    expect(reconciled.completeness).toBe(
      BudgetCompleteness.ReconciledPretracking,
    );
    expect(reconciled.spentCents).toBe(1_700);
    expect(reconciled.remainingCents).toBe(9_300);
  });

  it("never rolls an underspend into a later budget and preserves negative overspending", async () => {
    const food = await category("Groceries");
    await saveExpense(8_000, food, "2026-08-10", ClearingStatus.Posted);
    const under = await budgets.summary("2026-08-16");
    expect(under.baselineCapCents).toBe(11_000);
    expect(under.adjustedCapCents).toBe(11_000);
    expect(under.spendingVarianceCents).toBe(3_000);

    await saveExpense(13_500, food, "2026-08-17", ClearingStatus.Posted);
    const over = await budgets.summary("2026-08-23");
    expect(over.baselineCapCents).toBe(11_000);
    expect(over.adjustedCapCents).toBe(11_000);
    expect(over.spendingVarianceCents).toBe(-2_500);
    expect(over.remainingCents).toBe(-2_500);
    expect(
      over.buckets.find(({ code }) => code === BudgetBucketCode.Food)
        ?.remainingCents,
    ).toBe(-6_000);
  });

  it("uses database-backed effective caps, floors, and category mappings", async () => {
    const coffee = await category("Coffee");
    await mappings.setMapping(coffee, BudgetBucketCode.Food, "2026-08-10");
    await budgets.saveBucketConfig({
      code: BudgetBucketCode.Food,
      effectiveStart: "2026-08-10",
      normalCapCents: 7_000,
      minimumFloorCents: 4_500,
      recoveryPriority: 3,
    });
    await saveExpense(500, coffee, "2026-08-10", ClearingStatus.Posted);

    const first = await budgets.summary("2026-08-09");
    const second = await budgets.summary("2026-08-10");
    expect(first.baselineCapCents).toBe(11_000);
    expect(second.baselineCapCents).toBe(10_500);
    expect(second.unmappedExpenseCents).toBe(0);
    expect(
      second.buckets.find(({ code }) => code === BudgetBucketCode.Food),
    ).toMatchObject({
      baselineCapCents: 7_000,
      minimumFloorCents: 4_500,
      spentCents: 500,
    });
    expect(await mappings.list("2026-08-10")).toContainEqual({
      categoryId: coffee,
      categoryName: "Coffee",
      bucketCode: BudgetBucketCode.Food,
    });
  });

  async function category(name: string): Promise<number> {
    return (await categories.getOrCreate(name)).id;
  }

  function saveExpense(
    amountCents: number,
    categoryId: number,
    transactionDate: string,
    clearingStatus: ClearingStatus,
  ) {
    return expenses.saveManual({
      amountCents,
      categoryId,
      paymentMethod: PaymentMethod.Credit,
      clearingStatus,
      transactionDate,
      transactionTime: null,
    });
  }
});
