// Email Verification Page Controller
(function initVerifyEmailPage() {
  const api = window.ExpenseTrackerApi;
  const auth = window.ExpenseTrackerAuth;
  const theme = window.ExpenseTrackerTheme;

  let verificationToken = null;
  let isSubmitting = false;

  const STATE_IDS = [
    "verify-state-ready",
    "verify-state-loading",
    "verify-state-success",
    "verify-state-missing",
    "verify-state-invalid",
    "verify-state-error"
  ];

  function showState(activeId) {
    for (const id of STATE_IDS) {
      const el = document.getElementById(id);
      if (el) el.hidden = id !== activeId;
    }
  }

  async function handleVerifyClick() {
    if (!verificationToken || isSubmitting) return;

    isSubmitting = true;
    const verifyBtn = document.getElementById("verify-email-btn");
    const retryBtn = document.getElementById("verify-retry-btn");
    if (verifyBtn) verifyBtn.disabled = true;
    if (retryBtn) retryBtn.disabled = true;
    showState("verify-state-loading");

    try {
      await api.requestWithCsrf("/api/auth/verify-email", {
        method: "POST",
        body: { token: verificationToken }
      });

      verificationToken = null;
      showState("verify-state-success");
    } catch (error) {
      if (
        error?.code === "INVALID_OR_EXPIRED_TOKEN" ||
        (error?.status === 400 && error?.code === "VALIDATION_ERROR")
      ) {
        verificationToken = null;
        const invalidMsg = document.getElementById("verify-invalid-message");
        if (invalidMsg) {
          invalidMsg.textContent =
            error.message || "This verification link is invalid or has expired.";
        }
        showState("verify-state-invalid");
      } else {
        const errMsg = document.getElementById("verify-error-message");
        if (errMsg) {
          errMsg.textContent = auth.mapAuthErrorMessage(error);
        }
        showState("verify-state-error");
      }
    } finally {
      isSubmitting = false;
      if (verifyBtn) verifyBtn.disabled = false;
      if (retryBtn) retryBtn.disabled = false;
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

    const extracted = auth.extractAndStripFragmentToken(window.location, window.history);
    if (!extracted.token) {
      showState("verify-state-missing");
      return;
    }

    verificationToken = extracted.token;
    showState("verify-state-ready");

    const verifyBtn = document.getElementById("verify-email-btn");
    if (verifyBtn) {
      verifyBtn.addEventListener("click", handleVerifyClick);
    }

    const retryBtn = document.getElementById("verify-retry-btn");
    if (retryBtn) {
      retryBtn.addEventListener("click", handleVerifyClick);
    }

    api.fetchCsrfToken().catch(() => {});
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})();
