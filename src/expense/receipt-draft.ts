import { localDateTime } from "../dates";
import type { ItemizedExpenseItemInput, ParsedReceipt } from "../types";

export interface ReceiptExpenseDraft {
  readonly transactionDate: string;
  readonly transactionTime: string | null;
  readonly suggestedMerchantName: string | null;
  readonly items: readonly ItemizedExpenseItemInput[];
  readonly taxCents: number;
  readonly suggestedCategoryName: string | null;
}

export function receiptExpenseDraft(
  parsed: ParsedReceipt | null,
  now = new Date(),
): ReceiptExpenseDraft {
  if (parsed === null) {
    const current = localDateTime(now);
    return {
      transactionDate: current.date,
      transactionTime: null,
      suggestedMerchantName: null,
      items: [],
      taxCents: 0,
      suggestedCategoryName: null,
    };
  }

  const taxCents = parsed.purchaseTaxCents ?? 0;
  const items: ItemizedExpenseItemInput[] = parsed.items.map((item) => ({
    name: item[1] === 1 ? item[0] : `${item[0]} (${item[1].toString()})`,
    priceCents: item[3],
  }));
  const itemSum = items.reduce((sum, item) => sum + item.priceCents, 0);
  const targetSubtotal = Math.max(
    0,
    (parsed.amountCents ?? parsed.subtotalCents ?? itemSum) - taxCents,
  );
  const adjustment = targetSubtotal - itemSum;
  if (items.length === 0 && targetSubtotal > 0) {
    items.push({ name: "Receipt purchase", priceCents: targetSubtotal });
  } else if (adjustment !== 0) {
    items.push({ name: "Receipt adjustment", priceCents: adjustment });
  }
  return {
    transactionDate: parsed.transactionDate ?? localDateTime(now).date,
    transactionTime: parsed.transactionTime,
    suggestedMerchantName: parsed.merchant,
    items,
    taxCents,
    suggestedCategoryName: parsed.suggestedCategoryName,
  };
}
