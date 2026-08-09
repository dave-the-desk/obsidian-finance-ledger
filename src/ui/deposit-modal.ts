import { Modal, Notice } from "obsidian";
import type { App } from "obsidian";
import { localDateTime } from "../dates";
import type { DepositService } from "../deposit/deposit-service";
import { SubmissionGate } from "../deposit/submission-gate";
import { allIncomeTypes, incomeTypeLabel, isIncomeType } from "../income-type";
import { formatCents, parseMoneyToCents } from "../money";
import type { SourceService } from "../sources/source-service";
import type { DepositSourceSelection, IncomeType } from "../types";
import { installMobileModalBehavior } from "./mobile-modal";

const NEW_SOURCE_VALUE = "new";

export class DepositModal extends Modal {
  private readonly gate = new SubmissionGate();
  private removeMobileBehavior: (() => void) | null = null;

  constructor(
    app: App,
    private readonly deposits: DepositService,
    private readonly sources: SourceService,
    private readonly fixedType: IncomeType | null,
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
    const content = this.contentEl;
    content.empty();
    content.createEl("h2", {
      text:
        this.fixedType === null
          ? "Log Deposit"
          : `Log ${incomeTypeLabel(this.fixedType)} Deposit`,
    });
    const form = content.createEl("form", { cls: "finance-ledger-grid" });
    const amount = inputField(form, "Amount", "text", true);
    amount.inputMode = "decimal";
    amount.placeholder = "$0.00";

    const sourceWrapper = form.createDiv();
    sourceWrapper.createEl("label", { text: "Source" });
    const source = sourceWrapper.createEl("select", {
      attr: { required: true },
    });
    const existing = await this.sources.list(false, this.fixedType);
    for (const item of existing) {
      source.createEl("option", {
        text:
          this.fixedType === null
            ? `${item.name} — ${incomeTypeLabel(item.incomeType)}`
            : item.name,
        value: item.id.toString(),
      });
    }
    source.createEl("option", {
      text: "+ Add a new income source…",
      value: NEW_SOURCE_VALUE,
    });
    if (existing.length === 0) source.value = NEW_SOURCE_VALUE;

    const newSource = form.createDiv({ cls: "finance-ledger-nested" });
    const newName = inputField(newSource, "New source name", "text", false);
    newName.placeholder = "Enter the source name";
    const newType = selectField(newSource, "Income type");
    for (const type of allIncomeTypes()) {
      newType.createEl("option", {
        text: incomeTypeLabel(type),
        value: type.toString(),
      });
    }
    if (this.fixedType !== null) {
      newType.value = this.fixedType.toString();
      newType.parentElement?.hide();
    }
    const updateNewSource = (): void => {
      const isNew = source.value === NEW_SOURCE_VALUE;
      newSource.toggle(isNew);
      newName.required = isNew;
    };
    source.addEventListener("change", updateNewSource);
    updateNewSource();

    const defaults = localDateTime();
    const date = inputField(form, "Date", "date", true);
    date.value = defaults.date;
    const note = inputField(form, "Note (optional)", "text", false);
    const actions = form.createDiv({ cls: "finance-ledger-actions" });
    const save = actions.createEl("button", {
      text: "Save deposit",
      cls: "mod-cta",
      attr: { type: "submit" },
    });

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (this.gate.isActive) return;
      save.disabled = true;
      void this.gate
        .run(async () => {
          const selection = sourceSelection(
            source.value,
            newName.value,
            this.fixedType ?? Number(newType.value),
          );
          const result = await this.deposits.save({
            amountCents: parseMoneyToCents(amount.value),
            source: selection,
            transactionDate: date.value,
            transactionTime: localDateTime().time,
            note: note.value,
          });
          try {
            await this.saved();
          } catch (error) {
            new Notice(
              `Deposit saved, but dashboard refresh failed: ${errorMessage(error)}`,
            );
          }
          new Notice(
            `✓ ${incomeTypeLabel(result.incomeType)} deposit saved — ${result.source.name} — ${formatCents(result.amountCents)}`,
          );
          this.close();
        })
        .catch((error: unknown) => {
          new Notice(errorMessage(error));
          save.disabled = false;
        });
    });
    amount.focus();
  }
}

function sourceSelection(
  selected: string,
  newName: string,
  newType: number,
): DepositSourceSelection {
  if (selected === NEW_SOURCE_VALUE) {
    if (!isIncomeType(newType)) throw new Error("Choose an income type.");
    return { kind: "new", name: newName, incomeType: newType };
  }
  const sourceId = Number(selected);
  if (!Number.isSafeInteger(sourceId) || sourceId < 1)
    throw new Error("Choose an income source.");
  return { kind: "existing", sourceId };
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
  return error instanceof Error ? error.message : "Deposit could not be saved.";
}
