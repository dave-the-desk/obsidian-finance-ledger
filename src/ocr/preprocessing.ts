import { MAX_RECEIPT_DIMENSION } from "../constants";

export type PreprocessingKind = "normalized" | "high-contrast" | "threshold";

export interface ProcessedImageVariant {
  readonly kind: PreprocessingKind;
  readonly image: ArrayBuffer;
  release(): void;
}

export interface ImagePreprocessingProgress {
  readonly status: string;
  readonly progress: number;
}

export interface ImagePreprocessor {
  preprocess(
    file: File,
    progress?: (progress: ImagePreprocessingProgress) => void,
  ): Promise<readonly ProcessedImageVariant[]>;
}

export class CanvasImagePreprocessor implements ImagePreprocessor {
  async preprocess(
    file: File,
    progress: (progress: ImagePreprocessingProgress) => void = () => undefined,
  ): Promise<readonly ProcessedImageVariant[]> {
    progress({ status: "decoding receipt image", progress: 0 });
    let source: DecodedImage | null = await decodeTemporaryImage(file);
    const prepared: ProcessedImageVariant[] = [];
    try {
      progress({ status: "downscaling receipt image", progress: 0.15 });
      const scale = Math.min(
        1,
        MAX_RECEIPT_DIMENSION / Math.max(source.width, source.height),
      );
      const width = Math.max(1, Math.round(source.width * scale));
      const height = Math.max(1, Math.round(source.height * scale));
      const base = createCanvas(width, height);
      const context = requireContext(base);
      context.drawImage(source.image, 0, 0, width, height);
      source.release();
      source = null;
      const original = context.getImageData(0, 0, width, height);
      base.width = 0;
      base.height = 0;
      progress({ status: "normalizing receipt image", progress: 0.3 });
      const normalized = normalizedGrayscale(original);
      original.data.fill(0);

      progress({ status: "encoding OCR image (1/3)", progress: 0.45 });
      const normalizedVariant = await encodedVariant("normalized", normalized);
      prepared.push(normalizedVariant);

      progress({ status: "encoding OCR image (2/3)", progress: 0.62 });
      const highContrast = contrastVariant(normalized, 1.7);
      const highContrastVariant = await encodedVariant(
        "high-contrast",
        highContrast,
      );
      prepared.push(highContrastVariant);
      highContrast.data.fill(0);

      progress({ status: "encoding OCR image (3/3)", progress: 0.79 });
      const threshold = thresholdVariant(normalized);
      normalized.data.fill(0);
      const thresholdedVariant = await encodedVariant("threshold", threshold);
      prepared.push(thresholdedVariant);
      threshold.data.fill(0);
      progress({ status: "receipt image ready for OCR", progress: 1 });
      return prepared;
    } catch (error) {
      for (const variant of prepared) variant.release();
      throw error;
    } finally {
      source?.release();
    }
  }
}

export function normalizedGrayscale(image: ImageData): ImageData {
  const result = new ImageData(
    new Uint8ClampedArray(image.data),
    image.width,
    image.height,
  );
  let luminanceTotal = 0;
  const pixels = result.data.length / 4;
  for (let offset = 0; offset < result.data.length; offset += 4) {
    luminanceTotal += luminance(result.data, offset);
  }
  const average = pixels === 0 ? 128 : luminanceTotal / pixels;
  const brightnessShift = 178 - average;
  for (let offset = 0; offset < result.data.length; offset += 4) {
    const gray = clampByte(luminance(result.data, offset) + brightnessShift);
    result.data[offset] = gray;
    result.data[offset + 1] = gray;
    result.data[offset + 2] = gray;
    result.data[offset + 3] = 255;
  }
  return result;
}

export function contrastVariant(image: ImageData, factor: number): ImageData {
  const result = new ImageData(
    new Uint8ClampedArray(image.data),
    image.width,
    image.height,
  );
  for (let offset = 0; offset < result.data.length; offset += 4) {
    const value = clampByte(((result.data[offset] ?? 0) - 128) * factor + 128);
    result.data[offset] = value;
    result.data[offset + 1] = value;
    result.data[offset + 2] = value;
  }
  return result;
}

export function thresholdVariant(image: ImageData): ImageData {
  const threshold = otsuThreshold(image.data);
  const result = new ImageData(
    new Uint8ClampedArray(image.data),
    image.width,
    image.height,
  );
  for (let offset = 0; offset < result.data.length; offset += 4) {
    const value = (result.data[offset] ?? 0) >= threshold ? 255 : 0;
    result.data[offset] = value;
    result.data[offset + 1] = value;
    result.data[offset + 2] = value;
  }
  return result;
}

async function encodedVariant(
  kind: PreprocessingKind,
  image: ImageData,
): Promise<ProcessedImageVariant> {
  const canvas = createCanvas(image.width, image.height);
  try {
    requireContext(canvas).putImageData(image, 0, 0);
    const blob = await encodeCanvas(canvas);
    return disposableVariant(kind, await blob.arrayBuffer());
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

function disposableVariant(
  kind: PreprocessingKind,
  initialImage: ArrayBuffer,
): ProcessedImageVariant {
  let image: ArrayBuffer | null = initialImage;
  return {
    kind,
    get image(): ArrayBuffer {
      if (image === null)
        throw new Error("The temporary OCR image has already been released.");
      return image;
    },
    release: () => {
      image = null;
    },
  };
}

function encodeCanvas(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timeout = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(
        new Error(
          "Receipt image preparation timed out. Retake the photo closer and try again.",
        ),
      );
    }, 30_000);
    canvas.toBlob(
      (blob) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        if (blob === null) {
          reject(new Error("The temporary OCR image could not be encoded."));
          return;
        }
        resolve(blob);
      },
      "image/jpeg",
      0.92,
    );
  });
}

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function requireContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (context === null)
    throw new Error("Canvas 2D image processing is unavailable.");
  return context;
}

function luminance(data: Uint8ClampedArray, offset: number): number {
  return (
    (data[offset] ?? 0) * 0.299 +
    (data[offset + 1] ?? 0) * 0.587 +
    (data[offset + 2] ?? 0) * 0.114
  );
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function otsuThreshold(data: Uint8ClampedArray): number {
  const histogram = new Uint32Array(256);
  for (let offset = 0; offset < data.length; offset += 4) {
    const value = data[offset] ?? 0;
    histogram[value] = (histogram[value] ?? 0) + 1;
  }
  const pixelCount = data.length / 4;
  let total = 0;
  for (let value = 0; value < histogram.length; value += 1) {
    total += value * (histogram[value] ?? 0);
  }
  let backgroundWeight = 0;
  let backgroundTotal = 0;
  let maximumVariance = -1;
  let selected = 128;
  for (let value = 0; value < histogram.length; value += 1) {
    backgroundWeight += histogram[value] ?? 0;
    if (backgroundWeight === 0) continue;
    const foregroundWeight = pixelCount - backgroundWeight;
    if (foregroundWeight === 0) break;
    backgroundTotal += value * (histogram[value] ?? 0);
    const backgroundMean = backgroundTotal / backgroundWeight;
    const foregroundMean = (total - backgroundTotal) / foregroundWeight;
    const variance =
      backgroundWeight *
      foregroundWeight *
      (backgroundMean - foregroundMean) ** 2;
    if (variance > maximumVariance) {
      maximumVariance = variance;
      selected = value;
    }
  }
  return selected;
}

interface DecodedImage {
  readonly image: CanvasImageSource;
  readonly width: number;
  readonly height: number;
  release(): void;
}

async function decodeTemporaryImage(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file, {
      imageOrientation: "from-image",
    });
    return {
      image: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      release: () => bitmap.close(),
    };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await loadImage(objectUrl);
    return {
      image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      release: () => {
        image.src = "";
        URL.revokeObjectURL(objectUrl);
      },
    };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () =>
      reject(new Error("The selected receipt image could not be decoded."));
    image.src = url;
  });
}
