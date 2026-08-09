import { Modal } from "obsidian";
import type { App } from "obsidian";

export class ExpenseEntryChoiceModal extends Modal {
  constructor(
    app: App,
    private readonly scan: () => void,
    private readonly manual: () => void,
  ) {
    super(app);
  }

  override onOpen(): void {
    this.modalEl.addClass("finance-ledger-modal");
    this.contentEl.createEl("h2", { text: "Log a Purchase" });
    this.contentEl.createEl("p", {
      text: "Scan a receipt with the camera, or enter the same itemized information manually.",
    });
    const actions = this.contentEl.createDiv({ cls: "finance-ledger-choice" });
    const scan = actions.createEl("button", {
      text: "Scan receipt",
      cls: "mod-cta",
    });
    scan.addEventListener("click", () => {
      this.close();
      this.scan();
    });
    const manual = actions.createEl("button", { text: "Add manually" });
    manual.addEventListener("click", () => {
      this.close();
      this.manual();
    });
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}
