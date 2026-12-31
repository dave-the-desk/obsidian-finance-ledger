import { Modal, Notice, type App } from "obsidian";
import { localDateTime } from "../dates";
import { formatCents, parseMoneyToCents } from "../money";
import type { PayoffPlanService } from "../payoff/payoff-plan-service";
import { SubmissionGate } from "../deposit/submission-gate";
import { installMobileModalBehavior } from "./mobile-modal";

export class PayoffPlanModal extends Modal {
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
    const [configuration, summary] = await Promise.all([
      this.payoff.configuration(),
      this.payoff.summary(localDateTime().date),
    ]);
    const content = this.contentEl;
    content.empty();
    content.createEl("h2", { text: "Configure Payoff Plan" });
    content.createEl("p", {
      text: "The active SQLite plan drives payoff projections. An actual current card balance must be recorded separately with Reconcile Credit Card.",
    });
    const form = content.createEl("form", { cls: "finance-ledger-grid" });
    const name = inputField(form, "Plan name", "text");
    name.value = configuration.name;
    const trackingStart = inputField(form, "Tracking start", "date");
    trackingStart.value = configuration.trackingStartDate;
    const target = inputField(form, "Target payoff", "date");
    target.value = configuration.targetPayoffDate;
    const latestSafe = inputField(form, "Latest-safe payoff", "date");
    latestSafe.value = configuration.latestSafePayoffDate;
    const cushion = moneyField(form, "Protected emergency cushion");
    cushion.value = formatCents(configuration.protectedCushionCents);
    const taxReserve = inputField(form, "Planning tax reserve (%)", "number");
    taxReserve.step = "0.01";
    taxReserve.min = "0";
    taxReserve.max = "100";
    taxReserve.value = formatBasisPoints(
      configuration.planningTaxReserveBasisPoints,
    );
    const save = form.createEl("button", {
      text: "Save payoff plan",
      cls: "mod-cta",
      attr: { type: "submit" },
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (this.gate.isActive) return;
      save.disabled = true;
      void this.gate
        .run(async () => {
          await this.payoff.updateConfiguration({
            name: name.value,
            trackingStartDate: trackingStart.value,
            targetPayoffDate: target.value,
            latestSafePayoffDate: latestSafe.value,
            protectedCushionCents: parseMoneyToCents(cushion.value),
            planningTaxReserveBasisPoints: parsePercentToBasisPoints(
              taxReserve.value,
            ),
          });
          await this.saved();
          new Notice("✓ Payoff plan saved");
          this.close();
        })
        .catch((error: unknown) => {
          new Notice(errorMessage(error));
          save.disabled = false;
        });
    });

    content.createEl("h3", { text: "Payment Milestones" });
    content.createEl("p", {
      text: "Revisions preserve the original amount and reason. The final exact payoff remains controlled by the issuer quote.",
    });
    for (const milestone of summary.milestones) {
      const section = content.createEl("form", {
        cls: "finance-ledger-grid",
      });
      section.createEl("h4", {
        text: `${milestone.dueDate} — ${milestone.plannedAmountCents === null ? "Issuer exact payoff" : formatCents(milestone.plannedAmountCents)}`,
      });
      if (
        milestone.originalPlannedAmountCents !== milestone.plannedAmountCents
      ) {
        section.createEl("p", {
          text: `Original: ${milestone.originalPlannedAmountCents === null ? "Issuer exact payoff" : formatCents(milestone.originalPlannedAmountCents)}`,
        });
      }
      const amount = moneyField(section, "Revised amount");
      amount.required = !milestone.issuerExactPayoffRequired;
      amount.placeholder = milestone.issuerExactPayoffRequired
        ? "Leave blank for issuer exact payoff"
        : "$0.00";
      if (milestone.plannedAmountCents !== null)
        amount.value = formatCents(milestone.plannedAmountCents);
      const reason = inputField(section, "Reason for revision", "text");
      reason.placeholder = "Missed work, extra income, unexpected cost…";
      const note = inputField(section, "Note (optional)", "text");
      note.required = false;
      const revise = section.createEl("button", {
        text: "Save milestone revision",
        attr: { type: "submit" },
      });
      section.addEventListener("submit", (event) => {
        event.preventDefault();
        revise.disabled = true;
        void Promise.resolve()
          .then(() =>
            this.payoff.reviseMilestone(
              milestone.id,
              amount.value.trim() === ""
                ? null
                : parseMoneyToCents(amount.value),
              reason.value,
              note.value,
            ),
          )
          .then(async () => {
            await this.saved();
            new Notice("✓ Payment milestone revision saved");
            await this.render();
          })
          .catch((error: unknown) => {
            new Notice(errorMessage(error));
            revise.disabled = false;
          });
      });
    }
  }
}

function inputField(
  form: HTMLElement,
  label: string,
  type: string,
): HTMLInputElement {
  const wrapper = form.createDiv();
  wrapper.createEl("label", { text: label });
  const input = wrapper.createEl("input", { attr: { type } });
  input.required = true;
  return input;
}

function moneyField(form: HTMLElement, label: string): HTMLInputElement {
  const input = inputField(form, label, "text");
  input.inputMode = "decimal";
  return input;
}

function formatBasisPoints(value: number): string {
  return (value / 100).toFixed(2).replace(/\.00$/u, "");
}

function parsePercentToBasisPoints(value: string): number {
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/u.exec(value.trim());
  if (match === null) throw new Error("Enter a percentage to two decimals.");
  const whole = Number(match[1]);
  const fraction = Number((match[2] ?? "").padEnd(2, "0"));
  const basisPoints = whole * 100 + fraction;
  if (basisPoints > 10_000)
    throw new Error("Planning tax reserve cannot exceed 100%.");
  return basisPoints;
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Payoff plan could not be saved.";
}
