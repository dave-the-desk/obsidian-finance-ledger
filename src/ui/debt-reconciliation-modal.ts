import { Modal, Notice, type App } from "obsidian";
import { localDateTime } from "../dates";
import { formatCents, parseMoneyToCents } from "../money";
import type { PayoffPlanService } from "../payoff/payoff-plan-service";
import { SubmissionGate } from "../deposit/submission-gate";
import { installMobileModalBehavior } from "./mobile-modal";

export class DebtReconciliationModal extends Modal {
  private readonly gate = new SubmissionGate();
  private removeMobileBehavior: (() => void) | null = null;

  constructor(
    app: App,
    private readonly payoff: PayoffPlanService,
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
    const today = localDateTime().date;
    const summary = await this.payoff.summary(today);
    const content = this.contentEl;
    content.empty();
    content.createEl("h2", { text: "Reconcile Credit Card" });
    content.createEl("p", {
      text: `Ledger-calculated debt: ${formatCents(summary.modeledDebtCents)}. Enter the issuer's actual balance; the difference is recorded without creating a fake transaction.`,
    });
    const form = content.createEl("form", { cls: "finance-ledger-grid" });
    const date = inputField(form, "Balance date", "date", true);
    date.value = today;
    const balance = inputField(
      form,
      "Actual current card balance",
      "text",
      true,
    );
    balance.inputMode = "decimal";
    balance.placeholder = "$0.00";
    if (summary.reconciledDebtCents !== null)
      balance.value = formatCents(summary.reconciledDebtCents);
    const note = inputField(form, "Note (optional)", "text", false);
    const save = form.createEl("button", {
      text: "Save reconciliation",
      cls: "mod-cta",
      attr: { type: "submit" },
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (this.gate.isActive) return;
      save.disabled = true;
      void this.gate
        .run(async () => {
          await this.payoff.reconcileDebt(
            date.value,
            parseMoneyToCents(balance.value),
            note.value,
          );
          await this.saved();
          const updated = await this.payoff.summary(date.value);
          new Notice(
            `✓ Card reconciled — difference ${formatSignedCents(updated.debtReconciliationDifferenceCents ?? 0)}`,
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

function formatSignedCents(value: number): string {
  return value > 0 ? `+${formatCents(value)}` : formatCents(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Credit-card reconciliation could not be saved.";
}
