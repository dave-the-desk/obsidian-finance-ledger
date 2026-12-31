import { Modal, Notice, type App } from "obsidian";
import type { WorkSessionService } from "../work/work-session-service";
import { parseMoneyToCents } from "../money";
import { installMobileModalBehavior } from "./mobile-modal";

export class TipEntryModal extends Modal {
  private removeMobileBehavior: (() => void) | null = null;

  constructor(
    app: App,
    private readonly work: WorkSessionService,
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
    const sessions = await this.work.missingTipSessions();
    const content = this.contentEl;
    content.empty();
    content.createEl("h2", { text: "Log Tip Earnings" });
    if (sessions.length === 0) {
      content.createEl("p", { text: "No completed shifts are missing tips." });
      return;
    }
    const form = content.createEl("form", { cls: "finance-ledger-grid" });
    const session = selectField(form, "Completed shift");
    for (const value of sessions) {
      session.createEl("option", {
        text: `${value.workDate} · ${value.sourceName} · ${value.hoursWorked.toFixed(2)} hours`,
        value: value.sessionUuid,
      });
    }
    const tips = inputField(form, "Tips earned", "text", true);
    tips.inputMode = "decimal";
    tips.placeholder = "$0.00";
    const save = form.createEl("button", {
      text: "Save tips",
      cls: "mod-cta",
      attr: { type: "submit" },
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      save.disabled = true;
      void this.work
        .confirmTips(session.value, parseMoneyToCents(tips.value))
        .then(async () => {
          await this.saved();
          new Notice("✓ Tip earnings saved");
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

function selectField(form: HTMLElement, label: string): HTMLSelectElement {
  const wrapper = form.createDiv();
  wrapper.createEl("label", { text: label });
  return wrapper.createEl("select");
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Tips could not be saved.";
}
