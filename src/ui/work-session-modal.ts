import { Modal, Notice, type App } from "obsidian";
import type { IncomeExpectationService } from "../work/income-expectation-service";
import type { WorkSessionService } from "../work/work-session-service";
import { localDateTime } from "../dates";
import { formatCents, parseMoneyToCents } from "../money";
import { SubmissionGate } from "../deposit/submission-gate";
import { installMobileModalBehavior } from "./mobile-modal";

export type WorkSessionMode = "generic" | "thrive" | "wpr";

export class WorkSessionModal extends Modal {
  private readonly gate = new SubmissionGate();
  private removeMobileBehavior: (() => void) | null = null;

  constructor(
    app: App,
    private readonly work: WorkSessionService,
    private readonly expectations: IncomeExpectationService,
    private readonly mode: WorkSessionMode,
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
    content.createEl("h2", {
      text:
        this.mode === "thrive"
          ? "Log Thrive Shift"
          : this.mode === "wpr"
            ? "Log WPR Work"
            : "Log Work Session",
    });
    const form = content.createEl("form", { cls: "finance-ledger-grid" });
    const source = selectField(form, "Income source");
    for (const expectation of configured) {
      source.createEl("option", {
        text: expectation.incomeSourceName,
        value: expectation.incomeSourceId.toString(),
      });
    }
    const preferred = configured.find(({ incomeSourceName }) =>
      this.mode === "thrive"
        ? incomeSourceName.toLocaleLowerCase("en-US") === "thrive"
        : this.mode === "wpr"
          ? incomeSourceName.toLocaleLowerCase("en-US") === "wolf pack radio"
          : true,
    );
    if (preferred === undefined)
      throw new Error("Work expectations are not configured.");
    source.value = preferred.incomeSourceId.toString();
    source.disabled = this.mode !== "generic";
    const date = inputField(form, "Work date", "date", true);
    date.value = today;
    const hours = inputField(form, "Hours worked", "number", true);
    hours.inputMode = "decimal";
    hours.step = "any";
    hours.min = "0.01";
    if (this.mode === "thrive") hours.value = "7.5";
    const start = inputField(form, "Start time (optional)", "time", false);
    const end = inputField(form, "End time (optional)", "time", false);
    const tips = inputField(
      form,
      "Tips earned (leave blank until confirmed)",
      "text",
      false,
    );
    tips.inputMode = "decimal";
    tips.placeholder = "Not entered";
    if (this.mode === "wpr") tips.parentElement?.hide();
    const note = inputField(form, "Note (optional)", "text", false);
    const save = form.createEl("button", {
      text: "Save work session",
      cls: "mod-cta",
      attr: { type: "submit" },
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (this.gate.isActive) return;
      save.disabled = true;
      void this.gate
        .run(async () => {
          const common = {
            workDate: date.value,
            hoursWorked: Number(hours.value),
            startTime: start.value === "" ? null : start.value,
            endTime: end.value === "" ? null : end.value,
            scheduledShift: this.mode === "thrive",
            note: note.value,
          };
          const result =
            this.mode === "thrive"
              ? await this.work.saveThriveShift({
                  ...common,
                  tipsEarnedCents: optionalCents(tips.value),
                })
              : this.mode === "wpr"
                ? await this.work.saveWprSession(common)
                : await this.work.save({
                    ...common,
                    incomeSourceId: Number(source.value),
                    tipsEarnedCents: optionalCents(tips.value),
                  });
          await this.saved();
          new Notice(
            `✓ ${result.sourceName} session saved — ${formatCents(result.grossWageCents)} gross wages logged`,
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

function optionalCents(value: string): number | null {
  return value.trim() === "" ? null : parseMoneyToCents(value);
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
  return error instanceof Error
    ? error.message
    : "Work session could not be saved.";
}
