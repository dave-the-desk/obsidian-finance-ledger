import type { FinanceDatabase } from "../database/database";
import {
  nullableString,
  queryRows,
  requireNumber,
  requireString,
  type SqlRow,
} from "../database/query";
import { normalizeMerchant } from "../normalization";
import type { PossibleDuplicateTransaction } from "../types";

export interface DuplicateCandidateInput {
  readonly accountId: number;
  readonly merchant: string | null;
  readonly transactionDate: string;
  readonly transactionTime: string | null;
  readonly amountCents: number;
}

export class DuplicateDetectionService {
  constructor(private readonly database: FinanceDatabase) {}

  findAll(): Promise<readonly PossibleDuplicateTransaction[]> {
    return this.database.read((database) => {
      const rows = queryRows(
        database,
        `SELECT entry_uuid, account_id, merchant, transaction_date,
                transaction_time, amount_cents
         FROM ledger_entries
         WHERE entry_type = 0 AND voided_at IS NULL
         ORDER BY transaction_date, account_id, amount_cents, id;`,
      );
      const results: PossibleDuplicateTransaction[] = [];
      for (let firstIndex = 0; firstIndex < rows.length; firstIndex += 1) {
        const first = rows[firstIndex];
        if (first === undefined) continue;
        for (
          let secondIndex = firstIndex + 1;
          secondIndex < rows.length;
          secondIndex += 1
        ) {
          const second = rows[secondIndex];
          if (second === undefined) continue;
          if (!sameIdentity(first, second)) continue;
          results.push(pairFromRows(first, second));
        }
      }
      return results;
    });
  }

  findFor(
    input: DuplicateCandidateInput,
  ): Promise<readonly { readonly entryUuid: string }[]> {
    return this.database.read((database) =>
      queryRows(
        database,
        `SELECT entry_uuid, account_id, merchant, transaction_date,
                transaction_time, amount_cents
         FROM ledger_entries
         WHERE entry_type = 0 AND voided_at IS NULL
           AND account_id = ? AND transaction_date = ? AND amount_cents = ?;`,
        [input.accountId, input.transactionDate, input.amountCents],
      )
        .filter(
          (row) =>
            sameMerchant(nullableString(row, "merchant"), input.merchant) &&
            similarTimes(
              nullableString(row, "transaction_time"),
              input.transactionTime,
            ),
        )
        .map((row) => ({ entryUuid: requireString(row, "entry_uuid") })),
    );
  }
}

function sameIdentity(first: SqlRow, second: SqlRow): boolean {
  return (
    requireNumber(first, "account_id") ===
      requireNumber(second, "account_id") &&
    requireString(first, "transaction_date") ===
      requireString(second, "transaction_date") &&
    requireNumber(first, "amount_cents") ===
      requireNumber(second, "amount_cents") &&
    sameMerchant(
      nullableString(first, "merchant"),
      nullableString(second, "merchant"),
    ) &&
    similarTimes(
      nullableString(first, "transaction_time"),
      nullableString(second, "transaction_time"),
    )
  );
}

function pairFromRows(
  first: SqlRow,
  second: SqlRow,
): PossibleDuplicateTransaction {
  return {
    firstEntryUuid: requireString(first, "entry_uuid"),
    secondEntryUuid: requireString(second, "entry_uuid"),
    accountId: requireNumber(first, "account_id"),
    merchant: nullableString(first, "merchant"),
    transactionDate: requireString(first, "transaction_date"),
    amountCents: requireNumber(first, "amount_cents"),
    firstTime: nullableString(first, "transaction_time"),
    secondTime: nullableString(second, "transaction_time"),
  };
}

function sameMerchant(first: string | null, second: string | null): boolean {
  if (first === null || second === null) return first === second;
  return normalizeMerchant(first) === normalizeMerchant(second);
}

function similarTimes(first: string | null, second: string | null): boolean {
  if (first === null || second === null) return first === second;
  const difference = Math.abs(minutes(first) - minutes(second));
  return Math.min(difference, 24 * 60 - difference) <= 15;
}

function minutes(value: string): number {
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
}
