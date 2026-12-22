// User Profile, Preferences & Change Password REST API Client
(function initUsersApiModule(globalObj) {
  function getApiClient() {
    if (globalObj.ExpenseTrackerApi) {
      return globalObj.ExpenseTrackerApi;
    }
    if (typeof require === "function") {
      return require("./api.js");
    }
    throw new Error("ExpenseTrackerApi is not loaded.");
  }

  async function getProfile(options = {}) {
    const api = getApiClient();
    return api.request("/api/users/me", {
      method: "GET",
      signal: options.signal || null
    });
  }

  async function updateProfile({ fullName }) {
    const api = getApiClient();
    return api.requestWithCsrf("/api/users/me", {
      method: "PATCH",
      body: { fullName }
    });
  }

  async function updatePreferences({ themePreference }) {
    const api = getApiClient();
    return api.requestWithCsrf("/api/users/me/preferences", {
      method: "PATCH",
      body: { themePreference }
    });
  }

  async function changePassword({ currentPassword, newPassword }) {
    const api = getApiClient();
    return api.requestWithCsrf("/api/auth/change-password", {
      method: "POST",
      body: { currentPassword, newPassword }
    });
  }

  const exported = {
    getProfile,
    updateProfile,
    updatePreferences,
    changePassword
  };

  globalObj.ExpenseTrackerUsersApi = exported;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
})(typeof window !== "undefined" ? window : globalThis);
