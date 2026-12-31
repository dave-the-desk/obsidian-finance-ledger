import type { SqlValue } from "sql.js";
import type { FinanceDatabase } from "./database";
import {
  nullableNumber,
  nullableString,
  queryOne,
  queryRows,
  requireNumber,
  requireString,
  type SqlRow,
} from "./query";
import { isValidIsoDate, isValidTime } from "../dates";
import { requirePositiveCents } from "../money";
import type { LedgerEntryRevisionInput } from "../types";
import { isClearingStatus } from "../accounts/transfer-service";
import { normalizeItemDescription } from "../expense/expense-service";
import { receiptItemTotalCents } from "../expense/receipt-item-pricing";
import { EntryStatus, EntryType, type ClearingStatus } from "../types";

export interface EditableReceiptItem {
  readonly position: number;
  readonly description: string;
  readonly quantity: number;
  readonly unitPriceCents: number | null;
  readonly totalCents: number;
}

export interface EditableLedgerEntry {
  readonly entryUuid: string;
  readonly entryType: EntryType;
  readonly transactionDate: string;
  readonly transactionTime: string | null;
  readonly amountCents: number;
  readonly merchant: string | null;
  readonly expenseCategoryId: number | null;
  readonly categoryName: string | null;
  readonly accountName: string;
  readonly clearingStatus: ClearingStatus;
  readonly note: string | null;
  readonly purchaseTaxCents: number | null;
  readonly purchaseTipCents: number | null;
  readonly discountCents: number | null;
  readonly receiptItems: readonly EditableReceiptItem[];
  readonly displayName: string;
}

export interface ReceiptItemRevisionInput {
  readonly description: string;
  readonly quantity: number;
  readonly unitPriceCents: number | null;
  readonly totalCents: number;
}

export interface ReceiptComponentRevisionInput {
  readonly taxCents: number;
  readonly purchaseTipCents: number | null;
  readonly discountCents: number | null;
}

const EDITABLE_COLUMNS = {
  transactionDate: "transaction_date",
  transactionTime: "transaction_time",
  amountCents: "amount_cents",
  merchant: "merchant",
  expenseCategoryId: "expense_category_id",
  accountId: "account_id",
  clearingStatus: "clearing_status",
  note: "note",
} as const;

export class LedgerEntryService {
  constructor(
    private readonly database: FinanceDatabase,
    private readonly nowSeconds: () => number = () =>
      Math.floor(Date.now() / 1000),
  ) {}

  listEditable(limit = 100): Promise<readonly EditableLedgerEntry[]> {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200)
      return Promise.reject(new Error("Transaction-editor limit is invalid."));
    return this.database.read((database) =>
      queryRows(
        database,
        `SELECT e.*, c.name AS category_name, s.name AS source_name,
          COALESCE(a.name, source_account.name || ' → ' || destination_account.name,
            'Unknown account') AS account_name
         FROM ledger_entries e
         LEFT JOIN expense_categories c ON c.id = e.expense_category_id
         LEFT JOIN income_sources s ON s.id = e.source_id
         LEFT JOIN accounts a ON a.id = e.account_id
         LEFT JOIN accounts source_account ON source_account.id = e.source_account_id
         LEFT JOIN accounts destination_account ON destination_account.id = e.destination_account_id
         WHERE e.voided_at IS NULL
         ORDER BY e.transaction_date DESC, COALESCE(e.transaction_time, '99:99') DESC,
                  e.created_at DESC LIMIT ?;`,
        [limit],
      ).map((row) => editableEntry(database, row)),
    );
  }

  revise(
    entryUuid: string,
    changes: LedgerEntryRevisionInput,
    reason: string,
  ): Promise<number> {
    const cleanReason = requireReason(reason);
    validateChanges(changes);
    return this.database.write((database) => {
      const previous = requireEntry(database, entryUuid);
      if (previous.voided_at !== null)
        throw new Error("A voided transaction cannot be edited.");
      const assignments: string[] = [];
      const values: SqlValue[] = [];
      for (const [key, column] of Object.entries(EDITABLE_COLUMNS)) {
        if (!Object.prototype.hasOwnProperty.call(changes, key)) continue;
        assignments.push(`${column} = ?`);
        values.push(changes[key as keyof LedgerEntryRevisionInput] ?? null);
      }
      if (assignments.length === 0)
        throw new Error("Choose at least one transaction field to change.");
      const now = this.nowSeconds();
      const revision = nextRevision(database, requireNumber(previous, "id"));
      database.run(
        `INSERT INTO ledger_entry_revisions (
          ledger_entry_id, revision_number, previous_values_json, changed_at, reason
        ) VALUES (?, ?, ?, ?, ?);`,
        [
          requireNumber(previous, "id"),
          revision,
          JSON.stringify(auditSnapshot(database, previous)),
          now,
          cleanReason,
        ],
      );
      database.run(
        `UPDATE ledger_entries SET ${assignments.join(", ")}, updated_at = ?
         WHERE entry_uuid = ?;`,
        [...values, now, entryUuid],
      );
      return revision;
    });
  }

  reviseReceiptItems(
    entryUuid: string,
    items: readonly ReceiptItemRevisionInput[],
    components: ReceiptComponentRevisionInput,
    reason: string,
  ): Promise<number> {
    const cleanReason = requireReason(reason);
    validateReceiptItems(items, components);
    return this.database.write((database) => {
      const previous = requireEntry(database, entryUuid);
      if (previous.voided_at !== null)
        throw new Error("A voided transaction cannot be edited.");
      if (requireNumber(previous, "entry_type") !== Number(EntryType.Expense))
        throw new Error("Only expenses may have receipt items.");
      const priorItems = queryRows(
        database,
        "SELECT id FROM receipt_items WHERE ledger_entry_id = ?;",
        [requireNumber(previous, "id")],
      );
      if (priorItems.length === 0)
        throw new Error("This expense does not have itemized receipt data.");
      const subtotal = items.reduce(
        (total, item) =>
          total +
          receiptItemTotalCents(
            item.quantity,
            requireReceiptUnitPrice(item.unitPriceCents),
          ),
        0,
      );
      const amount =
        subtotal +
        components.taxCents +
        (components.purchaseTipCents ?? 0) -
        (components.discountCents ?? 0);
      requirePositiveCents(amount);
      const entryId = requireNumber(previous, "id");
      const revision = nextRevision(database, entryId);
      const now = this.nowSeconds();
      database.run(
        `INSERT INTO ledger_entry_revisions (
          ledger_entry_id, revision_number, previous_values_json,
          changed_at, reason
        ) VALUES (?, ?, ?, ?, ?);`,
        [
          entryId,
          revision,
          JSON.stringify(auditSnapshot(database, previous)),
          now,
          cleanReason,
        ],
      );
      database.run("DELETE FROM receipt_items WHERE ledger_entry_id = ?;", [
        entryId,
      ]);
      for (const [position, item] of items.entries()) {
        const description = cleanItemDescription(item.description);
        const unitPriceCents = requireReceiptUnitPrice(item.unitPriceCents);
        const totalCents = receiptItemTotalCents(item.quantity, unitPriceCents);
        database.run(
          `INSERT INTO receipt_items (
            ledger_entry_id, position, description, normalized_description,
            quantity, unit_price_cents, total_cents, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
          [
            entryId,
            position,
            description,
            normalizeItemDescription(description),
            item.quantity,
            unitPriceCents,
            totalCents,
            now,
          ],
        );
      }
      database.run(
        `UPDATE ledger_entries SET subtotal_cents = ?, purchase_tax_cents = ?,
          purchase_tip_cents = ?, discount_cents = ?, amount_cents = ?,
          items_json = ?, status = ?, updated_at = ?
         WHERE id = ?;`,
        [
          subtotal,
          components.taxCents,
          components.purchaseTipCents,
          components.discountCents,
          amount,
          JSON.stringify(
            items.map((item) => [
              cleanItemDescription(item.description),
              item.quantity,
              requireReceiptUnitPrice(item.unitPriceCents),
              receiptItemTotalCents(
                item.quantity,
                requireReceiptUnitPrice(item.unitPriceCents),
              ),
            ]),
          ),
          EntryStatus.Corrected,
          now,
          entryId,
        ],
      );
      return revision;
    });
  }

  void(entryUuid: string, reason: string): Promise<number> {
    const cleanReason = requireReason(reason);
    return this.database.write((database) => {
      const previous = requireEntry(database, entryUuid);
      if (previous.voided_at !== null)
        throw new Error("Transaction is already voided.");
      const entryId = requireNumber(previous, "id");
      const revision = nextRevision(database, entryId);
      const now = this.nowSeconds();
      database.run(
        `INSERT INTO ledger_entry_revisions (
          ledger_entry_id, revision_number, previous_values_json, changed_at, reason
        ) VALUES (?, ?, ?, ?, ?);`,
        [
          entryId,
          revision,
          JSON.stringify(auditSnapshot(database, previous)),
          now,
          cleanReason,
        ],
      );
      database.run(
        `UPDATE ledger_entries
         SET voided_at = ?, void_reason = ?, updated_at = ?
         WHERE entry_uuid = ?;`,
        [now, cleanReason, now, entryUuid],
      );
      return revision;
    });
  }
}

function editableEntry(
  database: Parameters<typeof queryOne>[0],
  row: SqlRow,
): EditableLedgerEntry {
  const entryId = requireNumber(row, "id");
  const entryType = requireNumber(row, "entry_type");
  const merchant = nullableString(row, "merchant");
  const source = nullableString(row, "source_name");
  const category = nullableString(row, "category_name");
  return {
    entryUuid: requireString(row, "entry_uuid"),
    entryType,
    transactionDate: requireString(row, "transaction_date"),
    transactionTime: nullableString(row, "transaction_time"),
    amountCents: requireNumber(row, "amount_cents"),
    merchant,
    expenseCategoryId: nullableNumber(row, "expense_category_id"),
    categoryName: category,
    accountName: requireString(row, "account_name"),
    clearingStatus: requireNumber(row, "clearing_status"),
    note: nullableString(row, "note"),
    purchaseTaxCents: nullableNumber(row, "purchase_tax_cents"),
    purchaseTipCents: nullableNumber(row, "purchase_tip_cents"),
    discountCents: nullableNumber(row, "discount_cents"),
    receiptItems: queryRows(
      database,
      `SELECT position, description, quantity, unit_price_cents, total_cents
       FROM receipt_items WHERE ledger_entry_id = ? ORDER BY position;`,
      [entryId],
    ).map((item) => ({
      position: requireNumber(item, "position"),
      description: requireString(item, "description"),
      quantity: requireNumber(item, "quantity"),
      unitPriceCents: nullableNumber(item, "unit_price_cents"),
      totalCents: requireNumber(item, "total_cents"),
    })),
    displayName:
      merchant ??
      source ??
      category ??
      (entryType === Number(EntryType.Transfer) ? "Transfer" : "Transaction"),
  };
}

function requireEntry(
  database: Parameters<typeof queryOne>[0],
  uuid: string,
): SqlRow {
  const row = queryOne(
    database,
    "SELECT * FROM ledger_entries WHERE entry_uuid = ?;",
    [uuid],
  );
  if (row === null) throw new Error("Transaction was not found.");
  return row;
}

function nextRevision(
  database: Parameters<typeof queryOne>[0],
  entryId: number,
): number {
  const row = queryOne(
    database,
    `SELECT COALESCE(MAX(revision_number), 0) + 1 AS revision
     FROM ledger_entry_revisions WHERE ledger_entry_id = ?;`,
    [entryId],
  );
  if (row === null) throw new Error("Could not create transaction revision.");
  return requireNumber(row, "revision");
}

function validateChanges(changes: LedgerEntryRevisionInput): void {
  if (
    changes.transactionDate !== undefined &&
    !isValidIsoDate(changes.transactionDate)
  )
    throw new Error("Transaction date is invalid.");
  if (
    changes.transactionTime !== undefined &&
    changes.transactionTime !== null &&
    !isValidTime(changes.transactionTime)
  )
    throw new Error("Transaction time is invalid.");
  if (changes.amountCents !== undefined)
    requirePositiveCents(changes.amountCents);
  if (
    changes.clearingStatus !== undefined &&
    !isClearingStatus(changes.clearingStatus)
  )
    throw new Error("Clearing status is invalid.");
}

function validateReceiptItems(
  items: readonly ReceiptItemRevisionInput[],
  components: ReceiptComponentRevisionInput,
): void {
  if (items.length === 0) throw new Error("Keep at least one receipt item.");
  for (const [label, value] of [
    ["tax", components.taxCents],
    ["purchase tip", components.purchaseTipCents],
    ["discount", components.discountCents],
  ] as const)
    if (value !== null && (!Number.isSafeInteger(value) || value < 0))
      throw new Error(`Receipt ${label} must use nonnegative whole cents.`);
  for (const item of items) {
    cleanItemDescription(item.description);
    if (!Number.isFinite(item.quantity) || item.quantity <= 0)
      throw new Error("Receipt-item quantity must be positive.");
    receiptItemTotalCents(
      item.quantity,
      requireReceiptUnitPrice(item.unitPriceCents),
    );
  }
}

function requireReceiptUnitPrice(value: number | null): number {
  if (value === null || !Number.isSafeInteger(value))
    throw new Error("Every receipt item needs a unit price in whole cents.");
  return value;
}

function cleanItemDescription(value: string): string {
  const clean = value.trim().replace(/\s+/gu, " ");
  if (clean.length < 1 || clean.length > 160)
    throw new Error("Receipt-item descriptions must be 1–160 characters.");
  return clean;
}

function requireReason(reason: string): string {
  const clean = reason.trim().replace(/\s+/gu, " ");
  if (clean.length === 0)
    throw new Error("A reason is required for this change.");
  if (clean.length > 500) throw new Error("Change reason is too long.");
  return clean;
}

function serializableRow(row: SqlRow): Record<string, string | number | null> {
  const result: Record<string, string | number | null> = {};
  for (const [key, value] of Object.entries(row)) {
    result[key] =
      value instanceof Uint8Array
        ? Array.from(value, (byte) => byte.toString(16).padStart(2, "0")).join(
            "",
          )
        : value;
  }
  return result;
}

function auditSnapshot(
  database: Parameters<typeof queryOne>[0],
  row: SqlRow,
): Record<string, unknown> {
  return {
    ...serializableRow(row),
    receipt_items: queryRows(
      database,
      `SELECT position, description, normalized_description, quantity,
              unit_price_cents, total_cents
       FROM receipt_items WHERE ledger_entry_id = ? ORDER BY position;`,
      [requireNumber(row, "id")],
    ).map(serializableRow),
  };
}
