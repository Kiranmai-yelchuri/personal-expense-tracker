// Shared Light/Dark Theme Management (Reuses expense-tracker-theme)
(function initThemeModule(globalObj) {
  const THEME_STORAGE_KEY = "expense-tracker-theme";

  function getSavedTheme() {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      return saved === "dark" ? "dark" : "light";
    } catch {
      return "light";
    }
  }

  function saveTheme(theme) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors if LocalStorage is unavailable
    }
  }

  function applyTheme(theme) {
    const resolved = theme === "dark" ? "dark" : "light";
    const isDark = resolved === "dark";
    document.documentElement.setAttribute("data-theme", resolved);

    const themeToggle = document.getElementById("theme-toggle");
    const themeToggleText = document.getElementById("theme-toggle-text");

    if (themeToggle) {
      themeToggle.setAttribute("aria-checked", String(isDark));
    }
    if (themeToggleText) {
      themeToggleText.textContent = isDark ? "Dark" : "Light";
    }
  }

  function toggleTheme(onAfterToggle) {
    const currentTheme = document.documentElement.getAttribute("data-theme");
    const nextTheme = currentTheme === "dark" ? "light" : "dark";
    applyTheme(nextTheme);
    saveTheme(nextTheme);
    if (typeof onAfterToggle === "function") {
      onAfterToggle(nextTheme);
    }
    return nextTheme;
  }

  // Apply saved theme immediately to minimize flash of unstyled/wrong theme
  if (typeof document !== "undefined") {
    applyTheme(getSavedTheme());
  }

  globalObj.ExpenseTrackerTheme = {
    THEME_STORAGE_KEY,
    getSavedTheme,
    saveTheme,
    applyTheme,
    toggleTheme
  };
})(typeof window !== "undefined" ? window : globalThis);
