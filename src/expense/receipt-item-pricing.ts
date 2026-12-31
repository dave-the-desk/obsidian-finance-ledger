export function receiptItemTotalCents(
  quantity: number,
  unitPriceCents: number,
): number {
  if (!Number.isFinite(quantity) || quantity <= 0)
    throw new Error("Every item quantity must be greater than zero.");
  if (!Number.isSafeInteger(unitPriceCents))
    throw new Error("Every unit price must use whole cents.");
  const total = Math.round(quantity * unitPriceCents);
  if (!Number.isSafeInteger(total))
    throw new Error("The calculated item total is too large.");
  return total;
}
