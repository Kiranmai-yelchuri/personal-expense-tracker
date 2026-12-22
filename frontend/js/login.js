// Login Page Controller
(function initLoginPage() {
  const api = window.ExpenseTrackerApi;
  const auth = window.ExpenseTrackerAuth;
  const theme = window.ExpenseTrackerTheme;

  let isSubmitting = false;
  let authChannel = null;

  function setFieldError(inputId, errorId, message) {
    const input = document.getElementById(inputId);
    const errorEl = document.getElementById(errorId);
    if (input) {
      input.classList.toggle("is-invalid", Boolean(message));
      input.setAttribute("aria-invalid", message ? "true" : "false");
    }
    if (errorEl) {
      errorEl.textContent = message || "";
    }
  }

  function clearErrors() {
    setFieldError("login-email", "login-email-error", "");
    setFieldError("login-password", "login-password-error", "");
    const apiError = document.getElementById("login-api-error");
    if (apiError) {
      apiError.textContent = "";
      apiError.hidden = true;
    }
    const resendWrap = document.getElementById("login-resend-wrap");
    if (resendWrap) {
      resendWrap.hidden = true;
    }
  }

  function showApiError(message, { showResend = false } = {}) {
    const apiError = document.getElementById("login-api-error");
    if (apiError) {
      apiError.textContent = message;
      apiError.hidden = false;
    }
    const resendWrap = document.getElementById("login-resend-wrap");
    if (resendWrap) {
      resendWrap.hidden = !showResend;
    }
  }

  function setLoading(loading) {
    isSubmitting = loading;
    const btn = document.getElementById("login-submit-btn");
    if (btn) {
      btn.disabled = loading;
      btn.textContent = loading ? "Signing in..." : "Sign in";
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (isSubmitting) return;

    clearErrors();

    const emailInput = document.getElementById("login-email");
    const passwordInput = document.getElementById("login-password");
    const rememberInput = document.getElementById("login-remember-me");

    const validation = auth.validateLoginInput({
      email: emailInput?.value || "",
      password: passwordInput?.value || ""
    });

    if (!validation.ok) {
      if (validation.errors.email) {
        setFieldError("login-email", "login-email-error", validation.errors.email);
      }
      if (validation.errors.password) {
        setFieldError("login-password", "login-password-error", validation.errors.password);
      }
      const firstInvalid = validation.errors.email ? emailInput : passwordInput;
      if (firstInvalid) firstInvalid.focus();
      return;
    }

    setLoading(true);
    try {
      await api.requestWithCsrf("/api/auth/login", {
        method: "POST",
        body: {
          email: validation.value.email,
          password: validation.value.password,
          rememberMe: Boolean(rememberInput?.checked)
        }
      });

      // Confirm authenticated session and refresh CSRF context for authenticated state
      const confirmedUser = await auth.fetchCurrentUser();
      if (!confirmedUser) {
        throw new Error("Session confirmation failed.");
      }

      api.clearCsrfToken();
      await api.fetchCsrfToken();

      if (passwordInput) passwordInput.value = "";
      auth.broadcastLogin(authChannel);
      window.location.replace("/");
    } catch (error) {
      showApiError(auth.mapAuthErrorMessage(error), {
        showResend: error?.code === "EMAIL_NOT_VERIFIED"
      });
      setLoading(false);
    }
  }

  function initializeFormHandlers() {
    const flash = auth.consumeFlashMessage();
    if (flash) {
      const flashEl = document.getElementById("login-flash");
      if (flashEl) {
        flashEl.textContent = flash.message;
        flashEl.hidden = false;
      }
    }

    // Pre-fetch CSRF token in background
    api.fetchCsrfToken().catch(() => {});

    const form = document.getElementById("login-form");
    if (form) {
      form.addEventListener("submit", handleSubmit);
    }
  }

  async function bootstrap() {
    if (theme) {
      theme.applyTheme(theme.getSavedTheme());
    }

    const themeToggle = document.getElementById("theme-toggle");
    if (themeToggle && theme) {
      themeToggle.addEventListener("click", () => theme.toggleTheme());
    }

    auth.bindPasswordToggle("login-password-toggle", "login-password");

    const guard = auth.createGuestPageGuard({
      onUnauthenticated: initializeFormHandlers
    });

    authChannel = auth.createAuthBroadcastChannel(
      null,
      null,
      () => {
        guard.validateGuestSession({ forceRestart: true });
      }
    );

    await guard.start();
  }

  document.addEventListener("DOMContentLoaded", bootstrap);
})();
