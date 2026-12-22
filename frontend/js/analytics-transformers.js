// Pure Dashboard & Analytics API Response -> Chart.js Dataset Transformers
(function initAnalyticsTransformersModule(globalObj) {
  const CATEGORY_COLORS = Object.freeze({
    Food: "#4f46e5",
    Travel: "#0ea5e9",
    Shopping: "#ec4899",
    Education: "#8b5cf6",
    Entertainment: "#f59e0b",
    Health: "#10b981",
    Bills: "#ef4444",
    Other: "#64748b"
  });

  function getCategoryColor(category) {
    return CATEGORY_COLORS[category] || CATEGORY_COLORS.Other;
  }

  function getMoneyHelper() {
    if (globalObj.ExpenseTrackerMoney) {
      return globalObj.ExpenseTrackerMoney;
    }
    if (typeof require === "function") {
      return require("./money.js");
    }
    return null;
  }

  function formatShortMonthLabel(yearMonthStr) {
    if (typeof yearMonthStr !== "string" || !/^\d{4}-\d{2}$/.test(yearMonthStr)) {
      return yearMonthStr || "";
    }
    const [y, m] = yearMonthStr.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, 1));
    return new Intl.DateTimeFormat("en-IN", {
      month: "short",
      year: "numeric",
      timeZone: "UTC"
    }).format(dt);
  }

  function formatShortDayLabel(dateStr) {
    if (typeof dateStr !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      return dateStr || "";
    }
    const [y, m, d] = dateStr.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return new Intl.DateTimeFormat("en-IN", {
      day: "2-digit",
      month: "short",
      timeZone: "UTC"
    }).format(dt);
  }

  function transformCategoryBreakdown(expenseByCategory = [], totalExpensesStr = "0.00") {
    const money = getMoneyHelper();
    const totalPaise = money ? money.parseSignedRupeesToPaise(totalExpensesStr) : 0n;

    const items = (Array.isArray(expenseByCategory) ? expenseByCategory : []).map((entry) => {
      const amountPaise = money ? money.parseSignedRupeesToPaise(entry.amount) : 0n;
      const pct =
        totalPaise > 0n
          ? Number((amountPaise * 1000n * 2n + totalPaise) / (2n * totalPaise)) / 10
          : 0;
      return {
        category: entry.category,
        amountStr: entry.amount,
        amountPaise,
        amount: Number(entry.amount),
        percentage: pct,
        color: getCategoryColor(entry.category)
      };
    });

    return {
      ok: true,
      items,
      totalExpensesPaise: totalPaise,
      totalExpenses: Number(totalExpensesStr || 0),
      totalExpensesFormatted: money
        ? money.formatRupeeStringINR(totalExpensesStr || "0.00")
        : totalExpensesStr
    };
  }

  function transformMonthlyOverview(monthlyOverview = []) {
    const rows = Array.isArray(monthlyOverview) ? monthlyOverview : [];
    const money = getMoneyHelper();
    let hasAnyData = false;

    const labels = [];
    const incomeData = [];
    const expenseData = [];
    const incomeStrings = [];
    const expenseStrings = [];

    for (const row of rows) {
      labels.push(formatShortMonthLabel(row.month));
      const incPaise = money ? money.parseSignedRupeesToPaise(row.income) : 0n;
      const expPaise = money ? money.parseSignedRupeesToPaise(row.expenses) : 0n;
      if (incPaise > 0n || expPaise > 0n) {
        hasAnyData = true;
      }
      incomeData.push(Number(row.income || 0));
      expenseData.push(Number(row.expenses || 0));
      incomeStrings.push(row.income || "0.00");
      expenseStrings.push(row.expenses || "0.00");
    }

    const periodLabel =
      rows.length > 0
        ? `${formatShortMonthLabel(rows[0].month)} – ${formatShortMonthLabel(rows[rows.length - 1].month)}`
        : "";

    return {
      ok: true,
      labels,
      incomeData,
      expenseData,
      incomeStrings,
      expenseStrings,
      periodLabel,
      hasAnyData
    };
  }

  function transformSpendingTrend(spendingTrend = { granularity: "month", points: [] }) {
    const granularity = spendingTrend?.granularity === "day" ? "day" : "month";
    const points = Array.isArray(spendingTrend?.points) ? spendingTrend.points : [];

    const labels = points.map((p) =>
      granularity === "day" ? formatShortDayLabel(p.date) : formatShortMonthLabel(p.month)
    );
    const expenseData = points.map((p) => Number(p.amount || 0));
    const expenseStrings = points.map((p) => p.amount || "0.00");

    return {
      ok: true,
      granularity: granularity === "day" ? "Daily" : "Monthly",
      labels,
      expenseData,
      expenseStrings
    };
  }

  function transformPaymentMethodBreakdown(paymentMethodBreakdown = []) {
    const rows = Array.isArray(paymentMethodBreakdown) ? paymentMethodBreakdown : [];
    const items = rows.map((row) => ({
      paymentMethod: row.paymentMethod,
      amountStr: row.amount,
      amount: Number(row.amount || 0)
    }));

    return {
      ok: true,
      items
    };
  }

  function formatAnalyticsPeriodLabel(appliedPeriod = {}, apiPeriod = null) {
    const type = appliedPeriod?.type || "this_month";
    if (type === "all_time") return "All Time";
    if (type === "this_month") {
      return apiPeriod?.from
        ? `This Month (${formatShortMonthLabel(apiPeriod.from.slice(0, 7))})`
        : "This Month";
    }
    if (type === "last_month") {
      return apiPeriod?.from
        ? `Last Month (${formatShortMonthLabel(apiPeriod.from.slice(0, 7))})`
        : "Last Month";
    }
    if (type === "this_year") {
      return apiPeriod?.from ? `This Year (${apiPeriod.from.slice(0, 4)})` : "This Year";
    }
    if (type === "custom_month" && appliedPeriod.customMonth) {
      return formatShortMonthLabel(appliedPeriod.customMonth);
    }
    if (type === "custom_year" && appliedPeriod.customYear) {
      return `Year ${appliedPeriod.customYear}`;
    }
    if (type === "custom_range" && appliedPeriod.dateFrom && appliedPeriod.dateTo) {
      return `${appliedPeriod.dateFrom} to ${appliedPeriod.dateTo}`;
    }
    return "This Month";
  }

  const exported = {
    CATEGORY_COLORS,
    getCategoryColor,
    formatShortMonthLabel,
    formatShortDayLabel,
    transformCategoryBreakdown,
    transformMonthlyOverview,
    transformSpendingTrend,
    transformPaymentMethodBreakdown,
    formatAnalyticsPeriodLabel
  };

  globalObj.ExpenseTrackerAnalyticsTransformers = exported;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
})(typeof window !== "undefined" ? window : globalThis);
