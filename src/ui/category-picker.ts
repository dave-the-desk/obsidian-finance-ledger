import type { ExpenseCategoryService } from "../expense/category-service";
import type { ExpenseCategory } from "../types";

const NEW_CATEGORY_VALUE = "new";

export class CategoryPicker {
  private readonly select: HTMLSelectElement;
  private readonly customWrapper: HTMLDivElement;
  private readonly custom: HTMLInputElement;

  constructor(
    form: HTMLElement,
    private readonly categories: ExpenseCategoryService,
    choices: readonly ExpenseCategory[],
    suggestedName: string | null,
  ) {
    const wrapper = form.createDiv();
    wrapper.createEl("label", { text: "Category" });
    this.select = wrapper.createEl("select", { attr: { required: true } });
    this.select.createEl("option", {
      text: "Choose a category",
      value: "",
    });
    for (const category of choices) {
      this.select.createEl("option", {
        text: category.name,
        value: category.id.toString(),
      });
    }
    this.select.createEl("option", {
      text: "+ Add a new category…",
      value: NEW_CATEGORY_VALUE,
    });
    const suggested = choices.find(
      ({ name }) =>
        name.toLocaleLowerCase("en-US") ===
        suggestedName?.toLocaleLowerCase("en-US"),
    );
    this.select.value = suggested?.id.toString() ?? "";

    this.customWrapper = wrapper.createDiv({ cls: "finance-ledger-nested" });
    this.customWrapper.createEl("label", { text: "New category name" });
    this.custom = this.customWrapper.createEl("input", {
      attr: {
        type: "text",
        maxlength: "80",
        placeholder: "Enter a reusable category",
      },
    });
    this.select.addEventListener("change", () => this.update());
    this.update();
  }

  setDefaultCategory(name: string): void {
    const option = [...this.select.options].find(
      ({ text }) =>
        text.toLocaleLowerCase("en-US") === name.toLocaleLowerCase("en-US"),
    );
    if (option !== undefined) this.select.value = option.value;
    this.update();
  }

  validateSelection(): void {
    if (this.select.value === "")
      throw new Error("Choose an expense category.");
    if (
      this.select.value === NEW_CATEGORY_VALUE &&
      this.custom.value.trim().length === 0
    ) {
      throw new Error("Enter the new expense category name.");
    }
  }

  async resolveCategoryId(): Promise<number> {
    this.validateSelection();
    if (this.select.value === NEW_CATEGORY_VALUE) {
      return (await this.categories.getOrCreate(this.custom.value)).id;
    }
    const id = Number(this.select.value);
    if (!Number.isSafeInteger(id) || id < 1)
      throw new Error("Choose a valid expense category.");
    return id;
  }

  private update(): void {
    const custom = this.select.value === NEW_CATEGORY_VALUE;
    this.customWrapper.toggle(custom);
    this.custom.required = custom;
  }
}
