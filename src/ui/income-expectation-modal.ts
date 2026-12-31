import { Modal, Notice, type App } from "obsidian";
import type { IncomeExpectationService } from "../work/income-expectation-service";
import { localDateTime } from "../dates";
import { formatCents, parseMoneyToCents } from "../money";
import { installMobileModalBehavior } from "./mobile-modal";

export class IncomeExpectationModal extends Modal {
  private removeMobileBehavior: (() => void) | null = null;

  constructor(
    app: App,
    private readonly expectations: IncomeExpectationService,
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
    await this.expectations.ensureBaselineExpectations();
    const today = localDateTime().date;
    const configured = await this.expectations.listForDate(today);
    const content = this.contentEl;
    content.empty();
    content.createEl("h2", { text: "Configure Income Expectations" });
    content.createEl("p", {
      text: "Planning values reserve part of gross earnings; they are not exact after-tax income.",
    });
    for (const expectation of configured) {
      const form = content.createEl("form", { cls: "finance-ledger-grid" });
      form.createEl("h3", { text: expectation.incomeSourceName });
      const effective = inputField(form, "Effective start", "date", true);
      effective.value = today;
      const hours = inputField(form, "Expected hours/week", "number", true);
      hours.value = (expectation.expectedMinutesPerWeek / 60).toString();
      hours.step = "any";
      const shifts = inputField(
        form,
        "Expected shifts/week (optional)",
        "number",
        false,
      );
      shifts.value = expectation.expectedShiftsPerWeek?.toString() ?? "";
      const hoursPerShift = inputField(
        form,
        "Hours/shift (optional)",
        "number",
        false,
      );
      hoursPerShift.value =
        expectation.minutesPerShift === null
          ? ""
          : (expectation.minutesPerShift / 60).toString();
      hoursPerShift.step = "any";
      const rate = inputField(form, "Hourly rate", "text", true);
      rate.value = formatCents(expectation.hourlyRateCents);
      const minimumTips = inputField(
        form,
        "Minimum tips/shift (optional)",
        "text",
        false,
      );
      minimumTips.value =
        expectation.minimumTipCentsPerShift === null
          ? ""
          : formatCents(expectation.minimumTipCentsPerShift);
      const reserve = inputField(form, "Planning reserve %", "number", true);
      reserve.value = (expectation.planningReserveBasisPoints / 100).toString();
      reserve.step = "0.01";
      const save = form.createEl("button", {
        text: `Save ${expectation.incomeSourceName}`,
        attr: { type: "submit" },
      });
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        save.disabled = true;
        void this.expectations
          .save({
            incomeSourceId: expectation.incomeSourceId,
            effectiveStart: effective.value,
            expectedMinutesPerWeek: hoursToMinutes(hours.value),
            expectedShiftsPerWeek: optionalInteger(shifts.value),
            minutesPerShift: optionalMinutes(hoursPerShift.value),
            hourlyRateCents: parseMoneyToCents(rate.value),
            minimumTipCentsPerShift:
              minimumTips.value.trim() === ""
                ? null
                : parseMoneyToCents(minimumTips.value),
            planningReserveBasisPoints: Math.round(Number(reserve.value) * 100),
            notes: expectation.notes,
          })
          .then(async () => {
            await this.saved();
            new Notice(`✓ ${expectation.incomeSourceName} expectation saved`);
            save.disabled = false;
          })
          .catch((error: unknown) => {
            new Notice(errorMessage(error));
            save.disabled = false;
          });
      });
    }
  }
}

function hoursToMinutes(value: string): number {
  const hours = Number(value);
  const minutes = Math.round(hours * 60);
  if (
    !Number.isFinite(hours) ||
    hours < 0 ||
    Math.abs(minutes / 60 - hours) > 0.000_001
  )
    throw new Error("Hours must use whole-minute precision.");
  return minutes;
}

function optionalMinutes(value: string): number | null {
  return value.trim() === "" ? null : hoursToMinutes(value);
}

function optionalInteger(value: string): number | null {
  if (value.trim() === "") return null;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0)
    throw new Error("Expected shifts must be a nonnegative integer.");
  return parsed;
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
  return error instanceof Error
    ? error.message
    : "Income expectation could not be saved.";
}
