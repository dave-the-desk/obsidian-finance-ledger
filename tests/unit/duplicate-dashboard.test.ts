import { describe, expect, it } from "vitest";
import { renderDashboard } from "../../src/dashboard/dashboard-service";
import { receiptFingerprint } from "../../src/validation/duplicate";

describe("receipt fingerprints", () => {
  it("normalizes merchant identity and distinguishes receipt-specific fields", async () => {
    const base = {
      merchant: "  SAFEWAY ",
      transactionDate: "2026-08-08",
      transactionTime: "12:43",
      amountCents: 1067,
      receiptNumber: "ABC-1",
    };
    const first = await receiptFingerprint(base);
    const normalized = await receiptFingerprint({
      ...base,
      merchant: "safeway",
    });
    const differentTime = await receiptFingerprint({
      ...base,
      transactionTime: "12:44",
    });
    expect(normalized).toEqual(first);
    expect(differentTime).not.toEqual(first);
    expect(first.byteLength).toBe(32);
  });
});

describe("dashboard Markdown", () => {
  it("renders both cash-flow directions and all MVP analysis sections", () => {
    const markdown = renderDashboard({
      month: "2026-08",
      incomeCents: 100_000,
      expenseCents: 25_000,
      netCents: 75_000,
      byIncomeType: [{ name: "Work", amountCents: 80_000 }],
      bySource: [{ name: "ATLAS", amountCents: 80_000 }],
      workBySource: [{ name: "ATLAS", amountCents: 80_000 }],
      tipsBySource: [{ name: "Thrive", amountCents: 20_000 }],
      byCategory: [{ name: "Groceries", amountCents: 15_000 }],
      byMerchant: [{ name: "Safeway", amountCents: 15_000 }],
      expectedProfit: {
        month: "2026-08",
        netBeforeExpectedRentCents: 75_000,
        expectedRentCents: 95_000,
        expectedProfitCents: -20_000,
      },
      creditPayoff: [
        {
          month: "2026-08",
          initialDebtCents: 100_000,
          creditPurchasesCents: 20_000,
          debtAdjustmentCents: 0,
          currentDebtCents: 90_000,
          payoffGoalCents: 30_000,
          paidCents: 30_000,
          progressPercent: 100,
          availableToPayCents: 25_000,
        },
      ],
    });
    expect(markdown).toContain("Income | $1,000.00");
    expect(markdown).toContain("Expenses | $250.00");
    expect(markdown).toContain("Net | +$750.00");
    expect(markdown).toContain("## Expected Profits");
    expect(markdown).toContain("Expected profit | -$200.00");
    expect(markdown).toContain("## Credit Card Debt Payoff");
    expect(markdown).toContain("100.0%");
    expect(markdown).toContain("## Income by Source");
    expect(markdown).toContain("## Work Income");
    expect(markdown).toContain("## Tip Income");
    expect(markdown).toContain("## Spending");
    expect(markdown).toContain("## Most-used Merchants");
  });
});
