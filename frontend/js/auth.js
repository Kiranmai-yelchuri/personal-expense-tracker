// Shared Authentication Validation, Error Mapping, Flash Messages & Session Helpers
(function initAuthModule(globalObj) {
  const FLASH_STORAGE_KEY = "expense-tracker-auth-flash";
  const AUTH_CHANNEL_NAME = "expense_tracker_auth_events";

  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const UPPERCASE_REGEX = /\p{Lu}/u;
  const LOWERCASE_REGEX = /\p{Ll}/u;
  const NUMBER_REGEX = /\p{Nd}/u;
  const SPECIAL_CHAR_REGEX = /[^\p{L}\p{Nd}\s]/u;

  function normalizeEmail(rawEmail) {
    return typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
  }

  function validateLoginInput({ email, password }) {
    const errors = {};
    const normalizedEmail = normalizeEmail(email);
    const rawPassword = typeof password === "string" ? password : "";

    if (!normalizedEmail) {
      errors.email = "Please enter your email address.";
    } else if (normalizedEmail.length > 254 || !EMAIL_REGEX.test(normalizedEmail)) {
      errors.email = "Please enter a valid email address.";
    }

    if (!rawPassword) {
      errors.password = "Please enter your password.";
    } else if (rawPassword.length > 128) {
      errors.password = "Password must be at most 128 characters long.";
    }

    return {
      ok: Object.keys(errors).length === 0,
      errors,
      value: {
        email: normalizedEmail,
        password: rawPassword
      }
    };
  }

  function validatePasswordPolicy(rawPassword) {
    if (!rawPassword) {
      return "Please enter a password.";
    }
    if (rawPassword.length < 8) {
      return "Password must contain at least 8 characters.";
    }
    if (rawPassword.length > 128) {
      return "Password must be at most 128 characters long.";
    }
    if (!UPPERCASE_REGEX.test(rawPassword)) {
      return "Password must contain an uppercase letter.";
    }
    if (!LOWERCASE_REGEX.test(rawPassword)) {
      return "Password must contain a lowercase letter.";
    }
    if (!NUMBER_REGEX.test(rawPassword)) {
      return "Password must contain a number.";
    }
    if (!SPECIAL_CHAR_REGEX.test(rawPassword)) {
      return "Password must contain a special character.";
    }
    return null;
  }

  function validateRegistrationInput({ fullName, email, password, confirmPassword }) {
    const errors = {};
    const trimmedName = typeof fullName === "string" ? fullName.trim() : "";
    const normalizedEmail = normalizeEmail(email);
    const rawPassword = typeof password === "string" ? password : "";
    const rawConfirm = typeof confirmPassword === "string" ? confirmPassword : "";

    if (!trimmedName) {
      errors.fullName = "Please enter your full name.";
    } else if (trimmedName.length > 100) {
      errors.fullName = "Full name must be at most 100 characters.";
    }

    if (!normalizedEmail) {
      errors.email = "Please enter your email address.";
    } else if (normalizedEmail.length > 254 || !EMAIL_REGEX.test(normalizedEmail)) {
      errors.email = "Please enter a valid email address.";
    }

    const pwError = validatePasswordPolicy(rawPassword);
    if (pwError) {
      errors.password = pwError;
    }

    if (!rawConfirm) {
      errors.confirmPassword = "Please confirm your password.";
    } else if (rawConfirm !== rawPassword) {
      errors.confirmPassword = "Passwords do not match.";
    }

    return {
      ok: Object.keys(errors).length === 0,
      errors,
      value: {
        fullName: trimmedName,
        email: normalizedEmail,
        password: rawPassword
      }
    };
  }

  function validateFullName(fullName) {
    const trimmed = typeof fullName === "string" ? fullName.trim() : "";
    if (!trimmed) {
      return { ok: false, error: "Please enter your full name." };
    }
    if (trimmed.length > 100) {
      return { ok: false, error: "Full name must be at most 100 characters." };
    }
    return { ok: true, value: trimmed };
  }

  function validateEmailOnlyInput({ email }) {
    const trimmedEmail = typeof email === "string" ? email.trim() : "";
    if (!trimmedEmail) {
      return { ok: false, errors: { email: "Email is required." } };
    }
    if (trimmedEmail.length > 254 || !EMAIL_REGEX.test(trimmedEmail)) {
      return { ok: false, errors: { email: "Please enter a valid email address." } };
    }
    return {
      ok: true,
      errors: {},
      value: { email: trimmedEmail.toLowerCase() }
    };
  }

  function validateResetPasswordInput({ newPassword, confirmNewPassword }) {
    const rawNew = typeof newPassword === "string" ? newPassword : "";
    const rawConfirm = typeof confirmNewPassword === "string" ? confirmNewPassword : "";
    const errors = {};

    const newPwError = validatePasswordPolicy(rawNew);
    if (newPwError) {
      errors.newPassword = newPwError;
    }

    if (!rawConfirm) {
      errors.confirmNewPassword = "Please confirm your new password.";
    } else if (rawNew !== rawConfirm) {
      errors.confirmNewPassword = "Passwords do not match.";
    }

    return {
      ok: Object.keys(errors).length === 0,
      errors,
      value: {
        newPassword: rawNew
      }
    };
  }

  function extractAndStripFragmentToken(locationObj, historyObj) {
    const hash = typeof locationObj?.hash === "string" ? locationObj.hash : "";
    let rawToken = null;
    if (hash.startsWith("#")) {
      const params = new URLSearchParams(hash.slice(1));
      const candidate = params.get("token");
      if (candidate !== null) {
        rawToken = candidate.trim();
      }
    }

    if (hash && historyObj && typeof historyObj.replaceState === "function") {
      try {
        const cleanUrl = `${locationObj.pathname || "/"}${locationObj.search || ""}`;
        historyObj.replaceState(null, "", cleanUrl);
      } catch {
        // Ignore history restrictions
      }
    }

    if (!rawToken) {
      return { token: null, status: "missing" };
    }
    if (!/^[A-Za-z0-9_-]{20,256}$/.test(rawToken)) {
      return { token: null, status: "malformed" };
    }
    return { token: rawToken, status: "present" };
  }

  function validateChangePasswordInput({ currentPassword, newPassword, confirmNewPassword }) {
    const errors = {};
    const rawCurrent = typeof currentPassword === "string" ? currentPassword : "";
    const rawNew = typeof newPassword === "string" ? newPassword : "";
    const rawConfirm = typeof confirmNewPassword === "string" ? confirmNewPassword : "";

    if (!rawCurrent) {
      errors.currentPassword = "Please enter your current password.";
    } else if (rawCurrent.length > 128) {
      errors.currentPassword = "Password must be at most 128 characters long.";
    }

    if (!rawNew) {
      errors.newPassword = "Please enter a new password.";
    } else if (rawNew.length < 8) {
      errors.newPassword = "Password must contain at least 8 characters.";
    } else if (rawNew.length > 128) {
      errors.newPassword = "Password must be at most 128 characters long.";
    } else if (!UPPERCASE_REGEX.test(rawNew)) {
      errors.newPassword = "Password must contain an uppercase letter.";
    } else if (!LOWERCASE_REGEX.test(rawNew)) {
      errors.newPassword = "Password must contain a lowercase letter.";
    } else if (!NUMBER_REGEX.test(rawNew)) {
      errors.newPassword = "Password must contain a number.";
    } else if (!SPECIAL_CHAR_REGEX.test(rawNew)) {
      errors.newPassword = "Password must contain a special character.";
    } else if (rawCurrent && rawNew === rawCurrent) {
      errors.newPassword = "New password must be different from your current password.";
    }

    if (!rawConfirm) {
      errors.confirmNewPassword = "Please confirm your new password.";
    } else if (rawConfirm !== rawNew) {
      errors.confirmNewPassword = "Passwords do not match.";
    }

    return {
      ok: Object.keys(errors).length === 0,
      errors,
      value: {
        currentPassword: rawCurrent,
        newPassword: rawNew
      }
    };
  }

  function mapAuthErrorMessage(error) {
    if (!error) {
      return "An unexpected error occurred. Please try again.";
    }

    if (error.isNetworkError) {
      return "Unable to connect to the server. Check your connection and try again.";
    }

    if (error.status === 401 || error.code === "INVALID_CREDENTIALS") {
      return "Invalid email or password.";
    }

    if (error.status === 403 && error.code === "EMAIL_NOT_VERIFIED") {
      return "Your email address must be verified before you can sign in. Please check your email or request a new verification link.";
    }

    if (error.code === "INVALID_OR_EXPIRED_TOKEN") {
      return error.message || "This link is invalid or has expired.";
    }

    if (error.code === "PASSWORD_RESET_CONFLICT") {
      return error.message || "Your password was updated by another request. Please try signing in or request a new reset link.";
    }

    if (error.status === 403 && typeof error.code === "string" && error.code.startsWith("CSRF_")) {
      return "Your security session expired. Please refresh and try again.";
    }

    if (error.status === 429 || error.code === "RATE_LIMITED") {
      if (error.retryAfterSeconds) {
        return `Too many attempts. Please wait ${error.retryAfterSeconds} seconds and try again.`;
      }
      return "Too many attempts. Please try again later.";
    }

    if (error.status === 400 || error.code === "VALIDATION_ERROR") {
      return error.message || "Please check your input and try again.";
    }

    if (error.status >= 500) {
      return "The service is temporarily unavailable. Please try again.";
    }

    return "Unable to complete your request. Please try again.";
  }

  function setFlashMessage(message, variant = "info") {
    try {
      sessionStorage.setItem(
        FLASH_STORAGE_KEY,
        JSON.stringify({ message: String(message), variant })
      );
    } catch {
      // Ignore sessionStorage restrictions
    }
  }

  function consumeFlashMessage() {
    try {
      const raw = sessionStorage.getItem(FLASH_STORAGE_KEY);
      if (!raw) return null;
      sessionStorage.removeItem(FLASH_STORAGE_KEY);
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.message === "string") {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }

  async function fetchCurrentUser() {
    const api = globalObj.ExpenseTrackerApi;
    if (!api) {
      throw new Error("API client is not loaded.");
    }
    try {
      const data = await api.request("/api/auth/me", { method: "GET" });
      return data?.user || null;
    } catch (error) {
      if (error && error.status === 401) {
        return null;
      }
      throw error;
    }
  }

  function bindPasswordToggle(toggleBtnId, inputId) {
    const btn = document.getElementById(toggleBtnId);
    const input = document.getElementById(inputId);
    if (!btn || !input) return;

    btn.addEventListener("click", () => {
      const isCurrentlyHidden = input.type === "password";
      input.type = isCurrentlyHidden ? "text" : "password";
      btn.setAttribute("aria-pressed", String(isCurrentlyHidden));
      btn.setAttribute(
        "aria-label",
        isCurrentlyHidden ? "Hide password" : "Show password"
      );
      const eyeOpen = btn.querySelector(".icon-eye-open");
      const eyeClosed = btn.querySelector(".icon-eye-closed");
      if (eyeOpen) eyeOpen.hidden = isCurrentlyHidden;
      if (eyeClosed) eyeClosed.hidden = !isCurrentlyHidden;
    });
  }

  function createAuthBroadcastChannel(onLogoutEvent, onThemeEvent, onLoginEvent) {
    if (typeof BroadcastChannel === "undefined") {
      return null;
    }
    try {
      const channel = new BroadcastChannel(AUTH_CHANNEL_NAME);
      channel.addEventListener("message", (event) => {
        if (event?.data?.type === "LOGOUT" && typeof onLogoutEvent === "function") {
          onLogoutEvent();
        } else if (
          event?.data?.type === "LOGIN" &&
          typeof onLoginEvent === "function"
        ) {
          onLoginEvent();
        } else if (
          event?.data?.type === "THEME_CHANGED" &&
          typeof onThemeEvent === "function"
        ) {
          onThemeEvent(event.data.themePreference, event.data.userId || null);
        }
      });
      return channel;
    } catch {
      return null;
    }
  }

  function broadcastLogin(channel) {
    if (channel) {
      try {
        channel.postMessage({ type: "LOGIN" });
      } catch {
        // Ignore broadcast errors
      }
    }
  }

  function broadcastLogout(channel) {
    if (channel) {
      try {
        channel.postMessage({ type: "LOGOUT" });
      } catch {
        // Ignore broadcast errors
      }
    }
  }

  function broadcastThemeChange(channel, themePreference, userId = null) {
    if (channel && (themePreference === "light" || themePreference === "dark")) {
      try {
        channel.postMessage({ type: "THEME_CHANGED", themePreference, userId: userId || null });
      } catch {
        // Ignore broadcast errors
      }
    }
  }

  function firstGrapheme(text) {
    if (!text) return "";
    if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
      const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
      for (const item of segmenter.segment(text)) {
        return item.segment;
      }
    }
    const chars = Array.from(text);
    return chars[0] || "";
  }

  function getUserInitials(fullName) {
    const parts = (typeof fullName === "string" ? fullName : "")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (parts.length === 0) return "?";
    if (parts.length === 1) {
      return firstGrapheme(parts[0]).toLocaleUpperCase();
    }
    const first = firstGrapheme(parts[0]);
    const last = firstGrapheme(parts[parts.length - 1]);
    return `${first}${last}`.toLocaleUpperCase();
  }

  function createGuestPageGuard({
    loadingScreenId = "auth-loading-screen",
    pageShellId = "auth-page-shell",
    unavailableScreenId = "auth-unavailable-screen",
    unavailableMessageId = "auth-unavailable-message",
    retryButtonId = "auth-retry-btn",
    onUnauthenticated,
    fetchUserFn = fetchCurrentUser,
    docObj = typeof document !== "undefined" ? document : null,
    winObj = typeof window !== "undefined" ? window : null,
    redirectFn = (url) => {
      if (winObj?.location && typeof winObj.location.replace === "function") {
        winObj.location.replace(url);
      }
    }
  } = {}) {
    let guardGeneration = 0;
    let inFlightCheck = null;
    let hasInitializedForm = false;
    let listenersBound = false;

    function showLoading() {
      const loadingEl = docObj?.getElementById(loadingScreenId);
      const shellEl = docObj?.getElementById(pageShellId);
      const errorEl = docObj?.getElementById(unavailableScreenId);
      if (loadingEl) loadingEl.hidden = false;
      if (shellEl) shellEl.hidden = true;
      if (errorEl) errorEl.hidden = true;
    }

    function showUnavailable(message) {
      const loadingEl = docObj?.getElementById(loadingScreenId);
      const shellEl = docObj?.getElementById(pageShellId);
      const errorEl = docObj?.getElementById(unavailableScreenId);
      const msgEl = docObj?.getElementById(unavailableMessageId);
      if (loadingEl) loadingEl.hidden = true;
      if (shellEl) shellEl.hidden = true;
      if (errorEl) errorEl.hidden = false;
      if (msgEl) msgEl.textContent = message;
    }

    function showGuestShell() {
      const loadingEl = docObj?.getElementById(loadingScreenId);
      const shellEl = docObj?.getElementById(pageShellId);
      const errorEl = docObj?.getElementById(unavailableScreenId);
      if (loadingEl) loadingEl.hidden = true;
      if (errorEl) errorEl.hidden = true;
      if (shellEl) shellEl.hidden = false;
      if (!hasInitializedForm && typeof onUnauthenticated === "function") {
        hasInitializedForm = true;
        onUnauthenticated();
      }
    }

    async function validateGuestSession({ forceRestart = false } = {}) {
      if (inFlightCheck && !forceRestart) {
        return inFlightCheck;
      }

      const gen = ++guardGeneration;
      showLoading();

      const run = (async () => {
        try {
          const user = await fetchUserFn();
          if (gen !== guardGeneration) {
            return { status: "stale" };
          }
          if (user) {
            redirectFn("/");
            return { status: "authenticated" };
          }
          showGuestShell();
          return { status: "unauthenticated" };
        } catch (error) {
          if (gen !== guardGeneration) {
            return { status: "stale" };
          }
          if (error && error.status === 401) {
            showGuestShell();
            return { status: "unauthenticated" };
          }
          showUnavailable(mapAuthErrorMessage(error));
          return { status: "error", error };
        } finally {
          if (inFlightCheck === run) {
            inFlightCheck = null;
          }
        }
      })();

      inFlightCheck = run;
      return run;
    }

    function start() {
      if (!listenersBound && docObj && winObj) {
        listenersBound = true;
        const retryBtn = docObj.getElementById(retryButtonId);
        if (retryBtn) {
          retryBtn.addEventListener("click", () => {
            validateGuestSession({ forceRestart: true });
          });
        }

        winObj.addEventListener("pageshow", (event) => {
          if (event?.persisted || hasInitializedForm) {
            return validateGuestSession({ forceRestart: true });
          }
          return undefined;
        });

        docObj.addEventListener("visibilitychange", () => {
          if (docObj.visibilityState === "visible" && hasInitializedForm) {
            validateGuestSession();
          }
        });
      }

      return validateGuestSession({ forceRestart: true });
    }

    return {
      start,
      validateGuestSession
    };
  }

  const exported = {
    normalizeEmail,
    validateLoginInput,
    validateRegistrationInput,
    validateFullName,
    validateChangePasswordInput,
    validateEmailOnlyInput,
    validateResetPasswordInput,
    extractAndStripFragmentToken,
    mapAuthErrorMessage,
    setFlashMessage,
    consumeFlashMessage,
    fetchCurrentUser,
    bindPasswordToggle,
    createAuthBroadcastChannel,
    broadcastLogin,
    broadcastLogout,
    broadcastThemeChange,
    createGuestPageGuard,
    getUserInitials
  };

  globalObj.ExpenseTrackerAuth = exported;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
})(typeof window !== "undefined" ? window : globalThis);
