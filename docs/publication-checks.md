# Public source verification — December 30, 2026

Origin: `PROJECTS/zMISC/obsidian-finance-ledger/`; current folder: `PROJECTS/obsidian-finance-ledger/`. These checks concern publication of the existing development snapshot, not a new physical-device certification.

## Completed before publication

- `tsc --noEmit`: passed, including the added SQL inspection test.
- `eslint .`: passed on the existing source; focused ESLint on the added test passed.
- `vitest run`: all 125 existing tests across 24 files passed.
- `vitest run tests/integration/inspection-examples.test.ts`: 1 added test passed. It executes the SQL examples on a fresh schema-v2 database with query-only mode and confirms writes are rejected.
- Production build, `scripts/verify-build.mjs` and `scripts/audit-runtime.mjs`: passed in an isolated temporary source copy. Existing local `main.js`, `assets/`, `dist/` and runtime data were not overwritten.
- Publishable-file inventory and credential-pattern scan: no matches in the source inventory or the 90 existing historical Git blobs. This is a bounded pattern check, not a guarantee that every possible sensitive value is detectable.
- Git whitespace check: passed.

## Publication boundaries

Only first-party source, tests, configuration, documentation and read-only SQL examples are published. Dependencies, local environments, credentials, caches, bundles, OCR/WASM build assets and financial databases are ignored. The two original commits are retained. The existing uncommitted development source is included in the publication snapshot.

The plugin ID remains `finance-ledger`. No live vault or financial database was opened or modified. The historical iPhone/Mac device record has not been repeated. The portfolio is updated locally and is not deployed.

TypeScript, JavaScript, CSS and SQL are the declared implementation languages. SQL is implemented in embedded schema/query strings and demonstrated by the checked `.sql` examples. `.gitattributes` marks SQL detectable; files are not relabeled as another language and percentages are not fabricated. GitHub percentages reflect counted source bytes and omit SQL embedded inside TypeScript.
