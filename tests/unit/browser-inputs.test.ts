// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from "vitest";
import { captureReceiptFile } from "../../src/camera/camera";
import {
  contrastVariant,
  normalizedGrayscale,
  thresholdVariant,
} from "../../src/ocr/preprocessing";

describe("temporary camera input", () => {
  const originalClick = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "click",
  );

  afterEach(() => {
    if (originalClick !== undefined) {
      Object.defineProperty(HTMLInputElement.prototype, "click", originalClick);
    }
    document.body.replaceChildren();
  });

  it("requests the environment camera and removes the input on cancellation", async () => {
    const capture = { input: document.createElement("input") };
    HTMLInputElement.prototype.click = function click(): void {
      capture.input = this;
      this.dispatchEvent(new Event("cancel"));
    };
    await expect(captureReceiptFile()).resolves.toBeNull();
    expect(capture.input.accept).toBe("image/*");
    expect(capture.input.getAttribute("capture")).toBe("environment");
    expect(document.body.contains(capture.input)).toBe(false);
  });
});

describe("Canvas preprocessing transforms", () => {
  it("creates normalized grayscale, enhanced contrast, and binary variants", () => {
    const input = new ImageData(
      new Uint8ClampedArray([20, 40, 60, 255, 180, 200, 220, 255]),
      2,
      1,
    );
    const normalized = normalizedGrayscale(input);
    expect(normalized.data[0]).toBe(normalized.data[1]);
    expect(normalized.data[1]).toBe(normalized.data[2]);
    expect(normalized.data[4]).toBe(normalized.data[5]);
    const contrast = contrastVariant(normalized, 1.7);
    expect(contrast.data[0]).toBeLessThan(normalized.data[0] ?? 0);
    expect(contrast.data[4]).toBeGreaterThanOrEqual(normalized.data[4] ?? 0);
    const threshold = thresholdVariant(normalized);
    expect([0, 255]).toContain(threshold.data[0]);
    expect([0, 255]).toContain(threshold.data[4]);
  });
});
