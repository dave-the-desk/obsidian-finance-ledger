# obsidian-finance-ledger

Finance Ledger is a local-first Obsidian Mobile plugin for day-to-day financial control and a database-backed credit-card payoff plan. `finances.sqlite` is authoritative; `Finance Dashboard.md` is a generated report.

The version 2.1.0 implementation includes the SPEC2 control system:

- explicit checking, cash, credit-card, savings, asset, and liability accounts;
- expenses, income, internal transfers, and card payments with correct economic semantics;
- schema-v1 to schema-v2 migration with verified replacement and preservation checks;
- normalized receipt items without losing compact compatibility JSON, quantities, tips, discounts, or reviewed receipt detail;
- quantity-and-unit-price receipt entry with calculated, read-only line totals and service-enforced arithmetic;
- a Monday–Sunday Gas/Food/Misc weekly budget with pending spending, configurable mappings and floors, no positive rollover, and partial first-week handling;
- Thrive and Wolf Pack Radio work sessions, effective-dated expectations, tips earned versus tips deposited, and work/tip analytics;
- an August 7–October 30 payoff plan, issuer-exact final milestone, November 13 latest-safe date, `$300.00` protected cushion, debt reconciliation, dynamic forecast, and auditable milestone revisions;
- weekly plan variance, adaptive recovery, WPR equivalents, safe-to-pay guardrails, account reconciliation, and explicit reviewed adjustments;
- pending-by-default credit-card purchases with posted, pending, and current-including-pending dashboard balances through the next official reconciliation;
- expected obligations/income, canceled-charge and recurring-charge detection, work schedules, duplicate review, and ranked alerts;
- audited transaction editing/voiding, seven recent-transaction filters, and detailed long-term analytics.

## Origin and public source

This project originated in `PROJECTS/zMISC/obsidian-finance-ledger/` and now lives in `PROJECTS/obsidian-finance-ledger/`. The repository and folder keep the name **obsidian-finance-ledger**. [Public source](https://github.com/dave-the-desk/obsidian-finance-ledger) includes the existing Git history and development source; personal vaults, databases, environments and generated bundles are excluded.

The Obsidian plugin ID remains `finance-ledger`, preserving installation paths and existing runtime data. The original specifications and implementation/test records remain in place, clearly labeled as historical artifacts. See [project origin and artifact guide](docs/project-origin.md).

## Core commands

Entry commands cover scanned and manual itemized purchases, manual expenses, typed deposits, work sessions, Thrive shifts, WPR work, tip confirmation, transfers, and credit-card payments. Control commands configure accounts, budgets, mappings, work expectations/schedules, expected events, payoff assumptions, and legacy monthly plans. Reconciliation commands cover accounts, card debt, and the weekly plan. Dashboard, recent-transaction, and transaction-editor commands provide review access.

Mac remains a read-only database reader. Financial writes are restricted to Obsidian Mobile on iPhone.

## Privacy and durability

- Receipt OCR runs locally with bundled Tesseract.js/WebAssembly assets.
- Receipt photographs, Canvas buffers, and OCR image variants remain temporary and are not saved to the vault.
- No bank synchronization, cloud OCR, or external financial endpoint is used.
- Money is stored as integer cents; local calendar dates drive weeks and milestones.
- Writes are serialized and use verified `finances.sqlite.next` recovery before authoritative replacement.
- Schema v1 upgrades in place on the iPhone writer; do not delete the database for this release.

## Development

```sh
npm ci
npm run validate
```

`npm run build` creates `main.js` and local `assets/`. Install `main.js`, `manifest.json`, `styles.css`, and the entire `assets/` directory under `.obsidian/plugins/finance-ledger/`.

See [TECHNICAL_OVERVIEW.md](TECHNICAL_OVERVIEW.md) for formulas and architecture, [REQUIREMENTS_TRACEABILITY.md](REQUIREMENTS_TRACEABILITY.md) for SPEC2 coverage, and [MANUAL_DEVICE_TESTS.md](MANUAL_DEVICE_TESTS.md) for the historical physical iPhone/Mac verification record dated August 13, 2026. Those device results have not been repeated for public publication.

## Languages and read-only inspection

TypeScript implements the plugin and its embedded SQLite SQL; JavaScript supplies build, lint and audit tooling; CSS styles the interface. [Read-only SQL examples](examples/inspect-ledger.sql) query the existing schema-v2 views. Run them only against a disposable copy of your database opened in read-only mode, for example `sqlite3 -readonly /path/to/copy.sqlite < examples/inspect-ledger.sql`; they print financial information locally. They do not replace the plugin or change a live vault. GitHub reports detected source-byte percentages, not runtime language proportions.
