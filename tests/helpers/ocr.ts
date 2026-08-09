import type { OcrDocument, OcrLine, OcrWord } from "../../src/types";

export function ocrDocument(text: string, confidence = 94): OcrDocument {
  const rawLines = text.trim().split(/\r?\n/gu);
  const lines: OcrLine[] = rawLines.map((line, lineIndex) => {
    let x = 0;
    const words: OcrWord[] = line
      .trim()
      .split(/\s+/gu)
      .filter(Boolean)
      .map((word) => {
        const width = Math.max(12, word.length * 8);
        const result = {
          text: word,
          confidence,
          bbox: {
            x0: x,
            y0: lineIndex * 24,
            x1: x + width,
            y1: lineIndex * 24 + 18,
          },
        };
        x += width + 8;
        return result;
      });
    return {
      text: line,
      confidence,
      bbox: { x0: 0, y0: lineIndex * 24, x1: x, y1: lineIndex * 24 + 18 },
      words,
    };
  });
  return { text: rawLines.join("\n"), confidence, lines };
}
