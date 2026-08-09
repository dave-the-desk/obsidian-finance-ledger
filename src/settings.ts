import { Notice, PluginSettingTab, Setting } from "obsidian";
import type { App } from "obsidian";
import type FinanceLedgerPlugin from "./main";
import { SourceManagerModal } from "./ui/source-manager-modal";

export class FinanceLedgerSettingsTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: FinanceLedgerPlugin,
  ) {
    super(app, plugin);
  }

  override display(): void {
    this.containerEl.empty();
    this.containerEl.createEl("h2", { text: "Finance Ledger" });
    new Setting(this.containerEl)
      .setName("Income sources")
      .setDesc("Add, rename, favorite, or deactivate generic income sources.")
      .addButton((button) =>
        button
          .setButtonText("Manage")
          .setDisabled(!this.plugin.isWriter)
          .onClick(() => {
            void this.plugin
              .ready()
              .then(() => {
                new SourceManagerModal(
                  this.app,
                  this.plugin.sourceService,
                ).open();
              })
              .catch((error: unknown) => {
                new Notice(
                  error instanceof Error
                    ? error.message
                    : "Finance Ledger is not ready.",
                );
              });
          }),
      );
    new Setting(this.containerEl)
      .setName("Writer device")
      .setDesc(
        this.plugin.isWriter
          ? "This iOS device is the ledger writer."
          : "This device is read-only. Perform financial writes from the iPhone writer.",
      );
  }
}
