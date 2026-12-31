// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import { receiptExpenseDraft } from "../../src/expense/receipt-draft";
import { installMobileModalBehavior } from "../../src/ui/mobile-modal";
import { parseReceipt } from "../../src/receipt/receipt-parser";
import { RECEIPT_FIXTURES } from "../fixtures/receipt-fixtures";

describe("editable itemized expense drafts", () => {
  it("opens the manual route blank with current date and optional time", () => {
    expect(receiptExpenseDraft(null, new Date(2026, 7, 9, 12, 30))).toEqual({
      transactionDate: "2026-08-09",
      transactionTime: null,
      suggestedMerchantName: null,
      items: [],
      taxCents: 0,
      purchaseTipCents: null,
      discountCents: null,
      suggestedCategoryName: null,
    });
  });

  it("keeps purchase tips and discounts explicit while matching the OCR total", () => {
    const fixture = RECEIPT_FIXTURES.find(
      ({ kind }) => kind === "restaurant-purchase-tip",
    );
    expect(fixture).toBeDefined();
    if (fixture === undefined) return;
    const parsed = parseReceipt(fixture.document, new Date(2026, 7, 9));
    const draft = receiptExpenseDraft(parsed, new Date(2026, 7, 9));
    expect(draft.suggestedMerchantName).toBe(parsed.merchant);
    expect(draft.purchaseTipCents).toBe(parsed.purchaseTipCents);
    expect(draft.discountCents).toBe(parsed.discountCents);
    expect(
      draft.items.reduce((sum, item) => sum + item.priceCents, 0) +
        draft.taxCents +
        (draft.purchaseTipCents ?? 0) -
        (draft.discountCents ?? 0),
    ).toBe(parsed.amountCents);
  });
});

describe("mobile keyboard modal behavior", () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
    Object.defineProperty(window, "visualViewport", {
      configurable: true,
      value: undefined,
    });
  });

  it("makes data-entry content scrollable and reveals the focused control", () => {
    vi.useFakeTimers();
    const modal = document.createElement("div");
    const content = document.createElement("div");
    const input = document.createElement("input");
    const reveal = vi.fn();
    input.scrollIntoView = reveal;
    content.append(input);
    modal.append(content);
    document.body.append(modal);

    const cleanup = installMobileModalBehavior(modal, content);
    input.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    vi.advanceTimersByTime(121);

    expect(modal.classList.contains("finance-ledger-modal")).toBe(true);
    expect(
      content.classList.contains("finance-ledger-scrollable-content"),
    ).toBe(true);
    expect(
      modal.style.getPropertyValue("--finance-ledger-visible-height"),
    ).not.toBe("");
    expect(reveal).toHaveBeenCalledWith({
      block: "center",
      inline: "nearest",
    });
    cleanup();
  });

  it("enables bounded bottom scrolling only while the keyboard is visible", () => {
    vi.useFakeTimers();
    class TestViewport extends EventTarget {
      height = 800;
      width = 390;
    }
    const viewport = new TestViewport();
    Object.defineProperty(window, "visualViewport", {
      configurable: true,
      value: viewport,
    });
    const modal = document.createElement("div");
    const content = document.createElement("div");
    const input = document.createElement("input");
    content.append(input);
    Object.defineProperty(content, "scrollHeight", {
      configurable: true,
      value: 1_000,
    });
    Object.defineProperty(content, "clientHeight", {
      configurable: true,
      value: 400,
    });
    modal.append(content);
    document.body.append(modal);
    const cleanup = installMobileModalBehavior(modal, content);

    expect(modal.classList.contains("finance-ledger-keyboard-open")).toBe(
      false,
    );
    input.focus();
    expect(modal.classList.contains("finance-ledger-keyboard-focus")).toBe(
      true,
    );
    expect(
      modal.style.getPropertyValue("--finance-ledger-keyboard-fallback"),
    ).not.toBe("");
    viewport.height = 430;
    viewport.dispatchEvent(new Event("resize"));
    expect(modal.classList.contains("finance-ledger-keyboard-open")).toBe(true);
    content.scrollTop = 900;
    content.dispatchEvent(new Event("scroll"));
    expect(content.scrollTop).toBe(600);

    viewport.height = 800;
    viewport.dispatchEvent(new Event("resize"));
    expect(modal.classList.contains("finance-ledger-keyboard-open")).toBe(
      false,
    );
    content.scrollTop = 900;
    content.dispatchEvent(new Event("scroll"));
    expect(content.scrollTop).toBe(900);
    const done = modal.querySelector<HTMLButtonElement>(
      ".finance-ledger-keyboard-dismiss",
    );
    expect(done).not.toBeNull();
    done?.click();
    vi.runAllTimers();
    expect(document.activeElement).not.toBe(input);
    expect(modal.classList.contains("finance-ledger-keyboard-focus")).toBe(
      false,
    );
    cleanup();
    vi.clearAllTimers();
  });
});
