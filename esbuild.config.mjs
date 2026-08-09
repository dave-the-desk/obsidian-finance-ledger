import { copyFile, mkdir, readdir, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";

const root = dirname(fileURLToPath(import.meta.url));
const production = process.argv[2] === "production";
const assets = join(root, "assets");

async function copyMatching(sourceDirectory, pattern, targetDirectory) {
  const entries = await readdir(sourceDirectory, { withFileTypes: true });
  await mkdir(targetDirectory, { recursive: true });
  await Promise.all(
    entries
      .filter((entry) => entry.isFile() && pattern.test(entry.name))
      .map((entry) =>
        copyFile(
          join(sourceDirectory, entry.name),
          join(targetDirectory, entry.name),
        ),
      ),
  );
}

async function copyAssets() {
  await rm(assets, { recursive: true, force: true });
  await mkdir(join(assets, "sql.js"), { recursive: true });
  await copyFile(
    join(root, "node_modules/sql.js/dist/sql-wasm.wasm"),
    join(assets, "sql.js/sql-wasm.wasm"),
  );

  await mkdir(join(assets, "tesseract"), { recursive: true });
  await copyFile(
    join(root, "node_modules/tesseract.js/dist/worker.min.js"),
    join(assets, "tesseract/worker.min.js"),
  );
  await copyMatching(
    join(root, "node_modules/tesseract.js-core"),
    /^tesseract-core(?:-simd)?-lstm\.wasm\.js$/u,
    join(assets, "tesseract/core"),
  );

  const languageCandidates = [
    join(
      root,
      "node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
    ),
    join(root, "node_modules/@tesseract.js-data/eng/4.0.0/eng.traineddata.gz"),
  ];
  let languageCopied = false;
  for (const candidate of languageCandidates) {
    try {
      await mkdir(join(assets, "tesseract/lang"), { recursive: true });
      await copyFile(
        candidate,
        join(assets, "tesseract/lang/eng.traineddata.gz"),
      );
      languageCopied = true;
      break;
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes("ENOENT")) {
        throw error;
      }
    }
  }
  if (!languageCopied) {
    throw new Error(
      `Unable to locate bundled English Tesseract data (${languageCandidates.map(basename).join(", ")})`,
    );
  }
}

const context = await esbuild.context({
  entryPoints: [join(root, "src/main.ts")],
  bundle: true,
  external: ["obsidian"],
  format: "cjs",
  platform: "browser",
  target: "es2018",
  outfile: join(root, "main.js"),
  sourcemap: production ? false : "inline",
  minify: production,
  treeShaking: true,
  logLevel: "info",
});

await copyAssets();
if (production) {
  await context.rebuild();
  await context.dispose();
} else {
  await context.watch();
}
