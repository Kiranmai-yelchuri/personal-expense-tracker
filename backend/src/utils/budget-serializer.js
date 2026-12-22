import { formatPaiseToRupees } from "./money.js";
import { formatMonthOnly } from "./dates.js";
import { computeBudgetDerivedValues } from "./budget-calculations.js";

/**
 * Serialize a Prisma Budget record and its calculated spending into JSON-safe fields.
 * Never exposes userId or raw BigInt values.
 */
export function serializeBudget(budget, spentPaise = 0n) {
  const derived = computeBudgetDerivedValues(budget.amountPaise, spentPaise);

  return {
    id: budget.id,
    category: budget.category,
    month: formatMonthOnly(budget.month),
    amount: formatPaiseToRupees(budget.amountPaise),
    spent: formatPaiseToRupees(derived.spentPaise),
    remaining: formatPaiseToRupees(derived.remainingPaise),
    exceeded: formatPaiseToRupees(derived.exceededPaise),
    usagePercentage: derived.usagePercentage,
    status: derived.status,
    createdAt: budget.createdAt instanceof Date ? budget.createdAt.toISOString() : budget.createdAt,
    updatedAt: budget.updatedAt instanceof Date ? budget.updatedAt.toISOString() : budget.updatedAt
  };
}
