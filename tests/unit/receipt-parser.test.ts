import { describe, expect, it } from "vitest";
import { parseReceipt } from "../../src/receipt/receipt-parser";
import { EntryStatus } from "../../src/types";
import {
  COSTCO_GAS_MOBILE_OCR,
  COSTCO_WAREHOUSE_MOBILE_OCR,
  RECEIPT_FIXTURES,
} from "../fixtures/receipt-fixtures";

describe("deterministic receipt parser fixture matrix", () => {
  it.each(RECEIPT_FIXTURES)("parses $kind receipts", (fixture) => {
    const parsed = parseReceipt(fixture.document, new Date(2026, 7, 8));
    expect(parsed.merchant).toBe(fixture.expectedMerchant);
    expect(parsed.transactionDate).not.toBeNull();
    expect(parsed.amountCents).toBe(fixture.expectedTotal);
    expect(parsed.suggestedCategoryName).toBe(fixture.expectedCategory);
    expect(parsed.purchaseTipCents).toBe(fixture.expectedTip ?? null);
    expect(parsed.discountCents).toBe(fixture.expectedDiscount ?? null);
    expect(parsed.validation.arithmeticValid).toBe(true);
    expect(parsed.status).toBe(fixture.expectedStatus ?? EntryStatus.Normal);
    if (fixture.expectedQuantity !== undefined) {
      expect(parsed.items[0]?.[1]).toBe(fixture.expectedQuantity);
      expect(parsed.items[0]?.[2]).toBe(250);
    }
  });

  it("preserves coordinate ordering for an angled OCR document", () => {
    const fixture = RECEIPT_FIXTURES.find(({ kind }) => kind === "angled");
    expect(fixture).toBeDefined();
    if (fixture === undefined) return;
    const parsed = parseReceipt(fixture.document, new Date(2026, 7, 8));
    expect(parsed.merchant).toBe("Corner Bistro");
    expect(parsed.items.map((item) => item[0])).toEqual(["SOUP", "SANDWICH"]);
  });

  it("keeps purchase tips separate from income semantics", () => {
    const fixture = RECEIPT_FIXTURES.find(
      ({ kind }) => kind === "restaurant-purchase-tip",
    );
    expect(fixture).toBeDefined();
    if (fixture === undefined) return;
    const parsed = parseReceipt(fixture.document, new Date(2026, 7, 8));
    expect(parsed.purchaseTipCents).toBe(360);
    expect(parsed.amountCents).toBe(2304);
  });

  it("uses a printed total-savings summary without double-counting item discounts", () => {
    const fixture = RECEIPT_FIXTURES[0];
    expect(fixture).toBeDefined();
    if (fixture === undefined) return;
    const document = {
      ...fixture.document,
      text: fixture.document.text.replace(
        "SUBTOTAL 10.21",
        "TOTAL SAVINGS -1.00\nSUBTOTAL 10.21",
      ),
      lines: [],
    };
    const parsed = parseReceipt(document, new Date(2026, 7, 8));
    expect(parsed.discountCents).toBe(100);
    expect(parsed.validation.arithmeticValid).toBe(true);
  });

  it("reconciles a misread payment amount from subtotal and tax while excluding total-tax lines", () => {
    const parsed = parseReceipt(
      COSTCO_WAREHOUSE_MOBILE_OCR,
      new Date(2026, 7, 8),
    );
    expect(parsed.merchant).toBe("Costco Wholesale");
    expect(parsed.amountCents).toBe(5606);
    expect(parsed.purchaseTaxCents).toBe(428);
    expect(parsed.validation.arithmeticValid).toBe(true);
    expect(parsed.status).toBe(EntryStatus.NeedsReview);
    expect(parsed.suggestedCategoryName).toBe("Groceries");
  });

  it("recovers a Costco gas total from OCR-damaged TOTAL SALE text", () => {
    const parsed = parseReceipt(COSTCO_GAS_MOBILE_OCR, new Date(2026, 7, 8));
    expect(parsed.merchant).toBe("Costco Wholesale");
    expect(parsed.amountCents).toBe(2869);
    expect(parsed.status).toBe(EntryStatus.NeedsReview);
    expect(parsed.suggestedCategoryName).toBe("Gas");
  });
});
