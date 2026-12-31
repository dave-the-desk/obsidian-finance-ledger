import { beforeEach, describe, expect, it } from "vitest";
import type { FinanceDatabase } from "../../src/database/database";
import { queryRows } from "../../src/database/query";
import { ExpenseCategoryService } from "../../src/expense/category-service";
import {
  DuplicateReceiptError,
  ExpenseService,
} from "../../src/expense/expense-service";
import { receiptExpenseDraft } from "../../src/expense/receipt-draft";
import { MerchantService } from "../../src/expense/merchant-service";
import { parseReceipt } from "../../src/receipt/receipt-parser";
import { EntryStatus, EntryType, PaymentMethod } from "../../src/types";
import { createTestDatabase, uuidSequence } from "../helpers/database";
import {
  COSTCO_WAREHOUSE_MOBILE_OCR,
  RECEIPT_FIXTURES,
  type ReceiptFixture,
} from "../fixtures/receipt-fixtures";

describe("reviewed receipt persistence and duplicate behavior", () => {
  let database: FinanceDatabase;
  let categories: ExpenseCategoryService;
  let expenses: ExpenseService;

  beforeEach(async () => {
    ({ database } = await createTestDatabase());
    categories = new ExpenseCategoryService(database, () => 1_700_000_000);
    const merchants = new MerchantService(database);
    expenses = new ExpenseService(
      database,
      categories,
      merchants,
      uuidSequence(),
      () => 1_700_000_000,
    );
  });

  it("persists every required receipt class only after reviewed input is supplied", async () => {
    for (const fixture of RECEIPT_FIXTURES) await saveFixture(fixture);
    await database.read((sqlite) => {
      const rows = queryRows(
        sqlite,
        `SELECT entry_type, income_type, source_id, amount_cents,
                purchase_tip_cents, discount_cents, items_json,
                payment_method, fingerprint, status, raw_ocr
         FROM expenses ORDER BY id;`,
      );
      expect(rows).toHaveLength(RECEIPT_FIXTURES.length);
      for (const [index, row] of rows.entries()) {
        expect(row.entry_type).toBe(EntryType.Expense);
        expect(row.income_type).toBeNull();
        expect(row.source_id).toBeNull();
        expect(row.amount_cents).toBe(RECEIPT_FIXTURES[index]?.expectedTotal);
        expect(row.purchase_tip_cents).toBe(
          RECEIPT_FIXTURES[index]?.expectedTip ?? null,
        );
        expect(row.discount_cents).toBe(
          RECEIPT_FIXTURES[index]?.expectedDiscount ?? null,
        );
        expect(typeof row.items_json).toBe("string");
        expect(row.payment_method).toBe(PaymentMethod.Debit);
        expect(row.fingerprint).toBeInstanceOf(Uint8Array);
        expect(row.status).toBe(EntryStatus.Corrected);
        expect(row.raw_ocr).toBeNull();
      }
    });
  });

  it("persists the real mobile OCR candidate using reviewed arithmetic", async () => {
    const parsed = parseReceipt(COSTCO_WAREHOUSE_MOBILE_OCR);
    const draft = receiptExpenseDraft(parsed);
    const category = await categories.getOrCreate(
      draft.suggestedCategoryName ?? "Groceries",
    );
    const result = await expenses.saveItemized({
      transactionDate: draft.transactionDate,
      transactionTime: draft.transactionTime,
      merchantName: draft.suggestedMerchantName,
      items: draft.items,
      taxCents: draft.taxCents,
      purchaseTipCents: draft.purchaseTipCents,
      discountCents: draft.discountCents,
      categoryId: category.id,
      paymentMethod: PaymentMethod.Debit,
      scan: { document: COSTCO_WAREHOUSE_MOBILE_OCR, parsed },
    });
    expect(result.amountCents).toBe(5606);
    await database.read((sqlite) => {
      expect(
        queryRows(
          sqlite,
          "SELECT merchant, amount_cents, status, raw_ocr FROM expenses;",
        )[0],
      ).toEqual({
        merchant: "Costco Wholesale",
        amount_cents: 5606,
        status: EntryStatus.Corrected,
        raw_ocr: null,
      });
    });
  });

  it("persists the reviewed merchant instead of the original OCR merchant", async () => {
    const fixture = RECEIPT_FIXTURES[0];
    expect(fixture).toBeDefined();
    if (fixture === undefined) return;
    const parsed = parseReceipt(fixture.document, new Date(2026, 7, 8));
    const draft = receiptExpenseDraft(parsed, new Date(2026, 7, 8));
    const category = await categories.getOrCreate("Groceries");
    await expenses.saveItemized({
      transactionDate: draft.transactionDate,
      transactionTime: draft.transactionTime,
      merchantName: "Corrected Merchant",
      items: draft.items,
      taxCents: draft.taxCents,
      purchaseTipCents: draft.purchaseTipCents,
      discountCents: draft.discountCents,
      categoryId: category.id,
      paymentMethod: PaymentMethod.Debit,
      scan: { document: fixture.document, parsed },
    });

    await database.read((sqlite) => {
      expect(
        queryRows(sqlite, "SELECT merchant FROM expenses;")[0]?.merchant,
      ).toBe("Corrected Merchant");
    });
  });

  it("turns uncertain OCR into an editable draft instead of auto-saving it", () => {
    const document = { text: "TOTAL 10.80", confidence: 50, lines: [] };
    const parsed = parseReceipt(document, new Date(2026, 7, 8));
    const draft = receiptExpenseDraft(parsed, new Date(2026, 7, 8));
    expect(parsed.status).toBe(EntryStatus.NeedsReview);
    expect(draft.transactionDate).toBe("2026-08-08");
    expect(draft.items).toEqual([
      {
        name: "Receipt purchase",
        quantity: 1,
        unitPriceCents: 1080,
        priceCents: 1080,
      },
    ]);
    expect(draft.taxCents).toBe(0);
    expect(draft.purchaseTipCents).toBeNull();
    expect(draft.discountCents).toBeNull();
  });

  it("rejects the same scanned receipt fingerprint", async () => {
    const grocery = RECEIPT_FIXTURES[0];
    expect(grocery).toBeDefined();
    if (grocery === undefined) return;
    await saveFixture(grocery);
    await expect(saveFixture(grocery)).rejects.toBeInstanceOf(
      DuplicateReceiptError,
    );
  });

  it("expands user-reviewed item rows through the items SQL view", async () => {
    const quantity = RECEIPT_FIXTURES.find(({ kind }) => kind === "quantity");
    expect(quantity).toBeDefined();
    if (quantity === undefined) return;
    await saveFixture(quantity);
    await database.read((sqlite) => {
      expect(
        queryRows(
          sqlite,
          "SELECT description, quantity, unit_price_cents, total_cents FROM items;",
        ).map((row) => [
          row.description,
          row.quantity,
          row.unit_price_cents,
          row.total_cents,
        ]),
      ).toEqual([
        ["MILK", 2, 250, 500],
        ["BREAD", 3, 200, 600],
      ]);
      expect(
        queryRows(
          sqlite,
          `SELECT normalized_description, merchant, expense_category_name
           FROM receipt_item_analytics ORDER BY position;`,
        ),
      ).toEqual([
        {
          normalized_description: "milk",
          merchant: "Family Grocery",
          expense_category_name: "Groceries",
        },
        {
          normalized_description: "bread",
          merchant: "Family Grocery",
          expense_category_name: "Groceries",
        },
      ]);
    });
  });

  it("computes signed cash flow from the final reviewed amount", async () => {
    const grocery = RECEIPT_FIXTURES[0];
    expect(grocery).toBeDefined();
    if (grocery === undefined) return;
    await saveFixture(grocery);
    await database.read((sqlite) => {
      const row = queryRows(
        sqlite,
        "SELECT amount_cents, signed_amount_cents FROM ledger;",
      )[0];
      expect(row?.amount_cents).toBe(1067);
      expect(row?.signed_amount_cents).toBe(-1067);
      expect(Number.isInteger(row?.amount_cents)).toBe(true);
    });
  });

  async function saveFixture(fixture: ReceiptFixture) {
    const parsed = parseReceipt(fixture.document, new Date(2026, 7, 8));
    const draft = receiptExpenseDraft(parsed, new Date(2026, 7, 8));
    const category = await categories.getOrCreate(
      draft.suggestedCategoryName ?? fixture.kind,
    );
    return expenses.saveItemized({
      transactionDate: draft.transactionDate,
      transactionTime: draft.transactionTime,
      merchantName: draft.suggestedMerchantName,
      items: draft.items,
      taxCents: draft.taxCents,
      purchaseTipCents: draft.purchaseTipCents,
      discountCents: draft.discountCents,
      categoryId: category.id,
      paymentMethod: PaymentMethod.Debit,
      scan: { document: fixture.document, parsed },
    });
  }
});
