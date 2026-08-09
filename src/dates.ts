export interface LocalDateTime {
  readonly date: string;
  readonly time: string;
}

function pad2(value: number): string {
  return value.toString().padStart(2, "0");
}

export function localDateTime(now = new Date()): LocalDateTime {
  return {
    date: `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`,
    time: `${pad2(now.getHours())}:${pad2(now.getMinutes())}`,
  };
}

export function isValidIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(year, month - 1, day);
  return (
    parsed.getFullYear() === year &&
    parsed.getMonth() === month - 1 &&
    parsed.getDate() === day
  );
}

export function isValidTime(value: string): boolean {
  const match = /^(\d{2}):(\d{2})$/u.exec(value);
  return match !== null && Number(match[1]) <= 23 && Number(match[2]) <= 59;
}

export function isReasonableReceiptDate(
  value: string,
  now = new Date(),
): boolean {
  if (!isValidIsoDate(value)) return false;
  const start = new Date(2000, 0, 1).getTime();
  const futureLimit = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
  ).getTime();
  const [yearText, monthText, dayText] = value.split("-");
  const candidate = new Date(
    Number(yearText),
    Number(monthText) - 1,
    Number(dayText),
  ).getTime();
  return candidate >= start && candidate <= futureLimit;
}

export function normalizeReceiptDate(
  raw: string,
  now = new Date(),
): string | null {
  const iso = /\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/u.exec(raw);
  if (iso) {
    const value = `${iso[1]}-${pad2(Number(iso[2]))}-${pad2(Number(iso[3]))}`;
    return isValidIsoDate(value) ? value : null;
  }

  const local = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})\b/u.exec(raw);
  if (!local) return null;
  const rawYear = Number(local[3]);
  const year = rawYear < 100 ? 2000 + rawYear : rawYear;
  const value = `${year}-${pad2(Number(local[1]))}-${pad2(Number(local[2]))}`;
  if (!isValidIsoDate(value)) return null;
  return isReasonableReceiptDate(value, now) ? value : null;
}

export function normalizeReceiptTime(raw: string): string | null {
  const match = /\b(\d{1,2}):(\d{2})(?:\s*([AP])\.?M\.?)?\b/iu.exec(raw);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const meridiem = match[3]?.toUpperCase();
  if (minute > 59 || hour > (meridiem ? 12 : 23) || (hour === 0 && meridiem))
    return null;
  if (meridiem === "P" && hour < 12) hour += 12;
  if (meridiem === "A" && hour === 12) hour = 0;
  return `${pad2(hour)}:${pad2(minute)}`;
}
