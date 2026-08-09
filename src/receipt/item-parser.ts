import type { ReceiptItem } from "../types";
import { parseOcrMoneyToCents } from "../money";
import { removeTrailingAmount, trailingAmount } from "./amount-parser";

const SUMMARY =
  /\b(?:SUB\s*TOTAL|TOTAL|TAX|TIP|GRATUITY|DISCOUNT|SAVINGS|COUPON|BALANCE|AMOUNT DUE)\b/iu;
const METADATA =
  /\b(?:VISA|MASTERCARD|AMEX|CHANGE|CASH|AUTH|APPROVAL|CARD|RECEIPT|PHONE|TEL)\b/iu;

export function parseItems(lines: readonly string[]): readonly ReceiptItem[] {
  const items: ReceiptItem[] = [];
  for (const line of lines) {
    if (SUMMARY.test(line) || METADATA.test(line)) continue;
    const total = trailingAmount(line);
    if (total === null || total <= 0) continue;
    const withoutTotal = removeTrailingAmount(line);
    if (withoutTotal.length < 2 || /\b\d{1,2}[:/]\d{2}\b/u.test(withoutTotal))
      continue;
    if (
      /^\d{1,6}\s+.+\b(?:ST|AVE|RD|BLVD|DR|HWY|WAY|LN)\b/iu.test(withoutTotal)
    )
      continue;

    const quantityMatch =
      /^(\d+(?:\.\d+)?)\s*(?:X\s*)?(.+?)\s+@\s*\$?([\dOo,.]+)$/iu.exec(
        withoutTotal,
      );
    if (quantityMatch?.[1] !== undefined && quantityMatch[2] !== undefined) {
      const quantity = Number(quantityMatch[1]);
      const unit =
        quantityMatch[3] === undefined
          ? null
          : parseOcrMoneyToCents(quantityMatch[3]);
      if (Number.isFinite(quantity) && quantity > 0 && unit !== null) {
        items.push([
          cleanDescription(quantityMatch[2]),
          quantity,
          Math.abs(unit),
          total,
        ]);
        continue;
      }
    }
    items.push([cleanDescription(withoutTotal), 1, null, total]);
  }
  return items;
}

function cleanDescription(value: string): string {
  return value
    .replace(/^\*+|\*+$/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
}
