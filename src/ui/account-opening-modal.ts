import { Modal, Notice, type App } from "obsidian";
import type { AccountService } from "../accounts/account-service";
import { formatCents, parseMoneyToCents } from "../money";
import { AccountType, type AccountOpeningBalance } from "../types";
import { installMobileModalBehavior } from "./mobile-modal";

export class AccountOpeningModal extends Modal {
  private removeMobileBehavior: (() => void) | null = null;

  constructor(
    app: App,
    private readonly accounts: AccountService,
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
    const accounts = await this.accounts.list();
    const openings = new Map(
      (await this.accounts.openingBalances()).map((value) => [
        value.accountId,
        value,
      ]),
    );
    const content = this.contentEl;
    content.empty();
    content.createEl("h2", { text: "Configure Accounts" });
    content.createEl("p", {
      text: "Enter the actual balance for each account at the August 7 tracking baseline. Credit-card debt is entered as a positive balance.",
    });
    for (const account of accounts) {
      renderAccount(
        content,
        account.id,
        account.name,
        openings.get(account.id),
        async (date, balance, note) => {
          const result = await this.accounts.setOpeningBalance(
            account.id,
            date,
            parseMoneyToCents(balance),
            note,
          );
          await this.saved();
          new Notice(
            `✓ ${account.name} opening balance — ${formatCents(result.balanceCents)}`,
          );
        },
      );
    }
    this.renderNewAccountForm(content);
  }

  private renderNewAccountForm(content: HTMLElement): void {
    content.createEl("h3", { text: "Add Account" });
    const form = content.createEl("form", { cls: "finance-ledger-grid" });
    const name = inputField(form, "Account name", "text");
    const typeWrapper = form.createDiv();
    typeWrapper.createEl("label", { text: "Account type" });
    const type = typeWrapper.createEl("select");
    for (const [value, label] of [
      [AccountType.Checking, "Checking"],
      [AccountType.Cash, "Cash"],
      [AccountType.CreditCard, "Credit card"],
      [AccountType.Savings, "Savings"],
      [AccountType.OtherAsset, "Other asset"],
      [AccountType.OtherLiability, "Other liability"],
    ] as const) {
      type.createEl("option", { value, text: label });
    }
    const institution = inputField(form, "Institution (optional)", "text");
    institution.required = false;
    const liquid = checkboxField(
      form,
      "Include cleared balance in liquid cash",
      false,
    );
    const netWorth = checkboxField(form, "Include in net worth", true);
    const save = form.createEl("button", {
      text: "Add account",
      cls: "mod-cta",
      attr: { type: "submit" },
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      save.disabled = true;
      void this.accounts
        .create({
          name: name.value,
          accountType: type.value as AccountType,
          institution: institution.value,
          includeInLiquidCash: liquid.checked,
          includeInNetWorth: netWorth.checked,
        })
        .then(async (account) => {
          await this.saved();
          new Notice(`✓ ${account.name} added`);
          await this.render();
        })
        .catch((error: unknown) => {
          new Notice(errorMessage(error));
          save.disabled = false;
        });
    });
  }
}

function checkboxField(
  form: HTMLElement,
  label: string,
  checked: boolean,
): HTMLInputElement {
  const wrapper = form.createEl("label");
  const input = wrapper.createEl("input", { attr: { type: "checkbox" } });
  input.checked = checked;
  wrapper.appendText(` ${label}`);
  return input;
}

function renderAccount(
  content: HTMLElement,
  accountId: number,
  name: string,
  opening: AccountOpeningBalance | undefined,
  saveOpening: (date: string, balance: string, note: string) => Promise<void>,
): void {
  const section = content.createDiv({ cls: "finance-ledger-grid" });
  section.dataset.accountId = accountId.toString();
  section.createEl("h3", { text: name });
  const date = inputField(section, "Opening date", "date");
  date.value = opening?.openingDate ?? "2026-08-07";
  const balance = inputField(section, "Actual balance", "text");
  balance.inputMode = "decimal";
  balance.placeholder = "$0.00";
  if (opening !== undefined) balance.value = formatCents(opening.balanceCents);
  const note = inputField(section, "Note (optional)", "text");
  note.required = false;
  note.value = opening?.note ?? "";
  const save = section.createEl("button", {
    text:
      opening === undefined ? "Save opening balance" : "Update opening balance",
    cls: "mod-cta",
    attr: { type: "button" },
  });
  save.addEventListener("click", () => {
    save.disabled = true;
    void saveOpening(date.value, balance.value, note.value)
      .then(() => {
        save.disabled = false;
      })
      .catch((error: unknown) => {
        new Notice(errorMessage(error));
        save.disabled = false;
      });
  });
}

function inputField(
  form: HTMLElement,
  label: string,
  type: string,
): HTMLInputElement {
  const wrapper = form.createDiv();
  wrapper.createEl("label", { text: label });
  const input = wrapper.createEl("input", { attr: { type } });
  input.required = true;
  return input;
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Opening balance could not be saved.";
}
