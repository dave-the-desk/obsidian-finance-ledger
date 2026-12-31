import { DEFAULT_CURRENCY } from "../constants";
import type { FinanceDatabase } from "../database/database";
import { isValidIsoDate, isValidTime } from "../dates";
import { requirePositiveCents } from "../money";
import {
  ClearingStatus,
  EntryStatus,
  EntryType,
  type SavedTransfer,
  type TransferInput,
} from "../types";
import { createUuid } from "../uuid";
import {
  DEFAULT_CHECKING_ACCOUNT,
  DEFAULT_CREDIT_CARD_ACCOUNT,
} from "./account-service";
import type { AccountService } from "./account-service";

export class TransferService {
  constructor(
    private readonly database: FinanceDatabase,
    private readonly accounts: AccountService,
    private readonly uuid: () => string = createUuid,
    private readonly nowSeconds: () => number = () =>
      Math.floor(Date.now() / 1000),
  ) {}

  save(input: TransferInput): Promise<SavedTransfer> {
    validateTransfer(input);
    return this.database.write((database) => {
      const source = this.accounts.requireByIdInTransaction(
        database,
        input.sourceAccountId,
      );
      const destination = this.accounts.requireByIdInTransaction(
        database,
        input.destinationAccountId,
      );
      if (!source.active || !destination.active)
        throw new Error("Transfers require active accounts.");
      const entryUuid = this.uuid();
      const clearingStatus = input.clearingStatus ?? ClearingStatus.Posted;
      database.run(
        `INSERT INTO ledger_entries (
          entry_uuid, entry_type, account_id, source_account_id,
          destination_account_id, transfer_uuid, transaction_date,
          transaction_time, amount_cents, currency, status, clearing_status,
          note, created_at
        ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          entryUuid,
          EntryType.Transfer,
          source.id,
          destination.id,
          entryUuid,
          input.transactionDate,
          input.transactionTime,
          input.amountCents,
          DEFAULT_CURRENCY,
          EntryStatus.Normal,
          clearingStatus,
          cleanNote(input.note),
          this.nowSeconds(),
        ],
      );
      return {
        entryUuid,
        sourceAccount: source,
        destinationAccount: destination,
        amountCents: input.amountCents,
        clearingStatus,
      };
    });
  }

  payCreditCard(
    input: Omit<TransferInput, "sourceAccountId" | "destinationAccountId">,
  ): Promise<SavedTransfer> {
    return this.database
      .read((database) => ({
        sourceAccountId: this.accounts.requireByNormalizedNameInTransaction(
          database,
          DEFAULT_CHECKING_ACCOUNT,
        ).id,
        destinationAccountId:
          this.accounts.requireByNormalizedNameInTransaction(
            database,
            DEFAULT_CREDIT_CARD_ACCOUNT,
          ).id,
      }))
      .then((accountIds) => this.save({ ...input, ...accountIds }));
  }
}

export function validateTransfer(input: TransferInput): void {
  requirePositiveCents(input.amountCents);
  if (!Number.isSafeInteger(input.sourceAccountId) || input.sourceAccountId < 1)
    throw new Error("Choose a valid source account.");
  if (
    !Number.isSafeInteger(input.destinationAccountId) ||
    input.destinationAccountId < 1
  )
    throw new Error("Choose a valid destination account.");
  if (input.sourceAccountId === input.destinationAccountId)
    throw new Error("Transfer accounts must be different.");
  if (!isValidIsoDate(input.transactionDate))
    throw new Error("Transfer date is invalid.");
  if (input.transactionTime !== null && !isValidTime(input.transactionTime))
    throw new Error("Transfer time is invalid.");
  if (!isClearingStatus(input.clearingStatus ?? ClearingStatus.Posted))
    throw new Error("Clearing status is invalid.");
}

export function isClearingStatus(value: number): value is ClearingStatus {
  const values: readonly number[] = [
    ClearingStatus.Unknown,
    ClearingStatus.Pending,
    ClearingStatus.Posted,
    ClearingStatus.Reconciled,
  ];
  return values.includes(value);
}

function cleanNote(note: string | null | undefined): string | null {
  const clean = note?.trim() ?? "";
  return clean.length === 0 ? null : clean;
}
