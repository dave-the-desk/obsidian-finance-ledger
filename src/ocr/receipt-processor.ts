import {
  OCR_ATTEMPT_TIMEOUT_MS,
  RECEIPT_CONFIDENCE_THRESHOLD,
} from "../constants";
import {
  canPersistParsedReceipt,
  parseReceipt,
} from "../receipt/receipt-parser";
import { EntryStatus, type OcrDocument, type ParsedReceipt } from "../types";
import type { ImagePreprocessor } from "./preprocessing";
import type { OcrEngine } from "./tesseract-ocr";

export interface ProcessingProgress {
  readonly attempt: number;
  readonly totalAttempts: number;
  readonly stage: "preprocessing" | "ocr" | "parsing" | "ready";
  readonly detail?: string;
  readonly fraction?: number;
}

export interface ProcessedReceipt {
  readonly document: OcrDocument;
  readonly parsed: ParsedReceipt;
}

export class ReceiptProcessor {
  constructor(
    private readonly preprocessor: ImagePreprocessor,
    private readonly ocr: OcrEngine,
    private readonly ocrTimeoutMs = OCR_ATTEMPT_TIMEOUT_MS,
  ) {}

  async process(
    file: File,
    progress: (progress: ProcessingProgress) => void = () => undefined,
  ): Promise<ProcessedReceipt> {
    progress({ attempt: 0, totalAttempts: 3, stage: "preprocessing" });
    const variants = await this.preprocessor.preprocess(file, (update) => {
      progress({
        attempt: 0,
        totalAttempts: 3,
        stage: "preprocessing",
        detail: update.status,
        fraction: update.progress,
      });
    });
    if (variants.length === 0)
      throw new Error("Image preprocessing produced no OCR variants.");
    const candidates: ProcessedReceipt[] = [];
    const released = new Set<(typeof variants)[number]>();
    const release = (variant: (typeof variants)[number]): void => {
      if (released.has(variant)) return;
      released.add(variant);
      variant.release();
    };
    try {
      for (let index = 0; index < variants.length; index += 1) {
        const variant = variants[index];
        if (variant === undefined) continue;
        progress({
          attempt: index + 1,
          totalAttempts: variants.length,
          stage: "ocr",
        });
        let document: OcrDocument;
        try {
          document = await withTimeout(
            this.ocr.recognize(variant.image, (ocrProgress) => {
              progress({
                attempt: index + 1,
                totalAttempts: variants.length,
                stage: "ocr",
                detail: ocrProgress.status,
                fraction: ocrProgress.progress,
              });
            }),
            this.ocrTimeoutMs,
          );
        } catch (error) {
          this.ocr.cancel();
          throw error;
        } finally {
          release(variant);
        }
        progress({
          attempt: index + 1,
          totalAttempts: variants.length,
          stage: "parsing",
        });
        const parsed = parseReceipt(document);
        candidates.push({ document, parsed });
        if (
          parsed.status === EntryStatus.Normal &&
          parsed.confidence >= RECEIPT_CONFIDENCE_THRESHOLD
        ) {
          break;
        }
      }

      const best = selectBestCandidate(candidates);
      progress({
        attempt: candidates.length,
        totalAttempts: variants.length,
        stage: "ready",
      });
      return best;
    } finally {
      for (const variant of variants) release(variant);
    }
  }
}

function withTimeout<T>(operation: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      reject(
        new Error(
          "Local OCR timed out. Retake the photo closer so the receipt fills most of the frame, then try again.",
        ),
      );
    }, timeoutMs);
    operation.then(
      (value) => {
        window.clearTimeout(timeout);
        resolve(value);
      },
      (error: unknown) => {
        window.clearTimeout(timeout);
        reject(error instanceof Error ? error : new Error("Local OCR failed."));
      },
    );
  });
}

export function selectBestCandidate(
  candidates: readonly ProcessedReceipt[],
): ProcessedReceipt {
  const first = candidates[0];
  if (first === undefined)
    throw new Error("OCR did not produce a receipt candidate.");
  return candidates.reduce((best, candidate) =>
    candidateRank(candidate) > candidateRank(best) ? candidate : best,
  );
}

function candidateRank(candidate: ProcessedReceipt): number {
  return (
    Number(canPersistParsedReceipt(candidate.parsed)) * 2 +
    Number(candidate.parsed.status === EntryStatus.Normal) +
    candidate.parsed.confidence
  );
}
