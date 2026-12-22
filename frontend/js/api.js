// Shared Same-Origin Fetch API Client & In-Memory CSRF Token Management
(function initApiModule(globalObj) {
  const DEFAULT_TIMEOUT_MS = 15000;
  let inMemoryCsrfToken = null;

  class ApiError extends Error {
    constructor({
      message,
      status = 0,
      code = "UNKNOWN_ERROR",
      isNetworkError = false,
      isAborted = false,
      retryAfterSeconds = null
    }) {
      super(message);
      this.name = "ApiError";
      this.status = status;
      this.code = code;
      this.isNetworkError = isNetworkError;
      this.isAborted = isAborted;
      this.retryAfterSeconds = retryAfterSeconds;
    }
  }

  function parseRetryAfter(response) {
    const raw = response.headers.get("Retry-After");
    if (!raw) return null;
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? num : null;
  }

  async function rawRequest(url, options = {}) {
    const {
      method = "GET",
      body = undefined,
      headers = {},
      timeoutMs = DEFAULT_TIMEOUT_MS,
      signal = null
    } = options;

    if (signal && signal.aborted) {
      throw new ApiError({
        message: "Request was cancelled.",
        status: 0,
        code: "REQUEST_ABORTED",
        isNetworkError: false,
        isAborted: true
      });
    }

    const controller = new AbortController();
    let timedOut = false;
    let abortedByCaller = false;

    const onCallerAbort = () => {
      abortedByCaller = true;
      controller.abort();
    };

    if (signal && typeof signal.addEventListener === "function") {
      signal.addEventListener("abort", onCallerAbort, { once: true });
    }

    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    const fetchOptions = {
      method,
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
      headers: {
        ...headers
      }
    };

    if (body !== undefined) {
      fetchOptions.headers["Content-Type"] = "application/json";
      fetchOptions.body = JSON.stringify(body);
    }

    let response;
    try {
      response = await fetch(url, fetchOptions);
    } catch (err) {
      clearTimeout(timer);
      if (signal && typeof signal.removeEventListener === "function") {
        signal.removeEventListener("abort", onCallerAbort);
      }
      if (abortedByCaller) {
        throw new ApiError({
          message: "Request was cancelled.",
          status: 0,
          code: "REQUEST_ABORTED",
          isNetworkError: false,
          isAborted: true
        });
      }
      throw new ApiError({
        message: "Unable to connect to the server. Check your connection and try again.",
        status: 0,
        code: timedOut || err?.name === "AbortError" ? "REQUEST_TIMEOUT" : "NETWORK_ERROR",
        isNetworkError: true
      });
    }
    clearTimeout(timer);
    if (signal && typeof signal.removeEventListener === "function") {
      signal.removeEventListener("abort", onCallerAbort);
    }

    let data = null;
    const contentType = response.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      try {
        data = await response.json();
      } catch {
        data = null;
      }
    }

    if (!response.ok) {
      const serverCode = data?.error?.code || `HTTP_${response.status}`;
      const serverMessage = data?.error?.message || "Request failed.";
      throw new ApiError({
        message: serverMessage,
        status: response.status,
        code: serverCode,
        isNetworkError: false,
        retryAfterSeconds: parseRetryAfter(response)
      });
    }

    return data;
  }

  async function fetchCsrfToken() {
    const data = await rawRequest("/api/auth/csrf", { method: "GET" });
    inMemoryCsrfToken = data?.csrfToken || null;
    return inMemoryCsrfToken;
  }

  function clearCsrfToken() {
    inMemoryCsrfToken = null;
  }

  async function getCsrfToken() {
    if (inMemoryCsrfToken) {
      return inMemoryCsrfToken;
    }
    return fetchCsrfToken();
  }

  function isCsrfError(error) {
    return (
      error instanceof ApiError &&
      error.status === 403 &&
      typeof error.code === "string" &&
      error.code.startsWith("CSRF_")
    );
  }

  /**
   * Perform a state-changing request with X-CSRF-Token.
   * Allows at most ONE controlled retry if the server explicitly rejected
   * the request with a 403 CSRF_* error before processing.
   */
  async function requestWithCsrf(url, options = {}) {
    let token = await getCsrfToken();

    try {
      return await rawRequest(url, {
        ...options,
        headers: {
          ...(options.headers || {}),
          "X-CSRF-Token": token || ""
        }
      });
    } catch (error) {
      if (isCsrfError(error)) {
        token = await fetchCsrfToken();
        return rawRequest(url, {
          ...options,
          headers: {
            ...(options.headers || {}),
            "X-CSRF-Token": token || ""
          }
        });
      }
      throw error;
    }
  }

  const exported = {
    ApiError,
    request: rawRequest,
    fetchCsrfToken,
    clearCsrfToken,
    requestWithCsrf
  };

  globalObj.ExpenseTrackerApi = exported;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
})(typeof window !== "undefined" ? window : globalThis);
