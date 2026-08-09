# Finance Ledger

Finance Ledger is a private, local-first Obsidian Mobile plugin for receipt purchases, manual expenses, deposits, expected rent, and credit-card payoff tracking. `finances.sqlite` is the authoritative data store. Receipt photographs are temporary inputs processed in memory by bundled Tesseract.js/WebAssembly assets; they are never saved to the vault or uploaded.

For a complete description of current behavior, data flow, SQLite design, OCR pipeline, and every Finance Dashboard calculation, see [TECHNICAL_OVERVIEW.md](TECHNICAL_OVERVIEW.md).

## Purchase and deposit flows

- `Finance: Scan receipt` first asks whether to scan or enter an itemized purchase manually. A scan always opens an editable review page before anything is saved.
- The itemized editor requires a date, at least one complete item row, tax (zero is valid), a reusable category, and Debit or Credit. Time, merchant, and note are optional. Subtotal and total are calculated from the rows and tax.
- Scanned and manually itemized purchases can select a previously used merchant or add a normalized reusable merchant name. Focused entry fields expose a `Done` button that dismisses the iPhone keyboard. A WebView fallback also extends the form behind overlay keyboards so its Save area remains reachable; the normal layout returns when typing ends.
- `Finance: Log manual transaction` records a non-itemized expense without a duplicate description field. Its payment method defaults to Debit.
- The initial expense categories are Groceries, Gas, Credit Card Payment, and Rent. Any purchase form can create another reusable category.
- Deposit forms show saved sources, with income type attached to each source. Income type appears only while adding a new source.

## Dashboard

`Finance Dashboard.md` includes monthly cash flow, an Expected Profits section that reserves configurable rent (default `$950.00`), and a month-by-month credit-card payoff table. `Finance: Configure monthly plan` sets expected rent, beginning credit-card debt, payoff target, and an optional current-debt correction. Credit purchases increase that month's debt; Credit Card Payment expenses reduce it; cumulative deposits minus Rent and Credit Card Payment expenses carry forward as the amount available to pay.

## Architecture and privacy

- iPhone/iOS Mobile is the only database writer; desktop Obsidian is read-only.
- Money is stored as integer cents with explicit expense/income direction.
- `sql.js` writes through verified `finances.sqlite.next`, integrity checks, and recoverable replacement.
- Production code uses Obsidian/browser APIs only—no Node, Electron, external OCR, financial-data endpoint, or persisted receipt image.

## Clean-schema release

Version 2.0.0 intentionally has one clean schema and no legacy data migration. Before installing it, disable the plugin, back up and remove the old `finances.sqlite` and `finances.sqlite.next`, then install the new bundle. The plugin creates the new database automatically.

## Development

```sh
npm ci
npm run validate
```

`npm run build` creates `main.js` and local `assets/`. Install `main.js`, `manifest.json`, `styles.css`, and the entire `assets/` directory under `.obsidian/plugins/finance-ledger/`. Physical iPhone checks are in `MANUAL_DEVICE_TESTS.md`.
