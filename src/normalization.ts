export function normalizeSourceName(name: string): string {
  return name
    .normalize("NFKC")
    .trim()
    .replace(/\s+/gu, " ")
    .toLocaleLowerCase("en-US");
}

export function requireSourceName(name: string): string {
  const displayName = name.normalize("NFKC").trim().replace(/\s+/gu, " ");
  if (displayName.length === 0) throw new Error("Income source is required.");
  if (displayName.length > 120)
    throw new Error("Income source must be 120 characters or fewer.");
  return displayName;
}

export function normalizeMerchant(value: string): string {
  return value
    .normalize("NFKC")
    .trim()
    .replace(/\s+/gu, " ")
    .toLocaleLowerCase("en-US");
}

export function normalizeAccountName(name: string): string {
  return name
    .normalize("NFKC")
    .trim()
    .replace(/\s+/gu, " ")
    .toLocaleLowerCase("en-US");
}

export function requireAccountName(name: string): string {
  const displayName = name.normalize("NFKC").trim().replace(/\s+/gu, " ");
  if (displayName.length === 0) throw new Error("Account name is required.");
  if (displayName.length > 120)
    throw new Error("Account name must be 120 characters or fewer.");
  return displayName;
}
