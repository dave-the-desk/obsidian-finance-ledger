import { Component, MarkdownRenderer, Modal, Notice } from "obsidian";
import type { App } from "obsidian";

export class DashboardModal extends Modal {
  private readonly renderer = new Component();

  constructor(
    app: App,
    private readonly markdown: string,
    private readonly editPlan: (() => void) | null = null,
  ) {
    super(app);
  }

  override onOpen(): void {
    this.modalEl.addClass("finance-ledger-modal");
    this.contentEl.addClass("finance-ledger-dashboard");
    this.renderer.load();
    if (this.editPlan !== null) {
      const edit = this.contentEl.createEl("button", {
        text: "Edit monthly plan",
        cls: "mod-cta",
      });
      edit.addEventListener("click", () => {
        this.close();
        this.editPlan?.();
      });
    }
    void MarkdownRenderer.render(
      this.app,
      this.markdown,
      this.contentEl,
      "Finance Dashboard.md",
      this.renderer,
    ).catch((error: unknown) => {
      new Notice(
        error instanceof Error
          ? error.message
          : "Dashboard could not be rendered.",
      );
      this.close();
    });
  }

  override onClose(): void {
    this.renderer.unload();
    this.contentEl.empty();
  }
}
