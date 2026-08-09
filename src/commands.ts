export const COMMANDS = {
  scanReceipt: { id: "scan-receipt", name: "Finance: Scan receipt" },
  logManualTransaction: {
    id: "log-manual-transaction",
    name: "Finance: Log manual transaction",
  },
  logDeposit: { id: "log-deposit", name: "Finance: Log deposit" },
  logWorkDeposit: { id: "log-work-deposit", name: "Finance: Log work deposit" },
  logTipDeposit: { id: "log-tip-deposit", name: "Finance: Log tip deposit" },
  openDashboard: { id: "open-dashboard", name: "Finance: Open dashboard" },
  configureMonthlyPlan: {
    id: "configure-monthly-plan",
    name: "Finance: Configure monthly plan",
  },
  manageSources: {
    id: "manage-income-sources",
    name: "Finance: Manage income sources",
  },
} as const;
