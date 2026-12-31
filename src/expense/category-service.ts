import type { Database } from "sql.js";
import type { FinanceDatabase } from "../database/database";
import {
  queryOne,
  queryRows,
  requireNumber,
  requireString,
  type SqlRow,
} from "../database/query";
import type { ExpenseCategory } from "../types";

export class ExpenseCategoryService {
  constructor(
    private readonly database: FinanceDatabase,
    private readonly nowSeconds: () => number = () =>
      Math.floor(Date.now() / 1000),
  ) {}

  list(): Promise<readonly ExpenseCategory[]> {
    return this.database.read((database) =>
      queryRows(
        database,
        "SELECT * FROM expense_categories ORDER BY name COLLATE NOCASE;",
      ).map(categoryFromRow),
    );
  }

  async listEconomic(): Promise<readonly ExpenseCategory[]> {
    return (await this.list()).filter(
      ({ normalizedName }) => normalizedName !== "credit card payment",
    );
  }

  getOrCreate(name: string): Promise<ExpenseCategory> {
    return this.database.write((database) =>
      this.getOrCreateInTransaction(database, name),
    );
  }

  getOrCreateInTransaction(database: Database, name: string): ExpenseCategory {
    const displayName = requireCategoryName(name);
    const normalized = normalizeCategoryName(displayName);
    const existing = queryOne(
      database,
      "SELECT * FROM expense_categories WHERE normalized_name = ?;",
      [normalized],
    );
    if (existing !== null) return categoryFromRow(existing);
    database.run(
      "INSERT INTO expense_categories (name, normalized_name, created_at) VALUES (?, ?, ?);",
      [displayName, normalized, this.nowSeconds()],
    );
    const id = queryOne(database, "SELECT last_insert_rowid() AS id;");
    if (id === null)
      throw new Error("SQLite did not return the new category ID.");
    return requireCategoryById(database, requireNumber(id, "id"));
  }

  requireById(database: Database, id: number): ExpenseCategory {
    return requireCategoryById(database, id);
  }
}

export function normalizeCategoryName(value: string): string {
  return value
    .normalize("NFKC")
    .trim()
    .replace(/\s+/gu, " ")
    .toLocaleLowerCase("en-US");
}

function requireCategoryName(value: string): string {
  const display = value.normalize("NFKC").trim().replace(/\s+/gu, " ");
  if (display.length === 0) throw new Error("Expense category is required.");
  if (display.length > 80)
    throw new Error("Expense category must be 80 characters or fewer.");
  return display;
}

function requireCategoryById(database: Database, id: number): ExpenseCategory {
  const row = queryOne(
    database,
    "SELECT * FROM expense_categories WHERE id = ?;",
    [id],
  );
  if (row === null) throw new Error("Choose a valid expense category.");
  return categoryFromRow(row);
}

function categoryFromRow(row: SqlRow): ExpenseCategory {
  return {
    id: requireNumber(row, "id"),
    name: requireString(row, "name"),
    normalizedName: requireString(row, "normalized_name"),
    createdAt: requireNumber(row, "created_at"),
  };
}
