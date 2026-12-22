// Budget REST API Client (/api/budgets)
(function initBudgetsApiModule(globalObj) {
  const DEFAULT_BUSINESS_TIMEZONE = "Asia/Kolkata";

  function getApiClient() {
    if (globalObj.ExpenseTrackerApi) {
      return globalObj.ExpenseTrackerApi;
    }
    if (typeof require === "function") {
      return require("./api.js");
    }
    throw new Error("ExpenseTrackerApi is not loaded.");
  }

  function getCurrentMonthInBusinessTimezone(timezone = DEFAULT_BUSINESS_TIMEZONE, now = new Date()) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit"
    }).formatToParts(now);

    const year = parts.find((p) => p.type === "year")?.value;
    const month = parts.find((p) => p.type === "month")?.value;
    return `${year}-${month}`;
  }

  async function listBudgets(month, options = {}) {
    const api = getApiClient();
    const query = new URLSearchParams();
    if (typeof month === "string" && month) {
      query.set("month", month);
    }
    const qs = query.toString();
    return api.request(qs ? `/api/budgets?${qs}` : "/api/budgets", {
      method: "GET",
      signal: options.signal || null
    });
  }

  async function getBudget(id, options = {}) {
    const api = getApiClient();
    return api.request(`/api/budgets/${encodeURIComponent(id)}`, {
      method: "GET",
      signal: options.signal || null
    });
  }

  async function createBudget(payload) {
    const api = getApiClient();
    return api.requestWithCsrf("/api/budgets", {
      method: "POST",
      body: payload
    });
  }

  async function updateBudget(id, amount) {
    const api = getApiClient();
    return api.requestWithCsrf(`/api/budgets/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: { amount }
    });
  }

  async function deleteBudget(id) {
    const api = getApiClient();
    return api.requestWithCsrf(`/api/budgets/${encodeURIComponent(id)}`, {
      method: "DELETE"
    });
  }

  const exported = {
    DEFAULT_BUSINESS_TIMEZONE,
    getCurrentMonthInBusinessTimezone,
    listBudgets,
    getBudget,
    createBudget,
    updateBudget,
    deleteBudget
  };

  globalObj.ExpenseTrackerBudgetsApi = exported;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
})(typeof window !== "undefined" ? window : globalThis);
