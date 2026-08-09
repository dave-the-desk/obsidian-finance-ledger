export const INITIAL_EXPENSE_CATEGORY_NAMES = [
  "Groceries",
  "Gas",
  "Credit Card Payment",
  "Rent",
] as const;

export function categorizeReceipt(
  merchant: string | null,
  lines: readonly string[],
): string | null {
  const corpus = `${merchant ?? ""}\n${lines.join("\n")}`.toLocaleUpperCase(
    "en-US",
  );
  if (
    /\b(?:CHEVRON|SHELL|EXXON|MOBIL|ARCO|FUEL|GALLON|[GB]ALL(?:O|E)NS?|UNLEADED|PUMP)\b/u.test(
      corpus,
    )
  ) {
    return "Gas";
  }
  if (
    /\b(?:SAFEWAY|COSTCO|WHOLESALE|GROCERY|MARKET|SUPERMARKET|WHOLE FOODS|TRADER JOE|PRODUCE)\b/u.test(
      corpus,
    )
  ) {
    return "Groceries";
  }
  return null;
}
