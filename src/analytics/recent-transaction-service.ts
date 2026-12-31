import type { FinanceDatabase } from "../database/database";
import { budgetWeekForDate } from "../budget/budget-period";
import {
  nullableString,
  queryRows,
  requireNumber,
  requireString,
} from "../database/query";
import { EntryType, type RecentTransaction } from "../types";
import { localDateTime } from "../dates";

export type RecentTransactionFilter =
  | "ALL"
  | "EXPENSES"
  | "INCOME"
  | "TRANSFERS"
  | "PENDING"
  | "THIS_WEEK"
  | "THIS_MONTH";

const RECENT_TRANSACTION_FILTERS: readonly RecentTransactionFilter[] = [
  "ALL",
  "EXPENSES",
  "INCOME",
  "TRANSFERS",
  "PENDING",
  "THIS_WEEK",
  "THIS_MONTH",
];

export class RecentTransactionService {
  constructor(private readonly database: FinanceDatabase) {}

  list(
    limit = 20,
    filter: RecentTransactionFilter = "ALL",
    today = new Date(),
  ): Promise<readonly RecentTransaction[]> {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200)
      return Promise.reject(new Error("Recent-transaction limit is invalid."));
    if (!RECENT_TRANSACTION_FILTERS.includes(filter))
      return Promise.reject(new Error("Recent-transaction filter is invalid."));
    const where = ["e.voided_at IS NULL"];
    const parameters: (number | string)[] = [];
    if (filter === "EXPENSES") where.push("e.entry_type = 0");
    if (filter === "INCOME") where.push("e.entry_type = 1");
    if (filter === "TRANSFERS") where.push("e.entry_type = 2");
    if (filter === "PENDING") where.push("e.clearing_status = 1");
    const localDate = localDateTime(today).date;
    if (filter === "THIS_WEEK") {
      const week = budgetWeekForDate(localDate);
      where.push("e.transaction_date BETWEEN ? AND ?");
      parameters.push(week.start, week.end);
    }
    if (filter === "THIS_MONTH") {
      where.push("e.transaction_date LIKE ?");
      parameters.push(`${localDate.slice(0, 7)}%`);
    }
    parameters.push(limit);
    return this.database.read((database) =>
      queryRows(
        database,
        `SELECT e.entry_uuid, e.entry_type, e.transaction_date, e.amount_cents,
          e.clearing_status, e.merchant, s.name AS source_name,
          c.name AS category_name,
          COALESCE(a.name, source_account.name || ' → ' || destination_account.name,
            'Unknown account') AS account_name,
          (SELECT b.code FROM budget_category_mappings m
           JOIN budget_buckets b ON b.id = m.budget_bucket_id
           WHERE m.expense_category_id = e.expense_category_id
             AND m.effective_start <= e.transaction_date
             AND (m.effective_end IS NULL OR m.effective_end >= e.transaction_date)
           ORDER BY m.effective_start DESC LIMIT 1) AS budget_bucket
         FROM ledger_entries e
         LEFT JOIN income_sources s ON s.id = e.source_id
         LEFT JOIN expense_categories c ON c.id = e.expense_category_id
         LEFT JOIN accounts a ON a.id = e.account_id
         LEFT JOIN accounts source_account ON source_account.id = e.source_account_id
         LEFT JOIN accounts destination_account ON destination_account.id = e.destination_account_id
         WHERE ${where.join(" AND ")}
         ORDER BY e.transaction_date DESC, COALESCE(e.transaction_time, '99:99') DESC,
                  e.created_at DESC LIMIT ?;`,
        parameters,
      ).map((row) => {
        const entryType = requireNumber(row, "entry_type");
        return {
          entryUuid: requireString(row, "entry_uuid"),
          transactionDate: requireString(row, "transaction_date"),
          displayName:
            nullableString(row, "merchant") ??
            nullableString(row, "source_name") ??
            nullableString(row, "category_name") ??
            "Transfer",
          accountName: requireString(row, "account_name"),
          type:
            entryType === Number(EntryType.Expense)
              ? "EXPENSE"
              : entryType === Number(EntryType.Income)
                ? "INCOME"
                : "TRANSFER",
          categoryName: nullableString(row, "category_name"),
          budgetBucket: nullableString(row, "budget_bucket"),
          amountCents: requireNumber(row, "amount_cents"),
          clearingStatus: requireNumber(row, "clearing_status"),
        };
      }),
    );
  }
}
