import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

const forbiddenImports =
  /(?:from\s+|import\s*\(|require\s*\()\s*["'](?:node:)?(?:fs|path|electron)(?:\/[^"']*)?["']/u;
const forbiddenPersistence =
  /(?:createBinary|writeBinary)\s*\([^\n]*(?:receipt|image|photo)|Receipts\//iu;
const externalEndpoint = /https?:\/\//u;

async function sourceFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await sourceFiles(path)));
    else if (entry.name.endsWith(".ts")) files.push(path);
  }
  return files;
}

const failures = [];
for (const file of await sourceFiles("src")) {
  const source = await readFile(file, "utf8");
  if (forbiddenImports.test(source))
    failures.push(`${file}: Node/Electron runtime import`);
  if (forbiddenPersistence.test(source))
    failures.push(`${file}: possible receipt image persistence`);
  if (externalEndpoint.test(source))
    failures.push(`${file}: external URL in production source`);
}

if (failures.length > 0) {
  throw new Error(`Production runtime audit failed:\n${failures.join("\n")}`);
}

console.log(
  "Runtime audit passed: mobile APIs only; no receipt-image persistence or external endpoints.",
);
