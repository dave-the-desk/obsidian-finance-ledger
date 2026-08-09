import type { OcrDocument, OcrLine } from "../types";

export function orderedOcrLines(document: OcrDocument): readonly OcrLine[] {
  return [...document.lines]
    .filter((line) => line.text.trim().length > 0)
    .sort((left, right) => {
      const vertical = left.bbox.y0 - right.bbox.y0;
      return Math.abs(vertical) <= 4 ? left.bbox.x0 - right.bbox.x0 : vertical;
    });
}

export function normalizedLines(document: OcrDocument): readonly string[] {
  const coordinateLines = orderedOcrLines(document).map((line) =>
    normalizeLine(line.text),
  );
  if (coordinateLines.length > 0) return coordinateLines;
  return document.text
    .split(/\r?\n/gu)
    .map(normalizeLine)
    .filter((line) => line.length > 0);
}

export function normalizeLine(line: string): string {
  return line
    .normalize("NFKC")
    .replace(/[|]/gu, "I")
    .replace(/\s+/gu, " ")
    .trim();
}
