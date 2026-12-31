import { DEFAULT_CURRENCY } from "../constants";
import type { FinanceDatabase } from "../database/database";
import { queryOne } from "../database/query";
import { isValidIsoDate, isValidTime } from "../dates";
import { requirePositiveCents } from "../money";
import {
  ClearingStatus,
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
import { DuplicateDetectionService } from "../validation/duplicate-detection-service";
import { LedgerEntryService } from "../database/ledger-entry-service";
import type { ExpenseCategoryService } from "./category-service";
import { cleanMerchantName, type MerchantService } from "./merchant-service";
import { receiptItemTotalCents } from "./receipt-item-pricing";

export { receiptItemTotalCents } from "./receipt-item-pricing";

export class DuplicateReceiptError extends Error {
  constructor() {
    super("This receipt is already in the ledger.");
    this.name = "DuplicateReceiptError";
  }
}

export interface ManualExpenseDuplicate {
  readonly entryUuid: string;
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
      requireEconomicExpenseCategory(category.normalizedName);
      const entryUuid = this.uuid();
      database.run(
        `INSERT INTO ledger_entries (
           entry_uuid, entry_type, transaction_date, transaction_time,
           amount_cents, currency, account_id, payment_method, expense_category_id,
           status, clearing_status, note, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          entryUuid,
          EntryType.Expense,
          input.transactionDate,
          input.transactionTime,
          input.amountCents,
          DEFAULT_CURRENCY,
          input.accountId ?? defaultExpenseAccount(input.paymentMethod),
          input.paymentMethod,
          category.id,
          EntryStatus.Normal,
          input.clearingStatus ?? defaultClearingStatus(input.paymentMethod),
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

  findPossibleManualDuplicates(
    input: ManualExpenseInput,
  ): Promise<readonly ManualExpenseDuplicate[]> {
    validateManualExpense(input);
    return new DuplicateDetectionService(this.database).findFor({
      accountId: input.accountId ?? defaultExpenseAccount(input.paymentMethod),
      merchant: null,
      transactionDate: input.transactionDate,
      transactionTime: input.transactionTime,
      amountCents: input.amountCents,
    });
  }

  async mergeManualDuplicate(
    entryUuid: string,
    input: ManualExpenseInput,
  ): Promise<SavedExpense> {
    validateManualExpense(input);
    const category = await this.database.read((database) => {
      const found = this.categories.requireById(database, input.categoryId);
      requireEconomicExpenseCategory(found.normalizedName);
      return found;
    });
    await new LedgerEntryService(this.database, this.nowSeconds).revise(
      entryUuid,
      {
        transactionDate: input.transactionDate,
        transactionTime: input.transactionTime,
        amountCents: input.amountCents,
        expenseCategoryId: category.id,
        accountId:
          input.accountId ?? defaultExpenseAccount(input.paymentMethod),
        clearingStatus:
          input.clearingStatus ?? defaultClearingStatus(input.paymentMethod),
        note: input.note ?? null,
      },
      "Merged possible duplicate after explicit user review",
    );
    return {
      entryUuid,
      amountCents: input.amountCents,
      category,
      paymentMethod: input.paymentMethod,
    };
  }

  async saveItemized(input: ItemizedExpenseInput): Promise<SavedExpense> {
    validateItemizedExpense(input);
    const subtotalCents = input.items.reduce(
      (sum, item) =>
        sum +
        receiptItemTotalCents(item.quantity ?? 1, resolvedUnitPrice(item)),
      0,
    );
    const purchaseTipCents = input.purchaseTipCents ?? null;
    const discountCents = input.discountCents ?? null;
    const amountCents =
      subtotalCents +
      input.taxCents +
      (purchaseTipCents ?? 0) -
      (discountCents ?? 0);
    requirePositiveCents(amountCents);
    const compactItems: readonly ReceiptItem[] = input.items.map((item) => {
      const quantity = item.quantity ?? 1;
      const unitPriceCents = resolvedUnitPrice(item);
      return [
        cleanItemName(item.name),
        quantity,
        unitPriceCents,
        receiptItemTotalCents(quantity, unitPriceCents),
      ];
    });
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
      requireEconomicExpenseCategory(category.normalizedName);
      const merchant = this.merchants.resolveInTransaction(
        database,
        reviewedMerchant,
      );
      if (
        fingerprint !== null &&
        queryOne(
          database,
          "SELECT id FROM ledger_entries WHERE entry_type = 0 AND fingerprint = ? AND voided_at IS NULL;",
          [fingerprint],
        ) !== null
      ) {
        throw new DuplicateReceiptError();
      }
      const entryUuid = this.uuid();
      const createdAt = this.nowSeconds();
      database.run(
        `INSERT INTO ledger_entries (
           entry_uuid, entry_type, transaction_date, transaction_time,
           amount_cents, currency, account_id, payment_method, expense_category_id,
           merchant, merchant_address, subtotal_cents, purchase_tax_cents,
           purchase_tip_cents, discount_cents, items_json, receipt_number,
           confidence, status, clearing_status, fingerprint,
           note, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          entryUuid,
          EntryType.Expense,
          input.transactionDate,
          input.transactionTime,
          amountCents,
          DEFAULT_CURRENCY,
          input.accountId ?? defaultExpenseAccount(input.paymentMethod),
          input.paymentMethod,
          category.id,
          merchant,
          scan?.parsed.merchantAddress ?? null,
          subtotalCents,
          input.taxCents,
          purchaseTipCents,
          discountCents,
          JSON.stringify(compactItems),
          scan?.parsed.receiptNumber ?? null,
          scan?.parsed.confidence ?? null,
          scan === undefined ? EntryStatus.Normal : EntryStatus.Corrected,
          input.clearingStatus ?? defaultClearingStatus(input.paymentMethod),
          fingerprint,
          input.note?.trim() || null,
          createdAt,
        ],
      );
      const ledgerEntry = queryOne(
        database,
        "SELECT id FROM ledger_entries WHERE entry_uuid = ?;",
        [entryUuid],
      );
      if (ledgerEntry === null)
        throw new Error("Saved receipt could not be read for item storage.");
      const ledgerEntryId = Number(ledgerEntry.id);
      for (const [position, item] of compactItems.entries()) {
        database.run(
          `INSERT INTO receipt_items (
            ledger_entry_id, position, description, normalized_description,
            quantity, unit_price_cents, total_cents, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            ledgerEntryId,
            position,
            item[0],
            normalizeItemDescription(item[0]),
            item[1],
            item[2],
            item[3],
            createdAt,
          ],
        );
      }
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
    const quantity = item.quantity ?? 1;
    if (!Number.isFinite(quantity) || quantity <= 0)
      throw new Error("Every item quantity must be greater than zero.");
    const unitPriceCents = resolvedUnitPrice(item);
    receiptItemTotalCents(quantity, unitPriceCents);
  }
  if (!Number.isSafeInteger(input.taxCents) || input.taxCents < 0)
    throw new Error("Tax is required and cannot be negative.");
  for (const [label, value] of [
    ["Purchase tip", input.purchaseTipCents],
    ["Discount", input.discountCents],
  ] as const) {
    if (
      value !== undefined &&
      value !== null &&
      (!Number.isSafeInteger(value) || value < 0)
    )
      throw new Error(`${label} must use nonnegative whole cents.`);
  }
  const subtotal = input.items.reduce(
    (sum, item) =>
      sum + receiptItemTotalCents(item.quantity ?? 1, resolvedUnitPrice(item)),
    0,
  );
  if (!Number.isSafeInteger(subtotal) || subtotal < 0)
    throw new Error("The item subtotal cannot be negative.");
  if (
    subtotal +
      input.taxCents +
      (input.purchaseTipCents ?? 0) -
      (input.discountCents ?? 0) <=
    0
  )
    throw new Error("The reviewed receipt total must be positive.");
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

function defaultExpenseAccount(paymentMethod: PaymentMethod): number {
  return paymentMethod === PaymentMethod.Credit ? 3 : 1;
}

function defaultClearingStatus(paymentMethod: PaymentMethod): ClearingStatus {
  return paymentMethod === PaymentMethod.Credit
    ? ClearingStatus.Pending
    : ClearingStatus.Posted;
}

function resolvedUnitPrice(
  item: ItemizedExpenseInput["items"][number],
): number {
  const quantity = item.quantity ?? 1;
  const value =
    item.unitPriceCents ??
    (Number.isSafeInteger(item.priceCents)
      ? Math.round(item.priceCents / quantity)
      : Number.NaN);
  if (!Number.isSafeInteger(value))
    throw new Error("Every item needs a unit price in whole cents.");
  return value;
}

function requireEconomicExpenseCategory(normalizedName: string): void {
  if (normalizedName === "credit card payment") {
    throw new Error(
      "Credit-card payments are transfers. Use Finance: Pay credit card.",
    );
  }
}

function cleanItemName(value: string): string {
  const clean = value.trim().replace(/\s+/gu, " ");
  if (clean.length === 0)
    throw new Error("Every item must have a name and price.");
  if (clean.length > 160)
    throw new Error("Item names must be 160 characters or fewer.");
  return clean;
}

export function normalizeItemDescription(value: string): string {
  return cleanItemName(value).normalize("NFKC").toLocaleLowerCase("en-US");
}

export function isPaymentMethod(value: number): value is PaymentMethod {
  const values: readonly number[] = [PaymentMethod.Debit, PaymentMethod.Credit];
  return values.includes(value);
}

export function paymentMethodLabel(method: PaymentMethod): string {
  return method === PaymentMethod.Debit ? "Debit" : "Credit";
}
