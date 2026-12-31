import type { Database } from "sql.js";
import type { FinanceDatabase } from "../database/database";
import { queryRows, requireNumber, requireString } from "../database/query";

export interface MerchantChoice {
  readonly name: string;
  readonly normalizedName: string;
  readonly lastUsedAt: number;
}

export class MerchantService {
  constructor(private readonly database: FinanceDatabase) {}

  list(): Promise<readonly MerchantChoice[]> {
    return this.database.read((database) => merchantChoices(database));
  }

  resolveInTransaction(
    database: Database,
    value: string | null,
  ): string | null {
    if (value === null || value.trim().length === 0) return null;
    const displayName = cleanMerchantName(value);
    const normalized = normalizeMerchantName(displayName);
    const existing = merchantChoices(database).find(
      (merchant) => merchant.normalizedName === normalized,
    );
    return existing?.name ?? displayName;
  }
}

export function normalizeMerchantName(value: string): string {
  return cleanMerchantName(value).toLocaleLowerCase("en-US");
}

export function cleanMerchantName(value: string): string {
  const displayName = value.normalize("NFKC").trim().replace(/\s+/gu, " ");
  if (displayName.length === 0) throw new Error("Merchant name is empty.");
  if (displayName.length > 120)
    throw new Error("Merchant name must be 120 characters or fewer.");
  return displayName;
}

function merchantChoices(database: Database): readonly MerchantChoice[] {
  const choices = queryRows(
    database,
    `SELECT merchant, MAX(created_at) AS last_used_at
     FROM ledger_entries
     WHERE entry_type = 0 AND voided_at IS NULL AND merchant IS NOT NULL AND length(trim(merchant)) > 0
     GROUP BY merchant
     ORDER BY last_used_at DESC, merchant COLLATE NOCASE;`,
  );
  const unique = new Map<string, MerchantChoice>();
  for (const row of choices) {
    const name = cleanMerchantName(requireString(row, "merchant"));
    const normalizedName = normalizeMerchantName(name);
    if (unique.has(normalizedName)) continue;
    unique.set(normalizedName, {
      name,
      normalizedName,
      lastUsedAt: requireNumber(row, "last_used_at"),
    });
  }
  return [...unique.values()];
}
