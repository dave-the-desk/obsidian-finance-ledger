import { describe, expect, it } from "vitest";
import {
  isReasonableReceiptDate,
  isValidIsoDate,
  localDateTime,
  normalizeReceiptDate,
  normalizeReceiptTime,
} from "../../src/dates";
import { SubmissionGate } from "../../src/deposit/submission-gate";
import {
  formatCents,
  parseMoneyToCents,
  requirePositiveCents,
  roundMoneyRatio,
} from "../../src/money";
import {
  normalizeSourceName,
  requireSourceName,
} from "../../src/normalization";
import { canWriteFinancialDatabase } from "../../src/platform";
import { createUuid, isUuid } from "../../src/uuid";

describe("integer-cent money", () => {
  it.each([
    ["$184.32", 18432],
    ["1,234.5", 123450],
    ["0.01", 1],
    ["(10.00)", -1000],
    ["-1.00", -100],
  ])("parses %s without floating-point storage", (input, expected) => {
    expect(parseMoneyToCents(input)).toBe(expected);
    expect(Number.isInteger(expected)).toBe(true);
  });

  it("rejects fractional cents, exponential input, zero, and unsafe values", () => {
    expect(() => parseMoneyToCents("1.001")).toThrow();
    expect(() => parseMoneyToCents("1e3")).toThrow();
    expect(() => requirePositiveCents(0)).toThrow();
    expect(() => requirePositiveCents(1.5)).toThrow();
  });

  it("formats cents exactly", () => {
    expect(formatCents(123456)).toBe("$1,234.56");
    expect(formatCents(-7)).toBe("-$0.07");
  });

  it("rounds money ratios half away from zero consistently", () => {
    expect(roundMoneyRatio(101, 1, 2)).toBe(51);
    expect(roundMoneyRatio(-101, 1, 2)).toBe(-51);
    expect(roundMoneyRatio(1_200, 8_000, 10_000)).toBe(960);
  });
});

describe("normalization, dates, UUIDs, and privacy payloads", () => {
  it("normalizes case, compatibility characters, whitespace, and display names", () => {
    expect(normalizeSourceName("  THRIVE\t ")).toBe("thrive");
    expect(normalizeSourceName("ＡＣＭＥ  Studios")).toBe("acme studios");
    expect(requireSourceName(" New   Company XYZ ")).toBe("New Company XYZ");
  });

  it("uses local date/time and validates calendar dates", () => {
    expect(localDateTime(new Date(2026, 7, 8, 9, 7))).toEqual({
      date: "2026-08-08",
      time: "09:07",
    });
    expect(isValidIsoDate("2026-02-29")).toBe(false);
    expect(normalizeReceiptDate("08/08/26", new Date(2026, 7, 8))).toBe(
      "2026-08-08",
    );
    expect(normalizeReceiptTime("12:43 PM")).toBe("12:43");
    expect(normalizeReceiptTime("12:03 AM")).toBe("00:03");
    expect(isReasonableReceiptDate("2099-01-01", new Date(2026, 7, 8))).toBe(
      false,
    );
  });

  it("creates RFC-compatible unique UUIDs", () => {
    const first = createUuid();
    const second = createUuid();
    expect(isUuid(first)).toBe(true);
    expect(second).not.toBe(first);
  });

  it("permits writes only on an iOS mobile runtime", () => {
    expect(canWriteFinancialDatabase({ ios: true, mobile: true })).toBe(true);
    expect(canWriteFinancialDatabase({ ios: false, mobile: false })).toBe(
      false,
    );
    expect(canWriteFinancialDatabase({ ios: false, mobile: true })).toBe(false);
  });
});

describe("deposit submission gate", () => {
  it("rejects an accidental second submission while allowing later submissions", async () => {
    const gate = new SubmissionGate();
    const control = { finish: (): void => undefined };
    const blocked = new Promise<void>((resolve) => {
      control.finish = resolve;
    });
    const first = gate.run(async () => {
      await blocked;
      return 1;
    });
    await expect(gate.run(() => Promise.resolve(2))).rejects.toThrow(
      "already being saved",
    );
    control.finish();
    await expect(first).resolves.toBe(1);
    await expect(gate.run(() => Promise.resolve(3))).resolves.toBe(3);
  });
});
