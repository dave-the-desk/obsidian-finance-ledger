import { Modal, Notice, type App } from "obsidian";
import type {
  RecentTransactionService,
  RecentTransactionFilter,
} from "../analytics/recent-transaction-service";
import { formatCents } from "../money";
import { ClearingStatus, type RecentTransaction } from "../types";

const FILTERS: ReadonlyArray<{
  readonly value: RecentTransactionFilter;
  readonly label: string;
}> = [
  { value: "ALL", label: "All" },
  { value: "EXPENSES", label: "Expenses" },
  { value: "INCOME", label: "Income" },
  { value: "TRANSFERS", label: "Transfers" },
  { value: "PENDING", label: "Pending" },
  { value: "THIS_WEEK", label: "This Week" },
  { value: "THIS_MONTH", label: "This Month" },
];

export class RecentTransactionsModal extends Modal {
  constructor(
    app: App,
    private readonly recent: RecentTransactionService,
  ) {
    super(app);
  }

  override onOpen(): void {
    const content = this.contentEl;
    content.empty();
    content.createEl("h2", { text: "Recent Transactions" });
    content.createEl("p", {
      text: "Transfers and debt payments remain distinct from economic expenses.",
    });
    const wrapper = content.createDiv();
    wrapper.createEl("label", { text: "Filter" });
    const filter = wrapper.createEl("select");
    for (const option of FILTERS)
      filter.createEl("option", {
        value: option.value,
        text: option.label,
      });
    const results = content.createDiv();
    const render = () => {
      results.empty();
      results.createEl("p", { text: "Loading…" });
      void this.recent
        .list(100, filter.value as RecentTransactionFilter)
        .then((values) => renderTransactions(results, values))
        .catch((error: unknown) => {
          results.empty();
          new Notice(errorMessage(error));
        });
    };
    filter.addEventListener("change", render);
    render();
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}

function renderTransactions(
  content: HTMLElement,
  values: readonly RecentTransaction[],
): void {
  content.empty();
  if (values.length === 0) {
    content.createEl("p", { text: "No matching transactions." });
    return;
  }
  const table = content.createEl("table");
  const header = table.createEl("thead").createEl("tr");
  for (const label of [
    "Date",
    "Merchant / Source",
    "Account",
    "Type",
    "Category",
    "Bucket",
    "Amount",
    "Clearing",
  ])
    header.createEl("th", { text: label });
  const body = table.createEl("tbody");
  for (const value of values) {
    const row = body.createEl("tr");
    row.createEl("td", { text: value.transactionDate });
    row.createEl("td", { text: value.displayName });
    row.createEl("td", { text: value.accountName });
    row.createEl("td", { text: value.type });
    row.createEl("td", { text: value.categoryName ?? "—" });
    row.createEl("td", { text: value.budgetBucket ?? "—" });
    row.createEl("td", { text: signedAmount(value) });
    row.createEl("td", { text: clearingLabel(value.clearingStatus) });
  }
}

function signedAmount(value: RecentTransaction): string {
  if (value.type === "EXPENSE") return `-${formatCents(value.amountCents)}`;
  if (value.type === "INCOME") return `+${formatCents(value.amountCents)}`;
  return formatCents(value.amountCents);
}

function clearingLabel(value: ClearingStatus): string {
  return value === ClearingStatus.Pending
    ? "Pending"
    : value === ClearingStatus.Posted
      ? "Posted"
      : value === ClearingStatus.Reconciled
        ? "Reconciled"
        : "Unknown";
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Recent transactions could not be loaded.";
}
