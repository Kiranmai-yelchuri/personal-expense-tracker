// Reset Password Page Controller
(function initResetPasswordPage() {
  const api = window.ExpenseTrackerApi;
  const auth = window.ExpenseTrackerAuth;
  const theme = window.ExpenseTrackerTheme;

  let resetToken = null;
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
    setFieldError("reset-new-password", "reset-new-password-error", "");
    setFieldError("reset-confirm-password", "reset-confirm-password-error", "");
    const apiError = document.getElementById("reset-api-error");
    if (apiError) {
      apiError.textContent = "";
      apiError.hidden = true;
    }
  }

  function showApiError(message) {
    const apiError = document.getElementById("reset-api-error");
    if (apiError) {
      apiError.textContent = message;
      apiError.hidden = false;
    }
  }

  function setLoading(loading) {
    isSubmitting = loading;
    const btn = document.getElementById("reset-submit-btn");
    if (btn) {
      btn.disabled = loading;
      btn.textContent = loading ? "Resetting password..." : "Reset Password";
    }
  }

  function showOnlySection(sectionId) {
    for (const id of [
      "reset-state-missing",
      "reset-state-invalid",
      "reset-state-success",
      "reset-form"
    ]) {
      const el = document.getElementById(id);
      if (el) el.hidden = id !== sectionId;
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (isSubmitting || !resetToken) return;

    clearErrors();

    const newInput = document.getElementById("reset-new-password");
    const confirmInput = document.getElementById("reset-confirm-password");

    const validation = auth.validateResetPasswordInput({
      newPassword: newInput?.value || "",
      confirmNewPassword: confirmInput?.value || ""
    });

    if (!validation.ok) {
      if (validation.errors.newPassword) {
        setFieldError("reset-new-password", "reset-new-password-error", validation.errors.newPassword);
      }
      if (validation.errors.confirmNewPassword) {
        setFieldError(
          "reset-confirm-password",
          "reset-confirm-password-error",
          validation.errors.confirmNewPassword
        );
      }
      const firstInvalid = validation.errors.newPassword ? newInput : confirmInput;
      if (firstInvalid) firstInvalid.focus();
      return;
    }

    setLoading(true);
    try {
      await api.requestWithCsrf("/api/auth/reset-password", {
        method: "POST",
        body: {
          token: resetToken,
          newPassword: validation.value.newPassword
        }
      });

      resetToken = null;
      if (newInput) newInput.value = "";
      if (confirmInput) confirmInput.value = "";
      api.clearCsrfToken();

      showOnlySection("reset-state-success");
    } catch (error) {
      setLoading(false);

      if (error?.code === "INVALID_OR_EXPIRED_TOKEN") {
        resetToken = null;
        if (newInput) newInput.value = "";
        if (confirmInput) confirmInput.value = "";
        const invalidMsg = document.getElementById("reset-invalid-message");
        if (invalidMsg) {
          invalidMsg.textContent =
            error.message || "This password reset link is invalid or has expired.";
        }
        showOnlySection("reset-state-invalid");
        return;
      }

      if (error?.code === "PASSWORD_UNCHANGED" || error?.code === "VALIDATION_ERROR") {
        setFieldError("reset-new-password", "reset-new-password-error", error.message);
        return;
      }

      if (error?.isNetworkError || error?.status === 500 || error?.status === 503) {
        showApiError(
          "Could not confirm whether your password reset completed. Please try signing in with your new password or request a new reset link."
        );
        return;
      }

      showApiError(auth.mapAuthErrorMessage(error));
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

    auth.bindPasswordToggle("reset-new-password-toggle", "reset-new-password");
    auth.bindPasswordToggle("reset-confirm-password-toggle", "reset-confirm-password");

    const extracted = auth.extractAndStripFragmentToken(window.location, window.history);
    if (!extracted.token) {
      showOnlySection("reset-state-missing");
      return;
    }

    resetToken = extracted.token;
    showOnlySection("reset-form");

    const form = document.getElementById("reset-form");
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
