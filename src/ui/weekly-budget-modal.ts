import { Modal, Notice, type App } from "obsidian";
import type { BudgetService } from "../budget/budget-service";
import { localDateTime } from "../dates";
import { formatCents, parseMoneyToCents } from "../money";
import { SubmissionGate } from "../deposit/submission-gate";
import { installMobileModalBehavior } from "./mobile-modal";

export class WeeklyBudgetModal extends Modal {
  private readonly gate = new SubmissionGate();
  private removeMobileBehavior: (() => void) | null = null;

  constructor(
    app: App,
    private readonly budgets: BudgetService,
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
    const summary = await this.budgets.summary(today);
    const content = this.contentEl;
    content.empty();
    content.createEl("h2", { text: "Configure Weekly Budget" });
    content.createEl("p", {
      text: "Caps stay fixed week to week unless recovery rules reduce them. Underspending never raises a future cap.",
    });
    const form = content.createEl("form", { cls: "finance-ledger-grid" });
    const effective = inputField(form, "Effective week", "date", true);
    effective.value = summary.weekStart;
    const fields = summary.buckets.map((bucket) => {
      const section = form.createDiv({ cls: "finance-ledger-grid" });
      section.createEl("h3", { text: bucket.name });
      const cap = inputField(section, "Normal cap", "text", true);
      cap.inputMode = "decimal";
      cap.value = formatCents(bucket.baselineCapCents);
      const floor = inputField(section, "Minimum floor", "text", true);
      floor.inputMode = "decimal";
      floor.value = formatCents(bucket.minimumFloorCents);
      return { bucket, cap, floor };
    });
    const save = form.createEl("button", {
      text: "Save weekly budget",
      cls: "mod-cta",
      attr: { type: "submit" },
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (this.gate.isActive) return;
      save.disabled = true;
      void this.gate
        .run(async () => {
          await this.budgets.saveBucketConfigs(
            fields.map(({ bucket, cap, floor }) => ({
              code: bucket.code,
              effectiveStart: effective.value,
              normalCapCents: parseMoneyToCents(cap.value),
              minimumFloorCents: parseMoneyToCents(floor.value),
              recoveryPriority: bucket.recoveryPriority,
            })),
          );
          await this.saved();
          new Notice("✓ Weekly budget configuration saved");
          this.close();
        })
        .catch((error: unknown) => {
          new Notice(errorMessage(error));
          save.disabled = false;
        });
    });

    content.createEl("h3", { text: "August 3–6 Pretracking Spending" });
    content.createEl("p", {
      text: "Leave an amount blank when it is unknown. Unknown spending is never treated as zero.",
    });
    const pretracking = content.createEl("form", {
      cls: "finance-ledger-grid",
    });
    const gas = moneyField(pretracking, "Gas");
    const food = moneyField(pretracking, "Food");
    const miscellaneous = moneyField(pretracking, "Miscellaneous");
    const savePretracking = pretracking.createEl("button", {
      text: "Save pretracking totals",
      attr: { type: "submit" },
    });
    pretracking.addEventListener("submit", (event) => {
      event.preventDefault();
      savePretracking.disabled = true;
      void this.budgets
        .setPretrackingTotals({
          gasCents: optionalCents(gas.value),
          foodCents: optionalCents(food.value),
          miscellaneousCents: optionalCents(miscellaneous.value),
        })
        .then(async () => {
          await this.saved();
          new Notice("✓ Pretracking totals saved");
          this.close();
        })
        .catch((error: unknown) => {
          new Notice(errorMessage(error));
          savePretracking.disabled = false;
        });
    });
  }
}

function moneyField(form: HTMLElement, label: string): HTMLInputElement {
  const input = inputField(form, label, "text", false);
  input.inputMode = "decimal";
  input.placeholder = "Unknown";
  return input;
}

function optionalCents(value: string): number | undefined {
  return value.trim() === "" ? undefined : parseMoneyToCents(value);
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

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Budget could not be saved.";
}
