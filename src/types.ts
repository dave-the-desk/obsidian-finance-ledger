export enum EntryType {
  Expense = 0,
  Income = 1,
}

export enum IncomeType {
  Work = 1,
  Tip = 2,
  Reimbursement = 3,
  Freelance = 4,
  Gift = 5,
  Refund = 6,
  Other = 7,
}

export enum PaymentMethod {
  Debit = 1,
  Credit = 2,
}

export enum EntryStatus {
  Normal = 0,
  NeedsReview = 1,
  Corrected = 2,
  Ignored = 3,
}

export type ReceiptItem = readonly [
  description: string,
  quantity: number,
  unitPriceCents: number | null,
  totalCents: number,
];

export interface BoundingBox {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface OcrWord {
  readonly text: string;
  readonly confidence: number;
  readonly bbox: BoundingBox;
}

export interface OcrLine {
  readonly text: string;
  readonly confidence: number;
  readonly bbox: BoundingBox;
  readonly words: readonly OcrWord[];
}

export interface OcrDocument {
  readonly text: string;
  readonly confidence: number;
  readonly lines: readonly OcrLine[];
}

export interface ParsedReceipt {
  readonly merchant: string | null;
  readonly merchantAddress: string | null;
  readonly transactionDate: string | null;
  readonly transactionTime: string | null;
  readonly amountCents: number | null;
  readonly subtotalCents: number | null;
  readonly purchaseTaxCents: number | null;
  readonly purchaseTipCents: number | null;
  readonly discountCents: number | null;
  readonly items: readonly ReceiptItem[];
  readonly receiptNumber: string | null;
  readonly suggestedCategoryName: string | null;
  readonly confidence: number;
  readonly status: EntryStatus;
  readonly validation: ReceiptValidation;
}

export interface ReceiptValidation {
  readonly merchantPresent: boolean;
  readonly reasonableDate: boolean;
  readonly totalPresent: boolean;
  readonly plausibleAmount: boolean;
  readonly arithmeticValid: boolean;
  readonly itemsReconcile: boolean;
  readonly arithmeticDeltaCents: number | null;
  readonly itemsDeltaCents: number | null;
}

export interface IncomeSource {
  readonly id: number;
  readonly name: string;
  readonly normalizedName: string;
  readonly incomeType: IncomeType;
  readonly favorite: boolean;
  readonly active: boolean;
  readonly note: string | null;
  readonly createdAt: number;
  readonly lastUsedAt: number | null;
}

export type DepositSourceSelection =
  | { readonly kind: "existing"; readonly sourceId: number }
  | {
      readonly kind: "new";
      readonly name: string;
      readonly incomeType: IncomeType;
    };

export interface DepositInput {
  readonly amountCents: number;
  readonly source: DepositSourceSelection;
  readonly transactionDate: string;
  readonly transactionTime: string;
  readonly note?: string | null;
}

export interface SavedDeposit {
  readonly entryUuid: string;
  readonly source: IncomeSource;
  readonly amountCents: number;
  readonly incomeType: IncomeType;
}

export interface ExpenseCategory {
  readonly id: number;
  readonly name: string;
  readonly normalizedName: string;
  readonly createdAt: number;
}

export interface ManualExpenseInput {
  readonly amountCents: number;
  readonly categoryId: number;
  readonly paymentMethod: PaymentMethod;
  readonly transactionDate: string;
  readonly transactionTime: string | null;
  readonly note?: string | null;
}

export interface ItemizedExpenseItemInput {
  readonly name: string;
  readonly priceCents: number;
}

export interface ItemizedExpenseInput {
  readonly transactionDate: string;
  readonly transactionTime: string | null;
  readonly merchantName: string | null;
  readonly items: readonly ItemizedExpenseItemInput[];
  readonly taxCents: number;
  readonly categoryId: number;
  readonly paymentMethod: PaymentMethod;
  readonly note?: string | null;
  readonly scan?:
    | {
        readonly document: OcrDocument;
        readonly parsed: ParsedReceipt;
      }
    | undefined;
}

export interface SavedExpense {
  readonly entryUuid: string;
  readonly amountCents: number;
  readonly category: ExpenseCategory;
  readonly paymentMethod: PaymentMethod;
}

export interface MonthlyFinancePlan {
  readonly month: string;
  readonly expectedRentCents: number;
  readonly initialCreditDebtCents: number;
  readonly payoffGoalCents: number;
  readonly debtAdjustmentCents: number;
  readonly updatedAt: number;
}

export interface MonthlyPlanInput {
  readonly month: string;
  readonly expectedRentCents: number;
  readonly initialCreditDebtCents: number;
  readonly payoffGoalCents: number;
  readonly correctedCurrentDebtCents?: number | null;
}

export interface ExpectedProfit {
  readonly month: string;
  readonly netBeforeExpectedRentCents: number;
  readonly expectedRentCents: number;
  readonly expectedProfitCents: number;
}

export interface CreditPayoffMonth {
  readonly month: string;
  readonly initialDebtCents: number;
  readonly creditPurchasesCents: number;
  readonly debtAdjustmentCents: number;
  readonly currentDebtCents: number;
  readonly payoffGoalCents: number;
  readonly paidCents: number;
  readonly progressPercent: number | null;
  readonly availableToPayCents: number;
}

export interface DashboardSummary {
  readonly month: string;
  readonly incomeCents: number;
  readonly expenseCents: number;
  readonly netCents: number;
  readonly byIncomeType: readonly NamedAmount[];
  readonly bySource: readonly NamedAmount[];
  readonly workBySource: readonly NamedAmount[];
  readonly tipsBySource: readonly NamedAmount[];
  readonly byCategory: readonly NamedAmount[];
  readonly byMerchant: readonly NamedAmount[];
  readonly expectedProfit: ExpectedProfit;
  readonly creditPayoff: readonly CreditPayoffMonth[];
}

export interface NamedAmount {
  readonly name: string;
  readonly amountCents: number;
}
