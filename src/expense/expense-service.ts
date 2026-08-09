import { DEFAULT_CURRENCY } from "../constants";
import type { FinanceDatabase } from "../database/database";
import { queryOne } from "../database/query";
import { isValidIsoDate, isValidTime } from "../dates";
import { requirePositiveCents } from "../money";
import {
  EntryStatus,
  EntryType,
  PaymentMethod,
  type ItemizedExpenseInput,
  type ManualExpenseInput,
  type ReceiptItem,
  type SavedExpense,
} from "../types";
import { createUuid } from "../uuid";
import { receiptFingerprint } from "../validation/duplicate";
import type { ExpenseCategoryService } from "./category-service";
import { cleanMerchantName, type MerchantService } from "./merchant-service";

export class DuplicateReceiptError extends Error {
  constructor() {
    super("This receipt is already in the ledger.");
    this.name = "DuplicateReceiptError";
  }
}

export class ExpenseService {
  constructor(
    private readonly database: FinanceDatabase,
    private readonly categories: ExpenseCategoryService,
    private readonly merchants: MerchantService,
    private readonly uuid: () => string = createUuid,
    private readonly nowSeconds: () => number = () =>
      Math.floor(Date.now() / 1000),
  ) {}

  saveManual(input: ManualExpenseInput): Promise<SavedExpense> {
    validateManualExpense(input);
    return this.database.write((database) => {
      const category = this.categories.requireById(database, input.categoryId);
      const entryUuid = this.uuid();
      database.run(
        `INSERT INTO ledger_entries (
           entry_uuid, entry_type, transaction_date, transaction_time,
           amount_cents, currency, payment_method, expense_category_id,
           status, note, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          entryUuid,
          EntryType.Expense,
          input.transactionDate,
          input.transactionTime,
          input.amountCents,
          DEFAULT_CURRENCY,
          input.paymentMethod,
          category.id,
          EntryStatus.Normal,
          input.note?.trim() || null,
          this.nowSeconds(),
        ],
      );
      return {
        entryUuid,
        amountCents: input.amountCents,
        category,
        paymentMethod: input.paymentMethod,
      };
    });
  }

  async saveItemized(input: ItemizedExpenseInput): Promise<SavedExpense> {
    validateItemizedExpense(input);
    const subtotalCents = input.items.reduce(
      (sum, item) => sum + item.priceCents,
      0,
    );
    const amountCents = subtotalCents + input.taxCents;
    requirePositiveCents(amountCents);
    const compactItems: readonly ReceiptItem[] = input.items.map((item) => [
      cleanItemName(item.name),
      1,
      item.priceCents,
      item.priceCents,
    ]);
    const scan = input.scan;
    const reviewedMerchant =
      input.merchantName === null || input.merchantName.trim().length === 0
        ? null
        : cleanMerchantName(input.merchantName);
    const fingerprint =
      scan === undefined
        ? null
        : await receiptFingerprint({
            merchant: reviewedMerchant ?? "Unknown merchant",
            transactionDate: input.transactionDate,
            transactionTime: input.transactionTime,
            amountCents,
            receiptNumber: scan.parsed.receiptNumber,
          });

    return this.database.write((database) => {
      const category = this.categories.requireById(database, input.categoryId);
      const merchant = this.merchants.resolveInTransaction(
        database,
        reviewedMerchant,
      );
      if (
        fingerprint !== null &&
        queryOne(
          database,
          "SELECT id FROM ledger_entries WHERE entry_type = 0 AND fingerprint = ?;",
          [fingerprint],
        ) !== null
      ) {
        throw new DuplicateReceiptError();
      }
      const entryUuid = this.uuid();
      database.run(
        `INSERT INTO ledger_entries (
           entry_uuid, entry_type, transaction_date, transaction_time,
           amount_cents, currency, payment_method, expense_category_id,
           merchant, merchant_address, subtotal_cents, purchase_tax_cents,
           items_json, receipt_number, confidence, status, fingerprint,
           note, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          entryUuid,
          EntryType.Expense,
          input.transactionDate,
          input.transactionTime,
          amountCents,
          DEFAULT_CURRENCY,
          input.paymentMethod,
          category.id,
          merchant,
          scan?.parsed.merchantAddress ?? null,
          subtotalCents,
          input.taxCents,
          JSON.stringify(compactItems),
          scan?.parsed.receiptNumber ?? null,
          scan?.parsed.confidence ?? null,
          scan === undefined ? EntryStatus.Normal : EntryStatus.Corrected,
          fingerprint,
          input.note?.trim() || null,
          this.nowSeconds(),
        ],
      );
      return {
        entryUuid,
        amountCents,
        category,
        paymentMethod: input.paymentMethod,
      };
    });
  }
}

export function validateManualExpense(input: ManualExpenseInput): void {
  requirePositiveCents(input.amountCents);
  validateCommonExpense(
    input.transactionDate,
    input.transactionTime,
    input.categoryId,
    input.paymentMethod,
  );
}

export function validateItemizedExpense(input: ItemizedExpenseInput): void {
  validateCommonExpense(
    input.transactionDate,
    input.transactionTime,
    input.categoryId,
    input.paymentMethod,
  );
  if (input.items.length === 0)
    throw new Error("Add at least one item before saving.");
  for (const item of input.items) {
    cleanItemName(item.name);
    if (!Number.isSafeInteger(item.priceCents))
      throw new Error("Every item price must use whole cents.");
  }
  if (!Number.isSafeInteger(input.taxCents) || input.taxCents < 0)
    throw new Error("Tax is required and cannot be negative.");
  const subtotal = input.items.reduce((sum, item) => sum + item.priceCents, 0);
  if (!Number.isSafeInteger(subtotal) || subtotal < 0)
    throw new Error("The item subtotal cannot be negative.");
}

function validateCommonExpense(
  date: string,
  time: string | null,
  categoryId: number,
  paymentMethod: PaymentMethod,
): void {
  if (!isValidIsoDate(date)) throw new Error("Transaction date is required.");
  if (time !== null && !isValidTime(time))
    throw new Error("Transaction time is invalid.");
  if (!Number.isSafeInteger(categoryId) || categoryId < 1)
    throw new Error("Expense category is required.");
  if (!isPaymentMethod(paymentMethod))
    throw new Error("Choose Debit or Credit.");
}

function cleanItemName(value: string): string {
  const clean = value.trim().replace(/\s+/gu, " ");
  if (clean.length === 0)
    throw new Error("Every item must have a name and price.");
  if (clean.length > 160)
    throw new Error("Item names must be 160 characters or fewer.");
  return clean;
}

export function isPaymentMethod(value: number): value is PaymentMethod {
  const values: readonly number[] = [PaymentMethod.Debit, PaymentMethod.Credit];
  return values.includes(value);
}

export function paymentMethodLabel(method: PaymentMethod): string {
  return method === PaymentMethod.Debit ? "Debit" : "Credit";
}
