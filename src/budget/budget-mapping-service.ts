import type { FinanceDatabase } from "../database/database";
import {
  queryOne,
  queryRows,
  requireNumber,
  requireString,
} from "../database/query";
import { isValidIsoDate } from "../dates";
import { BudgetBucketCode } from "../types";
import { addLocalDays } from "./budget-period";

export interface BudgetCategoryMapping {
  readonly categoryId: number;
  readonly categoryName: string;
  readonly bucketCode: BudgetBucketCode | null;
}

export class BudgetMappingService {
  constructor(
    private readonly database: FinanceDatabase,
    private readonly nowSeconds: () => number = () =>
      Math.floor(Date.now() / 1000),
  ) {}

  list(effectiveDate: string): Promise<readonly BudgetCategoryMapping[]> {
    if (!isValidIsoDate(effectiveDate))
      return Promise.reject(new Error("Mapping date is invalid."));
    return this.database.read((database) =>
      queryRows(
        database,
        `SELECT c.id, c.name, (
          SELECT b.code FROM budget_category_mappings m
          JOIN budget_buckets b ON b.id = m.budget_bucket_id
          WHERE m.expense_category_id = c.id AND m.effective_start <= ?
            AND (m.effective_end IS NULL OR m.effective_end >= ?)
          ORDER BY m.effective_start DESC LIMIT 1
        ) AS bucket_code
        FROM expense_categories c ORDER BY c.name COLLATE NOCASE;`,
        [effectiveDate, effectiveDate],
      ).map((row) => {
        const code = row.bucket_code;
        return {
          categoryId: requireNumber(row, "id"),
          categoryName: requireString(row, "name"),
          bucketCode:
            code === null
              ? null
              : requireBucketCode(requireString(row, "bucket_code")),
        };
      }),
    );
  }

  setMapping(
    categoryId: number,
    bucketCode: BudgetBucketCode,
    effectiveStart: string,
  ): Promise<void> {
    if (!Number.isSafeInteger(categoryId) || categoryId < 1)
      return Promise.reject(new Error("Expense category is invalid."));
    requireBucketCode(bucketCode);
    if (!isValidIsoDate(effectiveStart))
      return Promise.reject(new Error("Mapping effective date is invalid."));
    return this.database.write((database) => {
      const category = queryOne(
        database,
        "SELECT id FROM expense_categories WHERE id = ?;",
        [categoryId],
      );
      if (category === null) throw new Error("Expense category was not found.");
      const bucket = queryOne(
        database,
        "SELECT id FROM budget_buckets WHERE code = ?;",
        [bucketCode],
      );
      if (bucket === null) throw new Error("Budget bucket was not found.");
      const bucketId = requireNumber(bucket, "id");
      const now = this.nowSeconds();
      const next = queryOne(
        database,
        `SELECT effective_start FROM budget_category_mappings
         WHERE expense_category_id = ? AND effective_start > ?
         ORDER BY effective_start LIMIT 1;`,
        [categoryId, effectiveStart],
      );
      database.run(
        `UPDATE budget_category_mappings SET effective_end = ?, updated_at = ?
         WHERE expense_category_id = ? AND effective_start < ?
           AND (effective_end IS NULL OR effective_end >= ?);`,
        [
          addLocalDays(effectiveStart, -1),
          now,
          categoryId,
          effectiveStart,
          effectiveStart,
        ],
      );
      database.run(
        `INSERT INTO budget_category_mappings (
          expense_category_id, budget_bucket_id, effective_start,
          effective_end, created_at
        ) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(expense_category_id, effective_start) DO UPDATE SET
          budget_bucket_id = excluded.budget_bucket_id,
          effective_end = excluded.effective_end,
          updated_at = excluded.created_at;`,
        [
          categoryId,
          bucketId,
          effectiveStart,
          next === null
            ? null
            : addLocalDays(requireString(next, "effective_start"), -1),
          now,
        ],
      );
    });
  }
}

function requireBucketCode(value: string): BudgetBucketCode {
  const values: readonly string[] = Object.values(BudgetBucketCode);
  if (!values.includes(value)) throw new Error("Budget bucket is invalid.");
  return value as BudgetBucketCode;
}
