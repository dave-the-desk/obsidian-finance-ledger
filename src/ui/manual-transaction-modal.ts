import { Modal, Notice } from "obsidian";
import type { App } from "obsidian";
import { localDateTime } from "../dates";
import type { ExpenseCategoryService } from "../expense/category-service";
import {
  isPaymentMethod,
  paymentMethodLabel,
  type ExpenseService,
} from "../expense/expense-service";
import { formatCents, parseMoneyToCents } from "../money";
import { PaymentMethod } from "../types";
import type { ManualExpenseInput, SavedExpense } from "../types";
import { SubmissionGate } from "../deposit/submission-gate";
import { CategoryPicker } from "./category-picker";
import { installMobileModalBehavior } from "./mobile-modal";
import { PossibleDuplicateExpenseModal } from "./possible-duplicate-expense-modal";

export class ManualTransactionModal extends Modal {
  private readonly gate = new SubmissionGate();
  private removeMobileBehavior: (() => void) | null = null;

  constructor(
    app: App,
    private readonly expenses: ExpenseService,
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
    const content = this.contentEl;
    content.empty();
    content.createEl("h2", { text: "Log Manual Expense" });
    const form = content.createEl("form", { cls: "finance-ledger-grid" });
    const amount = inputField(form, "Amount", "text", true);
    amount.inputMode = "decimal";
    amount.placeholder = "$0.00";
    const category = new CategoryPicker(
      form,
      this.categories,
      await this.categories.listEconomic(),
      null,
    );
    const payment = selectField(form, "Paid with");
    for (const method of [PaymentMethod.Debit, PaymentMethod.Credit]) {
      payment.createEl("option", {
        text: paymentMethodLabel(method),
        value: method.toString(),
      });
    }
    payment.value = PaymentMethod.Debit.toString();
    const defaults = localDateTime();
    const date = inputField(form, "Transaction date", "date", true);
    date.value = defaults.date;
    const time = inputField(form, "Transaction time (optional)", "time", false);
    const note = inputField(form, "Note (optional)", "text", false);

    const actions = form.createDiv({ cls: "finance-ledger-actions" });
    const save = actions.createEl("button", {
      text: "Save expense",
      cls: "mod-cta",
      attr: { type: "submit" },
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (this.gate.isActive) return;
      save.disabled = true;
      void this.gate
        .run(async () => {
          const categoryId = await category.resolveCategoryId();
          const method = Number(payment.value);
          if (!isPaymentMethod(method))
            throw new Error("Choose Debit or Credit.");
          const input: ManualExpenseInput = {
            amountCents: parseMoneyToCents(amount.value),
            categoryId,
            paymentMethod: method,
            transactionDate: date.value,
            transactionTime: time.value === "" ? null : time.value,
            note: note.value,
          };
          const duplicates =
            await this.expenses.findPossibleManualDuplicates(input);
          if (duplicates.length > 0) {
            const existing = duplicates[0];
            if (existing === undefined) return;
            new PossibleDuplicateExpenseModal(
              this.app,
              () => this.persist(this.expenses.saveManual(input)),
              () =>
                this.persist(
                  this.expenses.mergeManualDuplicate(existing.entryUuid, input),
                ),
              () => {
                save.disabled = false;
              },
            ).open();
            return;
          }
          await this.persist(this.expenses.saveManual(input));
        })
        .catch((error: unknown) => {
          new Notice(errorMessage(error));
          save.disabled = false;
        });
    });
    amount.focus();
  }

  private async persist(save: Promise<SavedExpense>): Promise<void> {
    const result = await save;
    try {
      await this.saved();
    } catch (error) {
      new Notice(
        `Expense saved, but dashboard refresh failed: ${errorMessage(error)}`,
      );
    }
    new Notice(
      `✓ Expense saved — ${result.category.name} — ${formatCents(result.amountCents)}`,
    );
    this.close();
  }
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
  return wrapper.createEl("select");
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Expense could not be saved.";
}
