import { beforeEach, describe, expect, it } from "vitest";
import { DashboardService } from "../../src/dashboard/dashboard-service";
import type { FinanceDatabase } from "../../src/database/database";
import { queryRows } from "../../src/database/query";
import { DepositService } from "../../src/deposit/deposit-service";
import { SourceService } from "../../src/sources/source-service";
import { IncomeType, type DepositInput } from "../../src/types";
import { createTestDatabase, uuidSequence } from "../helpers/database";

describe("typed income sources and deposits", () => {
  let database: FinanceDatabase;
  let sources: SourceService;
  let deposits: DepositService;

  beforeEach(async () => {
    ({ database } = await createTestDatabase());
    let now = 1_700_000_000;
    sources = new SourceService(database, () => now++);
    deposits = new DepositService(
      database,
      sources,
      uuidSequence(),
      () => now++,
    );
  });

  it("attaches income type to each source and derives every deposit type from it", async () => {
    const work = await deposits.save(
      newInput(50_000, IncomeType.Work, "Thrive"),
    );
    const tip = await deposits.save(newInput(12_000, IncomeType.Tip, "Thrive"));
    expect(work.source.incomeType).toBe(IncomeType.Work);
    expect(tip.source.incomeType).toBe(IncomeType.Tip);
    expect(work.source.id).not.toBe(tip.source.id);
    await database.read((sqlite) => {
      expect(
        queryRows(
          sqlite,
          `SELECT s.name, s.income_type AS source_type, e.income_type AS entry_type
           FROM deposits e JOIN income_sources s ON s.id = e.source_id
           ORDER BY e.id;`,
        ).map((row) => [row.name, row.source_type, row.entry_type]),
      ).toEqual([
        ["Thrive", IncomeType.Work, IncomeType.Work],
        ["Thrive", IncomeType.Tip, IncomeType.Tip],
      ]);
    });
  });

  it("selects an existing source without asking for type again", async () => {
    const source = await sources.getOrCreate({
      name: "ATLAS",
      incomeType: IncomeType.Work,
    });
    const saved = await deposits.save(existingInput(80_000, source.id));
    expect(saved.source.id).toBe(source.id);
    expect(saved.incomeType).toBe(IncomeType.Work);
  });

  it("reuses case/whitespace variants only when name and attached type match", async () => {
    const first = await deposits.save(
      newInput(45_000, IncomeType.Work, "New Company XYZ"),
    );
    const second = await deposits.save(
      newInput(46_000, IncomeType.Work, "  new   company xyz  "),
    );
    const tip = await deposits.save(
      newInput(5_000, IncomeType.Tip, "new company xyz"),
    );
    expect(second.source.id).toBe(first.source.id);
    expect(tip.source.id).not.toBe(first.source.id);
    await database.read((sqlite) => {
      expect(
        queryRows(sqlite, "SELECT COUNT(*) AS count FROM income_sources;")[0]
          ?.count,
      ).toBe(2);
    });
  });

  it("allows two intentional identical same-day tip deposits", async () => {
    const source = await sources.getOrCreate({
      name: "Thrive",
      incomeType: IncomeType.Tip,
    });
    const value = existingInput(10_000, source.id);
    const first = await deposits.save(value);
    const second = await deposits.save(value);
    expect(first.entryUuid).not.toBe(second.entryUuid);
    await database.read((sqlite) => {
      expect(
        queryRows(sqlite, "SELECT COUNT(*) AS count FROM tip_income;")[0]
          ?.count,
      ).toBe(2);
    });
  });

  it("keeps inactive sources in history and omits them from deposit choices", async () => {
    const source = await sources.getOrCreate({
      name: "Old Employer",
      incomeType: IncomeType.Work,
      favorite: true,
    });
    await deposits.save(existingInput(20_000, source.id));
    await sources.setActive(source.id, false);
    expect((await sources.list(false)).map((item) => item.name)).not.toContain(
      "Old Employer",
    );
    expect(
      (await sources.list(true)).find((item) => item.id === source.id)?.active,
    ).toBe(false);
    await database.read((sqlite) => {
      expect(
        queryRows(sqlite, "SELECT source_name FROM deposits;")[0]?.source_name,
      ).toBe("Old Employer");
    });
  });

  it("updates source name, attached income type, favorite, active, and optional note", async () => {
    const source = await sources.getOrCreate({
      name: "Client",
      incomeType: IncomeType.Work,
    });
    await deposits.save(existingInput(10_000, source.id));
    const updated = await sources.updateManagement(
      source.id,
      "Client Studio",
      IncomeType.Freelance,
      true,
      false,
      "Seasonal design",
    );
    expect(updated).toMatchObject({
      name: "Client Studio",
      normalizedName: "client studio",
      incomeType: IncomeType.Freelance,
      favorite: true,
      active: false,
      note: "Seasonal design",
    });
    await database.read((sqlite) => {
      expect(
        queryRows(sqlite, "SELECT income_type FROM deposits;")[0]?.income_type,
      ).toBe(IncomeType.Freelance);
    });
  });

  it("supports reimbursement, other income, backdates, and truly optional notes", async () => {
    await deposits.save({
      ...newInput(12_345, IncomeType.Reimbursement, "Insurance Company"),
      transactionDate: "2025-12-31",
      note: "Medical reimbursement",
    });
    await deposits.save({
      ...newInput(5_000, IncomeType.Other, "Other"),
      note: "",
    });
    await database.read((sqlite) => {
      expect(
        queryRows(
          sqlite,
          "SELECT income_type, transaction_date, note FROM deposits ORDER BY id;",
        ).map((row) => [row.income_type, row.transaction_date, row.note]),
      ).toEqual([
        [IncomeType.Reimbursement, "2025-12-31", "Medical reimbursement"],
        [IncomeType.Other, "2026-08-08", null],
      ]);
    });
  });

  it("orders favorites and recently used sources before unused sources", async () => {
    await sources.getOrCreate({ name: "Unused", incomeType: IncomeType.Work });
    await sources.getOrCreate({
      name: "Favorite",
      incomeType: IncomeType.Work,
      favorite: true,
    });
    await deposits.save(newInput(100, IncomeType.Work, "Recent"));
    expect((await sources.list(false)).map((source) => source.name)).toEqual([
      "Favorite",
      "Recent",
      "Unused",
    ]);
  });

  it("validates amount, date, time, and source selection", async () => {
    await expect(
      deposits.save(newInput(0, IncomeType.Work, "Thrive")),
    ).rejects.toThrow("positive");
    await expect(
      deposits.save({
        ...newInput(100, IncomeType.Work, "Thrive"),
        transactionDate: "2026-02-30",
      }),
    ).rejects.toThrow("date");
    await expect(
      deposits.save({
        ...newInput(100, IncomeType.Work, "Thrive"),
        transactionTime: "25:00",
      }),
    ).rejects.toThrow("time");
    await expect(
      deposits.save(newInput(100, IncomeType.Work, " ")),
    ).rejects.toThrow("source");
  });

  it("produces exact monthly and per-source dashboard aggregates", async () => {
    await deposits.save(newInput(50_000, IncomeType.Work, "Thrive"));
    await deposits.save(newInput(12_000, IncomeType.Tip, "Thrive"));
    await deposits.save(newInput(40_000, IncomeType.Work, "WPR"));
    const summary = await new DashboardService(database).summary(
      "2026-08",
      new Date(2026, 7, 9),
    );
    expect(summary.incomeCents).toBe(102_000);
    expect(summary.netCents).toBe(102_000);
    expect(summary.bySource).toEqual([
      { name: "Thrive", amountCents: 50_000 },
      { name: "WPR", amountCents: 40_000 },
      { name: "Thrive", amountCents: 12_000 },
    ]);
    expect(summary.workBySource).toEqual([
      { name: "Thrive", amountCents: 50_000 },
      { name: "WPR", amountCents: 40_000 },
    ]);
    expect(summary.tipsBySource).toEqual([
      { name: "Thrive", amountCents: 12_000 },
    ]);
  });
});

function newInput(
  amountCents: number,
  incomeType: IncomeType,
  name: string,
): DepositInput {
  return {
    amountCents,
    source: { kind: "new", name, incomeType },
    transactionDate: "2026-08-08",
    transactionTime: "12:34",
  };
}

function existingInput(amountCents: number, sourceId: number): DepositInput {
  return {
    amountCents,
    source: { kind: "existing", sourceId },
    transactionDate: "2026-08-08",
    transactionTime: "12:34",
  };
}
