export const DATABASE_PATH = "finances.sqlite";
export const DATABASE_NEXT_PATH = "finances.sqlite.next";
export const DASHBOARD_PATH = "Finance Dashboard.md";
export const CURRENT_SCHEMA_VERSION = 2;
export const RECEIPT_CONFIDENCE_THRESHOLD = 0.78;
export const MAX_RECEIPT_DIMENSION = 2200;
export const OCR_ATTEMPT_TIMEOUT_MS = 120_000;
export const DEFAULT_CURRENCY = "USD";

export const AMOUNT_PLAUSIBILITY = {
  minimumCents: 1,
  maximumCents: 100_000_000,
} as const;
