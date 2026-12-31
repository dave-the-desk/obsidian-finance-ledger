import { Modal, Notice, type App } from "obsidian";
import type { BudgetMappingService } from "../budget/budget-mapping-service";
import { localDateTime } from "../dates";
import { BudgetBucketCode } from "../types";
import { installMobileModalBehavior } from "./mobile-modal";

const BUCKET_LABELS: Readonly<Record<BudgetBucketCode, string>> = {
  [BudgetBucketCode.Gas]: "Gas",
  [BudgetBucketCode.Food]: "Food",
  [BudgetBucketCode.Miscellaneous]: "Miscellaneous",
  [BudgetBucketCode.Fixed]: "Fixed",
  [BudgetBucketCode.Excluded]: "Excluded",
};

export class BudgetMappingModal extends Modal {
  private removeMobileBehavior: (() => void) | null = null;

  constructor(
    app: App,
    private readonly mappings: BudgetMappingService,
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
    const effectiveDate = localDateTime().date;
    const mappings = await this.mappings.list(effectiveDate);
    const content = this.contentEl;
    content.empty();
    content.createEl("h2", { text: "Manage Budget Mappings" });
    content.createEl("p", {
      text: "Expense categories remain detailed. These mappings determine which weekly budget bucket each expense affects.",
    });
    for (const mapping of mappings) {
      const row = content.createDiv({ cls: "finance-ledger-grid" });
      row.createEl("h3", { text: mapping.categoryName });
      const select = row.createEl("select");
      select.createEl("option", { text: "Choose bucket", value: "" });
      for (const code of Object.values(BudgetBucketCode)) {
        select.createEl("option", { text: BUCKET_LABELS[code], value: code });
      }
      select.value = mapping.bucketCode ?? "";
      const save = row.createEl("button", {
        text: "Save mapping",
        attr: { type: "button" },
      });
      save.addEventListener("click", () => {
        const code = select.value;
        if (!isBucketCode(code)) {
          new Notice("Choose a budget bucket.");
          return;
        }
        save.disabled = true;
        void this.mappings
          .setMapping(mapping.categoryId, code, effectiveDate)
          .then(() => {
            new Notice(`✓ ${mapping.categoryName} → ${BUCKET_LABELS[code]}`);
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

function isBucketCode(value: string): value is BudgetBucketCode {
  return new Set<string>(Object.values(BudgetBucketCode)).has(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Budget mapping could not be saved.";
}
