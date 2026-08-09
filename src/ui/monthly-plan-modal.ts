import { Modal, Notice } from "obsidian";
import type { App } from "obsidian";
import type { FinancePlanService } from "../dashboard/finance-plan-service";
import { localDateTime } from "../dates";
import { formatCents, parseMoneyToCents } from "../money";
import { SubmissionGate } from "../deposit/submission-gate";
import { installMobileModalBehavior } from "./mobile-modal";

export class MonthlyPlanModal extends Modal {
  private readonly gate = new SubmissionGate();
  private removeMobileBehavior: (() => void) | null = null;

  constructor(
    app: App,
    private readonly plans: FinancePlanService,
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
    content.createEl("h2", { text: "Configure Monthly Finance Plan" });
    const form = content.createEl("form", { cls: "finance-ledger-grid" });
    const month = inputField(form, "Month", "month", true);
    month.value = localDateTime().date.slice(0, 7);
    const expectedRent = inputField(form, "Expected rent", "text", true);
    expectedRent.inputMode = "decimal";
    const initialDebt = inputField(
      form,
      "Credit-card debt at start of month",
      "text",
      true,
    );
    initialDebt.inputMode = "decimal";
    const payoffGoal = inputField(form, "Payoff target", "text", true);
    payoffGoal.inputMode = "decimal";
    const correctedDebt = inputField(
      form,
      "Correct current debt (optional)",
      "text",
      false,
    );
    correctedDebt.inputMode = "decimal";
    const help = form.createEl("p", { cls: "finance-ledger-muted" });
    help.setText(
      "Leave the correction blank to calculate debt from starting debt + Credit purchases − Credit Card Payments. Enter the current statement balance only when you need to reconcile it.",
    );

    const loadMonth = async (): Promise<void> => {
      const plan = await this.plans.get(month.value);
      expectedRent.value = centsInput(plan.expectedRentCents);
      initialDebt.value = centsInput(plan.initialCreditDebtCents);
      payoffGoal.value = centsInput(plan.payoffGoalCents);
      correctedDebt.value =
        plan.debtAdjustmentCents === 0
          ? ""
          : centsInput(await this.plans.currentDebtCents(month.value));
    };
    month.addEventListener("change", () => {
      void loadMonth().catch(
        (error: unknown) => new Notice(errorMessage(error)),
      );
    });
    await loadMonth();

    const actions = form.createDiv({ cls: "finance-ledger-actions" });
    const save = actions.createEl("button", {
      text: "Save monthly plan",
      cls: "mod-cta",
      attr: { type: "submit" },
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (this.gate.isActive) return;
      save.disabled = true;
      void this.gate
        .run(async () => {
          const result = await this.plans.save({
            month: month.value,
            expectedRentCents: nonnegativeCents(expectedRent.value),
            initialCreditDebtCents: nonnegativeCents(initialDebt.value),
            payoffGoalCents: nonnegativeCents(payoffGoal.value),
            correctedCurrentDebtCents:
              correctedDebt.value.trim() === ""
                ? null
                : nonnegativeCents(correctedDebt.value),
          });
          try {
            await this.saved();
          } catch (error) {
            new Notice(
              `Plan saved, but dashboard refresh failed: ${errorMessage(error)}`,
            );
          }
          new Notice(
            `✓ ${result.month} plan saved — target ${formatCents(result.payoffGoalCents)}`,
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

function nonnegativeCents(value: string): number {
  const cents = parseMoneyToCents(value);
  if (cents < 0) throw new Error("Plan amounts cannot be negative.");
  return cents;
}

function centsInput(cents: number): string {
  const absolute = Math.abs(cents);
  return `${cents < 0 ? "-" : ""}${Math.floor(absolute / 100).toString()}.${(absolute % 100).toString().padStart(2, "0")}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Monthly plan could not be saved.";
}
