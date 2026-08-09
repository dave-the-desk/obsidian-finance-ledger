import {
  normalizeMerchantName,
  type MerchantChoice,
} from "../expense/merchant-service";

const NEW_MERCHANT_VALUE = "new";
const EXISTING_MERCHANT_PREFIX = "merchant:";

export class MerchantPicker {
  private readonly select: HTMLSelectElement;
  private readonly customWrapper: HTMLDivElement;
  private readonly custom: HTMLInputElement;
  private readonly choices: readonly MerchantChoice[];

  constructor(
    form: HTMLElement,
    choices: readonly MerchantChoice[],
    suggestedName: string | null,
  ) {
    this.choices = choices;
    const wrapper = form.createDiv();
    wrapper.createEl("label", { text: "Merchant name (optional)" });
    this.select = wrapper.createEl("select");
    this.select.createEl("option", { text: "No merchant", value: "" });
    for (const [index, merchant] of choices.entries()) {
      this.select.createEl("option", {
        text: merchant.name,
        value: `${EXISTING_MERCHANT_PREFIX}${index.toString()}`,
      });
    }
    this.select.createEl("option", {
      text: "+ Add a new merchant…",
      value: NEW_MERCHANT_VALUE,
    });

    this.customWrapper = wrapper.createDiv({ cls: "finance-ledger-nested" });
    this.customWrapper.createEl("label", { text: "New merchant name" });
    this.custom = this.customWrapper.createEl("input", {
      attr: {
        type: "text",
        maxlength: "120",
        placeholder: "Enter a reusable merchant",
      },
    });

    const suggested = findChoiceIndex(choices, suggestedName);
    if (suggested !== null) {
      this.select.value = `${EXISTING_MERCHANT_PREFIX}${suggested.toString()}`;
    } else if (suggestedName !== null && suggestedName.trim().length > 0) {
      this.select.value = NEW_MERCHANT_VALUE;
      this.custom.value = suggestedName;
    }
    this.select.addEventListener("change", () => this.update());
    this.update();
  }

  resolveMerchantName(): string | null {
    if (this.select.value === "") return null;
    if (this.select.value === NEW_MERCHANT_VALUE) {
      if (this.custom.value.trim().length === 0)
        throw new Error("Enter the new merchant name.");
      return this.custom.value;
    }
    if (!this.select.value.startsWith(EXISTING_MERCHANT_PREFIX))
      throw new Error("Choose a valid merchant.");
    const index = Number(
      this.select.value.slice(EXISTING_MERCHANT_PREFIX.length),
    );
    const merchant = this.choices[index];
    if (!Number.isSafeInteger(index) || merchant === undefined)
      throw new Error("Choose a valid merchant.");
    return merchant.name;
  }

  private update(): void {
    const custom = this.select.value === NEW_MERCHANT_VALUE;
    this.customWrapper.toggle(custom);
    this.custom.required = custom;
  }
}

function findChoiceIndex(
  choices: readonly MerchantChoice[],
  suggestedName: string | null,
): number | null {
  if (suggestedName === null || suggestedName.trim().length === 0) return null;
  const normalized = normalizeMerchantName(suggestedName);
  const index = choices.findIndex(
    (merchant) => merchant.normalizedName === normalized,
  );
  return index < 0 ? null : index;
}
