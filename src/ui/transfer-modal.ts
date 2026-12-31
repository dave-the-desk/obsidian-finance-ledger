import { Modal, Notice, type App } from "obsidian";
import type { AccountService } from "../accounts/account-service";
import {
  DEFAULT_CHECKING_ACCOUNT,
  DEFAULT_CREDIT_CARD_ACCOUNT,
} from "../accounts/account-service";
import type { TransferService } from "../accounts/transfer-service";
import { localDateTime } from "../dates";
import { formatCents, parseMoneyToCents } from "../money";
import type { Account } from "../types";
import { SubmissionGate } from "../deposit/submission-gate";
import { installMobileModalBehavior } from "./mobile-modal";

export type TransferMode = "transfer" | "credit-card-payment";

export class TransferModal extends Modal {
  private readonly gate = new SubmissionGate();
  private removeMobileBehavior: (() => void) | null = null;

  constructor(
    app: App,
    private readonly accounts: AccountService,
    private readonly transfers: TransferService,
    private readonly mode: TransferMode,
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
    const available = (await this.accounts.list(false)).filter(
      (account) => account.active,
    );
    if (available.length < 2)
      throw new Error("At least two active accounts are required.");
    const defaults = defaultAccounts(available, this.mode);
    const content = this.contentEl;
    content.empty();
    content.createEl("h2", {
      text:
        this.mode === "credit-card-payment"
          ? "Pay Credit Card"
          : "Transfer Money",
    });
    const form = content.createEl("form", { cls: "finance-ledger-grid" });
    const source = accountSelect(form, "From", available, defaults.source.id);
    const destination = accountSelect(
      form,
      "To",
      available,
      defaults.destination.id,
    );
    if (this.mode === "credit-card-payment") {
      source.disabled = true;
      destination.disabled = true;
    }
    const amount = inputField(form, "Amount", "text", true);
    amount.inputMode = "decimal";
    amount.placeholder = "$0.00";
    const now = localDateTime();
    const date = inputField(form, "Date", "date", true);
    date.value = now.date;
    const time = inputField(form, "Time (optional)", "time", false);
    const note = inputField(form, "Note (optional)", "text", false);
    const actions = form.createDiv({ cls: "finance-ledger-actions" });
    const save = actions.createEl("button", {
      text:
        this.mode === "credit-card-payment" ? "Save payment" : "Save transfer",
      cls: "mod-cta",
      attr: { type: "submit" },
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (this.gate.isActive) return;
      save.disabled = true;
      void this.gate
        .run(async () => {
          const result = await this.transfers.save({
            sourceAccountId: Number(source.value),
            destinationAccountId: Number(destination.value),
            amountCents: parseMoneyToCents(amount.value),
            transactionDate: date.value,
            transactionTime: time.value === "" ? null : time.value,
            note: note.value,
          });
          try {
            await this.saved();
          } catch (error) {
            new Notice(
              `Transfer saved, but dashboard refresh failed: ${errorMessage(error)}`,
            );
          }
          new Notice(
            `✓ ${result.sourceAccount.name} → ${result.destinationAccount.name} — ${formatCents(result.amountCents)}`,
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

function defaultAccounts(
  accounts: readonly Account[],
  mode: TransferMode,
): { readonly source: Account; readonly destination: Account } {
  const source =
    mode === "credit-card-payment"
      ? accounts.find(
          ({ normalizedName }) => normalizedName === DEFAULT_CHECKING_ACCOUNT,
        )
      : accounts[0];
  const destination =
    mode === "credit-card-payment"
      ? accounts.find(
          ({ normalizedName }) =>
            normalizedName === DEFAULT_CREDIT_CARD_ACCOUNT,
        )
      : accounts.find(({ id }) => id !== source?.id);
  if (source === undefined || destination === undefined)
    throw new Error("The required transfer accounts are not configured.");
  return { source, destination };
}

function accountSelect(
  form: HTMLElement,
  label: string,
  accounts: readonly Account[],
  selectedId: number,
): HTMLSelectElement {
  const wrapper = form.createDiv();
  wrapper.createEl("label", { text: label });
  const select = wrapper.createEl("select");
  for (const account of accounts) {
    select.createEl("option", {
      text: account.name,
      value: account.id.toString(),
    });
  }
  select.value = selectedId.toString();
  return select;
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

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Transfer could not be saved.";
}
