// Transaction REST API Client (/api/transactions)
(function initTransactionsApiModule(globalObj) {
  const SORT_MAP = Object.freeze({
    newest: "date_desc",
    oldest: "date_asc",
    highest: "amount_desc",
    lowest: "amount_asc",
    date_desc: "date_desc",
    date_asc: "date_asc",
    amount_desc: "amount_desc",
    amount_asc: "amount_asc"
  });

  function getApiClient() {
    if (globalObj.ExpenseTrackerApi) {
      return globalObj.ExpenseTrackerApi;
    }
    if (typeof require === "function") {
      return require("./api.js");
    }
    throw new Error("ExpenseTrackerApi is not loaded.");
  }

  function mapSortOption(sortValue) {
    return SORT_MAP[sortValue] || "date_desc";
  }

  function buildTransactionListQuery(params = {}) {
    const query = new URLSearchParams();
    const pageNum = Math.min(Math.max(1, Number(params.page) || 1), 10000);
    query.set("page", String(pageNum));
    query.set("sort", mapSortOption(params.sort));

    if (typeof params.search === "string") {
      const trimmed = params.search.trim();
      if (trimmed) {
        query.set("search", trimmed);
      }
    }

    if (params.type === "income" || params.type === "expense") {
      query.set("type", params.type);
    }

    if (typeof params.category === "string" && params.category && params.category !== "all") {
      query.set("category", params.category);
    }

    if (
      typeof params.paymentMethod === "string" &&
      params.paymentMethod &&
      params.paymentMethod !== "all"
    ) {
      query.set("paymentMethod", params.paymentMethod);
    }

    if (typeof params.from === "string" && params.from) {
      query.set("from", params.from);
    }

    if (typeof params.to === "string" && params.to) {
      query.set("to", params.to);
    }

    return query;
  }

  async function listTransactions(params = {}, options = {}) {
    const api = getApiClient();
    const queryString = buildTransactionListQuery(params).toString();
    return api.request(`/api/transactions?${queryString}`, {
      method: "GET",
      signal: options.signal || null
    });
  }

  async function getTransaction(id, options = {}) {
    const api = getApiClient();
    return api.request(`/api/transactions/${encodeURIComponent(id)}`, {
      method: "GET",
      signal: options.signal || null
    });
  }

  async function createTransaction(payload) {
    const api = getApiClient();
    return api.requestWithCsrf("/api/transactions", {
      method: "POST",
      body: payload
    });
  }

  async function updateTransaction(id, payload) {
    const api = getApiClient();
    return api.requestWithCsrf(`/api/transactions/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: payload
    });
  }

  async function deleteTransaction(id) {
    const api = getApiClient();
    return api.requestWithCsrf(`/api/transactions/${encodeURIComponent(id)}`, {
      method: "DELETE"
    });
  }

  const exported = {
    SORT_MAP,
    mapSortOption,
    buildTransactionListQuery,
    listTransactions,
    getTransaction,
    createTransaction,
    updateTransaction,
    deleteTransaction
  };

  globalObj.ExpenseTrackerTransactionsApi = exported;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
})(typeof window !== "undefined" ? window : globalThis);
