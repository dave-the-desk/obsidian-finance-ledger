import { createWorker, OEM, PSM } from "tesseract.js";
import { simd } from "wasm-feature-detect";
import type { BoundingBox, OcrDocument, OcrLine, OcrWord } from "../types";

export type TesseractCoreVariant = "baseline" | "simd";

export interface OcrAssetBinaries {
  loadWorker(): Promise<ArrayBuffer>;
  loadCore(variant: TesseractCoreVariant): Promise<ArrayBuffer>;
  loadLanguage(): Promise<ArrayBuffer>;
}

export interface OcrProgress {
  readonly status: string;
  readonly progress: number;
}

export interface OcrEngine {
  recognize(
    image: ArrayBuffer,
    progress?: (progress: OcrProgress) => void,
  ): Promise<OcrDocument>;
  cancel(): void;
  terminate(): Promise<void>;
}

export interface LocalOcrWorkerAssets {
  readonly workerUrl: string;
  readonly coreUrl: string;
  readonly languageUrl: string;
  readonly reportProgress: (progress: OcrProgress) => void;
}

interface OcrRuntimeWorker {
  recognize(image: ArrayBuffer): Promise<OcrDocument>;
  terminate(): Promise<void>;
}

export type LocalOcrWorkerFactory = (
  assets: LocalOcrWorkerAssets,
) => Promise<OcrRuntimeWorker>;

export type TesseractApiFactory = typeof createWorker;

export class LocalTesseractOcr implements OcrEngine {
  private worker: Promise<OcrRuntimeWorker> | null = null;
  private progressReporter: ((progress: OcrProgress) => void) | null = null;

  constructor(
    private readonly assets: OcrAssetBinaries,
    private readonly createWorker: LocalOcrWorkerFactory = createTesseractRuntimeWorker,
  ) {}

  async recognize(
    image: ArrayBuffer,
    progress: (progress: OcrProgress) => void = () => undefined,
  ): Promise<OcrDocument> {
    this.progressReporter = progress;
    try {
      const worker = await this.getWorker();
      return await worker.recognize(image);
    } finally {
      if (this.progressReporter === progress) this.progressReporter = null;
    }
  }

  cancel(): void {
    const loading = this.worker;
    this.worker = null;
    this.progressReporter = null;
    if (loading !== null) {
      void loading
        .then((worker) => worker.terminate())
        .catch(() => {
          // Cancellation is best effort; the caller already has its error.
        });
    }
  }

  async terminate(): Promise<void> {
    const loading = this.worker;
    this.worker = null;
    if (loading !== null) await (await loading).terminate();
  }

  private getWorker(): Promise<OcrRuntimeWorker> {
    if (this.worker === null) {
      const loading = this.createLocalWorker().catch((error: unknown) => {
        if (this.worker === loading) this.worker = null;
        throw error;
      });
      this.worker = loading;
    }
    return this.worker;
  }

  private async createLocalWorker(): Promise<OcrRuntimeWorker> {
    this.reportProgress("loading local OCR assets", 0);
    const coreVariant = await supportedCoreVariant();
    const [workerBytes, coreBytes, languageBytes] = await Promise.all([
      this.assets.loadWorker(),
      this.assets.loadCore(coreVariant),
      this.assets.loadLanguage(),
    ]);
    const workerUrl = objectUrl(workerBytes, "application/javascript");
    const coreUrl = objectUrl(coreBytes, "application/javascript");
    const languageUrl = objectUrl(languageBytes, "application/gzip");
    try {
      return await this.createWorker({
        workerUrl,
        coreUrl: `${coreUrl}#${coreFileName(coreVariant)}`,
        languageUrl,
        reportProgress: (progress) =>
          this.reportProgress(progress.status, progress.progress),
      });
    } finally {
      URL.revokeObjectURL(workerUrl);
      URL.revokeObjectURL(coreUrl);
      URL.revokeObjectURL(languageUrl);
    }
  }

  private reportProgress(status: string, progress: number): void {
    this.progressReporter?.({
      status,
      progress: Math.max(0, Math.min(1, progress)),
    });
  }
}

function objectUrl(bytes: ArrayBuffer, type: string): string {
  return URL.createObjectURL(new Blob([bytes], { type }));
}

export async function createTesseractRuntimeWorker(
  assets: LocalOcrWorkerAssets,
  workerFactory: TesseractApiFactory = createWorker,
): Promise<OcrRuntimeWorker> {
  const worker = await workerFactory("eng", OEM.LSTM_ONLY, {
    workerPath: assets.workerUrl,
    corePath: assets.coreUrl,
    // Tesseract appends /eng.traineddata.gz. A fragment keeps that suffix
    // outside the blob URL while allowing the worker to fetch local bytes.
    langPath: `${assets.languageUrl}#`,
    workerBlobURL: false,
    gzip: true,
    cacheMethod: "write",
    logger: (message) =>
      assets.reportProgress({
        status: message.status,
        progress: message.progress,
      }),
  });
  return {
    async recognize(image: ArrayBuffer): Promise<OcrDocument> {
      assets.reportProgress({ status: "sending image to OCR", progress: 0 });
      const imageUrl = objectUrl(image, "image/jpeg");
      let result: Awaited<ReturnType<typeof worker.recognize>>;
      try {
        const recognizeOptions = {
          rotateAuto: false,
          tessedit_pageseg_mode: PSM.AUTO,
          preserve_interword_spaces: "1",
          user_defined_dpi: "300",
        };
        result = await worker.recognize(imageUrl, recognizeOptions, {
          text: true,
          blocks: true,
        });
      } finally {
        URL.revokeObjectURL(imageUrl);
      }
      const lines: OcrLine[] = [];
      for (const block of result.data.blocks ?? []) {
        for (const paragraph of block.paragraphs) {
          for (const line of paragraph.lines) {
            const words: OcrWord[] = line.words.map((word) => ({
              text: word.text,
              confidence: word.confidence,
              bbox: copyBox(word.bbox),
            }));
            lines.push({
              text: line.text,
              confidence: line.confidence,
              bbox: copyBox(line.bbox),
              words,
            });
          }
        }
      }
      return {
        text: result.data.text,
        confidence: result.data.confidence,
        lines,
      };
    },
    async terminate(): Promise<void> {
      await worker.terminate();
    },
  };
}

async function supportedCoreVariant(): Promise<TesseractCoreVariant> {
  try {
    return (await simd()) ? "simd" : "baseline";
  } catch {
    return "baseline";
  }
}

function coreFileName(variant: TesseractCoreVariant): string {
  return variant === "simd"
    ? "tesseract-core-simd-lstm.wasm.js"
    : "tesseract-core-lstm.wasm.js";
}

function copyBox(box: BoundingBox): BoundingBox {
  return { x0: box.x0, y0: box.y0, x1: box.x1, y1: box.y1 };
}
