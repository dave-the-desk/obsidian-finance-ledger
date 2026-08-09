import { Modal, Notice } from "obsidian";
import type { App } from "obsidian";
import { allIncomeTypes, incomeTypeLabel, isIncomeType } from "../income-type";
import type { SourceService } from "../sources/source-service";
import { type IncomeSource, type IncomeType } from "../types";
import { installMobileModalBehavior } from "./mobile-modal";

export class SourceManagerModal extends Modal {
  private removeMobileBehavior: (() => void) | null = null;

  constructor(
    app: App,
    private readonly sources: SourceService,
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
    const content = this.contentEl;
    content.empty();
    content.createEl("h2", { text: "Income Sources" });
    const addForm = content.createEl("form", { cls: "finance-ledger-grid" });
    const name = addForm.createEl("input", {
      attr: { type: "text", required: true, placeholder: "New source name" },
    });
    const incomeType = addForm.createEl("select");
    addIncomeTypeOptions(incomeType);
    const note = addForm.createEl("input", {
      attr: { type: "text", placeholder: "Optional note" },
    });
    const favoriteLabel = addForm.createEl("label", { text: " Favorite " });
    const favorite = favoriteLabel.createEl("input", {
      attr: { type: "checkbox" },
    });
    const add = addForm.createEl("button", {
      text: "+ Add source",
      attr: { type: "submit" },
    });
    addForm.addEventListener("submit", (event) => {
      event.preventDefault();
      add.disabled = true;
      void this.sources
        .getOrCreate({
          name: name.value,
          incomeType: requireIncomeType(Number(incomeType.value)),
          favorite: favorite.checked,
          note: note.value,
        })
        .then(() => this.render())
        .catch((error: unknown) => {
          add.disabled = false;
          new Notice(errorMessage(error));
        });
    });

    const list = content.createDiv({ cls: "finance-ledger-source-list" });
    for (const source of await this.sources.list(true))
      this.renderSource(list, source);
  }

  private renderSource(parent: HTMLElement, source: IncomeSource): void {
    const row = parent.createDiv({ cls: "finance-ledger-source-row" });
    const name = row.createEl("input", {
      value: source.name,
      attr: { type: "text" },
    });
    const incomeType = row.createEl("select");
    addIncomeTypeOptions(incomeType);
    incomeType.value = source.incomeType.toString();
    const note = row.createEl("input", {
      value: source.note ?? "",
      attr: { type: "text", placeholder: "Optional note" },
    });
    const metadata = row.createDiv({ cls: "finance-ledger-muted" });
    metadata.setText(
      `${incomeTypeLabel(source.incomeType)} · ${
        source.lastUsedAt === null
          ? "Never used"
          : `Last used ${new Date(source.lastUsedAt * 1000).toLocaleDateString()}`
      }`,
    );
    const favoriteLabel = row.createEl("label", { text: " Favorite " });
    const favorite = favoriteLabel.createEl("input", {
      attr: { type: "checkbox" },
    });
    favorite.checked = source.favorite;
    const activeLabel = row.createEl("label", { text: " Active " });
    const active = activeLabel.createEl("input", {
      attr: { type: "checkbox" },
    });
    active.checked = source.active;
    const save = row.createEl("button", {
      text: "Save",
      attr: { type: "button" },
    });
    save.addEventListener("click", () => {
      save.disabled = true;
      void this.sources
        .updateManagement(
          source.id,
          name.value,
          requireIncomeType(Number(incomeType.value)),
          favorite.checked,
          active.checked,
          note.value,
        )
        .then(() => this.render())
        .catch((error: unknown) => {
          save.disabled = false;
          new Notice(errorMessage(error));
        });
    });
  }
}

function addIncomeTypeOptions(select: HTMLSelectElement): void {
  for (const type of allIncomeTypes()) {
    select.createEl("option", {
      text: incomeTypeLabel(type),
      value: type.toString(),
    });
  }
}

function requireIncomeType(value: number): IncomeType {
  if (!isIncomeType(value)) throw new Error("Choose a valid income type.");
  return value;
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Income source could not be saved.";
}
