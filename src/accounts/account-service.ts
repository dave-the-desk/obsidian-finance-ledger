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
import { isValidIsoDate } from "../dates";
import { normalizeAccountName, requireAccountName } from "../normalization";
import {
  AccountType,
  type Account,
  type AccountOpeningBalance,
} from "../types";

export const DEFAULT_CHECKING_ACCOUNT = "capital one checking";
export const DEFAULT_CASH_TIPS_ACCOUNT = "cash / undeposited tips";
export const DEFAULT_CREDIT_CARD_ACCOUNT = "capital one credit card";

export interface AccountInput {
  readonly name: string;
  readonly accountType: AccountType;
  readonly institution?: string | null;
  readonly includeInLiquidCash?: boolean;
  readonly includeInNetWorth?: boolean;
}

export class AccountService {
  constructor(
    private readonly database: FinanceDatabase,
    private readonly nowSeconds: () => number = () =>
      Math.floor(Date.now() / 1000),
  ) {}

  list(includeInactive = true): Promise<readonly Account[]> {
    return this.database.read((database) =>
      queryRows(
        database,
        `SELECT * FROM accounts ${includeInactive ? "" : "WHERE active = 1"}
         ORDER BY active DESC, name COLLATE NOCASE;`,
      ).map(accountFromRow),
    );
  }

  create(input: AccountInput): Promise<Account> {
    const name = requireAccountName(input.name);
    const normalized = normalizeAccountName(name);
    requireAccountType(input.accountType);
    return this.database.write((database) => {
      database.run(
        `INSERT INTO accounts (
          name, normalized_name, account_type, institution,
          include_in_liquid_cash, include_in_net_worth, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?);`,
        [
          name,
          normalized,
          input.accountType,
          cleanText(input.institution ?? null),
          input.includeInLiquidCash === true ? 1 : 0,
          input.includeInNetWorth === false ? 0 : 1,
          this.nowSeconds(),
        ],
      );
      const id = queryOne(database, "SELECT last_insert_rowid() AS id;");
      if (id === null) throw new Error("SQLite did not return the account ID.");
      return this.requireByIdInTransaction(database, requireNumber(id, "id"));
    });
  }

  setActive(id: number, active: boolean): Promise<Account> {
    return this.database.write((database) => {
      database.run(
        "UPDATE accounts SET active = ?, updated_at = ? WHERE id = ?;",
        [active ? 1 : 0, this.nowSeconds(), id],
      );
      return this.requireByIdInTransaction(database, id);
    });
  }

  setOpeningBalance(
    accountId: number,
    openingDate: string,
    balanceCents: number,
    note: string | null = null,
  ): Promise<AccountOpeningBalance> {
    if (!isValidIsoDate(openingDate))
      return Promise.reject(new Error("Opening-balance date is invalid."));
    if (!Number.isSafeInteger(balanceCents))
      return Promise.reject(
        new Error("Opening balance must be an integer number of cents."),
      );
    return this.database.write((database) => {
      this.requireByIdInTransaction(database, accountId);
      const existing = queryOne(
        database,
        "SELECT created_at FROM account_opening_balances WHERE account_id = ?;",
        [accountId],
      );
      const now = this.nowSeconds();
      database.run(
        `INSERT INTO account_opening_balances (
          account_id, opening_date, balance_cents, note, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(account_id) DO UPDATE SET
          opening_date = excluded.opening_date,
          balance_cents = excluded.balance_cents,
          note = excluded.note,
          updated_at = excluded.updated_at;`,
        [
          accountId,
          openingDate,
          balanceCents,
          cleanText(note),
          existing === null ? now : requireNumber(existing, "created_at"),
          existing === null ? null : now,
        ],
      );
      return requireOpeningBalance(database, accountId);
    });
  }

  openingBalances(): Promise<readonly AccountOpeningBalance[]> {
    return this.database.read((database) =>
      queryRows(
        database,
        "SELECT * FROM account_opening_balances ORDER BY account_id;",
      ).map(openingBalanceFromRow),
    );
  }

  requireByIdInTransaction(database: Database, id: number): Account {
    if (!Number.isSafeInteger(id) || id < 1)
      throw new Error("Choose a valid account.");
    const row = queryOne(database, "SELECT * FROM accounts WHERE id = ?;", [
      id,
    ]);
    if (row === null) throw new Error("Choose a valid account.");
    return accountFromRow(row);
  }

  requireByNormalizedNameInTransaction(
    database: Database,
    normalizedName: string,
  ): Account {
    const row = queryOne(
      database,
      "SELECT * FROM accounts WHERE normalized_name = ?;",
      [normalizedName],
    );
    if (row === null)
      throw new Error(`Required account is missing: ${normalizedName}.`);
    return accountFromRow(row);
  }
}

function requireOpeningBalance(
  database: Database,
  accountId: number,
): AccountOpeningBalance {
  const row = queryOne(
    database,
    "SELECT * FROM account_opening_balances WHERE account_id = ?;",
    [accountId],
  );
  if (row === null) throw new Error("Opening balance could not be read.");
  return openingBalanceFromRow(row);
}

function accountFromRow(row: SqlRow): Account {
  const accountType = requireString(row, "account_type");
  requireAccountType(accountType);
  return {
    id: requireNumber(row, "id"),
    name: requireString(row, "name"),
    normalizedName: requireString(row, "normalized_name"),
    accountType,
    institution: nullableString(row, "institution"),
    active: requireNumber(row, "active") === 1,
    includeInLiquidCash: requireNumber(row, "include_in_liquid_cash") === 1,
    includeInNetWorth: requireNumber(row, "include_in_net_worth") === 1,
    createdAt: requireNumber(row, "created_at"),
    updatedAt: nullableNumber(row, "updated_at"),
  };
}

function openingBalanceFromRow(row: SqlRow): AccountOpeningBalance {
  return {
    accountId: requireNumber(row, "account_id"),
    openingDate: requireString(row, "opening_date"),
    balanceCents: requireNumber(row, "balance_cents"),
    note: nullableString(row, "note"),
    createdAt: requireNumber(row, "created_at"),
    updatedAt: nullableNumber(row, "updated_at"),
  };
}

function requireAccountType(value: string): asserts value is AccountType {
  const values: readonly string[] = Object.values(AccountType);
  if (!values.includes(value)) throw new Error("Account type is invalid.");
}

function cleanText(value: string | null): string | null {
  const clean = value?.trim() ?? "";
  return clean.length === 0 ? null : clean;
}
