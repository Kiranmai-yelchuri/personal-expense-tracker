// Budget Threshold Warning Evaluation (Authoritative Before/After Snapshots)
(function initBudgetWarningsModule(globalObj) {
  function getMoneyHelper() {
    if (globalObj.ExpenseTrackerMoney) {
      return globalObj.ExpenseTrackerMoney;
    }
    if (typeof require === "function") {
      return require("./money.js");
    }
    return null;
  }

  function formatMonthLabel(monthStr) {
    if (typeof monthStr !== "string" || !/^\d{4}-\d{2}$/.test(monthStr)) {
      return monthStr || "";
    }
    const [yearStr, monthPart] = monthStr.split("-");
    const date = new Date(Date.UTC(Number(yearStr), Number(monthPart) - 1, 1));
    return new Intl.DateTimeFormat("en-IN", {
      month: "long",
      year: "numeric",
      timeZone: "UTC"
    }).format(date);
  }

  function evaluateBudgetWarningTransition({ beforeBudget, afterBudget }) {
    if (!beforeBudget || !afterBudget) return null;
    if (beforeBudget.id !== afterBudget.id) return null;
    if (beforeBudget.category !== afterBudget.category || beforeBudget.month !== afterBudget.month) {
      return null;
    }

    const money = getMoneyHelper();
    if (!money) return null;

    const beforeSpent = money.parseSignedRupeesToPaise(beforeBudget.spent);
    const afterSpent = money.parseSignedRupeesToPaise(afterBudget.spent);

    // Warnings trigger ONLY when spending strictly increases
    if (afterSpent <= beforeSpent) {
      return null;
    }

    const beforeStatus = beforeBudget.status;
    const afterStatus = afterBudget.status;
    const monthLabel = formatMonthLabel(afterBudget.month);
    const spentFormatted = money.formatRupeeStringINR(afterBudget.spent);
    const budgetFormatted = money.formatRupeeStringINR(afterBudget.amount);
    const exceededFormatted = money.formatRupeeStringINR(afterBudget.exceeded);

    if (afterStatus === "over") {
      if (beforeStatus === "over") {
        return {
          budgetId: afterBudget.id,
          category: afterBudget.category,
          month: afterBudget.month,
          level: "increased_over",
          variant: "danger",
          message: `${afterBudget.category} budget for ${monthLabel} is over by ${exceededFormatted} (${spentFormatted} of ${budgetFormatted}, ${afterBudget.usagePercentage}%).`
        };
      }
      return {
        budgetId: afterBudget.id,
        category: afterBudget.category,
        month: afterBudget.month,
        level: "over",
        variant: "danger",
        message: `${afterBudget.category} budget exceeded for ${monthLabel}: ${spentFormatted} spent of ${budgetFormatted} (${afterBudget.usagePercentage}%).`
      };
    }

    if (afterStatus === "exhausted" && beforeStatus !== "exhausted" && beforeStatus !== "over") {
      return {
        budgetId: afterBudget.id,
        category: afterBudget.category,
        month: afterBudget.month,
        level: "exhausted",
        variant: "danger",
        message: `${afterBudget.category} budget for ${monthLabel} is 100% exhausted (${spentFormatted} of ${budgetFormatted}).`
      };
    }

    if (afterStatus === "approaching" && beforeStatus === "within") {
      return {
        budgetId: afterBudget.id,
        category: afterBudget.category,
        month: afterBudget.month,
        level: "approaching",
        variant: "warning",
        message: `${afterBudget.category} budget for ${monthLabel} reached ${afterBudget.usagePercentage}% (${spentFormatted} of ${budgetFormatted}).`
      };
    }

    return null;
  }

  function evaluateWarningsForScopes({
    beforeBudgetsByMonth = new Map(),
    afterBudgetsByMonth = new Map(),
    affectedScopes = []
  }) {
    const seenBudgetIds = new Set();
    const warnings = [];

    for (const scope of affectedScopes) {
      if (!scope || !scope.category || !scope.month) continue;
      const beforeList = beforeBudgetsByMonth.get(scope.month);
      const afterList = afterBudgetsByMonth.get(scope.month);
      if (!Array.isArray(beforeList) || !Array.isArray(afterList)) continue;

      const beforeBudget = beforeList.find((b) => b.category === scope.category);
      const afterBudget = afterList.find((b) => b.category === scope.category);
      if (!beforeBudget || !afterBudget || seenBudgetIds.has(afterBudget.id)) continue;

      const warning = evaluateBudgetWarningTransition({ beforeBudget, afterBudget });
      if (warning) {
        seenBudgetIds.add(afterBudget.id);
        warnings.push(warning);
      }
    }

    return warnings;
  }

  const exported = {
    evaluateBudgetWarningTransition,
    evaluateWarningsForScopes
  };

  globalObj.ExpenseTrackerBudgetWarnings = exported;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
})(typeof window !== "undefined" ? window : globalThis);
