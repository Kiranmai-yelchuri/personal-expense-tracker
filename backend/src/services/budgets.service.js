import { BUDGET_CATEGORIES, BUDGET_STATUSES } from "../config/budgets.js";
import {
  parseMonthToUtcStart,
  getNextMonthUtcStart,
  formatMonthOnly
} from "../utils/dates.js";
import { formatPaiseToRupees } from "../utils/money.js";
import { computeBudgetDerivedValues } from "../utils/budget-calculations.js";
import { serializeBudget } from "../utils/budget-serializer.js";
import { runWithSerializationRetry } from "../utils/prisma-retry.js";

export class BudgetError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = "BudgetError";
    this.status = status;
    this.code = code;
  }
}

async function getCategorySpendingPaise(txClient, userId, category, monthStart, nextMonthStart) {
  const agg = await txClient.transaction.aggregate({
    where: {
      userId,
      type: "expense",
      category,
      date: {
        gte: monthStart,
        lt: nextMonthStart
      }
    },
    _sum: {
      amountPaise: true
    }
  });

  return agg._sum.amountPaise ?? 0n;
}

function compareBudgetCategoryOrder(a, b) {
  const indexA = BUDGET_CATEGORIES.indexOf(a.category);
  const indexB = BUDGET_CATEGORIES.indexOf(b.category);

  if (indexA !== -1 && indexB !== -1 && indexA !== indexB) {
    return indexA - indexB;
  }
  if (indexA !== -1 && indexB === -1) {
    return -1;
  }
  if (indexA === -1 && indexB !== -1) {
    return 1;
  }
  return a.category.localeCompare(b.category);
}

export async function createBudget(userId, data, { prisma }) {
  const monthStart = parseMonthToUtcStart(data.month);
  const nextMonthStart = getNextMonthUtcStart(data.month);

  try {
    return await runWithSerializationRetry(() =>
      prisma.$transaction(
        async (txClient) => {
          const created = await txClient.budget.create({
            data: {
              userId,
              category: data.category,
              month: monthStart,
              amountPaise: data.amountPaise
            }
          });

          const spentPaise = await getCategorySpendingPaise(
            txClient,
            userId,
            data.category,
            monthStart,
            nextMonthStart
          );

          return serializeBudget(created, spentPaise);
        },
        { isolationLevel: "RepeatableRead" }
      )
    );
  } catch (error) {
    if (error?.code === "P2002") {
      throw new BudgetError(
        409,
        "BUDGET_ALREADY_EXISTS",
        "A budget for this category and month already exists."
      );
    }
    throw error;
  }
}

export async function listBudgets(userId, query, { prisma }) {
  const monthStart = parseMonthToUtcStart(query.month);
  const nextMonthStart = getNextMonthUtcStart(query.month);

  return prisma.$transaction(
    async (txClient) => {
      const budgets = await txClient.budget.findMany({
        where: {
          userId,
          month: monthStart
        }
      });

      const groupedSpending = await txClient.transaction.groupBy({
        by: ["category"],
        where: {
          userId,
          type: "expense",
          date: {
            gte: monthStart,
            lt: nextMonthStart
          }
        },
        _sum: {
          amountPaise: true
        }
      });

      const spentByCategory = new Map();
      for (const row of groupedSpending) {
        spentByCategory.set(row.category, row._sum.amountPaise ?? 0n);
      }

      const sortedBudgets = [...budgets].sort(compareBudgetCategoryOrder);

      let totalBudgetPaise = 0n;
      let totalSpentPaise = 0n;
      let totalRemainingPaise = 0n;
      let totalExceededPaise = 0n;
      const statusCounts = {
        [BUDGET_STATUSES.WITHIN]: 0,
        [BUDGET_STATUSES.APPROACHING]: 0,
        [BUDGET_STATUSES.EXHAUSTED]: 0,
        [BUDGET_STATUSES.OVER]: 0
      };

      const serializedBudgets = sortedBudgets.map((budget) => {
        const spentPaise = spentByCategory.get(budget.category) ?? 0n;
        const derived = computeBudgetDerivedValues(budget.amountPaise, spentPaise);

        totalBudgetPaise += budget.amountPaise;
        totalSpentPaise += derived.spentPaise;
        totalRemainingPaise += derived.remainingPaise;
        totalExceededPaise += derived.exceededPaise;
        statusCounts[derived.status] += 1;

        return serializeBudget(budget, spentPaise);
      });

      return {
        month: query.month,
        budgets: serializedBudgets,
        summary: {
          totalBudget: formatPaiseToRupees(totalBudgetPaise),
          totalSpent: formatPaiseToRupees(totalSpentPaise),
          totalRemaining: formatPaiseToRupees(totalRemainingPaise),
          totalExceeded: formatPaiseToRupees(totalExceededPaise),
          budgetCount: serializedBudgets.length,
          statusCounts
        }
      };
    },
    { isolationLevel: "RepeatableRead" }
  );
}

export async function getBudgetById(userId, budgetId, { prisma }) {
  return prisma.$transaction(
    async (txClient) => {
      const budget = await txClient.budget.findFirst({
        where: {
          id: budgetId,
          userId
        }
      });

      if (!budget) {
        throw new BudgetError(404, "BUDGET_NOT_FOUND", "Budget not found.");
      }

      const monthStr = formatMonthOnly(budget.month);
      const monthStart = parseMonthToUtcStart(monthStr);
      const nextMonthStart = getNextMonthUtcStart(monthStr);

      const spentPaise = await getCategorySpendingPaise(
        txClient,
        userId,
        budget.category,
        monthStart,
        nextMonthStart
      );

      return serializeBudget(budget, spentPaise);
    },
    { isolationLevel: "RepeatableRead" }
  );
}

export async function updateBudget(userId, budgetId, data, { prisma }) {
  return runWithSerializationRetry(() =>
    prisma.$transaction(
      async (txClient) => {
        const updateResult = await txClient.budget.updateMany({
          where: {
            id: budgetId,
            userId
          },
          data: {
            amountPaise: data.amountPaise
          }
        });

        if (updateResult.count === 0) {
          throw new BudgetError(404, "BUDGET_NOT_FOUND", "Budget not found.");
        }

        const updated = await txClient.budget.findFirst({
          where: {
            id: budgetId,
            userId
          }
        });

        const monthStr = formatMonthOnly(updated.month);
        const monthStart = parseMonthToUtcStart(monthStr);
        const nextMonthStart = getNextMonthUtcStart(monthStr);

        const spentPaise = await getCategorySpendingPaise(
          txClient,
          userId,
          updated.category,
          monthStart,
          nextMonthStart
        );

        return serializeBudget(updated, spentPaise);
      },
      { isolationLevel: "RepeatableRead" }
    )
  );
}

export async function deleteBudget(userId, budgetId, { prisma }) {
  const deleteResult = await prisma.budget.deleteMany({
    where: {
      id: budgetId,
      userId
    }
  });

  if (deleteResult.count === 0) {
    throw new BudgetError(404, "BUDGET_NOT_FOUND", "Budget not found.");
  }
}
