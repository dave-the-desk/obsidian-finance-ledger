> **Historical artifact:** Preserved from `PROJECTS/zMISC/obsidian-finance-ledger/` when published as `obsidian-finance-ledger`. Original requirements, dates, defaults and verification claims describe that development snapshot; they are not new publication-time or device-test results. See [project origin](docs/project-origin.md).

# Finance Ledger v2.1.0 Technical Overview

Last verified: 2026-08-13

## 1. Product and authority boundaries

Finance Ledger is a local-first Obsidian plugin for receipt capture, transaction accounting, weekly budget control, work/tip planning, account reconciliation, and a credit-card payoff plan.

`finances.sqlite` is the only authoritative financial state. `Finance Dashboard.md` and modal tables are derived reports. The application never substitutes weekly/monthly totals for detailed ledger, receipt, work-session, reconciliation, or expectation records.

The synchronization policy remains intentionally asymmetric:

- iPhone Obsidian Mobile is the single writer;
- Mac/desktop Obsidian is a read-only reader;
- the reader can open the dashboard and filtered recent transactions;
- write commands fail before mutation on non-writer devices.

## 2. Runtime data flow

```text
Obsidian load
  -> load bundled sql.js WebAssembly
  -> verify/recover finances.sqlite and finances.sqlite.next
  -> migrate schema v1 to v2 on the writer when required
  -> construct domain/query services
  -> generate the typed Dashboard summary
  -> render Finance Dashboard.md on the writer

User write
  -> validate and normalize input
  -> serialized BEGIN IMMEDIATE transaction
  -> commit and integrity/foreign-key checks in memory
  -> export and verify finances.sqlite.next
  -> replace and verify finances.sqlite
  -> remove .next
  -> refresh Dashboard
```

The production runtime uses Obsidian/browser APIs. Node and Electron APIs appear only in development scripts.

## 3. Accounting model

All currency is stored as positive integer cents. Direction and account effect are separate.

| Entry type | Stored meaning                                   | Economic cash-flow meaning                                                      |
| ---------- | ------------------------------------------------ | ------------------------------------------------------------------------------- |
| Expense    | Purchase/consumption                             | Negative economic spending unless it is a migrated legacy card-payment category |
| Income     | Money received at an account from a typed source | Positive economic income                                                        |
| Transfer   | Money moving from one account to another         | No economic income or expense                                                   |

Purchase methods remain Debit or Credit. They choose the default checking or card account for purchase accounting; users can configure additional accounts and opening balances.

Card payments are transfers from checking to the credit-card liability. They reduce checking and card debt without creating another economic expense. Migrated historical `Credit Card Payment` expense rows remain unchanged for audit, while `debt_payments` and `account_ledger` give them compatible payment and liability effects.

Clearing state is independent of receipt-review state:

```text
UNKNOWN, PENDING, POSTED, RECONCILED
```

Pending purchases count against the weekly budget immediately. New credit-card purchases default to pending and appear in the Dashboard's balance including pending. An official card-balance reconciliation absorbs pending purchases created before that reconciliation, while later purchases remain pending. Cleared-cash and expected-income matching use only posted/reconciled income.

## 4. Main schema areas

Schema version 2 contains the original category/source/monthly-plan records plus these major groups:

- accounts, opening balances, reconciliations, and reviewed reconciliation adjustments;
- unified ledger entries, entry revisions, and normalized receipt items;
- budget buckets, effective configs, category mappings, periods, first-week adjustments, and recovery caps;
- effective income expectations, work sessions, and optional day-specific work schedules;
- payoff plans, milestones, revisions, funding allocations, weekly plan variance, and variance allocations;
- recurring obligations, expected income/assistance, and canceled-charge watchlists.

The clean schema seeds:

- Capital One Checking, Cash / Undeposited Tips, and Capital One Credit Card;
- Groceries, Gas, Credit Card Payment, and Rent categories;
- Gas `$15`, Food `$75`, Miscellaneous `$20` baseline buckets;
- configurable essential floors of `$10`, `$50`, and `$0`;
- Thrive at 30 hours/four 7.5-hour shifts per week, `$14/hour`, `$30` minimum tips/shift;
- Wolf Pack Radio at 15 hours/week and `$12/hour`;
- a 20% planning reserve;
- the August 7 through October 30 payoff schedule, November 13 latest-safe date, and `$300` cushion;
- undated Rent/utilities, Therapy, Psychiatry, and Medication planning assumptions;
- undated `$1,500` Mom assistance allocated to payoff;
- Google Cloud and Peacock canceled-charge watches.

Undated expected events remain documented but do not claim a missed date. The configuration UI must receive a real anchor/window before date-based alerts begin.

## 5. SQL views and queryability

Views derive state from detailed rows:

- `expenses`, `deposits`, `work_income`, `tip_income`, and economic `ledger`;
- `economic_expenses`, `account_transfers`, and `debt_payments`;
- `account_ledger`, `account_balances`, and reconciliation status;
- compatibility `items`, detailed `receipt_item_analytics`, and item summary;
- weekly variable spending and spending/merchant analytics;
- work-session, weekly work, tip shift, and work-source analytics;
- effective milestones, weekly plan variance, and running payoff variance.

Weekday, week start, month, quarter, calendar year, and season are derived from local event dates. They are not user-entered metadata.

## 6. Receipt capture, review, and correction

Camera files and generated preprocessing variants remain in memory. Local Tesseract.js uses bundled worker, core, and English data assets; no remote OCR or endpoint is used. Canvas/object URL/image resources are released when each stage finishes.

OCR results never save automatically. Both scanned and blank itemized routes use the same review form. The user enters quantity and unit price for every item; its line total is a calculated, read-only `quantity × unit price` value. The service recalculates that value before persistence so callers cannot supply a conflicting total. The saved record preserves:

- local date/time, merchant/address, category, method/account, note;
- item descriptions, exact reviewed quantities, unit prices, and line totals;
- subtotal, tax, purchase tip, discount, and total;
- receipt number, confidence, fingerprint, and reviewed state;
- compact item JSON for compatibility and normalized rows for analytics.

The transaction editor corrects common fields and normalized receipt rows. Every correction snapshots the prior ledger row plus all prior receipt items in `ledger_entry_revisions`. Void records a reason and timestamp; it never hard-deletes the entry.

## 7. Weekly budget and variance formulas

Budget weeks are local Monday through Sunday, including month/year boundaries.

```text
baseline weekly budget = Gas 1500 + Food 7500 + Misc 2000 = 11000 cents

bucket remaining = adjusted bucket cap - bucket spending
displayed total remaining = adjusted total cap - variable spending

spending variance = baseline total cap - variable spending
```

Fixed costs, transfers, card payments, and voids are excluded. Pending mapped purchases are included. An unmapped expense is separately reported rather than silently assigned.

The August 3–9 first week begins `UNKNOWN_PRETRACKING`. Entering some prior totals makes it `PARTIAL_TRACKING`; entering all three makes it `RECONCILED_PRETRACKING`. Later weeks are full tracking.

```text
weekly plan variance =
  income variance
  + spending variance
  + fixed-obligation variance
  + other plan adjustments
```

Positive variance recovers any prior deficit, then creates an `EXTRA_DEBT_PAYMENT` allocation. It never raises a future budget. Negative variance carries forward and generates the smallest next-week reduction needed to spread recovery toward the next milestone, ordered Misc→Gas→Food and bounded by floors. Any remainder is also shown as optional WPR-equivalent time at `$9.60` planning value/hour.

Reconciled weeks remain correctable. Ledger/work triggers mark affected stored weeks as needing recalculation.

## 8. Work and tip semantics

A work session records work performed; a payroll deposit records cash received. They remain separate facts.

The default expected planning value is:

```text
Thrive wages: 30h × $14 = $420
Thrive minimum tips: 4 × $30 = $120
WPR wages: 15h × $12 = $180
Gross expected = $720
Planning value after 20% reserve = $576
```

Money ratios use integer arithmetic and round half away from zero. Missing tip values stay `NULL`, not zero, until confirmed. Confirmed cash tips create TIP income in the cash-tip account. A later Cash→Checking transfer moves the same money and does not create income again.

Flexible WPR hours are not called missed before a week closes. A configured day-specific schedule may alert after an expected session date passes.

Tip analytics retain every confirmed shift and derive shift/hour averages, median, min/max, below-minimum percentage, weekday results, four-week average, current-month average, and month/season groups.

## 9. Payoff plan and forecast

The active plan stores its own dates, protected cushion, reserve rate, and milestone schedule. Original milestone amounts never change; revisions append history and create an effective amount.

The model reports both card balances:

```text
debt reconciliation difference = reconciled actual debt - modeled debt
```

Actual reconciled debt anchors the forecast. A missing or materially mismatched reconciliation supersedes other statuses with `NEEDS_RECONCILIATION`.

The estimate then applies:

- subsequent card activity and payments;
- future variable-spending caps and adaptive recovery;
- original/effective milestones and recorded payments;
- unrecovered plan deficits and payoff surplus allocations;
- baseline expected employment embodied in the milestone schedule and actual work-income variance;
- configured payoff assistance, adding any overdue uncleared remainder as a forecast shortfall.

Status is `AHEAD` when at least seven days early, `ON_TRACK` through the target, `RECOVERY_NEEDED` through the latest-safe date, and `OFF_TRACK` afterward. The last milestone requires the issuer's exact payoff quote. Estimated interest avoided remains unavailable until APR/statement data exists.

## 10. Reconciliation and payment safety

Account reconciliation stores calculated balance, actual balance, difference, note, and date. It never fabricates a balancing transaction. After investigation, the user may record a separately audited signed account adjustment with a required reason.

```text
safe to pay now = max(0,
  cleared eligible liquid cash
  - pending debit outflows
  - essential remaining floors
  - configured near-term obligations
  - protected cushion
  - unresolved negative checking difference)
```

Expected future income never enters cleared cash. `Funded for next payment` is separately designated funding bounded by current safe cash. Unreconciled checking produces an explicit reliability warning.

## 11. Expected events, duplicates, and alerts

Expected obligations match configurable amount tolerance, window, account, category, and merchant. Expected income matches optional source/type and only posted/reconciled deposits. Expectations never create transactions.

Manual lookalikes produce Keep Both, Update Existing, and Cancel choices. Exact scanned-receipt fingerprints still prevent the same reviewed receipt from being stored twice.

Centralized alerts are sorted Critical→Warning→Info and cover spending, mappings/categories, closed/scheduled work, tips, missing expected income/obligations, milestones, forecast dates, account differences, stale pending entries, possible duplicates, protected cushion, canceled charges, and conservative three-month recurring-charge candidates.

## 12. Dashboard and review tools

The top-level Dashboard order is:

1. Payoff Status
2. Next Payment
3. This Week
4. Weekly Plan Variance
5. Work & Income
6. Tips
7. Accounts & Reconciliation
8. Needs Attention
9. Debt Payoff Schedule
10. Monthly Cash Flow
11. Spending
12. Income
13. Tip Analytics
14. Recent Transactions

Payment capacity and expected assistance are subordinate controls inside that decision-first flow. Monthly cash flow separately displays income, economic expenses, economic net, debt payments, and other transfers.

The read-only-safe recent-transaction modal supports All, Expenses, Income, Transfers, Pending, This Week, and This Month. The writer-only editor supports audited corrections and explicit voiding.

## 13. Migration and validation

Schema v1 migrates in memory inside a transaction. Before authoritative replacement, the system verifies integrity and foreign keys, exports a `.next` candidate, reopens/verifies it, replaces the main file, reopens/verifies the main file, and only then removes `.next`.

Migration preservation snapshots assert ledger/deposit/receipt/source/category counts and exact expense, income, and historical card-payment totals. Fixture assertions also preserve merchant/address/date/time/items/tax/tip/discount/category/method/receipt/confidence/OCR fields. Readers never migrate.

Local validation includes Prettier, ESLint, strict TypeScript, unit/integration suites, a production build, bundle/assets verification, and a runtime privacy/mobile audit. Physical camera, keyboard, synchronization, dashboard, privacy, and read-only behavior also passed the 14 scenarios recorded in `MANUAL_DEVICE_TESTS.md`.
