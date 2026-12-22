// Resend Verification Email Page Controller
(function initResendVerificationPage() {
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

  function clearAlerts() {
    setFieldError("resend-email", "resend-email-error", "");
    const apiError = document.getElementById("resend-api-error");
    if (apiError) {
      apiError.textContent = "";
      apiError.hidden = true;
    }
    const successEl = document.getElementById("resend-success");
    if (successEl) {
      successEl.textContent = "";
      successEl.hidden = true;
    }
  }

  function setLoading(loading) {
    isSubmitting = loading;
    const btn = document.getElementById("resend-submit-btn");
    if (btn) {
      btn.disabled = loading;
      btn.textContent = loading ? "Sending..." : "Send verification email";
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (isSubmitting) return;

    clearAlerts();
    const emailInput = document.getElementById("resend-email");
    const validation = auth.validateEmailOnlyInput({
      email: emailInput?.value || ""
    });

    if (!validation.ok) {
      setFieldError("resend-email", "resend-email-error", validation.errors.email);
      if (emailInput) emailInput.focus();
      return;
    }

    setLoading(true);
    try {
      const data = await api.requestWithCsrf("/api/auth/resend-verification", {
        method: "POST",
        body: { email: validation.value.email }
      });

      const successEl = document.getElementById("resend-success");
      if (successEl) {
        successEl.textContent =
          data?.message ||
          "If the account exists and requires verification, verification instructions will be sent.";
        successEl.hidden = false;
      }
    } catch (error) {
      const apiError = document.getElementById("resend-api-error");
      if (apiError) {
        apiError.textContent = auth.mapAuthErrorMessage(error);
        apiError.hidden = false;
      }
    } finally {
      setLoading(false);
    }
  }

  function bootstrap() {
    if (theme) {
      theme.applyTheme(theme.getSavedTheme());
    }

    const themeToggle = document.getElementById("theme-toggle");
    if (themeToggle && theme) {
      themeToggle.addEventListener("click", () => theme.toggleTheme());
    }

    const form = document.getElementById("resend-form");
    if (form) {
      form.addEventListener("submit", handleSubmit);
    }

    api.fetchCsrfToken().catch(() => {});
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})();
