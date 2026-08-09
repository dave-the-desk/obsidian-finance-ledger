import { normalizeReceiptDate, normalizeReceiptTime } from "../dates";

export function parseReceiptDate(
  lines: readonly string[],
  now = new Date(),
): string | null {
  for (const line of lines) {
    const value = normalizeReceiptDate(line, now);
    if (value !== null) return value;
  }
  return null;
}

export function parseReceiptTime(lines: readonly string[]): string | null {
  for (const line of lines) {
    const value = normalizeReceiptTime(line);
    if (value !== null) return value;
  }
  return null;
}
