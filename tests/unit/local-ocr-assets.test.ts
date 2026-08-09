// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  LocalTesseractOcr,
  createTesseractRuntimeWorker,
  type LocalOcrWorkerAssets,
  type LocalOcrWorkerFactory,
  type TesseractApiFactory,
} from "../../src/ocr/tesseract-ocr";
import { ocrDocument } from "../helpers/ocr";

describe("local OCR asset bootstrap", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("supplies local bytes and releases temporary worker/core blob URLs", async () => {
    const createUrl = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValueOnce("blob:local-worker")
      .mockReturnValueOnce("blob:local-core")
      .mockReturnValueOnce("blob:local-language");
    const revokeUrl = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => {
        // The assertions below verify both temporary URLs are released.
      });
    const expected = ocrDocument("LOCAL OCR");
    const progress: string[] = [];
    const received: LocalOcrWorkerAssets[] = [];
    let recognizedImage: ArrayBuffer | null = null;
    const createWorker: LocalOcrWorkerFactory = (assets) => {
      received.push(assets);
      assets.reportProgress({
        status: "initializing tesseract",
        progress: 0.5,
      });
      return Promise.resolve({
        recognize: (image) => {
          recognizedImage = image;
          return Promise.resolve(expected);
        },
        terminate: () => Promise.resolve(),
      });
    };
    const ocr = new LocalTesseractOcr(
      {
        loadWorker: () => Promise.resolve(new Uint8Array([1]).buffer),
        loadCore: () => Promise.resolve(new Uint8Array([2]).buffer),
        loadLanguage: () => Promise.resolve(new Uint8Array([3]).buffer),
      },
      createWorker,
    );

    await expect(
      ocr.recognize(new Uint8Array([4]).buffer, (update) => {
        progress.push(`${update.status}:${update.progress.toString()}`);
      }),
    ).resolves.toEqual(expected);
    expect(received[0]).toMatchObject({
      workerUrl: "blob:local-worker",
      languageUrl: "blob:local-language",
    });
    expect(received[0]?.coreUrl).toMatch(
      /^blob:local-core#tesseract-core(?:-simd)?-lstm\.wasm\.js$/u,
    );
    expect(progress).toContain("initializing tesseract:0.5");
    expect(recognizedImage).toEqual(new Uint8Array([4]).buffer);
    expect(createUrl).toHaveBeenCalledTimes(3);
    expect(revokeUrl).toHaveBeenCalledWith("blob:local-worker");
    expect(revokeUrl).toHaveBeenCalledWith("blob:local-core");
    expect(revokeUrl).toHaveBeenCalledWith("blob:local-language");
  });

  it("loads English by name from a local blob URL instead of using the broken in-memory language-object path", async () => {
    const expected = new Error("stop after inspecting worker options");
    const calls: Parameters<TesseractApiFactory>[] = [];
    const workerFactory: TesseractApiFactory = (...args) => {
      calls.push(args);
      return Promise.reject(expected);
    };

    await expect(
      createTesseractRuntimeWorker(
        {
          workerUrl: "blob:local-worker",
          coreUrl: "blob:local-core#tesseract-core-lstm.wasm.js",
          languageUrl: "blob:local-language",
          reportProgress: () => undefined,
        },
        workerFactory,
      ),
    ).rejects.toBe(expected);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.[0]).toBe("eng");
    expect(calls[0]?.[2]).toMatchObject({
      langPath: "blob:local-language#",
      gzip: true,
      cacheMethod: "write",
    });
  });
});
