// Dashboard REST API Client (/api/dashboard)
(function initDashboardApiModule(globalObj) {
  function getApiClient() {
    if (globalObj.ExpenseTrackerApi) {
      return globalObj.ExpenseTrackerApi;
    }
    if (typeof require === "function") {
      return require("./api.js");
    }
    throw new Error("ExpenseTrackerApi is not loaded.");
  }

  async function getDashboard(options = {}) {
    const api = getApiClient();
    return api.request("/api/dashboard", {
      method: "GET",
      signal: options.signal || null
    });
  }

  const exported = {
    getDashboard
  };

  globalObj.ExpenseTrackerDashboardApi = exported;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
})(typeof window !== "undefined" ? window : globalThis);
