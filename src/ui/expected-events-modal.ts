import { Modal, Notice, type App } from "obsidian";
import { localDateTime } from "../dates";
import { formatCents, parseMoneyToCents } from "../money";
import type { ExpectedEventService } from "../obligations/expected-event-service";
import type { ExpectedIncomePlanAllocation, ObligationCadence } from "../types";
import { installMobileModalBehavior } from "./mobile-modal";

export class ExpectedEventsModal extends Modal {
  private removeMobileBehavior: (() => void) | null = null;

  constructor(
    app: App,
    private readonly events: ExpectedEventService,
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
    const [obligations, income] = await Promise.all([
      this.events.obligations(),
      this.events.incomeEvents(),
    ]);
    const content = this.contentEl;
    content.empty();
    content.createEl("h2", { text: "Configure Expected Events" });
    content.createEl("p", {
      text: "Expectations never create transactions. An obligation with no anchor date stays documented without producing a missing-payment alert.",
    });
    content.createEl("h3", { text: "Recurring Obligations" });
    for (const obligation of obligations) {
      const form = content.createEl("form", { cls: "finance-ledger-grid" });
      form.createEl("h4", { text: obligation.name });
      const name = textField(form, "Name", obligation.name, true);
      const cadence = selectField(form, "Cadence", [
        "WEEKLY",
        "BIWEEKLY",
        "MONTHLY",
        "CUSTOM",
      ]);
      cadence.value = obligation.cadence;
      const interval = numberField(
        form,
        "Custom interval days",
        obligation.intervalDays,
        false,
      );
      const anchor = textField(
        form,
        "Schedule anchor",
        obligation.anchorDate ?? "",
        false,
        "date",
      );
      const amount = moneyField(
        form,
        "Expected amount",
        obligation.expectedAmountCents,
      );
      const tolerance = moneyField(
        form,
        "Amount tolerance",
        obligation.amountToleranceCents,
      );
      const before = numberField(
        form,
        "Window days before",
        obligation.windowBeforeDays,
        true,
      );
      const after = numberField(
        form,
        "Window days after",
        obligation.windowAfterDays,
        true,
      );
      const merchant = textField(
        form,
        "Merchant match (optional)",
        obligation.merchantPattern ?? "",
        false,
      );
      submitButton(form, "Save obligation", async () => {
        await this.events.saveObligation({
          id: obligation.id,
          name: name.value,
          cadence: cadence.value as ObligationCadence,
          intervalDays: interval.value === "" ? null : Number(interval.value),
          anchorDate: anchor.value === "" ? null : anchor.value,
          expectedAmountCents: parseMoneyToCents(amount.value),
          amountToleranceCents: parseMoneyToCents(tolerance.value),
          windowBeforeDays: Number(before.value),
          windowAfterDays: Number(after.value),
          accountId: obligation.accountId,
          expenseCategoryId: obligation.expenseCategoryId,
          merchantPattern: merchant.value,
          active: obligation.active,
        });
        await this.finish(`${name.value} expectation saved`);
      });
    }
    const newObligation = content.createEl("form", {
      cls: "finance-ledger-grid",
    });
    newObligation.createEl("h4", { text: "Add Recurring Obligation" });
    const newObligationName = textField(newObligation, "Name", "", true);
    const newCadence = selectField(newObligation, "Cadence", [
      "WEEKLY",
      "BIWEEKLY",
      "MONTHLY",
      "CUSTOM",
    ]);
    const newInterval = numberField(
      newObligation,
      "Custom interval days",
      null,
      false,
    );
    const newAnchor = textField(
      newObligation,
      "Schedule anchor (optional)",
      "",
      false,
      "date",
    );
    const newObligationAmount = moneyField(newObligation, "Expected amount", 0);
    const newObligationTolerance = moneyField(
      newObligation,
      "Amount tolerance",
      0,
    );
    const newBefore = numberField(newObligation, "Window days before", 0, true);
    const newAfter = numberField(newObligation, "Window days after", 0, true);
    const newMerchant = textField(
      newObligation,
      "Merchant match (optional)",
      "",
      false,
    );
    submitButton(newObligation, "Add obligation", async () => {
      await this.events.saveObligation({
        name: newObligationName.value,
        cadence: newCadence.value as ObligationCadence,
        intervalDays:
          newInterval.value === "" ? null : Number(newInterval.value),
        anchorDate: newAnchor.value === "" ? null : newAnchor.value,
        expectedAmountCents: parseMoneyToCents(newObligationAmount.value),
        amountToleranceCents: parseMoneyToCents(newObligationTolerance.value),
        windowBeforeDays: Number(newBefore.value),
        windowAfterDays: Number(newAfter.value),
        merchantPattern: newMerchant.value,
        active: true,
      });
      await this.finish(`${newObligationName.value} expectation added`);
    });

    content.createEl("h3", { text: "Expected Income & Assistance" });
    for (const value of income) {
      const form = content.createEl("form", { cls: "finance-ledger-grid" });
      form.createEl("h4", { text: value.name });
      const name = textField(form, "Name", value.name, true);
      const source = textField(
        form,
        "Ledger source name",
        value.sourceName ?? "",
        false,
      );
      const type = selectField(form, "Income type", [
        "Any",
        "Work",
        "Tips",
        "Reimbursement",
        "Freelance",
        "Gift",
        "Refund",
        "Other",
      ]);
      type.selectedIndex = value.incomeType ?? 0;
      const amount = moneyField(
        form,
        "Expected amount",
        value.expectedAmountCents,
      );
      const tolerance = moneyField(
        form,
        "Amount tolerance",
        value.amountToleranceCents,
      );
      const start = textField(
        form,
        "Window start",
        value.windowStart ?? "",
        false,
        "date",
      );
      const end = textField(
        form,
        "Window end",
        value.windowEnd ?? "",
        false,
        "date",
      );
      const allocation = selectField(form, "Plan allocation", [
        "PAYOFF",
        "CUSHION",
        "OBLIGATION",
        "UNALLOCATED",
      ]);
      allocation.value = value.planAllocation;
      submitButton(form, "Save expected income", async () => {
        await this.events.saveIncomeEvent({
          id: value.id,
          name: name.value,
          sourceName: source.value,
          incomeType: type.selectedIndex === 0 ? null : type.selectedIndex,
          expectedAmountCents: parseMoneyToCents(amount.value),
          amountToleranceCents: parseMoneyToCents(tolerance.value),
          windowStart: start.value === "" ? null : start.value,
          windowEnd: end.value === "" ? null : end.value,
          oneTime: value.oneTime,
          planAllocation: allocation.value as ExpectedIncomePlanAllocation,
          active: value.active,
        });
        await this.finish(`${name.value} expectation saved`);
      });
    }
    const newIncome = content.createEl("form", {
      cls: "finance-ledger-grid",
    });
    newIncome.createEl("h4", { text: "Add Expected Income" });
    const newIncomeName = textField(newIncome, "Name", "", true);
    const newSource = textField(
      newIncome,
      "Ledger source name (optional)",
      "",
      false,
    );
    const newIncomeType = selectField(newIncome, "Income type", [
      "Any",
      "Work",
      "Tips",
      "Reimbursement",
      "Freelance",
      "Gift",
      "Refund",
      "Other",
    ]);
    const newIncomeAmount = moneyField(newIncome, "Expected amount", 0);
    const newIncomeTolerance = moneyField(newIncome, "Amount tolerance", 0);
    const newIncomeStart = textField(
      newIncome,
      "Window start (optional)",
      "",
      false,
      "date",
    );
    const newIncomeEnd = textField(
      newIncome,
      "Window end (optional)",
      "",
      false,
      "date",
    );
    const newIncomeAllocation = selectField(newIncome, "Plan allocation", [
      "PAYOFF",
      "CUSHION",
      "OBLIGATION",
      "UNALLOCATED",
    ]);
    newIncomeAllocation.value = "UNALLOCATED";
    const oneTime = checkboxField(newIncome, "One-time income", true);
    submitButton(newIncome, "Add expected income", async () => {
      await this.events.saveIncomeEvent({
        name: newIncomeName.value,
        sourceName: newSource.value,
        incomeType:
          newIncomeType.selectedIndex === 0
            ? null
            : newIncomeType.selectedIndex,
        expectedAmountCents: parseMoneyToCents(newIncomeAmount.value),
        amountToleranceCents: parseMoneyToCents(newIncomeTolerance.value),
        windowStart: newIncomeStart.value === "" ? null : newIncomeStart.value,
        windowEnd: newIncomeEnd.value === "" ? null : newIncomeEnd.value,
        oneTime: oneTime.checked,
        planAllocation:
          newIncomeAllocation.value as ExpectedIncomePlanAllocation,
        active: true,
      });
      await this.finish(`${newIncomeName.value} expectation added`);
    });

    content.createEl("h3", { text: "Canceled Charge Watch" });
    const watch = content.createEl("form", { cls: "finance-ledger-grid" });
    const watchName = textField(watch, "Name", "", true);
    const pattern = textField(watch, "Merchant contains", "", true);
    const canceledOn = textField(
      watch,
      "Canceled on",
      localDateTime().date,
      true,
      "date",
    );
    const note = textField(watch, "Note (optional)", "", false);
    submitButton(watch, "Add canceled-charge watch", async () => {
      await this.events.saveCanceledCharge(
        watchName.value,
        pattern.value,
        canceledOn.value,
        true,
        note.value,
      );
      await this.finish("Canceled-charge watch added");
    });
  }

  private async finish(message: string): Promise<void> {
    await this.saved();
    new Notice(`✓ ${message}`);
    await this.render();
  }
}

function textField(
  form: HTMLElement,
  label: string,
  value: string,
  required: boolean,
  type = "text",
): HTMLInputElement {
  const wrapper = form.createDiv();
  wrapper.createEl("label", { text: label });
  const input = wrapper.createEl("input", { attr: { type } });
  input.required = required;
  input.value = value;
  return input;
}

function moneyField(
  form: HTMLElement,
  label: string,
  cents: number,
): HTMLInputElement {
  const input = textField(form, label, formatCents(cents), true);
  input.inputMode = "decimal";
  return input;
}

function numberField(
  form: HTMLElement,
  label: string,
  value: number | null,
  required: boolean,
): HTMLInputElement {
  const input = textField(
    form,
    label,
    value?.toString() ?? "",
    required,
    "number",
  );
  input.min = "0";
  input.step = "1";
  return input;
}

function selectField(
  form: HTMLElement,
  label: string,
  values: readonly string[],
): HTMLSelectElement {
  const wrapper = form.createDiv();
  wrapper.createEl("label", { text: label });
  const select = wrapper.createEl("select");
  for (const value of values) select.createEl("option", { text: value, value });
  return select;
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

function submitButton(
  form: HTMLFormElement,
  label: string,
  action: () => Promise<void>,
): void {
  const button = form.createEl("button", {
    text: label,
    attr: { type: "submit" },
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    button.disabled = true;
    void Promise.resolve()
      .then(action)
      .catch((error: unknown) => {
        new Notice(errorMessage(error));
        button.disabled = false;
      });
  });
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Expected-event configuration could not be saved.";
}
