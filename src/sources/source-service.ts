import type { Database } from "sql.js";
import type { FinanceDatabase } from "../database/database";
import {
  nullableNumber,
  nullableString,
  queryOne,
  queryRows,
  requireNumber,
  requireString,
  type SqlRow,
} from "../database/query";
import { isIncomeType } from "../income-type";
import { normalizeSourceName, requireSourceName } from "../normalization";
import type { IncomeSource, IncomeType } from "../types";

export interface SourceInput {
  readonly name: string;
  readonly incomeType: IncomeType;
  readonly favorite?: boolean;
  readonly active?: boolean;
  readonly note?: string | null;
}

export class SourceService {
  constructor(
    private readonly database: FinanceDatabase,
    private readonly nowSeconds: () => number = () =>
      Math.floor(Date.now() / 1000),
  ) {}

  list(
    includeInactive = true,
    incomeType: IncomeType | null = null,
  ): Promise<readonly IncomeSource[]> {
    return this.database.read((database) => {
      const filters: string[] = [];
      const parameters: number[] = [];
      if (!includeInactive) filters.push("s.active = 1");
      if (incomeType !== null) {
        filters.push("s.income_type = ?");
        parameters.push(incomeType);
      }
      return queryRows(
        database,
        `
          SELECT s.*, MAX(e.created_at) AS last_used_at
          FROM income_sources s
          LEFT JOIN ledger_entries e ON e.source_id = s.id AND e.voided_at IS NULL
          ${filters.length === 0 ? "" : `WHERE ${filters.join(" AND ")}`}
          GROUP BY s.id
          ORDER BY s.active DESC, s.favorite DESC,
                   last_used_at IS NULL ASC, last_used_at DESC,
                   s.name COLLATE NOCASE ASC, s.income_type ASC
        `,
        parameters,
      ).map(sourceFromRow);
    });
  }

  getOrCreate(input: SourceInput): Promise<IncomeSource> {
    return this.database.write((database) =>
      this.getOrCreateInTransaction(database, input),
    );
  }

  setActive(id: number, active: boolean): Promise<IncomeSource> {
    return this.updateBoolean(id, "active", active);
  }

  setFavorite(id: number, favorite: boolean): Promise<IncomeSource> {
    return this.updateBoolean(id, "favorite", favorite);
  }

  updateManagement(
    id: number,
    name: string,
    incomeType: IncomeType,
    favorite: boolean,
    active: boolean,
    note: string | null,
  ): Promise<IncomeSource> {
    const displayName = requireSourceName(name);
    const normalized = normalizeSourceName(displayName);
    if (!isIncomeType(incomeType))
      return Promise.reject(new Error("Income type is invalid."));
    return this.database.write((database) => {
      database.run(
        `UPDATE income_sources
         SET name = ?, normalized_name = ?, income_type = ?, favorite = ?, active = ?, note = ?
         WHERE id = ?;`,
        [
          displayName,
          normalized,
          incomeType,
          favorite ? 1 : 0,
          active ? 1 : 0,
          cleanNote(note),
          id,
        ],
      );
      return this.requireByIdInTransaction(database, id);
    });
  }

  getOrCreateInTransaction(
    database: Database,
    input: SourceInput,
  ): IncomeSource {
    const displayName = requireSourceName(input.name);
    const normalized = normalizeSourceName(displayName);
    if (!isIncomeType(input.incomeType))
      throw new Error("Income type is invalid.");
    const existing = queryOne(
      database,
      `SELECT *, NULL AS last_used_at FROM income_sources
       WHERE normalized_name = ? AND income_type = ?;`,
      [normalized, input.incomeType],
    );
    if (existing !== null) return sourceFromRow(existing);
    database.run(
      `INSERT INTO income_sources
        (name, normalized_name, income_type, favorite, active, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?);`,
      [
        displayName,
        normalized,
        input.incomeType,
        input.favorite === true ? 1 : 0,
        input.active === false ? 0 : 1,
        cleanNote(input.note ?? null),
        this.nowSeconds(),
      ],
    );
    const id = queryOne(database, "SELECT last_insert_rowid() AS id;");
    if (id === null)
      throw new Error("SQLite did not return the new income source ID.");
    return this.requireByIdInTransaction(database, requireNumber(id, "id"));
  }

  requireByIdInTransaction(database: Database, id: number): IncomeSource {
    const row = queryOne(
      database,
      "SELECT *, NULL AS last_used_at FROM income_sources WHERE id = ?;",
      [id],
    );
    if (row === null) throw new Error("Choose a valid income source.");
    return sourceFromRow(row);
  }

  private updateBoolean(
    id: number,
    field: "active" | "favorite",
    value: boolean,
  ): Promise<IncomeSource> {
    return this.database.write((database) => {
      database.run(`UPDATE income_sources SET ${field} = ? WHERE id = ?;`, [
        value ? 1 : 0,
        id,
      ]);
      return this.requireByIdInTransaction(database, id);
    });
  }
}

function sourceFromRow(row: SqlRow): IncomeSource {
  const incomeType = requireNumber(row, "income_type");
  if (!isIncomeType(incomeType))
    throw new Error("Stored income source type is invalid.");
  return {
    id: requireNumber(row, "id"),
    name: requireString(row, "name"),
    normalizedName: requireString(row, "normalized_name"),
    incomeType,
    favorite: requireNumber(row, "favorite") === 1,
    active: requireNumber(row, "active") === 1,
    note: nullableString(row, "note"),
    createdAt: requireNumber(row, "created_at"),
    lastUsedAt: nullableNumber(row, "last_used_at"),
  };
}

function cleanNote(note: string | null): string | null {
  const trimmed = note?.trim() ?? "";
  return trimmed.length === 0 ? null : trimmed;
}
