import { Modal, Notice, type App } from "obsidian";

export class PossibleDuplicateExpenseModal extends Modal {
  constructor(
    app: App,
    private readonly keepBoth: () => Promise<void>,
    private readonly updateExisting: () => Promise<void>,
    private readonly canceled: () => void,
  ) {
    super(app);
  }

  override onOpen(): void {
    this.modalEl.addClass("finance-ledger-modal");
    this.contentEl.createEl("h2", { text: "Possible Duplicate" });
    this.contentEl.createEl("p", {
      text: "An expense with the same account, date, amount, merchant, and similar time is already present.",
    });
    const actions = this.contentEl.createDiv({ cls: "finance-ledger-choice" });
    button(actions, "Keep Both", "mod-cta", () => this.run(this.keepBoth));
    button(actions, "Update Existing", "", () => this.run(this.updateExisting));
    button(actions, "Cancel", "", () => {
      this.canceled();
      this.close();
    });
  }

  override onClose(): void {
    this.contentEl.empty();
  }

  private run(action: () => Promise<void>): void {
    for (const element of Array.from(this.contentEl.querySelectorAll("button")))
      element.disabled = true;
    void action()
      .then(() => this.close())
      .catch((error: unknown) => {
        new Notice(errorMessage(error));
        for (const element of Array.from(
          this.contentEl.querySelectorAll("button"),
        ))
          element.disabled = false;
      });
  }
}

function button(
  parent: HTMLElement,
  label: string,
  cls: string,
  action: () => void,
): void {
  const element = parent.createEl("button", { text: label, cls });
  element.addEventListener("click", action);
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Duplicate resolution could not be completed.";
}
