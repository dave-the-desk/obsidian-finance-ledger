const MONEY_PATTERN = /^(\d+)(?:\.(\d{1,2}))?$/u;

export function parseMoneyToCents(input: string): number {
  const compact = input.trim().replace(/[$,\s]/gu, "");
  const negative =
    compact.startsWith("-") ||
    (compact.startsWith("(") && compact.endsWith(")"));
  const unsigned = compact.replace(/^-|^\(|\)$/gu, "");
  const match = MONEY_PATTERN.exec(unsigned);
  if (!match)
    throw new Error(
      "Enter a monetary amount with no more than two decimal places.",
    );

  const dollarsText = match[1];
  if (dollarsText === undefined) throw new Error("Amount is missing dollars.");
  const centsText = (match[2] ?? "").padEnd(2, "0");
  const dollars = Number(dollarsText);
  const cents = Number(centsText || "0");
  const amount = dollars * 100 + cents;
  if (!Number.isSafeInteger(amount)) throw new Error("Amount is too large.");
  return negative ? -amount : amount;
}

export function parseOcrMoneyToCents(input: string): number | null {
  const cleaned = input
    .trim()
    .replace(/[Oo]/gu, "0")
    .replace(/[^\d$,.()\-\s]/gu, "");
  try {
    return parseMoneyToCents(cleaned);
  } catch {
    return null;
  }
}

export function formatCents(cents: number, currency = "USD"): string {
  if (!Number.isSafeInteger(cents))
    throw new Error("Money must be an integer number of cents.");
  const sign = cents < 0 ? "-" : "";
  const absolute = Math.abs(cents);
  const whole = Math.floor(absolute / 100).toString();
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/gu, ",");
  const fraction = (absolute % 100).toString().padStart(2, "0");
  const symbol = currency === "USD" ? "$" : `${currency} `;
  return `${sign}${symbol}${grouped}.${fraction}`;
}

export function requirePositiveCents(cents: number): void {
  if (!Number.isSafeInteger(cents) || cents <= 0) {
    throw new Error("Amount must be a positive integer number of cents.");
  }
}

export function roundMoneyRatio(
  cents: number,
  numerator: number,
  denominator: number,
): number {
  if (!Number.isSafeInteger(cents))
    throw new Error("Money must be an integer number of cents.");
  if (!Number.isSafeInteger(numerator))
    throw new Error("Money ratio numerator must be an integer.");
  if (!Number.isSafeInteger(denominator) || denominator <= 0)
    throw new Error("Money ratio denominator must be a positive integer.");
  const product = cents * numerator;
  if (!Number.isSafeInteger(product))
    throw new Error("Calculated money ratio is too large.");
  const negative = product < 0;
  const absolute = negative ? -product : product;
  let result = Math.floor(absolute / denominator);
  const remainder = absolute % denominator;
  if (remainder * 2 >= denominator) result += 1;
  const signed = negative ? -result : result;
  if (!Number.isSafeInteger(signed))
    throw new Error("Calculated money is too large.");
  return signed;
}
