import { beforeEach, describe, expect, it } from "vitest";
import { AccountService } from "../../src/accounts/account-service";
import { TransferService } from "../../src/accounts/transfer-service";
import type { FinanceDatabase } from "../../src/database/database";
import { queryRows } from "../../src/database/query";
import { DepositService } from "../../src/deposit/deposit-service";
import { ExpectedEventService } from "../../src/obligations/expected-event-service";
import { PayoffPlanService } from "../../src/payoff/payoff-plan-service";
import { SourceService } from "../../src/sources/source-service";
import { IncomeType } from "../../src/types";
import { createTestDatabase, uuidSequence } from "../helpers/database";

describe("database-backed debt payoff plan and milestones", () => {
  let database: FinanceDatabase;
  let accounts: AccountService;
  let transfers: TransferService;
  let payoff: PayoffPlanService;

  beforeEach(async () => {
    ({ database } = await createTestDatabase());
    let now = 1_700_000_000;
    const uuids = uuidSequence();
    accounts = new AccountService(database, () => now++);
    transfers = new TransferService(database, accounts, uuids, () => now++);
    payoff = new PayoffPlanService(database, () => now++);
  });

  it("seeds the immutable baseline dates, cushion, and payment schedule", async () => {
    const summary = await payoff.summary("2026-08-09");
    expect(summary).toMatchObject({
      status: "NEEDS_RECONCILIATION",
      trackingStartDate: "2026-08-07",
      targetPayoffDate: "2026-10-30",
      latestSafePayoffDate: "2026-11-13",
      protectedCushionCents: 30_000,
      originalPlanTotalCents: 396_900,
      reconciledDebtCents: null,
      projectedPayoffDate: null,
    });
    expect(
      summary.milestones.map(({ dueDate, plannedAmountCents }) => [
        dueDate,
        plannedAmountCents,
      ]),
    ).toEqual([
      ["2026-08-07", 67_000],
      ["2026-08-21", 32_600],
      ["2026-08-31", 11_100],
      ["2026-09-04", 67_000],
      ["2026-09-18", 76_100],
      ["2026-10-02", 67_000],
      ["2026-10-16", 76_100],
      ["2026-10-30", null],
    ]);
    expect(
      summary.milestones[summary.milestones.length - 1]
        ?.issuerExactPayoffRequired,
    ).toBe(true);
  });

  it("uses an explicit actual card balance and exposes the model difference without an adjustment", async () => {
    await accounts.setOpeningBalance(3, "2026-08-07", 100_000);
    await payoff.reconcileDebt(
      "2026-08-09",
      90_000,
      "Capital One current balance",
    );
    const summary = await payoff.summary("2026-08-09");
    expect(summary).toMatchObject({
      status: "NEEDS_RECONCILIATION",
      modeledDebtCents: 100_000,
      reconciledDebtCents: 90_000,
      debtReconciliationDifferenceCents: -10_000,
      debtReconciliationDate: "2026-08-09",
      projectedPayoffDate: "2026-09-18",
    });
    await database.read((sqlite) => {
      expect(
        queryRows(sqlite, "SELECT COUNT(*) AS count FROM ledger_entries;")[0]
          ?.count,
      ).toBe(0);
      expect(
        queryRows(sqlite, "SELECT * FROM account_reconciliations;")[0],
      ).toMatchObject({
        calculated_balance_cents: 100_000,
        actual_balance_cents: 90_000,
        difference_cents: -10_000,
      });
    });
  });

  it("treats known pending card activity as explained modeled debt", async () => {
    await accounts.setOpeningBalance(3, "2026-08-07", 100_000);
    await payoff.reconcileDebt(
      "2026-08-09",
      100_000,
      "Capital One posted balance",
    );
    await database.write((sqlite) => {
      sqlite.run(
        `INSERT INTO ledger_entries (
          entry_uuid, entry_type, account_id, transaction_date,
          amount_cents, currency, payment_method, status, clearing_status,
          merchant, created_at
        ) VALUES (?, 0, 3, '2026-08-09', 5000, 'USD', 2, 0, 1, ?, ?);`,
        [
          "00000000-0000-4000-8000-000000000099",
          "Pending merchant",
          1_700_000_099,
        ],
      );
    });

    const summary = await payoff.summary("2026-08-09");
    expect(summary).toMatchObject({
      modeledDebtCents: 105_000,
      reconciledDebtCents: 100_000,
      pendingDebtEffectCents: 5_000,
      debtReconciliationDifferenceCents: 0,
    });
    expect(summary.status).not.toBe("NEEDS_RECONCILIATION");
  });

  it("absorbs earlier pending purchases when the official card balance updates", async () => {
    await accounts.setOpeningBalance(3, "2026-08-07", 100_000);
    await database.write((sqlite) => {
      sqlite.run(
        `INSERT INTO ledger_entries (
          entry_uuid, entry_type, account_id, transaction_date,
          amount_cents, currency, payment_method, status, clearing_status,
          merchant, created_at
        ) VALUES (?, 0, 3, '2026-08-09', 5000, 'USD', 2, 0, 1, ?, ?);`,
        [
          "00000000-0000-4000-8000-000000000098",
          "Earlier pending merchant",
          1_699_999_999,
        ],
      );
    });
    await payoff.reconcileDebt(
      "2026-08-09",
      105_000,
      "Issuer balance now includes the purchase",
    );

    expect(await payoff.summary("2026-08-09")).toMatchObject({
      modeledDebtCents: 105_000,
      reconciledDebtCents: 105_000,
      pendingDebtEffectCents: 0,
      debtReconciliationDifferenceCents: 0,
    });
  });

  it("treats overdue payoff-designated assistance as a forecast shortfall until received", async () => {
    await accounts.setOpeningBalance(3, "2026-08-07", 100_000);
    await payoff.reconcileDebt("2026-08-11", 100_000);
    const events = new ExpectedEventService(database);
    const assistance = (await events.incomeEvents())[0];
    expect(assistance).toBeDefined();
    if (assistance === undefined) return;
    await events.saveIncomeEvent({
      id: assistance.id,
      name: assistance.name,
      sourceName: "Mom Help",
      incomeType: IncomeType.Gift,
      expectedAmountCents: 150_000,
      amountToleranceCents: 0,
      windowStart: "2026-08-07",
      windowEnd: "2026-08-10",
      oneTime: true,
      planAllocation: "PAYOFF",
    });
    expect((await payoff.summary("2026-08-11")).projectedPayoffDate).toBe(
      "2026-10-30",
    );

    const sources = new SourceService(database);
    await new DepositService(database, sources, uuidSequence()).save({
      amountCents: 150_000,
      source: {
        kind: "new",
        name: "Mom Help",
        incomeType: IncomeType.Gift,
      },
      transactionDate: "2026-08-11",
      transactionTime: "12:00",
    });
    expect((await payoff.summary("2026-08-11")).projectedPayoffDate).toBe(
      "2026-09-18",
    );
  });

  it("updates the active plan configuration with validated exact values", async () => {
    await payoff.updateConfiguration({
      name: "Revised Capital One Plan",
      trackingStartDate: "2026-08-07",
      targetPayoffDate: "2026-11-06",
      latestSafePayoffDate: "2026-11-20",
      protectedCushionCents: 35_000,
      planningTaxReserveBasisPoints: 2_250,
    });
    await expect(payoff.configuration()).resolves.toMatchObject({
      name: "Revised Capital One Plan",
      targetPayoffDate: "2026-11-06",
      latestSafePayoffDate: "2026-11-20",
      protectedCushionCents: 35_000,
      planningTaxReserveBasisPoints: 2_250,
    });
    await expect(
      payoff.updateConfiguration({
        name: "Invalid",
        trackingStartDate: "2026-08-07",
        targetPayoffDate: "2026-11-20",
        latestSafePayoffDate: "2026-11-06",
        protectedCushionCents: 35_000,
        planningTaxReserveBasisPoints: 2_250,
      }),
    ).rejects.toThrow("Latest-safe payoff");
  });

  it("derives a $127.75 cumulative shortfall from $542.25 of payments", async () => {
    await payoff.reconcileDebt("2026-08-09", 100_000);
    await transfers.payCreditCard({
      amountCents: 54_225,
      transactionDate: "2026-08-08",
      transactionTime: null,
    });
    const summary = await payoff.summary("2026-08-09");
    expect(summary.milestones[0]).toMatchObject({
      plannedAmountCents: 67_000,
      paidCents: 54_225,
      fundingGapCents: 12_775,
      cumulativeTargetCents: 67_000,
      cumulativePaidCents: 54_225,
      status: "SHORTFALL",
    });
  });

  it("matches cumulative payments across milestones without requiring exact transactions", async () => {
    await payoff.reconcileDebt("2026-08-09", 100_000);
    await transfers.payCreditCard({
      amountCents: 70_000,
      transactionDate: "2026-08-08",
      transactionTime: null,
    });
    const summary = await payoff.summary("2026-08-09");
    expect(summary.milestones[0]).toMatchObject({
      paidCents: 67_000,
      status: "PAID",
    });
    expect(summary.milestones[1]).toMatchObject({
      paidCents: 3_000,
      fundingGapCents: 29_600,
      status: "PARTIALLY_PAID",
    });
    expect(summary.nextPayment?.dueDate).toBe("2026-08-21");
  });

  it("preserves the original amount when a milestone is revised and tracks funding separately", async () => {
    const first = (await payoff.summary("2026-08-06")).milestones[0];
    expect(first).toBeDefined();
    if (first === undefined) return;
    expect(
      await payoff.reviseMilestone(first.id, 60_000, "Unexpected medical cost"),
    ).toBe(1);
    await payoff.allocateFunding(first.id, 1, 20_000, "Reserved in checking");
    const revised = (await payoff.summary("2026-08-06")).milestones[0];
    expect(revised).toMatchObject({
      originalPlannedAmountCents: 67_000,
      plannedAmountCents: 60_000,
      fundedCents: 20_000,
      fundingGapCents: 40_000,
      status: "PARTIALLY_FUNDED",
    });
    await database.read((sqlite) => {
      expect(
        queryRows(
          sqlite,
          "SELECT revision_number, revised_amount_cents, reason FROM payment_milestone_revisions;",
        ),
      ).toEqual([
        {
          revision_number: 1,
          revised_amount_cents: 60_000,
          reason: "Unexpected medical cost",
        },
      ]);
    });
  });
});
