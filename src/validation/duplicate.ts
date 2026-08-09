import { normalizeMerchant } from "../normalization";

interface ReceiptIdentity {
  readonly merchant: string;
  readonly transactionDate: string;
  readonly transactionTime: string | null;
  readonly amountCents: number;
  readonly receiptNumber: string | null;
}

export async function receiptFingerprint(
  receipt: ReceiptIdentity,
  cryptoProvider: Crypto = globalThis.crypto,
): Promise<Uint8Array> {
  const canonical = [
    normalizeMerchant(receipt.merchant),
    receipt.transactionDate,
    receipt.transactionTime ?? "",
    receipt.amountCents.toString(),
    receipt.receiptNumber
      ?.normalize("NFKC")
      .trim()
      .toLocaleLowerCase("en-US") ?? "",
  ].join("\u001f");
  return new Uint8Array(
    await cryptoProvider.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(canonical),
    ),
  );
}
