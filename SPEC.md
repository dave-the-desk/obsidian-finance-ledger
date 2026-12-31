> **Historical artifact:** Preserved from `PROJECTS/zMISC/obsidian-finance-ledger/` when published as `obsidian-finance-ledger`. Original requirements, dates, defaults and verification claims describe that development snapshot; they are not new publication-time or device-test results. See [project origin](docs/project-origin.md).

## Receipts, Purchases, Work Income, Tip Income, and Deposits

The purpose of this system is to create a compact, private financial ledger inside an iCloud-synchronized Obsidian vault.

The system should allow me to:

- Take a picture of a receipt on my iPhone.
    
- Automatically extract all useful information from the receipt.
    
- Permanently discard the photograph.
    
- Store only the structured financial information.
    
- Log money coming into my accounts as deposits.
    
- Explicitly distinguish between:
    
    - normal work/paycheck income;
        
    - tip income;
        
    - other types of deposits.
        
- Record exactly where income came from.
    
- Allow arbitrary workplaces or income sources such as:
    
    - Thrive
        
    - WPR
        
    - ATLAS
        
    - any future employer
        
    - freelance clients
        
    - side jobs
        
    - reimbursements
        
    - other income sources.
        
- Query expenses and income together.
    
- Calculate:
    
    - total spending;
        
    - total income;
        
    - work income;
        
    - tip income;
        
    - income from each workplace;
        
    - net cash flow;
        
    - spending by merchant;
        
    - spending by category;
        
    - income by month;
        
    - income by workplace;
        
    - tips by workplace;
        
    - and eventually more advanced financial statistics.
        
- Access the synchronized ledger from both:
    
    - Obsidian on my iPhone;
        
    - Obsidian on my MacBook.
        

The system should remain extremely storage-efficient.

Receipt photographs should **never be permanently stored**.

---

# 1. Overall Architecture

The plugin should no longer be thought of as simply a "Receipt Ledger."

It should be a small personal finance system with two primary ways for money to enter the ledger:

```
                         FINANCE LEDGER
                               │
                 ┌─────────────┴─────────────┐
                 │                           │
                 ▼                           ▼
              EXPENSE                      INCOME
                 │                           │
                 │                   ┌───────┼────────┐
                 │                   │       │        │
                 ▼                   ▼       ▼        ▼
           Receipt Scan          Work Pay   Tips    Other
```

A purchase and a paycheck are therefore both financial ledger entries.

They simply represent opposite directions of money:

```
Expense
Money leaves me

Deposit
Money comes to me
```

The database should make this distinction explicit instead of attempting to infer it from positive and negative numbers.

---

# 2. High-Level Device Architecture

The primary architecture remains:

```
iPhone
  │
  ├── Scan receipt
  │       ↓
  │   temporary image
  │       ↓
  │   image preprocessing
  │       ↓
  │   local OCR
  │       ↓
  │   receipt parser
  │       ↓
  │   expense entry
  │
  │
  ├── Log deposit
  │       ↓
  │   choose deposit type
  │       ↓
  │   Work / Tip / Other
  │       ↓
  │   choose income source
  │       ↓
  │   Thrive / WPR / ATLAS / etc.
  │       ↓
  │   income entry
  │
  └─────────────────────┐
                        ▼
                 finances.sqlite
                        │
                        ▼
                  iCloud Obsidian
                        │
                 ┌──────┴──────┐
                 ▼             ▼
              iPhone          Mac
              queries        queries
```

Receipt images never enter the synchronized portion of this architecture.

Only structured financial data reaches the SQLite database.

---

# 3. Vault Location

On the MacBook, the Obsidian iCloud storage is located beneath:

```
/Users/davidriede/Library/Mobile Documents/iCloud~md~obsidian/Documents/
```

The relevant iPhone vault is:

```
iCloud~md~obsidian/Documents/Finances/
```

The Finance vault should remain dedicated to this system.

The persistent data layout should be approximately:

```
Finances/
│
├── finances.sqlite
│
├── Finance Dashboard.md
│
└── .obsidian/
    └── plugins/
        └── finance-ledger/
```

There should **not** be:

```
Receipts/
receipt-001.jpg
receipt-002.jpg
receipt-003.jpg
...
```

There should also not be one Markdown file per transaction.

The SQLite database should contain the actual financial data.

---

# 4. Rename the Plugin

Instead of calling the plugin something narrowly focused like:

```
Receipt Ledger
```

I would call it something such as:

```
Finance Ledger
```

or:

```
Personal Finance Ledger
```

The internal package could be:

```
obsidian-finance-ledger
```

The plugin should expose several commands.

For example:

```
Finance: Scan receipt
Finance: Log deposit
Finance: Log work deposit
Finance: Log tip deposit
Finance: Open dashboard
Finance: Review uncertain transactions
Finance: Manage income sources
```

The two commands I would expect to use most often are:

```
📷 Scan receipt
💵 Log deposit
```

---

# 5. Two Separate Capture Pipelines

The application should treat receipt expenses and deposits differently because they originate from fundamentally different data.

## Receipt

A receipt contains most of the information automatically.

Therefore:

```
Take photo
    ↓
Everything else automatic
```

## Deposit

There generally is no physical object from which the plugin can automatically know:

- how much I received;
    
- whether it was work or tips;
    
- who paid me.
    

Therefore logging a deposit requires a very small structured form.

The design goal should be:

```
Enter amount
Choose type
Choose source
Save
```

with everything else defaulted automatically.

---

# 6. Receipt Workflow

The receipt workflow should remain almost completely automatic:

```
Open Obsidian
    ↓
Tap "Scan receipt"
    ↓
iPhone camera opens
    ↓
Take picture
    ↓
YOU ARE DONE
    ↓
[everything below happens automatically]
    ↓
image exists temporarily
    ↓
preprocess image
    ↓
local OCR
    ↓
receipt parser
    ↓
validate receipt
    ↓
construct EXPENSE ledger entry
    ↓
write SQLite transaction
    ↓
discard OCR image data
    ↓
✓ Receipt saved
```

The normal path should contain no:

- Save button;
    
- review screen;
    
- attachment creation;
    
- AI API;
    
- server upload;
    
- cloud OCR;
    
- permanent image storage.
    

---

# 7. Deposit Workflow

A new deposit workflow should be added.

The basic version should be:

```
Open Obsidian
    ↓
Tap "Log deposit"
    ↓
Amount
    ↓
Deposit type
    ↓
Income source
    ↓
Save
    ↓
SQLite transaction
    ↓
✓ Deposit saved
```

The form could look like:

```
Log Deposit

Amount
$ 184.32

Type
○ Work
○ Tips
○ Other

Source
Thrive ▼

Date
Today

[Save]
```

This should be intentionally small.

---

# 8. Deposit Types

Internally, the database should distinguish income types using a compact enumeration.

For example:

```
0 = none/not income
1 = work
2 = tip
3 = reimbursement
4 = freelance
5 = gift
6 = refund
7 = other
```

The important distinction for normal use is:

```
WORK
TIP
```

This means these entries are fundamentally different:

```
2026-08-08
Thrive
WORK
$450.00
```

and:

```
2026-08-08
Thrive
TIP
$84.00
```

even though they came from the same workplace.

This becomes extremely useful for later analysis.

For example:

```
How much did Thrive pay me in wages?
```

versus:

```
How much did I make in tips at Thrive?
```

---

# 9. Income Source Is Separate From Income Type

This distinction is important.

These are **income types**:

```
Work
Tip
Freelance
Reimbursement
Other
```

These are **income sources**:

```
Thrive
WPR
ATLAS
Employer X
Freelance Client Y
Person Z
```

They should not be combined.

For example:

```
Income type: TIP
Source: Thrive
```

and:

```
Income type: WORK
Source: Thrive
```

use the same source but different income types.

Similarly:

```
Income type: WORK
Source: WPR
```

and:

```
Income type: WORK
Source: ATLAS
```

use the same income type but different sources.

---

# 10. Do Not Hard-Code Thrive, WPR, or ATLAS Into the Database

The schema should never contain something like:

```
is_thrive
is_wpr
is_atlas
```

and the code should not contain an enum such as:

```
type Workplace =
    "Thrive" |
    "WPR" |
    "ATLAS";
```

That would require changing the plugin every time a workplace changes.

Instead, workplaces should be database records.

For example:

```
income_sources

1 | Thrive
2 | WPR
3 | ATLAS
4 | Example Freelance Client
```

If I later begin working somewhere called:

```
Acme Studios
```

I simply create:

```
5 | Acme Studios
```

No database migration is required.

No plugin update is required.

---

# 11. Income Source Picker

When entering a deposit, the source field should be searchable.

For example:

```
Source

[ Thr________________ ]

Thrive
```

Or:

```
Source

[ AT_________________ ]

ATLAS
```

If the workplace does not exist:

```
Source

[ New Workplace ]

+ Add "New Workplace"
```

Selecting that option creates the source automatically.

The next time I log income, it appears in the normal list.

---

# 12. Recent and Favorite Income Sources

Because I will probably use only a few workplaces at any particular time, the plugin should prioritize recently used sources.

For example:

```
Source

Recent
──────
Thrive
WPR
ATLAS

All Sources
───────────
Example Client
Old Employer
Other
```

Optionally, sources can have:

```
favorite = true
```

This allows favorite workplaces to remain at the top.

---

# 13. Specialized Quick Deposit Commands

In addition to:

```
Log deposit
```

the plugin should expose:

```
Log work deposit
Log tip deposit
```

Selecting:

```
Log work deposit
```

automatically sets:

```
income_type = WORK
```

so the form only requires:

```
Amount
Source
```

Similarly:

```
Log tip deposit
```

automatically sets:

```
income_type = TIP
```

This removes another tap.

---

# 14. Optional Workplace Quick Actions

For frequently used workplaces, the plugin can eventually dynamically create quick actions such as:

```
Log Thrive tips
Log Thrive work pay

Log WPR work pay

Log ATLAS work pay
```

These would automatically populate both:

```
income_type
```

and:

```
source
```

Then logging something such as Thrive tips becomes:

```
Log Thrive tips
    ↓
$82.43
    ↓
Save
```

This should be an optimization rather than the underlying data model.

The underlying database should remain generic.

---

# 15. Source Management

The plugin should have a small settings page:

```
Finance Ledger
    ↓
Income Sources
```

Example:

```
Income Sources

★ Thrive
★ WPR
★ ATLAS

Old Employer
Freelance Client

[ + Add source ]
```

Each source could contain:

```
Name
Source type
Favorite
Active
Notes
```

For example:

```
Name:
Thrive

Source Type:
Workplace

Favorite:
Yes

Active:
Yes
```

An old workplace should not need to be deleted.

Instead:

```
active = false
```

It remains attached to historical records but stops appearing prominently when creating new entries.

---

# 16. Generic Source Types

To avoid assuming that every deposit comes from a traditional employer, each source can optionally have a source category.

For example:

```
1 = workplace
2 = freelance client
3 = person
4 = business
5 = platform
6 = government
7 = other
```

Example:

```
Thrive
source_type = workplace

WPR
source_type = workplace

ATLAS
source_type = workplace

Uber
source_type = platform

John Smith
source_type = person
```

This is separate from the deposit's income type.

---

# 17. Unified Ledger Model

Instead of having one database for receipts and another for deposits, everything should enter one logical ledger.

For example:

```
ID   Date        Direction   Type     Source/Merchant     Amount
────────────────────────────────────────────────────────────────
1    2026-08-01  Expense     Purchase Safeway            42.82
2    2026-08-02  Income      Work     WPR               350.00
3    2026-08-03  Income      Tip      Thrive             86.00
4    2026-08-04  Expense     Purchase Chevron            51.22
5    2026-08-05  Income      Work     ATLAS             725.00
```

This allows a single query to calculate:

```
Income  - Expenses = Net
```

---

# 18. Do Not Store Financial Values as Floating-Point Numbers

Every monetary value should continue to use integer cents.

For example:

```
$450.00
```

becomes:

```
45000
```

and:

```
$84.27
```

becomes:

```
8427
```

Never store:

```
84.27
```

as a SQLite floating-point value for financial calculations.

---

# 19. Recommended SQLite Schema

I would replace the old receipt-only `transactions` schema with something more general.

The primary table could be called:

```
ledger_entries
```

For example:

```
CREATE TABLE ledger_entries (
    id INTEGER PRIMARY KEY,

    entry_uuid TEXT NOT NULL UNIQUE,

    /*
     * 0 = expense
     * 1 = income
     */
    entry_type INTEGER NOT NULL,

    /*
     * Only populated for income.
     *
     * 1 = work
     * 2 = tip
     * 3 = reimbursement
     * 4 = freelance
     * 5 = gift
     * 6 = refund
     * 7 = other
     */
    income_type INTEGER,

    source_id INTEGER,

    transaction_date TEXT NOT NULL,
    transaction_time TEXT,

    /*
     * Main amount represented by this ledger entry.
     *
     * Always positive.
     *
     * Whether it adds or subtracts from net cash flow is
     * determined by entry_type.
     */
    amount_cents INTEGER NOT NULL,

    currency TEXT NOT NULL DEFAULT 'USD',

    /*
     * Receipt-specific fields.
     * NULL for ordinary deposits.
     */
    merchant TEXT,
    merchant_address TEXT,

    subtotal_cents INTEGER,
    purchase_tax_cents INTEGER,
    purchase_tip_cents INTEGER,
    discount_cents INTEGER,

    items_json TEXT,
    receipt_number TEXT,

    /*
     * OCR/parser metadata.
     * NULL for manually entered deposits.
     */
    confidence REAL,
    status INTEGER NOT NULL DEFAULT 0,
    raw_ocr BLOB,

    /*
     * Receipt duplicate detection.
     */
    fingerprint BLOB,

    /*
     * Optional human description.
     */
    note TEXT,

    created_at INTEGER NOT NULL,
    updated_at INTEGER,

    FOREIGN KEY (source_id)
        REFERENCES income_sources(id)
);
```

---

# 20. Why Use `amount_cents`

The old receipt design used:

```
total_cents
```

because every row represented a receipt.

That no longer describes every transaction.

The main common field should therefore become:

```
amount_cents
```

For an expense:

```
Safeway
amount_cents = 4268
entry_type = EXPENSE
```

For income:

```
Thrive
amount_cents = 8400
entry_type = INCOME
income_type = TIP
```

The amount itself should remain positive.

The direction tells the database whether the value represents money entering or leaving.

---

# 21. Why Not Store Expenses as Negative Numbers?

It would technically be possible to store:

```
Safeway = -4268
Thrive  = +8400
```

but I would avoid doing this in the base table.

Instead:

```
amount_cents = 4268
entry_type = EXPENSE
```

is much harder to accidentally misinterpret.

A SQL VIEW can create signed amounts automatically for calculations.

---

# 22. Income Source Table

The income source table should be extremely small:

```
CREATE TABLE income_sources (
    id INTEGER PRIMARY KEY,

    name TEXT NOT NULL,

    normalized_name TEXT NOT NULL UNIQUE,

    /*
     * 1 = workplace
     * 2 = freelance client
     * 3 = person
     * 4 = business
     * 5 = platform
     * 6 = government
     * 7 = other
     */
    source_type INTEGER NOT NULL DEFAULT 1,

    favorite INTEGER NOT NULL DEFAULT 0,

    active INTEGER NOT NULL DEFAULT 1,

    note TEXT,

    created_at INTEGER NOT NULL
);
```

Example contents:

```
id | name    | normalized_name | type
──────────────────────────────────────
1  | Thrive  | thrive          | workplace
2  | WPR     | wpr             | workplace
3  | ATLAS   | atlas           | workplace
```

---

# 23. Normalize Source Names

A normalization function should prevent this:

```
Thrive
THRIVE
thrive
Thrive 
 Thrive
```

from becoming five different workplaces.

Before inserting:

```
normalizeSourceName(" Thrive ")
```

could return:

```
thrive
```

The database uniqueness rule is applied against:

```
normalized_name
```

while:

```
name
```

preserves the preferred display formatting.

---

# 24. Example Work Deposit

Suppose I receive:

```
$725.32
```

from:

```
ATLAS
```

for regular work.

The database entry might effectively represent:

```
{
  "entry_type": "income",
  "income_type": "work",
  "source": "ATLAS",
  "transaction_date": "2026-08-08",
  "amount_cents": 72532
}
```

---

# 25. Example Tip Deposit

Suppose I make:

```
$84.17
```

in tips at Thrive.

The record becomes:

```
{
  "entry_type": "income",
  "income_type": "tip",
  "source": "Thrive",
  "transaction_date": "2026-08-08",
  "amount_cents": 8417
}
```

These records can now be queried independently.

---

# 26. Example Receipt Expense

A receipt such as:

```
SAFEWAY #1234
5150 MAE ANNE AVE
RENO NV 89523

08/08/26 12:43 PM

BANANAS             1.43
MILK                4.29
CHEERIOS            5.49
MEMBER SAVINGS     -1.00

SUBTOTAL           10.21
TAX                 0.46
TOTAL              10.67
```

would create approximately:

```
{
  "entry_type": "expense",
  "date": "2026-08-08",
  "time": "12:43",
  "merchant": "Safeway",
  "merchant_address": "5150 Mae Anne Ave, Reno, NV 89523",
  "amount_cents": 1067,
  "subtotal_cents": 1021,
  "purchase_tax_cents": 46,
  "discount_cents": 100,
  "items": [
    ["BANANAS", 1, null, 143],
    ["MILK", 1, null, 429],
    ["CHEERIOS", 1, null, 549]
  ]
}
```

Notice that:

```
entry_type = expense
```

and:

```
income_type = NULL
```

because a purchase is not an income transaction.

---

# 27. Rename Receipt `tip_cents`

The original receipt table used:

```
tip_cents
```

This becomes potentially confusing once tip income exists.

For example:

```
tip_cents = 1500
```

could mean either:

```
I paid a $15 restaurant tip
```

or:

```
I earned $15 in tips.
```

Therefore the receipt field should explicitly become:

```
purchase_tip_cents
```

while tip income is represented through:

```
entry_type = INCOME
income_type = TIP
amount_cents = ...
```

This removes all ambiguity.

---

# 28. Compact Receipt Items

Receipt items should continue to use compact JSON arrays.

For example:

```
[
  ["BANANAS",1,null,143],
  ["MILK",1,null,429],
  ["CHEERIOS",1,null,549]
]
```

rather than:

```
[
  {
    "description": "BANANAS",
    "quantity": 1,
    "unit_price": null,
    "total_price": 143
  }
]
```

Because thousands of repeated JSON property names would waste storage.

Deposits simply have:

```
items_json = NULL
```

---

# 29. Income Records Should Not Pretend to Be Receipts

Do not insert placeholder values such as:

```
merchant = "Thrive"
items_json = "[]"
subtotal = 0
tax = 0
```

for income.

That would mix unrelated concepts.

Instead:

```
source_id = Thrive
```

represents where the income came from.

Receipt fields remain:

```
NULL
```

for deposits.

---

# 30. Ledger Views

SQLite views should make the raw compact schema easy to query.

## Expenses

```
CREATE VIEW expenses AS
SELECT *
FROM ledger_entries
WHERE entry_type = 0;
```

## Deposits

```
CREATE VIEW deposits AS
SELECT
    e.*,
    s.name AS source_name
FROM ledger_entries e
LEFT JOIN income_sources s
    ON s.id = e.source_id
WHERE e.entry_type = 1;
```

## Work Income

```
CREATE VIEW work_income AS
SELECT
    e.*,
    s.name AS source_name
FROM ledger_entries e
LEFT JOIN income_sources s
    ON s.id = e.source_id
WHERE e.entry_type = 1
  AND e.income_type = 1;
```

## Tip Income

```
CREATE VIEW tip_income AS
SELECT
    e.*,
    s.name AS source_name
FROM ledger_entries e
LEFT JOIN income_sources s
    ON s.id = e.source_id
WHERE e.entry_type = 1
  AND e.income_type = 2;
```

Views consume almost no additional storage.

---

# 31. Signed Ledger View

A particularly useful view should convert the direction into a signed amount.

```
CREATE VIEW ledger AS
SELECT
    e.*,

    CASE
        WHEN e.entry_type = 1
            THEN e.amount_cents
        ELSE
            -e.amount_cents
    END AS signed_amount_cents

FROM ledger_entries e;
```

Therefore:

```
Safeway    -$42.68
Thrive     +$84.00
WPR       +$350.00
Chevron    -$51.22
ATLAS     +$725.00
```

can be calculated without storing negative numbers in the base table.

---

# 32. Net Cash Flow

With that view:

```
SELECT
    ROUND(
        SUM(signed_amount_cents) / 100.0,
        2
    ) AS net
FROM ledger;
```

returns:

```
Income - Spending
```

for the entire database.

---

# 33. Monthly Net Cash Flow

For monthly analysis:

```
SELECT
    substr(transaction_date, 1, 7) AS month,

    ROUND(
        SUM(
            CASE
                WHEN entry_type = 1
                    THEN amount_cents
                ELSE 0
            END
        ) / 100.0,
        2
    ) AS income,

    ROUND(
        SUM(
            CASE
                WHEN entry_type = 0
                    THEN amount_cents
                ELSE 0
            END
        ) / 100.0,
        2
    ) AS spending,

    ROUND(
        SUM(signed_amount_cents) / 100.0,
        2
    ) AS net

FROM ledger

GROUP BY month
ORDER BY month;
```

This could produce:

```
Month     Income     Spending     Net
────────────────────────────────────────
2026-06   $2,820     $1,742      $1,078
2026-07   $3,014     $1,934      $1,080
2026-08   $1,842       $962        $880
```

---

# 34. Work Income by Workplace

```
SELECT
    s.name AS workplace,

    ROUND(
        SUM(e.amount_cents) / 100.0,
        2
    ) AS work_income

FROM ledger_entries e

JOIN income_sources s
    ON s.id = e.source_id

WHERE e.entry_type = 1
  AND e.income_type = 1

GROUP BY s.id
ORDER BY work_income DESC;
```

Possible output:

```
ATLAS       $4,821.43
WPR         $2,410.00
Thrive      $1,840.21
```

---

# 35. Tips by Workplace

```
SELECT
    s.name AS workplace,

    ROUND(
        SUM(e.amount_cents) / 100.0,
        2
    ) AS tips

FROM ledger_entries e

JOIN income_sources s
    ON s.id = e.source_id

WHERE e.entry_type = 1
  AND e.income_type = 2

GROUP BY s.id
ORDER BY tips DESC;
```

Output might be:

```
Thrive       $842.91
Workplace B  $314.20
```

---

# 36. Work Versus Tip Income at One Workplace

For Thrive specifically:

```
SELECT
    CASE e.income_type
        WHEN 1 THEN 'Work'
        WHEN 2 THEN 'Tips'
        ELSE 'Other'
    END AS income_type,

    ROUND(
        SUM(e.amount_cents) / 100.0,
        2
    ) AS total

FROM ledger_entries e

JOIN income_sources s
    ON s.id = e.source_id

WHERE e.entry_type = 1
  AND s.normalized_name = 'thrive'

GROUP BY e.income_type;
```

Could produce:

```
Work      $2,143.87
Tips        $942.18
```

---

# 37. Total Income From One Workplace

If I want to ignore the distinction temporarily:

```
SELECT
    s.name,

    ROUND(
        SUM(e.amount_cents) / 100.0,
        2
    ) AS total_income

FROM ledger_entries e

JOIN income_sources s
    ON s.id = e.source_id

WHERE e.entry_type = 1

GROUP BY s.id;
```

This gives total money received from every source.

---

# 38. Receipt Item View

Receipt item expansion can remain:

```
CREATE VIEW items AS
SELECT
    e.id AS transaction_id,

    json_extract(j.value, '$[0]')
        AS description,

    json_extract(j.value, '$[1]')
        AS quantity,

    json_extract(j.value, '$[2]')
        AS unit_price_cents,

    json_extract(j.value, '$[3]')
        AS total_cents

FROM ledger_entries e,
     json_each(e.items_json) AS j

WHERE e.entry_type = 0;
```

Then:

```
SELECT *
FROM items
WHERE description LIKE '%MILK%';
```

continues to work.

---

# 39. Plugin Source Structure

The original receipt plugin structure should be expanded into something closer to:

```
finance-ledger/
│
├── manifest.json
├── package.json
├── styles.css
│
└── src/
    │
    ├── main.ts
    │
    ├── commands.ts
    │
    ├── settings.ts
    │
    ├── types.ts
    │
    ├── constants.ts
    │
    ├── money.ts
    │
    ├── dates.ts
    │
    ├── uuid.ts
    │
    ├── normalization.ts
    │
    ├── camera/
    │   ├── camera.ts
    │   └── image-processor.ts
    │
    ├── ocr/
    │   ├── ocr.ts
    │   ├── worker.ts
    │   └── preprocessing.ts
    │
    ├── receipt/
    │   ├── receipt-parser.ts
    │   ├── generic-parser.ts
    │   ├── merchant-parser.ts
    │   ├── amount-parser.ts
    │   ├── date-parser.ts
    │   ├── address-parser.ts
    │   └── item-parser.ts
    │
    ├── deposit/
    │   ├── deposit-modal.ts
    │   ├── deposit-service.ts
    │   ├── income-types.ts
    │   └── source-picker.ts
    │
    ├── sources/
    │   ├── source-service.ts
    │   ├── source-normalizer.ts
    │   └── source-manager.ts
    │
    ├── validation/
    │   ├── arithmetic.ts
    │   ├── confidence.ts
    │   ├── duplicate.ts
    │   └── ledger-validation.ts
    │
    └── database/
        ├── database.ts
        ├── schema.ts
        ├── migrations.ts
        ├── views.ts
        ├── recovery.ts
        └── integrity.ts
```

---

# 40. Mobile Compatibility

The plugin should remain:

```
{
  "isDesktopOnly": false
}
```

It should avoid dependencies on:

```
fs
path
electron
```

or anything else that requires the desktop Electron environment.

Everything needed for normal operation should work through:

- Obsidian APIs;
    
- browser APIs;
    
- WebAssembly;
    
- Canvas;
    
- JavaScript/TypeScript.
    

---

# 41. Camera Capture

The receipt scanner should continue using an invisible mobile camera input such as:

```
<input
    type="file"
    accept="image/*"
    capture="environment"
>
```

The returned object should remain a temporary browser `File`.

Do not write that file into the Obsidian vault.

---

# 42. Receipt Image Lifecycle

The image should follow:

```
camera
   ↓
temporary File
   ↓
RAM
   ↓
ImageBitmap
   ↓
Canvas
   ↓
OCR
   ↓
parser
   ↓
structured ledger entry
   ↓
SQLite
   ↓
destroy image references
```

At no point should the plugin execute:

```
vault.createBinary(...)
```

for a receipt photograph.

---

# 43. Image Preprocessing

The automatic image processing pipeline should still perform approximately:

```
decode
    ↓
correct orientation
    ↓
downscale
    ↓
grayscale
    ↓
brightness normalization
    ↓
contrast enhancement
    ↓
optional threshold
    ↓
OCR
```

Temporary variants can exist in RAM:

```
A = grayscale
B = high contrast
C = thresholded
```

but should never be persisted.

---

# 44. OCR

OCR remains local.

The architecture should remain:

```
Receipt photo
    ↓
Tesseract.js
    ↓
WebAssembly
    ↓
OCR text/layout
```

No receipt image needs to leave the device.

No OpenAI, Claude, Google OCR, or other paid API should be required for the normal process.

---

# 45. Preserve OCR Coordinates

The parser should preserve layout information where available.

For example:

```
MILK                   4.29
```

should internally retain information approximately like:

```
MILK
x=100
y=500

4.29
x=860
y=500
```

This makes it much easier to reconstruct receipt line items.

---

# 46. Receipt Parser

The deterministic receipt parser should still operate roughly:

```
OCR
 ↓
normalize text
 ↓
merchant detection
 ↓
date/time detection
 ↓
address detection
 ↓
subtotal detection
 ↓
tax detection
 ↓
purchase tip detection
 ↓
discount detection
 ↓
total detection
 ↓
item extraction
 ↓
arithmetic validation
 ↓
EXPENSE ledger entry
```

The final change is important.

The parser no longer creates a generic "transaction."

It specifically creates:

```
entry_type = EXPENSE
```

---

# 47. Receipt Validation

At minimum validate:

```
merchant exists
date is reasonable
total exists
amount is plausible
subtotal + tax + purchase_tip - discount ≈ total
items approximately reconcile
receipt isn't duplicated
```

Then calculate confidence.

---

# 48. Low Confidence Receipts

Retain the previous automatic retry strategy:

```
confidence >= threshold
        ↓
save
        ↓
discard OCR

confidence < threshold
        ↓
retry preprocessing
        ↓
OCR again
        ↓
parse again
        ↓
still uncertain
        ↓
save structured result
status = needs_review
retain compressed OCR text
        ↓
discard photograph
```

Only OCR text is retained for uncertain receipts.

Never the image.

---

# 49. Deposit Validation

Deposits need a different validation strategy.

Before saving:

```
amount > 0
date valid
entry_type = INCOME
income_type exists
source exists
currency exists
```

If:

```
income_type = WORK
```

or:

```
income_type = TIP
```

then a source should normally be required.

This prevents meaningless entries such as:

```
Income
$125
Unknown
```

unless I deliberately select:

```
Other
```

as the source.

---

# 50. Automatic Date and Time

When logging deposits, default:

```
Date = today
Time = now
```

This removes unnecessary data entry.

I should only have to change the date when entering a deposit retrospectively.

---

# 51. Optional Deposit Notes

Each deposit can optionally contain a small note.

Example:

```
Tips from Saturday closing shift
```

or:

```
July WPR paycheck
```

or:

```
ATLAS internship payment
```

The note should be optional.

Normal deposit logging should not require it.

---

# 52. Optional Pay Period Fields

A later migration could add:

```
period_start
period_end
```

for work deposits.

For example:

```
Source:
WPR

Income Type:
Work

Amount:
$425.00

Pay Period:
2026-07-16 → 2026-07-31
```

This should not be required for the MVP.

The ledger architecture should allow it later.

---

# 53. Optional Gross Versus Net Pay

Another future feature could distinguish:

```
gross pay
withholding
net deposit
```

For example:

```
Gross       $1,000
Tax          -$175
Other         -$25
─────────────────
Net Deposit    $800
```

For the initial system, however:

```
amount_cents
```

should mean the actual amount of money received.

That keeps the ledger aligned with real cash flow.

---

# 54. Database Writing

SQLite can continue operating through `sql.js`.

Conceptually:

```
finances.sqlite
      ↓
load into RAM
      ↓
BEGIN
      ↓
insert/update
      ↓
COMMIT
      ↓
integrity_check
      ↓
export
      ↓
replace finances.sqlite
```

Both receipt and deposit operations use the same database service.

---

# 55. Database Writer Safety

The safest initial design remains:

```
iPhone
Finance Ledger plugin
READ + WRITE
      │
      │ iCloud
      ▼
finances.sqlite
      │
      ├──────────► iPhone queries
      │
      └──────────► Mac queries
                     READ ONLY
```

The important point is that although the database is available on both devices, there should initially be only one device modifying it.

SQLite itself is extremely reliable.

The dangerous component is attempting simultaneous writes to a database file while iCloud is independently synchronizing copies of that file.

Therefore the initial rule should be:

```
iPhone = writer
Mac = reader
```

---

# 56. If Mac Writing Is Needed Later

If I eventually want to log deposits directly from the Mac as well, do **not** simply enable unrestricted writes from both devices.

A safer version should introduce a device-specific append/inbox layer so that:

```
iPhone event
       \
        → synchronization/reconciliation → SQLite
       /
Mac event
```

rather than allowing two devices to independently overwrite the same SQLite file.

This can be treated as a later architectural enhancement.

For the MVP, a single writer is substantially simpler and safer.

---

# 57. Recoverable Database Writes

Every database modification should continue using the recoverable procedure:

```
1. Read finances.sqlite
2. Load SQLite into memory
3. Apply operation
4. COMMIT
5. PRAGMA integrity_check
6. Export database
7. Write finances.sqlite.next
8. Reopen finances.sqlite.next
9. PRAGMA integrity_check
10. Replace finances.sqlite
11. Delete finances.sqlite.next
```

This applies equally to:

```
receipt insert
deposit insert
income source creation
record correction
```

---

# 58. Recovery on Startup

Plugin startup should check:

```
finances.sqlite.next exists?
        ↓
check finances.sqlite
        ↓
check .next
```

Then:

```
main valid
    ↓
discard stale .next
```

or:

```
main corrupt
.next valid
    ↓
recover automatically
```

---

# 59. Receipt Duplicate Detection

Receipt duplicate protection should remain strong.

Possible fingerprint:

```
normalized merchant
+
date
+
time
+
amount
+
receipt number
```

Hash this into:

```
fingerprint
```

Then create a partial unique index for receipts.

Conceptually:

```
CREATE UNIQUE INDEX unique_receipt
ON ledger_entries(fingerprint)
WHERE entry_type = 0
  AND fingerprint IS NOT NULL;
```

---

# 60. Do Not Use the Same Duplicate Rule for Deposits

Deposits require different handling.

For example, it is completely possible to receive:

```
$100 tips from Thrive
```

on two different occasions.

Even same-day identical amounts are possible.

Therefore a content fingerprint such as:

```
source + date + amount
```

must **not** be globally unique.

Instead every ledger entry should have:

```
entry_uuid
```

and the UI should protect against accidental double taps.

For example:

```
user taps Save
     ↓
button immediately disabled
     ↓
database write starts
     ↓
successful
     ↓
modal closes
```

The plugin can additionally remember a recently submitted deposit hash for perhaps a short session and warn about an immediate duplicate, but the database should not prohibit legitimate identical deposits.

---

# 61. UUIDs

Every entry should receive a UUID such as:

```
6ad86b5e-...
```

independently of its SQLite integer ID.

The integer ID is useful locally.

The UUID provides a permanent identity if the system is expanded later.

---

# 62. Receipt Location

Purchase location should still prefer:

```
merchant address printed on receipt
```

For example:

```
5150 MAE ANNE AVE
RENO NV 89523
```

Optional GPS fallback can remain available.

---

# 63. Income Source Is Not a Geographic Location

For income:

```
source = Thrive
```

does not mean:

```
merchant_address = Thrive
```

These are different concepts.

The income source identifies:

```
who/what paid me
```

not necessarily:

```
where I was physically standing
```

No geographic location needs to be recorded for deposits unless that becomes useful later.

---

# 64. Transaction Status

Use a compact integer status.

For example:

```
0 = normal
1 = needs_review
2 = corrected
3 = ignored
```

Receipt OCR can generate:

```
needs_review
```

Deposits manually entered through the form normally start as:

```
normal
```

because they do not require OCR confidence.

---

# 65. Deposit UI

The normal generic form should remain extremely small.

Example:

```
┌─────────────────────────────┐
│ Log Deposit                 │
│                             │
│ Amount                      │
│ $ [ 84.32            ]      │
│                             │
│ Type                        │
│ [ Tips              ▼ ]     │
│                             │
│ Source                      │
│ [ Thrive            ▼ ]     │
│                             │
│ Date                        │
│ [ Today             ▼ ]     │
│                             │
│ Note                        │
│ [ optional           ]      │
│                             │
│          [ Save ]           │
└─────────────────────────────┘
```

---

# 66. Fast Tip Workflow

With:

```
Log tip deposit
```

the UI becomes:

```
┌─────────────────────────────┐
│ Log Tips                    │
│                             │
│ Amount                      │
│ $ [ 84.32            ]      │
│                             │
│ Source                      │
│ [ Thrive            ▼ ]     │
│                             │
│          [ Save ]           │
└─────────────────────────────┘
```

The plugin automatically records:

```
entry_type = INCOME
income_type = TIP
date = today
time = now
```

---

# 67. Fast Work Deposit Workflow

Similarly:

```
Log work deposit
```

becomes:

```
┌─────────────────────────────┐
│ Log Work Income             │
│                             │
│ Amount                      │
│ $ [ 725.32           ]      │
│                             │
│ Source                      │
│ [ ATLAS             ▼ ]     │
│                             │
│          [ Save ]           │
└─────────────────────────────┘
```

Internally:

```
entry_type = INCOME
income_type = WORK
```

---

# 68. Successful Deposit Notice

After a deposit:

```
✓ Tip deposit saved — Thrive — $84.32
```

or:

```
✓ Work deposit saved — ATLAS — $725.32
```

The message should be an Obsidian Notice.

The modal closes automatically.

---

# 69. Successful Receipt Notice

The receipt workflow should continue to show:

```
✓ Receipt saved — Safeway — $42.68
```

No separate transaction editor should appear unless something goes seriously wrong.

---

# 70. Querying With SQLite DB Viewer

The synchronized:

```
finances.sqlite
```

can continue to be queried with a mobile-compatible SQLite viewer inside Obsidian.

The database should generally be considered:

```
read-only
```

from external database viewers.

All modification should go through the Finance Ledger plugin.

---

# 71. Finance Dashboard

The Dashboard should now show both sides of my finances.

For example:

```
# Finance Dashboard

## August 2026

Income
$2,942.18

Expenses
$1,482.31

Net
+$1,459.87


## Income

Work
$2,214.00

Tips
$728.18


## Work Income

ATLAS
$1,425.00

WPR
$789.00


## Tip Income

Thrive
$728.18


## Spending

Groceries
$412.92

Restaurants
$184.27

Gas
$129.82


## Most-used merchants

Safeway
$243.10

Costco
$186.23

Chevron
$129.82
```

---

# 72. Dashboard: Income by Source

A useful section could be:

```
## Income by Source

ATLAS        $1,425.00
WPR            $789.00
Thrive         $728.18
```

---

# 73. Dashboard: Work vs Tips

```
## Income Type

Work         $2,214.00
Tips           $728.18
Other            $0.00
```

---

# 74. Dashboard: Tips Over Time

Because tips have their own income type, the system can eventually display:

```
## Tips by Month

May         $542
June        $611
July        $684
August      $728
```

or:

```
Average tips per shift
Average tips per week
Average tips per month
```

if shift metadata is added later.

---

# 75. Dashboard: Workplace Income Over Time

Likewise:

```
## ATLAS Income

May         $1,400
June        $1,520
July        $1,600
August      $1,425
```

can be calculated without modifying the source data.

---

# 76. Database Migrations

Database schema changes should be versioned.

For example:

```
schema_version 1
receipt-only ledger

schema_version 2
unified ledger

schema_version 3
income sources

schema_version 4
optional pay periods
```

The database service should check:

```
PRAGMA user_version;
```

on startup.

Then apply sequential migrations.

---

# 77. First Database Migration

If implementing from scratch, simply create the new unified schema.

If converting an already-existing receipt database later:

```
old transactions
      ↓
migration
      ↓
ledger_entries
```

Each old receipt becomes:

```
entry_type = EXPENSE
amount_cents = old.total_cents
```

The remaining receipt information maps directly.

---

# 78. Database Indexes

Useful indexes should include:

```
CREATE INDEX idx_ledger_date
ON ledger_entries(transaction_date);
```

```
CREATE INDEX idx_ledger_type
ON ledger_entries(entry_type);
```

```
CREATE INDEX idx_ledger_income_type
ON ledger_entries(income_type);
```

```
CREATE INDEX idx_ledger_source
ON ledger_entries(source_id);
```

```
CREATE INDEX idx_source_name
ON income_sources(normalized_name);
```

The database will remain tiny enough that these indexes are inexpensive.

---

# 79. Compound Index for Income Queries

A useful compound index may eventually be:

```
CREATE INDEX idx_income_source_date
ON ledger_entries(
    source_id,
    income_type,
    transaction_date
)
WHERE entry_type = 1;
```

This makes queries such as:

```
Thrive tips in July
```

very efficient.

---

# 80. Database Integrity Rules

Use SQLite CHECK constraints where practical.

Conceptually:

```
CHECK(entry_type IN (0, 1))
```

and:

```
CHECK(amount_cents > 0)
```

and logic equivalent to:

```
If EXPENSE:
    income_type must be NULL

If INCOME:
    income_type must exist
```

This prevents invalid records from entering the ledger even if there is eventually a bug in the UI.

---

# 81. Foreign Key Integrity

Enable:

```
PRAGMA foreign_keys = ON;
```

when opening the database.

That ensures a ledger entry cannot reference a source that does not actually exist.

---

# 82. Do Not Delete Used Income Sources

Once an income source has transactions attached to it, do not normally delete it.

Instead:

```
active = false
```

This preserves queries such as:

```
How much money did I make at an old workplace?
```

years later.

---

# 83. Renaming a Workplace

Because ledger entries use:

```
source_id
```

rather than storing source names repeatedly, a source can safely be renamed.

For example:

```
ATLAS
```

could later become:

```
Atlas Personal Training
```

by updating one row.

Every historical transaction automatically displays the new preferred name.

---

# 84. Storage Efficiency

This architecture remains extremely compact.

A deposit might use only information roughly equivalent to:

```
UUID
date
time
amount
type
source ID
timestamps
```

A record like:

```
2026-08-08
$84.32
TIP
Thrive
```

takes effectively negligible space compared with even a single photograph.

Thousands or tens of thousands of income records would remain extremely small.

---

# 85. Receipt Storage Remains the Largest Component

Even receipt records should remain tiny because:

```
image = not stored
items = compact JSON
money = integers
merchant = text
OCR = retained only when needed
```

The SQLite database should remain dramatically smaller than an equivalent archive of receipt photographs.

---

# 86. OCR Compression

For:

```
status = needs_review
```

retain compressed OCR text.

After correction:

```
status = corrected
```

the raw OCR can optionally be removed entirely.

---

# 87. Testing Receipt Types

The receipt parser should be tested against:

```
grocery
restaurant
bar
gas
retail
pharmacy
long receipt
faded receipt
angled receipt
low light
discount receipt
quantity receipt
restaurant tip receipt
```

A restaurant receipt is especially important now because the software must distinguish:

```
purchase_tip_cents
```

from:

```
TIP income
```

---

# 88. Testing Income Entries

Test at least:

```
Work deposit from Thrive
Tip deposit from Thrive

Work deposit from WPR

Work deposit from ATLAS

Work and tip deposits with same amount

Two identical tip deposits on same day

New workplace creation

Existing workplace lookup

Case-insensitive workplace lookup

Inactive workplace

Renamed workplace

Other income

Reimbursement

Backdated deposit

Deposit with note

Deposit without note
```

---

# 89. Important Test: Same Workplace, Different Income Types

Create:

```
Thrive
$500
WORK
```

and:

```
Thrive
$120
TIP
```

Then verify:

```
Total Thrive income = $620
Work income = $500
Tip income = $120
```

---

# 90. Important Test: Same Income Type, Different Workplaces

Create:

```
WPR
WORK
$400
```

and:

```
ATLAS
WORK
$800
```

Verify:

```
Total work income = $1,200

WPR = $400
ATLAS = $800
```

---

# 91. Important Test: Arbitrary New Workplace

The system should work without modification when entering something it has never seen before.

For example:

```
Log Work Deposit

Source:
New Company XYZ

Amount:
$450
```

The application should:

```
normalize source name
     ↓
search income_sources
     ↓
not found
     ↓
create source
     ↓
receive source_id
     ↓
insert income entry
```

No source code should change.

---

# 92. Important Test: Source Reuse

The second time:

```
New Company XYZ
```

is entered, it should resolve to the existing source instead of creating a duplicate.

---

# 93. Transaction Editing

Eventually the plugin should expose:

```
Edit transaction
```

for correcting:

- OCR mistakes;
    
- incorrect merchant;
    
- incorrect amount;
    
- incorrect deposit type;
    
- incorrect workplace;
    
- incorrect date;
    
- notes.
    

Edits should happen through the plugin rather than manually changing the SQLite database.

---

# 94. Transaction Deletion

For financial history, I would prefer soft deletion rather than immediately removing a row.

For example a future schema migration could add:

```
deleted_at
```

Then:

```
Delete transaction
```

actually means:

```
mark deleted
```

until a cleanup operation is deliberately performed.

This reduces the chance of accidentally destroying financial history.

---

# 95. Export

The database should eventually support exports such as:

```
Export ledger CSV
Export expenses CSV
Export deposits CSV
Export work income CSV
Export tip income CSV
```

For example:

```
date,direction,type,source,amount
2026-08-01,expense,purchase,Safeway,42.68
2026-08-02,income,work,WPR,350.00
2026-08-03,income,tip,Thrive,84.00
```

SQLite remains the authoritative source.

The CSV is only an export.

---

# 96. Privacy

The entire normal architecture remains local.

```
Receipt photographs uploaded: NO

Receipt photographs stored: NO

OCR cloud service: NO

OpenAI required: NO

Claude required: NO

Financial server required: NO

Income uploaded to external API: NO
```

iCloud synchronization remains the only external synchronization mechanism required by this architecture.

---

# 97. Day-to-Day Receipt Experience

The final receipt experience should remain:

```
Obsidian
   ↓
📷 Scan Receipt
   ↓
Take photograph
   ↓
Put phone away
```

Internally:

```
temporary camera File
       ↓
image preprocessing
       ↓
local OCR
       ↓
receipt parser
       ↓
arithmetic validation
       ↓
duplicate check
       ↓
EXPENSE entry
       ↓
finances.sqlite
       ↓
discard photograph
       ↓
✓ Receipt saved
```

---

# 98. Day-to-Day Tip Experience

Normal tip logging:

```
Obsidian
   ↓
💵 Log Tip Deposit
   ↓
$84.32
   ↓
Thrive
   ↓
Save
```

Internally:

```
amount = 8432

entry_type = INCOME

income_type = TIP

source_id =
    lookup("Thrive")

date = today

time = now
       ↓
finances.sqlite
       ↓
✓ Tip deposit saved — Thrive — $84.32
```

---

# 99. Day-to-Day Work Income Experience

Normal work income logging:

```
Obsidian
   ↓
💼 Log Work Deposit
   ↓
$725.32
   ↓
ATLAS
   ↓
Save
```

Internally:

```
amount = 72532

entry_type = INCOME

income_type = WORK

source_id =
    lookup("ATLAS")

date = today

time = now
       ↓
finances.sqlite
       ↓
✓ Work deposit saved — ATLAS — $725.32
```

---

# 100. Finished Internal Architecture

The final system becomes approximately:

```
                         OBSIDIAN
                            │
            ┌───────────────┴────────────────┐
            │                                │
            ▼                                ▼
       RECEIPT CAPTURE                  DEPOSIT ENTRY
            │                                │
            ▼                                ▼
      temporary image                      amount
            │                                │
            ▼                                ├── Work
     image preprocessing                     ├── Tips
            │                                └── Other
            ▼                                │
        local OCR                            ▼
            │                           income source
            ▼                                │
     receipt parser                    ┌──────┼───────┐
            │                          │      │       │
            │                       Thrive   WPR    ATLAS
            │                          │      │       │
            │                          └──────┼───────┘
            │                                 │
            ▼                                 ▼
      EXPENSE ENTRY                     INCOME ENTRY
            │                                 │
            └───────────────┬─────────────────┘
                            ▼
                     LEDGER VALIDATION
                            │
                            ▼
                     finances.sqlite
                            │
                 ┌──────────┴──────────┐
                 │                     │
                 ▼                     ▼
              iPhone                  Mac
              queries                queries
                 │                     │
                 └──────────┬──────────┘
                            ▼
                    Finance Dashboard
```

---

# 101. Conceptual Result

The key architectural change is that the SQLite database is no longer:

```
A database of receipts
```

It is:

```
A database of financial events
```

A receipt is one way of creating a financial event:

```
EXPENSE
```

A paycheck is another:

```
INCOME / WORK / ATLAS
```

A cash or digital tip deposit is another:

```
INCOME / TIP / THRIVE
```

This makes the database extensible without making it substantially larger or more complicated.

Future income sources require no schema changes.

Future workplaces require no plugin changes.

Adding:

```
Thrive
WPR
ATLAS
Future Employer A
Future Employer B
Freelance Client C
```

simply creates additional rows in:

```
income_sources
```

while the ledger continues using the same generic relationship:

```
ledger entry
     ↓
income type
     ↓
income source
```

That is the architecture I would use for a long-term Obsidian finance system: **one compact local SQLite ledger containing both outgoing purchases and incoming money, with explicit work/tip classification and arbitrary reusable income sources, while permanently storing zero receipt photographs.**