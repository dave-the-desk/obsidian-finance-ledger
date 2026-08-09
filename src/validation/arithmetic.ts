import type { ReceiptItem, ReceiptValidation } from "../types";
import { AMOUNT_PLAUSIBILITY } from "../constants";
import { isReasonableReceiptDate } from "../dates";

const TOLERANCE_CENTS = 2;

interface ArithmeticInput {
  readonly merchant: string | null;
  readonly transactionDate: string | null;
  readonly amountCents: number | null;
  readonly subtotalCents: number | null;
  readonly taxCents: number | null;
  readonly tipCents: number | null;
  readonly discountCents: number | null;
  readonly items: readonly ReceiptItem[];
  readonly now?: Date;
}

export function validateReceiptArithmetic(
  input: ArithmeticInput,
): ReceiptValidation {
  const total = input.amountCents;
  const subtotal = input.subtotalCents;
  let arithmeticDeltaCents: number | null = null;
  if (total !== null && subtotal !== null) {
    const base = subtotal + (input.taxCents ?? 0) + (input.tipCents ?? 0);
    const discounts = input.discountCents ?? 0;
    arithmeticDeltaCents = Math.min(
      Math.abs(base - total),
      Math.abs(base - discounts - total),
    );
  }

  let itemsDeltaCents: number | null = null;
  if (subtotal !== null && input.items.length > 0) {
    const itemTotal = input.items.reduce((sum, item) => sum + item[3], 0);
    const discounts = input.discountCents ?? 0;
    itemsDeltaCents = Math.min(
      Math.abs(itemTotal - subtotal),
      Math.abs(itemTotal - discounts - subtotal),
    );
  }

  return {
    merchantPresent: (input.merchant?.trim().length ?? 0) > 0,
    reasonableDate:
      input.transactionDate !== null &&
      isReasonableReceiptDate(input.transactionDate, input.now),
    totalPresent: total !== null,
    plausibleAmount:
      total !== null &&
      total >= AMOUNT_PLAUSIBILITY.minimumCents &&
      total <= AMOUNT_PLAUSIBILITY.maximumCents,
    arithmeticValid:
      arithmeticDeltaCents !== null && arithmeticDeltaCents <= TOLERANCE_CENTS,
    itemsReconcile:
      itemsDeltaCents !== null && itemsDeltaCents <= TOLERANCE_CENTS,
    arithmeticDeltaCents,
    itemsDeltaCents,
  };
}
