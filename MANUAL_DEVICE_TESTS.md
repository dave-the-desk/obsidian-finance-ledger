> **Historical artifact:** Preserved from `PROJECTS/zMISC/obsidian-finance-ledger/` when published as `obsidian-finance-ledger`. Original requirements, dates, defaults and verification claims describe that development snapshot; they are not new publication-time or device-test results. See [project origin](docs/project-origin.md).

# Finance Ledger v2.1 Manual Device Tests

Last updated: 2026-08-13

These checks require the real Obsidian iPhone WebView, camera, keyboard, or iCloud synchronization. All tests were completed successfully on the named devices and are recorded as **Passed**.

Verification record: MT01–MT14 passed, including the schema-v2 upgrade, offline receipt workflow, mobile keyboard, financial entry and reconciliation flows, dashboard calculations, receipt privacy, iCloud synchronization, and Mac read-only enforcement.

## Preconditions

1. Back up the vault, including the current `finances.sqlite`.
2. Run `npm ci && npm run validate` on the development Mac.
3. Disable Finance Ledger on every device.
4. Replace the plugin directory with v2.1.0 `main.js`, `manifest.json`, `styles.css`, and the complete `assets/` directory.
5. Keep the existing database. Version 2.1.0 must migrate schema v1 in place; do not delete it.
6. Let iCloud finish before enabling the plugin on the iPhone writer.

## MT01 — Upgrade and mobile startup

Status: **Passed**

1. Record the checksum and file size of the schema-v1 database.
2. Enable Finance Ledger on iPhone.
3. Confirm no initialization, migration, integrity, or WASM error appears.
4. Confirm `finances.sqlite` becomes schema v2 and no `.next` file remains.
5. Compare representative historical deposits, debit/credit expenses, card payments, receipt details/items, categories, sources, and monthly plans.
6. Confirm all Finance commands appear, including payoff/budget/work/reconciliation/expected-event/recent/editor commands.

Expected: history remains exact; legacy card payments reduce both checking and modeled card liability without rewriting their historical rows.

## MT02 — Offline receipt scan and review

Status: **Passed**

1. Enable Airplane Mode with Wi-Fi and cellular off.
2. Run `Finance: Scan receipt`, choose Scan, and photograph a quantity-bearing receipt with tax; if available also test a restaurant tip and a discount receipt.
3. Confirm local progress then an editable review; nothing is saved before review.
4. Verify date, optional time, merchant, item description, quantity, unit price, calculated read-only line total, tax, optional purchase tip/discount, category, Debit/Credit, note, subtotal, and total.
5. Correct at least one field and save.
6. Confirm SQLite preserves the reviewed compact JSON and normalized items, real quantities, components, metadata, confidence/state, and no raw image.

## MT03 — Blank itemized and manual expenses

Status: **Passed**

1. Choose Add manually from the scan command and save a two-item purchase with a custom merchant/category.
2. Confirm each line total is calculated only from quantity × unit price, cannot be entered directly, and produces exact subtotal/component/total arithmetic.
3. Run `Finance: Log manual transaction`; confirm Debit defaults, time/note are optional, and Credit Card Payment cannot be logged as a new expense.
4. Reopen both flows and confirm the merchant/category are reusable.

## MT04 — iPhone keyboard behavior

Status: **Passed**

1. In the longest itemized, expected-event, payoff, and transaction-editor forms, focus low fields.
2. Confirm the explicit `Done` control appears, focused controls remain visible, the form can reach Save above the keyboard, and scrolling clamps at the real bottom.
3. Dismiss the keyboard and confirm normal spacing/scroll behavior returns.

## MT05 — Work sessions and tips

Status: **Passed**

1. Log a default 7.5-hour Thrive shift with tips blank.
2. Confirm Dashboard/Needs Attention reports missing tips without assuming `$0` or `-$24` variance.
3. Use `Finance: Log tip earnings` to confirm the amount.
4. Log multiple WPR sessions that total 15 hours; confirm one 15-hour record is not required.
5. Confirm work, weekly planning value, tip/hour, weekday/month analytics, and cash-tip balance.

## MT06 — Deposits and transfers

Status: **Passed**

1. Save generic, Work, Tip, and Gift deposits with reusable typed sources.
2. Transfer confirmed cash tips from Cash / Undeposited Tips to Checking.
3. Confirm total income does not increase during the transfer.
4. Run `Finance: Pay credit card`; confirm checking and card debt decrease while economic expenses do not increase.
5. Verify the generic transfer form supports configured accounts.

## MT07 — Accounts and reconciliation

Status: **Passed**

1. Add a savings or other asset account from Configure Accounts and set its opening balance.
2. Reconcile checking, cash tips, and card debt to actual balances.
3. Create a deliberate checking difference and confirm the Dashboard warning and reduced/reliability-qualified safe-to-pay value.
4. Confirm reconciliation does not create a transaction.
5. After investigation, record a reviewed adjustment with reason and verify its separate audit row/effect.

## MT08 — Weekly budget and close

Status: **Passed**

1. Configure the first-week August 3–6 totals and verify Unknown→Partial→Reconciled completeness.
2. Log Monday/Sunday, pending/posted, fixed, mapped/unmapped, and card-payment cases.
3. Confirm only variable mapped spending affects Gas/Food/Misc and that pending counts once.
4. Create category overage with total still under budget and confirm both messages.
5. Reconcile a week with positive variance and verify the next baseline remains `$110`.
6. Reconcile a negative week and verify spread recovery, floors, WPR equivalent, and later recalculation after an edit.

## MT09 — Payoff plan and assistance

Status: **Passed**

1. Configure/review payoff dates, reserve, cushion, and milestones.
2. Reconcile the current card balance and confirm modeled versus actual difference is visible; earlier pending purchases are absorbed by that official balance while newer purchases remain pending.
3. Enter a material mismatch and confirm `NEEDS RECONCILIATION` supersedes ahead/on-track status.
4. Configure the Mom-assistance window. Confirm expected funds do not enter actual cash.
5. Let the window pass in test data, verify forecast shortfall, then record/clear the deposit and verify received/remaining values and forecast recovery.
6. Revise a milestone and confirm original/current amounts and reason remain visible.

## MT10 — Expected events and alerts

Status: **Passed**

1. Add/edit a recurring obligation and expected paycheck with real windows.
2. Confirm missing alerts appear only after windows pass and no fake transactions are created.
3. Add a canceled-charge watch and log a matching later charge; confirm the critical alert while the charge remains in the ledger.
4. Configure a scheduled Thrive day and omit it; confirm the scheduled-work alert.
5. Confirm flexible WPR produces progress—not a missed-work alert—before Sunday closes.

## MT11 — Recent filters, editing, and void

Status: **Passed**

1. Open `Finance: Review recent transactions` and exercise All, Expenses, Income, Transfers, Pending, This Week, and This Month.
2. Confirm columns/account/type/sign/clearing values are correct on iPhone and Mac.
3. On iPhone, edit a pending transaction to posted with a reason.
4. Correct a receipt item, quantity, unit price, calculated line total, tax/tip/discount, category, merchant, amount, and date as applicable.
5. Void a test transaction; confirm it leaves current totals but remains in audit history.

## MT12 — Dashboard decisions and math

Status: **Passed**

1. Open/refresh `Finance Dashboard.md`.
2. Confirm the 14 top-level sections follow the SPEC2 decision order.
3. Hand-check payoff status/next gap, weekly caps/remaining, work/tip variance, posted and pending account balances, expected assistance, debt schedule, and plan variance.
4. Confirm monthly Income, Economic expenses, Debt payments, and Other transfers are separate.
5. Confirm merchant spend/frequency, item, work-efficiency, tip, budget-adherence, and payoff-variance analytics agree with SQLite samples.

## MT13 — Receipt privacy lifecycle

Status: **Passed**

1. Record the vault/plugin file list, scan three receipts, cancel one, and save two.
2. Search for JPG/JPEG/PNG/HEIC/receipt files and a Receipts directory.
3. Background/reopen Obsidian and verify saved rows remain without photographs.

Expected: only database/dashboard/plugin artifacts change; no receipt image persists or uploads.

## MT14 — iCloud and Mac read-only behavior

Status: **Passed**

1. Let schema-v2 database and dashboard fully synchronize from iPhone to Mac.
2. Confirm Dashboard and all recent filters display current values on Mac.
3. Invoke every write command on Mac, including the editor/configuration/reconciliation commands.
4. Confirm each reports read-only and does not change database checksum/timestamps or create `.next`.
5. Return to iPhone, make one write, sync, and confirm Mac updates without attempting migration/write.
