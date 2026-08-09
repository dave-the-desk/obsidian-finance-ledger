# Finance Ledger v2.0 Manual Device Tests

Last updated: 2026-08-09

These tests require real Obsidian Mobile/iPhone keyboard, camera, or iCloud synchronization. They are not claimed as passed until actually run.

## Preconditions — clean schema required

1. Run `npm ci && npm run validate` on the development Mac.
2. Back up the current vault.
3. Disable Finance Ledger on every device.
4. Remove the old vault-root `finances.sqlite`, `finances.sqlite.next`, and stale `Finance Dashboard.md`. Version 2.0.0 deliberately contains no legacy migration.
5. Replace the plugin directory contents with v2.0.0 `main.js`, `manifest.json`, `styles.css`, and the complete `assets/` directory.
6. Let iCloud finish synchronizing before enabling the plugin on iPhone.

## MT01 — Clean mobile startup

Status: **Not run**

1. Enable Finance Ledger on iPhone and open the vault.
2. Confirm no initialization or WASM-fetch error appears.
3. Confirm new `finances.sqlite` and `Finance Dashboard.md` files appear, with no lingering `.next` file.
4. Confirm all eight commands appear: scan receipt, manual transaction, generic/work/tip deposits, dashboard, monthly plan, and source management.
5. Confirm camera, deposit, and pencil ribbon actions work.

Expected: a clean database is created with no Receipts directory or per-transaction Markdown.

## MT02 — Offline scanned purchase, editing, and keyboard behavior

Status: **Not run**

1. Enable Airplane Mode with Wi-Fi and cellular disabled.
2. Run `Finance: Scan receipt`; confirm a choice appears for `Scan receipt` and `Add manually`.
3. Choose Scan, photograph a clear multi-item receipt, and accept the photo.
4. Confirm local OCR progresses and then opens `Review Receipt`; nothing should have been added to the dashboard/database yet.
5. Verify editable date, optional time, reusable merchant selector, item name/price rows, delete buttons, `+ Add item`, computed subtotal, required tax, computed total, category, Debit/Credit, optional note, and Save.
6. Focus the lowest text field to open the iPhone keyboard. Confirm the modal moves into the visible area, remains vertically scrollable, and the focused value and Save button can be reached without dismissing the keyboard.
7. Edit an item, delete one, add one, set tax to `0.00`, choose/create a category, choose Debit or Credit, leave time and note blank, and save.
8. Confirm SQLite matches the visible final rows exactly, uses integer cents, stores the payment method/category FK/fingerprint, and has no `raw_ocr` or image.

Expected: the reviewed values—not unconfirmed OCR—are persisted while fully offline.

## MT03 — Blank itemized purchase through Scan Receipt

Status: **Not run**

1. Run `Finance: Scan receipt` and choose `Add manually`.
2. Confirm the same itemized page opens blank with today's date, optional blank time and merchant, one empty row, zero tax, no category, and no payment method selected.
3. Try saving with an incomplete/absent row, blank tax, category, or payment; confirm each is rejected.
4. Add two complete rows, use the plus/delete controls, choose a stored category and Debit, and save with optional time/note blank.
5. Confirm subtotal equals row sum and total equals subtotal plus tax both on screen and in SQLite.

## MT04 — Simplified non-itemized expense and custom category

Status: **Not run**

1. Tap the pencil ribbon or run `Finance: Log manual transaction`.
2. Confirm there is no transaction-type or description field; payment defaults to Debit.
3. Confirm the initial category list contains only Groceries, Gas, Credit Card Payment, and Rent plus the add-new option.
4. Save a Rent expense with blank time and note.
5. Save a Credit Card Payment and confirm it is an expense with Debit payment method.
6. Add a custom category, save an expense, reopen the form, and confirm the category is reusable without typing it again.

## MT05 — Source-first deposits and optional notes

Status: **Not run**

1. Run `Finance: Log deposit`. Confirm only the saved Source selector is initially shown—not a simultaneous Type field.
2. Choose `Add a new income source`; confirm name and income type appear only now. Add `Example Insurance` as Reimbursement and save with note blank.
3. Reopen the form and confirm `Example Insurance — Reimbursement` is selectable without choosing type again.
4. Create both Work and Tip sources named `Thrive`; confirm the generic form distinguishes them and the quick forms filter to their fixed type.
5. Focus bottom fields with the keyboard open and confirm scrolling/focus behavior matches MT02.

## MT06 — Expected profits and credit-card payoff dashboard

Status: **Not run**

1. Run `Finance: Configure monthly plan`; set current-month expected rent, beginning card debt, and payoff target. Leave correction blank and save.
2. Log one Credit purchase, one Debit expense under Credit Card Payment, one Rent expense, and deposits in two consecutive months.
3. Open the dashboard and hand-check initial debt + Credit purchases − Credit Card Payments, amount paid, target progress, and current debt.
4. Confirm available-to-pay equals cumulative deposits minus Rent and Credit Card Payment expenses and carries into the next month.
5. Reopen the plan, enter the actual statement balance in the optional correction, and confirm current debt reconciles while the next month starts from its own initial debt.
6. Confirm Expected Profits uses net minus configured rent. Log Rent near the end of the prior month or first ten days of the current month and confirm the target advances to the next month.

## MT07 — Receipt privacy lifecycle

Status: **Not run**

1. Record the vault file list, scan three receipts, cancel one review and save two.
2. Search the vault/attachments/plugin folders for JPG, JPEG, PNG, HEIC, receipt-named files, or a Receipts directory.
3. Background/reopen Obsidian and confirm saved transactions remain queryable without photos.

Expected: only database/dashboard/plugin files change; canceled and saved photos never persist.

## MT08 — Mac reader and iCloud synchronization

Status: **Not run**

1. Let the v2.0 database and dashboard synchronize from iPhone to Mac.
2. Confirm dashboard/SQLite values match on Mac.
3. Try every write command, including monthly plan configuration. Confirm the Mac reports read-only and does not change database checksum or timestamps.
4. Confirm dashboard reading remains available.

## MT09 — Keyboard boundary and reusable merchants

Status: **Not run**

1. Open either itemized purchase route without focusing an input. Confirm its spacing and scrolling behave as before this change.
2. Focus a lower text or amount input so the iPhone keyboard opens. Confirm a `Done` button appears near the top of the modal.
3. Scroll to the very end of the form. Confirm the fallback extension lets the bottom fields and Save button move above the keyboard even if Obsidian does not resize the visual viewport.
4. Continue dragging upward at the end. Confirm the page is clamped at its bottom: it must not scroll farther or leave artificial blank space between the page bottom and keyboard.
5. Focus another field, then tap the modal's `Done` button. Confirm the field loses focus, the keyboard closes, and the original no-keyboard padding and scrolling return.
6. In a blank itemized purchase, choose `+ Add a new merchant…`, enter `Corner Market`, and save.
7. Open another blank itemized purchase and confirm `Corner Market` is in the merchant list. Save using that selection.
8. Scan a receipt for the same merchant and confirm OCR preselects the saved merchant despite harmless case or spacing differences, while still allowing the merchant to be edited or cleared.

Expected: keyboard behavior changes only while the visual viewport is reduced, and both itemized routes reuse canonical merchant names stored on ledger purchases.
