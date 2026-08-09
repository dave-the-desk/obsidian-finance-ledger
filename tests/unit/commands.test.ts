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
      "open-dashboard",
      "configure-monthly-plan",
      "manage-income-sources",
    ]);
    expect(new Set(commands.map(({ id }) => id)).size).toBe(commands.length);
    expect(commands.every(({ name }) => name.startsWith("Finance: "))).toBe(
      true,
    );
  });
});
