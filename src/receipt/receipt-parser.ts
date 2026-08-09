import { EntryStatus, type OcrDocument, type ParsedReceipt } from "../types";
import { localDateTime } from "../dates";
import { validateReceiptArithmetic } from "../validation/arithmetic";
import { receiptConfidence, receiptStatus } from "../validation/confidence";
import { parseAddress } from "./address-parser";
import {
  findDiscount,
  findLabeledAmount,
  findReceiptAmount,
} from "./amount-parser";
import { categorizeReceipt } from "./category";
import { parseReceiptDate, parseReceiptTime } from "./date-parser";
import { normalizedLines } from "./generic-parser";
import { parseItems } from "./item-parser";
import { parseMerchant } from "./merchant-parser";

export function parseReceipt(
  document: OcrDocument,
  now = new Date(),
): ParsedReceipt {
  const lines = normalizedLines(document);
  const detectedMerchant = parseMerchant(lines);
  const detectedDate = parseReceiptDate(lines, now);
  const merchant = detectedMerchant ?? "Unknown merchant";
  const transactionDate = detectedDate ?? localDateTime(now).date;
  const transactionTime = parseReceiptTime(lines);
  const subtotalCents = findLabeledAmount(lines, /\bSUB\s*TOTAL\b/iu);
  const purchaseTaxCents = findLabeledAmount(lines, /\b(?:SALES\s+)?TAX\b/iu);
  const purchaseTipCents = findLabeledAmount(lines, /\b(?:TIP|GRATUITY)\b/iu, [
    /SUGGEST/iu,
    /GUIDE/iu,
    /ADDITIONAL/iu,
  ]);
  const discountCents = findDiscount(lines);
  const amount = findReceiptAmount(lines, {
    subtotalCents,
    taxCents: purchaseTaxCents,
    tipCents: purchaseTipCents,
    discountCents,
  });
  const amountCents = amount.amountCents;
  const items = parseItems(lines);
  const receiptNumber = parseReceiptNumber(lines);
  const validation = validateReceiptArithmetic({
    merchant: detectedMerchant,
    transactionDate: detectedDate,
    amountCents,
    subtotalCents,
    taxCents: purchaseTaxCents,
    tipCents: purchaseTipCents,
    discountCents,
    items,
    now,
  });
  const confidence = receiptConfidence(validation, document.confidence);
  const status = amount.conflictingCandidates
    ? EntryStatus.NeedsReview
    : receiptStatus(validation, confidence);

  return {
    merchant,
    merchantAddress: parseAddress(lines),
    transactionDate,
    transactionTime,
    amountCents,
    subtotalCents,
    purchaseTaxCents,
    purchaseTipCents,
    discountCents,
    items,
    receiptNumber,
    suggestedCategoryName: categorizeReceipt(detectedMerchant, lines),
    confidence,
    status,
    validation,
  };
}

export function canPersistParsedReceipt(receipt: ParsedReceipt): boolean {
  return (
    receipt.merchant !== null &&
    receipt.transactionDate !== null &&
    receipt.amountCents !== null &&
    receipt.amountCents > 0 &&
    (receipt.status === EntryStatus.Normal ||
      receipt.status === EntryStatus.NeedsReview)
  );
}

function parseReceiptNumber(lines: readonly string[]): string | null {
  for (const line of lines) {
    const match =
      /\b(?:RECEIPT|TRANS(?:ACTION)?|ORDER)\s*(?:#|NO\.?|NUMBER)?\s*:?\s*([A-Z0-9-]{3,})\b/iu.exec(
        line,
      );
    if (match?.[1] !== undefined) return match[1];
  }
  return null;
}
