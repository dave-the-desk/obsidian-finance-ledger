import { describe, expect, it } from "vitest";
import { COMMANDS } from "../../src/commands";

describe("Finance Ledger command surface", () => {
  it("defines every MVP command with stable unique IDs", () => {
    const commands = Object.values(COMMANDS);
    expect(commands.map(({ id }) => id)).toEqual([
      "scan-receipt",
      "log-manual-transaction",
      "log-deposit",
      "log-work-deposit",
      "log-tip-deposit",
      "transfer-money",
      "pay-credit-card",
      "reconcile-credit-card",
      "reconcile-week",
      "review-current-week",
      "review-recent-transactions",
      "edit-transactions",
      "open-dashboard",
      "configure-payoff-plan",
      "configure-monthly-plan",
      "manage-income-sources",
      "configure-accounts",
      "reconcile-account",
      "configure-weekly-budget",
      "manage-budget-mappings",
      "log-work-session",
      "log-thrive-shift",
      "log-wpr-work",
      "log-tip-earnings",
      "configure-income-expectations",
      "configure-recurring-obligations",
      "configure-work-schedule",
    ]);
    expect(new Set(commands.map(({ id }) => id)).size).toBe(commands.length);
    expect(commands.every(({ name }) => name.startsWith("Finance: "))).toBe(
      true,
    );
  });
});
