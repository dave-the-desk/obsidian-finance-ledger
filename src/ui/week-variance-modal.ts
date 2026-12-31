import { Modal, Notice, type App } from "obsidian";
import { addLocalDays, budgetWeekForDate } from "../budget/budget-period";
import { localDateTime } from "../dates";
import { formatCents, parseMoneyToCents } from "../money";
import type { PlanVarianceService } from "../variance/plan-variance-service";
import { SubmissionGate } from "../deposit/submission-gate";
import { installMobileModalBehavior } from "./mobile-modal";

export type WeekVarianceMode = "reconcile" | "review";

export class WeekVarianceModal extends Modal {
  private readonly gate = new SubmissionGate();
  private removeMobileBehavior: (() => void) | null = null;

  constructor(
    app: App,
    private readonly variance: PlanVarianceService,
    private readonly mode: WeekVarianceMode,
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
    const currentWeek = budgetWeekForDate(today);
    const weekDate =
      this.mode === "review" || today === currentWeek.end
        ? today
        : addLocalDays(today, -7);
    const summary = await this.variance.summary(
      weekDate,
      this.mode === "reconcile"
        ? addLocalDays(budgetWeekForDate(weekDate).end, 1)
        : today,
    );
    const content = this.contentEl;
    content.empty();
    content.createEl("h2", {
      text:
        this.mode === "reconcile"
          ? "Reconcile Weekly Plan"
          : "Review Current Week",
    });
    content.createEl("p", {
      text: `${summary.weekStart} through ${summary.weekEnd}${summary.reconciled ? " · already reconciled" : ""}`,
    });
    renderComponents(content, summary);
    if (this.mode === "review") {
      content.createEl("p", {
        text:
          summary.weeklyPlanVarianceCents === null
            ? "Income variance remains provisional until the week closes and all completed-shift tips are confirmed."
            : `Current plan variance: ${formatSigned(summary.weeklyPlanVarianceCents)}.`,
      });
      if (summary.openingUnrecoveredDeficitCents > 0)
        content.createEl("p", {
          text: `Carried recovery required: ${formatCents(summary.openingUnrecoveredDeficitCents)}.`,
        });
      return;
    }

    content.createEl("p", {
      text: "Confirm transactions, mappings, work sessions, and tips first. Reconciliation saves a correctable snapshot and generates the next cap recommendation.",
    });
    const form = content.createEl("form", { cls: "finance-ledger-grid" });
    const plannedFixed = moneyField(form, "Planned fixed obligations");
    plannedFixed.value = "$0.00";
    const actualFixed = moneyField(form, "Actual fixed obligations");
    actualFixed.value = "$0.00";
    const other = moneyField(form, "Other plan adjustments (+/−)");
    other.value = "$0.00";
    const note = inputField(form, "Note (optional)", "text", false);
    const save = form.createEl("button", {
      text: summary.reconciled ? "Recalculate week" : "Reconcile week",
      cls: "mod-cta",
      attr: { type: "submit" },
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (this.gate.isActive) return;
      save.disabled = true;
      void this.gate
        .run(async () => {
          const result = await this.variance.reconcileWeek({
            weekDate,
            reconciliationDate: today,
            plannedFixedObligationsCents: parseMoneyToCents(plannedFixed.value),
            actualFixedObligationsCents: parseMoneyToCents(actualFixed.value),
            otherAdjustmentsCents: parseMoneyToCents(other.value),
            note: note.value,
          });
          await this.saved();
          new Notice(
            result.closingUnrecoveredDeficitCents > 0
              ? `✓ Week reconciled — ${formatCents(result.closingUnrecoveredDeficitCents)} recovery remains`
              : "✓ Week reconciled — no unrecovered deficit",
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

function renderComponents(
  content: HTMLElement,
  summary: Awaited<ReturnType<PlanVarianceService["summary"]>>,
): void {
  const table = content.createEl("table");
  const body = table.createEl("tbody");
  for (const [label, value] of [
    ["Income variance", summary.incomeVarianceCents],
    ["Spending variance", summary.spendingVarianceCents],
    ["Fixed-cost variance", summary.fixedVarianceCents],
    ["Other adjustments", summary.otherAdjustmentsCents],
    ["Weekly plan variance", summary.weeklyPlanVarianceCents],
  ] as const) {
    const row = body.createEl("tr");
    row.createEl("td", { text: label });
    row.createEl("td", {
      text: value === null ? "Not finalized" : formatSigned(value),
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

function moneyField(form: HTMLElement, label: string): HTMLInputElement {
  const input = inputField(form, label, "text", true);
  input.inputMode = "decimal";
  return input;
}

function formatSigned(value: number): string {
  return value > 0 ? `+${formatCents(value)}` : formatCents(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Weekly plan variance could not be loaded.";
}
