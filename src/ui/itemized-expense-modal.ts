import { Modal, Notice } from "obsidian";
import type { App } from "obsidian";
import type { ExpenseCategoryService } from "../expense/category-service";
import type { MerchantService } from "../expense/merchant-service";
import {
  isPaymentMethod,
  paymentMethodLabel,
  type ExpenseService,
} from "../expense/expense-service";
import { receiptExpenseDraft } from "../expense/receipt-draft";
import { receiptItemTotalCents } from "../expense/receipt-item-pricing";
import { formatCents, parseMoneyToCents } from "../money";
import type { ProcessedReceipt } from "../ocr/receipt-processor";
import { PaymentMethod } from "../types";
import { SubmissionGate } from "../deposit/submission-gate";
import { CategoryPicker } from "./category-picker";
import { installMobileModalBehavior } from "./mobile-modal";
import { MerchantPicker } from "./merchant-picker";

interface ItemRow {
  readonly row: HTMLDivElement;
  readonly name: HTMLInputElement;
  readonly quantity: HTMLInputElement;
  readonly unitPrice: HTMLInputElement;
  readonly total: HTMLOutputElement;
}

export class ItemizedExpenseModal extends Modal {
  private readonly gate = new SubmissionGate();
  private removeMobileBehavior: (() => void) | null = null;

  constructor(
    app: App,
    private readonly expenses: ExpenseService,
    private readonly categories: ExpenseCategoryService,
    private readonly merchants: MerchantService,
    private readonly scanned: ProcessedReceipt | null,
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
    const draft = receiptExpenseDraft(this.scanned?.parsed ?? null);
    const content = this.contentEl;
    content.empty();
    content.createEl("h2", {
      text: this.scanned === null ? "Add Itemized Purchase" : "Review Receipt",
    });
    content.createEl("p", {
      text:
        this.scanned === null
          ? "Enter every item, then confirm tax, category, and payment method."
          : "Review and correct the locally scanned values before saving them to the ledger.",
      cls: "finance-ledger-muted",
    });
    const form = content.createEl("form", { cls: "finance-ledger-grid" });
    const date = inputField(form, "Transaction date", "date", true);
    date.value = draft.transactionDate;
    const time = inputField(form, "Transaction time (optional)", "time", false);
    time.value = draft.transactionTime ?? "";
    const merchant = new MerchantPicker(
      form,
      await this.merchants.list(),
      draft.suggestedMerchantName,
    );

    const itemSection = form.createDiv({ cls: "finance-ledger-items-editor" });
    itemSection.createEl("h3", { text: "Items" });
    const rowsEl = itemSection.createDiv({ cls: "finance-ledger-item-rows" });
    const rows: ItemRow[] = [];
    const subtotal = itemSection.createEl("output");
    const tax = inputField(form, "Tax", "text", true);
    tax.inputMode = "decimal";
    tax.value = centsInput(draft.taxCents);
    const purchaseTip = inputField(
      form,
      "Purchase tip (optional)",
      "text",
      false,
    );
    purchaseTip.inputMode = "decimal";
    purchaseTip.value = optionalCentsInput(draft.purchaseTipCents);
    const discount = inputField(form, "Discount (optional)", "text", false);
    discount.inputMode = "decimal";
    discount.value = optionalCentsInput(draft.discountCents);
    const total = form.createEl("output", { cls: "finance-ledger-total" });

    const updateTotals = (): void => {
      try {
        const subtotalCents = rows.reduce(
          (sum, item) => sum + calculatedRowTotal(item),
          0,
        );
        const taxCents = parseMoneyToCents(tax.value);
        const purchaseTipCents = optionalCents(purchaseTip.value) ?? 0;
        const discountCents = optionalCents(discount.value) ?? 0;
        subtotal.setText(`Subtotal: ${formatCents(subtotalCents)}`);
        total.setText(
          `Total: ${formatCents(subtotalCents + taxCents + purchaseTipCents - discountCents)}`,
        );
      } catch {
        subtotal.setText("Subtotal: —");
        total.setText("Total: —");
      }
    };
    const addRow = (
      nameValue = "",
      quantityValue = 1,
      unitPriceCents: number | null = null,
      totalCents: number | null = null,
    ): void => {
      const row = rowsEl.createDiv({ cls: "finance-ledger-item-row" });
      const name = row.createEl("input", {
        value: nameValue,
        attr: {
          type: "text",
          required: true,
          maxlength: "160",
          placeholder: "Item name",
          "aria-label": "Item name",
          class: "finance-ledger-item-name",
        },
      });
      const quantity = row.createEl("input", {
        value: quantityValue.toString(),
        attr: {
          type: "number",
          required: true,
          min: "0.001",
          step: "any",
          inputmode: "decimal",
          placeholder: "Qty",
          "aria-label": "Item quantity",
        },
      });
      const unitPrice = row.createEl("input", {
        value:
          unitPriceCents === null && totalCents !== null
            ? centsInput(Math.round(totalCents / quantityValue))
            : unitPriceCents === null
              ? ""
              : centsInput(unitPriceCents),
        attr: {
          type: "text",
          required: true,
          inputmode: "decimal",
          placeholder: "Unit price",
          "aria-label": "Item unit price",
        },
      });
      const total = row.createEl("output", {
        text: "—",
        attr: {
          "aria-label": "Item line total",
          title: "Calculated line total",
        },
      });
      const remove = row.createEl("button", {
        text: "×",
        attr: { type: "button", "aria-label": "Delete item" },
      });
      const item = { row, name, quantity, unitPrice, total };
      rows.push(item);
      const updateRow = (): void => {
        try {
          total.value = formatCents(calculatedRowTotal(item));
        } catch {
          total.value = "—";
        }
        updateTotals();
      };
      quantity.addEventListener("input", updateRow);
      unitPrice.addEventListener("input", updateRow);
      updateRow();
      remove.addEventListener("click", () => {
        const index = rows.indexOf(item);
        if (index >= 0) rows.splice(index, 1);
        row.remove();
        updateTotals();
      });
    };
    for (const item of draft.items) {
      addRow(
        item.name,
        item.quantity ?? 1,
        item.unitPriceCents ?? null,
        item.priceCents,
      );
    }
    if (rows.length === 0) addRow();
    const add = itemSection.createEl("button", {
      text: "+ Add item",
      attr: { type: "button" },
    });
    add.addEventListener("click", () => {
      addRow();
      rows[rows.length - 1]?.name.focus();
      updateTotals();
    });
    tax.addEventListener("input", updateTotals);
    purchaseTip.addEventListener("input", updateTotals);
    discount.addEventListener("input", updateTotals);
    updateTotals();

    const category = new CategoryPicker(
      form,
      this.categories,
      await this.categories.listEconomic(),
      draft.suggestedCategoryName,
    );
    const payment = selectField(form, "Paid with");
    payment.createEl("option", { text: "Choose Debit or Credit", value: "" });
    for (const method of [PaymentMethod.Debit, PaymentMethod.Credit]) {
      payment.createEl("option", {
        text: paymentMethodLabel(method),
        value: method.toString(),
      });
    }
    payment.value = "";
    const note = inputField(form, "Note (optional)", "text", false);

    const actions = form.createDiv({ cls: "finance-ledger-actions" });
    const save = actions.createEl("button", {
      text: "Save purchase",
      cls: "mod-cta",
      attr: { type: "submit" },
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (this.gate.isActive) return;
      save.disabled = true;
      void this.gate
        .run(async () => {
          category.validateSelection();
          const parsedRows = rows.map((item) => ({
            name: item.name.value,
            quantity: Number(item.quantity.value),
            unitPriceCents: parseMoneyToCents(item.unitPrice.value),
            priceCents: calculatedRowTotal(item),
          }));
          const method = requirePaymentMethod(Number(payment.value));
          const categoryId = await category.resolveCategoryId();
          const result = await this.expenses.saveItemized({
            transactionDate: date.value,
            transactionTime: time.value === "" ? null : time.value,
            merchantName: merchant.resolveMerchantName(),
            items: parsedRows,
            taxCents: parseMoneyToCents(tax.value),
            purchaseTipCents: optionalCents(purchaseTip.value),
            discountCents: optionalCents(discount.value),
            categoryId,
            paymentMethod: method,
            note: note.value,
            scan:
              this.scanned === null
                ? undefined
                : {
                    document: this.scanned.document,
                    parsed: this.scanned.parsed,
                  },
          });
          await refreshAfterSave(this.saved);
          new Notice(
            `✓ Purchase saved — ${result.category.name} — ${formatCents(result.amountCents)}`,
          );
          this.close();
        })
        .catch((error: unknown) => {
          new Notice(errorMessage(error));
          save.disabled = false;
        });
    });
  }
}

function calculatedRowTotal(item: ItemRow): number {
  return receiptItemTotalCents(
    Number(item.quantity.value),
    parseMoneyToCents(item.unitPrice.value),
  );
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

function selectField(form: HTMLElement, label: string): HTMLSelectElement {
  const wrapper = form.createDiv();
  wrapper.createEl("label", { text: label });
  return wrapper.createEl("select", { attr: { required: true } });
}

function requirePaymentMethod(value: number): PaymentMethod {
  if (!isPaymentMethod(value)) throw new Error("Choose Debit or Credit.");
  return value;
}

function centsInput(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const absolute = Math.abs(cents);
  return `${sign}${Math.floor(absolute / 100).toString()}.${(absolute % 100).toString().padStart(2, "0")}`;
}

function optionalCentsInput(cents: number | null): string {
  return cents === null ? "" : centsInput(cents);
}

function optionalCents(value: string): number | null {
  return value.trim() === "" ? null : parseMoneyToCents(value);
}

async function refreshAfterSave(refresh: () => Promise<void>): Promise<void> {
  try {
    await refresh();
  } catch (error) {
    new Notice(
      `Purchase saved, but dashboard refresh failed: ${errorMessage(error)}`,
    );
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Purchase could not be saved.";
}
