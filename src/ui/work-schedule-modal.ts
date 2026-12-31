import { Modal, Notice, type App } from "obsidian";
import { localDateTime } from "../dates";
import type { SourceService } from "../sources/source-service";
import { IncomeType } from "../types";
import type { WorkScheduleService } from "../work/work-schedule-service";
import { installMobileModalBehavior } from "./mobile-modal";

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export class WorkScheduleModal extends Modal {
  private removeMobileBehavior: (() => void) | null = null;

  constructor(
    app: App,
    private readonly schedules: WorkScheduleService,
    private readonly sources: SourceService,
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
    const [patterns, sources] = await Promise.all([
      this.schedules.list(),
      this.sources.list(false, IncomeType.Work),
    ]);
    const content = this.contentEl;
    content.empty();
    content.createEl("h2", { text: "Configure Work Schedule" });
    content.createEl("p", {
      text: "Day-specific alerts are generated only for these explicit schedules. Flexible weekly WPR hours are not called missed before the week closes.",
    });
    for (const pattern of patterns)
      content.createEl("p", {
        text: `${pattern.sourceName} · ${WEEKDAYS[pattern.weekday] ?? "Unknown day"} · ${(pattern.expectedMinutes / 60).toFixed(2)} hours · from ${pattern.effectiveStart}`,
      });
    const form = content.createEl("form", { cls: "finance-ledger-grid" });
    const source = selectField(form, "Work source");
    for (const value of sources)
      source.createEl("option", {
        text: value.name,
        value: value.id.toString(),
      });
    const weekday = selectField(form, "Weekday");
    for (const [index, value] of WEEKDAYS.entries())
      weekday.createEl("option", { text: value, value: index.toString() });
    const hours = inputField(form, "Expected hours", "number", true);
    hours.min = "0.01";
    hours.step = "0.01";
    const startTime = inputField(
      form,
      "Scheduled start (optional)",
      "time",
      false,
    );
    const effectiveStart = inputField(form, "Effective start", "date", true);
    effectiveStart.value = localDateTime().date;
    const note = inputField(form, "Note (optional)", "text", false);
    const save = form.createEl("button", {
      text: "Save work schedule",
      cls: "mod-cta",
      attr: { type: "submit" },
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      save.disabled = true;
      void Promise.resolve()
        .then(async () => {
          const expectedMinutes = Math.round(Number(hours.value) * 60);
          await this.schedules.save({
            incomeSourceId: Number(source.value),
            weekday: Number(weekday.value),
            expectedMinutes,
            startTime: startTime.value === "" ? null : startTime.value,
            effectiveStart: effectiveStart.value,
            note: note.value,
          });
          await this.saved();
          new Notice("✓ Work schedule saved");
          await this.render();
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

function selectField(form: HTMLElement, label: string): HTMLSelectElement {
  const wrapper = form.createDiv();
  wrapper.createEl("label", { text: label });
  return wrapper.createEl("select");
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Work schedule could not be saved.";
}
