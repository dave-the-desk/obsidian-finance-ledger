import { beforeEach, describe, expect, it } from "vitest";
import { AccountReconciliationService } from "../../src/accounts/account-reconciliation-service";
import { AccountService } from "../../src/accounts/account-service";
import { BudgetService } from "../../src/budget/budget-service";
import type { FinanceDatabase } from "../../src/database/database";
import { queryRows } from "../../src/database/query";
import { DepositService } from "../../src/deposit/deposit-service";
import { ExpenseCategoryService } from "../../src/expense/category-service";
import { ExpenseService } from "../../src/expense/expense-service";
import { MerchantService } from "../../src/expense/merchant-service";
import { SourceService } from "../../src/sources/source-service";
import { ClearingStatus, IncomeType, PaymentMethod } from "../../src/types";
import { createTestDatabase, uuidSequence } from "../helpers/database";

describe("account reconciliation and safe-to-pay guardrails", () => {
  let database: FinanceDatabase;
  let accounts: AccountService;
  let reconciliation: AccountReconciliationService;
  let expenses: ExpenseService;
  let deposits: DepositService;
  let groceriesId: number;

  beforeEach(async () => {
    ({ database } = await createTestDatabase());
    let now = 1_700_000_000;
    const uuids = uuidSequence();
    accounts = new AccountService(database, () => now++);
    const budgets = new BudgetService(database, () => now++);
    reconciliation = new AccountReconciliationService(
      database,
      budgets,
      () => now++,
    );
    const categories = new ExpenseCategoryService(database, () => now++);
    groceriesId = (await categories.getOrCreate("Groceries")).id;
    expenses = new ExpenseService(
      database,
      categories,
      new MerchantService(database),
      uuids,
      () => now++,
    );
    deposits = new DepositService(
      database,
      new SourceService(database, () => now++),
      uuids,
      () => now++,
    );
  });

  it("uses the opening balance only with post-baseline activity", async () => {
    await deposits.save({
      amountCents: 25_000,
      source: {
        kind: "new",
        name: "Historical employer",
        incomeType: IncomeType.Work,
      },
      accountId: 1,
      transactionDate: "2026-08-01",
      transactionTime: "12:00",
    });
    await saveDebitExpense(5_000, "2026-08-02", ClearingStatus.Posted);
    await accounts.setOpeningBalance(1, "2026-08-07", 50_000);
    await database.read((sqlite) => {
      expect(
        queryRows(
          sqlite,
          "SELECT calculated_balance_cents FROM account_balances WHERE account_id = 1;",
        )[0]?.calculated_balance_cents,
      ).toBe(50_000);
    });
  });

  it("records an exact -$20 difference without a fake transaction and allows only an explicit reviewed adjustment", async () => {
    await accounts.setOpeningBalance(1, "2026-08-07", 50_000);
    const result = await reconciliation.reconcile(
      1,
      "2026-08-07",
      48_000,
      "Bank app balance",
    );
    expect(result).toMatchObject({
      calculatedBalanceCents: 50_000,
      lastActualBalanceCents: 48_000,
      differenceCents: -2_000,
      state: "DIFFERENCE",
    });
    await database.read((sqlite) => {
      expect(queryRows(sqlite, "SELECT * FROM ledger_entries;")).toHaveLength(
        0,
      );
    });

    await reconciliation.createAdjustment(
      1,
      "2026-08-07",
      -2_000,
      "Reviewed bank fee omitted from incomplete historical ledger",
    );
    expect((await reconciliation.list())[0]).toMatchObject({
      calculatedBalanceCents: 48_000,
      differenceCents: 0,
      state: "MATCHED",
    });
    await database.read((sqlite) => {
      expect(queryRows(sqlite, "SELECT * FROM ledger_entries;")).toHaveLength(
        0,
      );
      expect(
        queryRows(
          sqlite,
          "SELECT effect_cents, reason FROM account_reconciliation_adjustments;",
        ),
      ).toEqual([
        {
          effect_cents: -2_000,
          reason: "Reviewed bank fee omitted from incomplete historical ledger",
        },
      ]);
    });
  });

  it("keeps a reconciliation current through later activity and computes conservative safe cash once", async () => {
    await accounts.setOpeningBalance(1, "2026-08-07", 100_000);
    await reconciliation.reconcile(1, "2026-08-07", 100_000);
    await saveDebitExpense(10_000, "2026-08-08", ClearingStatus.Pending);

    expect((await reconciliation.list())[0]).toMatchObject({
      calculatedBalanceCents: 90_000,
      derivedActualBalanceCents: 100_000,
      pendingEffectCents: -10_000,
      differenceCents: 0,
      state: "MATCHED",
    });
    const safe = await reconciliation.safeToPay("2026-08-09");
    expect(safe).toMatchObject({
      eligibleClearedLiquidCashCents: 100_000,
      protectedCushionTargetCents: 30_000,
      protectedCushionAvailableCents: 30_000,
      cushionProtected: true,
      pendingDebitOutflowsCents: 10_000,
      essentialSpendingReserveCents: 1_000,
      negativeReconciliationGuardCents: 0,
      safeToPayNowCents: 59_000,
      safeToPayReliable: true,
      remainingPlanTargetCents: 396_900,
    });
    await expect(reconciliation.stalePending("2026-08-12")).resolves.toEqual(
      [],
    );
    await expect(reconciliation.stalePending("2026-08-14")).resolves.toEqual([
      expect.objectContaining({
        transactionDate: "2026-08-08",
        amountCents: 10_000,
        daysPending: 6,
      }),
    ]);
  });

  function saveDebitExpense(
    amountCents: number,
    transactionDate: string,
    clearingStatus: ClearingStatus,
  ) {
    return expenses.saveManual({
      amountCents,
      categoryId: groceriesId,
      paymentMethod: PaymentMethod.Debit,
      accountId: 1,
      clearingStatus,
      transactionDate,
      transactionTime: null,
    });
  }
});
