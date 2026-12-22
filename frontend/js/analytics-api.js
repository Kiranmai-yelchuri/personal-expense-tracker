// Analytics REST API Client (/api/analytics)
(function initAnalyticsApiModule(globalObj) {
  function getApiClient() {
    if (globalObj.ExpenseTrackerApi) {
      return globalObj.ExpenseTrackerApi;
    }
    if (typeof require === "function") {
      return require("./api.js");
    }
    throw new Error("ExpenseTrackerApi is not loaded.");
  }

  function getMonthEndDate(yearMonthStr) {
    const [yStr, mStr] = yearMonthStr.split("-");
    const year = Number(yStr);
    const month = Number(mStr);
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return `${yearMonthStr}-${String(lastDay).padStart(2, "0")}`;
  }

  function buildAnalyticsQuery(periodState = {}) {
    const query = new URLSearchParams();
    const type = periodState?.type || "this_month";

    if (type === "this_month" || type === "current_month") {
      query.set("period", "current_month");
      return query;
    }

    if (type === "last_month") {
      query.set("period", "last_month");
      return query;
    }

    if (type === "last_3_months" || type === "last_6_months" || type === "all_time") {
      query.set("period", type);
      return query;
    }

    if (type === "this_year" || type === "current_year") {
      query.set("period", "current_year");
      return query;
    }

    if (type === "custom_month") {
      const ym = String(periodState.customMonth || "").trim();
      query.set("period", "custom");
      query.set("from", `${ym}-01`);
      query.set("to", getMonthEndDate(ym));
      return query;
    }

    if (type === "custom_year") {
      const yr = String(periodState.customYear || "").trim();
      query.set("period", "custom");
      query.set("from", `${yr}-01-01`);
      query.set("to", `${yr}-12-31`);
      return query;
    }

    if (type === "custom_range" || type === "custom") {
      query.set("period", "custom");
      if (periodState.dateFrom || periodState.from) {
        query.set("from", String(periodState.dateFrom || periodState.from).trim());
      }
      if (periodState.dateTo || periodState.to) {
        query.set("to", String(periodState.dateTo || periodState.to).trim());
      }
      return query;
    }

    query.set("period", "current_month");
    return query;
  }

  async function getAnalytics(periodState = {}, options = {}) {
    const api = getApiClient();
    const qs = buildAnalyticsQuery(periodState).toString();
    return api.request(`/api/analytics?${qs}`, {
      method: "GET",
      signal: options.signal || null
    });
  }

  const exported = {
    buildAnalyticsQuery,
    getAnalytics
  };

  globalObj.ExpenseTrackerAnalyticsApi = exported;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
})(typeof window !== "undefined" ? window : globalThis);
