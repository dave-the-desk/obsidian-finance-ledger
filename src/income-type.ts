import { IncomeType } from "./types";

const INCOME_TYPE_VALUES: readonly number[] = [
  IncomeType.Work,
  IncomeType.Tip,
  IncomeType.Reimbursement,
  IncomeType.Freelance,
  IncomeType.Gift,
  IncomeType.Refund,
  IncomeType.Other,
];

export function isIncomeType(value: number): value is IncomeType {
  return INCOME_TYPE_VALUES.includes(value);
}

export function incomeTypeLabel(type: IncomeType): string {
  switch (type) {
    case IncomeType.Work:
      return "Work";
    case IncomeType.Tip:
      return "Tip";
    case IncomeType.Reimbursement:
      return "Reimbursement";
    case IncomeType.Freelance:
      return "Freelance";
    case IncomeType.Gift:
      return "Gift";
    case IncomeType.Refund:
      return "Refund";
    case IncomeType.Other:
      return "Other";
  }
}

export function allIncomeTypes(): readonly IncomeType[] {
  return INCOME_TYPE_VALUES.filter(isIncomeType);
}
