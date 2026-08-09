// @vitest-environment happy-dom

import { describe, expect, it } from "vitest";
import {
  ReceiptProcessor,
  type ProcessingProgress,
} from "../../src/ocr/receipt-processor";
import type {
  ImagePreprocessor,
  ProcessedImageVariant,
} from "../../src/ocr/preprocessing";
import type { OcrEngine } from "../../src/ocr/tesseract-ocr";
import { EntryStatus } from "../../src/types";
import type { OcrDocument } from "../../src/types";
import { ocrDocument } from "../helpers/ocr";

describe("receipt OCR retry and image lifecycle", () => {
  it("retries low-confidence preprocessing, selects the better parse, and releases every temporary image", async () => {
    const released: string[] = [];
    const variants = [
      variant("normalized", released),
      variant("high-contrast", released),
      variant("threshold", released),
    ];
    const updates: ProcessingProgress[] = [];
    const preprocessor: ImagePreprocessor = {
      preprocess: (_file, progress) => {
        progress?.({ status: "encoding OCR image (1/3)", progress: 0.45 });
        return Promise.resolve(variants);
      },
    };
    const documents = [uncertainDocument(), confidentDocument()];
    let calls = 0;
    const ocr: OcrEngine = {
      recognize: () => {
        const document = documents[calls];
        calls += 1;
        return document === undefined
          ? Promise.reject(new Error("Unexpected OCR attempt"))
          : Promise.resolve(document);
      },
      cancel: () => undefined,
      terminate: () => Promise.resolve(),
    };
    const processor = new ReceiptProcessor(preprocessor, ocr);
    const result = await processor.process(
      new File(["temporary"], "receipt.jpg", { type: "image/jpeg" }),
      (update) => updates.push(update),
    );
    expect(calls).toBe(2);
    expect(result.parsed.status).toBe(EntryStatus.Normal);
    expect(result.document).toBe(documents[1]);
    expect(released).toEqual(["normalized", "high-contrast", "threshold"]);
    expect(updates).toContainEqual({
      attempt: 0,
      totalAttempts: 3,
      stage: "preprocessing",
      detail: "encoding OCR image (1/3)",
      fraction: 0.45,
    });
  });

  it("releases temporary image references when OCR fails", async () => {
    const released: string[] = [];
    const preprocessor: ImagePreprocessor = {
      preprocess: () => Promise.resolve([variant("normalized", released)]),
    };
    const ocr: OcrEngine = {
      recognize: () => Promise.reject(new Error("OCR failed")),
      cancel: () => undefined,
      terminate: () => Promise.resolve(),
    };
    const processor = new ReceiptProcessor(preprocessor, ocr);
    await expect(
      processor.process(new File(["temporary"], "receipt.jpg")),
    ).rejects.toThrow("OCR failed");
    expect(released).toEqual(["normalized"]);
  });

  it("cancels a stalled OCR worker, reports a useful timeout, and releases images", async () => {
    const released: string[] = [];
    const preprocessor: ImagePreprocessor = {
      preprocess: () => Promise.resolve([variant("normalized", released)]),
    };
    let cancellations = 0;
    const ocr: OcrEngine = {
      recognize: () => new Promise(() => undefined),
      cancel: () => {
        cancellations += 1;
      },
      terminate: () => Promise.resolve(),
    };
    const processor = new ReceiptProcessor(preprocessor, ocr, 5);
    await expect(
      processor.process(new File(["temporary"], "receipt.jpg")),
    ).rejects.toThrow("Retake the photo closer");
    expect(cancellations).toBe(1);
    expect(released).toEqual(["normalized"]);
  });
});

function variant(
  kind: ProcessedImageVariant["kind"],
  released: string[],
): ProcessedImageVariant {
  return {
    kind,
    image: new Uint8Array([1, 2, 3]).buffer,
    release: () => released.push(kind),
  };
}

function uncertainDocument(): OcrDocument {
  return ocrDocument(
    `
DIM CAFE
1 TEST ST
RENO NV 89501
08/08/26 10:00
MEAL 10.00
SUBTOTAL 10.00
TAX 0.80
TOTAL 10.80`,
    20,
  );
}

function confidentDocument(): OcrDocument {
  return ocrDocument(
    `
BRIGHT CAFE
1 TEST ST
RENO NV 89501
08/08/26 10:00
MEAL 10.00
SUBTOTAL 10.00
TAX 0.80
TOTAL 10.80`,
    96,
  );
}
