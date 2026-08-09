const NON_MERCHANT = [
  /^WELCOME\b/iu,
  /^THANK\s+YOU\b/iu,
  /\bRECEIPT\b/iu,
  /\b\d{1,2}[:/]\d{2}\b/u,
  /\b(?:ST|STREET|AVE|AVENUE|RD|ROAD|BLVD|DR|DRIVE|HWY|WAY|LN|LANE)\b/iu,
  /\b\d{3}[-.)\s]\d{3}[-.\s]\d{4}\b/u,
  /^STORE\s*#/iu,
  /^\s*(?:SUB\s*TOTAL|TOTAL|TAX|TIP|GRATUITY|DISCOUNT|SAVINGS|AMOUNT\s+DUE)\b/iu,
];

export function parseMerchant(lines: readonly string[]): string | null {
  const corpus = lines.slice(0, 30).join("\n");
  if (/\bC[O0]STC[O0]\b/iu.test(corpus) || isCostcoTemplate(corpus)) {
    return "Costco Wholesale";
  }
  for (const line of lines.slice(0, 7)) {
    if (line.length < 2 || NON_MERCHANT.some((pattern) => pattern.test(line)))
      continue;
    if (/^[\d\W]+$/u.test(line)) continue;
    const stripped = line
      .replace(/\s+(?:STORE\s*)?#\s*[A-Z0-9-]+.*$/iu, "")
      .replace(/\s+#\s*[A-Z0-9-]+.*$/iu, "")
      .trim();
    if (stripped.length > 1) return displayCase(stripped);
  }
  return null;
}

function isCostcoTemplate(corpus: string): boolean {
  return (
    /\bSELF\s*-?\s*CHECKOUT\b/iu.test(corpus) &&
    /\bMEMBER\b/iu.test(corpus) &&
    /\b(?:I?TEMS\s+SOLD|KS\s+(?:SMALL|TOWE))/iu.test(corpus)
  );
}

function displayCase(value: string): string {
  if (value !== value.toUpperCase()) return value;
  return value
    .toLocaleLowerCase("en-US")
    .replace(/(^|[\s&'-])\p{L}/gu, (letter) =>
      letter.toLocaleUpperCase("en-US"),
    );
}
