// Registration Page Controller
(function initRegisterPage() {
  const api = window.ExpenseTrackerApi;
  const auth = window.ExpenseTrackerAuth;
  const theme = window.ExpenseTrackerTheme;

  let isSubmitting = false;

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
    setFieldError("register-full-name", "register-full-name-error", "");
    setFieldError("register-email", "register-email-error", "");
    setFieldError("register-password", "register-password-error", "");
    setFieldError("register-confirm-password", "register-confirm-password-error", "");

    const apiError = document.getElementById("register-api-error");
    if (apiError) {
      apiError.textContent = "";
      apiError.hidden = true;
    }
  }

  function showApiError(message) {
    const apiError = document.getElementById("register-api-error");
    if (apiError) {
      apiError.textContent = message;
      apiError.hidden = false;
    }
  }

  function setLoading(loading) {
    isSubmitting = loading;
    const btn = document.getElementById("register-submit-btn");
    if (btn) {
      btn.disabled = loading;
      btn.textContent = loading ? "Creating account..." : "Create account";
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (isSubmitting) return;

    clearErrors();

    const fullNameInput = document.getElementById("register-full-name");
    const emailInput = document.getElementById("register-email");
    const passwordInput = document.getElementById("register-password");
    const confirmInput = document.getElementById("register-confirm-password");

    const validation = auth.validateRegistrationInput({
      fullName: fullNameInput?.value || "",
      email: emailInput?.value || "",
      password: passwordInput?.value || "",
      confirmPassword: confirmInput?.value || ""
    });

    if (!validation.ok) {
      if (validation.errors.fullName) {
        setFieldError("register-full-name", "register-full-name-error", validation.errors.fullName);
      }
      if (validation.errors.email) {
        setFieldError("register-email", "register-email-error", validation.errors.email);
      }
      if (validation.errors.password) {
        setFieldError("register-password", "register-password-error", validation.errors.password);
      }
      if (validation.errors.confirmPassword) {
        setFieldError(
          "register-confirm-password",
          "register-confirm-password-error",
          validation.errors.confirmPassword
        );
      }

      const firstInvalid =
        (validation.errors.fullName && fullNameInput) ||
        (validation.errors.email && emailInput) ||
        (validation.errors.password && passwordInput) ||
        confirmInput;
      if (firstInvalid) firstInvalid.focus();
      return;
    }

    setLoading(true);
    try {
      await api.requestWithCsrf("/api/auth/register", {
        method: "POST",
        body: {
          fullName: validation.value.fullName,
          email: validation.value.email,
          password: validation.value.password
        }
      });

      // Clear sensitive fields and redirect to login with enumeration-resistant message
      if (passwordInput) passwordInput.value = "";
      if (confirmInput) confirmInput.value = "";
      if (emailInput) emailInput.value = "";
      if (fullNameInput) fullNameInput.value = "";

      auth.setFlashMessage(
        "Registration request received. If your account can be completed, check your email for verification instructions before signing in. You can also request another verification email if needed.",
        "info"
      );
      window.location.replace("/login");
    } catch (error) {
      showApiError(auth.mapAuthErrorMessage(error));
      setLoading(false);
    }
  }

  function initializeFormHandlers() {
    api.fetchCsrfToken().catch(() => {});

    const form = document.getElementById("register-form");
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

    auth.bindPasswordToggle("register-password-toggle", "register-password");
    auth.bindPasswordToggle("register-confirm-toggle", "register-confirm-password");

    const guard = auth.createGuestPageGuard({
      onUnauthenticated: initializeFormHandlers
    });

    auth.createAuthBroadcastChannel(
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
