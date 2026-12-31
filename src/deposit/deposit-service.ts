import { DEFAULT_CURRENCY } from "../constants";
import type { FinanceDatabase } from "../database/database";
import { isValidIsoDate, isValidTime } from "../dates";
import { requirePositiveCents } from "../money";
import type { SourceService } from "../sources/source-service";
import {
  ClearingStatus,
  EntryStatus,
  EntryType,
  type DepositInput,
  type SavedDeposit,
} from "../types";
import { createUuid } from "../uuid";

export class DepositService {
  constructor(
    private readonly database: FinanceDatabase,
    private readonly sources: SourceService,
    private readonly uuid: () => string = createUuid,
    private readonly nowSeconds: () => number = () =>
      Math.floor(Date.now() / 1000),
  ) {}

  async save(input: DepositInput): Promise<SavedDeposit> {
    validateDeposit(input);
    const entryUuid = this.uuid();
    return this.database.write((database) => {
      const source =
        input.source.kind === "existing"
          ? this.sources.requireByIdInTransaction(
              database,
              input.source.sourceId,
            )
          : this.sources.getOrCreateInTransaction(database, {
              name: input.source.name,
              incomeType: input.source.incomeType,
            });
      database.run(
        `INSERT INTO ledger_entries (
           entry_uuid, entry_type, income_type, source_id,
           account_id,
           transaction_date, transaction_time, amount_cents, currency,
           status, clearing_status, note, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          entryUuid,
          EntryType.Income,
          source.incomeType,
          source.id,
          input.accountId ?? 1,
          input.transactionDate,
          input.transactionTime,
          input.amountCents,
          DEFAULT_CURRENCY,
          EntryStatus.Normal,
          input.clearingStatus ?? ClearingStatus.Posted,
          input.note?.trim() || null,
          this.nowSeconds(),
        ],
      );
      return {
        entryUuid,
        source,
        amountCents: input.amountCents,
        incomeType: source.incomeType,
      };
    });
  }
}

export function validateDeposit(input: DepositInput): void {
  requirePositiveCents(input.amountCents);
  if (!isValidIsoDate(input.transactionDate))
    throw new Error("Deposit date is invalid.");
  if (!isValidTime(input.transactionTime))
    throw new Error("Deposit time is invalid.");
  if (
    input.accountId !== undefined &&
    (!Number.isSafeInteger(input.accountId) || input.accountId < 1)
  )
    throw new Error("Choose a valid deposit account.");
  if (input.source.kind === "existing") {
    if (
      !Number.isSafeInteger(input.source.sourceId) ||
      input.source.sourceId < 1
    )
      throw new Error("Choose a valid income source.");
  } else if (input.source.name.trim().length === 0) {
    throw new Error("New income source name is required.");
  }
}
