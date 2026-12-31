import { Notice, Platform, Plugin } from "obsidian";
import { AccountService } from "./accounts/account-service";
import { RecentTransactionService } from "./analytics/recent-transaction-service";
import { AccountReconciliationService } from "./accounts/account-reconciliation-service";
import { TransferService } from "./accounts/transfer-service";
import { BudgetMappingService } from "./budget/budget-mapping-service";
import { BudgetService } from "./budget/budget-service";
import { captureReceiptFile } from "./camera/camera";
import { COMMANDS } from "./commands";
import { DashboardFile } from "./dashboard/dashboard-file";
import { FinancePlanService } from "./dashboard/finance-plan-service";
import {
  DashboardService,
  renderDashboard,
} from "./dashboard/dashboard-service";
import { FinanceDatabase } from "./database/database";
import { LedgerEntryService } from "./database/ledger-entry-service";
import { createSqlJsFactory } from "./database/sql-loader";
import { ObsidianBinaryStore } from "./database/store";
import { localDateTime } from "./dates";
import { DepositService } from "./deposit/deposit-service";
import { ExpenseCategoryService } from "./expense/category-service";
import { ExpenseService } from "./expense/expense-service";
import { MerchantService } from "./expense/merchant-service";
import { CanvasImagePreprocessor } from "./ocr/preprocessing";
import { ReceiptProcessor } from "./ocr/receipt-processor";
import {
  LocalTesseractOcr,
  type TesseractCoreVariant,
} from "./ocr/tesseract-ocr";
import { canWriteFinancialDatabase } from "./platform";
import { PayoffPlanService } from "./payoff/payoff-plan-service";
import { FinanceLedgerSettingsTab } from "./settings";
import { SourceService } from "./sources/source-service";
import { IncomeExpectationService } from "./work/income-expectation-service";
import { WorkSessionService } from "./work/work-session-service";
import { WorkScheduleService } from "./work/work-schedule-service";
import { PlanVarianceService } from "./variance/plan-variance-service";
import { ExpectedEventService } from "./obligations/expected-event-service";
import { IncomeType } from "./types";
import { AccountOpeningModal } from "./ui/account-opening-modal";
import { AccountReconciliationModal } from "./ui/account-reconciliation-modal";
import { BudgetMappingModal } from "./ui/budget-mapping-modal";
import { DashboardModal } from "./ui/dashboard-modal";
import { DebtReconciliationModal } from "./ui/debt-reconciliation-modal";
import { DepositModal } from "./ui/deposit-modal";
import { ExpenseEntryChoiceModal } from "./ui/expense-entry-choice-modal";
import { ExpectedEventsModal } from "./ui/expected-events-modal";
import { ItemizedExpenseModal } from "./ui/itemized-expense-modal";
import { IncomeExpectationModal } from "./ui/income-expectation-modal";
import { ManualTransactionModal } from "./ui/manual-transaction-modal";
import { MonthlyPlanModal } from "./ui/monthly-plan-modal";
import { PayoffPlanModal } from "./ui/payoff-plan-modal";
import { RecentTransactionsModal } from "./ui/recent-transactions-modal";
import { SourceManagerModal } from "./ui/source-manager-modal";
import { TransferModal, type TransferMode } from "./ui/transfer-modal";
import { TipEntryModal } from "./ui/tip-entry-modal";
import { TransactionEditorModal } from "./ui/transaction-editor-modal";
import { WeeklyBudgetModal } from "./ui/weekly-budget-modal";
import {
  WeekVarianceModal,
  type WeekVarianceMode,
} from "./ui/week-variance-modal";
import {
  WorkSessionModal,
  type WorkSessionMode,
} from "./ui/work-session-modal";
import { WorkScheduleModal } from "./ui/work-schedule-modal";

export default class FinanceLedgerPlugin extends Plugin {
  private database: FinanceDatabase | null = null;
  private sources: SourceService | null = null;
  private deposits: DepositService | null = null;
  private categories: ExpenseCategoryService | null = null;
  private expenses: ExpenseService | null = null;
  private merchants: MerchantService | null = null;
  private receipts: ReceiptProcessor | null = null;
  private ocr: LocalTesseractOcr | null = null;
  private dashboard: DashboardService | null = null;
  private dashboardFile: DashboardFile | null = null;
  private plans: FinancePlanService | null = null;
  private accounts: AccountService | null = null;
  private transfers: TransferService | null = null;
  private budgets: BudgetService | null = null;
  private budgetMappings: BudgetMappingService | null = null;
  private expectations: IncomeExpectationService | null = null;
  private workSessions: WorkSessionService | null = null;
  private payoff: PayoffPlanService | null = null;
  private variance: PlanVarianceService | null = null;
  private reconciliation: AccountReconciliationService | null = null;
  private expectedEvents: ExpectedEventService | null = null;
  private workSchedules: WorkScheduleService | null = null;
  private recentTransactions: RecentTransactionService | null = null;
  private ledgerEntries: LedgerEntryService | null = null;
  private initialization: Promise<void> | null = null;

  get isWriter(): boolean {
    return canWriteFinancialDatabase({
      ios: Platform.isIosApp,
      mobile: Platform.isMobileApp,
    });
  }

  get sourceService(): SourceService {
    if (this.sources === null) throw new Error("Finance Ledger is not ready.");
    return this.sources;
  }

  override async onload(): Promise<void> {
    this.registerCommands();
    this.addSettingTab(new FinanceLedgerSettingsTab(this.app, this));
    this.addRibbonIcon("camera", "Scan receipt", () => {
      void this.openPurchaseFlow();
    });
    this.addRibbonIcon("circle-dollar-sign", "Log deposit", () => {
      void this.openDeposit(null);
    });
    this.addRibbonIcon("pencil", "Log manual transaction", () => {
      void this.openManualTransaction();
    });
    this.initialization = this.initializeServices();
    try {
      await this.initialization;
    } catch (error) {
      new Notice(
        `Finance Ledger could not initialize: ${errorMessage(error)}`,
        12_000,
      );
    }
  }

  override onunload(): void {
    if (this.ocr !== null) {
      void this.ocr.terminate().catch((error: unknown) => {
        console.error(
          "Finance Ledger could not terminate its OCR worker.",
          error,
        );
      });
    }
  }

  ready(): Promise<void> {
    return (
      this.initialization ??
      Promise.reject(new Error("Finance Ledger has not loaded."))
    );
  }

  private async initializeServices(): Promise<void> {
    const store = new ObsidianBinaryStore(this.app.vault.adapter);
    const sqlFactory = createSqlJsFactory(() =>
      store.readBinary(this.assetPath("assets/sql.js/sql-wasm.wasm")),
    );
    this.database = new FinanceDatabase(sqlFactory, store, this.isWriter);
    await this.database.initialize();
    this.sources = new SourceService(this.database);
    this.accounts = new AccountService(this.database);
    this.transfers = new TransferService(this.database, this.accounts);
    this.budgets = new BudgetService(this.database);
    this.budgetMappings = new BudgetMappingService(this.database);
    this.expectations = new IncomeExpectationService(
      this.database,
      this.sources,
    );
    this.workSessions = new WorkSessionService(
      this.database,
      this.sources,
      this.expectations,
    );
    this.payoff = new PayoffPlanService(this.database);
    this.variance = new PlanVarianceService(this.database, {
      budgets: this.budgets,
      work: this.workSessions,
    });
    this.reconciliation = new AccountReconciliationService(
      this.database,
      this.budgets,
    );
    this.expectedEvents = new ExpectedEventService(this.database);
    this.workSchedules = new WorkScheduleService(this.database, this.sources);
    this.recentTransactions = new RecentTransactionService(this.database);
    this.ledgerEntries = new LedgerEntryService(this.database);
    if (this.isWriter) await this.expectations.ensureBaselineExpectations();
    this.deposits = new DepositService(this.database, this.sources);
    this.categories = new ExpenseCategoryService(this.database);
    this.merchants = new MerchantService(this.database);
    this.expenses = new ExpenseService(
      this.database,
      this.categories,
      this.merchants,
    );
    this.ocr = new LocalTesseractOcr({
      loadWorker: () =>
        store.readBinary(this.assetPath("assets/tesseract/worker.min.js")),
      loadCore: (variant: TesseractCoreVariant) =>
        store.readBinary(
          this.assetPath(
            variant === "simd"
              ? "assets/tesseract/core/tesseract-core-simd-lstm.wasm.js"
              : "assets/tesseract/core/tesseract-core-lstm.wasm.js",
          ),
        ),
      loadLanguage: () =>
        store.readBinary(
          this.assetPath("assets/tesseract/lang/eng.traineddata.gz"),
        ),
    });
    this.receipts = new ReceiptProcessor(
      new CanvasImagePreprocessor(),
      this.ocr,
    );
    this.dashboard = new DashboardService(this.database);
    this.dashboardFile = new DashboardFile(this.app.vault);
    this.plans = new FinancePlanService(this.database);
    if (this.isWriter) {
      try {
        await this.refreshDashboard(true);
      } catch (error) {
        new Notice(
          `Finance Ledger initialized, but the dashboard could not refresh: ${errorMessage(error)}`,
        );
      }
    }
  }

  private registerCommands(): void {
    this.addCommand({
      ...COMMANDS.scanReceipt,
      callback: () => {
        void this.openPurchaseFlow();
      },
    });
    this.addCommand({
      ...COMMANDS.logManualTransaction,
      callback: () => {
        void this.openManualTransaction();
      },
    });
    this.addCommand({
      ...COMMANDS.logDeposit,
      callback: () => {
        void this.openDeposit(null);
      },
    });
    this.addCommand({
      ...COMMANDS.logWorkDeposit,
      callback: () => {
        void this.openDeposit(IncomeType.Work);
      },
    });
    this.addCommand({
      ...COMMANDS.logTipDeposit,
      callback: () => {
        void this.openDeposit(IncomeType.Tip);
      },
    });
    this.addCommand({
      ...COMMANDS.transferMoney,
      callback: () => {
        void this.openTransfer("transfer");
      },
    });
    this.addCommand({
      ...COMMANDS.payCreditCard,
      callback: () => {
        void this.openTransfer("credit-card-payment");
      },
    });
    this.addCommand({
      ...COMMANDS.reconcileCreditCard,
      callback: () => {
        void this.openDebtReconciliation();
      },
    });
    this.addCommand({
      ...COMMANDS.reconcileWeek,
      callback: () => {
        void this.openWeekVariance("reconcile");
      },
    });
    this.addCommand({
      ...COMMANDS.reviewCurrentWeek,
      callback: () => {
        void this.openWeekVariance("review");
      },
    });
    this.addCommand({
      ...COMMANDS.reviewRecentTransactions,
      callback: () => {
        void this.openRecentTransactions();
      },
    });
    this.addCommand({
      ...COMMANDS.editTransactions,
      callback: () => {
        void this.openTransactionEditor();
      },
    });
    this.addCommand({
      ...COMMANDS.openDashboard,
      callback: () => {
        void this.openDashboard();
      },
    });
    this.addCommand({
      ...COMMANDS.configureMonthlyPlan,
      callback: () => {
        void this.openMonthlyPlan();
      },
    });
    this.addCommand({
      ...COMMANDS.configurePayoffPlan,
      callback: () => {
        void this.openPayoffPlan();
      },
    });
    this.addCommand({
      ...COMMANDS.manageSources,
      callback: () => {
        void this.openSources();
      },
    });
    this.addCommand({
      ...COMMANDS.configureAccounts,
      callback: () => {
        void this.openAccounts();
      },
    });
    this.addCommand({
      ...COMMANDS.reconcileAccount,
      callback: () => {
        void this.openAccountReconciliation();
      },
    });
    this.addCommand({
      ...COMMANDS.configureWeeklyBudget,
      callback: () => {
        void this.openWeeklyBudget();
      },
    });
    this.addCommand({
      ...COMMANDS.manageBudgetMappings,
      callback: () => {
        void this.openBudgetMappings();
      },
    });
    this.addCommand({
      ...COMMANDS.logWorkSession,
      callback: () => {
        void this.openWorkSession("generic");
      },
    });
    this.addCommand({
      ...COMMANDS.logThriveShift,
      callback: () => {
        void this.openWorkSession("thrive");
      },
    });
    this.addCommand({
      ...COMMANDS.logWprWork,
      callback: () => {
        void this.openWorkSession("wpr");
      },
    });
    this.addCommand({
      ...COMMANDS.logTipEarnings,
      callback: () => {
        void this.openTipEarnings();
      },
    });
    this.addCommand({
      ...COMMANDS.configureIncomeExpectations,
      callback: () => {
        void this.openIncomeExpectations();
      },
    });
    this.addCommand({
      ...COMMANDS.configureRecurringObligations,
      callback: () => {
        void this.openExpectedEvents();
      },
    });
    this.addCommand({
      ...COMMANDS.configureWorkSchedule,
      callback: () => {
        void this.openWorkSchedule();
      },
    });
  }

  private async openPurchaseFlow(): Promise<void> {
    if (!this.requireWriter()) return;
    try {
      await this.ready();
      new ExpenseEntryChoiceModal(
        this.app,
        () => {
          void this.captureAndReviewReceipt();
        },
        () => {
          this.openItemizedExpense(null);
        },
      ).open();
    } catch (error) {
      new Notice(errorMessage(error), 10_000);
    }
  }

  private async captureAndReviewReceipt(): Promise<void> {
    try {
      const file = await captureReceiptFile();
      if (file === null) return;
      const notice = new Notice("Processing receipt locally…", 0);
      try {
        const result = await this.requireReceipts().process(
          file,
          (progress) => {
            notice.setMessage(progressMessage(progress));
          },
        );
        notice.hide();
        this.openItemizedExpense(result);
      } catch (error) {
        notice.hide();
        throw error;
      }
    } catch (error) {
      new Notice(errorMessage(error), 10_000);
    }
  }

  private openItemizedExpense(
    scanned: Awaited<ReturnType<ReceiptProcessor["process"]>> | null,
  ): void {
    new ItemizedExpenseModal(
      this.app,
      this.requireExpenses(),
      this.requireCategories(),
      this.requireMerchants(),
      scanned,
      () => this.refreshDashboard(true).then(() => undefined),
    ).open();
  }

  private async openDeposit(type: IncomeType | null): Promise<void> {
    if (!this.requireWriter()) return;
    try {
      await this.ready();
      new DepositModal(
        this.app,
        this.requireDeposits(),
        this.sourceService,
        type,
        () => this.refreshDashboard(true).then(() => undefined),
      ).open();
    } catch (error) {
      new Notice(errorMessage(error));
    }
  }

  private async openManualTransaction(): Promise<void> {
    if (!this.requireWriter()) return;
    try {
      await this.ready();
      new ManualTransactionModal(
        this.app,
        this.requireExpenses(),
        this.requireCategories(),
        () => this.refreshDashboard(true).then(() => undefined),
      ).open();
    } catch (error) {
      new Notice(errorMessage(error));
    }
  }

  private async openTransfer(mode: TransferMode): Promise<void> {
    if (!this.requireWriter()) return;
    try {
      await this.ready();
      new TransferModal(
        this.app,
        this.requireAccounts(),
        this.requireTransfers(),
        mode,
        () => this.refreshDashboard(true).then(() => undefined),
      ).open();
    } catch (error) {
      new Notice(errorMessage(error));
    }
  }

  private async openAccounts(): Promise<void> {
    if (!this.requireWriter()) return;
    try {
      await this.ready();
      new AccountOpeningModal(this.app, this.requireAccounts(), () =>
        this.refreshDashboard(true).then(() => undefined),
      ).open();
    } catch (error) {
      new Notice(errorMessage(error));
    }
  }

  private async openAccountReconciliation(): Promise<void> {
    if (!this.requireWriter()) return;
    try {
      await this.ready();
      new AccountReconciliationModal(
        this.app,
        this.requireReconciliation(),
        () => this.refreshDashboard(true).then(() => undefined),
      ).open();
    } catch (error) {
      new Notice(errorMessage(error));
    }
  }

  private async openDebtReconciliation(): Promise<void> {
    if (!this.requireWriter()) return;
    try {
      await this.ready();
      new DebtReconciliationModal(this.app, this.requirePayoff(), () =>
        this.refreshDashboard(true).then(() => undefined),
      ).open();
    } catch (error) {
      new Notice(errorMessage(error));
    }
  }

  private async openPayoffPlan(): Promise<void> {
    if (!this.requireWriter()) return;
    try {
      await this.ready();
      new PayoffPlanModal(this.app, this.requirePayoff(), () =>
        this.refreshDashboard(true).then(() => undefined),
      ).open();
    } catch (error) {
      new Notice(errorMessage(error));
    }
  }

  private async openWeekVariance(mode: WeekVarianceMode): Promise<void> {
    if (!this.requireWriter()) return;
    try {
      await this.ready();
      new WeekVarianceModal(this.app, this.requireVariance(), mode, () =>
        this.refreshDashboard(true).then(() => undefined),
      ).open();
    } catch (error) {
      new Notice(errorMessage(error));
    }
  }

  private async openWeeklyBudget(): Promise<void> {
    if (!this.requireWriter()) return;
    try {
      await this.ready();
      new WeeklyBudgetModal(this.app, this.requireBudgets(), () =>
        this.refreshDashboard(true).then(() => undefined),
      ).open();
    } catch (error) {
      new Notice(errorMessage(error));
    }
  }

  private async openBudgetMappings(): Promise<void> {
    if (!this.requireWriter()) return;
    try {
      await this.ready();
      new BudgetMappingModal(this.app, this.requireBudgetMappings()).open();
    } catch (error) {
      new Notice(errorMessage(error));
    }
  }

  private async openWorkSession(mode: WorkSessionMode): Promise<void> {
    if (!this.requireWriter()) return;
    try {
      await this.ready();
      new WorkSessionModal(
        this.app,
        this.requireWorkSessions(),
        this.requireExpectations(),
        mode,
        () => this.refreshDashboard(true).then(() => undefined),
      ).open();
    } catch (error) {
      new Notice(errorMessage(error));
    }
  }

  private async openTipEarnings(): Promise<void> {
    if (!this.requireWriter()) return;
    try {
      await this.ready();
      new TipEntryModal(this.app, this.requireWorkSessions(), () =>
        this.refreshDashboard(true).then(() => undefined),
      ).open();
    } catch (error) {
      new Notice(errorMessage(error));
    }
  }

  private async openIncomeExpectations(): Promise<void> {
    if (!this.requireWriter()) return;
    try {
      await this.ready();
      new IncomeExpectationModal(this.app, this.requireExpectations(), () =>
        this.refreshDashboard(true).then(() => undefined),
      ).open();
    } catch (error) {
      new Notice(errorMessage(error));
    }
  }

  private async openExpectedEvents(): Promise<void> {
    if (!this.requireWriter()) return;
    try {
      await this.ready();
      new ExpectedEventsModal(this.app, this.requireExpectedEvents(), () =>
        this.refreshDashboard(true).then(() => undefined),
      ).open();
    } catch (error) {
      new Notice(errorMessage(error));
    }
  }

  private async openWorkSchedule(): Promise<void> {
    if (!this.requireWriter()) return;
    try {
      await this.ready();
      new WorkScheduleModal(
        this.app,
        this.requireWorkSchedules(),
        this.sourceService,
        () => this.refreshDashboard(true).then(() => undefined),
      ).open();
    } catch (error) {
      new Notice(errorMessage(error));
    }
  }

  private async openDashboard(): Promise<void> {
    try {
      await this.ready();
      const markdown = await this.refreshDashboard(this.isWriter);
      new DashboardModal(
        this.app,
        markdown,
        this.isWriter
          ? () => {
              void this.openMonthlyPlan();
            }
          : null,
      ).open();
    } catch (error) {
      new Notice(errorMessage(error));
    }
  }

  private async openRecentTransactions(): Promise<void> {
    try {
      await this.ready();
      new RecentTransactionsModal(
        this.app,
        this.requireRecentTransactions(),
      ).open();
    } catch (error) {
      new Notice(errorMessage(error));
    }
  }

  private async openTransactionEditor(): Promise<void> {
    if (!this.requireWriter()) return;
    try {
      await this.ready();
      new TransactionEditorModal(
        this.app,
        this.requireLedgerEntries(),
        this.requireCategories(),
        () => this.refreshDashboard(true).then(() => undefined),
      ).open();
    } catch (error) {
      new Notice(errorMessage(error));
    }
  }

  private async openMonthlyPlan(): Promise<void> {
    if (!this.requireWriter()) return;
    try {
      await this.ready();
      new MonthlyPlanModal(this.app, this.requirePlans(), () =>
        this.refreshDashboard(true).then(() => undefined),
      ).open();
    } catch (error) {
      new Notice(errorMessage(error));
    }
  }

  private async openSources(): Promise<void> {
    if (!this.requireWriter()) return;
    try {
      await this.ready();
      new SourceManagerModal(this.app, this.sourceService).open();
    } catch (error) {
      new Notice(errorMessage(error));
    }
  }

  private async refreshDashboard(persist: boolean): Promise<string> {
    const dashboard = this.dashboard;
    if (dashboard === null) throw new Error("Dashboard service is not ready.");
    const summary = await dashboard.summary(localDateTime().date.slice(0, 7));
    const markdown = renderDashboard(summary);
    if (persist) {
      if (this.dashboardFile === null)
        throw new Error("Dashboard file service is not ready.");
      await this.dashboardFile.write(markdown);
    }
    return markdown;
  }

  private requireWriter(): boolean {
    if (this.isWriter) return true;
    new Notice(
      "Finance Ledger is read-only on this device. Use the iPhone writer to add data.",
    );
    return false;
  }

  private requireDeposits(): DepositService {
    if (this.deposits === null)
      throw new Error("Deposit service is not ready.");
    return this.deposits;
  }

  private requireExpenses(): ExpenseService {
    if (this.expenses === null)
      throw new Error("Expense service is not ready.");
    return this.expenses;
  }

  private requireCategories(): ExpenseCategoryService {
    if (this.categories === null)
      throw new Error("Expense category service is not ready.");
    return this.categories;
  }

  private requireReceipts(): ReceiptProcessor {
    if (this.receipts === null)
      throw new Error("Receipt processor is not ready.");
    return this.receipts;
  }

  private requireMerchants(): MerchantService {
    if (this.merchants === null)
      throw new Error("Merchant service is not ready.");
    return this.merchants;
  }

  private requirePlans(): FinancePlanService {
    if (this.plans === null)
      throw new Error("Finance plan service is not ready.");
    return this.plans;
  }

  private requireAccounts(): AccountService {
    if (this.accounts === null)
      throw new Error("Account service is not ready.");
    return this.accounts;
  }

  private requireTransfers(): TransferService {
    if (this.transfers === null)
      throw new Error("Transfer service is not ready.");
    return this.transfers;
  }

  private requireBudgets(): BudgetService {
    if (this.budgets === null) throw new Error("Budget service is not ready.");
    return this.budgets;
  }

  private requireBudgetMappings(): BudgetMappingService {
    if (this.budgetMappings === null)
      throw new Error("Budget mapping service is not ready.");
    return this.budgetMappings;
  }

  private requireExpectations(): IncomeExpectationService {
    if (this.expectations === null)
      throw new Error("Income expectation service is not ready.");
    return this.expectations;
  }

  private requireWorkSessions(): WorkSessionService {
    if (this.workSessions === null)
      throw new Error("Work-session service is not ready.");
    return this.workSessions;
  }

  private requirePayoff(): PayoffPlanService {
    if (this.payoff === null)
      throw new Error("Payoff-plan service is not ready.");
    return this.payoff;
  }

  private requireVariance(): PlanVarianceService {
    if (this.variance === null)
      throw new Error("Plan-variance service is not ready.");
    return this.variance;
  }

  private requireReconciliation(): AccountReconciliationService {
    if (this.reconciliation === null)
      throw new Error("Account-reconciliation service is not ready.");
    return this.reconciliation;
  }

  private requireExpectedEvents(): ExpectedEventService {
    if (this.expectedEvents === null)
      throw new Error("Expected-event service is not ready.");
    return this.expectedEvents;
  }

  private requireWorkSchedules(): WorkScheduleService {
    if (this.workSchedules === null)
      throw new Error("Work-schedule service is not ready.");
    return this.workSchedules;
  }

  private requireRecentTransactions(): RecentTransactionService {
    if (this.recentTransactions === null)
      throw new Error("Recent-transaction service is not ready.");
    return this.recentTransactions;
  }

  private requireLedgerEntries(): LedgerEntryService {
    if (this.ledgerEntries === null)
      throw new Error("Ledger-entry service is not ready.");
    return this.ledgerEntries;
  }

  private assetPath(relativePath: string): string {
    const pluginDirectory = this.manifest.dir;
    if (pluginDirectory === undefined)
      throw new Error("Obsidian did not provide the plugin directory.");
    return `${pluginDirectory}/${relativePath}`;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Finance Ledger encountered an unexpected error.";
}

function progressMessage(progress: {
  readonly attempt: number;
  readonly totalAttempts: number;
  readonly stage: "preprocessing" | "ocr" | "parsing" | "ready";
  readonly detail?: string;
  readonly fraction?: number;
}): string {
  if (progress.stage === "preprocessing") {
    if (progress.detail === undefined) return "Processing receipt locally…";
    return `Processing receipt locally — ${progressDetail(progress)}`;
  }
  if (progress.stage !== "ocr") return "Processing receipt locally…";
  const base = `Reading receipt locally (${progress.attempt}/${progress.totalAttempts})`;
  if (progress.detail === undefined) return `${base}…`;
  return `${base} — ${progressDetail(progress)}`;
}

function progressDetail(progress: {
  readonly detail?: string;
  readonly fraction?: number;
}): string {
  const detail = (progress.detail ?? "").replace(/^./u, (value) =>
    value.toUpperCase(),
  );
  const percent =
    progress.fraction === undefined
      ? ""
      : ` ${Math.round(progress.fraction * 100).toString()}%`;
  return `${detail}${percent}`;
}
