import { beforeEach, describe, expect, it } from "vitest";
import { AccountService } from "../../src/accounts/account-service";
import { TransferService } from "../../src/accounts/transfer-service";
import type { FinanceDatabase } from "../../src/database/database";
import { LedgerEntryService } from "../../src/database/ledger-entry-service";
import { queryRows } from "../../src/database/query";
import { DepositService } from "../../src/deposit/deposit-service";
import { ExpenseCategoryService } from "../../src/expense/category-service";
import { ExpenseService } from "../../src/expense/expense-service";
import { MerchantService } from "../../src/expense/merchant-service";
import { SourceService } from "../../src/sources/source-service";
import {
  ClearingStatus,
  EntryType,
  IncomeType,
  PaymentMethod,
} from "../../src/types";
import { createTestDatabase, uuidSequence } from "../helpers/database";

describe("accounts, transfers, clearing, revisions, and voids", () => {
  let database: FinanceDatabase;
  let accounts: AccountService;
  let transfers: TransferService;
  let expenses: ExpenseService;
  let categories: ExpenseCategoryService;
  let deposits: DepositService;
  let entries: LedgerEntryService;

  beforeEach(async () => {
    ({ database } = await createTestDatabase());
    let now = 1_700_000_000;
    const uuids = uuidSequence();
    accounts = new AccountService(database, () => now++);
    transfers = new TransferService(database, accounts, uuids, () => now++);
    categories = new ExpenseCategoryService(database, () => now++);
    expenses = new ExpenseService(
      database,
      categories,
      new MerchantService(database),
      uuids,
      () => now++,
    );
    const sources = new SourceService(database, () => now++);
    deposits = new DepositService(database, sources, uuids, () => now++);
    entries = new LedgerEntryService(database, () => now++);
  });

  it("records a card purchase and payment without double-counting spending", async () => {
    await accounts.setOpeningBalance(1, "2026-08-07", 100_000);
    await accounts.setOpeningBalance(3, "2026-08-07", 100_000);
    const groceries = await categories.getOrCreate("Groceries");
    await expenses.saveManual({
      amountCents: 7_500,
      categoryId: groceries.id,
      paymentMethod: PaymentMethod.Credit,
      transactionDate: "2026-08-08",
      transactionTime: null,
    });
    const payment = await transfers.payCreditCard({
      amountCents: 7_500,
      transactionDate: "2026-08-09",
      transactionTime: null,
    });

    await database.read((sqlite) => {
      expect(
        queryRows(
          sqlite,
          "SELECT entry_type FROM ledger_entries ORDER BY id;",
        ).map(({ entry_type }) => entry_type),
      ).toEqual([EntryType.Expense, EntryType.Transfer]);
      expect(
        queryRows(
          sqlite,
          "SELECT clearing_status FROM ledger_entries WHERE entry_type = 0;",
        )[0]?.clearing_status,
      ).toBe(ClearingStatus.Pending);
      expect(
        queryRows(
          sqlite,
          "SELECT SUM(amount_cents) AS total FROM economic_expenses;",
        )[0]?.total,
      ).toBe(7_500);
      expect(
        queryRows(
          sqlite,
          "SELECT SUM(amount_cents) AS total FROM debt_payments;",
        )[0]?.total,
      ).toBe(7_500);
      expect(
        queryRows(
          sqlite,
          "SELECT name, calculated_balance_cents FROM account_balances ORDER BY account_id;",
        ),
      ).toEqual([
        { name: "Capital One Checking", calculated_balance_cents: 92_500 },
        { name: "Cash / Undeposited Tips", calculated_balance_cents: 0 },
        { name: "Capital One Credit Card", calculated_balance_cents: 100_000 },
      ]);
    });
    expect(payment.sourceAccount.name).toBe("Capital One Checking");
    expect(payment.destinationAccount.name).toBe("Capital One Credit Card");
  });

  it("treats tips earned as income and their later cash deposit only as a transfer", async () => {
    await deposits.save({
      amountCents: 5_000,
      source: { kind: "new", name: "Thrive", incomeType: IncomeType.Tip },
      accountId: 2,
      transactionDate: "2026-08-08",
      transactionTime: "22:00",
    });
    await transfers.save({
      sourceAccountId: 2,
      destinationAccountId: 1,
      amountCents: 5_000,
      transactionDate: "2026-08-09",
      transactionTime: null,
    });
    await database.read((sqlite) => {
      expect(
        queryRows(sqlite, "SELECT SUM(amount_cents) AS total FROM deposits;")[0]
          ?.total,
      ).toBe(5_000);
      expect(
        queryRows(
          sqlite,
          "SELECT SUM(signed_amount_cents) AS net FROM ledger;",
        )[0]?.net,
      ).toBe(5_000);
    });
  });

  it("includes pending expenses, preserves edits, and excludes voided entries", async () => {
    const gas = await categories.getOrCreate("Gas");
    const saved = await expenses.saveManual({
      amountCents: 1_482,
      categoryId: gas.id,
      paymentMethod: PaymentMethod.Credit,
      clearingStatus: ClearingStatus.Pending,
      transactionDate: "2026-08-09",
      transactionTime: "11:30",
    });
    await database.read((sqlite) => {
      expect(
        queryRows(sqlite, "SELECT amount_cents FROM economic_expenses;"),
      ).toHaveLength(1);
    });
    await entries.revise(
      saved.entryUuid,
      { clearingStatus: ClearingStatus.Posted, amountCents: 1_500 },
      "Pending transaction posted at final amount",
    );
    await entries.void(saved.entryUuid, "Duplicate notification entry");
    await database.read((sqlite) => {
      expect(
        queryRows(sqlite, "SELECT * FROM economic_expenses;"),
      ).toHaveLength(0);
      const revisions = queryRows(
        sqlite,
        `SELECT revision_number, previous_values_json, reason
         FROM ledger_entry_revisions ORDER BY revision_number;`,
      );
      expect(revisions).toHaveLength(2);
      expect(
        JSON.parse(String(revisions[0]?.previous_values_json)),
      ).toMatchObject({
        amount_cents: 1_482,
        clearing_status: ClearingStatus.Pending,
      });
      expect(
        queryRows(sqlite, "SELECT void_reason FROM ledger_entries;")[0]
          ?.void_reason,
      ).toBe("Duplicate notification entry");
    });
  });

  it("edits normalized receipt items with a full audit snapshot and supports explicit voiding", async () => {
    const groceries = await categories.getOrCreate("Groceries");
    const saved = await expenses.saveItemized({
      transactionDate: "2026-08-09",
      transactionTime: "12:00",
      merchantName: "Corner Market",
      items: [
        {
          name: "Milk",
          quantity: 2,
          unitPriceCents: 500,
          priceCents: 1_000,
        },
      ],
      taxCents: 75,
      categoryId: groceries.id,
      paymentMethod: PaymentMethod.Debit,
    });
    expect(await entries.listEditable()).toEqual([
      expect.objectContaining({
        entryUuid: saved.entryUuid,
        displayName: "Corner Market",
        amountCents: 1_075,
        receiptItems: [
          expect.objectContaining({
            description: "Milk",
            quantity: 2,
            totalCents: 1_000,
          }),
        ],
      }),
    ]);

    await entries.reviseReceiptItems(
      saved.entryUuid,
      [
        {
          description: "Whole Milk",
          quantity: 2,
          unitPriceCents: 600,
          totalCents: 1_200,
        },
      ],
      { taxCents: 80, purchaseTipCents: null, discountCents: null },
      "Corrected receipt line and tax",
    );
    await database.read((sqlite) => {
      expect(
        queryRows(
          sqlite,
          `SELECT amount_cents, subtotal_cents, purchase_tax_cents, items_json
           FROM ledger_entries;`,
        )[0],
      ).toEqual({
        amount_cents: 1_280,
        subtotal_cents: 1_200,
        purchase_tax_cents: 80,
        items_json: '[["Whole Milk",2,600,1200]]',
      });
      expect(
        queryRows(
          sqlite,
          `SELECT description, normalized_description, quantity,
                  unit_price_cents, total_cents FROM receipt_items;`,
        ),
      ).toEqual([
        {
          description: "Whole Milk",
          normalized_description: "whole milk",
          quantity: 2,
          unit_price_cents: 600,
          total_cents: 1_200,
        },
      ]);
      const snapshot = JSON.parse(
        String(
          queryRows(
            sqlite,
            "SELECT previous_values_json FROM ledger_entry_revisions;",
          )[0]?.previous_values_json,
        ),
      ) as Record<string, unknown>;
      expect(snapshot).toMatchObject({
        amount_cents: 1_075,
        receipt_items: [
          {
            description: "Milk",
            normalized_description: "milk",
            quantity: 2,
            unit_price_cents: 500,
            total_cents: 1_000,
          },
        ],
      });
    });

    await entries.void(saved.entryUuid, "Entered the wrong receipt");
    await database.read((sqlite) => {
      expect(queryRows(sqlite, "SELECT * FROM economic_expenses;")).toEqual([]);
      expect(
        queryRows(
          sqlite,
          "SELECT revision_number, reason FROM ledger_entry_revisions ORDER BY revision_number;",
        ),
      ).toEqual([
        {
          revision_number: 1,
          reason: "Corrected receipt line and tax",
        },
        { revision_number: 2, reason: "Entered the wrong receipt" },
      ]);
    });
  });
});
