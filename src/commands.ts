export const COMMANDS = {
  scanReceipt: { id: "scan-receipt", name: "Finance: Scan receipt" },
  logManualTransaction: {
    id: "log-manual-transaction",
    name: "Finance: Log manual transaction",
  },
  logDeposit: { id: "log-deposit", name: "Finance: Log deposit" },
  logWorkDeposit: { id: "log-work-deposit", name: "Finance: Log work deposit" },
  logTipDeposit: { id: "log-tip-deposit", name: "Finance: Log tip deposit" },
  transferMoney: { id: "transfer-money", name: "Finance: Transfer money" },
  payCreditCard: {
    id: "pay-credit-card",
    name: "Finance: Pay credit card",
  },
  reconcileCreditCard: {
    id: "reconcile-credit-card",
    name: "Finance: Reconcile credit card",
  },
  reconcileWeek: {
    id: "reconcile-week",
    name: "Finance: Reconcile week",
  },
  reviewCurrentWeek: {
    id: "review-current-week",
    name: "Finance: Review current week",
  },
  reviewRecentTransactions: {
    id: "review-recent-transactions",
    name: "Finance: Review recent transactions",
  },
  editTransactions: {
    id: "edit-transactions",
    name: "Finance: Edit or void transaction",
  },
  openDashboard: { id: "open-dashboard", name: "Finance: Open dashboard" },
  configurePayoffPlan: {
    id: "configure-payoff-plan",
    name: "Finance: Configure payoff plan",
  },
  configureMonthlyPlan: {
    id: "configure-monthly-plan",
    name: "Finance: Configure monthly plan",
  },
  manageSources: {
    id: "manage-income-sources",
    name: "Finance: Manage income sources",
  },
  configureAccounts: {
    id: "configure-accounts",
    name: "Finance: Configure accounts",
  },
  reconcileAccount: {
    id: "reconcile-account",
    name: "Finance: Reconcile account",
  },
  configureWeeklyBudget: {
    id: "configure-weekly-budget",
    name: "Finance: Configure weekly budget",
  },
  manageBudgetMappings: {
    id: "manage-budget-mappings",
    name: "Finance: Manage budget mappings",
  },
  logWorkSession: {
    id: "log-work-session",
    name: "Finance: Log work session",
  },
  logThriveShift: {
    id: "log-thrive-shift",
    name: "Finance: Log Thrive shift",
  },
  logWprWork: {
    id: "log-wpr-work",
    name: "Finance: Log WPR work",
  },
  logTipEarnings: {
    id: "log-tip-earnings",
    name: "Finance: Log tip earnings",
  },
  configureIncomeExpectations: {
    id: "configure-income-expectations",
    name: "Finance: Configure income expectations",
  },
  configureRecurringObligations: {
    id: "configure-recurring-obligations",
    name: "Finance: Configure recurring obligations",
  },
  configureWorkSchedule: {
    id: "configure-work-schedule",
    name: "Finance: Configure work schedule",
  },
} as const;
