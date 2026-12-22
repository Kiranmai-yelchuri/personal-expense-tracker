import {
  getCurrentMonthInTimezone,
  parseMonthToUtcStart,
  getNextMonthUtcStart
} from "../utils/dates.js";
import {
  addMonthsToYearMonth,
  getMonthStartAndEndDates
} from "../utils/analytics-periods.js";
import {
  queryMonthlyBucketsFromDb,
  formatMonthlyOverviewFromMap,
  formatCategoryGroups,
  buildSummaryAndInsightsFromAggregates
} from "../utils/financial-aggregations.js";
import { serializeTransaction } from "../utils/transaction-serializer.js";
import { DEFAULT_BUSINESS_TIMEZONE } from "../config/transactions.js";

export async function getDashboardData(
  userId,
  { prisma, businessTimezone = DEFAULT_BUSINESS_TIMEZONE, now = new Date() }
) {
  const currentMonth = getCurrentMonthInTimezone(businessTimezone, now);
  const currentMonthStart = parseMonthToUtcStart(currentMonth);
  const sixMonthStartStr = addMonthsToYearMonth(currentMonth, -5);
  const sixMonthStart = parseMonthToUtcStart(sixMonthStartStr);
  const nextMonthStart = getNextMonthUtcStart(currentMonth);
  const currentMonthBounds = getMonthStartAndEndDates(currentMonth);

  return prisma.$transaction(
    async (txClient) => {
      const currentMonthWhere = {
        userId,
        date: {
          gte: currentMonthStart,
          lt: nextMonthStart
        }
      };

      const [typeGroups, categoryGroups, monthlyMap, recentRows] = await Promise.all([
        txClient.transaction.groupBy({
          by: ["type"],
          where: currentMonthWhere,
          _sum: { amountPaise: true },
          _count: { _all: true }
        }),
        txClient.transaction.groupBy({
          by: ["category"],
          where: { ...currentMonthWhere, type: "expense" },
          _sum: { amountPaise: true }
        }),
        queryMonthlyBucketsFromDb(txClient, userId, sixMonthStart, nextMonthStart),
        txClient.transaction.findMany({
          where: { userId },
          orderBy: [{ date: "desc" }, { createdAt: "desc" }, { id: "asc" }],
          take: 5
        })
      ]);

      const expenseByCategory = formatCategoryGroups(categoryGroups);
      const { summary } = buildSummaryAndInsightsFromAggregates({
        typeGroups,
        categoryItems: expenseByCategory
      });
      const monthlyOverview = formatMonthlyOverviewFromMap(
        monthlyMap,
        `${sixMonthStartStr}-01`,
        currentMonthBounds.to
      );

      return {
        currentMonth,
        timezone: businessTimezone,
        summary: {
          totalIncome: summary.totalIncome,
          totalExpenses: summary.totalExpenses,
          balance: summary.netSavings,
          transactionCount: summary.transactionCount
        },
        expenseByCategory,
        monthlyOverview,
        recentTransactions: recentRows.map(serializeTransaction)
      };
    },
    { isolationLevel: "RepeatableRead" }
  );
}
