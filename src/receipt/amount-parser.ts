import { parseOcrMoneyToCents } from "../money";

const TRAILING_AMOUNT =
  /(\(?\s*-?\s*\$?\s*[\dOo][\dOo,]*[.,][\dOo]{2}\s*\)?)\s*$/iu;

const TOTAL_LABEL =
  /\b(?:GRAND\s+TOTAL|AMOUNT\s+DUE|BALANCE\s+DUE|T[O0]TAL|N?A?TAL\s+SALE)\b/iu;
const TOTAL_EXCLUSIONS = [
  /SUB\s*T[O0]TAL/iu,
  /T[O0]TAL\s+(?:SAVINGS|DISCOUNT|TAX)/iu,
  /SUGGEST/iu,
] as const;
const PAYMENT_LABEL =
  /\b(?:AMOUNT|PAID|PAYMENT|APPROVED\s*-?\s*PURCHASE|EFT\s*\/\s*DEBIT)\b/iu;

export interface ReceiptAmountSelection {
  readonly amountCents: number | null;
  readonly directTotalCents: number | null;
  readonly paymentAmountCents: number | null;
  readonly derivedTotalCents: number | null;
  readonly conflictingCandidates: boolean;
}

export function trailingAmount(line: string): number | null {
  const match = TRAILING_AMOUNT.exec(line);
  return match?.[1] === undefined ? null : parseOcrMoneyToCents(match[1]);
}

export function findLabeledAmount(
  lines: readonly string[],
  label: RegExp,
  exclusions: readonly RegExp[] = [],
): number | null {
  let value: number | null = null;
  for (const line of lines) {
    if (!label.test(line) || exclusions.some((pattern) => pattern.test(line)))
      continue;
    const candidate = trailingAmount(line);
    if (candidate !== null) value = Math.abs(candidate);
  }
  return value;
}

export function findDiscount(lines: readonly string[]): number | null {
  let summarized: number | null = null;
  let total = 0;
  let found = false;
  for (const line of lines) {
    if (!/\b(?:DISCOUNT|SAVINGS|COUPON|PROMO)\b/iu.test(line)) continue;
    const candidate = trailingAmount(line);
    if (candidate === null) continue;
    if (/\bTOTAL\s+(?:DISCOUNT|SAVINGS)\b/iu.test(line)) {
      summarized = Math.abs(candidate);
      continue;
    }
    total += Math.abs(candidate);
    found = true;
  }
  return summarized ?? (found ? total : null);
}

export function findReceiptAmount(
  lines: readonly string[],
  components: {
    readonly subtotalCents: number | null;
    readonly taxCents: number | null;
    readonly tipCents: number | null;
    readonly discountCents: number | null;
  },
): ReceiptAmountSelection {
  const directTotalCents = findLabeledAmount(
    lines,
    TOTAL_LABEL,
    TOTAL_EXCLUSIONS,
  );
  const paymentAmountCents = findPaymentAmount(lines);
  const derivedTotalCents = deriveTotal(components);
  const candidates = [
    directTotalCents,
    paymentAmountCents,
    derivedTotalCents,
  ].filter((candidate): candidate is number => candidate !== null);
  const conflictingCandidates = candidates.some((candidate, index) =>
    candidates
      .slice(index + 1)
      .some((other) => Math.abs(candidate - other) > 2),
  );

  let amountCents: number | null;
  if (
    directTotalCents !== null &&
    (matches(directTotalCents, paymentAmountCents) ||
      matches(directTotalCents, derivedTotalCents))
  ) {
    amountCents = directTotalCents;
  } else if (
    derivedTotalCents !== null &&
    matches(derivedTotalCents, paymentAmountCents)
  ) {
    amountCents = derivedTotalCents;
  } else {
    amountCents = directTotalCents ?? derivedTotalCents ?? paymentAmountCents;
  }

  return {
    amountCents,
    directTotalCents,
    paymentAmountCents,
    derivedTotalCents,
    conflictingCandidates,
  };
}

function findPaymentAmount(lines: readonly string[]): number | null {
  let value: number | null = null;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line === undefined || !PAYMENT_LABEL.test(line)) continue;
    const sameLine = trailingAmount(line);
    if (sameLine !== null) {
      value = Math.abs(sameLine);
      continue;
    }
    for (let offset = 1; offset <= 2; offset += 1) {
      const next = lines[index + offset];
      if (next === undefined || /\b(?:CHANGE|TAX)\b/iu.test(next)) break;
      const adjacent = trailingAmount(next);
      if (adjacent !== null) {
        value = Math.abs(adjacent);
        break;
      }
    }
  }
  return value;
}

function deriveTotal(components: {
  readonly subtotalCents: number | null;
  readonly taxCents: number | null;
  readonly tipCents: number | null;
  readonly discountCents: number | null;
}): number | null {
  if (components.subtotalCents === null) return null;
  if (
    components.taxCents === null &&
    components.tipCents === null &&
    components.discountCents === null
  ) {
    return null;
  }
  // Most printed subtotals are already net of item-level discounts. Arithmetic
  // validation separately accepts receipts that apply a discount after subtotal.
  return (
    components.subtotalCents +
    (components.taxCents ?? 0) +
    (components.tipCents ?? 0)
  );
}

function matches(left: number, right: number | null): boolean {
  return right !== null && Math.abs(left - right) <= 2;
}

export function removeTrailingAmount(line: string): string {
  return line.replace(TRAILING_AMOUNT, "").trim();
}
