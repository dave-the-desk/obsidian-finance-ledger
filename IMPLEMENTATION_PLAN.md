> **Historical artifact:** Preserved from `PROJECTS/zMISC/obsidian-finance-ledger/` when published as `obsidian-finance-ledger`. Original requirements, dates, defaults and verification claims describe that development snapshot; they are not new publication-time or device-test results. See [project origin](docs/project-origin.md).

# Finance Ledger SPEC2 Implementation Plan

Last updated: 2026-08-13

This is the completed dependency-ordered execution record for `SPEC2.md`. A phase is marked complete only when its production behavior and automated coverage are present. Physical iPhone and Mac verification is separately recorded as passed in `MANUAL_DEVICE_TESTS.md`.

## Phase record

| Phase                              | Delivered behavior                                                                                                                                                                                                               | Primary verification                                                                                 | Status   |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | -------- |
| 1 — Migration and accounting       | Transactional schema v1→v2 migration; accounts/opening balances; expense/income/transfer semantics; card payments; clearing state; revision and void history; legacy-card-payment compatibility                                  | `migration.test.ts`, `database.test.ts`, `accounts-transfers.test.ts`, `manual-transactions.test.ts` | Complete |
| 2 — Receipt preservation           | Normalized `receipt_items`; compatibility JSON; exact quantities, unit/line prices, tax, purchase tip, discount, total, metadata, and audited item corrections                                                                   | `receipts.test.ts`, `expense-flow.test.ts`, migration preservation assertions                        | Complete |
| 3 — Weekly budget                  | Local Monday–Sunday periods; Gas/Food/Misc buckets; effective mappings/caps/floors; `$110` baseline; pending spend; no positive rollover; partial August 3–9 state                                                               | `budget-period.test.ts`, `budget.test.ts`                                                            | Complete |
| 4 — Work and tips                  | Effective Thrive/WPR expectations; work-session forms; `$576` baseline planning value; missing/low tips; cash-tip account and deposit transfer; tip/weekday/month/season analytics                                               | `work.test.ts`, `accounts-transfers.test.ts`                                                         | Complete |
| 5 — Payoff plan                    | Configurable August 7 start, October 30 target, November 13 latest-safe target, `$300` cushion, exact milestone schedule, debt reconciliation, model difference, dynamic estimate, revision/funding history                      | `payoff.test.ts`                                                                                     | Complete |
| 6 — Variance and recovery          | Persisted weekly income/spending/fixed/other variance; exact `-$18` example; deficit carry; surplus allocation; adaptive cap reductions; floors; spread recovery; WPR equivalents; projection inputs                             | `plan-variance.test.ts`                                                                              | Complete |
| 7 — Reconciliation                 | Checking/cash/card reconciliation; tolerance; explicit reviewed account adjustments; stale pending; safe-to-pay and protected-cushion guardrails                                                                                 | `account-reconciliation.test.ts`                                                                     | Complete |
| 8 — Expected events and alerts     | Recurring obligations; expected payroll/assistance; received versus uncleared income; canceled and unexpected recurring charges; work schedules; duplicate warnings; centralized ranked alerts                                   | `expected-alerts.test.ts`                                                                            | Complete |
| 9 — Dashboard redesign             | Decision-first 14-section order; payment capacity; weekly/work/tip/account controls; separate income/economic expenses/debt payments/transfers; recent transactions                                                              | `duplicate-dashboard.test.ts`, dashboard integration suites                                          | Complete |
| 10 — Long-term analytics and audit | Category/bucket/day/week/month/season spending; merchant spend/frequency; normalized items; work efficiency; tip periods; budget adherence; payoff variance; seven recent filters; editor UI; documentation and release metadata | `analytics.test.ts`, all integration/unit suites                                                     | Complete |

## Required formulas implemented

```text
weekly_spending_variance = baseline_weekly_budget - actual_variable_spending

weekly_plan_variance =
  income_variance
  + spending_variance
  + fixed_variance
  + other_adjustments

safe_to_pay_now = max(0,
  cleared_liquid_cash
  - pending_debit_outflows
  - essential_spending_reserve
  - configured_near_term_obligations
  - protected_cushion
  - unresolved_negative_checking_difference)
```

Positive weekly variance first recovers prior deficits and then becomes an auditable payoff allocation. It never raises a future spending cap. Negative variance is spread toward the next meaningful milestone subject to configured bucket floors.

The payoff forecast begins with reconciled card debt, applies later account activity, current/adaptive weekly spending, milestone payments, recorded plan variance, payoff allocations, and overdue payoff-designated assistance shortfalls. Baseline employment expectations are embodied in the payment schedule; actual work variance changes the forecast. The final issuer-exact amount and interest savings remain explicitly unknown without issuer data.

## Validation record

Final local validation on 2026-08-13 passed formatting, ESLint, strict TypeScript, 50 unit tests across 10 files, 75 integration tests across 14 files, the production build, artifact verification with both local Tesseract core assets, and the mobile/privacy runtime audit.

All 14 physical-device scenarios were also completed successfully on the actual iPhone and Mac. The device verification includes migration, offline OCR, calculated receipt pricing, keyboard behavior, financial workflows, pending-card balances, dashboard calculations, privacy, synchronization, and Mac read-only enforcement.
