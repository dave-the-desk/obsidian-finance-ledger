import { EntryStatus, type OcrDocument } from "../../src/types";
import { ocrDocument } from "../helpers/ocr";

export interface ReceiptFixture {
  readonly kind: string;
  readonly document: OcrDocument;
  readonly expectedMerchant: string;
  readonly expectedTotal: number;
  readonly expectedCategory: string | null;
  readonly expectedStatus?: EntryStatus;
  readonly expectedTip?: number;
  readonly expectedDiscount?: number;
  readonly expectedQuantity?: number;
}

export const RECEIPT_FIXTURES: readonly ReceiptFixture[] = [
  {
    kind: "grocery",
    document: ocrDocument(`
SAFEWAY #1234
5150 MAE ANNE AVE
RENO NV 89523
08/08/26 12:43 PM
BANANAS 1.43
MILK 4.29
CHEERIOS 5.49
MEMBER SAVINGS -1.00
SUBTOTAL 10.21
TAX 0.46
TOTAL 10.67`),
    expectedMerchant: "Safeway",
    expectedTotal: 1067,
    expectedCategory: "Groceries",
    expectedDiscount: 100,
  },
  {
    kind: "restaurant",
    document: ocrDocument(`
RIVER CAFE
10 MAIN ST
RENO NV 89501
08/08/2026 7:15 PM
BURGER 12.00
SODA 3.00
SUBTOTAL 15.00
TAX 1.20
TOTAL 16.20`),
    expectedMerchant: "River Cafe",
    expectedTotal: 1620,
    expectedCategory: null,
  },
  {
    kind: "bar",
    document: ocrDocument(`
OLD TOWN BAR
20 FIRST ST
RENO NV 89501
08/07/26 10:22 PM
IPA 8.00
COCKTAIL 12.00
SUBTOTAL 20.00
TAX 1.60
TIP 4.00
TOTAL 25.60`),
    expectedMerchant: "Old Town Bar",
    expectedTotal: 2560,
    expectedCategory: null,
    expectedTip: 400,
  },
  {
    kind: "gas",
    document: ocrDocument(`
CHEVRON
99 HIGHWAY RD
RENO NV 89502
08/06/26 08:02 AM
UNLEADED FUEL 40.00
SUBTOTAL 40.00
TAX 0.00
TOTAL 40.00`),
    expectedMerchant: "Chevron",
    expectedTotal: 4000,
    expectedCategory: "Gas",
  },
  {
    kind: "retail",
    document: ocrDocument(`
TARGET
100 SHOPPING WAY
RENO NV 89502
08/05/26 14:02
SHIRT 25.00
LAMP 15.00
SUBTOTAL 40.00
TAX 3.20
TOTAL 43.20`),
    expectedMerchant: "Target",
    expectedTotal: 4320,
    expectedCategory: null,
  },
  {
    kind: "pharmacy",
    document: ocrDocument(`
WALGREENS PHARMACY
88 HEALTH AVE
RENO NV 89503
08/04/26 09:01 AM
VITAMINS 12.00
BANDAGES 5.00
SUBTOTAL 17.00
TAX 1.36
TOTAL 18.36`),
    expectedMerchant: "Walgreens Pharmacy",
    expectedTotal: 1836,
    expectedCategory: null,
  },
  {
    kind: "long",
    document: ocrDocument(`
SAFEWAY
1 LONG RECEIPT AVE
RENO NV 89504
08/03/26 16:20
ITEM A 1.00
ITEM B 2.00
ITEM C 3.00
ITEM D 4.00
ITEM E 5.00
ITEM F 6.00
ITEM G 7.00
ITEM H 8.00
ITEM I 9.00
ITEM J 10.00
SUBTOTAL 55.00
TAX 4.40
TOTAL 59.40`),
    expectedMerchant: "Safeway",
    expectedTotal: 5940,
    expectedCategory: "Groceries",
  },
  {
    kind: "faded",
    document: ocrDocument(
      `
FADED MARKET
2 PAPER ST
RENO NV 89501
08/02/26 11:00 AM
BREAD 3.OO
MILK 4.OO
SUBTOTAL 7.OO
TAX O.56
TOTAL 7.56`,
      35,
    ),
    expectedMerchant: "Faded Market",
    expectedTotal: 756,
    expectedCategory: "Groceries",
    expectedStatus: EntryStatus.NeedsReview,
  },
  {
    kind: "angled",
    document: angledDocument(),
    expectedMerchant: "Corner Bistro",
    expectedTotal: 1836,
    expectedCategory: null,
  },
  {
    kind: "low-light",
    document: ocrDocument(
      `
NIGHT RETAIL
3 DARK RD
RENO NV 89501
08/01/26 20:00
FLASHLIGHT 20.00
SUBTOTAL 20.00
TAX 1.60
TOTAL 21.60`,
      30,
    ),
    expectedMerchant: "Night Retail",
    expectedTotal: 2160,
    expectedCategory: null,
    expectedStatus: EntryStatus.NeedsReview,
  },
  {
    kind: "discount",
    document: ocrDocument(`
SAFEWAY
4 VALUE ST
RENO NV 89501
07/31/26 10:00
CEREAL 5.00
JUICE 4.00
COUPON -2.00
SUBTOTAL 7.00
TAX 0.56
TOTAL 7.56`),
    expectedMerchant: "Safeway",
    expectedTotal: 756,
    expectedCategory: "Groceries",
    expectedDiscount: 200,
  },
  {
    kind: "quantity",
    document: ocrDocument(`
FAMILY GROCERY
5 BULK AVE
RENO NV 89501
07/30/26 10:00
2 MILK @ 2.50 5.00
3 BREAD @ 2.00 6.00
SUBTOTAL 11.00
TAX 0.88
TOTAL 11.88`),
    expectedMerchant: "Family Grocery",
    expectedTotal: 1188,
    expectedCategory: "Groceries",
    expectedQuantity: 2,
  },
  {
    kind: "restaurant-purchase-tip",
    document: ocrDocument(`
SUNSET GRILL
6 DINNER ST
RENO NV 89501
07/29/26 8:05 PM
PASTA 18.00
SUBTOTAL 18.00
TAX 1.44
GRATUITY 3.60
TOTAL 23.04
RECEIPT #AB1234`),
    expectedMerchant: "Sunset Grill",
    expectedTotal: 2304,
    expectedCategory: null,
    expectedTip: 360,
  },
];

export const COSTCO_WAREHOUSE_MOBILE_OCR = ocrDocument(
  `
Reno #25
2200 Harvard Was
Rena, NV 89502
SELF-CHECKOUT
J Member 11195695102
1744538 KS SMALL  0G     30.99 A
512599 ##KS TOWER     20.79 A
SUBTOTAL             51.78
TAX                    4.28
ax TOTAL                     2
EFT/Deblt
APPROVED - Purchase
AMOUNT: $86.06
A 8.265% TAX
TOTAL TAX 4.28
tems sold: 2
08/08/2026 16:37`,
  73,
);

export const COSTCO_GAS_MOBILE_OCR = ocrDocument(
  `
Costco #25
2200 Harvard Y3Y
Reno
ember 111956951027
52838
98/08/26
Time: 16:50
amp Ballens Price
6.004 $4.779
Iaduct Amount
legular $28.69
ntal Sale $28.69
SALE Contactless
Hppraved
ranlD# 522007052838`,
  57,
);

function angledDocument(): OcrDocument {
  const document = ocrDocument(`
CORNER BISTRO
7 ANGLE ST
RENO NV 89501
08/01/26 18:00
SOUP 8.00
SANDWICH 9.00
SUBTOTAL 17.00
TAX 1.36
TOTAL 18.36`);
  return { ...document, lines: [...document.lines].reverse() };
}
