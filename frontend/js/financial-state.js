// In-Memory Authenticated Financial State & Budget Scope Coordinator
(function initFinancialStateModule(globalObj) {
  function extractMonth(dateStr) {
    if (typeof dateStr !== "string" || dateStr.length < 7) return null;
    return dateStr.slice(0, 7);
  }

  function computeAffectedBudgetScopes(beforeTx, afterTx) {
    const scopes = [];
    const seen = new Set();

    const candidates = [beforeTx, afterTx];
    for (const tx of candidates) {
      if (!tx || tx.type !== "expense") continue;
      const month = extractMonth(tx.date);
      if (!month || !tx.category) continue;
      const key = `${tx.category}::${month}`;
      if (!seen.has(key)) {
        seen.add(key);
        scopes.push({ category: tx.category, month });
      }
    }

    return scopes;
  }

  function getUniqueMonthsFromScopes(scopes = []) {
    const months = new Set();
    for (const scope of scopes) {
      if (scope && scope.month) {
        months.add(scope.month);
      }
    }
    return Array.from(months);
  }

  function createEmptyTransactionsState() {
    return {
      items: [],
      pagination: {
        page: 1,
        pageSize: 10,
        totalItems: 0,
        totalPages: 0,
        hasNextPage: false,
        hasPreviousPage: false
      },
      summary: {
        totalIncome: "0.00",
        totalExpenses: "0.00",
        balance: "0.00",
        transactionCount: 0
      },
      search: "",
      appliedFilters: {
        type: "all",
        category: "all",
        paymentMethod: "all",
        from: "",
        to: ""
      },
      draftFilters: {
        type: "all",
        category: "all",
        paymentMethod: "all",
        from: "",
        to: ""
      },
      sort: "newest",
      page: 1,
      loading: false,
      refreshing: false,
      error: null,
      hasLoadedOnce: false,
      requestGeneration: 0,
      abortController: null
    };
  }

  function createEmptyBudgetsState(defaultMonth = "") {
    return {
      selectedMonth: defaultMonth,
      items: [],
      summary: {
        totalBudget: "0.00",
        totalSpent: "0.00",
        totalRemaining: "0.00",
        totalExceeded: "0.00",
        budgetCount: 0,
        statusCounts: {
          within: 0,
          approaching: 0,
          exhausted: 0,
          over: 0
        }
      },
      loading: false,
      refreshing: false,
      error: null,
      hasLoadedOnce: false,
      staleMonths: new Set(),
      requestGeneration: 0,
      abortController: null
    };
  }

  function createDefaultAnalyticsPeriod() {
    return {
      type: "this_month",
      customMonth: "",
      customYear: "",
      dateFrom: "",
      dateTo: ""
    };
  }

  function createEmptyDashboardState() {
    return {
      data: null,
      loading: false,
      refreshing: false,
      error: null,
      hasLoadedOnce: false,
      isStale: true,
      requestGeneration: 0,
      abortController: null
    };
  }

  function createEmptyAnalyticsState() {
    return {
      data: null,
      appliedPeriod: createDefaultAnalyticsPeriod(),
      draftPeriod: createDefaultAnalyticsPeriod(),
      loading: false,
      refreshing: false,
      error: null,
      hasLoadedOnce: false,
      isStale: true,
      requestGeneration: 0,
      abortController: null
    };
  }

  function createFinancialStore(defaultMonth = "") {
    let authGeneration = 0;
    let transactions = createEmptyTransactionsState();
    let budgets = createEmptyBudgetsState(defaultMonth);
    let dashboard = createEmptyDashboardState();
    let analytics = createEmptyAnalyticsState();

    function abortPendingTransactions() {
      if (transactions.abortController) {
        try {
          transactions.abortController.abort();
        } catch {
          // Ignore abort errors
        }
        transactions.abortController = null;
      }
    }

    function abortPendingBudgets() {
      if (budgets.abortController) {
        try {
          budgets.abortController.abort();
        } catch {
          // Ignore abort errors
        }
        budgets.abortController = null;
      }
    }

    function abortPendingDashboard() {
      if (dashboard.abortController) {
        try {
          dashboard.abortController.abort();
        } catch {
          // Ignore abort errors
        }
        dashboard.abortController = null;
      }
    }

    function abortPendingAnalytics() {
      if (analytics.abortController) {
        try {
          analytics.abortController.abort();
        } catch {
          // Ignore abort errors
        }
        analytics.abortController = null;
      }
    }

    function invalidateAggregates() {
      dashboard.isStale = true;
      analytics.isStale = true;
    }

    function clearAll(nextDefaultMonth = "") {
      authGeneration += 1;
      abortPendingTransactions();
      abortPendingBudgets();
      abortPendingDashboard();
      abortPendingAnalytics();
      transactions = createEmptyTransactionsState();
      budgets = createEmptyBudgetsState(nextDefaultMonth);
      dashboard = createEmptyDashboardState();
      analytics = createEmptyAnalyticsState();
    }

    return {
      getAuthGeneration: () => authGeneration,
      bumpAuthGeneration: () => {
        authGeneration += 1;
        return authGeneration;
      },
      getTransactionsState: () => transactions,
      getBudgetsState: () => budgets,
      getDashboardState: () => dashboard,
      getAnalyticsState: () => analytics,
      abortPendingTransactions,
      abortPendingBudgets,
      abortPendingDashboard,
      abortPendingAnalytics,
      invalidateAggregates,
      clearAll
    };
  }

  const exported = {
    computeAffectedBudgetScopes,
    getUniqueMonthsFromScopes,
    createEmptyTransactionsState,
    createEmptyBudgetsState,
    createDefaultAnalyticsPeriod,
    createEmptyDashboardState,
    createEmptyAnalyticsState,
    createFinancialStore
  };

  globalObj.ExpenseTrackerFinancialState = exported;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
})(typeof window !== "undefined" ? window : globalThis);
