> **Historical artifact:** Preserved from `PROJECTS/zMISC/obsidian-finance-ledger/` when published as `obsidian-finance-ledger`. Original requirements, dates, defaults and verification claims describe that development snapshot; they are not new publication-time or device-test results. See [project origin](docs/project-origin.md).

# Finance Ledger SPEC2 Requirements Traceability

Last updated: 2026-08-13

Status vocabulary:

- **Automated** — production behavior exists and is covered by local static/unit/integration verification.
- **Manual verified** — implementation was exercised successfully on the required physical iPhone/Mac environment.
- **Conditional** — SPEC2 permits or requires an unknown result until external issuer data or user configuration exists.

## Authoritative data, migration, and receipts

| SPEC2     | Requirement                                                                                                   | Implementation evidence                                                                         | Verification                                        | Status          |
| --------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------- | --------------- |
| 1         | SQLite remains authoritative; detailed transactions and complete reviewed receipt fields remain queryable     | schema, ledger services, dashboard-file separation                                              | database, receipts, migration suites                | Automated       |
| 2         | Compatibility item JSON plus normalized items and real quantities                                             | `receipt_items`, `items`, `receipt_item_analytics`, reviewed input writer                       | receipts, analytics, migration tests                | Automated       |
| 3–6       | Explicit accounts; expenses/income/transfers; card payments; August 7 opening baseline                        | account/transfer services, account ledger, opening-balance UI, historical payment compatibility | accounts/transfers, migration, reconciliation tests | Automated       |
| 37–41     | Separate clearing state; pending updates; duplicate review; audited edits; soft voids                         | `clearing_status`, duplicate modal/service, `ledger_entry_revisions`, transaction editor        | manual transaction and accounts/transfers tests     | Automated       |
| 80–81     | In-place transactional v1→v2 migration with integrity, FK, preservation, `.next` verification, reader refusal | migrations/database/recovery pipeline                                                           | detailed migration and reader tests                 | Automated       |
| 82–83     | Local OCR privacy and iPhone-writer/Mac-reader safety preserved                                               | OCR/camera/store/platform code and runtime audit                                                | local lifecycle/static tests; MT01, MT02, MT13–MT14 | Manual verified |
| 89, 92–94 | Preserve raw events; integer cents; half-away-from-zero ratio rounding; local dates                           | schema, `roundMoneyRatio`, date/week utilities                                                  | primitives, budget-period, domain tests             | Automated       |

## Weekly budget, work, and tips

| SPEC2 | Requirement                                                                                                                            | Implementation evidence                                  | Verification                                     | Status          |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------ | --------------- |
| 7–9   | Monday–Sunday Gas/Food/Misc budget; separate mappings; exact weekly formula                                                            | budget service, effective configs/mappings, weekly views | boundary/mapping/pending/exclusion tests         | Automated       |
| 10–12 | No positive rollover; overspending reduces flexibility; essential floors                                                               | variance allocation and recovery-cap services            | budget and plan-variance tests                   | Automated       |
| 13–16 | Work sessions and exact Thrive/WPR assumptions and planning values                                                                     | work/expectation services and quick forms                | `$576`, `-$108`, `±$28.80` tests                 | Automated       |
| 17–18 | Tip variance; tips earned versus cash deposited                                                                                        | work/tip services and cash→checking transfers            | missing/confirmed tip and no-double-income tests | Automated       |
| 19–20 | Queryable shift-level tip metadata; work performed remains separate from payroll deposits                                              | work sessions, tip views, typed deposits                 | weekday/month/season/hour analytics tests        | Automated       |
| 51–56 | Separate bucket/total warnings; weekly variance; work progress; no premature flexible-work alert; scheduled shifts; tip-deposit status | dashboard/work schedule/alerts                           | dashboard, work, expected-alert tests            | Automated       |
| 66–67 | Tip and work analytics                                                                                                                 | tip and finance analytics services                       | work and analytics tests                         | Automated       |
| 76–79 | Thrive/WPR quick entry, arbitrary source granularity, derived calendar metadata                                                        | work modal/services, source schema, SQL views            | command, work, deposit tests; MT05–MT06          | Manual verified |

## Payoff plan, variance, and reconciliation

| SPEC2        | Requirement                                                                                         | Implementation evidence                                    | Verification                                | Status      |
| ------------ | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------- | ----------- |
| 21–25        | Database payoff configuration, no guessed opening debt, exact milestones/statuses, revision history | payoff plan/milestone tables, services, configuration UI   | payoff tests                                | Automated   |
| 26–32        | Weekly plan variance, surplus/deficit rules, adaptive caps, spread recovery, WPR equivalents        | variance/recovery service and views                        | exact examples and allocation tests         | Automated   |
| 33–34        | Reconciled-debt forecast, modeled/actual difference, estimate labeling                              | payoff forecast/reconciliation services                    | payoff/variance/assistance tests            | Automated   |
| 35–36        | Account reconciliation without fake transactions; explicit reviewed adjustment only                 | reconciliation service/UI and adjustment table             | exact `-$20` test                           | Automated   |
| 46–49        | Remaining assistance; `$300` cushion; remaining/funded/safe metrics and reconciliation guard        | expected-event, payoff, safe-to-pay services               | expected-event and reconciliation tests     | Automated   |
| 52, 68–70    | Weekly variance card, payoff analytics/history, allocations preventing double use                   | dashboard, `payoff_variance_analytics`, allocation history | dashboard and plan-variance analytics tests | Automated   |
| 71–73        | Correctable weekly close, current-week review, overall status logic                                 | reconcile/review commands, dirty triggers, payoff status   | variance, command, payoff tests             | Automated   |
| Interest/APR | Estimated interest avoided only when issuer/APR data supports it                                    | analytics returns `null`; dashboard says not calculated    | renderer test                               | Conditional |

## Expected events, alerts, dashboard, and analytics

| SPEC2     | Requirement                                                                                                            | Implementation evidence                                                   | Verification                                  | Status    |
| --------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------- | --------- |
| 42–46     | Configurable obligations, expected transactions/paychecks/assistance, canceled-charge watch, received/remaining values | expected-event schema/service/UI                                          | expected-alert tests                          | Automated |
| 50, 57–60 | Decision-first dashboard, account table, centralized needs attention, retained summaries, correct cash-flow semantics  | typed dashboard summary/renderer                                          | heading-order and dashboard integration tests | Automated |
| 58, 90–91 | Ranked required alerts without false flexible-work precision                                                           | centralized alert service and work schedules                              | alert/work tests                              | Automated |
| 61        | Recent table plus All/Expenses/Income/Transfers/Pending/This Week/This Month filters                                   | recent service, dashboard section, read-only-safe modal command           | analytics and command tests                   | Automated |
| 62–65     | Raw-record spending/item/merchant analytics including separate spend/frequency rankings                                | analytics views/services                                                  | analytics tests                               | Automated |
| 68–70     | Payoff variance, running history, explicit allocation history                                                          | payoff analytics service/view                                             | plan-variance test                            | Automated |
| 74–75     | Configuration and logging command surfaces                                                                             | commands and mobile modals                                                | unique command-surface test                   | Automated |
| 84        | Typed service→summary→Markdown architecture                                                                            | dashboard and domain services                                             | strict TypeScript and dashboard tests         | Automated |
| 85–88     | Maintainable modules/views and direct SQL queryability                                                                 | accounts/budget/work/payoff/analytics/alerts modules and documented views | schema/view contract tests                    | Automated |
| 95–96     | Required dashboard structure and retained legacy summaries                                                             | renderer and legacy monthly finance plan                                  | dashboard tests                               | Automated |

## Verification and completion

| SPEC2  | Requirement                                                                                                                                          | Evidence                                                                    | Status                          |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------- |
| 97–108 | Required migration, budget, rollover, overspend, WPR, Thrive, tip, cash transfer, card payment, reconciliation, milestone, and receipt test matrices | named integration suites under `tests/integration/`                         | Automated                       |
| 109    | Displayed financial formulas live in services and have exact unit/integration coverage                                                               | dashboard, analytics, budget, work, payoff, variance, reconciliation suites | Automated                       |
| 110    | Physical iPhone/Mac test maintenance                                                                                                                 | `MANUAL_DEVICE_TESTS.md`                                                    | Manual verified                 |
| 111    | Dependency-ordered implementation                                                                                                                    | `IMPLEMENTATION_PLAN.md` phase record                                       | Automated                       |
| 112    | Dashboard answers source/use of funds, weekly spend/work/tips/variance, payoff, next payment, account mismatches, alerts, and long-term trends       | decision-first dashboard plus recent/transaction commands                   | Automated and manually verified |

No SPEC2-required feature is deferred. All automated and physical-device verification is complete. User-supplied dates remain required before undated obligations can produce missing-event alerts, the current card balance must be reconciled before the forecast is reliable, and issuer-exact payoff/interest values remain conditional by design.
