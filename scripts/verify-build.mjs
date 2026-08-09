import { access, readFile, readdir, stat } from "node:fs/promises";

const required = [
  "main.js",
  "manifest.json",
  "styles.css",
  "assets/sql.js/sql-wasm.wasm",
  "assets/tesseract/worker.min.js",
  "assets/tesseract/lang/eng.traineddata.gz",
];

await Promise.all(required.map((file) => access(file)));
const manifest = JSON.parse(await readFile("manifest.json", "utf8"));
if (manifest.isDesktopOnly !== false) {
  throw new Error("manifest.json must set isDesktopOnly=false");
}

const bundle = await readFile("main.js", "utf8");
const runtimeRequires = [
  ...bundle.matchAll(/require\(["']([^"']+)["']\)/gu),
].map((match) => match[1]);
const unsupportedRequires = runtimeRequires.filter(
  (name) => name !== "obsidian",
);
if (unsupportedRequires.length > 0) {
  throw new Error(
    `Production bundle has unsupported runtime requires: ${unsupportedRequires.join(", ")}`,
  );
}
for (const localAsset of [
  "assets/sql.js/sql-wasm.wasm",
  "assets/tesseract/worker.min.js",
  "assets/tesseract/core",
  "assets/tesseract/lang",
]) {
  if (!bundle.includes(localAsset)) {
    throw new Error(
      `Production bundle does not resolve local asset ${localAsset}`,
    );
  }
}

const coreFiles = await readdir("assets/tesseract/core");
const expectedCores = [
  "tesseract-core-lstm.wasm.js",
  "tesseract-core-simd-lstm.wasm.js",
];
for (const core of expectedCores) {
  if (!coreFiles.includes(core)) {
    throw new Error(`Missing local Tesseract WebAssembly core ${core}`);
  }
}

for (const file of required) {
  if ((await stat(file)).size === 0) throw new Error(`${file} is empty`);
}

console.log(
  `Build verified with ${coreFiles.length} local Tesseract core assets.`,
);
