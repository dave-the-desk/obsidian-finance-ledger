export enum EntryType {
  Expense = 0,
  Income = 1,
  Transfer = 2,
}

export enum ClearingStatus {
  Unknown = 0,
  Pending = 1,
  Posted = 2,
  Reconciled = 3,
}

export enum AccountType {
  Checking = "CHECKING",
  Cash = "CASH",
  CreditCard = "CREDIT_CARD",
  Savings = "SAVINGS",
  OtherAsset = "OTHER_ASSET",
  OtherLiability = "OTHER_LIABILITY",
}

export enum BudgetBucketCode {
  Gas = "GAS",
  Food = "FOOD",
  Miscellaneous = "MISCELLANEOUS",
  Fixed = "FIXED",
  Excluded = "EXCLUDED",
}

export enum BudgetCompleteness {
  FullTracking = "FULL_TRACKING",
  ReconciledPretracking = "RECONCILED_PRETRACKING",
  PartialTracking = "PARTIAL_TRACKING",
  UnknownPretracking = "UNKNOWN_PRETRACKING",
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
  readonly accountId?: number;
  readonly clearingStatus?: ClearingStatus;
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
  readonly accountId?: number;
  readonly clearingStatus?: ClearingStatus;
}

export interface ItemizedExpenseItemInput {
  readonly name: string;
  readonly quantity?: number;
  readonly unitPriceCents?: number | null;
  readonly priceCents: number;
}

export interface ItemizedExpenseInput {
  readonly transactionDate: string;
  readonly transactionTime: string | null;
  readonly merchantName: string | null;
  readonly items: readonly ItemizedExpenseItemInput[];
  readonly taxCents: number;
  readonly purchaseTipCents?: number | null;
  readonly discountCents?: number | null;
  readonly categoryId: number;
  readonly paymentMethod: PaymentMethod;
  readonly note?: string | null;
  readonly accountId?: number;
  readonly clearingStatus?: ClearingStatus;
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

export interface Account {
  readonly id: number;
  readonly name: string;
  readonly normalizedName: string;
  readonly accountType: AccountType;
  readonly institution: string | null;
  readonly active: boolean;
  readonly includeInLiquidCash: boolean;
  readonly includeInNetWorth: boolean;
  readonly createdAt: number;
  readonly updatedAt: number | null;
}

export interface AccountOpeningBalance {
  readonly accountId: number;
  readonly openingDate: string;
  readonly balanceCents: number;
  readonly note: string | null;
  readonly createdAt: number;
  readonly updatedAt: number | null;
}

export type AccountReconciliationState =
  "MATCHED" | "DIFFERENCE" | "UNRECONCILED";

export interface AccountReconciliationSummary {
  readonly accountId: number;
  readonly accountName: string;
  readonly accountType: AccountType;
  readonly calculatedBalanceCents: number;
  readonly reconciliationDate: string | null;
  readonly lastActualBalanceCents: number | null;
  readonly derivedActualBalanceCents: number | null;
  readonly pendingEffectCents: number;
  readonly differenceCents: number | null;
  readonly toleranceCents: number;
  readonly state: AccountReconciliationState;
}

export interface StalePendingTransaction {
  readonly entryUuid: string;
  readonly transactionDate: string;
  readonly amountCents: number;
  readonly accountName: string;
  readonly description: string;
  readonly daysPending: number;
}

export interface SafeToPaySummary {
  readonly eligibleClearedLiquidCashCents: number;
  readonly protectedCushionTargetCents: number;
  readonly protectedCushionAvailableCents: number;
  readonly cushionProtected: boolean;
  readonly nearTermObligationsCents: number;
  readonly pendingDebitOutflowsCents: number;
  readonly essentialSpendingReserveCents: number;
  readonly negativeReconciliationGuardCents: number;
  readonly safeToPayNowCents: number;
  readonly safeToPayReliable: boolean;
  readonly checkingReconciliationDifferenceCents: number | null;
  readonly remainingPlanTargetCents: number;
  readonly fundedForNextPaymentCents: number;
}

export type ObligationCadence = "WEEKLY" | "BIWEEKLY" | "MONTHLY" | "CUSTOM";

export type ExpectedEventState =
  "UNCONFIGURED" | "UPCOMING" | "RECEIVED" | "MISSING";

export interface RecurringObligation {
  readonly id: number;
  readonly name: string;
  readonly cadence: ObligationCadence;
  readonly intervalDays: number | null;
  readonly anchorDate: string | null;
  readonly expectedAmountCents: number;
  readonly amountToleranceCents: number;
  readonly windowBeforeDays: number;
  readonly windowAfterDays: number;
  readonly accountId: number | null;
  readonly expenseCategoryId: number | null;
  readonly merchantPattern: string | null;
  readonly active: boolean;
}

export interface RecurringObligationStatus {
  readonly obligation: RecurringObligation;
  readonly expectedDate: string | null;
  readonly windowStart: string | null;
  readonly windowEnd: string | null;
  readonly matchedAmountCents: number;
  readonly state: ExpectedEventState;
}

export type ExpectedIncomePlanAllocation =
  "PAYOFF" | "CUSHION" | "OBLIGATION" | "UNALLOCATED";

export interface ExpectedIncomeEvent {
  readonly id: number;
  readonly name: string;
  readonly sourceName: string | null;
  readonly incomeType: IncomeType | null;
  readonly expectedAmountCents: number;
  readonly amountToleranceCents: number;
  readonly windowStart: string | null;
  readonly windowEnd: string | null;
  readonly oneTime: boolean;
  readonly planAllocation: ExpectedIncomePlanAllocation;
  readonly active: boolean;
}

export interface ExpectedIncomeStatus {
  readonly event: ExpectedIncomeEvent;
  readonly receivedAmountCents: number;
  readonly remainingAmountCents: number;
  readonly state: ExpectedEventState;
}

export type FinanceAlertSeverity = "CRITICAL" | "WARNING" | "INFO";

export interface FinanceAlert {
  readonly code: string;
  readonly severity: FinanceAlertSeverity;
  readonly title: string;
  readonly message: string;
  readonly amountCents: number | null;
  readonly relatedId: string | null;
}

export interface PossibleDuplicateTransaction {
  readonly firstEntryUuid: string;
  readonly secondEntryUuid: string;
  readonly accountId: number;
  readonly merchant: string | null;
  readonly transactionDate: string;
  readonly amountCents: number;
  readonly firstTime: string | null;
  readonly secondTime: string | null;
}

export interface TransferInput {
  readonly sourceAccountId: number;
  readonly destinationAccountId: number;
  readonly amountCents: number;
  readonly transactionDate: string;
  readonly transactionTime: string | null;
  readonly clearingStatus?: ClearingStatus;
  readonly note?: string | null;
}

export interface SavedTransfer {
  readonly entryUuid: string;
  readonly sourceAccount: Account;
  readonly destinationAccount: Account;
  readonly amountCents: number;
  readonly clearingStatus: ClearingStatus;
}

export interface LedgerEntryRevisionInput {
  readonly transactionDate?: string;
  readonly transactionTime?: string | null;
  readonly amountCents?: number;
  readonly merchant?: string | null;
  readonly expenseCategoryId?: number | null;
  readonly accountId?: number | null;
  readonly clearingStatus?: ClearingStatus;
  readonly note?: string | null;
}

export interface BudgetBucketSummary {
  readonly code: BudgetBucketCode;
  readonly name: string;
  readonly baselineCapCents: number;
  readonly adjustedCapCents: number;
  readonly minimumFloorCents: number;
  readonly recoveryPriority: number;
  readonly spentCents: number;
  readonly pendingCents: number;
  readonly remainingCents: number;
}

export interface WeeklyBudgetSummary {
  readonly weekStart: string;
  readonly weekEnd: string;
  readonly daysRemaining: number;
  readonly completeness: BudgetCompleteness;
  readonly buckets: readonly BudgetBucketSummary[];
  readonly baselineCapCents: number;
  readonly adjustedCapCents: number;
  readonly spentCents: number;
  readonly pendingCents: number;
  readonly remainingCents: number;
  readonly spendingVarianceCents: number;
  readonly unmappedExpenseCents: number;
}

export interface IncomeExpectation {
  readonly id: number;
  readonly incomeSourceId: number;
  readonly incomeSourceName: string;
  readonly effectiveStart: string;
  readonly effectiveEnd: string | null;
  readonly expectedMinutesPerWeek: number;
  readonly expectedShiftsPerWeek: number | null;
  readonly minutesPerShift: number | null;
  readonly hourlyRateCents: number;
  readonly minimumTipCentsPerShift: number | null;
  readonly planningReserveBasisPoints: number;
  readonly notes: string | null;
}

export interface WorkSessionInput {
  readonly incomeSourceId: number;
  readonly workDate: string;
  readonly hoursWorked: number;
  readonly startTime?: string | null;
  readonly endTime?: string | null;
  readonly tipsEarnedCents: number | null;
  readonly scheduledShift?: boolean;
  readonly note?: string | null;
}

export interface SavedWorkSession {
  readonly sessionUuid: string;
  readonly incomeSourceId: number;
  readonly sourceName: string;
  readonly minutesWorked: number;
  readonly grossWageCents: number;
  readonly tipsEarnedCents: number | null;
  readonly tipIncomeEntryUuid: string | null;
}

export interface WorkSchedulePattern {
  readonly id: number;
  readonly incomeSourceId: number;
  readonly sourceName: string;
  readonly weekday: number;
  readonly expectedMinutes: number;
  readonly startTime: string | null;
  readonly effectiveStart: string;
  readonly effectiveEnd: string | null;
  readonly active: boolean;
  readonly note: string | null;
}

export interface MissedScheduledWork {
  readonly scheduleId: number;
  readonly incomeSourceId: number;
  readonly sourceName: string;
  readonly scheduledDate: string;
  readonly expectedMinutes: number;
}

export interface WorkSourceWeekSummary {
  readonly incomeSourceId: number;
  readonly sourceName: string;
  readonly expectedMinutes: number;
  readonly actualMinutes: number;
  readonly expectedShifts: number | null;
  readonly completedShifts: number;
  readonly hourlyRateCents: number;
  readonly expectedWageCents: number;
  readonly actualWageCents: number;
  readonly expectedTipCents: number;
  readonly confirmedTipCents: number;
  readonly missingTipCount: number;
  readonly tipGrossVarianceCents: number;
  readonly tipPlanningVarianceCents: number;
  readonly hoursPlanningVarianceCents: number;
  readonly expectedPlanningValueCents: number;
  readonly actualPlanningValueCents: number;
}

export interface WorkWeekSummary {
  readonly weekStart: string;
  readonly weekEnd: string;
  readonly weekClosed: boolean;
  readonly sources: readonly WorkSourceWeekSummary[];
  readonly tipsEarnedCents: number;
  readonly cashTipsHeldCents: number;
  readonly tipsDepositedCents: number;
  readonly expectedPlanningValueCents: number;
  readonly actualPlanningValueCents: number;
  readonly incomeVarianceCents: number | null;
}

export interface WeeklyPlanVarianceSummary {
  readonly id: number | null;
  readonly weekStart: string;
  readonly weekEnd: string;
  readonly reconciled: boolean;
  readonly needsRecalculation: boolean;
  readonly incomeVarianceCents: number | null;
  readonly spendingVarianceCents: number;
  readonly fixedVarianceCents: number;
  readonly otherAdjustmentsCents: number;
  readonly weeklyPlanVarianceCents: number | null;
  readonly openingUnrecoveredDeficitCents: number;
  readonly recoveredDeficitCents: number;
  readonly closingUnrecoveredDeficitCents: number;
  readonly allocatedSurplusCents: number;
  readonly unallocatedSurplusCents: number;
  readonly wprEquivalentMinutes: number;
  readonly recommendedNextWeekCapCents: number;
  readonly recommendedBudgetRecoveryCents: number;
  readonly note: string | null;
}

export interface TipAnalyticsSummary {
  readonly shiftCount: number;
  readonly totalTipsCents: number;
  readonly averageTipsPerShiftCents: number | null;
  readonly medianTipsPerShiftCents: number | null;
  readonly averageTipsPerHourCents: number | null;
  readonly minimumTipsCents: number | null;
  readonly maximumTipsCents: number | null;
  readonly belowMinimumPercent: number | null;
  readonly bestWeekday: string | null;
  readonly lowestWeekday: string | null;
  readonly fourWeekAverageCents: number | null;
  readonly currentMonthAverageCents: number | null;
  readonly byWeekday: readonly TipPeriodAnalytics[];
  readonly byMonth: readonly TipPeriodAnalytics[];
  readonly bySeason: readonly TipPeriodAnalytics[];
}

export interface TipPeriodAnalytics {
  readonly name: string;
  readonly shiftCount: number;
  readonly totalTipsCents: number;
  readonly averageTipsPerShiftCents: number;
  readonly averageTipsPerHourCents: number;
}

export type PayoffOverallStatus =
  | "ON_TRACK"
  | "AHEAD"
  | "RECOVERY_NEEDED"
  | "OFF_TRACK"
  | "NEEDS_RECONCILIATION";

export type PaymentMilestoneStatus =
  | "PLANNED"
  | "PARTIALLY_FUNDED"
  | "FUNDED"
  | "PARTIALLY_PAID"
  | "PAID"
  | "OVERDUE"
  | "SHORTFALL"
  | "SUPERSEDED";

export interface PaymentMilestoneSummary {
  readonly id: number;
  readonly dueDate: string;
  readonly originalPlannedAmountCents: number | null;
  readonly plannedAmountCents: number | null;
  readonly issuerExactPayoffRequired: boolean;
  readonly paidCents: number;
  readonly fundedCents: number;
  readonly fundingGapCents: number | null;
  readonly cumulativeTargetCents: number;
  readonly cumulativePaidCents: number;
  readonly status: PaymentMilestoneStatus;
}

export interface DebtPayoffSummary {
  readonly planId: number;
  readonly planName: string;
  readonly status: PayoffOverallStatus;
  readonly trackingStartDate: string;
  readonly targetPayoffDate: string;
  readonly latestSafePayoffDate: string;
  readonly projectedPayoffDate: string | null;
  readonly projectionIsEstimate: true;
  readonly protectedCushionCents: number;
  readonly modeledDebtCents: number;
  readonly reconciledDebtCents: number | null;
  readonly pendingDebtEffectCents: number;
  readonly debtReconciliationDifferenceCents: number | null;
  readonly debtReconciliationDate: string | null;
  readonly originalPlanTotalCents: number;
  readonly paymentsCompletedCents: number;
  readonly remainingPlannedPaymentCents: number;
  readonly nextPayment: PaymentMilestoneSummary | null;
  readonly milestones: readonly PaymentMilestoneSummary[];
}

export interface PayoffPlanConfiguration {
  readonly id: number;
  readonly name: string;
  readonly debtAccountId: number;
  readonly trackingStartDate: string;
  readonly targetPayoffDate: string;
  readonly latestSafePayoffDate: string;
  readonly protectedCushionCents: number;
  readonly planningTaxReserveBasisPoints: number;
}

export interface PayoffPlanConfigurationInput {
  readonly name: string;
  readonly trackingStartDate: string;
  readonly targetPayoffDate: string;
  readonly latestSafePayoffDate: string;
  readonly protectedCushionCents: number;
  readonly planningTaxReserveBasisPoints: number;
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
  readonly weeklyBudget: WeeklyBudgetSummary;
  readonly workWeek: WorkWeekSummary;
  readonly tipAnalytics: TipAnalyticsSummary;
  readonly debtPayoff: DebtPayoffSummary;
  readonly planVariance: WeeklyPlanVarianceSummary;
  readonly accounts: readonly AccountReconciliationSummary[];
  readonly safeToPay: SafeToPaySummary;
  readonly stalePending: readonly StalePendingTransaction[];
  readonly expectedIncome: readonly ExpectedIncomeStatus[];
  readonly alerts: readonly FinanceAlert[];
  readonly debtPaymentsCents: number;
  readonly transfersCents: number;
  readonly spendingAnalytics: SpendingAnalyticsSummary;
  readonly workAnalytics: readonly WorkSourceAnalytics[];
  readonly payoffAnalytics: PayoffAnalyticsSummary;
  readonly recentTransactions: readonly RecentTransaction[];
}

export interface NamedAmount {
  readonly name: string;
  readonly amountCents: number;
}

export interface MerchantAnalytics {
  readonly merchant: string;
  readonly transactionCount: number;
  readonly totalSpentCents: number;
  readonly averageTransactionCents: number;
}

export interface ItemAnalytics {
  readonly normalizedDescription: string;
  readonly exampleDescription: string;
  readonly purchaseCount: number;
  readonly totalQuantity: number;
  readonly totalSpentCents: number;
  readonly averageLineTotalCents: number;
  readonly minimumUnitPriceCents: number | null;
  readonly maximumUnitPriceCents: number | null;
}

export interface BudgetAdherenceAnalytics {
  readonly trackedWeekCount: number;
  readonly overBudgetWeekCount: number;
  readonly overBudgetPercent: number | null;
  readonly averageWeeklySurplusCents: number | null;
  readonly averageWeeklyDeficitCents: number | null;
}

export interface SpendingAnalyticsSummary {
  readonly byCategory: readonly NamedAmount[];
  readonly byBudgetBucket: readonly NamedAmount[];
  readonly byWeekday: readonly NamedAmount[];
  readonly byWeek: readonly NamedAmount[];
  readonly byMonth: readonly NamedAmount[];
  readonly bySeason: readonly NamedAmount[];
  readonly averageTransactionCents: number | null;
  readonly largestPurchases: readonly NamedAmount[];
  readonly highestSpendMerchants: readonly MerchantAnalytics[];
  readonly mostFrequentMerchants: readonly MerchantAnalytics[];
  readonly topItems: readonly ItemAnalytics[];
  readonly budgetAdherence: BudgetAdherenceAnalytics;
}

export interface WorkSourceAnalytics {
  readonly sourceName: string;
  readonly sessionCount: number;
  readonly totalMinutes: number;
  readonly grossWageCents: number;
  readonly tipsCents: number;
  readonly combinedGrossCents: number;
  readonly grossPerHourCents: number | null;
  readonly tipsPerHourCents: number | null;
  readonly combinedPerHourCents: number | null;
}

export interface PayoffAnalyticsSummary {
  readonly originalTargetDate: string;
  readonly projectedTargetDate: string | null;
  readonly daysAheadOfPlan: number | null;
  readonly originalPlannedPaymentsCents: number;
  readonly actualPaymentsCents: number;
  readonly cumulativeIncomeVarianceCents: number;
  readonly cumulativeSpendingVarianceCents: number;
  readonly cumulativePlanVarianceCents: number;
  readonly payoffSurplusAllocationsCents: number;
  readonly milestoneReductionCents: number;
  readonly estimatedInterestAvoidedCents: null;
}

export interface RecentTransaction {
  readonly entryUuid: string;
  readonly transactionDate: string;
  readonly displayName: string;
  readonly accountName: string;
  readonly type: "EXPENSE" | "INCOME" | "TRANSFER";
  readonly categoryName: string | null;
  readonly budgetBucket: string | null;
  readonly amountCents: number;
  readonly clearingStatus: ClearingStatus;
}
