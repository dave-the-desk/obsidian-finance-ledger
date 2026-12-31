import { Modal, Notice, type App } from "obsidian";
import type {
  EditableLedgerEntry,
  LedgerEntryService,
  ReceiptItemRevisionInput,
} from "../database/ledger-entry-service";
import type { ExpenseCategoryService } from "../expense/category-service";
import { receiptItemTotalCents } from "../expense/receipt-item-pricing";
import { formatCents, parseMoneyToCents } from "../money";
import {
  ClearingStatus,
  EntryType,
  type LedgerEntryRevisionInput,
} from "../types";
import { installMobileModalBehavior } from "./mobile-modal";

export class TransactionEditorModal extends Modal {
  private removeMobileBehavior: (() => void) | null = null;

  constructor(
    app: App,
    private readonly entries: LedgerEntryService,
    private readonly categories: ExpenseCategoryService,
    private readonly saved: () => Promise<void>,
  ) {
    super(app);
  }

  override onOpen(): void {
    this.removeMobileBehavior = installMobileModalBehavior(
      this.modalEl,
      this.contentEl,
    );
    void this.render().catch((error: unknown) => {
      new Notice(errorMessage(error));
      this.close();
    });
  }

  override onClose(): void {
    this.removeMobileBehavior?.();
    this.removeMobileBehavior = null;
    this.contentEl.empty();
  }

  private async render(): Promise<void> {
    const [entries, categories] = await Promise.all([
      this.entries.listEditable(),
      this.categories.listEconomic(),
    ]);
    const content = this.contentEl;
    content.empty();
    content.createEl("h2", { text: "Edit or Void Transaction" });
    content.createEl("p", {
      text: "Every save records the prior values and reason. Void removes a transaction from current calculations without deleting its history.",
    });
    if (entries.length === 0) {
      content.createEl("p", { text: "No active transactions." });
      return;
    }
    const select = selectField(content, "Transaction");
    for (const entry of entries)
      select.createEl("option", {
        value: entry.entryUuid,
        text: `${entry.transactionDate} · ${entry.displayName} · ${formatCents(entry.amountCents)}`,
      });
    const editor = content.createDiv();
    const show = () => {
      const selected = entries.find(
        ({ entryUuid }) => entryUuid === select.value,
      );
      if (selected !== undefined)
        this.renderEntry(editor, selected, categories);
    };
    select.addEventListener("change", show);
    show();
  }

  private renderEntry(
    content: HTMLElement,
    entry: EditableLedgerEntry,
    categories: Awaited<ReturnType<ExpenseCategoryService["listEconomic"]>>,
  ): void {
    content.empty();
    const form = content.createEl("form", { cls: "finance-ledger-grid" });
    form.createEl("h3", {
      text: `${entry.displayName} — ${entry.accountName}`,
    });
    const date = inputField(form, "Date", "date", true);
    date.value = entry.transactionDate;
    const time = inputField(form, "Time (optional)", "time", false);
    time.value = entry.transactionTime ?? "";
    const itemized = entry.receiptItems.length > 0;
    const amount = moneyField(form, "Amount", !itemized);
    amount.value = formatCents(entry.amountCents);
    amount.disabled = itemized;
    if (itemized)
      form.createEl("p", {
        text: "Amount is recalculated from corrected item totals plus tax.",
      });
    const clearing = selectField(form, "Clearing status");
    for (const [value, label] of [
      [ClearingStatus.Unknown, "Unknown"],
      [ClearingStatus.Pending, "Pending"],
      [ClearingStatus.Posted, "Posted"],
      [ClearingStatus.Reconciled, "Reconciled"],
    ] as const)
      clearing.createEl("option", { value: value.toString(), text: label });
    clearing.value = entry.clearingStatus.toString();
    const note = inputField(form, "Note (optional)", "text", false);
    note.value = entry.note ?? "";

    let merchant: HTMLInputElement | null = null;
    let category: HTMLSelectElement | null = null;
    if (entry.entryType === EntryType.Expense) {
      merchant = inputField(form, "Merchant (optional)", "text", false);
      merchant.value = entry.merchant ?? "";
      category = selectField(form, "Category");
      for (const value of categories)
        category.createEl("option", {
          value: value.id.toString(),
          text: value.name,
        });
      if (
        entry.expenseCategoryId !== null &&
        !categories.some(({ id }) => id === entry.expenseCategoryId)
      )
        category.createEl("option", {
          value: entry.expenseCategoryId.toString(),
          text: entry.categoryName ?? "Current category",
        });
      category.value = entry.expenseCategoryId?.toString() ?? "";
    }

    const itemInputs = itemized
      ? renderReceiptItems(form, entry)
      : ([] as const);
    const tax = itemized ? moneyField(form, "Tax", true) : null;
    if (tax !== null) tax.value = formatCents(entry.purchaseTaxCents ?? 0);
    const purchaseTip = itemized
      ? moneyField(form, "Purchase tip (optional)", false)
      : null;
    if (purchaseTip !== null)
      purchaseTip.value = optionalCentsValue(entry.purchaseTipCents);
    const discount = itemized
      ? moneyField(form, "Discount (optional)", false)
      : null;
    if (discount !== null)
      discount.value = optionalCentsValue(entry.discountCents);
    const reason = inputField(form, "Reason for change", "text", true);
    const actions = form.createDiv({ cls: "finance-ledger-actions" });
    const save = actions.createEl("button", {
      text: "Save corrections",
      cls: "mod-cta",
      attr: { type: "submit" },
    });
    const voidButton = actions.createEl("button", {
      text: "Void transaction",
      attr: { type: "button" },
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      save.disabled = true;
      voidButton.disabled = true;
      void this.saveChanges(
        entry,
        {
          date: date.value,
          time: time.value,
          amount: amount.value,
          clearing: Number(clearing.value),
          note: note.value,
          merchant: merchant?.value ?? null,
          categoryId: category === null ? null : Number(category.value),
          items: itemInputs.map((item) => ({
            description: item.description.value,
            quantity: Number(item.quantity.value),
            unitPriceCents: parseMoneyToCents(item.unitPrice.value),
            totalCents: receiptItemTotalCents(
              Number(item.quantity.value),
              parseMoneyToCents(item.unitPrice.value),
            ),
          })),
          taxCents: tax === null ? null : parseMoneyToCents(tax.value),
          purchaseTipCents:
            purchaseTip === null ? null : optionalCents(purchaseTip.value),
          discountCents:
            discount === null ? null : optionalCents(discount.value),
        },
        reason.value,
      ).catch((error: unknown) => {
        new Notice(errorMessage(error));
        save.disabled = false;
        voidButton.disabled = false;
      });
    });
    voidButton.addEventListener("click", () => {
      if (reason.value.trim() === "") {
        new Notice("Enter the reason before voiding this transaction.");
        return;
      }
      save.disabled = true;
      voidButton.disabled = true;
      void this.entries
        .void(entry.entryUuid, reason.value)
        .then(() => this.finish("Transaction voided"))
        .catch((error: unknown) => {
          new Notice(errorMessage(error));
          save.disabled = false;
          voidButton.disabled = false;
        });
    });
  }

  private async saveChanges(
    entry: EditableLedgerEntry,
    values: {
      readonly date: string;
      readonly time: string;
      readonly amount: string;
      readonly clearing: ClearingStatus;
      readonly note: string;
      readonly merchant: string | null;
      readonly categoryId: number | null;
      readonly items: readonly ReceiptItemRevisionInput[];
      readonly taxCents: number | null;
      readonly purchaseTipCents: number | null;
      readonly discountCents: number | null;
    },
    reason: string,
  ): Promise<void> {
    const changes: {
      -readonly [
        Key in keyof LedgerEntryRevisionInput
      ]?: LedgerEntryRevisionInput[Key];
    } = {};
    const time = values.time === "" ? null : values.time;
    const note = values.note.trim() === "" ? null : values.note.trim();
    const merchant = values.merchant?.trim() || null;
    if (values.date !== entry.transactionDate)
      changes.transactionDate = values.date;
    if (time !== entry.transactionTime) changes.transactionTime = time;
    if (values.clearing !== entry.clearingStatus)
      changes.clearingStatus = values.clearing;
    if (note !== entry.note) changes.note = note;
    if (entry.receiptItems.length === 0) {
      const amount = parseMoneyToCents(values.amount);
      if (amount !== entry.amountCents) changes.amountCents = amount;
    }
    if (entry.entryType === EntryType.Expense) {
      if (merchant !== entry.merchant) changes.merchant = merchant;
      if (values.categoryId !== entry.expenseCategoryId)
        changes.expenseCategoryId = values.categoryId;
    }
    const itemsChanged =
      entry.receiptItems.length > 0 &&
      (values.taxCents !== (entry.purchaseTaxCents ?? 0) ||
        values.purchaseTipCents !== entry.purchaseTipCents ||
        values.discountCents !== entry.discountCents ||
        JSON.stringify(values.items) !==
          JSON.stringify(
            entry.receiptItems.map((item) => ({
              description: item.description,
              quantity: item.quantity,
              unitPriceCents: item.unitPriceCents,
              totalCents: item.totalCents,
            })),
          ));
    if (Object.keys(changes).length === 0 && !itemsChanged)
      throw new Error("Change at least one value before saving.");
    if (Object.keys(changes).length > 0)
      await this.entries.revise(entry.entryUuid, changes, reason);
    if (itemsChanged)
      await this.entries.reviseReceiptItems(
        entry.entryUuid,
        values.items,
        {
          taxCents: values.taxCents ?? 0,
          purchaseTipCents: values.purchaseTipCents,
          discountCents: values.discountCents,
        },
        reason,
      );
    await this.finish("Transaction corrections saved");
  }

  private async finish(message: string): Promise<void> {
    await this.saved();
    new Notice(`✓ ${message}`);
    await this.render();
  }
}

function renderReceiptItems(
  form: HTMLElement,
  entry: EditableLedgerEntry,
): ReadonlyArray<{
  readonly description: HTMLInputElement;
  readonly quantity: HTMLInputElement;
  readonly unitPrice: HTMLInputElement;
  readonly total: HTMLOutputElement;
}> {
  form.createEl("h4", { text: "Receipt Items" });
  return entry.receiptItems.map((item) => {
    const row = form.createDiv({ cls: "finance-ledger-grid" });
    const description = inputField(row, "Description", "text", true);
    description.value = item.description;
    const quantity = inputField(row, "Quantity", "number", true);
    quantity.step = "any";
    quantity.min = "0.001";
    quantity.value = item.quantity.toString();
    const unitPrice = moneyField(row, "Unit price", true);
    unitPrice.value = formatCents(
      item.unitPriceCents ?? Math.round(item.totalCents / item.quantity),
    );
    const totalWrapper = row.createDiv();
    totalWrapper.createEl("label", { text: "Line total (calculated)" });
    const total = totalWrapper.createEl("output");
    const updateTotal = (): void => {
      try {
        total.value = formatCents(
          receiptItemTotalCents(
            Number(quantity.value),
            parseMoneyToCents(unitPrice.value),
          ),
        );
      } catch {
        total.value = "—";
      }
    };
    quantity.addEventListener("input", updateTotal);
    unitPrice.addEventListener("input", updateTotal);
    updateTotal();
    return { description, quantity, unitPrice, total };
  });
}

function inputField(
  form: HTMLElement,
  label: string,
  type: string,
  required: boolean,
): HTMLInputElement {
  const wrapper = form.createDiv();
  wrapper.createEl("label", { text: label });
  const input = wrapper.createEl("input", { attr: { type } });
  input.required = required;
  return input;
}

function moneyField(
  form: HTMLElement,
  label: string,
  required: boolean,
): HTMLInputElement {
  const input = inputField(form, label, "text", required);
  input.inputMode = "decimal";
  return input;
}

function selectField(form: HTMLElement, label: string): HTMLSelectElement {
  const wrapper = form.createDiv();
  wrapper.createEl("label", { text: label });
  return wrapper.createEl("select");
}

function optionalCentsValue(value: number | null): string {
  return value === null ? "" : formatCents(value);
}

function optionalCents(value: string): number | null {
  return value.trim() === "" ? null : parseMoneyToCents(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Transaction changes could not be saved.";
}
