> **Historical artifact:** Preserved from `PROJECTS/zMISC/obsidian-finance-ledger/` when published as `obsidian-finance-ledger`. Original requirements, dates, defaults and verification claims describe that development snapshot; they are not new publication-time or device-test results. See [project origin](docs/project-origin.md).

## Proposed Changes for:
## v 2.1.0
**Finance Ledger — Debt Payoff, Adaptive Budgeting, Reconciliation, and Financial Analytics Implementation Plan**

This document describes the next major expansion of the Finance Ledger Obsidian plugin.

The goal is to turn the existing financial ledger and Dashboard into a complete financial-control system centered around the current Credit Card Payoff Plan while **preserving all detailed financial data for future querying and analysis**.

The plugin must continue to record every meaningful incoming and outgoing financial event rather than replacing detailed financial records with weekly or monthly summaries.

The Dashboard should answer, as quickly as possible:

1. How much money have I spent this week?
    
2. How much am I still allowed to spend this week?
    
3. Which budget category is causing a problem?
    
4. Did I work the amount assumed by the payoff plan?
    
5. Did I earn the amount of tips assumed by the payoff plan?
    
6. Did I earn more or less than expected?
    
7. How did that income difference affect the payoff plan?
    
8. Did overspending reduce the amount available for debt payoff?
    
9. Did underspending create additional payoff capacity?
    
10. Is the October 30, 2026 target payoff still realistic?
    
11. Am I ahead or behind the baseline Debt Payoff Plan?
    
12. What is the next planned card payment?
    
13. How much of that payment is already funded?
    
14. Is any money currently unaccounted for?
    
15. Is there an expected deposit, payment, shift, recurring expense, or transaction that appears to be missing?
    
16. Are there pending transactions that have not been reconciled?
    
17. How much cash from tips has been earned but not deposited?
    
18. How much money is currently available in each account?
    
19. What spending categories, merchants, receipt items, days, weeks, or seasons are costing the most?
    
20. On which days, months, or seasons are tips highest or lowest?
    
21. How much does each additional work hour improve the payoff projection?
    
22. What is the smallest reasonable adjustment needed to remain near the original payoff timeline?
    

---
**Small Change:**
- In Finance Dashboard:
	- The Available to Pay under Credit Card Debt Payoff should be the  Expected Profit, not the Net revenue. It should also highlight not possible if the expected profit is less than 0.

--- 

# 1. Non-Negotiable Data-Preservation Requirements

## 1.1 SQLite remains authoritative

`finances.sqlite` must remain the authoritative financial store.

Do not make:

- `Finance Dashboard.md`;
    
- `Debt Payoff Plan.md`;
    
- `Weekly Card Budget.md`;
    
- generated analytics Markdown;
    
- generated CSV files;
    

authoritative financial state.

Markdown files are reports and documentation only.

All calculations must ultimately be reproducible from SQLite configuration and detailed SQLite records.

---

## 1.2 Never replace detailed transactions with summarized budget records

Weekly and monthly totals must always be **derived** from detailed financial events.

Do not replace:

```
Costco       $42.17
Chevron      $14.20
Starbucks     $6.40
Walmart      $27.93
```

with only:

```
Food         $76.50
Gas          $14.20
```

The original transactions must remain queryable.

The weekly budget engine should calculate its totals by querying those transactions.

---

## 1.3 Preserve itemized receipt data

Every itemized receipt should continue to preserve, at minimum:

- transaction date;
    
- transaction time when known;
    
- merchant;
    
- merchant address when available;
    
- expense category;
    
- payment method/account;
    
- subtotal;
    
- tax;
    
- purchase tip where applicable;
    
- discount where applicable;
    
- receipt total;
    
- receipt number where available;
    
- individual receipt items;
    
- item descriptions;
    
- quantities when known;
    
- unit prices when known;
    
- line totals;
    
- note;
    
- receipt/OCR confidence information where applicable;
    
- corrected/reviewed state;
    
- transaction clearing state;
    
- creation timestamp;
    
- update timestamp.
    

Do not reduce itemized receipts to only their total after save.

---

# 2. Preserve and Improve Receipt Item Analytics

The current compact receipt-item JSON should remain readable for backward compatibility.

However, create a normalized table for future item-level analytics.

Suggested table:

```
receipt_items
```

Fields should include:

```
id
ledger_entry_id
position
description
normalized_description
quantity
unit_price_cents
total_cents
created_at
updated_at
```

Foreign key:

```
ledger_entry_id -> ledger_entries.id
```

Deletion behavior should follow the ledger revision/deletion policy described later.

---

## 2.1 Preserve real quantities going forward

Do not automatically flatten all reviewed item quantities to:

```
quantity = 1
```

when the true quantity is available and the user confirms it.

Example:

```
MILK
quantity = 2
unit_price = $3.49
total = $6.98
```

should remain structurally queryable as two units when possible.

This will allow future questions such as:

- What do I usually pay for milk?
    
- Has the price of eggs increased?
    
- Which groceries consume most of the Food budget?
    
- Which Costco items are most expensive over time?
    
- What is my average grocery item cost?
    
- Which recurring items could I buy elsewhere more cheaply?
    
- Which individual purchases contribute most to overspending?
    

---

## 2.2 Do not discard the original reviewed representation

If migrating existing receipts into `receipt_items`, preserve the existing item JSON.

Do not rewrite historical financial amounts unless required for migration correctness.

For existing receipts where quantity was flattened historically:

```
quantity = 1
```

must be treated as historical recorded truth rather than guessed.

Do not attempt to reconstruct unknown historical quantities.

---

# 3. Add an Explicit Account Model

The current transaction ledger should be expanded so that money can be tracked by location.

Create:

```
accounts
```

Suggested fields:

```
id
name
normalized_name
account_type
institution
active
include_in_liquid_cash
include_in_net_worth
created_at
updated_at
```

Suggested account types:

```
CHECKING
CASH
CREDIT_CARD
SAVINGS
OTHER_ASSET
OTHER_LIABILITY
```

Initial useful accounts may include:

```
Capital One Checking
Cash / Undeposited Tips
Capital One Credit Card
```

The schema should remain generic enough to add more accounts later.

---

# 4. Separate Expenses, Income, and Transfers

This is a critical accounting change.

A Credit Card Payment must not be treated as ordinary economic spending.

For example:

```
$50 groceries purchased on credit
```

is the spending event.

Later:

```
$50 payment from checking to the credit card
```

is movement of money between accounts and reduction of debt.

It must not create another $50 of economic spending.

---

## 4.1 Ledger transaction types

Expand ledger semantics to support at least:

```
EXPENSE
INCOME
TRANSFER
```

If retaining the existing `entry_type` integer structure, extend it safely.

Do not silently reinterpret historical rows.

---

## 4.2 Expense

Examples:

```
Groceries
Gas
Restaurant
Medication
Rent
Therapy
Subscription
```

An expense represents consumption or a real financial cost.

---

## 4.3 Income

Examples:

```
Payroll deposit
Gift
Freelance income
Refund if intentionally modeled as income
Cash tips initially received
```

Income increases an asset account.

---

## 4.4 Transfer

Examples:

```
Checking -> Credit Card
Cash Tips -> Checking
Checking -> Savings
Savings -> Checking
```

A transfer must not increase income or spending.

A transfer should have:

```
transfer_id
source_account_id
destination_account_id
amount_cents
date
time
note
```

Prefer one logical transfer record with balanced account effects rather than two unrelated financial records.

---

# 5. Credit Card Payments

Remove `Credit Card Payment` from ordinary spending calculations.

Historical records using the existing `Credit Card Payment` category must remain readable.

During migration they may either:

1. remain historical expense rows with a compatibility interpretation; or
    
2. be safely migrated into transfer records if the migration can identify them without ambiguity.
    

Do not silently convert ambiguous rows.

After the migration, new card payments should be recorded as:

```
Capital One Checking
    ->
Capital One Credit Card
```

The Dashboard should still display card payments prominently, but under:

```
Debt Payments
```

rather than:

```
Spending
```

---

# 6. Add Opening Balances and an August 7 Tracking Baseline

The new plan-control system begins:

```
2026-08-07
```

Store:

```
tracking_start_date = 2026-08-07
```

Do not assume that transactions before August 7 are completely represented by the new ledger.

---

## 6.1 Opening account balances

Require a one-time opening reconciliation for each account.

Examples:

```
Capital One Checking:
actual balance as of baseline

Cash / Undeposited Tips:
actual cash being tracked as of baseline

Capital One Credit Card:
actual posted/current balance as of baseline
```

These values should be entered by the user.

Do not derive the August 7 card balance solely from the July payoff-plan document because the financial state may have changed after that document was created.

---

## 6.2 August 3–6 partial budget week

The budget week is Monday through Sunday.

August 7, 2026 occurs inside the week:

```
Monday August 3
through
Sunday August 9
```

The plugin must not silently assume:

```
August 3–6 spending = $0
```

because ledger tracking began August 7.

The first week should therefore have one of:

```
RECONCILED_PRETRACKING
PARTIAL_TRACKING
UNKNOWN_PRETRACKING
```

states.

Preferred behavior:

Allow the user to enter pre-August-7 totals for:

```
Gas
Food
Miscellaneous
```

if known.

Otherwise display:

```
⚠ August 3–6 spending is not fully reconciled.
The displayed weekly remaining amount may be overstated.
```

Do not treat unknown data as zero.

---

# 7. Weekly Budget Engine

Budget week:

```
Monday 00:00
through
Sunday 23:59:59
```

Baseline weekly budget:

```
Gas             $15
Food            $75
Miscellaneous   $20
-------------------
Total           $110
```

Store these as database configuration.

Do not hard-code them exclusively into rendering code.

---

# 8. Budget Buckets Must Be Separate From Expense Categories

Expense categories should remain detailed.

Examples:

```
Groceries
Restaurants
Coffee
Delivery
Gas
Car Maintenance
Medication
Therapy
Rent
Entertainment
Household
```

Budget buckets answer a different question.

Create:

```
budget_buckets
budget_category_mappings
```

Suggested initial buckets:

```
GAS
FOOD
MISCELLANEOUS
FIXED
EXCLUDED
```

Examples:

```
Groceries       -> FOOD
Restaurants     -> FOOD
Coffee          -> FOOD
Delivery        -> FOOD

Gas             -> GAS

Small Purchase  -> MISCELLANEOUS

Rent            -> FIXED
Therapy         -> FIXED
Medication      -> FIXED

Credit transfer -> EXCLUDED
```

This allows detailed categories to remain available for analysis while the weekly $110 budget remains enforceable.

---

# 9. Weekly Budget Calculation

For week `W`:

```
gas_spent(W)
food_spent(W)
misc_spent(W)
```

are calculated from qualifying expense transactions.

Then:

```
total_variable_spending(W)
    =
gas_spent
+ food_spent
+ misc_spent
```

Category remaining:

```
gas_remaining
    =
gas_cap
- gas_spent
```

Likewise for Food and Miscellaneous.

Total remaining:

```
weekly_remaining
    =
110
- total_variable_spending
```

Negative values must be preserved.

Do not floor budget remaining at zero.

If spending is:

```
$125
```

then the Dashboard should show:

```
-$15 over budget
```

rather than:

```
$0 remaining
```

because the $15 deficit must feed the payoff-plan variance.

---

# 10. Unused Budget Must Never Increase a Future Spending Budget

This is a hard behavioral rule.

Example:

```
Weekly budget       $110
Actual spending      $80
Unused               $30
```

The following week remains:

```
$110
```

not:

```
$140
```

The unused:

```
$30
```

becomes positive payoff-plan variance.

It can:

- increase the upcoming card payment;
    
- reduce a previous deficit;
    
- accelerate the projected payoff;
    
- increase the debt-payoff buffer.
    

It must never automatically increase discretionary spending permission.

---

# 11. Overspending Must Reduce Future Flexibility

Example:

```
Budget             $110
Actual spending    $135
Variance           -$25
```

The system should record:

```
weekly_spending_variance = -$25
```

This $25 must be recovered somewhere if the original payoff timeline is to remain intact.

Recovery options may include:

1. reducing later discretionary budgets;
    
2. applying additional work income;
    
3. applying above-plan tips;
    
4. applying other unplanned income;
    
5. reducing another optional future expense;
    
6. intentionally revising a future card-payment milestone.
    

The Dashboard should show the smallest reasonable recovery needed.

---

# 12. Do Not Blindly Make Essential Spending Impossible

Create configurable budget floors.

Suggested schema:

```
budget_bucket
normal_cap_cents
minimum_floor_cents
recovery_priority
```

For example:

```
Miscellaneous:
normal = $20
floor = $0
first reduction priority

Gas:
normal = $15
floor = configurable
second reduction priority

Food:
normal = $75
floor = configurable
last reduction priority
```

The system must not automatically recommend a negative food or commute budget.

If a deficit cannot reasonably be recovered through spending reductions, the Dashboard should show additional income required.

---

# 13. Add Work Sessions

Deposits alone are insufficient to determine whether expected hours were worked.

Create:

```
work_sessions
```

Suggested fields:

```
id
income_source_id
work_date
start_time
end_time
hours_worked
hourly_rate_cents
gross_wage_cents
tips_earned_cents
tips_confirmed
scheduled_shift
note
created_at
updated_at
```

`tips_earned_cents` should be nullable.

Meaning:

```
NULL = tips have not been entered yet
0    = confirmed zero tips
>0   = confirmed amount earned
```

This distinction is important for alerts.

---

# 14. Current Normal Employment Expectations

Store expectations with effective dates.

Create:

```
income_expectations
```

Suggested fields:

```
id
income_source_id
effective_start
effective_end
expected_hours_per_week
expected_shifts_per_week
hours_per_shift
hourly_rate_cents
minimum_tip_cents_per_shift
planning_reserve_rate
notes
```

Initial baseline assumptions:

## Thrive

```
Hourly rate:              $14.00
Expected shifts/week:      4
Expected hours/shift:      7.5
Expected hours/week:      30
Base wage/week:          $420
Minimum tips/shift:       $30
Minimum tips/week:       $120
Expected gross/week:     $540
```

## Wolf Pack Radio

```
Hourly rate:              $12
Expected hours/week:       15
Expected gross/week:      $180
```

## Combined

```
Expected gross/week:
$540 + $180
= $720
```

Planning reserve:

```
20%
```

Expected planning value:

```
$720 × 0.80
= $576/week
```

Label this clearly:

```
Planning Take-Home
```

or:

```
Planning Value After 20% Reserve
```

Do not label it as exact after-tax income.

---

# 15. Expected Thrive Shift Value

Each normal Thrive shift represents:

```
7.5 hours × $14
= $105 wages
```

Minimum tips:

```
$30
```

Gross planning assumption:

```
$105 + $30
= $135
```

After the 20% planning reserve:

```
$135 × 0.80
= $108
```

Therefore, under the existing payoff assumptions:

```
one missed normal Thrive shift
≈ -$108 payoff capacity
```

if no replacement income occurs.

---

# 16. Expected WPR Hour Value

Each WPR hour:

```
$12 gross
```

Planning value after reserve:

```
$12 × 0.80
= $9.60
```

Therefore:

```
each WPR hour below 15
≈ -$9.60 plan variance
```

and:

```
each WPR hour above 15
≈ +$9.60 plan variance
```

before considering any difference between projected gross and actual payroll results.

---

# 17. Tip Variance

For each completed Thrive shift:

```
expected_tip
=
$30
```

Example:

```
Actual tips       $44
Expected          $30
Gross variance   +$14
Planning value   +$11.20
```

because:

```
$14 × 0.80
= $11.20
```

Another example:

```
Actual tips       $18
Expected          $30
Gross variance   -$12
Planning value    -$9.60
```

Do not treat a missing tip entry as `$0`.

Instead show:

```
⚠ Tips have not been entered for this shift.
```

---

# 18. Tips Earned and Tips Deposited Must Be Different Concepts

This is required for accurate tip analysis.

Suppose a Thrive shift produces:

```
$42 cash tips
```

At the time those tips are recorded:

```
Cash / Undeposited Tips
+ $42 income
```

Later the user deposits the same $42 into checking.

That event is:

```
Cash / Undeposited Tips
    ->
Capital One Checking
```

and must be a:

```
TRANSFER
```

not another income event.

Otherwise the system would incorrectly count:

```
$42 earned
+
$42 deposited
=
$84 income
```

when only $42 was actually earned.

---

# 19. Tip Analytics Requirements

The database must make it possible to query tips by:

- work date;
    
- weekday;
    
- week;
    
- month;
    
- quarter;
    
- calendar year;
    
- season;
    
- employer/source;
    
- individual shift;
    
- hours worked;
    
- tips per shift;
    
- tips per hour;
    
- total tips;
    
- average tips;
    
- median tips where implemented;
    
- minimum tips;
    
- maximum tips;
    
- variance from the $30 Thrive minimum;
    
- rolling average;
    
- month-over-month changes.
    

Examples of future queries that must be supported:

```
Average Thrive tips on Fridays
```

```
Average Thrive tips during summer
versus winter
```

```
Average tips per hour by weekday
```

```
Best tip-producing day of week
```

```
Percentage of Thrive shifts below $30
```

```
Average tip variance over the last four weeks
```

Do not build the data model in a way that only preserves weekly tip totals.

---

# 20. Payroll Deposits and Work Earnings Must Remain Distinguishable

A work session represents work performed.

A payroll deposit represents money received.

They should be linkable but not treated as the same record.

Optionally add deposit metadata:

```
pay_period_start
pay_period_end
gross_pay_cents
tax_withholding_cents
other_deductions_cents
net_pay_cents
```

Do not require all these fields for a normal quick deposit.

They should be optional advanced data for users who want paycheck reconciliation.

This enables later analysis such as:

```
Expected gross from logged hours
versus
actual gross paycheck
```

and:

```
gross pay
versus
net deposited
```

---

# 21. Add Payoff Plan Configuration

Create a database-backed payoff plan.

Suggested table:

```
debt_payoff_plans
```

Fields:

```
id
name
debt_account_id
tracking_start_date
target_payoff_date
latest_safe_payoff_date
protected_cushion_cents
planning_tax_reserve_rate
active
created_at
updated_at
```

Current baseline:

```
Tracking start:
2026-08-07

Target payoff:
2026-10-30

Latest-safe target:
2026-11-13

Protected starter emergency cushion:
$300
```

The Markdown Debt Payoff Plan can remain a human-readable historical source, but after implementation the active plan configuration should live in SQLite.

---

# 22. Do Not Hard-Code the July Card Balance as the August 7 Opening Balance

The July payoff document contains an older working balance.

The Dashboard contains later debt information.

Therefore the plugin must require an explicit current-debt reconciliation for the August 7 baseline.

Do not silently choose one source.

The user should enter the actual Capital One balance as of the new tracking baseline.

That value becomes:

```
opening reconciled credit-card balance
```

---

# 23. Add Payment Milestones

Create:

```
payment_milestones
```

Fields:

```
id
payoff_plan_id
due_date
planned_amount_cents
actual_amount_cents_derived
status
note
created_at
updated_at
```

Seed the current baseline schedule from the existing plan:

```
August 7       $670
August 21      $326
August 31      $111

September 4    $670
September 18   $761

October 2      $670
October 16     $761

October 30     final exact payoff
```

The October 30 modeled amount may be stored as an estimate, but the system must make clear that the issuer's exact payoff amount controls.

---

# 24. Payment Milestone Status

Each milestone should dynamically calculate:

```
PLANNED
PARTIALLY_FUNDED
FUNDED
PARTIALLY_PAID
PAID
OVERDUE
SHORTFALL
SUPERSEDED
```

Do not require an exact single transaction matching the milestone amount.

Instead compare cumulative debt payments against cumulative milestone requirements.

Example:

```
Cumulative payment target through August 7:
$670
```

If recorded card payments through that date total:

```
$542.25
```

then:

```
shortfall =
$670 - $542.25
= $127.75
```

Display:

```
⚠ Payment milestone shortfall: $127.75
```

unless the milestone has intentionally been revised.

---

# 25. Baseline Plan Must Be Revisable Without Losing History

Do not overwrite the original milestone amount when the user changes the plan.

Store revisions or superseding milestones.

The system should be able to distinguish:

```
Original planned payment
Revised planned payment
Actual payment
Reason for revision
```

Examples of reasons:

```
Missed work
Higher tips
Extra WPR hours
Unexpected medical cost
Over-budget spending
Extra assistance
Lower-than-expected expenses
Debt reconciliation
```

This is necessary to evaluate later:

```
How closely did the actual payoff follow the original plan?
```

---

# 26. Add Weekly Plan Variance

This should become one of the central calculations.

For a completed week:

```
income_variance
=
actual_planning_earnings
-
expected_planning_earnings
```

Variable-spending variance:

```
spending_variance
=
weekly_budget
-
actual_variable_spending
```

Therefore:

```
under budget
=
positive variance

over budget
=
negative variance
```

Optional fixed-obligation variance:

```
fixed_variance
=
planned_fixed_obligations
-
actual_fixed_obligations
```

Then:

```
weekly_plan_variance
=
income_variance
+
spending_variance
+
fixed_variance
+
other_plan_adjustments
```

Debt payments themselves must not be included as spending variance.

Transfers must not be included.

---

# 27. Example Weekly Variance

Suppose:

```
Expected planning income      $576
Actual planning income        $540
Income variance               -$36

Weekly spending budget        $110
Actual variable spending       $92
Spending variance             +$18
```

Then:

```
weekly plan variance
=
-$36 + $18
=
-$18
```

Dashboard:

```
Weekly Plan Variance: -$18

Recovery required:
$18
```

---

# 28. Positive Variance Behavior

If:

```
weekly_plan_variance > 0
```

then the additional amount must not increase future spending caps.

Priority:

1. recover any prior negative variance;
    
2. increase next card-payment funding;
    
3. make an additional early debt payment when safe;
    
4. accelerate projected payoff.
    

Example:

```
+$35 weekly variance
```

must not result in:

```
Next weekly budget = $145
```

It should remain:

```
Next weekly budget = $110
```

---

# 29. Negative Variance Behavior

If:

```
weekly_plan_variance < 0
```

then create:

```
recovery_required
```

Example:

```
-$40
```

The system should attempt to preserve the original payoff timeline with the smallest reasonable change.

Potential recovery sources:

```
future Misc reductions
future optional Gas reduction
future optional Food reduction
extra WPR hours
above-minimum Thrive tips
additional Thrive shift
other additional income
future underspending
```

---

# 30. Adaptive Weekly Budget

Baseline:

```
$110
```

If cumulative unrecovered variance is positive or zero:

```
next weekly maximum = $110
```

Always.

If unrecovered variance is negative:

```
next weekly maximum
may be less than $110
```

subject to configured essential floors.

Do not increase a future budget above the baseline because previous weeks were under budget.

---

# 31. Recovery Should Be Spread When Appropriate

Do not automatically remove a large deficit entirely from the immediately following week.

Example:

```
Recovery required = $60
```

If three budget weeks remain before a meaningful payment milestone:

```
$60 / 3
=
$20/week
```

An initial recommendation could be:

```
Temporary adjusted weekly cap:
$90
```

rather than:

```
$50 for one week
```

provided this remains compatible with essential floors and the payoff milestone.

The algorithm should prefer the least disruptive path that preserves the target timeline.

---

# 32. Display Equivalent Additional Work Needed

When a deficit remains, translate it into actionable income equivalents.

For WPR:

```
planning value per extra hour
=
$9.60
```

Example:

```
Unrecovered deficit = $48
```

Equivalent WPR hours:

```
$48 / $9.60
=
5 hours
```

Dashboard may show:

```
Recovery needed: $48

Equivalent options:
• Reduce future optional spending by $48
• Work approximately 5 additional WPR hours
• Combination of spending reduction and extra income
```

Do not imply that additional work is mandatory.

---

# 33. Projected Payoff Date

Add a dynamic payoff forecast.

The forecast should start from:

```
current reconciled card balance
```

not solely from the original July debt estimate.

Then incorporate:

- expected future card spending;
    
- current weekly budget;
    
- adaptive budget reductions;
    
- payment milestones;
    
- actual recorded payments;
    
- expected employment income;
    
- income variance;
    
- expected assistance not yet received;
    
- assistance actually received;
    
- payoff surplus;
    
- APR/interest assumptions where implemented.
    

The projection must be labeled as an estimate.

Actual reconciled Capital One balances override modeled balances.

---

# 34. Debt Forecast Reconciliation

Maintain both:

```
Modeled Debt Balance
```

and:

```
Reconciled Actual Debt Balance
```

Calculate:

```
debt_reconciliation_difference
=
actual_card_balance
-
modeled_card_balance
```

If nonzero:

```
⚠ Debt model differs from Capital One by $X.
```

Do not silently hide the adjustment.

Record the reconciliation date and amount.

---

# 35. Add Account Reconciliation

Create:

```
account_reconciliations
```

Fields:

```
id
account_id
reconciliation_date
calculated_balance_cents
actual_balance_cents
difference_cents
note
created_at
```

For checking:

```
calculated balance
=
opening balance
+ account inflows
- account outflows
```

Then:

```
reconciliation difference
=
actual bank balance
-
calculated ledger balance
```

Example:

```
Ledger says:       $842.18
Bank says:         $816.42
Difference:        -$25.76
```

Dashboard:

```
🔴 $25.76 is not accounted for.
Review missing or incorrect transactions.
```

This is one of the primary mechanisms for finding forgotten transactions.

---

# 36. Reconciliation Must Not Auto-Create Fake Transactions

If an account differs by:

```
$25.76
```

do not automatically create:

```
Adjustment expense $25.76
```

The user should first investigate.

Allow an explicit reconciliation adjustment only after review.

Any adjustment must retain:

```
amount
date
account
reason
note
created_at
```

---

# 37. Add Clearing Status

The current receipt review `status` must not be reused for banking state.

Add a separate field:

```
clearing_status
```

Suggested values:

```
UNKNOWN
PENDING
POSTED
RECONCILED
```

This enables the weekly system to track purchases immediately from instant card notifications even before they post.

Pending spending must count against the weekly budget.

---

# 38. Pending Transaction Behavior

If a pending Capital One purchase is recorded:

```
$14.82
```

it should immediately reduce:

```
weekly_remaining
```

Do not wait for the transaction to post.

When it later posts:

- update the existing transaction;
    
- do not create a second expense.
    

---

# 39. Duplicate Detection for Manual/Pending Transactions

Do not prohibit legitimate identical transactions.

Instead provide a warning when a new transaction closely matches:

```
same account
same merchant
same date
same amount
similar time
```

Example:

```
⚠ Possible duplicate:
Costco — $42.19 — August 9
```

The user may:

```
Keep Both
Merge/Update Existing
Cancel
```

---

# 40. Add Transaction Editing With History

The ledger currently needs safe correction support.

Do not hard-delete financial history by default.

Implement:

```
ledger_entry_revisions
```

or an equivalent audit mechanism.

Each meaningful edit should preserve:

```
entry_id
revision_number
previous_values
changed_at
reason/note
```

Examples:

```
Changed category from Misc to Food
Changed pending to posted
Corrected merchant
Corrected receipt item
Corrected amount
Corrected date
```

---

# 41. Soft Deletion / Void

Allow an erroneous transaction to be:

```
VOIDED
```

rather than physically erased.

Preserve:

```
voided_at
void_reason
```

Voided transactions must not affect current calculations but should remain queryable for audit/history.

---

# 42. Recurring Obligations

Create:

```
recurring_obligations
```

Support:

```
Rent/utilities
Therapy
Psychiatry
Medication
Recurring card subscriptions
Other fixed expenses
```

Current planning assumptions include:

```
Rent/utilities: up to $950/month
Therapy: $30 every two weeks
Psychiatry: $30/month
Medication: $20/month
```

Do not assume exact payment dates unless configured.

---

# 43. Expected Transaction Detection

For each recurring obligation, allow:

```
expected date/window
expected amount
amount tolerance
account
category
merchant if applicable
```

If the expected window passes with no matching transaction:

```
⚠ Expected Therapy payment not found.
```

Do not automatically create the expense.

---

# 44. Canceled Subscription Watch

Support a watchlist for merchants or recurring obligations that should no longer appear.

For example:

```
Google Cloud
Peacock
```

If a matching charge appears after cancellation:

```
🔴 Canceled recurring charge detected.
```

The transaction must still remain logged.

The alert is additional metadata, not a reason to hide the charge.

---

# 45. Expected Income Detection

Allow expected pay/deposit rules.

Examples:

```
Thrive paycheck expected
WPR paycheck expected
Mom assistance expected
```

Expected but not yet received income must **never** count as cleared cash.

Display separately:

```
Expected
```

versus:

```
Received/Cleared
```

---

# 46. Remaining Assistance

The existing payoff plan expects additional one-time assistance.

Represent this as:

```
expected one-time income
```

with:

```
expected amount
received amount
remaining amount
expected date/window
source
plan allocation
```

If the plan says:

```
$1,500 expected
```

do not increase actual available cash until the deposit is recorded.

The Dashboard may show:

```
Expected assistance: $1,500
Received:             $0
Remaining:         $1,500
```

or the current actual values derived from the ledger.

---

# 47. Protected Emergency Cushion

Store:

```
protected_cushion_cents = $300
```

Track actual funded cushion.

Dashboard:

```
Emergency Cushion

Target      $300
Available   $300
Status      Protected
```

If cash drops below it:

```
🔴 Protected cushion shortfall: $X
```

Positive weekly variance should not automatically be added to spending merely because the cushion is already funded.

---

# 48. Replace Current "Available to Pay" With More Precise Metrics

Do not use the current cumulative-deposits-minus-rent-minus-card-payments formula as the main payment-safety number.

Also do not simply rename Expected Profit to Available to Pay.

Display separate metrics.

## Remaining Plan Target

```
monthly planned debt payment
-
actual debt payment
```

## Funded for Next Payment

Actual cash already designated and safe for the next milestone.

## Safe to Pay Now

A conservative liquid-cash calculation.

Conceptually:

```
eligible cleared liquid cash
- protected cushion
- required near-term obligations
- pending debit outflows
- required essential spending reserve
= safe to pay now
```

Do not include expected future income as cash already available.

---

# 49. Safe-to-Pay Guardrails

If the checking account is unreconciled beyond a configurable tolerance:

```
Safe to Pay Now
```

should display a warning.

Example:

```
⚠ Checking is unreconciled by $37.18.
Safe-to-pay figure may be unreliable.
```

Optionally reduce safe-to-pay by the unresolved negative discrepancy.

---

# 50. Dashboard Redesign

The Dashboard should prioritize decisions rather than monthly reporting.

Recommended order:

---

## 50.1 PAYOFF STATUS

Display:

```
Status:
ON TRACK / AHEAD / RECOVERY NEEDED / OFF TRACK / NEEDS RECONCILIATION

Target payoff date
Projected payoff date
Latest-safe payoff date

Current reconciled card debt
Modeled debt
Difference

Original payment-plan target
Payments completed
Remaining planned payment amount

Cumulative plan variance
```

---

## 50.2 NEXT PAYMENT

Display:

```
Next planned payment date
Planned amount
Amount already funded
Amount already paid
Funding gap
Days remaining
```

Example:

```
Next Payment
August 21

Target:        $326
Funded:        $290
Funding Gap:    $36
```

---

## 50.3 THIS WEEK

Display:

|Bucket|Baseline|Adjusted Cap|Spent|Remaining|
|---|---|---|---|---|
|Gas|$15|$X|$X|$X|
|Food|$75|$X|$X|$X|
|Misc|$20|$X|$X|$X|
|**Total**|**$110**|**$X**|**$X**|**$X**|

Also show:

```
Monday–Sunday date range
days remaining
pending purchases included
week completeness
```

---

# 51. Category Warning vs Total Warning

These are different conditions.

Example:

```
Gas cap:        $15
Gas spent:      $22
Gas variance:   -$7

Total cap:      $110
Total spent:     $95
Total remaining: $15
```

Dashboard should show:

```
⚠ Gas is $7 over category target
```

while also showing:

```
Overall week remains $15 under the total cap
```

Do not hide one because the other is positive.

---

# 52. Weekly Plan Variance Card

Display:

```
Income variance
Spending variance
Fixed-cost variance
Other adjustments
-----------------
Weekly Plan Variance
```

Example:

```
Income               -$28.80
Spending              +$17.25
Fixed                  $0.00
-----------------------------
Weekly variance       -$11.55
```

Then:

```
Recovery Required: $11.55
```

---

# 53. WORK AND INCOME STATUS

For Thrive:

```
Expected shifts
Completed shifts

Expected hours
Completed hours

Expected wages
Estimated/actual wages

Expected tips
Tips entered

Tip variance
```

For WPR:

```
Target hours: 15
Logged hours: X
Variance: X

Planning income effect:
+$X / -$X
```

---

# 54. Do Not Flag Flexible Weekly Work Too Early

If WPR only has a weekly 15-hour target and no exact daily work schedule has been configured, do not show:

```
MISSED WORK
```

on Monday merely because zero hours are logged.

Instead show:

```
WPR Progress
0 / 15 hours
15 remaining
```

A true weekly shortfall can be finalized when the week closes.

If specific scheduled work sessions are configured, missed-session alerts may occur earlier.

---

# 55. Thrive Missing Shift Detection

If recurring Thrive shift dates are configured:

```
scheduled shift
+
no completed session
```

should generate:

```
⚠ Expected Thrive shift has not been logged.
```

If no day-specific schedule has been configured, only compare weekly:

```
completed shifts / 4
```

---

# 56. Tip Deposit Status

Display:

```
Tips earned this week
Tips currently held as cash
Tips deposited into checking
```

Example:

```
Tips earned:              $144
Cash awaiting deposit:     $44
Transferred to checking:  $100
```

If cash tips remain undeposited:

```
⚠ $44 in tracked cash tips has not been deposited.
```

This is not necessarily an error.

It is an accounting reminder.

---

# 57. ACCOUNT RECONCILIATION

Dashboard table:

|   |   |   |   |   |
|---|---|---|---|---|
|Account|Ledger Balance|Last Actual Balance|Difference|Status|
|Checking|$X|$X|$X|✓ / ⚠|
|Cash Tips|$X|$X|$X|✓ / ⚠|
|Credit Card|$X|$X|$X|✓ / ⚠|

Highlight any unexplained difference.

---

# 58. NEEDS ATTENTION

Create one centralized alert section.

Possible alerts:

```
Missing Thrive shift
Missing WPR hours
Tips not entered
Tips below expected minimum
Expected paycheck missing
Expected assistance missing
Unreconciled checking
Unreconciled card debt
Payment milestone shortfall
Overdue card payment
Weekly budget exceeded
Budget bucket exceeded
Pending transaction stale
Possible duplicate transaction
Uncategorized expense
Unmapped budget category
Canceled subscription appeared
Expected recurring obligation missing
Cash tips not deposited
Protected cushion underfunded
Debt forecast past target
Debt forecast past latest-safe target
```

Rank alerts:

```
CRITICAL
WARNING
INFO
```

---

# 59. Current-Month Summary Should Still Exist

Do not remove the useful existing financial summaries.

Keep:

```
Income
Expenses
Net cash flow
Income by type
Income by source
Work income
Tip income
Spending by category
Merchant spending
```

But move them below the actionable payoff/budget controls.

---

# 60. Correct Cash Flow Semantics

Monthly summaries should distinguish:

```
Economic Expenses
Income
Transfers
Debt Payments
```

For example:

```
Income              $1,200
Economic spending     $450
Debt payments         $500
Transfers              $75
```

Do not report:

```
Expenses = $950
```

simply because $500 was transferred to the credit card.

---

# 61. Recent Transactions

Add a Dashboard section or command showing recent transactions.

Columns may include:

```
Date
Merchant/Source
Account
Type
Category
Budget Bucket
Amount
Pending/Posted
```

Allow filtering:

```
All
Expenses
Income
Transfers
Pending
This Week
This Month
```

---

# 62. Financial Analytics Must Be Built From Raw Data

All long-term analysis should query detailed SQLite records.

Do not precompute one permanent number like:

```
Average Tips = $X
```

and discard the underlying shifts.

Derived summaries may be cached, but raw records remain authoritative.

---

# 63. Spending Analytics

Support future queries including:

```
Spending by category
Spending by budget bucket
Spending by merchant
Spending by receipt item
Spending by weekday
Spending by week
Spending by month
Spending by season
Average transaction size
Largest purchases
Recurring merchants
Price trends
Food vs restaurant spending
Gas spending per week
Misc spending per week
Percentage of weeks over budget
Average weekly budget surplus
Average weekly budget deficit
```

---

# 64. Item-Level Spending Optimization

Normalized receipt items should allow queries such as:

```
Top 25 items by total dollars spent
```

```
Most frequently purchased items
```

```
Average price for the same normalized item
```

```
Merchant with lowest observed price for an item
```

```
Price change over time
```

```
Items consuming the largest share of Food budget
```

The plugin should preserve original item descriptions even if an additional normalized description is generated.

---

# 65. Merchant Analytics

Support:

```
total dollars spent per merchant
transaction count per merchant
average transaction value
budget bucket mix
weekly/monthly trends
```

Rename the current concept if necessary so that:

```
Most-used Merchants
```

does not imply transaction count when actually ranking by dollars.

Possible separate metrics:

```
Highest Spend Merchants
Most Frequent Merchants
```

---

# 66. Tip Analytics Dashboard

Optional dedicated section:

```
TIP ANALYTICS
```

Display:

```
This week tips
Expected minimum
Variance

Average tips/shift
Average tips/hour

Best weekday
Lowest weekday

4-week rolling average
Monthly average
```

Do not make strong seasonal conclusions until enough historical data exists.

If insufficient data:

```
Not enough history for meaningful seasonal comparison.
```

---

# 67. Work Analytics

Support:

```
hours by source
income by source
gross earnings/hour
tips/hour
combined effective earnings/hour
weekly hour variance
monthly hour variance
extra WPR income
missed-work impact
```

This makes it possible to evaluate which source provides the best financial return.

---

# 68. Payoff Analytics

Support:

```
original target date
current projected target date
days ahead/behind plan
original planned payments
actual payments
cumulative income variance
cumulative spending variance
extra payments caused by underspending
payment reductions caused by shortfalls
estimated interest avoided through early payment
```

Any interest savings figure must be labeled estimated unless based on actual issuer statement data.

---

# 69. Plan Variance History

Persist enough information to show:

|   |   |   |   |   |   |
|---|---|---|---|---|---|
|Week|Income Var.|Spending Var.|Other Var.|Total|Running|

This makes it possible to answer:

```
Why did the payoff projection change?
```

For example:

```
Week 1:
-$28.80 missed WPR hours
+$19.20 lower spending
= -$9.60

Week 2:
+$38.40 extra WPR
+$14.50 lower spending
= +$52.90
```

---

# 70. Do Not Double-Count Variance

If a positive variance is explicitly allocated to an extra debt payment, record that allocation.

Likewise, if a negative variance is absorbed by revising a future payment, record it.

Create an allocation/history mechanism so the same surplus or deficit cannot be applied twice.

Suggested:

```
plan_variance_allocations
```

Fields:

```
id
variance_period_id
amount_cents
allocation_type
payment_milestone_id
note
created_at
```

Types:

```
RECOVERY
EXTRA_DEBT_PAYMENT
MILESTONE_ADJUSTMENT
OTHER
```

---

# 71. Weekly Close/Reconciliation

Add a command:

```
Finance: Reconcile week
```

Suggested Sunday workflow:

1. Review Monday–Sunday date range.
    
2. Review all pending and posted purchases.
    
3. Confirm all transactions are logged.
    
4. Resolve duplicate warnings.
    
5. Resolve uncategorized expenses.
    
6. Resolve unmapped budget categories.
    
7. Confirm Thrive shifts.
    
8. Confirm WPR hours.
    
9. Confirm Thrive tip amounts.
    
10. Confirm cash tips held/deposited.
    
11. Calculate final weekly spending.
    
12. Calculate final income variance.
    
13. Calculate weekly plan variance.
    
14. Carry negative unrecovered variance forward.
    
15. Allocate positive variance toward payoff.
    
16. Generate recommended next-week cap.
    
17. Update payoff projection.
    
18. Save week as reconciled.
    

Do not prevent later corrections.

If a reconciled week changes afterward, mark its calculations as needing recalculation.

---

# 72. Midweek Review

Add optional command:

```
Finance: Review current week
```

Show:

```
Spending so far
Remaining budget
Work completed
Work remaining
Tips earned
Pending transactions
Current plan variance estimate
Alerts
```

This replaces the manual Wednesday review concept with live data.

---

# 73. Dashboard Status Logic

Possible overall statuses:

## ON TRACK

Projected payoff:

```
<= 2026-10-30
```

and no serious reconciliation issue.

## AHEAD

Projected payoff materially earlier than the target.

## RECOVERY NEEDED

Projection is later than the target but within the latest-safe date and recoverable.

## OFF TRACK

Projection exceeds:

```
2026-11-13
```

or required recovery is not currently feasible.

## NEEDS RECONCILIATION

Financial records differ materially from actual account balances, making the projection unreliable.

Reconciliation status may supersede other statuses.

---

# 74. Configuration UI

Add or expand commands:

```
Finance: Configure payoff plan
Finance: Configure weekly budget
Finance: Configure income expectations
Finance: Configure recurring obligations
Finance: Configure accounts
Finance: Configure work schedule
Finance: Manage budget mappings
```

Existing iPhone-writer restrictions remain.

Mac remains read-only unless intentionally changed in a separate future project.

---

# 75. Logging Commands

Recommended commands:

```
Finance: Scan receipt
Finance: Log manual transaction
Finance: Log deposit
Finance: Log work deposit
Finance: Log work session
Finance: Log Thrive shift
Finance: Log tip earnings
Finance: Transfer money
Finance: Pay credit card
Finance: Reconcile account
Finance: Reconcile credit card
Finance: Reconcile week
Finance: Open dashboard
```

The existing quick deposit commands should remain available where compatible.

---

# 76. Thrive Quick Shift Entry

A streamlined Thrive form should make daily tracking easy.

Suggested fields:

```
Date
Hours worked
Shift start/end optional
Tips earned
Notes optional
```

Defaults:

```
Hours:
7.5
```

Do not default tips to `$30`.

Leave tips blank until confirmed.

This allows the system to detect:

```
missing tips
```

instead of silently assuming minimum tips were earned.

---

# 77. WPR Quick Work Entry

Suggested fields:

```
Date
Hours worked
Notes
```

Allow multiple entries per week.

Weekly total is derived.

Example:

```
Monday      3.0
Wednesday   4.5
Friday      5.0
Sunday      3.0
-------------
Total      15.5
```

Do not require one single 15-hour record.

---

# 78. Preserve Source Granularity

Keep income source and income type distinct.

Examples:

```
Thrive — Work
Thrive — Tips
WPR — Work
Mom Help — Gift
```

Do not collapse all work income into:

```
Work
```

at storage time.

Grouping happens in queries.

---

# 79. Seasonal Metadata Should Mostly Be Derived

Do not require users to manually enter:

```
season = summer
weekday = Friday
month = August
```

Derive these from:

```
work_date
```

Queries can calculate:

```
weekday
week number
month
quarter
year
season
```

Store only when necessary for performance or stable reporting.

---

# 80. Schema Migration Is Required

The current database already contains financial history.

Do not implement this upgrade by requiring deletion of `finances.sqlite`.

Introduce an explicit schema migration from the current schema version.

Before migration:

1. verify SQLite integrity;
    
2. create a recoverable backup/candidate;
    
3. migrate in a transaction;
    
4. run foreign-key checks;
    
5. run integrity checks;
    
6. verify exported bytes;
    
7. only then replace the authoritative database.
    

Maintain compatibility with the existing `.next` verified-write strategy.

---

# 81. Migration Must Preserve Existing Records

Verify before and after migration:

```
ledger entry count
expense total
income total
credit-card payment total
receipt count
receipt item count
deposit count
source count
category count
```

Financial totals must not change because of schema migration alone.

Any intentional semantic conversion of historical card-payment records must have dedicated tests.

---

# 82. Preserve Privacy Behavior

Continue:

```
local OCR
no permanent receipt photographs
no cloud OCR
no external financial endpoint
no automatic bank synchronization
```

The new analytics system should operate from local SQLite data.

---

# 83. Preserve Single-Writer Safety

Continue:

```
iPhone = writer
Mac = read-only reader
```

unless changed under a separate explicitly designed synchronization project.

Do not weaken database-write safety while implementing budget features.

---

# 84. Dashboard Generation

Continue to generate:

```
Finance Dashboard.md
```

from a strongly typed summary object.

Do not construct calculations directly in the Markdown renderer.

Recommended architecture:

```
SQLite
 ->
domain/query services
 ->
BudgetSummary
IncomePlanSummary
AccountSummary
DebtPayoffSummary
AlertSummary
AnalyticsSummary
 ->
DashboardSummary
 ->
Markdown renderer
```

---

# 85. Suggested Source-Code Additions

Potential modules:

```
src/accounts/
  account-service.ts
  reconciliation-service.ts
  transfer-service.ts

src/budget/
  budget-service.ts
  budget-period.ts
  budget-mapping-service.ts
  recovery-service.ts

src/work/
  work-session-service.ts
  income-expectation-service.ts
  tip-service.ts

src/payoff/
  payoff-plan-service.ts
  milestone-service.ts
  forecast-service.ts
  plan-variance-service.ts

src/obligations/
  recurring-obligation-service.ts
  expected-transaction-service.ts

src/analytics/
  spending-analytics-service.ts
  tip-analytics-service.ts
  work-analytics-service.ts

src/alerts/
  finance-alert-service.ts
```

Use the existing project conventions where they differ.

---

# 86. Existing Areas Likely Requiring Modification

Likely existing files/modules:

```
src/database/schema.ts
src/database/views.ts
src/database/database.ts
src/database/store.ts

src/dashboard/dashboard-service.ts
src/dashboard/finance-plan-service.ts
src/dashboard/dashboard-file.ts

src/deposit/
src/expense/
src/sources/

src/ui/
src/main.ts
src/commands.ts

tests/unit/
tests/integration/
```

Do not restructure unrelated OCR functionality unnecessarily.

---

# 87. New SQL Views

Useful views may include:

```
account_ledger
economic_expenses
account_transfers
weekly_variable_spending
weekly_budget_status
work_session_summary
weekly_income_expectation
weekly_income_variance
tip_shift_analytics
weekly_plan_variance
payment_milestone_status
account_reconciliation_status
receipt_item_analytics
```

Views should derive state rather than duplicate raw transactions.

---

# 88. Queryability Is a Core Product Requirement

The database should make direct SQL queries possible.

Examples:

```
-- Food spending by week
SELECT ...
```

```
-- Average tips by weekday
SELECT ...
```

```
-- Average Thrive tips per hour
SELECT ...
```

```
-- Top merchants by total spending
SELECT ...
```

```
-- Most expensive grocery items
SELECT ...
```

```
-- WPR hours compared with 15-hour target
SELECT ...
```

The exact SQL can be added as the implementation stabilizes.

The schema should not make these queries unnecessarily difficult.

---

# 89. Important Analytics Principle

Preserve:

```
raw event
```

and derive:

```
summary
```

Never preserve only:

```
summary
```

when the underlying event data can reasonably be retained.

Examples:

Keep every:

```
receipt
receipt item
work session
tip event
deposit
expense
transfer
payment
reconciliation
```

Then calculate:

```
weekly total
monthly total
average
trend
variance
forecast
```

from those records.

---

# 90. Required Alerts

At minimum implement checks for:

### Spending

```
Weekly total exceeded
Gas target exceeded
Food target exceeded
Misc target exceeded
Uncategorized expense
Unmapped category
```

### Work

```
Expected Thrive shift missing
Weekly Thrive hours low
Weekly WPR hours below target
```

### Tips

```
Tip amount missing for completed Thrive shift
Tips below $30 minimum
Cash tips awaiting deposit
```

### Income

```
Expected paycheck missing
Expected one-time assistance missing after configured window
```

### Debt

```
Payment milestone underfunded
Payment milestone overdue
Debt reconciliation mismatch
Payoff projected beyond October 30
Payoff projected beyond November 13
```

### Reconciliation

```
Checking mismatch
Cash mismatch
Credit-card mismatch
Stale pending transaction
Possible duplicate
```

### Recurring charges

```
Expected obligation missing
Unexpected recurring charge
Canceled subscription reappeared
```

---

# 91. Alert Design Must Avoid False Precision

Do not generate:

```
You missed 3 WPR hours
```

before a flexible work week is complete unless a scheduled work session was explicitly missed.

Instead use:

```
12 / 15 WPR hours logged
3 hours remaining this week
```

Then after the week closes:

```
WPR shortfall: 3 hours
Plan impact: -$28.80
```

---

# 92. Preserve Exact Cents

Continue storing financial values as integer cents.

Never use binary floating point for stored currency.

Percent calculations may use appropriate numerical handling but final money allocations must round deterministically to cents.

---

# 93. Rounding Rules

Document exact rounding behavior.

Example:

```
planning_value =
round_to_cent(gross × 0.80)
```

For WPR:

```
$12.00 × 0.80
=
$9.60 exactly
```

For other rates where fractions of a cent occur:

use one consistent deterministic rule.

Recommended:

```
round half away from zero
```

or the existing money utility's established behavior.

Do not allow different services to round the same calculation differently.

---

# 94. Date Rules

Use local calendar dates rather than UTC dates for:

```
budget week
work date
payoff milestones
recurring obligations
transaction date
```

Budget weeks must remain stable across timezone serialization.

---

# 95. Dashboard Example Structure

Generated report should roughly follow:

```
# Finance Dashboard

## Payoff Status

Status: ON TRACK
Target payoff: 2026-10-30
Projected payoff: ...
Latest-safe payoff: 2026-11-13

Current card debt: ...
Modeled card debt: ...
Plan variance: ...

## Next Payment

Date: ...
Target: ...
Funded: ...
Paid: ...
Gap: ...

## This Week

August X–X

| Bucket | Baseline | Adjusted | Spent | Remaining |
...

## Weekly Plan Variance

| Component | Amount |
...

## Work & Income

### Thrive
...

### Wolf Pack Radio
...

### Tips
...

## Accounts & Reconciliation

...

## Needs Attention

...

## Debt Payoff Schedule

...

## Monthly Cash Flow

...

## Spending

...

## Income

...

## Tip Analytics

...

## Recent Transactions

...
```

---

# 96. Current Dashboard Data Should Remain Available

Do not remove the existing ability to query/display:

```
Income Type
Income by Source
Work Income
Tip Income
Spending
Merchant totals
Expected rent
Credit debt
```

Refactor calculations only where accounting semantics require it.

---

# 97. Testing Requirements — Migration

Add integration tests verifying:

```
v1 database -> new schema migration
```

with:

- income;
    
- debit expense;
    
- credit expense;
    
- credit-card payment;
    
- itemized receipt;
    
- non-itemized purchase;
    
- Work deposit;
    
- Tip deposit;
    
- source;
    
- category;
    
- monthly plan.
    

Verify monetary totals and historical records remain intact.

---

# 98. Testing Requirements — Weekly Budget

Test:

```
Monday boundary
Sunday boundary
month boundary
year boundary
partial first week
pending transaction included
posted transaction included once
voided transaction excluded
transfer excluded
fixed expense excluded
```

Test category mappings.

---

# 99. Testing Requirements — No Positive Rollover

Given:

```
Week 1 budget = $110
Week 1 spending = $80
```

verify:

```
Week 2 baseline budget = $110
```

not:

```
$140
```

Verify:

```
+$30
```

becomes positive plan variance.

---

# 100. Testing Requirements — Overspending

Given:

```
Budget = $110
Spending = $135
```

verify:

```
spending variance = -$25
```

and recovery is required.

---

# 101. Testing Requirements — WPR Variance

Given:

```
target = 15 hours
actual = 12 hours
```

verify:

```
hour variance = -3
planning variance = -$28.80
```

Given:

```
actual = 18 hours
```

verify:

```
planning variance = +$28.80
```

---

# 102. Testing Requirements — Thrive Shift

Given one missed standard shift:

```
7.5 × $14 = $105 wages
+$30 expected tips
=$135 gross
```

verify planning impact:

```
$135 × 0.80
=
$108
```

---

# 103. Testing Requirements — Tips

Given:

```
expected = $30
actual = $50
```

verify:

```
gross variance = +$20
planning variance = +$16
```

Given:

```
tips = NULL
```

verify:

```
missing-tip alert
```

not:

```
-$24 planning variance
```

until the amount is confirmed.

---

# 104. Testing Requirements — Cash Tip Deposit

Given:

```
$50 tips earned
```

and later:

```
$50 Cash -> Checking transfer
```

verify total income remains:

```
$50
```

not:

```
$100
```

---

# 105. Testing Requirements — Credit Card Payment

Given:

```
$75 groceries purchased on card
$75 checking -> credit-card payment
```

verify:

```
Economic expenses = $75
Debt payment = $75
Checking decreases by $75
Credit debt decreases by $75
```

Do not produce:

```
Economic expenses = $150
```

---

# 106. Testing Requirements — Reconciliation

Given:

```
calculated checking = $500
actual checking = $480
```

verify:

```
difference = -$20
```

and alert.

Do not silently adjust the ledger.

---

# 107. Testing Requirements — Milestones

Given:

```
milestone target = $670
payments = $542.25
```

verify:

```
shortfall = $127.75
```

Use exact cents.

---

# 108. Testing Requirements — Receipt Preservation

Before and after migration verify:

```
receipt total
merchant
date
items
item totals
tax
category
payment method
```

remain unchanged.

New itemized receipts must write both the authoritative new normalized item representation and any required compatibility representation.

---

# 109. Testing Requirements — Dashboard Math

Every displayed financial number should have a unit/integration test covering its exact formula.

Avoid calculations that exist only inside string rendering.

---

# 110. Manual Device Testing

Maintain physical iPhone tests for:

```
receipt scan
receipt review
manual expense
work-session entry
tip entry
transfer
account reconciliation
weekly reconciliation
dashboard refresh
keyboard behavior
iCloud synchronization
Mac read-only display
```

---

# 111. Implementation Order

Implement in this order to avoid building Dashboard logic on incorrect accounting semantics.

## Phase 1 — Database Migration and Accounting Semantics

1. Add schema migration support.
    
2. Add Accounts.
    
3. Add opening balances.
    
4. Add Expense / Income / Transfer semantics.
    
5. Convert future credit-card payments to transfers.
    
6. Add transaction clearing status.
    
7. Add edit/revision/void support.
    
8. Verify no existing transaction data is lost.
    

---

## Phase 2 — Receipt Data Preservation and Analytics

1. Add normalized `receipt_items`.
    
2. Backfill existing receipt items without guessing missing information.
    
3. Preserve quantities on future receipts.
    
4. Add item analytics views.
    
5. Confirm current OCR privacy behavior remains unchanged.
    

---

## Phase 3 — Weekly Budget

1. Add budget periods.
    
2. Set Monday–Sunday rule.
    
3. Add Gas/Food/Misc buckets.
    
4. Add category mappings.
    
5. Implement $110 baseline.
    
6. Implement no positive rollover.
    
7. Implement pending spending.
    
8. Implement partial August 3–9 handling.
    
9. Add weekly Dashboard section.
    

---

## Phase 4 — Work and Tip Tracking

1. Add work sessions.
    
2. Add effective-dated income expectations.
    
3. Add Thrive quick shift form.
    
4. Add WPR hours form.
    
5. Add tips earned.
    
6. Add cash-tip account behavior.
    
7. Add Cash -> Checking tip transfer.
    
8. Add income variance.
    
9. Add tip analytics.
    

---

## Phase 5 — Payoff Plan

1. Add active payoff-plan configuration.
    
2. Configure August 7 start.
    
3. Configure October 30 target.
    
4. Configure November 13 latest-safe target.
    
5. Configure $300 protected cushion.
    
6. Add payment milestones.
    
7. Require current debt reconciliation.
    
8. Add dynamic payoff projection.
    

---

## Phase 6 — Plan Variance and Adaptive Recovery

1. Add weekly income variance.
    
2. Add weekly spending variance.
    
3. Add fixed-obligation variance.
    
4. Add total Plan Variance.
    
5. Add unrecovered deficit.
    
6. Add surplus allocation.
    
7. Prevent positive budget rollover.
    
8. Add adaptive future cap reduction.
    
9. Add configurable budget floors.
    
10. Add WPR-equivalent recovery calculations.
    
11. Update payoff projection from variance.
    

---

## Phase 7 — Reconciliation

1. Add account reconciliation.
    
2. Add checking reconciliation.
    
3. Add cash-tip reconciliation.
    
4. Add debt reconciliation.
    
5. Add unexplained-money alerts.
    
6. Add stale pending checks.
    

---

## Phase 8 — Expected Transactions and Alerts

1. Add recurring obligations.
    
2. Add expected income.
    
3. Add expected payment checks.
    
4. Add canceled-subscription watchlist.
    
5. Add missing work alerts.
    
6. Add low/missing tip alerts.
    
7. Add payment milestone alerts.
    
8. Add reconciliation alerts.
    
9. Add one centralized Needs Attention section.
    

---

## Phase 9 — Dashboard Redesign

Order Dashboard as:

```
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
```

---

## Phase 10 — Long-Term Analytics

Add query services/views for:

```
receipt item analysis
merchant analysis
category analysis
weekly spending
monthly spending
tip weekday analysis
tip seasonal analysis
tips/hour
hours/source
income/hour
budget adherence
payoff variance
```

Keep all analytics derived from detailed records.

---

# 112. Final Product Requirement

After implementation, opening `Finance Dashboard.md` should answer:

```
Where did every dollar come from?

Where did every dollar go?

How much may I still spend this week?

Did I work enough this week?

Did I earn the tips expected by the payoff plan?

Am I ahead or behind the income plan?

Am I ahead or behind the spending plan?

How much variance needs to be recovered?

What is my next credit-card payment?

How much of that payment is funded?

Is my $300 cushion protected?

Does SQLite reconcile with my actual checking account?

Does SQLite reconcile with my actual credit-card balance?

Are there missing transactions?

Are there missing shifts, tips, deposits, or obligations?

Am I still on track for October 30?

If not, what is the smallest practical change needed to get back on track?
```

At the same time, the database must preserve enough detailed history to later answer:

```
What merchants cost me the most?

What individual items cost me the most?

Where could grocery spending be optimized?

How much have specific items changed in price?

What days produce the highest Thrive tips?

What season produces the highest tips?

What is my average tip amount per Thrive shift?

What is my average tip amount per hour?

How often do I make less than $30 in tips?

How much did extra WPR work improve the payoff?

How often did I exceed the weekly Food budget?

How much did underspending accelerate the debt payoff?

Which expenses caused the largest payoff delays?

How closely did actual financial behavior follow the original payoff plan?
```

The implementation must therefore optimize for both:

```
DAY-TO-DAY FINANCIAL CONTROL
```

and:

```
LONG-TERM FINANCIAL ANALYSIS
```

Neither should come at the expense of the other.

The central architecture should remain:

```
Detailed Financial Events
        ↓
Authoritative SQLite Ledger
        ↓
Derived Budget / Income / Account / Payoff State
        ↓
Alerts + Forecasts + Analytics
        ↓
Finance Dashboard.md
```

Do not reverse this relationship.

The Dashboard reports the ledger.

The Dashboard does not become the ledger.