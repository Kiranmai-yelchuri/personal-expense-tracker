import { Prisma } from "@prisma/client";
import { formatPaiseToRupees } from "./money.js";
import { formatDateOnly } from "./dates.js";
import {
  enumerateMonthsBetween,
  enumerateDaysBetween,
  getDayDifferenceInclusive
} from "./analytics-periods.js";
import { CATEGORIES_BY_TYPE } from "../config/transactions.js";

const EXPENSE_CATEGORY_ORDER = CATEGORIES_BY_TYPE.expense;
const MAX_DAILY_TREND_SPAN_DAYS = 31;

function compareCategories(a, b) {
  if (b.amountPaise !== a.amountPaise) {
    return b.amountPaise > a.amountPaise ? 1 : -1;
  }
  const idxA = EXPENSE_CATEGORY_ORDER.indexOf(a.category);
  const idxB = EXPENSE_CATEGORY_ORDER.indexOf(b.category);
  if (idxA !== -1 && idxB !== -1 && idxA !== idxB) {
    return idxA - idxB;
  }
  return a.category.localeCompare(b.category);
}

/**
 * Query monthly income and expense totals directly in PostgreSQL using parameterized SQL.
 * Returns a Map keyed by "YYYY-MM" -> { incomePaise: BigInt, expensePaise: BigInt }.
 */
export async function queryMonthlyBucketsFromDb(txClient, userId, startDateUtc, exclusiveEndUtc) {
  const dateFilter =
    startDateUtc && exclusiveEndUtc
      ? Prisma.sql`AND date >= ${startDateUtc}::date AND date < ${exclusiveEndUtc}::date`
      : Prisma.empty;

  const rows = await txClient.$queryRaw`
    SELECT
      TO_CHAR(DATE_TRUNC('month', date), 'YYYY-MM') AS month,
      type,
      SUM(amount_paise)::TEXT AS total_paise
    FROM transactions
    WHERE user_id = ${userId}::uuid
      ${dateFilter}
    GROUP BY 1, 2
    ORDER BY 1 ASC
  `;

  const monthMap = new Map();
  for (const row of rows) {
    const entry = monthMap.get(row.month) || { incomePaise: 0n, expensePaise: 0n };
    const paise = BigInt(row.total_paise || "0");
    if (row.type === "income") {
      entry.incomePaise += paise;
    } else if (row.type === "expense") {
      entry.expensePaise += paise;
    }
    monthMap.set(row.month, entry);
  }
  return monthMap;
}

export function formatMonthlyOverviewFromMap(monthMap, fromDateStr, toDateStr) {
  if (!fromDateStr || !toDateStr) {
    return [];
  }
  const months = enumerateMonthsBetween(fromDateStr, toDateStr);
  return months.map((month) => {
    const entry = monthMap.get(month) || { incomePaise: 0n, expensePaise: 0n };
    return {
      month,
      income: formatPaiseToRupees(entry.incomePaise),
      expenses: formatPaiseToRupees(entry.expensePaise)
    };
  });
}

export function formatCategoryGroups(categoryGroups = []) {
  return categoryGroups
    .map((row) => ({
      category: row.category,
      amountPaise: row._sum?.amountPaise ?? 0n
    }))
    .filter((item) => item.amountPaise > 0n)
    .sort(compareCategories)
    .map(({ category, amountPaise }) => ({
      category,
      amount: formatPaiseToRupees(amountPaise)
    }));
}

export function formatPaymentMethodGroups(paymentGroups = []) {
  return paymentGroups
    .map((row) => ({
      paymentMethod:
        typeof row.paymentMethod === "string" && row.paymentMethod.trim()
          ? row.paymentMethod.trim()
          : "Not specified",
      amountPaise: row._sum?.amountPaise ?? 0n
    }))
    .filter((item) => item.amountPaise > 0n)
    .reduce((acc, item) => {
      const existing = acc.get(item.paymentMethod) ?? 0n;
      acc.set(item.paymentMethod, existing + item.amountPaise);
      return acc;
    }, new Map());
}

export function sortAndSerializePaymentMethodMap(methodMap) {
  return Array.from(methodMap.entries())
    .map(([paymentMethod, amountPaise]) => ({ paymentMethod, amountPaise }))
    .sort((a, b) => {
      if (b.amountPaise !== a.amountPaise) {
        return b.amountPaise > a.amountPaise ? 1 : -1;
      }
      return a.paymentMethod.localeCompare(b.paymentMethod);
    })
    .map(({ paymentMethod, amountPaise }) => ({
      paymentMethod,
      amount: formatPaiseToRupees(amountPaise)
    }));
}

export async function querySpendingTrendFromDb(
  txClient,
  userId,
  where,
  fromDateStr,
  toDateStr,
  expenseCount,
  monthlyOverview
) {
  if (expenseCount === 0 || !fromDateStr || !toDateStr) {
    return {
      granularity: "month",
      points: []
    };
  }

  const daySpan = getDayDifferenceInclusive(fromDateStr, toDateStr);
  if (daySpan <= MAX_DAILY_TREND_SPAN_DAYS) {
    const dailyGroups = await txClient.transaction.groupBy({
      by: ["date"],
      where: { ...where, type: "expense" },
      _sum: { amountPaise: true }
    });

    const dayKeys = enumerateDaysBetween(fromDateStr, toDateStr);
    const dayMap = new Map(dayKeys.map((d) => [d, 0n]));
    for (const row of dailyGroups) {
      const d = formatDateOnly(row.date);
      if (dayMap.has(d)) {
        dayMap.set(d, dayMap.get(d) + (row._sum?.amountPaise ?? 0n));
      }
    }

    return {
      granularity: "day",
      points: dayKeys.map((date) => ({
        date,
        amount: formatPaiseToRupees(dayMap.get(date))
      }))
    };
  }

  return {
    granularity: "month",
    points: monthlyOverview.map((m) => ({
      month: m.month,
      amount: m.expenses
    }))
  };
}

export function buildSummaryAndInsightsFromAggregates({
  typeGroups = [],
  categoryItems = [],
  highestExpenseRow = null
}) {
  let totalIncomePaise = 0n;
  let totalExpensesPaise = 0n;
  let incomeCount = 0;
  let expenseCount = 0;

  for (const row of typeGroups) {
    const sum = row._sum?.amountPaise ?? 0n;
    const count = row._count?._all ?? 0;
    if (row.type === "income") {
      totalIncomePaise += sum;
      incomeCount += count;
    } else if (row.type === "expense") {
      totalExpensesPaise += sum;
      expenseCount += count;
    }
  }

  const transactionCount = incomeCount + expenseCount;
  const netSavingsPaise = totalIncomePaise - totalExpensesPaise;

  let savingsRate = null;
  if (totalIncomePaise > 0n) {
    const isNeg = netSavingsPaise < 0n;
    const absNet = isNeg ? -netSavingsPaise : netSavingsPaise;
    const tenths = (absNet * 1000n * 2n + totalIncomePaise) / (2n * totalIncomePaise);
    const signedNum = Number(tenths) / 10;
    savingsRate = isNeg && signedNum > 0 ? -signedNum : signedNum;
  }

  let averageExpense = null;
  if (expenseCount > 0) {
    const countBig = BigInt(expenseCount);
    const avgPaise = (totalExpensesPaise * 2n + countBig) / (2n * countBig);
    averageExpense = formatPaiseToRupees(avgPaise);
  }

  return {
    summary: {
      totalIncome: formatPaiseToRupees(totalIncomePaise),
      totalExpenses: formatPaiseToRupees(totalExpensesPaise),
      netSavings: formatPaiseToRupees(netSavingsPaise),
      savingsRate,
      transactionCount,
      expenseCount
    },
    insights: {
      highestCategory: categoryItems.length > 0 ? categoryItems[0] : null,
      highestExpense: highestExpenseRow
        ? {
            id: highestExpenseRow.id,
            title: highestExpenseRow.title,
            amount: formatPaiseToRupees(highestExpenseRow.amountPaise),
            date: formatDateOnly(highestExpenseRow.date),
            category: highestExpenseRow.category
          }
        : null,
      totalTransactionCount: transactionCount,
      averageExpense
    }
  };
}
