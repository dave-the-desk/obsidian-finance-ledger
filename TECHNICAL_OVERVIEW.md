# Finance Ledger v2.0.2: Current Behavior and Technical Architecture

Last verified: 2026-08-09

This document describes the plugin as it is currently implemented. It is a reference for using, maintaining, testing, and extending the code. It does not describe proposed future features unless they are necessary to explain a current design boundary.

## 1. What the plugin is

Finance Ledger is an Obsidian plugin for recording:

- scanned, itemized receipt purchases;
- manually entered itemized purchases;
- manually entered non-itemized expenses;
- structured income deposits;
- reusable expense categories, merchants, and income sources;
- expected monthly profit after reserving rent; and
- monthly credit-card debt and payoff progress.

The authoritative financial store is the vault-root file `finances.sqlite`. The plugin uses `sql.js` to operate on that SQLite database in Obsidian's browser/WebView runtime. `Finance Dashboard.md` is a derived report regenerated from the database; it is not an authoritative data store.

The plugin follows a single-writer model:

- iPhone/iOS Obsidian Mobile is the writer;
- Mac/desktop Obsidian is a reader; and
- simultaneous unrestricted writes from multiple devices are intentionally unsupported.

The manifest sets `isDesktopOnly` to `false`. Production runtime code uses browser and Obsidian APIs rather than Node, Electron, `fs`, or `path`.

## 2. User-facing entry points

The plugin registers these commands:

| Command                           | Current behavior                                                                                         |
| --------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `Finance: Scan receipt`           | Opens a choice between camera scanning and blank itemized entry.                                         |
| `Finance: Log manual transaction` | Opens the simplified non-itemized expense form.                                                          |
| `Finance: Log deposit`            | Opens the generic source-first deposit form.                                                             |
| `Finance: Log work deposit`       | Opens a deposit form filtered to WORK sources.                                                           |
| `Finance: Log tip deposit`        | Opens a deposit form filtered to TIP sources.                                                            |
| `Finance: Open dashboard`         | Recalculates and displays the current Dashboard.                                                         |
| `Finance: Configure monthly plan` | Configures expected rent, starting credit debt, payoff target, and optional debt correction for a month. |
| `Finance: Manage income sources`  | Adds, renames, retypes, favorites, activates, or deactivates reusable income sources.                    |

There are also three ribbon actions:

- camera: scan/itemize a purchase;
- dollar icon: log a deposit; and
- pencil: log a non-itemized expense.

All write commands are guarded by the iPhone-writer policy. On a non-writer device, the command displays a read-only notice and does not mutate the database.

## 3. High-level runtime architecture

The plugin startup and data flow are:

```text
Obsidian plugin load
  -> load bundled sql.js WebAssembly through the Obsidian vault adapter
  -> recover/verify finances.sqlite and finances.sqlite.next
  -> require the current clean schema
  -> construct source, deposit, category, merchant, expense, OCR,
     plan, and Dashboard services
  -> on iPhone, regenerate Finance Dashboard.md

User entry form
  -> validate and normalize user input
  -> execute a serialized SQLite transaction in memory
  -> export SQLite bytes
  -> verified .next write and verified main-file replacement
  -> regenerate Finance Dashboard.md
  -> show a success notice
```

`src/main.ts` is the composition root. It creates the database and services, registers commands and ribbon icons, enforces writer access, routes camera results into receipt review, and refreshes the Dashboard after successful writes.

## 4. Files created or used at runtime

| Path                                       | Purpose                                                                                                |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `finances.sqlite`                          | Authoritative ledger and configuration database.                                                       |
| `finances.sqlite.next`                     | Temporary recoverable-write candidate. It normally disappears after a successful verified replacement. |
| `Finance Dashboard.md`                     | Generated human-readable financial report.                                                             |
| `.obsidian/plugins/finance-ledger/main.js` | Production plugin bundle.                                                                              |
| `.obsidian/plugins/finance-ledger/assets/` | Local sql.js and Tesseract worker, core, and English language assets.                                  |

The plugin does not create one Markdown file per transaction, a permanent Receipts directory, or persisted receipt photographs.

## 5. Domain model

### 5.1 Ledger direction

All money amounts are stored as positive integer cents. Direction is represented separately:

| `entry_type` | Meaning |
| -----------: | ------- |
|          `0` | Expense |
|          `1` | Income  |

The `ledger` SQL view exposes `signed_amount_cents`:

```text
income  -> +amount_cents
expense -> -amount_cents
```

This lets the Dashboard calculate net cash flow without storing negative expense amounts.

### 5.2 Payment methods

Purchase payment methods are:

| `payment_method` | Meaning |
| ---------------: | ------- |
|              `1` | Debit   |
|              `2` | Credit  |

There is currently no Cash option. Payment method is required by purchase forms but remains nullable in the unified database because income entries do not use it.

### 5.3 Income types

Income types are distinct from income-source names:

| `income_type` | Meaning       |
| ------------: | ------------- |
|           `1` | Work          |
|           `2` | Tip           |
|           `3` | Reimbursement |
|           `4` | Freelance     |
|           `5` | Gift          |
|           `6` | Refund        |
|           `7` | Other         |

WORK and TIP are separate types. Purchase tips parsed from restaurant receipts are not TIP income.

### 5.4 Entry statuses

| `status` | Meaning                    |
| -------: | -------------------------- |
|      `0` | Normal                     |
|      `1` | Needs review               |
|      `2` | Corrected/reviewed receipt |
|      `3` | Ignored/reserved status    |

The OCR pipeline uses Normal versus Needs Review to decide whether another preprocessing attempt is useful. A scanned receipt saved after the required review form is stored as Corrected. A manually entered itemized or non-itemized expense is stored as Normal.

## 6. SQLite schema

The current clean database schema uses SQLite `PRAGMA user_version = 1`. This schema version is independent of the plugin package version, currently 2.0.2.

There is no legacy upgrade path. A database whose `user_version` does not match the current clean schema is rejected with instructions to remove the incompatible database and start clean.

### 6.1 `expense_categories`

Stores reusable expense categories:

- integer primary key;
- display name;
- unique normalized name; and
- creation timestamp.

The initial database contains exactly:

1. Groceries
2. Gas
3. Credit Card Payment
4. Rent

New categories are normalized with Unicode NFKC normalization, trimmed, internal whitespace collapsed, and lowercased for reuse. `Medical Bills`, `medical   bills`, and `MEDICAL BILLS` therefore resolve to one category.

### 6.2 `income_sources`

Stores generic reusable income sources:

- display and normalized names;
- attached income type;
- favorite and active flags;
- optional note; and
- creation timestamp.

Uniqueness is enforced on `(normalized_name, income_type)`. This permits two separately typed sources such as `Thrive — Work` and `Thrive — Tip`, while preventing duplicate case/spacing variants within the same type.

The composite `(id, income_type)` relationship is referenced by ledger entries. Updating a source's attached income type cascades to its existing deposits. A used source cannot be deleted through the current model; inactive sources remain available to historical queries but disappear from new-deposit choices.

### 6.3 `ledger_entries`

This is the unified transaction table. Important fields include:

- UUID and entry direction;
- income type and source ID for deposits;
- transaction date and optional time;
- positive integer `amount_cents` and `USD` currency;
- Debit/Credit payment method for expenses;
- expense-category foreign key;
- merchant and merchant address;
- subtotal, purchase tax, purchase tip, and discount columns;
- compact item JSON;
- receipt number, confidence, status, fingerprint, and optional note; and
- creation/update timestamps.

Direction-specific constraints prevent income rows from pretending to be receipts. Income entries must have a valid source/type pair and must leave purchase-only columns null. Expense rows must leave income type and source null. Purchase-only fields are nullable at the database level because the form layer is responsible for context-specific requirements.

The current reviewed-itemized persistence path writes the reviewed subtotal, tax, items, merchant, receipt metadata, confidence, and fingerprint. It does not persist raw OCR. The parser can recognize purchase tips and discounts, but the editable draft reconciles differences into visible item rows; the current final-review writer does not separately populate `purchase_tip_cents` or `discount_cents`.

### 6.4 `monthly_finance_plans`

Stores one optional configuration row per `YYYY-MM` month:

- expected rent in cents;
- credit-card debt at the start of the month;
- payoff goal for the month;
- debt adjustment used to reconcile calculated debt; and
- update timestamp.

If no row exists, the effective defaults are:

- expected rent: `$950.00`;
- initial credit debt: `$0.00`;
- payoff target: `$0.00`; and
- debt adjustment: `$0.00`.

### 6.5 Indexes

The clean schema indexes ledger date, direction, income type, source, category, and payment method. It also indexes normalized source/category names. A partial unique index on non-null expense fingerprints enforces receipt duplicate prevention.

### 6.6 SQL views

| View          | Purpose                                                     |
| ------------- | ----------------------------------------------------------- |
| `expenses`    | Expense ledger rows with joined category display name.      |
| `deposits`    | Income rows with joined source display name.                |
| `work_income` | WORK-only deposit rows with source name.                    |
| `tip_income`  | TIP-only deposit rows with source name.                     |
| `ledger`      | All rows plus signed cash-flow amount.                      |
| `items`       | Expands compact receipt item JSON into queryable item rows. |

Item JSON is stored as compact tuples:

```text
[description, quantity, unit_price_cents, total_cents]
```

After editable review, UI item rows are flattened to quantity `1`; the reviewed row price becomes both unit price and row total. OCR quantities can remain visible in the description, for example `MILK (2)`.

## 7. Database writes, integrity, and recovery

Every mutation goes through a serialized write queue. The write algorithm is:

1. Read and open the current `finances.sqlite` bytes with sql.js.
2. Enable foreign-key enforcement and run integrity checks.
3. Begin an immediate SQLite transaction.
4. Perform the requested mutation.
5. Commit and run SQLite integrity/foreign-key checks in memory.
6. Export the complete database to bytes.
7. Write those bytes to `finances.sqlite.next`.
8. Read `.next` back and verify it by opening it and checking integrity.
9. Write the verified bytes to `finances.sqlite`.
10. Read the main file back and verify it again.
11. Remove `.next` only after the replacement is verified.

Startup recovery evaluates the main and `.next` files before normal initialization:

- valid main plus stale/corrupt `.next`: retain main and discard `.next` on the writer;
- missing/corrupt main plus valid `.next`: restore `.next` as main;
- both corrupt: fail safely instead of overwriting both; and
- read-only device: do not perform recovery writes or delete `.next`.

Because sql.js works in memory and exports the whole database, the verified replacement procedure is the durability boundary. Overlapping writes are serialized so one exported database cannot silently overwrite another in-process mutation.

## 8. Receipt capture and local OCR

### 8.1 Camera input and privacy lifecycle

The camera flow creates a temporary browser file input with:

```text
accept="image/*"
capture="environment"
```

The selected `File` is passed directly into browser image decoding. It is never written into the vault and is never uploaded. Temporary inputs, object URLs, image bitmaps, Canvas dimensions, pixel buffers, and preprocessing variant references are removed, revoked, closed, cleared, or released as their stages finish.

### 8.2 Preprocessing

The image is downscaled so its largest dimension is at most 2,200 pixels. Canvas produces three in-memory JPEG OCR variants:

1. normalized grayscale with brightness shifted toward an average of 178;
2. high-contrast grayscale using factor 1.7; and
3. binary thresholding using an Otsu threshold.

Canvas encoding has a 30-second timeout. Each generated variant exposes a `release()` operation that drops its `ArrayBuffer` reference.

### 8.3 Tesseract.js runtime

OCR is entirely local. The production package bundles:

- the Tesseract worker;
- baseline and SIMD WebAssembly core loaders; and
- compressed English trained data.

The plugin detects SIMD support and selects the appropriate local core. Assets are loaded through the Obsidian adapter and passed to Tesseract through temporary blob URLs. Those URLs are revoked after worker initialization. Receipt-image blob URLs are revoked after recognition.

The worker uses English, LSTM-only OCR, automatic page segmentation, preserved inter-word spaces, and a user-defined 300 DPI hint. Recognition requests both plain text and block layout data. The plugin converts Tesseract blocks, paragraphs, lines, words, confidences, and bounding boxes into its own coordinate-preserving OCR document model.

Each OCR attempt has a 120-second timeout. A timed-out or failed attempt cancels and terminates the worker so a later scan can initialize cleanly.

### 8.4 Retry and candidate selection

The processor tries the three preprocessing variants in order. After each OCR result it deterministically parses and validates the receipt. It stops early when the result is Normal and reaches the confidence threshold of `0.78`; otherwise it tries another variant.

If multiple candidates exist, the selected candidate is ranked by:

1. whether it contains the minimum fields needed for a reviewable receipt;
2. Normal versus Needs Review status; and
3. confidence score.

Nothing is written to the financial database during OCR or candidate selection.

### 8.5 Deterministic parsing and confidence

The parser derives merchant, address, date, time, subtotal, tax, purchase tip, discount, total, line items, receipt number, and a category suggestion using deterministic rules. It does not call a cloud model.

Arithmetic validation uses a two-cent tolerance for:

```text
subtotal + tax + purchase tip - discount ~= total
sum(items) - discount ~= subtotal
```

The confidence score combines:

- merchant presence: 10%;
- reasonable date: 10%;
- total presence: 14%;
- plausible amount: 6%;
- valid receipt arithmetic: 14%;
- reconciled items: 8%; and
- normalized Tesseract confidence: 38%.

A receipt is Normal only when its required semantic checks pass and total confidence reaches `0.78`. Conflicting total candidates force Needs Review. Regardless of OCR confidence, the current UI always opens editable review before saving.

## 9. Purchase workflows

### 9.1 Scanned itemized purchase

`Finance: Scan receipt` first asks whether to scan or enter manually. The Scan path is:

1. capture a temporary camera image;
2. preprocess and OCR locally;
3. parse and validate candidate data;
4. create an editable receipt draft;
5. open the shared itemized form; and
6. save only the user's final reviewed values.

The form exposes:

- required transaction date;
- optional transaction time;
- optional reusable merchant;
- editable item name/price rows;
- row add/delete controls;
- calculated subtotal;
- required tax, where zero is valid;
- calculated total;
- required reusable expense category;
- required Debit or Credit payment method; and
- optional note.

At least one complete item row is required. Subtotal is always the sum of the reviewed item prices. Total is always reviewed subtotal plus reviewed tax.

The parsed merchant is offered in the merchant picker. If it matches an existing normalized merchant, the canonical saved name is selected. Otherwise it appears as a new editable merchant. The reviewer can select another merchant, add a new one, or choose no merchant.

The saved receipt fingerprint uses the reviewed merchant, date, time, amount, and parsed receipt number. Therefore duplicate detection follows the final financial identity rather than blindly using the original OCR merchant/amount.

### 9.2 Blank manually itemized purchase

Choosing Add Manually from the Scan Receipt choice opens the same itemized form without OCR data:

- today's date is prefilled;
- time and merchant start empty;
- one empty item row is displayed;
- tax starts at zero;
- category is unselected; and
- payment method is unselected.

Because it uses the same modal and expense service, item arithmetic, categories, merchants, validation, and persistence are identical to the reviewed scan path. There is no receipt fingerprint for a manually itemized purchase.

### 9.3 Simplified non-itemized expense

`Finance: Log manual transaction` records a non-itemized expense with:

- positive amount;
- reusable category;
- Debit/Credit method, defaulting to Debit;
- transaction date;
- optional time; and
- optional note.

It has no transaction-type selector, description field, item list, merchant field, OCR fields, receipt fingerprint, or image artifact. It is always an expense.

### 9.4 Categories

Both expense forms can choose an existing category or add a normalized reusable category. Category names are database records rather than a TypeScript enum, so arbitrary future categories require no code or schema change.

### 9.5 Merchants

Merchant reuse intentionally uses the existing `ledger_entries.merchant` data rather than a second merchant table. The merchant service:

1. queries non-empty expense merchants ordered by latest use;
2. normalizes them with NFKC, trimmed/collapsed whitespace, and case folding;
3. deduplicates normalized variants; and
4. returns canonical names to the itemized picker.

A new merchant becomes part of the reusable list when its itemized purchase is successfully written. Case/spacing variants then resolve to the existing canonical stored name.

### 9.6 Receipt duplicate behavior

Scanned receipts receive a SHA-256 fingerprint of normalized merchant, date, optional time, reviewed amount, and optional receipt number. A partial unique SQLite index rejects the same non-null expense fingerprint.

Manual itemized and non-itemized expenses do not receive receipt fingerprints. Deposits use no global uniqueness rule, so legitimate identical deposits remain legal.

## 10. Deposit and source workflows

The generic deposit form initially displays an amount and saved Source selector. It does not simultaneously ask for income type. Selecting Add a New Income Source reveals source name and income type; the new source is atomically reused or created during deposit saving.

The WORK and TIP quick commands use the same form but filter saved sources and fix the new-source type to their respective income type.

Deposit fields are:

- positive amount;
- existing source or new source/name/type;
- date;
- automatically captured current local time; and
- optional note.

Source choices are ordered by active status, favorite status, recent use, name, and type. Inactive sources remain in history but are excluded from deposit forms.

The UI submission gate prevents an accidental second click while one save is pending. There is no database uniqueness constraint on deposit amount/date/source, so two legitimate identical same-day tip deposits can both be saved.

## 11. Mobile keyboard behavior

All data-entry modals use the shared mobile-modal behavior:

- form content is vertically scrollable;
- focused controls are scrolled toward the visible center;
- when `visualViewport` reports a keyboard-sized height reduction, modal height is constrained to the visible viewport and scrolling is clamped at the true content bottom;
- if Obsidian's WebView does not report the viewport reduction, focused forms receive a temporary bottom scroll extension so lower fields and Save can move above an overlay keyboard; and
- a `Done` button appears near the top of the modal while a keyboard-capable control is focused. Pointer-down/click blurs the active control and dismisses the keyboard.

The focus-only fallback and Done button are removed after typing ends. The normal no-keyboard spacing and scrolling rules then return.

## 12. Finance Dashboard: source data and refresh lifecycle

### 12.1 Where Dashboard data comes from

Every Dashboard number comes from `finances.sqlite`. The service queries `ledger_entries`, its related category/source tables, the signed `ledger` view, and `monthly_finance_plans`.

`Finance Dashboard.md` contains no hand-maintained financial state. It is a rendered snapshot of a `DashboardSummary` object. Editing its Markdown does not update SQLite and will be overwritten on the next writer-side refresh.

The iPhone writer regenerates the Dashboard:

- during plugin initialization;
- after a deposit is saved;
- after an itemized or non-itemized expense is saved;
- after a monthly plan is saved; and
- when the Dashboard command is opened.

On Mac, opening the Dashboard calculates and renders current data read-only without writing the Markdown file. The synchronized Dashboard file itself is normally produced by the iPhone.

The main plugin currently requests a summary for the current local `YYYY-MM` month. There is no Dashboard month picker yet.

### 12.2 Display order

The generated Dashboard currently displays:

1. current-month Cash Flow;
2. Expected Profits;
3. Credit Card Debt Payoff;
4. Income Type;
5. Income by Source;
6. Work Income;
7. Tip Income;
8. Spending; and
9. Most-used Merchants.

### 12.3 Current-month Cash Flow

For the selected current month:

```text
Income   = sum(amount_cents where entry_type = Income)
Expenses = sum(amount_cents where entry_type = Expense)
Net      = Income - Expenses
```

The Net value comes from `SUM(ledger.signed_amount_cents)`. Positive values are rendered with a leading `+`; zero and negative values use normal currency formatting.

### 12.4 Expected Profits

Expected Profits is a forward-looking rent reserve:

```text
Expected Profit = target-month net cash flow - target-month expected rent
```

The target month begins as the current local month. The plugin searches for an expense whose normalized category is exactly `rent` and whose date falls from day 20 of the previous month through day 10 of the current month, inclusive.

- If no such Rent expense exists, the target remains the current month.
- If one exists, the target advances to the next month.

The displayed rows are:

| Row                      | Meaning                                                                |
| ------------------------ | ---------------------------------------------------------------------- |
| Net before expected rent | Signed income minus all expenses already recorded in the target month. |
| Expected rent            | Configured plan rent for the target month, or `$950.00` by default.    |
| Expected profit          | Target-month net minus expected rent.                                  |

The rent-reserve rule depends on the normalized category name `rent`. An expense with a different custom category is not treated as rent.

### 12.5 Which months appear in Credit Card Debt Payoff

The payoff table includes the sorted union of:

- every distinct month appearing in ledger transactions;
- every month with a saved monthly plan; and
- the currently requested Dashboard month.

This causes a new month to appear when either a transaction or plan is added for it.

### 12.6 Credit Card Debt Payoff columns

Each month is calculated independently.

| Column           | Exact calculation                                                                                                                 |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Initial debt     | `initial_credit_debt_cents` from that month's plan, default `$0.00`.                                                              |
| Credit purchases | Sum of that month's expenses whose payment method is Credit, excluding expenses in the normalized `credit card payment` category. |
| Current debt     | `max(0, initial debt + credit purchases - paid + debt adjustment)`.                                                               |
| Target           | Configured payoff goal for that month, default `$0.00`.                                                                           |
| Paid             | Sum of all that month's expenses in the normalized `credit card payment` category.                                                |
| Progress         | `min(100%, paid / target * 100)`. Displays an em dash when target is zero.                                                        |
| Available to pay | Cumulative deposits through that month minus cumulative Rent and Credit Card Payment expenses through that month.                 |

Important classification rules:

- A purchase contributes to Credit purchases only when its payment method is Credit.
- A Credit Card Payment is identified by category, not payment method. It is normally entered as a Debit expense.
- A Credit Card Payment is excluded from Credit purchases even if it was accidentally marked Credit.
- Progress is capped at 100%, even when payments exceed the target.
- Current debt is floored at zero.
- Initial debt and correction do not automatically carry into the following month.

### 12.7 Debt correction

The optional Correct Current Debt field lets the user reconcile calculated debt to a statement balance. The database does not replace the activity calculation. Instead it stores:

```text
automatic debt = initial debt + credit purchases - payments
debt adjustment = corrected current debt - automatic debt
```

The Dashboard then adds that adjustment when displaying Current debt. Clearing the correction in the UI resets the adjustment to zero and returns to automatic calculation.

The adjustment belongs only to its configured month. The next month begins from its own Initial debt value.

### 12.8 Available to pay

Available to pay is deliberately not general net cash flow. For a displayed month it uses all ledger entries dated through that month and computes:

```text
cumulative income deposits
- cumulative Rent expenses
- cumulative Credit Card Payment expenses
= available to pay
```

Ordinary purchases such as groceries, gas, restaurants, and other spending do not reduce Available to pay in the current implementation. This metric answers the narrower question: “How much deposited money remains after tracked rent and prior card payments?” It can be negative and carries across month boundaries because the query is cumulative.

### 12.9 Income Type

This section groups current-month income by the seven numeric income types and displays their labels: Work, Tips, Reimbursement, Freelance, Gift, Refund, and Other.

### 12.10 Income by Source

This section joins income ledger rows to `income_sources`, groups by source record ID, and sums current-month deposits. Because WORK and TIP sources with the same visible name are separate records, similarly named rows can remain distinct at the data-model level.

### 12.11 Work Income and Tip Income

These two sections are current-month source summaries filtered to income type WORK (`1`) or TIP (`2`). This preserves the distinction between wages and tip income even when they originate from the same workplace name.

### 12.12 Spending

Spending groups all current-month expense amounts by expense-category ID and displays the joined category name. A direct database row lacking a category would appear as Uncategorized, although the production expense forms require a valid category before saving.

### 12.13 Most-used Merchants

This section groups current-month expenses by the exact stored non-null merchant string, orders by total amount descending and merchant name, and displays at most ten rows.

Despite its title, the current query ranks merchants by dollars spent, not transaction count. Non-itemized manual expenses have no merchant field and therefore do not appear. The reusable merchant service prevents new case/spacing variants through normal itemized entry, but the Dashboard query itself groups the final stored string.

### 12.14 Worked credit-debt example

Suppose the August plan contains:

- Initial debt: `$1,000.00`
- Payoff target: `$300.00`

Then August records:

- a `$100.00` Groceries expense paid with Credit; and
- a `$150.00` Credit Card Payment expense paid with Debit.

The payoff row becomes:

```text
Credit purchases = $100.00
Paid             = $150.00
Current debt     = $1,000.00 + $100.00 - $150.00 = $950.00
Progress         = $150.00 / $300.00 = 50.0%
```

Available to pay is calculated separately from cumulative deposits, Rent, and Credit Card Payment entries.

### 12.15 Financial information not currently displayed

The Dashboard does not currently display:

- a running bank-account balance;
- an individual transaction list;
- per-card debt when multiple cards exist;
- automatic debt carryover from one monthly plan to the next;
- an Available-to-pay value reduced by every ordinary expense;
- deleted/edited transaction history;
- raw OCR or receipt photographs; or
- investment, asset, liability, or bank synchronization data.

## 13. Configuring the monthly plan

On the iPhone writer, run `Finance: Configure monthly plan`, or open the Dashboard and tap Edit Monthly Plan. The form provides:

- Month;
- Expected rent;
- Credit-card debt at start of month;
- Payoff target; and
- Correct current debt, optional.

All plan amounts must be zero or positive integer-cent values. Saving uses an SQLite upsert keyed by month and immediately regenerates the Dashboard.

On Mac the configuration action is unavailable because it is a database write.

## 14. Dashboard rendering details

The Dashboard service first returns a strongly typed in-memory summary. A separate renderer converts it to Markdown tables. `DashboardFile` uses Obsidian's Vault API to create or replace the vault-root `Finance Dashboard.md`.

Opening the Dashboard also renders the same Markdown in an Obsidian modal. On the writer, the modal shows Edit Monthly Plan. The reader receives the rendered report without a write/edit callback.

Merchant and category names are escaped where necessary for Markdown table pipes. Money is formatted directly from integer cents.

## 15. Privacy and platform boundaries

The production receipt path has no external endpoint. Receipt photographs and financial records are not sent to OpenAI, Google, Apple OCR, a custom server, or another cloud OCR API.

The only production persistence of financial information is through Obsidian's vault adapter into SQLite and the derived Dashboard Markdown. Local OCR runtime assets live in the plugin directory. Temporary browser blobs and decoded image data remain local to the WebView process.

iCloud or another vault-sync mechanism can synchronize the resulting database and Dashboard because they are ordinary vault files; that sync is controlled by the user's Obsidian/vault environment rather than by Finance Ledger.

## 16. Current limitations and deliberate boundaries

The current plugin does not implement:

- legacy database migration;
- unrestricted Mac writes or multi-writer reconciliation;
- transaction editing or soft deletion;
- CSV export;
- cloud OCR or cloud financial services;
- permanent receipt-photo storage;
- Cash as a purchase payment method;
- separate credit-card account records; or
- automatic import from banks or card issuers.

Merchants are reusable values derived from successful itemized transactions, not independently managed records. Credit debt is modeled as one aggregate monthly plan rather than separate cards. These are current implementation choices, not hidden data sources.

## 17. Source-code map

| Area                            | Important files                                                                                              |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Plugin composition and commands | `src/main.ts`, `src/commands.ts`, `src/settings.ts`                                                          |
| Database schema and views       | `src/database/schema.ts`, `src/database/views.ts`                                                            |
| Persistence and recovery        | `src/database/database.ts`, `src/database/recovery.ts`, `src/database/integrity.ts`, `src/database/store.ts` |
| Expense domain                  | `src/expense/expense-service.ts`, `category-service.ts`, `merchant-service.ts`, `receipt-draft.ts`           |
| Deposit/source domain           | `src/deposit/`, `src/sources/source-service.ts`, `src/income-type.ts`                                        |
| Camera and OCR                  | `src/camera/`, `src/ocr/`                                                                                    |
| Deterministic parsing           | `src/receipt/`, `src/validation/`                                                                            |
| Dashboard and plans             | `src/dashboard/dashboard-service.ts`, `finance-plan-service.ts`, `dashboard-file.ts`                         |
| Obsidian modals                 | `src/ui/`                                                                                                    |
| Money/date/UUID primitives      | `src/money.ts`, `src/dates.ts`, `src/uuid.ts`, `src/normalization.ts`                                        |
| Automated tests                 | `tests/unit/`, `tests/integration/`, `tests/fixtures/`                                                       |
| Build and static audits         | `esbuild.config.mjs`, `scripts/verify-build.mjs`, `scripts/audit-runtime.mjs`                                |

## 18. Build and validation

The supported complete validation command is:

```sh
npm run validate
```

It executes:

1. Prettier format checking;
2. ESLint;
3. strict TypeScript typechecking;
4. unit tests;
5. integration tests;
6. the production esbuild bundle;
7. production asset/bundle verification; and
8. a runtime audit for mobile-incompatible imports, external endpoints, and receipt-image persistence.

The current test suites cover money/date/UUID primitives, schema constraints and views, foreign keys, source/category/merchant normalization, deposit cases, reviewed receipt persistence, duplicate behavior, OCR lifecycle/retries/timeouts, required receipt fixture classes, database recovery, read-only enforcement, Dashboard formulas, monthly debt correction, available-to-pay carryover, expected-rent boundaries, keyboard behavior, and production local-WASM assets.

Physical iPhone camera, keyboard, WebView, offline OCR, privacy-lifecycle, and iCloud/Mac-reader checks are maintained separately in `MANUAL_DEVICE_TESTS.md`.
