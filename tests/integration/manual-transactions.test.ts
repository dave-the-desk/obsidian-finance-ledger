import { beforeEach, describe, expect, it } from "vitest";
import type { FinanceDatabase } from "../../src/database/database";
import { queryRows } from "../../src/database/query";
import { ExpenseCategoryService } from "../../src/expense/category-service";
import {
  ExpenseService,
  validateItemizedExpense,
  validateManualExpense,
} from "../../src/expense/expense-service";
import { MerchantService } from "../../src/expense/merchant-service";
import {
  ClearingStatus,
  EntryStatus,
  EntryType,
  PaymentMethod,
} from "../../src/types";
import { createTestDatabase, uuidSequence } from "../helpers/database";

describe("manual and itemized expenses", () => {
  let database: FinanceDatabase;
  let categories: ExpenseCategoryService;
  let merchants: MerchantService;
  let expenses: ExpenseService;

  beforeEach(async () => {
    ({ database } = await createTestDatabase());
    let now = 1_700_000_000;
    categories = new ExpenseCategoryService(database, () => now++);
    merchants = new MerchantService(database);
    expenses = new ExpenseService(
      database,
      categories,
      merchants,
      uuidSequence(),
      () => now++,
    );
  });

  it("saves rent without a description or any receipt artifacts", async () => {
    const rent = (await categories.list()).find(({ name }) => name === "Rent");
    expect(rent).toBeDefined();
    if (rent === undefined) return;
    const saved = await expenses.saveManual({
      amountCents: 95_000,
      categoryId: rent.id,
      paymentMethod: PaymentMethod.Debit,
      transactionDate: "2026-08-01",
      transactionTime: null,
      note: "",
    });
    expect(saved.category.name).toBe("Rent");
    await database.read((sqlite) => {
      const row = queryRows(
        sqlite,
        `SELECT entry_type, income_type, source_id, amount_cents,
                payment_method, expense_category_name, merchant,
                merchant_address, subtotal_cents, purchase_tax_cents,
                purchase_tip_cents, discount_cents, items_json, receipt_number,
                confidence, status, raw_ocr, fingerprint, note
         FROM expenses;`,
      )[0];
      expect(row).toEqual({
        entry_type: EntryType.Expense,
        income_type: null,
        source_id: null,
        amount_cents: 95_000,
        payment_method: PaymentMethod.Debit,
        expense_category_name: "Rent",
        merchant: null,
        merchant_address: null,
        subtotal_cents: null,
        purchase_tax_cents: null,
        purchase_tip_cents: null,
        discount_cents: null,
        items_json: null,
        receipt_number: null,
        confidence: null,
        status: EntryStatus.Normal,
        raw_ocr: null,
        fingerprint: null,
        note: null,
      });
    });
  });

  it("rejects future credit-card payments as expenses", async () => {
    const category = (await categories.list()).find(
      ({ name }) => name === "Credit Card Payment",
    );
    expect(category).toBeDefined();
    if (category === undefined) return;
    await expect(
      expenses.saveManual({
        amountCents: 75_000,
        categoryId: category.id,
        paymentMethod: PaymentMethod.Debit,
        transactionDate: "2026-08-08",
        transactionTime: "12:00",
      }),
    ).rejects.toThrow("payments are transfers");
    expect(await categories.listEconomic()).not.toContainEqual(category);
  });

  it("offers lookalikes for review and merges into the existing audited row without adding another expense", async () => {
    const groceries = (await categories.list()).find(
      ({ name }) => name === "Groceries",
    );
    expect(groceries).toBeDefined();
    if (groceries === undefined) return;
    const original = await expenses.saveManual({
      amountCents: 4_219,
      categoryId: groceries.id,
      paymentMethod: PaymentMethod.Debit,
      transactionDate: "2026-08-09",
      transactionTime: "10:00",
      clearingStatus: ClearingStatus.Pending,
    });
    const posted = {
      amountCents: 4_219,
      categoryId: groceries.id,
      paymentMethod: PaymentMethod.Debit,
      transactionDate: "2026-08-09",
      transactionTime: "10:08",
      clearingStatus: ClearingStatus.Posted,
    } as const;
    await expect(
      expenses.findPossibleManualDuplicates(posted),
    ).resolves.toEqual([{ entryUuid: original.entryUuid }]);
    await expenses.mergeManualDuplicate(original.entryUuid, posted);
    await database.read((sqlite) => {
      expect(
        queryRows(sqlite, "SELECT * FROM economic_expenses;"),
      ).toHaveLength(1);
      expect(
        queryRows(
          sqlite,
          "SELECT clearing_status, transaction_time FROM ledger_entries;",
        ),
      ).toEqual([{ clearing_status: 2, transaction_time: "10:08" }]);
      expect(
        queryRows(sqlite, "SELECT reason FROM ledger_entry_revisions;")[0]
          ?.reason,
      ).toBe("Merged possible duplicate after explicit user review");
    });
  });

  it("creates and reuses arbitrary normalized categories", async () => {
    const first = await categories.getOrCreate("  Medical   Bills ");
    const second = await categories.getOrCreate("medical bills");
    expect(second.id).toBe(first.id);
    expect(first.name).toBe("Medical Bills");
    await expenses.saveManual({
      amountCents: 2_345,
      categoryId: first.id,
      paymentMethod: PaymentMethod.Credit,
      transactionDate: "2026-08-08",
      transactionTime: null,
      note: "Optional note",
    });
    await database.read((sqlite) => {
      expect(
        queryRows(
          sqlite,
          "SELECT expense_category_name, payment_method, note FROM expenses;",
        )[0],
      ).toEqual({
        expense_category_name: "Medical Bills",
        payment_method: PaymentMethod.Credit,
        note: "Optional note",
      });
    });
  });

  it("adds and reuses normalized merchant names from itemized purchases", async () => {
    const groceries = (await categories.list()).find(
      ({ name }) => name === "Groceries",
    );
    expect(groceries).toBeDefined();
    if (groceries === undefined) return;
    for (const merchantName of ["  Corner   Market ", "corner market"]) {
      await expenses.saveItemized({
        transactionDate: "2026-08-08",
        transactionTime: null,
        merchantName,
        items: [{ name: "Item", priceCents: 100 }],
        taxCents: 0,
        categoryId: groceries.id,
        paymentMethod: PaymentMethod.Debit,
      });
    }

    expect(await merchants.list()).toEqual([
      {
        name: "Corner Market",
        normalizedName: "corner market",
        lastUsedAt: 1_700_000_001,
      },
    ]);
    await database.read((sqlite) => {
      expect(
        queryRows(sqlite, "SELECT merchant FROM expenses ORDER BY id;").map(
          (row) => row.merchant,
        ),
      ).toEqual(["Corner Market", "Corner Market"]);
    });
  });

  it("computes itemized subtotal and total solely from rows plus required tax", async () => {
    const groceries = (await categories.list()).find(
      ({ name }) => name === "Groceries",
    );
    expect(groceries).toBeDefined();
    if (groceries === undefined) return;
    const saved = await expenses.saveItemized({
      transactionDate: "2026-08-08",
      transactionTime: null,
      merchantName: "Corner Market",
      items: [
        {
          name: "Milk",
          quantity: 2,
          unitPriceCents: 215,
          priceCents: 999,
        },
        { name: "Coupon", unitPriceCents: -100, priceCents: -100 },
        { name: "Bread", unitPriceCents: 300, priceCents: 300 },
      ],
      taxCents: 50,
      categoryId: groceries.id,
      paymentMethod: PaymentMethod.Credit,
      note: "",
    });
    expect(saved.amountCents).toBe(680);
    await database.read((sqlite) => {
      const row = queryRows(
        sqlite,
        `SELECT amount_cents, subtotal_cents, purchase_tax_cents,
                payment_method, items_json, note
         FROM expenses;`,
      )[0];
      expect(row).toMatchObject({
        amount_cents: 680,
        subtotal_cents: 630,
        purchase_tax_cents: 50,
        payment_method: PaymentMethod.Credit,
        note: null,
      });
      expect(JSON.parse(String(row?.items_json))).toEqual([
        ["Milk", 2, 215, 430],
        ["Coupon", 1, -100, -100],
        ["Bread", 1, 300, 300],
      ]);
    });
  });

  it("enforces required UI semantics while allowing optional time and notes", () => {
    expect(() =>
      validateManualExpense({
        amountCents: 0,
        categoryId: 1,
        paymentMethod: PaymentMethod.Debit,
        transactionDate: "2026-08-08",
        transactionTime: null,
      }),
    ).toThrow("positive");
    expect(() =>
      validateItemizedExpense({
        transactionDate: "",
        transactionTime: null,
        merchantName: null,
        items: [],
        taxCents: 0,
        categoryId: 1,
        paymentMethod: PaymentMethod.Debit,
      }),
    ).toThrow("date");
    expect(() =>
      validateItemizedExpense({
        transactionDate: "2026-08-08",
        transactionTime: null,
        merchantName: null,
        items: [],
        taxCents: 0,
        categoryId: 1,
        paymentMethod: PaymentMethod.Debit,
      }),
    ).toThrow("at least one");
    expect(() =>
      validateItemizedExpense({
        transactionDate: "2026-08-08",
        transactionTime: null,
        merchantName: null,
        items: [{ name: "", priceCents: 100 }],
        taxCents: 0,
        categoryId: 1,
        paymentMethod: PaymentMethod.Debit,
      }),
    ).toThrow("name");
    expect(() =>
      validateItemizedExpense({
        transactionDate: "2026-08-08",
        transactionTime: null,
        merchantName: null,
        items: [{ name: "Item", priceCents: 100 }],
        taxCents: -1,
        categoryId: 1,
        paymentMethod: PaymentMethod.Debit,
      }),
    ).toThrow("Tax");
  });
});
