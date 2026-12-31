# Project origin and public publication

`obsidian-finance-ledger` originated in `PROJECTS/zMISC/obsidian-finance-ledger/`. On December 30, 2026 it was moved intact to `PROJECTS/obsidian-finance-ledger/` for public publication under [dave-the-desk/obsidian-finance-ledger](https://github.com/dave-the-desk/obsidian-finance-ledger). There is no separately established `ORIGINAL-SOURCE` project: that path in the publication request was a placeholder.

The repository name already matched the requested name. Its two existing commits and the current development source are preserved. Local dependencies, build assets and bundles remain on disk but are ignored. The plugin ID and installation directory remain `finance-ledger`; no vault or database migration is caused by the folder move.

## Artifact guide

- `SPEC.md`: original receipt/income-ledger requirements, preserved as historical design input.
- `SPEC2.md`: historical v2.1 expansion proposal, including dated payoff assumptions and personal workflow defaults.
- `IMPLEMENTATION_PLAN.md`: historical implementation plan.
- `REQUIREMENTS_TRACEABILITY.md`: historical implementation-to-requirements mapping.
- `TECHNICAL_OVERVIEW.md`: historical architecture/formula description, last verified August 13, 2026; source remains authoritative.
- `MANUAL_DEVICE_TESTS.md`: historical physical-device record dated August 13, 2026. Its Passed statuses are retained statements, not newly witnessed publication checks.
- `README.md`: current public entry point and build instructions.
- `examples/inspect-ledger.sql`: current read-only examples for existing schema-v2 views, without financial records or schema duplication.

Historical bodies remain intact, including dates, paths and product terminology; a banner explains their status. A public source repository does not make the user's local financial data public. Do not commit vaults, receipts, SQLite files (including recovery, WAL and journal files), generated dashboards, credentials, local environments, caches or build output.

## Publication verification

Publication checks are recorded separately in [publication-checks.md](publication-checks.md). Automated tests are distinct from the retained physical iPhone/Mac claims. No new bank integration, cloud OCR, license grant, or Obsidian community-plugin approval is implied by publishing the source.
