const STREET =
  /\b\d{1,6}\s+[A-Z0-9.' -]+\s(?:ST|STREET|AVE|AVENUE|RD|ROAD|BLVD|DR|DRIVE|HWY|WAY|LN|LANE)\b/iu;
const CITY_STATE_ZIP = /\b[A-Z][A-Z.' -]+,?\s+[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/iu;

export function parseAddress(lines: readonly string[]): string | null {
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line === undefined || !STREET.test(line)) continue;
    const next = lines[index + 1];
    return next !== undefined && CITY_STATE_ZIP.test(next)
      ? `${line}, ${next}`
      : line;
  }
  return null;
}
