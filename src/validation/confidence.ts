import { RECEIPT_CONFIDENCE_THRESHOLD } from "../constants";
import { EntryStatus, type ReceiptValidation } from "../types";

export function receiptConfidence(
  validation: ReceiptValidation,
  ocrConfidence: number,
): number {
  const normalizedOcr = Math.max(
    0,
    Math.min(1, ocrConfidence > 1 ? ocrConfidence / 100 : ocrConfidence),
  );
  const score =
    Number(validation.merchantPresent) * 0.1 +
    Number(validation.reasonableDate) * 0.1 +
    Number(validation.totalPresent) * 0.14 +
    Number(validation.plausibleAmount) * 0.06 +
    Number(validation.arithmeticValid) * 0.14 +
    Number(validation.itemsReconcile) * 0.08 +
    normalizedOcr * 0.38;
  return Math.round(score * 10_000) / 10_000;
}

export function receiptStatus(
  validation: ReceiptValidation,
  confidence: number,
): EntryStatus {
  const requiredValid =
    validation.merchantPresent &&
    validation.reasonableDate &&
    validation.totalPresent &&
    validation.plausibleAmount &&
    validation.arithmeticValid;
  return requiredValid && confidence >= RECEIPT_CONFIDENCE_THRESHOLD
    ? EntryStatus.Normal
    : EntryStatus.NeedsReview;
}
