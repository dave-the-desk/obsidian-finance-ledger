import { localDateTime } from "../dates";
import type { ItemizedExpenseItemInput, ParsedReceipt } from "../types";
import { receiptItemTotalCents } from "./receipt-item-pricing";

export interface ReceiptExpenseDraft {
  readonly transactionDate: string;
  readonly transactionTime: string | null;
  readonly suggestedMerchantName: string | null;
  readonly items: readonly ItemizedExpenseItemInput[];
  readonly taxCents: number;
  readonly purchaseTipCents: number | null;
  readonly discountCents: number | null;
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
      purchaseTipCents: null,
      discountCents: null,
      suggestedCategoryName: null,
    };
  }

  const taxCents = parsed.purchaseTaxCents ?? 0;
  const purchaseTipCents = parsed.purchaseTipCents;
  const discountCents = parsed.discountCents;
  const items: ItemizedExpenseItemInput[] = parsed.items.map((item) => {
    const quantity = item[1];
    const unitPriceCents = item[2] ?? Math.round(item[3] / quantity);
    return {
      name: item[0],
      quantity,
      unitPriceCents,
      priceCents: receiptItemTotalCents(quantity, unitPriceCents),
    };
  });
  const itemSum = items.reduce((sum, item) => sum + item.priceCents, 0);
  const targetSubtotal = Math.max(
    0,
    parsed.amountCents === null
      ? (parsed.subtotalCents ?? itemSum)
      : parsed.amountCents -
          taxCents -
          (purchaseTipCents ?? 0) +
          (discountCents ?? 0),
  );
  const adjustment = targetSubtotal - itemSum;
  if (items.length === 0 && targetSubtotal > 0) {
    items.push({
      name: "Receipt purchase",
      quantity: 1,
      unitPriceCents: targetSubtotal,
      priceCents: targetSubtotal,
    });
  } else if (adjustment !== 0) {
    items.push({
      name: "Receipt adjustment",
      quantity: 1,
      unitPriceCents: adjustment,
      priceCents: adjustment,
    });
  }
  return {
    transactionDate: parsed.transactionDate ?? localDateTime(now).date,
    transactionTime: parsed.transactionTime,
    suggestedMerchantName: parsed.merchant,
    items,
    taxCents,
    purchaseTipCents,
    discountCents,
    suggestedCategoryName: parsed.suggestedCategoryName,
  };
}
