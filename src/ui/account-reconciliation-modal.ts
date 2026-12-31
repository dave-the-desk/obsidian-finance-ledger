import { Modal, Notice, type App } from "obsidian";
import type { AccountReconciliationService } from "../accounts/account-reconciliation-service";
import { localDateTime } from "../dates";
import { formatCents, parseMoneyToCents } from "../money";
import { installMobileModalBehavior } from "./mobile-modal";

export class AccountReconciliationModal extends Modal {
  private removeMobileBehavior: (() => void) | null = null;

  constructor(
    app: App,
    private readonly reconciliation: AccountReconciliationService,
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
    const accounts = await this.reconciliation.list();
    const today = localDateTime().date;
    const content = this.contentEl;
    content.empty();
    content.createEl("h2", { text: "Reconcile Accounts" });
    content.createEl("p", {
      text: "Enter the actual bank, cash, or issuer balance. A difference is recorded for investigation and never creates a transaction automatically.",
    });
    const toleranceForm = content.createEl("form", {
      cls: "finance-ledger-grid",
    });
    const tolerance = moneyField(
      toleranceForm,
      "Matched-balance tolerance",
      true,
    );
    tolerance.value = formatCents(accounts[0]?.toleranceCents ?? 500);
    const saveTolerance = toleranceForm.createEl("button", {
      text: "Save tolerance",
      attr: { type: "submit" },
    });
    toleranceForm.addEventListener("submit", (event) => {
      event.preventDefault();
      saveTolerance.disabled = true;
      void Promise.resolve()
        .then(() =>
          this.reconciliation.setTolerance(parseMoneyToCents(tolerance.value)),
        )
        .then(async () => {
          await this.saved();
          new Notice("✓ Reconciliation tolerance saved");
          await this.render();
        })
        .catch((error: unknown) => {
          new Notice(errorMessage(error));
          saveTolerance.disabled = false;
        });
    });

    for (const account of accounts) {
      const section = content.createDiv({ cls: "finance-ledger-grid" });
      section.createEl("h3", { text: account.accountName });
      section.createEl("p", {
        text: `Ledger: ${formatCents(account.calculatedBalanceCents)} · Last actual: ${account.lastActualBalanceCents === null ? "Not reconciled" : formatCents(account.lastActualBalanceCents)} · Difference: ${account.differenceCents === null ? "—" : formatSigned(account.differenceCents)}`,
      });
      const form = section.createEl("form", {
        cls: "finance-ledger-grid",
      });
      const date = inputField(form, "Balance date", "date", true);
      date.value = today;
      const balance = moneyField(form, "Actual balance", true);
      balance.placeholder = "$0.00";
      if (account.derivedActualBalanceCents !== null)
        balance.value = formatCents(account.derivedActualBalanceCents);
      const note = inputField(form, "Note (optional)", "text", false);
      const save = form.createEl("button", {
        text: "Save reconciliation",
        cls: "mod-cta",
        attr: { type: "submit" },
      });
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        save.disabled = true;
        void Promise.resolve()
          .then(() =>
            this.reconciliation.reconcile(
              account.accountId,
              date.value,
              parseMoneyToCents(balance.value),
              note.value,
            ),
          )
          .then(async (result) => {
            await this.saved();
            new Notice(
              `✓ ${account.accountName} reconciled — difference ${formatSigned(result.differenceCents ?? 0)}`,
            );
            await this.render();
          })
          .catch((error: unknown) => {
            new Notice(errorMessage(error));
            save.disabled = false;
          });
      });

      if (account.state === "DIFFERENCE") {
        const adjustment = section.createEl("details");
        adjustment.createEl("summary", {
          text: "Record reviewed reconciliation adjustment",
        });
        adjustment.createEl("p", {
          text: "Use only after investigating. Enter the signed effect on this account; the reason is retained in the audit trail.",
        });
        const adjustmentForm = adjustment.createEl("form", {
          cls: "finance-ledger-grid",
        });
        const effect = moneyField(
          adjustmentForm,
          "Signed account effect (+/−)",
          true,
        );
        effect.value = formatSigned(account.differenceCents ?? 0);
        const reason = inputField(
          adjustmentForm,
          "Reason after review",
          "text",
          true,
        );
        const adjustmentNote = inputField(
          adjustmentForm,
          "Note (optional)",
          "text",
          false,
        );
        const saveAdjustment = adjustmentForm.createEl("button", {
          text: "Record adjustment",
          attr: { type: "submit" },
        });
        adjustmentForm.addEventListener("submit", (event) => {
          event.preventDefault();
          saveAdjustment.disabled = true;
          void Promise.resolve()
            .then(() =>
              this.reconciliation.createAdjustment(
                account.accountId,
                today,
                parseMoneyToCents(effect.value),
                reason.value,
                adjustmentNote.value,
              ),
            )
            .then(async () => {
              await this.saved();
              new Notice("✓ Reviewed account adjustment recorded");
              await this.render();
            })
            .catch((error: unknown) => {
              new Notice(errorMessage(error));
              saveAdjustment.disabled = false;
            });
        });
      }
    }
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

function moneyField(
  form: HTMLElement,
  label: string,
  required: boolean,
): HTMLInputElement {
  const input = inputField(form, label, "text", required);
  input.inputMode = "decimal";
  return input;
}

function formatSigned(value: number): string {
  return value > 0 ? `+${formatCents(value)}` : formatCents(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Account reconciliation could not be saved.";
}
