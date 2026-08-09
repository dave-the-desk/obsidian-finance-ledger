# Finance Ledger MVP Implementation Plan

Last updated: 2026-08-09

This plan is the persistent execution record for `SPEC.md`. Work proceeds in dependency order. A phase is complete only after its production behavior, automated tests, and the corresponding traceability entries are complete.

## Scope classification

### Required now / MVP

- A mobile-compatible Obsidian plugin named Finance Ledger with `isDesktopOnly: false`, mobile camera capture, local-only image handling, local Tesseract.js/WebAssembly OCR, deterministic receipt parsing/retries, and mandatory editable review before persistence.
- A compact source-first deposit form plus work and tip quick commands, income types attached to reusable normalized source records, source management, validation, and UI double-submit protection.
- One unified integer-cent SQLite ledger in `finances.sqlite`, using `sql.js`, with a clean current schema, constraints, foreign keys, indexes, views, UUIDs, receipt-only fingerprints, and no legacy migration implementation.
- Recoverable `.next` writes, integrity checks before and after replacement, startup recovery, serialized writes, and an iPhone-writer/Mac-reader policy.
- Reusable expense categories, Debit/Credit purchase tracking, keyboard-safe iPhone forms, and a dashboard covering cash flow, expected rent/profit, and monthly credit-card payoff planning.
- Comprehensive local tests, production build verification, static mobile/privacy audits, and explicit manual iPhone tests for behavior that cannot be exercised on this machine.

### Future / optional / eventual (not implemented as MVP behavior)

- Dynamically generated workplace-specific quick actions (SPEC §14).
- Pay-period fields (SPEC §52) and gross/withholding/net-pay modeling (SPEC §53).
- Multi-device write inbox/reconciliation and unrestricted Mac writing (SPEC §56).
- GPS fallback for receipt location (optional in SPEC §62).
- Tip/shift averages and richer time-series dashboard statistics (SPEC §§74–75).
- The optional partial compound income query index (SPEC §79); the schema remains migration-ready for it.
- Removal of retained OCR after correction, because correction is future functionality (optional in SPEC §86).
- Transaction editing (SPEC §93), soft deletion (SPEC §94), and CSV exports (SPEC §95).

## Official implementation guidance reviewed

- [Obsidian mobile-development documentation](https://docs.obsidian.md/Plugins/Getting+started/Mobile+development): mobile plugins must avoid Node/Electron modules and `FileSystemAdapter`; use generic Vault/Adapter APIs and a non-desktop-only manifest.
- [Obsidian's official sample plugin](https://github.com/obsidianmd/obsidian-sample-plugin): manifest and esbuild-based packaging conventions.
- [sql.js official documentation](https://github.com/sql-js/sql.js/): asynchronous WebAssembly initialization, `locateFile`, in-memory import, and `Database.export()`.
- [Tesseract.js local-installation](https://github.com/naptha/tesseract.js/blob/master/docs/local-installation.md) and [API](https://github.com/naptha/tesseract.js/blob/master/docs/api.md) documentation: a reusable worker, explicit local `workerPath`, `corePath`, and `langPath`, coordinate-bearing `blocks` output, and worker termination.
- [TypeScript strict-mode documentation](https://www.typescriptlang.org/tsconfig/strict.html), plus Vitest/esbuild documentation for test execution and browser bundling.

## Dependency-ordered phases

| Phase | Deliverable                                                                                                                                                                                                 | Verification                                                                       | Status   |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | -------- |
| 0     | Read all of `SPEC.md`; inventory repository, Git state, runtime, and package environment; classify scope; research official guidance                                                                        | Recorded above and in traceability                                                 | Complete |
| 1     | Scaffold manifest, strict TypeScript project, esbuild asset pipeline, lint/format/test configuration, package scripts, styles, and mobile/privacy build audits                                              | install, format check, lint, typecheck, production build                           | Complete |
| 2     | Domain primitives: enums/types, integer-cent money parsing/formatting, dates, source/category normalization, UUIDs, compact items, and coordinate-preserving OCR documents                                  | focused unit tests                                                                 | Complete |
| 3     | sql.js database core: local WASM loading, one clean schema, constraints, indexes, views, generic store abstraction, integrity checks, `.next` recovery, serialized recoverable writes, and read-only policy | schema/integrity/recovery integration tests                                        | Complete |
| 4     | Income-source and deposit services: create/reuse/rename/deactivate/favorite/list ordering, atomic source+deposit writes, deposit validation, and legal identical deposits                                   | source/deposit integration matrix from SPEC §§88–92                                | Complete |
| 5     | Receipt engine: OCR document model with coordinates, deterministic parsers, arithmetic validation, category suggestions, confidence/status, fingerprinting, and editable reviewed drafts                    | realistic fixture suite for all SPEC §87 classes plus duplicate/arithmetic tests   | Complete |
| 6     | Camera, Canvas preprocessing variants, bundled local Tesseract.js worker/core/language assets, retry orchestration, and guaranteed in-memory image cleanup                                                  | mocked lifecycle/retry tests, local-asset build verification, privacy static audit | Complete |
| 7     | Obsidian UX: commands, deposit/source/itemized expense modals, settings tab, notices, writer gating, camera flow, dashboard rendering and `Finance Dashboard.md` refresh                                    | unit-level UI state tests, TypeScript/build, manual-device plan                    | Complete |
| 8     | Full validation: formatting, lint, typecheck, unit tests, integration tests, audit scripts, production build, artifact checks                                                                               | `npm run validate` clean                                                           | Complete |
| 9     | Final reread of all `SPEC.md`; trace every MVP item to code/test/manual verification; repository-wide gap search; fix and rerun complete validation; logical Git checkpoints                                | final audit complete; commit blocked by read-only `.git` metadata                  | Complete |
| 10    | Implement all requirements in `Finance Ledger Notes.md`: clean schema, payment methods, reusable categories, review-before-save itemization, keyboard-safe forms, typed sources, and planning dashboard     | unit/integration suites, build/privacy audit, current manual-device plan           | Complete |
| 11    | Add keyboard-only bounded form scrolling plus editable, normalized, reusable merchants for both itemized purchase routes                                                                                    | viewport behavior unit test; merchant integration test; MT09                       | Complete |
| 12    | Add an explicit keyboard-dismiss control and focus-only scroll extension for iPhone WebViews that do not report keyboard viewport resizing                                                                  | focus/dismiss/fallback unit test; complete validation; MT09                        | Complete |

## Validation commands

The exact commands will be maintained in `package.json`:

- `npm run format:check`
- `npm run lint`
- `npm run typecheck`
- `npm run test:unit`
- `npm run test:integration`
- `npm test`
- `npm run build`
- `npm run verify:build`
- `npm run audit:runtime`
- `npm run validate`

## Final validation record

Version 2.0.0 implements `Finance Ledger Notes.md` as an intentionally clean, incompatible schema with no legacy upgrade path. It adds Debit/Credit purchase methods, reusable category rows, mandatory editable receipt review, blank itemized entry through the scan command, simplified non-itemized expenses, income types attached to saved sources, mobile keyboard-safe scrolling, expected-rent forecasting, and monthly credit-card payoff plans.

On 2026-08-09, `npm run validate` passed in full: Prettier, ESLint, strict TypeScript, 44 unit tests, 37 integration tests, the production build, bundled local sql.js/Tesseract asset verification, and the mobile/privacy runtime audit. The final gap scan found no skipped/disabled tests, placeholders, unsafe casts, production Node/Electron imports, receipt-image persistence, or obsolete runtime models. Physical iPhone and Mac checks remain accurately marked as not run in `MANUAL_DEVICE_TESTS.md`.

Version 2.0.1 adds keyboard-only bounded scrolling and a reusable merchant picker without changing the clean database schema. On 2026-08-09, `npm run validate` passed with 45 unit tests and 39 integration tests, plus formatting, ESLint, strict TypeScript, the production build, local-WASM asset verification, and the mobile/privacy runtime audit. Physical behavior remains tracked in MT09.

Version 2.0.2 adds the explicit keyboard `Done` control and a focus-only scroll-extension fallback after physical Obsidian Mobile testing showed that its WebView did not reliably expose keyboard viewport resizing. On 2026-08-09, `npm run validate` passed with 45 unit tests and 39 integration tests, plus formatting, ESLint, strict TypeScript, the production build, local-WASM asset verification, and the mobile/privacy runtime audit.
