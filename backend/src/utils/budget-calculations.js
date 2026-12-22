import { BUDGET_STATUSES } from "../config/budgets.js";
import { formatPaiseToRupees } from "./money.js";

/**
 * Determine budget status using exact BigInt paise comparisons.
 * Never uses rounded display percentages.
 */
export function calculateBudgetStatus(spentPaise, budgetPaise) {
  if (spentPaise > budgetPaise) {
    return BUDGET_STATUSES.OVER;
  }
  if (spentPaise === budgetPaise) {
    return BUDGET_STATUSES.EXHAUSTED;
  }
  if (spentPaise * 100n >= budgetPaise * 80n) {
    return BUDGET_STATUSES.APPROACHING;
  }
  return BUDGET_STATUSES.WITHIN;
}

/**
 * Calculate uncapped usage percentage using deterministic half-up integer arithmetic
 * to two decimal places (e.g. "84.00", "120.00").
 */
export function calculateUsagePercentageString(spentPaise, budgetPaise) {
  if (budgetPaise <= 0n) {
    return "0.00";
  }
  const scaledHundredths = (spentPaise * 10000n * 2n + budgetPaise) / (2n * budgetPaise);
  return formatPaiseToRupees(scaledHundredths);
}

/**
 * Compute all derived budget financial values from BigInt paise inputs.
 */
export function computeBudgetDerivedValues(budgetAmountPaise, spentPaise) {
  const remainingPaise = budgetAmountPaise > spentPaise ? budgetAmountPaise - spentPaise : 0n;
  const exceededPaise = spentPaise > budgetAmountPaise ? spentPaise - budgetAmountPaise : 0n;
  const status = calculateBudgetStatus(spentPaise, budgetAmountPaise);
  const usagePercentage = calculateUsagePercentageString(spentPaise, budgetAmountPaise);

  return {
    spentPaise,
    remainingPaise,
    exceededPaise,
    usagePercentage,
    status
  };
}
