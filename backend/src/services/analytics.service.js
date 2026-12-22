import { parseDateOnlyToUtcMidnight, formatDateOnly } from "../utils/dates.js";
import { resolveAnalyticsPeriod } from "../utils/analytics-periods.js";
import {
  queryMonthlyBucketsFromDb,
  formatMonthlyOverviewFromMap,
  formatCategoryGroups,
  formatPaymentMethodGroups,
  sortAndSerializePaymentMethodMap,
  querySpendingTrendFromDb,
  buildSummaryAndInsightsFromAggregates
} from "../utils/financial-aggregations.js";
import { DEFAULT_BUSINESS_TIMEZONE } from "../config/transactions.js";

export async function getAnalyticsData(
  userId,
  query,
  { prisma, businessTimezone = DEFAULT_BUSINESS_TIMEZONE, now = new Date() }
) {
  const resolvedPeriod = resolveAnalyticsPeriod(query, businessTimezone, now);

  const startDateUtc = resolvedPeriod.from
    ? parseDateOnlyToUtcMidnight(resolvedPeriod.from)
    : null;
  const exclusiveEndUtc = resolvedPeriod.exclusiveEnd
    ? parseDateOnlyToUtcMidnight(resolvedPeriod.exclusiveEnd)
    : null;

  const where = { userId };
  if (startDateUtc && exclusiveEndUtc) {
    where.date = {
      gte: startDateUtc,
      lt: exclusiveEndUtc
    };
  }

  return prisma.$transaction(
    async (txClient) => {
      const [typeGroups, categoryGroups, paymentGroups, highestExpenseRow, monthlyMap, dateBounds] =
        await Promise.all([
          txClient.transaction.groupBy({
            by: ["type"],
            where,
            _sum: { amountPaise: true },
            _count: { _all: true }
          }),
          txClient.transaction.groupBy({
            by: ["category"],
            where: { ...where, type: "expense" },
            _sum: { amountPaise: true }
          }),
          txClient.transaction.groupBy({
            by: ["paymentMethod"],
            where: { ...where, type: "expense" },
            _sum: { amountPaise: true }
          }),
          txClient.transaction.findFirst({
            where: { ...where, type: "expense" },
            orderBy: [{ amountPaise: "desc" }, { date: "desc" }, { id: "asc" }],
            select: {
              id: true,
              title: true,
              amountPaise: true,
              date: true,
              category: true
            }
          }),
          queryMonthlyBucketsFromDb(txClient, userId, startDateUtc, exclusiveEndUtc),
          resolvedPeriod.type === "all_time"
            ? txClient.transaction.aggregate({
                where: { userId },
                _min: { date: true },
                _max: { date: true }
              })
            : Promise.resolve(null)
        ]);

      let effectiveFrom = resolvedPeriod.from;
      let effectiveTo = resolvedPeriod.to;

      if (resolvedPeriod.type === "all_time" && dateBounds?._min?.date && dateBounds?._max?.date) {
        effectiveFrom = formatDateOnly(dateBounds._min.date);
        effectiveTo = formatDateOnly(dateBounds._max.date);
      }

      const expenseByCategory = formatCategoryGroups(categoryGroups);
      const { summary, insights } = buildSummaryAndInsightsFromAggregates({
        typeGroups,
        categoryItems: expenseByCategory,
        highestExpenseRow
      });

      const monthlyOverview =
        effectiveFrom && effectiveTo
          ? formatMonthlyOverviewFromMap(monthlyMap, effectiveFrom, effectiveTo)
          : [];

      const spendingTrend = await querySpendingTrendFromDb(
        txClient,
        userId,
        where,
        effectiveFrom,
        effectiveTo,
        summary.expenseCount,
        monthlyOverview
      );

      const paymentMethodBreakdown = sortAndSerializePaymentMethodMap(
        formatPaymentMethodGroups(paymentGroups)
      );

      return {
        period: {
          type: resolvedPeriod.type,
          from: effectiveFrom,
          to: effectiveTo,
          timezone: businessTimezone
        },
        summary,
        expenseByCategory,
        monthlyOverview,
        spendingTrend,
        paymentMethodBreakdown,
        insights
      };
    },
    { isolationLevel: "RepeatableRead" }
  );
}
