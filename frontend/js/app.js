// Personal Expense Tracker - Phase 8: Budget Management

const THEME_STORAGE_KEY = "expense-tracker-theme";
const TRANSACTIONS_STORAGE_KEY = "expense-tracker-transactions";
const BUDGETS_STORAGE_KEY = "expense-tracker-budgets";

const SECTION_TITLES = {
  dashboard: "Dashboard",
  transactions: "Transactions",
  analytics: "Analytics",
  budgets: "Budgets",
  settings: "Settings"
};

const CATEGORIES = {
  income: ["Salary", "Pocket Money", "Freelance", "Gift", "Other"],
  expense: [
    "Food",
    "Travel",
    "Shopping",
    "Education",
    "Entertainment",
    "Health",
    "Bills",
    "Other"
  ]
};

const PAYMENT_METHODS = [
  "Not specified",
  "Cash",
  "UPI",
  "Debit Card",
  "Credit Card",
  "Bank Transfer",
  "Other"
];

const INR_FORMATTER = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});

// Runtime source of truth for transactions and budgets, synchronized with LocalStorage
const transactions = [];
const budgets = [];

const DEFAULT_ADVANCED_FILTERS = {
  type: "all",
  category: "all",
  paymentMethod: "all",
  dateFrom: "",
  dateTo: ""
};

const DEFAULT_FILTERS = {
  search: "",
  sortBy: "newest",
  ...DEFAULT_ADVANCED_FILTERS
};

const CATEGORY_COLORS = {
  Food: "#4f46e5",
  Travel: "#0ea5e9",
  Shopping: "#ec4899",
  Education: "#8b5cf6",
  Entertainment: "#f59e0b",
  Health: "#10b981",
  Bills: "#ef4444",
  Other: "#64748b"
};

const DEFAULT_ANALYTICS_PERIOD = {
  type: "this_month",
  customMonth: "",
  customYear: "",
  dateFrom: "",
  dateTo: ""
};

let filterState = { ...DEFAULT_FILTERS };
let draftFilterState = { ...DEFAULT_ADVANCED_FILTERS };
let analyticsPeriodState = { ...DEFAULT_ANALYTICS_PERIOD };
let draftAnalyticsPeriodState = { ...DEFAULT_ANALYTICS_PERIOD };

const chartInstances = {
  dashboardCategory: null,
  dashboardMonthly: null,
  analyticsCategory: null,
  analyticsMonthly: null,
  analyticsTrend: null,
  analyticsPayment: null
};
let editingTransactionId = null;
let deletingTransactionId = null;
let isSubmitting = false;
let isStorageWriteBlocked = false;
let isBudgetStorageWriteBlocked = false;
let editingBudgetId = null;
let deletingBudgetId = null;
let isBudgetSubmitting = false;
let selectedBudgetMonth = getCurrentLocalMonth();
let lastFocusedElement = null;

/* =========================================================
   Theme Management
   ========================================================= */
function getSavedTheme() {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return saved === "dark" ? "dark" : "light";
  } catch (error) {
    return "light";
  }
}

function saveTheme(theme) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch (error) {
    // Ignore storage errors if LocalStorage is unavailable
  }
}

function applyTheme(theme) {
  const isDark = theme === "dark";
  document.documentElement.setAttribute("data-theme", theme);

  const themeToggle = document.getElementById("theme-toggle");
  const themeToggleText = document.getElementById("theme-toggle-text");

  if (themeToggle) {
    themeToggle.setAttribute("aria-checked", String(isDark));
  }
  if (themeToggleText) {
    themeToggleText.textContent = isDark ? "Dark" : "Light";
  }
}

function toggleTheme() {
  if (currentUser && typeof handleAuthenticatedThemeToggle === "function") {
    handleAuthenticatedThemeToggle();
    return;
  }
  if (typeof window !== "undefined" && window.ExpenseTrackerTheme) {
    window.ExpenseTrackerTheme.toggleTheme(() => {
      renderDashboard();
      renderAnalytics();
    });
    return;
  }
  const currentTheme = document.documentElement.getAttribute("data-theme");
  const nextTheme = currentTheme === "dark" ? "light" : "dark";
  applyTheme(nextTheme);
  saveTheme(nextTheme);
  renderDashboard();
  renderAnalytics();
}

/* =========================================================
   Navigation & Mobile Sidebar
   ========================================================= */
function openMobileMenu() {
  const sidebar = document.getElementById("sidebar");
  const overlay = document.getElementById("sidebar-overlay");
  const menuToggle = document.getElementById("menu-toggle");

  if (sidebar) {
    sidebar.classList.add("is-open");
  }
  if (overlay) {
    overlay.classList.add("is-visible");
  }
  if (menuToggle) {
    menuToggle.setAttribute("aria-expanded", "true");
  }
}

function closeMobileMenu() {
  const sidebar = document.getElementById("sidebar");
  const overlay = document.getElementById("sidebar-overlay");
  const menuToggle = document.getElementById("menu-toggle");

  if (sidebar) {
    sidebar.classList.remove("is-open");
  }
  if (overlay) {
    overlay.classList.remove("is-visible");
  }
  if (menuToggle) {
    menuToggle.setAttribute("aria-expanded", "false");
  }
}

function navigateTo(sectionId) {
  if (!SECTION_TITLES[sectionId]) {
    return;
  }

  const sections = document.querySelectorAll(".content-section");
  sections.forEach((section) => {
    section.hidden = section.id !== `section-${sectionId}`;
  });

  const navItems = document.querySelectorAll(".nav-item");
  navItems.forEach((item) => {
    const isActive = item.dataset.section === sectionId;
    item.classList.toggle("is-active", isActive);
    if (isActive) {
      item.setAttribute("aria-current", "page");
    } else {
      item.removeAttribute("aria-current");
    }
  });

  const pageTitle = document.getElementById("page-title");
  if (pageTitle) {
    pageTitle.textContent = SECTION_TITLES[sectionId];
  }

  if (sectionId === "dashboard") {
    if (currentUser && typeof loadDashboardFromBackend === "function") {
      loadDashboardFromBackend();
    } else {
      renderDashboard();
    }
  } else if (sectionId === "analytics") {
    if (currentUser && typeof loadAnalyticsFromBackend === "function") {
      loadAnalyticsFromBackend();
    } else {
      renderAnalytics();
    }
  } else if (sectionId === "transactions") {
    if (currentUser && typeof loadTransactionsFromBackend === "function") {
      loadTransactionsFromBackend();
    } else {
      renderTransactionHistory();
    }
  } else if (sectionId === "budgets") {
    if (currentUser && typeof loadBudgetsFromBackend === "function") {
      loadBudgetsFromBackend();
    } else {
      renderBudgets();
    }
  } else if (sectionId === "settings") {
    if (currentUser && typeof loadSettingsProfile === "function") {
      loadSettingsProfile();
    } else if (typeof renderSettingsProfile === "function") {
      renderSettingsProfile();
    }
  }

  closeMobileMenu();
}

/* =========================================================
   Utilities: IDs, Dates, Currency, Notifications
   ========================================================= */
function generateTransactionId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `tx_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function getTodayLocalDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getCurrentLocalMonth() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function formatAmount(amount, type) {
  const formatted = INR_FORMATTER.format(amount);
  return type === "income" ? `+${formatted}` : `-${formatted}`;
}

function showToast(message, variant = "success") {
  const container = document.getElementById("toast-container");
  if (!container) {
    return;
  }

  const toast = document.createElement("div");
  toast.className = "toast";
  if (variant === "warning") {
    toast.classList.add("toast--warning");
  } else if (variant === "error") {
    toast.classList.add("toast--error");
  }
  toast.setAttribute("role", variant === "error" || variant === "warning" ? "alert" : "status");
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.remove();
  }, variant === "error" || variant === "warning" ? 5000 : 3000);
}

/* =========================================================
   LocalStorage Persistence & Data Integrity
   ========================================================= */
function setStorageWarningBanner(message) {
  const bannerIds = [
    "storage-warning-banner",
    "dashboard-storage-warning",
    "analytics-storage-warning"
  ];
  bannerIds.forEach((id) => {
    const banner = document.getElementById(id);
    if (!banner) {
      return;
    }
    if (!message) {
      banner.textContent = "";
      banner.hidden = true;
    } else {
      banner.textContent = message;
      banner.hidden = false;
    }
  });
}

function getStorageErrorMessage(error) {
  if (!error) {
    return "Unable to access browser storage.";
  }
  if (
    error.name === "QuotaExceededError" ||
    error.name === "NS_ERROR_DOM_QUOTA_REACHED"
  ) {
    return "Browser storage is full. Please free up space and try again.";
  }
  if (error.name === "SecurityError") {
    return "Browser storage access is restricted in this environment.";
  }
  return "Unable to save transactions to browser storage.";
}

function isValidStoredTransaction(record) {
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    return false;
  }

  if (typeof record.id !== "string" || record.id.trim() === "") {
    return false;
  }

  if (record.type !== "income" && record.type !== "expense") {
    return false;
  }

  if (typeof record.title !== "string" || record.title.trim() === "") {
    return false;
  }

  if (
    typeof record.amount !== "number" ||
    !Number.isFinite(record.amount) ||
    record.amount <= 0
  ) {
    return false;
  }

  const roundedAmount = Math.round(record.amount * 100) / 100;
  if (Math.abs(record.amount - roundedAmount) > 1e-9) {
    return false;
  }

  const allowedCategories = CATEGORIES[record.type] || [];
  if (typeof record.category !== "string" || !allowedCategories.includes(record.category)) {
    return false;
  }

  if (typeof record.date !== "string" || !isValidCalendarDate(record.date)) {
    return false;
  }

  if (
    record.paymentMethod !== undefined &&
    record.paymentMethod !== "" &&
    (typeof record.paymentMethod !== "string" ||
      !PAYMENT_METHODS.includes(record.paymentMethod))
  ) {
    return false;
  }

  if (record.notes !== undefined && typeof record.notes !== "string") {
    return false;
  }

  if (
    typeof record.createdAt !== "string" ||
    Number.isNaN(Date.parse(record.createdAt)) ||
    typeof record.updatedAt !== "string" ||
    Number.isNaN(Date.parse(record.updatedAt))
  ) {
    return false;
  }

  return true;
}

function loadTransactionsFromStorage() {
  isStorageWriteBlocked = false;
  setStorageWarningBanner("");

  let rawData = null;
  try {
    rawData = localStorage.getItem(TRANSACTIONS_STORAGE_KEY);
  } catch (error) {
    isStorageWriteBlocked = true;
    const msg = getStorageErrorMessage(error);
    setStorageWarningBanner(msg);
    showToast(msg, "warning");
    return;
  }

  if (rawData === null) {
    return;
  }

  let parsed = null;
  try {
    parsed = JSON.parse(rawData);
  } catch (error) {
    isStorageWriteBlocked = true;
    const msg =
      "Saved transaction data appears corrupted (invalid JSON). Existing stored data has been preserved, and new writes are paused until the issue is resolved.";
    setStorageWarningBanner(msg);
    showToast(msg, "warning");
    return;
  }

  if (!Array.isArray(parsed)) {
    isStorageWriteBlocked = true;
    const msg =
      "Saved transaction data has an unexpected format. Existing stored data has been preserved, and new writes are paused until the issue is resolved.";
    setStorageWarningBanner(msg);
    showToast(msg, "warning");
    return;
  }

  const seenIds = new Set();
  const validTransactions = [];
  let skippedCount = 0;

  parsed.forEach((item) => {
    if (!isValidStoredTransaction(item) || seenIds.has(item.id)) {
      skippedCount += 1;
      return;
    }

    seenIds.add(item.id);
    validTransactions.push({
      id: item.id,
      type: item.type,
      title: item.title.trim(),
      amount: Math.round(item.amount * 100) / 100,
      category: item.category,
      date: item.date,
      paymentMethod: item.paymentMethod || "Not specified",
      notes: typeof item.notes === "string" ? item.notes.trim() : "",
      createdAt: item.createdAt,
      updatedAt: item.updatedAt
    });
  });

  transactions.splice(0, transactions.length, ...validTransactions);

  if (skippedCount > 0) {
    const msg = `${skippedCount} invalid or duplicate stored transaction record(s) were skipped during loading.`;
    setStorageWarningBanner(msg);
    showToast(msg, "warning");
  }
}

function saveTransactionsToStorage(transactionList) {
  if (isStorageWriteBlocked) {
    return {
      ok: false,
      error:
        "Cannot save changes because existing stored data is corrupted or storage is restricted."
    };
  }

  try {
    localStorage.setItem(TRANSACTIONS_STORAGE_KEY, JSON.stringify(transactionList));
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: getStorageErrorMessage(error)
    };
  }
}

/* =========================================================
   Modal Accessibility Helpers
   ========================================================= */
function getActiveModal() {
  const txModal = document.getElementById("transaction-modal");
  if (txModal && !txModal.hidden) {
    return txModal;
  }
  const deleteModal = document.getElementById("delete-modal");
  if (deleteModal && !deleteModal.hidden) {
    return deleteModal;
  }
  const filterModal = document.getElementById("filter-modal");
  if (filterModal && !filterModal.hidden) {
    return filterModal;
  }
  const periodModal = document.getElementById("analytics-period-modal");
  if (periodModal && !periodModal.hidden) {
    return periodModal;
  }
  const budgetModal = document.getElementById("budget-modal");
  if (budgetModal && !budgetModal.hidden) {
    return budgetModal;
  }
  const deleteBudgetModal = document.getElementById("delete-budget-modal");
  if (deleteBudgetModal && !deleteBudgetModal.hidden) {
    return deleteBudgetModal;
  }
  const logoutModal = document.getElementById("logout-modal");
  if (logoutModal && !logoutModal.hidden) {
    return logoutModal;
  }
  return null;
}

function setBackgroundInert(isInert) {
  const appShell = document.querySelector(".app-shell");
  if (!appShell) {
    return;
  }
  if (isInert) {
    appShell.setAttribute("aria-hidden", "true");
    appShell.inert = true;
  } else {
    appShell.removeAttribute("aria-hidden");
    appShell.inert = false;
  }
}

function trapModalFocus(event) {
  const activeModal = getActiveModal();
  if (!activeModal || event.key !== "Tab") {
    return;
  }

  const focusableSelectors = [
    "button:not([disabled])",
    "input:not([disabled])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    "[tabindex]:not([tabindex='-1'])"
  ].join(", ");

  const focusable = Array.from(activeModal.querySelectorAll(focusableSelectors)).filter(
    (el) => el.offsetParent !== null
  );

  if (focusable.length === 0) {
    return;
  }

  const first = focusable[0];
  const last = focusable[focusable.length - 1];

  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

/* =========================================================
   Transaction Form & Validation
   ========================================================= */
function populateCategoryOptions(type, selectedCategory) {
  const categorySelect = document.getElementById("tx-category");
  if (!categorySelect) {
    return;
  }

  const options = CATEGORIES[type] || [];
  categorySelect.textContent = "";

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "Select a category";
  categorySelect.appendChild(placeholder);

  options.forEach((category) => {
    const option = document.createElement("option");
    option.value = category;
    option.textContent = category;
    if (category === selectedCategory) {
      option.selected = true;
    }
    categorySelect.appendChild(option);
  });
}

function getSelectedTransactionType() {
  const checked = document.querySelector('input[name="type"]:checked');
  return checked ? checked.value : "";
}

function setSelectedTransactionType(type) {
  const radio = document.querySelector(`input[name="type"][value="${type}"]`);
  if (radio) {
    radio.checked = true;
  }
}

function clearValidationErrors() {
  const errorIds = [
    "tx-type-error",
    "tx-title-error",
    "tx-amount-error",
    "tx-date-error",
    "tx-category-error",
    "tx-payment-method-error"
  ];
  errorIds.forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      el.textContent = "";
    }
  });

  document.querySelectorAll("#transaction-form .is-invalid").forEach((el) => {
    el.classList.remove("is-invalid");
  });
}

function setFieldError(fieldId, errorId, message) {
  const field = document.getElementById(fieldId);
  const errorEl = document.getElementById(errorId);
  if (field) {
    field.classList.add("is-invalid");
  }
  if (errorEl) {
    errorEl.textContent = message;
  }
}

function isValidCalendarDate(dateString) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
    return false;
  }
  const [year, month, day] = dateString.split("-").map(Number);
  const parsed = new Date(year, month - 1, day);
  return (
    parsed.getFullYear() === year &&
    parsed.getMonth() === month - 1 &&
    parsed.getDate() === day
  );
}

function validateTransactionInput() {
  clearValidationErrors();
  let isValid = true;
  let firstInvalidId = null;

  const markInvalid = (fieldId, errorId, message) => {
    setFieldError(fieldId, errorId, message);
    isValid = false;
    if (!firstInvalidId && fieldId) {
      firstInvalidId = fieldId;
    }
  };

  const type = getSelectedTransactionType();
  if (type !== "income" && type !== "expense") {
    markInvalid(null, "tx-type-error", "Please select a valid transaction type.");
  }

  const titleInput = document.getElementById("tx-title");
  const title = titleInput ? titleInput.value.trim() : "";
  if (!title) {
    markInvalid("tx-title", "tx-title-error", "Please enter a transaction title.");
  }

  const amountInput = document.getElementById("tx-amount");
  const rawAmount = amountInput ? amountInput.value.trim() : "";
  let parsedAmount = NaN;

  if (!rawAmount) {
    markInvalid("tx-amount", "tx-amount-error", "Please enter an amount.");
  } else if (!/^[+-]?\d+(\.\d+)?$/.test(rawAmount)) {
    markInvalid("tx-amount", "tx-amount-error", "Please enter a valid numeric amount.");
  } else {
    parsedAmount = Number(rawAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      markInvalid("tx-amount", "tx-amount-error", "Amount must be greater than zero.");
    } else if (!/^\d+(\.\d{1,2})?$/.test(rawAmount)) {
      markInvalid(
        "tx-amount",
        "tx-amount-error",
        "Amount can have at most two decimal places."
      );
    }
  }

  const dateInput = document.getElementById("tx-date");
  const date = dateInput ? dateInput.value.trim() : "";
  if (!date) {
    markInvalid("tx-date", "tx-date-error", "Please select a transaction date.");
  } else if (!isValidCalendarDate(date)) {
    markInvalid("tx-date", "tx-date-error", "Please enter a valid date (YYYY-MM-DD).");
  }

  const categoryInput = document.getElementById("tx-category");
  const category = categoryInput ? categoryInput.value : "";
  const allowedCategories = CATEGORIES[type] || [];
  if (!category || !allowedCategories.includes(category)) {
    markInvalid("tx-category", "tx-category-error", "Please select a valid category.");
  }

  const paymentInput = document.getElementById("tx-payment-method");
  const paymentMethod = paymentInput ? paymentInput.value : "Not specified";
  if (paymentMethod && !PAYMENT_METHODS.includes(paymentMethod)) {
    markInvalid(
      "tx-payment-method",
      "tx-payment-method-error",
      "Please select a valid payment method."
    );
  }

  const notesInput = document.getElementById("tx-notes");
  const notes = notesInput ? notesInput.value.trim() : "";

  if (!isValid && firstInvalidId) {
    const firstField = document.getElementById(firstInvalidId);
    if (firstField) {
      firstField.focus();
    }
    return null;
  }

  if (!isValid) {
    return null;
  }

  return {
    type,
    title,
    amount: Math.round(parsedAmount * 100) / 100,
    category,
    date,
    paymentMethod: paymentMethod || "Not specified",
    notes
  };
}

function resetTransactionForm() {
  const form = document.getElementById("transaction-form");
  if (form) {
    form.reset();
  }
  setSelectedTransactionType("expense");
  populateCategoryOptions("expense", "");
  const dateInput = document.getElementById("tx-date");
  if (dateInput) {
    dateInput.value = getTodayLocalDate();
  }
  clearValidationErrors();
}

async function openTransactionModal(transactionToEdit = null) {
  const modal = document.getElementById("transaction-modal");
  const modalTitle = document.getElementById("transaction-modal-title");
  const saveBtn = document.getElementById("tx-save-btn");

  if (!modal) {
    return;
  }

  lastFocusedElement = document.activeElement;
  resetTransactionForm();

  if (transactionToEdit) {
    let latestTx = transactionToEdit;
    if (currentUser && window.ExpenseTrackerTransactionsApi) {
      try {
        const res = await window.ExpenseTrackerTransactionsApi.getTransaction(transactionToEdit.id);
        if (!currentUser) return;
        if (res?.transaction) {
          latestTx = res.transaction;
        }
      } catch (error) {
        if (error?.status === 401) {
          handleFinancialUnauthorized();
          return;
        }
        if (error?.status === 404) {
          showToast("This transaction is no longer available. Refreshing list.", "warning");
          loadTransactionsFromBackend({ isBackgroundRefresh: true });
          return;
        }
        showToast(mapFinancialErrorMessage(error), "error");
        return;
      }
    }

    editingTransactionId = latestTx.id;
    editingTransactionSnapshot = latestTx;
    if (modalTitle) {
      modalTitle.textContent = "Edit Transaction";
    }
    if (saveBtn) {
      saveBtn.textContent = "Update Transaction";
    }

    setSelectedTransactionType(latestTx.type);
    populateCategoryOptions(latestTx.type, latestTx.category);

    document.getElementById("tx-title").value = latestTx.title;
    document.getElementById("tx-amount").value =
      typeof latestTx.amount === "string" ? latestTx.amount : Number(latestTx.amount).toFixed(2);
    document.getElementById("tx-date").value = latestTx.date;
    document.getElementById("tx-payment-method").value =
      latestTx.paymentMethod || "Not specified";
    document.getElementById("tx-notes").value = latestTx.notes || "";
  } else {
    editingTransactionId = null;
    editingTransactionSnapshot = null;
    if (modalTitle) {
      modalTitle.textContent = "Add Transaction";
    }
    if (saveBtn) {
      saveBtn.textContent = "Save Transaction";
    }
  }

  modal.hidden = false;
  setBackgroundInert(true);

  const titleInput = document.getElementById("tx-title");
  if (titleInput) {
    titleInput.focus();
  }
}

function setButtonLoadingState(btn, loading, loadingLabel, idleLabel) {
  if (!btn) return;
  btn.disabled = loading;
  btn.textContent = "";
  if (loading) {
    const spinner = document.createElement("span");
    spinner.className = "btn-spinner";
    spinner.setAttribute("aria-hidden", "true");
    btn.appendChild(spinner);
    btn.appendChild(document.createTextNode(loadingLabel));
  } else {
    btn.textContent = idleLabel;
  }
}

function closeTransactionModal() {
  const modal = document.getElementById("transaction-modal");
  if (!modal || modal.hidden) {
    return;
  }

  modal.hidden = true;
  const wasEdit = Boolean(editingTransactionId);
  editingTransactionId = null;
  editingTransactionSnapshot = null;
  isSubmitting = false;

  const saveBtn = document.getElementById("tx-save-btn");
  if (saveBtn) {
    setButtonLoadingState(saveBtn, false, "", wasEdit ? "Update Transaction" : "Save Transaction");
  }

  resetTransactionForm();
  setBackgroundInert(false);

  if (lastFocusedElement && typeof lastFocusedElement.focus === "function") {
    lastFocusedElement.focus();
    lastFocusedElement = null;
  }
}

async function handleTransactionSubmit(event) {
  event.preventDefault();

  if (isSubmitting) {
    return;
  }

  const saveBtn = document.getElementById("tx-save-btn");
  const isEdit = Boolean(editingTransactionId);
  const idleLabel = isEdit ? "Update Transaction" : "Save Transaction";
  const loadingLabel = isEdit ? "Updating..." : "Saving...";

  isSubmitting = true;
  setButtonLoadingState(saveBtn, true, loadingLabel, idleLabel);

  const validated = validateTransactionInput();
  if (!validated) {
    isSubmitting = false;
    setButtonLoadingState(saveBtn, false, loadingLabel, idleLabel);
    return;
  }

  const moneyHelper = window.ExpenseTrackerMoney;
  const amountCheck = moneyHelper
    ? moneyHelper.parseRupeesToPaise(document.getElementById("tx-amount")?.value || "")
    : { ok: true, normalized: validated.amount.toFixed(2) };
  if (!amountCheck.ok) {
    setFieldError("tx-amount", "tx-amount-error", amountCheck.error);
    isSubmitting = false;
    setButtonLoadingState(saveBtn, false, loadingLabel, idleLabel);
    return;
  }

  const payload = {
    type: validated.type,
    title: validated.title,
    amount: amountCheck.normalized,
    category: validated.category,
    date: validated.date,
    paymentMethod: validated.paymentMethod || null,
    notes: validated.notes || null
  };

  const authGen = financialStore ? financialStore.getAuthGeneration() : 0;
  const beforeTx = isEdit ? editingTransactionSnapshot : null;
  const preScopes = window.ExpenseTrackerFinancialState
    ? window.ExpenseTrackerFinancialState.computeAffectedBudgetScopes(beforeTx, {
        type: payload.type,
        category: payload.category,
        date: payload.date
      })
    : [];
  const preMonths = window.ExpenseTrackerFinancialState
    ? window.ExpenseTrackerFinancialState.getUniqueMonthsFromScopes(preScopes)
    : [];

  // Best-effort snapshot before mutation for warning transition evaluation
  const beforeBudgetsByMonth =
    preMonths.length > 0 ? await fetchBudgetSnapshotsForMonths(preMonths, authGen) : new Map();
  if (!currentUser || (financialStore && authGen !== financialStore.getAuthGeneration())) {
    isSubmitting = false;
    setButtonLoadingState(saveBtn, false, loadingLabel, idleLabel);
    return;
  }

  let savedResult;
  try {
    if (isEdit) {
      savedResult = await window.ExpenseTrackerTransactionsApi.updateTransaction(
        editingTransactionId,
        payload
      );
    } else {
      savedResult = await window.ExpenseTrackerTransactionsApi.createTransaction(payload);
    }
  } catch (error) {
    isSubmitting = false;
    setButtonLoadingState(saveBtn, false, loadingLabel, idleLabel);

    if (error?.status === 401) {
      handleFinancialUnauthorized();
      return;
    }

    if (error?.status === 409 && error?.code === "TRANSACTION_CONFLICT") {
      showToast(
        "This transaction was modified concurrently. Refreshing latest records before you retry.",
        "warning"
      );
      loadTransactionsFromBackend({ isBackgroundRefresh: true });
      return;
    }

    if (error?.status === 404) {
      closeTransactionModal();
      showToast("This transaction is no longer available. Refreshing list.", "warning");
      loadTransactionsFromBackend({ isBackgroundRefresh: true });
      return;
    }

    if (error?.isNetworkError || error?.status === 500 || error?.status === 503) {
      showToast(
        "Could not confirm whether the transaction was saved. Refreshing current records before you retry.",
        "warning"
      );
      loadTransactionsFromBackend({ isBackgroundRefresh: true });
      return;
    }

    showToast(mapFinancialErrorMessage(error), "error");
    return;
  }

  if (!currentUser || (financialStore && authGen !== financialStore.getAuthGeneration())) {
    return;
  }

  const savedTx = savedResult?.transaction || null;
  closeTransactionModal();

  let listRefreshOk = true;
  if (isSectionVisible("transactions") || (financialStore && financialStore.getTransactionsState().hasLoadedOnce)) {
    listRefreshOk = await loadTransactionsFromBackend({ isBackgroundRefresh: true });
  }

  if (!listRefreshOk) {
    showToast(
      isEdit
        ? "Transaction updated, but failed to refresh the list."
        : "Transaction saved, but failed to refresh the list.",
      "warning"
    );
  } else if (!isEdit && savedTx && !matchesTransactionFilters(savedTx, getEffectiveFilters().filters)) {
    showToast("Transaction added, but it is hidden by your current filters.", "warning");
  } else {
    showToast(isEdit ? "Transaction updated successfully." : "Transaction added successfully.", "success");
  }

  await refreshAffectedBudgetsAndEvaluateWarnings({
    beforeTx,
    afterTx: savedTx,
    beforeBudgetsByMonth,
    evaluateWarnings: Boolean(savedTx && savedTx.type === "expense"),
    authGen
  });

  if (typeof invalidateAndRefreshAggregates === "function") {
    await invalidateAndRefreshAggregates(authGen);
  }
}

/* =========================================================
   Delete Confirmation Modal
   ========================================================= */
function openDeleteModal(transactionId) {
  const items = financialStore ? financialStore.getTransactionsState().items : transactions;
  const transaction = items.find((tx) => tx.id === transactionId);
  const modal = document.getElementById("delete-modal");
  const messageEl = document.getElementById("delete-modal-message");

  if (!transaction || !modal || !messageEl) {
    return;
  }

  lastFocusedElement = document.activeElement;
  deletingTransactionId = transactionId;
  deletingTransactionSnapshot = transaction;

  const formattedAmount = formatBackendAmount(transaction.amount, transaction.type);
  messageEl.textContent = `Are you sure you want to delete "${transaction.title}" (${formattedAmount})? This action cannot be undone.`;

  modal.hidden = false;
  setBackgroundInert(true);

  const cancelBtn = document.getElementById("delete-cancel-btn");
  if (cancelBtn) {
    cancelBtn.focus();
  }
}

function closeDeleteModal() {
  const modal = document.getElementById("delete-modal");
  if (!modal || modal.hidden) {
    return;
  }

  modal.hidden = true;
  deletingTransactionId = null;
  deletingTransactionSnapshot = null;
  isDeletingTransaction = false;
  const confirmBtn = document.getElementById("delete-confirm-btn");
  if (confirmBtn) {
    setButtonLoadingState(confirmBtn, false, "", "Delete");
  }
  setBackgroundInert(false);

  if (lastFocusedElement && typeof lastFocusedElement.focus === "function") {
    lastFocusedElement.focus();
    lastFocusedElement = null;
  }
}

async function confirmDeleteTransaction() {
  if (!deletingTransactionId || isDeletingTransaction) {
    return;
  }

  const targetId = deletingTransactionId;
  const deletedSnapshot = deletingTransactionSnapshot;
  const confirmBtn = document.getElementById("delete-confirm-btn");
  isDeletingTransaction = true;
  setButtonLoadingState(confirmBtn, true, "Deleting...", "Delete");

  const authGen = financialStore ? financialStore.getAuthGeneration() : 0;

  try {
    await window.ExpenseTrackerTransactionsApi.deleteTransaction(targetId);
  } catch (error) {
    isDeletingTransaction = false;
    setButtonLoadingState(confirmBtn, false, "Deleting...", "Delete");

    if (error?.status === 401) {
      handleFinancialUnauthorized();
      return;
    }

    if (error?.status === 404) {
      closeDeleteModal();
      showToast("This transaction was already deleted. Refreshing list.", "info");
      await loadTransactionsFromBackend({ isBackgroundRefresh: true });
      await refreshAffectedBudgetsAndEvaluateWarnings({
        beforeTx: deletedSnapshot,
        afterTx: null,
        evaluateWarnings: false,
        authGen
      });
      if (typeof invalidateAndRefreshAggregates === "function") {
        await invalidateAndRefreshAggregates(authGen);
      }
      return;
    }

    showToast(mapFinancialErrorMessage(error), "error");
    return;
  }

  if (!currentUser || (financialStore && authGen !== financialStore.getAuthGeneration())) {
    return;
  }

  if (financialStore && window.ExpenseTrackerPagination) {
    const txState = financialStore.getTransactionsState();
    txState.page = window.ExpenseTrackerPagination.resolvePageAfterDelete({
      currentPage: txState.page,
      itemsOnPageBeforeDelete: txState.items.length,
      totalItemsBeforeDelete: txState.pagination?.totalItems || txState.items.length
    });
  }

  closeDeleteModal();
  const refreshed = await loadTransactionsFromBackend({ isBackgroundRefresh: true });
  if (refreshed) {
    showToast("Transaction deleted successfully.", "success");
  } else {
    showToast("Transaction deleted, but failed to refresh the list.", "warning");
  }

  await refreshAffectedBudgetsAndEvaluateWarnings({
    beforeTx: deletedSnapshot,
    afterTx: null,
    evaluateWarnings: false,
    authGen
  });

  if (typeof invalidateAndRefreshAggregates === "function") {
    await invalidateAndRefreshAggregates(authGen);
  }
}

/* =========================================================
   Transaction History Rendering (Safe DOM Construction)
   ========================================================= */
function getSortedTransactions() {
  return [...transactions].sort((a, b) => {
    const dateCompare = b.date.localeCompare(a.date);
    if (dateCompare !== 0) {
      return dateCompare;
    }
    return b.createdAt.localeCompare(a.createdAt);
  });
}

function createTableCell(label, text, className = "") {
  const td = document.createElement("td");
  td.setAttribute("data-label", label);
  if (className) {
    td.className = className;
  }
  td.textContent = text;
  return td;
}

/* =========================================================
   Filtering, Sorting & Filtered Summary
   ========================================================= */
function getCategoriesForFilterType(type) {
  if (type === "income") {
    return [...CATEGORIES.income];
  }
  if (type === "expense") {
    return [...CATEGORIES.expense];
  }
  return Array.from(new Set([...CATEGORIES.income, ...CATEGORIES.expense]));
}

function populateFilterCategoryOptions(type = draftFilterState.type, selectedCategory = draftFilterState.category) {
  const categorySelect = document.getElementById("modal-filter-category");
  if (!categorySelect) {
    return "all";
  }

  const validCategories = getCategoriesForFilterType(type);
  const resolvedCategory =
    selectedCategory !== "all" && validCategories.includes(selectedCategory)
      ? selectedCategory
      : "all";

  categorySelect.textContent = "";

  const allOption = document.createElement("option");
  allOption.value = "all";
  allOption.textContent = "All Categories";
  categorySelect.appendChild(allOption);

  validCategories.forEach((cat) => {
    const option = document.createElement("option");
    option.value = cat;
    option.textContent = cat;
    categorySelect.appendChild(option);
  });

  categorySelect.value = resolvedCategory;
  return resolvedCategory;
}

function getActiveAdvancedFilterCount(filters = filterState) {
  let count = 0;
  if (filters.type !== "all") count += 1;
  if (filters.category !== "all") count += 1;
  if (filters.paymentMethod !== "all") count += 1;
  if (filters.dateFrom) count += 1;
  if (filters.dateTo) count += 1;
  return count;
}

function updateAdvancedFilterUI() {
  const count = getActiveAdvancedFilterCount(filterState);
  const badge = document.getElementById("active-filter-count");
  const clearBtn = document.getElementById("clear-advanced-filters-btn");

  if (badge) {
    badge.textContent = String(count);
    badge.hidden = count === 0;
  }

  if (clearBtn) {
    clearBtn.hidden = count === 0;
  }
}

function clearModalFilterError() {
  const errorEl = document.getElementById("modal-filter-date-error");
  const dateFromInput = document.getElementById("modal-filter-date-from");
  const dateToInput = document.getElementById("modal-filter-date-to");

  if (errorEl) errorEl.textContent = "";
  if (dateFromInput) dateFromInput.classList.remove("is-invalid");
  if (dateToInput) dateToInput.classList.remove("is-invalid");
}

function openFilterModal() {
  const modal = document.getElementById("filter-modal");
  if (!modal) {
    return;
  }

  lastFocusedElement = document.activeElement;

  draftFilterState = {
    type: filterState.type,
    category: filterState.category,
    paymentMethod: filterState.paymentMethod,
    dateFrom: filterState.dateFrom,
    dateTo: filterState.dateTo
  };

  const typeSelect = document.getElementById("modal-filter-type");
  const paymentSelect = document.getElementById("modal-filter-payment-method");
  const dateFromInput = document.getElementById("modal-filter-date-from");
  const dateToInput = document.getElementById("modal-filter-date-to");

  if (typeSelect) typeSelect.value = draftFilterState.type;
  draftFilterState.category = populateFilterCategoryOptions(
    draftFilterState.type,
    draftFilterState.category
  );
  if (paymentSelect) paymentSelect.value = draftFilterState.paymentMethod;
  if (dateFromInput) dateFromInput.value = draftFilterState.dateFrom;
  if (dateToInput) dateToInput.value = draftFilterState.dateTo;

  clearModalFilterError();

  modal.hidden = false;
  setBackgroundInert(true);

  if (typeSelect) {
    typeSelect.focus();
  }
}

function closeFilterModal() {
  const modal = document.getElementById("filter-modal");
  if (!modal || modal.hidden) {
    return;
  }

  modal.hidden = true;
  clearModalFilterError();
  setBackgroundInert(false);

  if (lastFocusedElement && typeof lastFocusedElement.focus === "function") {
    lastFocusedElement.focus();
    lastFocusedElement = null;
  }
}

function applyFilterModal(event) {
  event.preventDefault();

  const validation = validateDateRange(
    draftFilterState.dateFrom,
    draftFilterState.dateTo
  );

  if (!validation.ok) {
    const errorEl = document.getElementById("modal-filter-date-error");
    const dateFromInput = document.getElementById("modal-filter-date-from");
    const dateToInput = document.getElementById("modal-filter-date-to");

    if (errorEl) errorEl.textContent = validation.error;
    if (dateFromInput) dateFromInput.classList.add("is-invalid");
    if (dateToInput) dateToInput.classList.add("is-invalid");
    if (dateFromInput) dateFromInput.focus();
    return;
  }

  filterState = {
    ...filterState,
    type: draftFilterState.type,
    category: draftFilterState.category,
    paymentMethod: draftFilterState.paymentMethod,
    dateFrom: draftFilterState.dateFrom,
    dateTo: draftFilterState.dateTo
  };

  if (financialStore) {
    const txState = financialStore.getTransactionsState();
    txState.appliedFilters = {
      type: filterState.type,
      category: filterState.category,
      paymentMethod: filterState.paymentMethod,
      from: filterState.dateFrom,
      to: filterState.dateTo
    };
    txState.page = 1;
  }

  closeFilterModal();
  updateAdvancedFilterUI();
  if (currentUser) {
    loadTransactionsFromBackend();
  } else {
    renderTransactionHistory();
  }
}

function resetAdvancedFiltersFromModal() {
  draftFilterState = { ...DEFAULT_ADVANCED_FILTERS };
  filterState = {
    ...filterState,
    ...DEFAULT_ADVANCED_FILTERS
  };

  if (financialStore) {
    const txState = financialStore.getTransactionsState();
    txState.appliedFilters = {
      type: "all",
      category: "all",
      paymentMethod: "all",
      from: "",
      to: ""
    };
    txState.page = 1;
  }

  closeFilterModal();
  updateAdvancedFilterUI();
  if (currentUser) {
    loadTransactionsFromBackend();
  } else {
    renderTransactionHistory();
  }
}

function clearAdvancedFilters() {
  filterState = {
    ...filterState,
    ...DEFAULT_ADVANCED_FILTERS
  };

  if (financialStore) {
    const txState = financialStore.getTransactionsState();
    txState.appliedFilters = {
      type: "all",
      category: "all",
      paymentMethod: "all",
      from: "",
      to: ""
    };
    txState.page = 1;
  }

  updateAdvancedFilterUI();
  if (currentUser) {
    loadTransactionsFromBackend();
  } else {
    renderTransactionHistory();
  }
}

function validateDateRange(dateFrom, dateTo) {
  if (dateFrom && !isValidCalendarDate(dateFrom)) {
    return { ok: false, error: "Please enter a valid From Date (YYYY-MM-DD)." };
  }
  if (dateTo && !isValidCalendarDate(dateTo)) {
    return { ok: false, error: "Please enter a valid To Date (YYYY-MM-DD)." };
  }
  if (dateFrom && dateTo && dateFrom > dateTo) {
    return { ok: false, error: "From Date cannot be later than To Date." };
  }
  return { ok: true };
}

function getEffectiveFilters() {
  const validation = validateDateRange(filterState.dateFrom, filterState.dateTo);
  if (!validation.ok) {
    return {
      isDateRangeValid: false,
      error: validation.error,
      filters: {
        ...filterState,
        dateFrom: "",
        dateTo: ""
      }
    };
  }
  return {
    isDateRangeValid: true,
    error: "",
    filters: { ...filterState }
  };
}

function matchesTransactionFilters(tx, filters) {
  const query = (filters.search || "").trim().toLowerCase();
  if (query) {
    const titleMatch = tx.title.toLowerCase().includes(query);
    const notesMatch = (tx.notes || "").toLowerCase().includes(query);
    if (!titleMatch && !notesMatch) {
      return false;
    }
  }

  if (filters.type !== "all" && tx.type !== filters.type) {
    return false;
  }

  if (filters.category !== "all" && tx.category !== filters.category) {
    return false;
  }

  if (filters.paymentMethod !== "all") {
    const txMethod = tx.paymentMethod || "Not specified";
    if (txMethod !== filters.paymentMethod) {
      return false;
    }
  }

  if (filters.dateFrom && tx.date < filters.dateFrom) {
    return false;
  }

  if (filters.dateTo && tx.date > filters.dateTo) {
    return false;
  }

  return true;
}

function filterTransactions(transactionList, filters) {
  return transactionList.filter((tx) => matchesTransactionFilters(tx, filters));
}

function sortTransactions(transactionList, sortBy = "newest") {
  return [...transactionList].sort((a, b) => {
    if (sortBy === "oldest") {
      const dateCompare = a.date.localeCompare(b.date);
      if (dateCompare !== 0) {
        return dateCompare;
      }
      const createdCompare = a.createdAt.localeCompare(b.createdAt);
      if (createdCompare !== 0) {
        return createdCompare;
      }
      return a.id.localeCompare(b.id);
    }

    if (sortBy === "highest") {
      if (b.amount !== a.amount) {
        return b.amount - a.amount;
      }
      const dateCompare = b.date.localeCompare(a.date);
      if (dateCompare !== 0) {
        return dateCompare;
      }
      const createdCompare = b.createdAt.localeCompare(a.createdAt);
      if (createdCompare !== 0) {
        return createdCompare;
      }
      return a.id.localeCompare(b.id);
    }

    if (sortBy === "lowest") {
      if (a.amount !== b.amount) {
        return a.amount - b.amount;
      }
      const dateCompare = b.date.localeCompare(a.date);
      if (dateCompare !== 0) {
        return dateCompare;
      }
      const createdCompare = b.createdAt.localeCompare(a.createdAt);
      if (createdCompare !== 0) {
        return createdCompare;
      }
      return a.id.localeCompare(b.id);
    }

    // Default: "newest"
    const dateCompare = b.date.localeCompare(a.date);
    if (dateCompare !== 0) {
      return dateCompare;
    }
    const createdCompare = b.createdAt.localeCompare(a.createdAt);
    if (createdCompare !== 0) {
      return createdCompare;
    }
    return a.id.localeCompare(b.id);
  });
}

function getFilteredAndSortedTransactions(transactionList, filters) {
  const filtered = filterTransactions(transactionList, filters);
  return sortTransactions(filtered, filters.sortBy);
}

function renderFilteredSummary(filteredList) {
  const incomeEl = document.getElementById("filtered-total-income");
  const expensesEl = document.getElementById("filtered-total-expenses");
  const netEl = document.getElementById("filtered-net-amount");

  if (!incomeEl || !expensesEl || !netEl) {
    return;
  }

  if (isStorageWriteBlocked) {
    incomeEl.textContent = "Unavailable";
    expensesEl.textContent = "Unavailable";
    netEl.textContent = "Unavailable";
    netEl.classList.remove("summary-value--negative");
    return;
  }

  const totals = calculateDashboardTotals(filteredList);
  if (!totals.ok) {
    incomeEl.textContent = "Unavailable";
    expensesEl.textContent = "Unavailable";
    netEl.textContent = "Unavailable";
    netEl.classList.remove("summary-value--negative");
    return;
  }

  incomeEl.textContent = INR_FORMATTER.format(totals.totalIncome);
  expensesEl.textContent = INR_FORMATTER.format(totals.totalExpenses);
  netEl.textContent = formatBalance(totals.availableBalance);
  netEl.classList.toggle("summary-value--negative", totals.availableBalancePaise < 0);
}

function resetFilters() {
  filterState = { ...DEFAULT_FILTERS };
  draftFilterState = { ...DEFAULT_ADVANCED_FILTERS };

  const searchInput = document.getElementById("filter-search");
  const sortSelect = document.getElementById("filter-sort");

  if (searchInput) searchInput.value = "";
  if (sortSelect) sortSelect.value = "newest";

  if (financialStore) {
    const txState = financialStore.getTransactionsState();
    txState.search = "";
    txState.sort = "newest";
    txState.appliedFilters = {
      type: "all",
      category: "all",
      paymentMethod: "all",
      from: "",
      to: ""
    };
    txState.page = 1;
  }

  updateAdvancedFilterUI();
  if (currentUser) {
    loadTransactionsFromBackend();
  } else {
    renderTransactionHistory();
  }
}

function formatBackendAmount(amountStr, type) {
  const moneyHelper = window.ExpenseTrackerMoney;
  const formatted = moneyHelper
    ? moneyHelper.formatRupeeStringINR(String(amountStr || "0.00"))
    : INR_FORMATTER.format(Number(amountStr) || 0);
  return type === "income" ? `+${formatted}` : `-${formatted}`;
}

function renderFilteredSummaryFromBackend(summary) {
  const incomeEl = document.getElementById("filtered-total-income");
  const expensesEl = document.getElementById("filtered-total-expenses");
  const netEl = document.getElementById("filtered-net-amount");
  const moneyHelper = window.ExpenseTrackerMoney;

  const totalIncome = summary?.totalIncome || "0.00";
  const totalExpenses = summary?.totalExpenses || "0.00";
  const balance = summary?.balance || "0.00";

  if (incomeEl) {
    incomeEl.textContent = moneyHelper ? moneyHelper.formatRupeeStringINR(totalIncome) : totalIncome;
  }
  if (expensesEl) {
    expensesEl.textContent = moneyHelper ? moneyHelper.formatRupeeStringINR(totalExpenses) : totalExpenses;
  }
  if (netEl) {
    netEl.textContent = moneyHelper ? moneyHelper.formatRupeeStringINR(balance) : balance;
    const isNeg = typeof balance === "string" && balance.startsWith("-");
    netEl.classList.toggle("summary-value--negative", isNeg);
  }
}

function renderTransactionPagination(pagination) {
  const nav = document.getElementById("transactions-pagination");
  if (!nav || !window.ExpenseTrackerPagination) return;

  const model = window.ExpenseTrackerPagination.buildPaginationModel(pagination || {});
  nav.textContent = "";

  if (model.totalItems === 0 || model.totalPages <= 1) {
    nav.hidden = true;
    return;
  }

  nav.hidden = false;

  const info = document.createElement("span");
  info.className = "pagination-info";
  const noun = model.totalItems === 1 ? "transaction" : "transactions";
  info.textContent = `Showing ${model.startItem}–${model.endItem} of ${model.totalItems} ${noun}`;

  const controls = document.createElement("div");
  controls.className = "pagination-controls";

  const prevBtn = document.createElement("button");
  prevBtn.type = "button";
  prevBtn.className = "pagination-btn";
  prevBtn.textContent = "Previous";
  prevBtn.disabled = !model.hasPreviousPage;
  prevBtn.setAttribute("aria-label", "Previous page");
  prevBtn.addEventListener("click", () => {
    if (model.hasPreviousPage && financialStore) {
      financialStore.getTransactionsState().page = model.page - 1;
      loadTransactionsFromBackend();
    }
  });
  controls.appendChild(prevBtn);

  model.items.forEach((item) => {
    if (item.type === "ellipsis") {
      const ell = document.createElement("span");
      ell.className = "pagination-ellipsis";
      ell.setAttribute("aria-hidden", "true");
      ell.textContent = "...";
      controls.appendChild(ell);
      return;
    }

    const pageBtn = document.createElement("button");
    pageBtn.type = "button";
    pageBtn.className = item.isCurrent
      ? "pagination-btn pagination-btn--active"
      : "pagination-btn";
    pageBtn.textContent = String(item.page);
    pageBtn.setAttribute("aria-label", `Page ${item.page}`);
    if (item.isCurrent) {
      pageBtn.setAttribute("aria-current", "page");
      pageBtn.disabled = true;
    } else {
      pageBtn.addEventListener("click", () => {
        if (financialStore) {
          financialStore.getTransactionsState().page = item.page;
          loadTransactionsFromBackend();
        }
      });
    }
    controls.appendChild(pageBtn);
  });

  const nextBtn = document.createElement("button");
  nextBtn.type = "button";
  nextBtn.className = "pagination-btn";
  nextBtn.textContent = "Next";
  nextBtn.disabled = !model.hasNextPage;
  nextBtn.setAttribute("aria-label", "Next page");
  nextBtn.addEventListener("click", () => {
    if (model.hasNextPage && financialStore) {
      financialStore.getTransactionsState().page = model.page + 1;
      loadTransactionsFromBackend();
    }
  });
  controls.appendChild(nextBtn);

  nav.appendChild(info);
  nav.appendChild(controls);
}

function hasActiveTransactionSearchOrFilters(txState) {
  if (!txState) return false;
  if ((txState.search || "").trim()) return true;
  const f = txState.appliedFilters || {};
  return (
    (f.type && f.type !== "all") ||
    (f.category && f.category !== "all") ||
    (f.paymentMethod && f.paymentMethod !== "all") ||
    Boolean(f.from) ||
    Boolean(f.to)
  );
}

function renderTransactionHistory() {
  const emptyState = document.getElementById("transactions-empty-state");
  const noMatchState = document.getElementById("transactions-no-match-state");
  const loadingState = document.getElementById("transactions-loading-state");
  const errorState = document.getElementById("transactions-error-state");
  const errorMsgEl = document.getElementById("transactions-error-message");
  const refreshingEl = document.getElementById("transactions-refreshing-indicator");
  const listWrapper = document.getElementById("transactions-list-wrapper");
  const tbody = document.getElementById("transactions-tbody");
  const resultCountEl = document.getElementById("transactions-result-count");
  const paginationNav = document.getElementById("transactions-pagination");

  if (!emptyState || !listWrapper || !tbody) {
    return;
  }

  const txState = financialStore ? financialStore.getTransactionsState() : null;
  if (!currentUser || !txState) {
    if (loadingState) loadingState.hidden = true;
    if (errorState) errorState.hidden = true;
    if (refreshingEl) refreshingEl.hidden = true;
    if (noMatchState) noMatchState.hidden = true;
    if (paginationNav) paginationNav.hidden = true;
    emptyState.hidden = false;
    listWrapper.hidden = true;
    tbody.textContent = "";
    renderFilteredSummaryFromBackend(null);
    return;
  }

  if (refreshingEl) {
    refreshingEl.hidden = !txState.refreshing;
  }

  if (txState.loading) {
    if (loadingState) loadingState.hidden = false;
    if (errorState) errorState.hidden = true;
    emptyState.hidden = true;
    if (noMatchState) noMatchState.hidden = true;
    listWrapper.hidden = true;
    if (paginationNav) paginationNav.hidden = true;
    if (resultCountEl) resultCountEl.textContent = "Loading transactions...";
    return;
  }

  if (loadingState) loadingState.hidden = true;

  if (txState.error && !txState.hasLoadedOnce) {
    if (errorState) errorState.hidden = false;
    if (errorMsgEl) errorMsgEl.textContent = txState.error;
    emptyState.hidden = true;
    if (noMatchState) noMatchState.hidden = true;
    listWrapper.hidden = true;
    if (paginationNav) paginationNav.hidden = true;
    if (resultCountEl) resultCountEl.textContent = "Unable to load transactions";
    renderFilteredSummaryFromBackend(null);
    return;
  }

  if (errorState) errorState.hidden = true;

  renderFilteredSummaryFromBackend(txState.summary);

  const items = txState.items || [];
  const totalItems = txState.pagination?.totalItems ?? items.length;
  const noun = totalItems === 1 ? "transaction" : "transactions";
  if (resultCountEl) {
    if (totalItems === 0) {
      resultCountEl.textContent = "Showing 0 of 0 transactions";
    } else if (window.ExpenseTrackerPagination) {
      const model = window.ExpenseTrackerPagination.buildPaginationModel(txState.pagination);
      resultCountEl.textContent = `Showing ${model.startItem}–${model.endItem} of ${totalItems} ${noun}`;
    } else {
      resultCountEl.textContent = `Showing ${items.length} of ${totalItems} ${noun}`;
    }
  }

  tbody.textContent = "";

  if (totalItems === 0) {
    listWrapper.hidden = true;
    if (paginationNav) paginationNav.hidden = true;
    if (hasActiveTransactionSearchOrFilters(txState)) {
      emptyState.hidden = true;
      if (noMatchState) noMatchState.hidden = false;
    } else {
      emptyState.hidden = false;
      if (noMatchState) noMatchState.hidden = true;
    }
    return;
  }

  emptyState.hidden = true;
  if (noMatchState) noMatchState.hidden = true;
  listWrapper.hidden = false;

  items.forEach((tx) => {
    const row = document.createElement("tr");

    // Date
    row.appendChild(createTableCell("Date", tx.date));

    // Title + optional notes
    const titleTd = document.createElement("td");
    titleTd.setAttribute("data-label", "Title");
    const titleMain = document.createElement("div");
    titleMain.className = "tx-title-main";
    titleMain.textContent = tx.title;
    titleTd.appendChild(titleMain);

    if (tx.notes) {
      const notesSub = document.createElement("div");
      notesSub.className = "tx-notes-sub";
      notesSub.textContent = tx.notes;
      titleTd.appendChild(notesSub);
    }
    row.appendChild(titleTd);

    // Type badge
    const typeTd = document.createElement("td");
    typeTd.setAttribute("data-label", "Type");
    const typeBadge = document.createElement("span");
    typeBadge.className = `type-badge type-badge--${tx.type}`;
    typeBadge.textContent = tx.type === "income" ? "Income" : "Expense";
    typeTd.appendChild(typeBadge);
    row.appendChild(typeTd);

    // Category
    row.appendChild(createTableCell("Category", tx.category));

    // Payment method
    row.appendChild(
      createTableCell("Payment Method", tx.paymentMethod || "Not specified")
    );

    // Amount
    const amountClass =
      tx.type === "income"
        ? "text-right amount-cell amount-income"
        : "text-right amount-cell amount-expense";
    row.appendChild(
      createTableCell("Amount", formatBackendAmount(tx.amount, tx.type), amountClass)
    );

    // Actions
    const actionsTd = document.createElement("td");
    actionsTd.setAttribute("data-label", "Actions");
    actionsTd.className = "text-right";

    const actionsWrap = document.createElement("div");
    actionsWrap.className = "tx-actions";

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn btn-secondary btn-sm";
    editBtn.textContent = "Edit";
    editBtn.setAttribute("aria-label", `Edit ${tx.title}`);
    editBtn.addEventListener("click", () => openTransactionModal(tx));

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "btn btn-danger btn-sm";
    deleteBtn.textContent = "Delete";
    deleteBtn.setAttribute("aria-label", `Delete ${tx.title}`);
    deleteBtn.addEventListener("click", () => openDeleteModal(tx.id));

    actionsWrap.appendChild(editBtn);
    actionsWrap.appendChild(deleteBtn);
    actionsTd.appendChild(actionsWrap);
    row.appendChild(actionsTd);

    tbody.appendChild(row);
  });

  renderTransactionPagination(txState.pagination);
}

/* =========================================================
   Event Binding & Initialization
   ========================================================= */
function bindEvents() {
  // Navigation
  document.querySelectorAll(".nav-item").forEach((item) => {
    item.addEventListener("click", () => {
      navigateTo(item.dataset.section);
    });
  });

  const menuToggle = document.getElementById("menu-toggle");
  if (menuToggle) {
    menuToggle.addEventListener("click", openMobileMenu);
  }

  const sidebarClose = document.getElementById("sidebar-close");
  if (sidebarClose) {
    sidebarClose.addEventListener("click", closeMobileMenu);
  }

  const overlay = document.getElementById("sidebar-overlay");
  if (overlay) {
    overlay.addEventListener("click", closeMobileMenu);
  }

  // Theme toggle
  const themeToggle = document.getElementById("theme-toggle");
  if (themeToggle) {
    themeToggle.addEventListener("click", toggleTheme);
  }

  // Add Transaction buttons (Dashboard & Transactions)
  document.querySelectorAll(".js-add-transaction-btn").forEach((btn) => {
    btn.addEventListener("click", () => openTransactionModal(null));
  });

  // Transaction type change updates categories
  document.querySelectorAll('input[name="type"]').forEach((radio) => {
    radio.addEventListener("change", (event) => {
      populateCategoryOptions(event.target.value, "");
    });
  });

  // Transaction Modal controls
  const transactionForm = document.getElementById("transaction-form");
  if (transactionForm) {
    transactionForm.addEventListener("submit", handleTransactionSubmit);
  }

  const txModalClose = document.getElementById("transaction-modal-close");
  if (txModalClose) {
    txModalClose.addEventListener("click", closeTransactionModal);
  }

  const txCancelBtn = document.getElementById("tx-cancel-btn");
  if (txCancelBtn) {
    txCancelBtn.addEventListener("click", closeTransactionModal);
  }

  const txModalBackdrop = document.getElementById("transaction-modal");
  if (txModalBackdrop) {
    txModalBackdrop.addEventListener("click", (event) => {
      if (event.target === txModalBackdrop) {
        closeTransactionModal();
      }
    });
  }

  // Delete Modal controls
  const deleteModalClose = document.getElementById("delete-modal-close");
  if (deleteModalClose) {
    deleteModalClose.addEventListener("click", closeDeleteModal);
  }

  const deleteCancelBtn = document.getElementById("delete-cancel-btn");
  if (deleteCancelBtn) {
    deleteCancelBtn.addEventListener("click", closeDeleteModal);
  }

  const deleteConfirmBtn = document.getElementById("delete-confirm-btn");
  if (deleteConfirmBtn) {
    deleteConfirmBtn.addEventListener("click", confirmDeleteTransaction);
  }

  const deleteModalBackdrop = document.getElementById("delete-modal");
  if (deleteModalBackdrop) {
    deleteModalBackdrop.addEventListener("click", (event) => {
      if (event.target === deleteModalBackdrop) {
        closeDeleteModal();
      }
    });
  }

  // View All Transactions button on Dashboard
  const viewAllBtn = document.getElementById("view-all-transactions-btn");
  if (viewAllBtn) {
    viewAllBtn.addEventListener("click", () => navigateTo("transactions"));
  }

  // Compact Search, Sort & Filter Modal controls
  const filterSearch = document.getElementById("filter-search");
  if (filterSearch) {
    filterSearch.addEventListener("input", (event) => {
      filterState.search = event.target.value;
      if (financialStore) {
        const txState = financialStore.getTransactionsState();
        txState.search = event.target.value;
        txState.page = 1;
      }
      if (searchDebounceTimer) {
        clearTimeout(searchDebounceTimer);
      }
      searchDebounceTimer = setTimeout(() => {
        if (currentUser) {
          loadTransactionsFromBackend();
        } else {
          renderTransactionHistory();
        }
      }, 300);
    });
  }

  const filterSort = document.getElementById("filter-sort");
  if (filterSort) {
    filterSort.addEventListener("change", (event) => {
      filterState.sortBy = event.target.value;
      if (financialStore) {
        const txState = financialStore.getTransactionsState();
        txState.sort = event.target.value;
        txState.page = 1;
      }
      if (currentUser) {
        loadTransactionsFromBackend();
      } else {
        renderTransactionHistory();
      }
    });
  }

  const txRetryBtn = document.getElementById("transactions-retry-btn");
  if (txRetryBtn) {
    txRetryBtn.addEventListener("click", () => {
      if (currentUser) {
        loadTransactionsFromBackend();
      }
    });
  }

  const budgetsRetryBtn = document.getElementById("budgets-retry-btn");
  if (budgetsRetryBtn) {
    budgetsRetryBtn.addEventListener("click", () => {
      if (currentUser) {
        loadBudgetsFromBackend();
      }
    });
  }

  const dashboardRetryBtn = document.getElementById("dashboard-retry-btn");
  if (dashboardRetryBtn) {
    dashboardRetryBtn.addEventListener("click", () => {
      if (currentUser) {
        loadDashboardFromBackend({ force: true });
      }
    });
  }

  const analyticsRetryBtn = document.getElementById("analytics-retry-btn");
  if (analyticsRetryBtn) {
    analyticsRetryBtn.addEventListener("click", () => {
      if (currentUser) {
        loadAnalyticsFromBackend({ force: true });
      }
    });
  }

  const openFilterBtn = document.getElementById("open-filter-modal-btn");
  if (openFilterBtn) {
    openFilterBtn.addEventListener("click", openFilterModal);
  }

  const clearAdvancedBtn = document.getElementById("clear-advanced-filters-btn");
  if (clearAdvancedBtn) {
    clearAdvancedBtn.addEventListener("click", clearAdvancedFilters);
  }

  const filterModalClose = document.getElementById("filter-modal-close");
  if (filterModalClose) {
    filterModalClose.addEventListener("click", closeFilterModal);
  }

  const filterModalBackdrop = document.getElementById("filter-modal");
  if (filterModalBackdrop) {
    filterModalBackdrop.addEventListener("click", (event) => {
      if (event.target === filterModalBackdrop) {
        closeFilterModal();
      }
    });
  }

  const filterForm = document.getElementById("filter-form");
  if (filterForm) {
    filterForm.addEventListener("submit", applyFilterModal);
  }

  const modalFilterType = document.getElementById("modal-filter-type");
  if (modalFilterType) {
    modalFilterType.addEventListener("change", (event) => {
      draftFilterState.type = event.target.value;
      draftFilterState.category = populateFilterCategoryOptions(
        draftFilterState.type,
        draftFilterState.category
      );
    });
  }

  const modalFilterCategory = document.getElementById("modal-filter-category");
  if (modalFilterCategory) {
    modalFilterCategory.addEventListener("change", (event) => {
      draftFilterState.category = event.target.value;
    });
  }

  const modalFilterPayment = document.getElementById("modal-filter-payment-method");
  if (modalFilterPayment) {
    modalFilterPayment.addEventListener("change", (event) => {
      draftFilterState.paymentMethod = event.target.value;
    });
  }

  const modalFilterDateFrom = document.getElementById("modal-filter-date-from");
  if (modalFilterDateFrom) {
    modalFilterDateFrom.addEventListener("change", (event) => {
      draftFilterState.dateFrom = event.target.value;
      clearModalFilterError();
    });
  }

  const modalFilterDateTo = document.getElementById("modal-filter-date-to");
  if (modalFilterDateTo) {
    modalFilterDateTo.addEventListener("change", (event) => {
      draftFilterState.dateTo = event.target.value;
      clearModalFilterError();
    });
  }

  const modalFilterResetBtn = document.getElementById("modal-filter-reset-btn");
  if (modalFilterResetBtn) {
    modalFilterResetBtn.addEventListener("click", resetAdvancedFiltersFromModal);
  }

  const noMatchResetBtn = document.getElementById("no-match-reset-btn");
  if (noMatchResetBtn) {
    noMatchResetBtn.addEventListener("click", resetFilters);
  }

  // Analytics Period Modal controls
  const openPeriodModalBtn = document.getElementById("open-period-modal-btn");
  if (openPeriodModalBtn) {
    openPeriodModalBtn.addEventListener("click", openAnalyticsPeriodModal);
  }

  const periodModalClose = document.getElementById("analytics-period-close");
  if (periodModalClose) {
    periodModalClose.addEventListener("click", closeAnalyticsPeriodModal);
  }

  const periodModalBackdrop = document.getElementById("analytics-period-modal");
  if (periodModalBackdrop) {
    periodModalBackdrop.addEventListener("click", (event) => {
      if (event.target === periodModalBackdrop) {
        closeAnalyticsPeriodModal();
      }
    });
  }

  const periodForm = document.getElementById("analytics-period-form");
  if (periodForm) {
    periodForm.addEventListener("submit", applyAnalyticsPeriodModal);
  }

  const periodTypeSelect = document.getElementById("analytics-period-type");
  if (periodTypeSelect) {
    periodTypeSelect.addEventListener("change", (event) => {
      draftAnalyticsPeriodState.type = event.target.value;
      updateAnalyticsPeriodInputVisibility(draftAnalyticsPeriodState.type);
      clearAnalyticsPeriodError();
    });
  }

  const periodCustomMonth = document.getElementById("analytics-custom-month");
  if (periodCustomMonth) {
    periodCustomMonth.addEventListener("change", (event) => {
      draftAnalyticsPeriodState.customMonth = event.target.value;
      clearAnalyticsPeriodError();
    });
  }

  const periodCustomYear = document.getElementById("analytics-custom-year");
  if (periodCustomYear) {
    periodCustomYear.addEventListener("input", (event) => {
      draftAnalyticsPeriodState.customYear = event.target.value;
      clearAnalyticsPeriodError();
    });
  }

  const periodDateFrom = document.getElementById("analytics-date-from");
  if (periodDateFrom) {
    periodDateFrom.addEventListener("change", (event) => {
      draftAnalyticsPeriodState.dateFrom = event.target.value;
      clearAnalyticsPeriodError();
    });
  }

  const periodDateTo = document.getElementById("analytics-date-to");
  if (periodDateTo) {
    periodDateTo.addEventListener("change", (event) => {
      draftAnalyticsPeriodState.dateTo = event.target.value;
      clearAnalyticsPeriodError();
    });
  }

  const periodResetBtn = document.getElementById("analytics-period-reset-btn");
  if (periodResetBtn) {
    periodResetBtn.addEventListener("click", resetAnalyticsPeriod);
  }

  // Budget Management controls
  const budgetMonthPicker = document.getElementById("budget-month-picker");
  if (budgetMonthPicker) {
    budgetMonthPicker.value = getDefaultBudgetMonth();
    budgetMonthPicker.addEventListener("change", (event) => {
      if (isValidBudgetMonth(event.target.value)) {
        selectedBudgetMonth = event.target.value;
        if (financialStore) {
          financialStore.getBudgetsState().selectedMonth = event.target.value;
        }
        if (currentUser) {
          loadBudgetsFromBackend({ month: event.target.value });
        } else {
          renderBudgets();
        }
      }
    });
  }

  const openBudgetBtn = document.getElementById("open-budget-modal-btn");
  if (openBudgetBtn) {
    openBudgetBtn.addEventListener("click", () => openBudgetModal(null));
  }

  const emptyCreateBudgetBtn = document.getElementById("empty-create-budget-btn");
  if (emptyCreateBudgetBtn) {
    emptyCreateBudgetBtn.addEventListener("click", () => openBudgetModal(null));
  }

  const budgetModalClose = document.getElementById("budget-modal-close");
  if (budgetModalClose) {
    budgetModalClose.addEventListener("click", closeBudgetModal);
  }

  const budgetCancelBtn = document.getElementById("budget-cancel-btn");
  if (budgetCancelBtn) {
    budgetCancelBtn.addEventListener("click", closeBudgetModal);
  }

  const budgetModalBackdrop = document.getElementById("budget-modal");
  if (budgetModalBackdrop) {
    budgetModalBackdrop.addEventListener("click", (event) => {
      if (event.target === budgetModalBackdrop) {
        closeBudgetModal();
      }
    });
  }

  const budgetForm = document.getElementById("budget-form");
  if (budgetForm) {
    budgetForm.addEventListener("submit", handleBudgetSubmit);
  }

  const budgetMonthInput = document.getElementById("budget-month");
  if (budgetMonthInput) {
    budgetMonthInput.addEventListener("change", () => {
      if (!editingBudgetId) {
        const currentCategory = document.getElementById("budget-category")?.value || "";
        populateBudgetCategoryOptions(budgetMonthInput.value, currentCategory, false);
      }
    });
  }

  const deleteBudgetClose = document.getElementById("delete-budget-modal-close");
  if (deleteBudgetClose) {
    deleteBudgetClose.addEventListener("click", closeDeleteBudgetModal);
  }

  const deleteBudgetCancel = document.getElementById("delete-budget-cancel-btn");
  if (deleteBudgetCancel) {
    deleteBudgetCancel.addEventListener("click", closeDeleteBudgetModal);
  }

  const deleteBudgetConfirm = document.getElementById("delete-budget-confirm-btn");
  if (deleteBudgetConfirm) {
    deleteBudgetConfirm.addEventListener("click", confirmDeleteBudget);
  }

  const deleteBudgetBackdrop = document.getElementById("delete-budget-modal");
  if (deleteBudgetBackdrop) {
    deleteBudgetBackdrop.addEventListener("click", (event) => {
      if (event.target === deleteBudgetBackdrop) {
        closeDeleteBudgetModal();
      }
    });
  }

  // Global keyboard shortcuts (Escape & Modal Focus Trap)
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      const txModal = document.getElementById("transaction-modal");
      const deleteModal = document.getElementById("delete-modal");
      const filterModal = document.getElementById("filter-modal");
      const periodModal = document.getElementById("analytics-period-modal");
      const budgetModal = document.getElementById("budget-modal");
      const deleteBudgetModal = document.getElementById("delete-budget-modal");
      if (txModal && !txModal.hidden) {
        closeTransactionModal();
        return;
      }
      if (deleteModal && !deleteModal.hidden) {
        closeDeleteModal();
        return;
      }
      if (filterModal && !filterModal.hidden) {
        closeFilterModal();
        return;
      }
      if (periodModal && !periodModal.hidden) {
        closeAnalyticsPeriodModal();
        return;
      }
      if (budgetModal && !budgetModal.hidden) {
        closeBudgetModal();
        return;
      }
      if (deleteBudgetModal && !deleteBudgetModal.hidden) {
        closeDeleteBudgetModal();
        return;
      }
      const editProfileModal = document.getElementById("edit-profile-modal");
      if (editProfileModal && !editProfileModal.hidden) {
        if (!isProfileSaving) {
          closeEditProfileModal();
        }
        return;
      }
      const changePasswordModal = document.getElementById("change-password-modal");
      if (changePasswordModal && !changePasswordModal.hidden) {
        if (!isPasswordChanging) {
          closeChangePasswordModal();
        }
        return;
      }
      const logoutModal = document.getElementById("logout-modal");
      if (logoutModal && !logoutModal.hidden) {
        if (!isLoggingOut) {
          closeLogoutModal();
        }
        return;
      }
      closeMobileMenu();
    } else if (event.key === "Tab") {
      trapModalFocus(event);
    }
  });
}

/* =========================================================
   Dashboard Calculations & Rendering
   ========================================================= */
function calculateDashboardTotals(transactionList) {
  let totalIncomePaise = 0;
  let totalExpensesPaise = 0;

  for (const tx of transactionList) {
    if (!tx || typeof tx.amount !== "number" || !Number.isFinite(tx.amount)) {
      return {
        ok: false,
        error: "Invalid transaction amount encountered during calculation."
      };
    }

    const paise = Math.round(tx.amount * 100);
    if (!Number.isSafeInteger(paise) || paise < 0) {
      return {
        ok: false,
        error: "Transaction amount exceeds safe integer precision."
      };
    }

    if (tx.type === "income") {
      if (!Number.isSafeInteger(totalIncomePaise + paise)) {
        return {
          ok: false,
          error: "Total income exceeds safe integer precision."
        };
      }
      totalIncomePaise += paise;
    } else if (tx.type === "expense") {
      if (!Number.isSafeInteger(totalExpensesPaise + paise)) {
        return {
          ok: false,
          error: "Total expenses exceed safe integer precision."
        };
      }
      totalExpensesPaise += paise;
    }
  }

  const availableBalancePaise = totalIncomePaise - totalExpensesPaise;
  if (!Number.isSafeInteger(availableBalancePaise)) {
    return {
      ok: false,
      error: "Available balance exceeds safe integer precision."
    };
  }

  return {
    ok: true,
    totalIncome: totalIncomePaise / 100,
    totalExpenses: totalExpensesPaise / 100,
    availableBalance: availableBalancePaise / 100,
    availableBalancePaise
  };
}

function formatBalance(amount) {
  if (!Number.isFinite(amount)) {
    return "Unavailable";
  }
  if (amount < 0) {
    return `-${INR_FORMATTER.format(Math.abs(amount))}`;
  }
  return INR_FORMATTER.format(amount);
}

function renderRecentTransactions(recentItemsOverride = null) {
  const emptyState = document.getElementById("dashboard-recent-empty");
  const listEl = document.getElementById("dashboard-recent-list");

  if (!emptyState || !listEl) {
    return;
  }

  listEl.textContent = "";

  const recentItems = Array.isArray(recentItemsOverride)
    ? recentItemsOverride
    : currentUser && financialStore?.getDashboardState().data?.recentTransactions
      ? financialStore.getDashboardState().data.recentTransactions
      : [];

  if (!currentUser || recentItems.length === 0) {
    emptyState.hidden = false;
    listEl.hidden = true;
    return;
  }

  emptyState.hidden = true;
  listEl.hidden = false;

  recentItems.forEach((tx) => {
    const li = document.createElement("li");
    li.className = "recent-item";

    const mainDiv = document.createElement("div");
    mainDiv.className = "recent-item-main";

    const typeBadge = document.createElement("span");
    typeBadge.className = `type-badge type-badge--${tx.type}`;
    typeBadge.textContent = tx.type === "income" ? "Income" : "Expense";

    const infoDiv = document.createElement("div");
    infoDiv.className = "recent-item-info";

    const titleEl = document.createElement("p");
    titleEl.className = "recent-item-title";
    titleEl.textContent = tx.title;

    const metaEl = document.createElement("p");
    metaEl.className = "recent-item-meta";
    const methodLabel = tx.paymentMethod || "Not specified";
    metaEl.textContent = `${tx.category} • ${tx.date} • ${methodLabel}`;

    infoDiv.appendChild(titleEl);
    infoDiv.appendChild(metaEl);

    mainDiv.appendChild(typeBadge);
    mainDiv.appendChild(infoDiv);

    const amountEl = document.createElement("span");
    amountEl.className =
      tx.type === "income"
        ? "recent-item-amount amount-income"
        : "recent-item-amount amount-expense";
    amountEl.textContent = formatBackendAmount(tx.amount, tx.type);

    li.appendChild(mainDiv);
    li.appendChild(amountEl);
    listEl.appendChild(li);
  });
}

function renderDashboard() {
  const incomeEl = document.getElementById("dashboard-total-income");
  const expensesEl = document.getElementById("dashboard-total-expenses");
  const balanceEl = document.getElementById("dashboard-available-balance");
  const loadingEl = document.getElementById("dashboard-loading-state");
  const errorEl = document.getElementById("dashboard-error-state");
  const errorMsgEl = document.getElementById("dashboard-error-message");
  const refreshingEl = document.getElementById("dashboard-refreshing-indicator");
  const contentEl = document.getElementById("dashboard-content");

  if (!incomeEl || !expensesEl || !balanceEl) {
    return;
  }

  const dashState = financialStore ? financialStore.getDashboardState() : null;
  const moneyHelper = window.ExpenseTrackerMoney;

  if (!currentUser || !dashState) {
    if (loadingEl) loadingEl.hidden = true;
    if (errorEl) errorEl.hidden = true;
    if (refreshingEl) refreshingEl.hidden = true;
    if (contentEl) contentEl.hidden = false;
    incomeEl.textContent = "₹0.00";
    expensesEl.textContent = "₹0.00";
    balanceEl.textContent = "₹0.00";
    balanceEl.classList.remove("summary-value--negative");
    renderRecentTransactions([]);
    renderDashboardCharts(null);
    return;
  }

  if (refreshingEl) {
    refreshingEl.hidden = !dashState.refreshing;
  }

  if (dashState.loading) {
    if (loadingEl) loadingEl.hidden = false;
    if (errorEl) errorEl.hidden = true;
    if (contentEl) contentEl.hidden = true;
    return;
  }

  if (loadingEl) loadingEl.hidden = true;

  if (dashState.error && !dashState.hasLoadedOnce) {
    if (errorEl) errorEl.hidden = false;
    if (errorMsgEl) errorMsgEl.textContent = dashState.error;
    if (contentEl) contentEl.hidden = true;
    destroyChart("dashboardCategory");
    destroyChart("dashboardMonthly");
    return;
  }

  if (errorEl) errorEl.hidden = true;
  if (contentEl) contentEl.hidden = false;

  const data = dashState.data;
  const summary = data?.summary || {
    totalIncome: "0.00",
    totalExpenses: "0.00",
    balance: "0.00",
    transactionCount: 0
  };

  incomeEl.textContent = moneyHelper
    ? moneyHelper.formatRupeeStringINR(summary.totalIncome)
    : summary.totalIncome;
  expensesEl.textContent = moneyHelper
    ? moneyHelper.formatRupeeStringINR(summary.totalExpenses)
    : summary.totalExpenses;
  balanceEl.textContent = moneyHelper
    ? moneyHelper.formatRupeeStringINR(summary.balance)
    : summary.balance;
  balanceEl.classList.toggle(
    "summary-value--negative",
    typeof summary.balance === "string" && summary.balance.startsWith("-")
  );

  renderRecentTransactions(data?.recentTransactions || []);
  renderDashboardCharts(data);
}

/* =========================================================
   Phase 7: Aggregation Utilities & Analytics Calculations
   ========================================================= */
function formatLocalDate(year, monthIndex, day) {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function formatMonthLabel(yearMonth) {
  const [yearStr, monthStr] = yearMonth.split("-");
  const date = new Date(Number(yearStr), Number(monthStr) - 1, 1);
  return date.toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

function formatShortDayLabel(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function getMonthKeysBetween(startYm, endYm) {
  const [startY, startM] = startYm.split("-").map(Number);
  const [endY, endM] = endYm.split("-").map(Number);
  const keys = [];
  let y = startY;
  let m = startM;
  while (y < endY || (y === endY && m <= endM)) {
    keys.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return keys;
}

function getDayDifferenceInclusive(startDateStr, endDateStr) {
  const [sy, sm, sd] = startDateStr.split("-").map(Number);
  const [ey, em, ed] = endDateStr.split("-").map(Number);
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);
  return Math.floor((endUtc - startUtc) / 86400000) + 1;
}

function getDayKeysBetween(startDateStr, endDateStr) {
  const [sy, sm, sd] = startDateStr.split("-").map(Number);
  const current = new Date(sy, sm - 1, sd);
  const keys = [];
  let guard = 0;
  while (guard < 60) {
    const formatted = formatLocalDate(
      current.getFullYear(),
      current.getMonth(),
      current.getDate()
    );
    keys.push(formatted);
    if (formatted >= endDateStr) {
      break;
    }
    current.setDate(current.getDate() + 1);
    guard += 1;
  }
  return keys;
}

function resolveAnalyticsPeriodRange(periodState, referenceDate = new Date()) {
  const type = periodState ? periodState.type : "all_time";
  const nowYear = referenceDate.getFullYear();
  const nowMonth = referenceDate.getMonth();

  if (type === "all_time") {
    return { ok: true, type, label: "All Time", startDate: null, endDate: null };
  }

  if (type === "this_month") {
    const lastDay = new Date(nowYear, nowMonth + 1, 0).getDate();
    const startDate = formatLocalDate(nowYear, nowMonth, 1);
    const endDate = formatLocalDate(nowYear, nowMonth, lastDay);
    return {
      ok: true,
      type,
      label: `This Month (${formatMonthLabel(startDate.slice(0, 7))})`,
      startDate,
      endDate
    };
  }

  if (type === "last_month") {
    const prevDate = new Date(nowYear, nowMonth - 1, 1);
    const py = prevDate.getFullYear();
    const pm = prevDate.getMonth();
    const lastDay = new Date(py, pm + 1, 0).getDate();
    const startDate = formatLocalDate(py, pm, 1);
    const endDate = formatLocalDate(py, pm, lastDay);
    return {
      ok: true,
      type,
      label: `Last Month (${formatMonthLabel(startDate.slice(0, 7))})`,
      startDate,
      endDate
    };
  }

  if (type === "this_year") {
    return {
      ok: true,
      type,
      label: `This Year (${nowYear})`,
      startDate: `${nowYear}-01-01`,
      endDate: `${nowYear}-12-31`
    };
  }

  if (type === "custom_month") {
    const ym = (periodState.customMonth || "").trim();
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) {
      return { ok: false, error: "Please select a valid month (YYYY-MM)." };
    }
    const [y, m] = ym.split("-").map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    return {
      ok: true,
      type,
      label: formatMonthLabel(ym),
      startDate: formatLocalDate(y, m - 1, 1),
      endDate: formatLocalDate(y, m - 1, lastDay)
    };
  }

  if (type === "custom_year") {
    const rawYear = String(periodState.customYear || "").trim();
    if (!/^\d{4}$/.test(rawYear)) {
      return { ok: false, error: "Please enter a valid 4-digit year." };
    }
    const yr = Number(rawYear);
    if (yr < 1970 || yr > 2100) {
      return { ok: false, error: "Year must be between 1970 and 2100." };
    }
    return {
      ok: true,
      type,
      label: `Year ${yr}`,
      startDate: `${yr}-01-01`,
      endDate: `${yr}-12-31`
    };
  }

  if (type === "custom_range") {
    const from = (periodState.dateFrom || "").trim();
    const to = (periodState.dateTo || "").trim();
    if (!from || !to) {
      return { ok: false, error: "Please select both From Date and To Date." };
    }
    const validation = validateDateRange(from, to);
    if (!validation.ok) {
      return validation;
    }
    return {
      ok: true,
      type,
      label: `${from} to ${to}`,
      startDate: from,
      endDate: to
    };
  }

  return { ok: false, error: "Invalid period selection." };
}

function filterTransactionsByPeriod(transactionList, periodRange) {
  if (!periodRange || (!periodRange.startDate && !periodRange.endDate)) {
    return [...transactionList];
  }
  return transactionList.filter((tx) => {
    if (periodRange.startDate && tx.date < periodRange.startDate) return false;
    if (periodRange.endDate && tx.date > periodRange.endDate) return false;
    return true;
  });
}

function aggregateExpensesByCategory(transactionList) {
  const mapPaise = new Map();
  let totalExpensesPaise = 0;

  for (const tx of transactionList) {
    if (!tx || tx.type !== "expense") continue;
    if (typeof tx.amount !== "number" || !Number.isFinite(tx.amount)) {
      return { ok: false, error: "Invalid expense amount encountered." };
    }
    const paise = Math.round(tx.amount * 100);
    if (!Number.isSafeInteger(paise) || paise < 0) {
      return { ok: false, error: "Expense amount exceeds safe integer precision." };
    }
    const prev = mapPaise.get(tx.category) || 0;
    if (!Number.isSafeInteger(prev + paise) || !Number.isSafeInteger(totalExpensesPaise + paise)) {
      return { ok: false, error: "Category expense total exceeds safe integer precision." };
    }
    mapPaise.set(tx.category, prev + paise);
    totalExpensesPaise += paise;
  }

  const items = Array.from(mapPaise.entries())
    .map(([category, paise]) => ({
      category,
      paise,
      amount: paise / 100,
      percentage: totalExpensesPaise > 0 ? (paise / totalExpensesPaise) * 100 : 0,
      color: CATEGORY_COLORS[category] || CATEGORY_COLORS.Other
    }))
    .sort((a, b) => {
      if (b.paise !== a.paise) return b.paise - a.paise;
      return a.category.localeCompare(b.category);
    });

  return {
    ok: true,
    totalExpensesPaise,
    totalExpenses: totalExpensesPaise / 100,
    items
  };
}

function aggregateMonthlyTotals(transactionList, options = {}) {
  const monthMap = new Map();

  for (const tx of transactionList) {
    if (!tx || typeof tx.date !== "string" || tx.date.length < 7) continue;
    if (typeof tx.amount !== "number" || !Number.isFinite(tx.amount)) {
      return { ok: false, error: "Invalid transaction amount encountered." };
    }
    const paise = Math.round(tx.amount * 100);
    if (!Number.isSafeInteger(paise) || paise < 0) {
      return { ok: false, error: "Transaction amount exceeds safe integer precision." };
    }
    const ym = tx.date.slice(0, 7);
    const entry = monthMap.get(ym) || { incomePaise: 0, expensePaise: 0 };
    if (tx.type === "income") {
      if (!Number.isSafeInteger(entry.incomePaise + paise)) {
        return { ok: false, error: "Monthly income exceeds safe integer precision." };
      }
      entry.incomePaise += paise;
    } else if (tx.type === "expense") {
      if (!Number.isSafeInteger(entry.expensePaise + paise)) {
        return { ok: false, error: "Monthly expenses exceed safe integer precision." };
      }
      entry.expensePaise += paise;
    }
    monthMap.set(ym, entry);
  }

  let monthKeys = [];
  let periodLabel = "";

  if (options.fixedMonthsBack) {
    const ref = options.referenceDate || new Date();
    const endYm = `${ref.getFullYear()}-${String(ref.getMonth() + 1).padStart(2, "0")}`;
    const startDate = new Date(ref.getFullYear(), ref.getMonth() - (options.fixedMonthsBack - 1), 1);
    const startYm = `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(2, "0")}`;
    monthKeys = getMonthKeysBetween(startYm, endYm);
    periodLabel = `${formatMonthLabel(startYm)} – ${formatMonthLabel(endYm)}`;
  } else if (options.startDate && options.endDate) {
    monthKeys = getMonthKeysBetween(options.startDate.slice(0, 7), options.endDate.slice(0, 7));
    periodLabel = `${formatMonthLabel(monthKeys[0])} – ${formatMonthLabel(monthKeys[monthKeys.length - 1])}`;
  } else {
    const recordedKeys = Array.from(monthMap.keys()).sort();
    if (recordedKeys.length > 0) {
      monthKeys = getMonthKeysBetween(recordedKeys[0], recordedKeys[recordedKeys.length - 1]);
      periodLabel = `${formatMonthLabel(monthKeys[0])} – ${formatMonthLabel(monthKeys[monthKeys.length - 1])}`;
    }
  }

  const labels = monthKeys.map(formatMonthLabel);
  const incomeData = monthKeys.map((k) => (monthMap.get(k)?.incomePaise || 0) / 100);
  const expenseData = monthKeys.map((k) => (monthMap.get(k)?.expensePaise || 0) / 100);

  return {
    ok: true,
    periodLabel,
    monthKeys,
    labels,
    incomeData,
    expenseData
  };
}

function aggregateSpendingTrend(transactionList, periodRange) {
  const expenses = transactionList.filter((tx) => tx && tx.type === "expense");
  if (expenses.length === 0) {
    return {
      ok: true,
      granularity: "Monthly",
      labels: [],
      expenseData: []
    };
  }

  let startDate = periodRange && periodRange.startDate ? periodRange.startDate : null;
  let endDate = periodRange && periodRange.endDate ? periodRange.endDate : null;

  if (!startDate || !endDate) {
    const sortedDates = expenses.map((tx) => tx.date).sort();
    startDate = sortedDates[0];
    endDate = sortedDates[sortedDates.length - 1];
  }

  const daySpan = getDayDifferenceInclusive(startDate, endDate);
  if (daySpan <= 31) {
    const dayMap = new Map();
    for (const tx of expenses) {
      const paise = Math.round(tx.amount * 100);
      if (!Number.isSafeInteger(paise)) {
        return { ok: false, error: "Expense amount exceeds safe integer precision." };
      }
      const prev = dayMap.get(tx.date) || 0;
      if (!Number.isSafeInteger(prev + paise)) {
        return { ok: false, error: "Daily expense total exceeds safe integer precision." };
      }
      dayMap.set(tx.date, prev + paise);
    }

    const dayKeys = getDayKeysBetween(startDate, endDate);
    return {
      ok: true,
      granularity: "Daily",
      labels: dayKeys.map(formatShortDayLabel),
      expenseData: dayKeys.map((d) => (dayMap.get(d) || 0) / 100)
    };
  }

  const monthly = aggregateMonthlyTotals(expenses, { startDate, endDate });
  if (!monthly.ok) {
    return monthly;
  }

  return {
    ok: true,
    granularity: "Monthly",
    labels: monthly.labels,
    expenseData: monthly.expenseData
  };
}

function aggregateExpensesByPaymentMethod(transactionList) {
  const mapPaise = new Map();

  for (const tx of transactionList) {
    if (!tx || tx.type !== "expense") continue;
    if (typeof tx.amount !== "number" || !Number.isFinite(tx.amount)) {
      return { ok: false, error: "Invalid expense amount encountered." };
    }
    const paise = Math.round(tx.amount * 100);
    if (!Number.isSafeInteger(paise) || paise < 0) {
      return { ok: false, error: "Expense amount exceeds safe integer precision." };
    }
    const method = tx.paymentMethod && tx.paymentMethod.trim() ? tx.paymentMethod : "Not specified";
    const prev = mapPaise.get(method) || 0;
    if (!Number.isSafeInteger(prev + paise)) {
      return { ok: false, error: "Payment method total exceeds safe integer precision." };
    }
    mapPaise.set(method, prev + paise);
  }

  const items = Array.from(mapPaise.entries())
    .map(([paymentMethod, paise]) => ({
      paymentMethod,
      paise,
      amount: paise / 100
    }))
    .sort((a, b) => {
      if (b.paise !== a.paise) return b.paise - a.paise;
      return a.paymentMethod.localeCompare(b.paymentMethod);
    });

  return { ok: true, items };
}

function calculateAnalyticsInsights(transactionList) {
  const totals = calculateDashboardTotals(transactionList);
  if (!totals.ok) {
    return totals;
  }

  const categoryAgg = aggregateExpensesByCategory(transactionList);
  if (!categoryAgg.ok) {
    return categoryAgg;
  }

  const expenses = transactionList.filter((tx) => tx && tx.type === "expense");
  const totalIncomePaise = Math.round(totals.totalIncome * 100);
  const netSavingsPaise = totals.availableBalancePaise;

  const savingsRate =
    totalIncomePaise > 0 ? (netSavingsPaise / totalIncomePaise) * 100 : null;

  let highestExpense = null;
  for (const tx of expenses) {
    if (
      !highestExpense ||
      tx.amount > highestExpense.amount ||
      (tx.amount === highestExpense.amount && tx.date > highestExpense.date)
    ) {
      highestExpense = tx;
    }
  }

  const averageExpense =
    expenses.length > 0 ? categoryAgg.totalExpensesPaise / expenses.length / 100 : null;

  return {
    ok: true,
    totalIncome: totals.totalIncome,
    totalExpenses: totals.totalExpenses,
    netSavings: totals.availableBalance,
    netSavingsPaise,
    savingsRate,
    highestCategory: categoryAgg.items.length > 0 ? categoryAgg.items[0] : null,
    highestExpense,
    totalTransactionCount: transactionList.length,
    expenseCount: expenses.length,
    averageExpense
  };
}

/* =========================================================
   Phase 7: Chart.js Lifecycle & Rendering
   ========================================================= */
function destroyChart(key) {
  if (chartInstances[key]) {
    chartInstances[key].destroy();
    chartInstances[key] = null;
  }
}

function getChartThemeColors() {
  const isDark = document.documentElement.getAttribute("data-theme") === "dark";
  return {
    textPrimary: isDark ? "#f8fafc" : "#0f172a",
    textSecondary: isDark ? "#cbd5e1" : "#475569",
    gridColor: isDark ? "rgba(148, 163, 184, 0.16)" : "rgba(15, 23, 42, 0.08)",
    tooltipBg: isDark ? "#0f172a" : "#1e293b",
    tooltipText: "#f8fafc",
    incomeColor: isDark ? "#4ade80" : "#16a34a",
    expenseColor: isDark ? "#f87171" : "#dc2626",
    accentColor: isDark ? "#818cf8" : "#4f46e5",
    accentSoft: isDark ? "rgba(129, 140, 248, 0.18)" : "rgba(79, 70, 229, 0.14)"
  };
}

function renderCategoryBreakdownList(listId, items) {
  const listEl = document.getElementById(listId);
  if (!listEl) return;
  listEl.textContent = "";

  items.forEach((item) => {
    const li = document.createElement("li");
    li.className = "breakdown-item";

    const labelSpan = document.createElement("span");
    labelSpan.className = "breakdown-label";

    const dot = document.createElement("span");
    dot.className = "breakdown-dot";
    dot.style.backgroundColor = item.color;

    const nameText = document.createElement("span");
    nameText.textContent = item.category;

    labelSpan.appendChild(dot);
    labelSpan.appendChild(nameText);

    const valueSpan = document.createElement("span");
    valueSpan.className = "breakdown-values";
    valueSpan.textContent = `${INR_FORMATTER.format(item.amount)} (${item.percentage.toFixed(1)}%)`;

    li.appendChild(labelSpan);
    li.appendChild(valueSpan);
    listEl.appendChild(li);
  });
}

function setChartContainerState(prefix, state, errorMsg = "") {
  const emptyEl = document.getElementById(`${prefix}-empty`);
  const wrapEl = document.getElementById(`${prefix}-chart-wrap`);
  const errorEl = document.getElementById(`${prefix}-error`);

  if (emptyEl) emptyEl.hidden = state !== "empty";
  if (wrapEl) wrapEl.hidden = state !== "chart";
  if (errorEl) {
    errorEl.hidden = state !== "error";
    errorEl.textContent = state === "error" ? errorMsg : "";
  }
}

function destroyAllCharts() {
  Object.keys(chartInstances).forEach((key) => destroyChart(key));
}

function renderDoughnutCategoryChart(chartKey, canvasId, prefix, categoryAgg) {
  destroyChart(chartKey);

  if (isStorageWriteBlocked) {
    setChartContainerState(prefix, "empty");
    return;
  }

  if (!categoryAgg.ok) {
    setChartContainerState(prefix, "error", categoryAgg.error);
    return;
  }

  if (categoryAgg.items.length === 0) {
    setChartContainerState(prefix, "empty");
    return;
  }

  if (typeof Chart === "undefined") {
    setChartContainerState(
      prefix,
      "error",
      "Chart.js failed to load. Text summary remains available below."
    );
    return;
  }

  const canvas = document.getElementById(canvasId);
  if (!canvas) return;

  setChartContainerState(prefix, "chart");
  const theme = getChartThemeColors();

  chartInstances[chartKey] = new Chart(canvas, {
    type: "doughnut",
    data: {
      labels: categoryAgg.items.map((i) => i.category),
      datasets: [
        {
          data: categoryAgg.items.map((i) => i.amount),
          backgroundColor: categoryAgg.items.map((i) => i.color),
          borderWidth: 2,
          borderColor:
            document.documentElement.getAttribute("data-theme") === "dark"
              ? "#1e293b"
              : "#ffffff"
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: false
        },
        tooltip: {
          backgroundColor: theme.tooltipBg,
          titleColor: theme.tooltipText,
          bodyColor: theme.tooltipText,
          callbacks: {
            label(context) {
              const item = categoryAgg.items[context.dataIndex];
              return `${item.category}: ${INR_FORMATTER.format(item.amount)} (${item.percentage.toFixed(1)}%)`;
            }
          }
        }
      }
    }
  });
}

function renderGroupedBarChart(chartKey, canvasId, prefix, monthlyAgg) {
  destroyChart(chartKey);

  if (isStorageWriteBlocked) {
    setChartContainerState(prefix, "empty");
    return;
  }

  if (!monthlyAgg.ok) {
    setChartContainerState(prefix, "error", monthlyAgg.error);
    return;
  }

  const hasAnyData =
    monthlyAgg.incomeData.some((v) => v > 0) ||
    monthlyAgg.expenseData.some((v) => v > 0);

  if (monthlyAgg.labels.length === 0 || !hasAnyData) {
    setChartContainerState(prefix, "empty");
    return;
  }

  if (typeof Chart === "undefined") {
    setChartContainerState(prefix, "error", "Chart.js failed to load.");
    return;
  }

  const canvas = document.getElementById(canvasId);
  if (!canvas) return;

  setChartContainerState(prefix, "chart");
  const theme = getChartThemeColors();

  chartInstances[chartKey] = new Chart(canvas, {
    type: "bar",
    data: {
      labels: monthlyAgg.labels,
      datasets: [
        {
          label: "Income",
          data: monthlyAgg.incomeData,
          backgroundColor: theme.incomeColor,
          borderRadius: 4
        },
        {
          label: "Expenses",
          data: monthlyAgg.expenseData,
          backgroundColor: theme.expenseColor,
          borderRadius: 4
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: {
          ticks: { color: theme.textSecondary },
          grid: { display: false }
        },
        y: {
          beginAtZero: true,
          ticks: {
            color: theme.textSecondary,
            callback(value) {
              return INR_FORMATTER.format(value);
            }
          },
          grid: { color: theme.gridColor }
        }
      },
      plugins: {
        legend: {
          labels: { color: theme.textPrimary }
        },
        tooltip: {
          backgroundColor: theme.tooltipBg,
          titleColor: theme.tooltipText,
          bodyColor: theme.tooltipText,
          callbacks: {
            label(context) {
              return `${context.dataset.label}: ${INR_FORMATTER.format(context.parsed.y)}`;
            }
          }
        }
      }
    }
  });
}

function renderDashboardCharts(dashboardData = null) {
  const catTotalEl = document.getElementById("dashboard-category-total");
  const periodSpan = document.getElementById("dashboard-monthly-period");
  const transformers = window.ExpenseTrackerAnalyticsTransformers;

  if (!currentUser || !dashboardData || !transformers) {
    if (catTotalEl) {
      catTotalEl.hidden = true;
      catTotalEl.textContent = "";
    }
    if (periodSpan) {
      periodSpan.hidden = true;
      periodSpan.textContent = "";
    }
    destroyChart("dashboardCategory");
    destroyChart("dashboardMonthly");
    setChartContainerState("dashboard-category", "empty");
    setChartContainerState("dashboard-monthly", "empty");
    return;
  }

  const categoryAgg = transformers.transformCategoryBreakdown(
    dashboardData.expenseByCategory || [],
    dashboardData.summary?.totalExpenses || "0.00"
  );

  if (catTotalEl) {
    if (categoryAgg.items.length > 0) {
      catTotalEl.textContent = `Total: ${categoryAgg.totalExpensesFormatted}`;
      catTotalEl.hidden = false;
    } else {
      catTotalEl.hidden = true;
      catTotalEl.textContent = "";
    }
  }

  renderDoughnutCategoryChart(
    "dashboardCategory",
    "dashboard-category-chart",
    "dashboard-category",
    categoryAgg
  );
  if (categoryAgg.items.length > 0) {
    renderCategoryBreakdownList("dashboard-category-breakdown", categoryAgg.items);
  }

  const monthlyAgg = transformers.transformMonthlyOverview(dashboardData.monthlyOverview || []);
  if (periodSpan) {
    if (monthlyAgg.periodLabel) {
      periodSpan.textContent = monthlyAgg.periodLabel;
      periodSpan.hidden = false;
    } else {
      periodSpan.hidden = true;
      periodSpan.textContent = "";
    }
  }

  renderGroupedBarChart(
    "dashboardMonthly",
    "dashboard-monthly-chart",
    "dashboard-monthly",
    monthlyAgg
  );
}

function renderAnalytics() {
  const periodLabelEl = document.getElementById("analytics-period-label");
  const incomeEl = document.getElementById("analytics-total-income");
  const expensesEl = document.getElementById("analytics-total-expenses");
  const savingsEl = document.getElementById("analytics-net-savings");
  const rateEl = document.getElementById("analytics-savings-rate");
  const topCatEl = document.getElementById("insight-top-category");
  const topExpEl = document.getElementById("insight-top-expense");
  const totalCountEl = document.getElementById("insight-total-count");
  const avgExpEl = document.getElementById("insight-avg-expense");
  const loadingEl = document.getElementById("analytics-loading-state");
  const errorEl = document.getElementById("analytics-error-state");
  const errorMsgEl = document.getElementById("analytics-error-message");
  const refreshingEl = document.getElementById("analytics-refreshing-indicator");
  const contentEl = document.getElementById("analytics-content");

  if (!incomeEl || !expensesEl || !savingsEl || !rateEl) {
    return;
  }

  const analyticsState = financialStore ? financialStore.getAnalyticsState() : null;
  const transformers = window.ExpenseTrackerAnalyticsTransformers;
  const moneyHelper = window.ExpenseTrackerMoney;

  const appliedPeriod = analyticsState?.appliedPeriod || analyticsPeriodState;
  const data = analyticsState?.data || null;
  const displayPeriodLabel = transformers
    ? transformers.formatAnalyticsPeriodLabel(appliedPeriod, data?.period || null)
    : "This Month";

  if (periodLabelEl) {
    periodLabelEl.textContent = `Period: ${displayPeriodLabel}`;
  }

  if (!currentUser || !analyticsState) {
    if (loadingEl) loadingEl.hidden = true;
    if (errorEl) errorEl.hidden = true;
    if (refreshingEl) refreshingEl.hidden = true;
    if (contentEl) contentEl.hidden = false;
    incomeEl.textContent = "₹0.00";
    expensesEl.textContent = "₹0.00";
    savingsEl.textContent = "₹0.00";
    savingsEl.classList.remove("summary-value--negative");
    rateEl.textContent = "N/A";
    rateEl.classList.remove("summary-value--negative");
    if (topCatEl) topCatEl.textContent = "N/A";
    if (topExpEl) topExpEl.textContent = "N/A";
    if (totalCountEl) totalCountEl.textContent = "0";
    if (avgExpEl) avgExpEl.textContent = "N/A";

    destroyChart("analyticsCategory");
    destroyChart("analyticsMonthly");
    destroyChart("analyticsTrend");
    destroyChart("analyticsPayment");
    setChartContainerState("analytics-category", "empty");
    setChartContainerState("analytics-monthly", "empty");
    setChartContainerState("analytics-trend", "empty");
    setChartContainerState("analytics-payment", "empty");
    return;
  }

  if (refreshingEl) {
    refreshingEl.hidden = !analyticsState.refreshing;
  }

  if (analyticsState.loading) {
    if (loadingEl) loadingEl.hidden = false;
    if (errorEl) errorEl.hidden = true;
    if (contentEl) contentEl.hidden = true;
    return;
  }

  if (loadingEl) loadingEl.hidden = true;

  if (analyticsState.error && !analyticsState.hasLoadedOnce) {
    if (errorEl) errorEl.hidden = false;
    if (errorMsgEl) errorMsgEl.textContent = analyticsState.error;
    if (contentEl) contentEl.hidden = true;
    destroyChart("analyticsCategory");
    destroyChart("analyticsMonthly");
    destroyChart("analyticsTrend");
    destroyChart("analyticsPayment");
    return;
  }

  if (errorEl) errorEl.hidden = true;
  if (contentEl) contentEl.hidden = false;

  const summary = data?.summary || {
    totalIncome: "0.00",
    totalExpenses: "0.00",
    netSavings: "0.00",
    savingsRate: null,
    transactionCount: 0,
    expenseCount: 0
  };
  const insights = data?.insights || {};

  incomeEl.textContent = moneyHelper
    ? moneyHelper.formatRupeeStringINR(summary.totalIncome)
    : summary.totalIncome;
  expensesEl.textContent = moneyHelper
    ? moneyHelper.formatRupeeStringINR(summary.totalExpenses)
    : summary.totalExpenses;
  savingsEl.textContent = moneyHelper
    ? moneyHelper.formatRupeeStringINR(summary.netSavings)
    : summary.netSavings;
  savingsEl.classList.toggle(
    "summary-value--negative",
    typeof summary.netSavings === "string" && summary.netSavings.startsWith("-")
  );

  if (summary.savingsRate === null || summary.savingsRate === undefined) {
    rateEl.textContent = "N/A";
    rateEl.classList.remove("summary-value--negative");
  } else {
    rateEl.textContent = `${Number(summary.savingsRate).toFixed(1)}%`;
    rateEl.classList.toggle("summary-value--negative", Number(summary.savingsRate) < 0);
  }

  if (topCatEl) {
    topCatEl.textContent = insights.highestCategory
      ? `${insights.highestCategory.category} (${moneyHelper ? moneyHelper.formatRupeeStringINR(insights.highestCategory.amount) : insights.highestCategory.amount})`
      : "N/A";
  }
  if (topExpEl) {
    topExpEl.textContent = insights.highestExpense
      ? `${insights.highestExpense.title} (${moneyHelper ? moneyHelper.formatRupeeStringINR(insights.highestExpense.amount) : insights.highestExpense.amount})`
      : "N/A";
  }
  if (totalCountEl) {
    totalCountEl.textContent = String(insights.totalTransactionCount ?? summary.transactionCount ?? 0);
  }
  if (avgExpEl) {
    avgExpEl.textContent =
      insights.averageExpense !== null && insights.averageExpense !== undefined
        ? moneyHelper
          ? moneyHelper.formatRupeeStringINR(insights.averageExpense)
          : insights.averageExpense
        : "N/A";
  }

  if (!transformers || !data) {
    destroyChart("analyticsCategory");
    destroyChart("analyticsMonthly");
    destroyChart("analyticsTrend");
    destroyChart("analyticsPayment");
    setChartContainerState("analytics-category", "empty");
    setChartContainerState("analytics-monthly", "empty");
    setChartContainerState("analytics-trend", "empty");
    setChartContainerState("analytics-payment", "empty");
    return;
  }

  // 1. Category Doughnut
  const categoryAgg = transformers.transformCategoryBreakdown(
    data.expenseByCategory || [],
    summary.totalExpenses || "0.00"
  );
  renderDoughnutCategoryChart(
    "analyticsCategory",
    "analytics-category-chart",
    "analytics-category",
    categoryAgg
  );
  if (categoryAgg.items.length > 0) {
    renderCategoryBreakdownList("analytics-category-breakdown", categoryAgg.items);
  }

  // 2. Income vs Expenses Grouped Bar
  const monthlyAgg = transformers.transformMonthlyOverview(data.monthlyOverview || []);
  if (!monthlyAgg.hasAnyData) {
    destroyChart("analyticsMonthly");
    setChartContainerState("analytics-monthly", "empty");
  } else {
    renderGroupedBarChart(
      "analyticsMonthly",
      "analytics-monthly-chart",
      "analytics-monthly",
      monthlyAgg
    );
  }

  // 3. Spending Trend Line Chart
  const trendAgg = transformers.transformSpendingTrend(data.spendingTrend);
  const trendMetaEl = document.getElementById("analytics-trend-meta");
  destroyChart("analyticsTrend");

  if (trendAgg.labels.length === 0) {
    setChartContainerState("analytics-trend", "empty");
    if (trendMetaEl) trendMetaEl.hidden = true;
  } else if (typeof Chart === "undefined") {
    setChartContainerState("analytics-trend", "error", "Chart.js failed to load.");
    if (trendMetaEl) trendMetaEl.hidden = true;
  } else {
    if (trendMetaEl) {
      trendMetaEl.textContent = `${trendAgg.granularity} • ${displayPeriodLabel}`;
      trendMetaEl.hidden = false;
    }
    const canvas = document.getElementById("analytics-trend-chart");
    if (canvas) {
      setChartContainerState("analytics-trend", "chart");
      const theme = getChartThemeColors();
      chartInstances.analyticsTrend = new Chart(canvas, {
        type: "line",
        data: {
          labels: trendAgg.labels,
          datasets: [
            {
              label: "Expenses",
              data: trendAgg.expenseData,
              borderColor: theme.accentColor,
              backgroundColor: theme.accentSoft,
              fill: true,
              tension: 0.25,
              pointRadius: 3
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            x: {
              ticks: { color: theme.textSecondary },
              grid: { display: false }
            },
            y: {
              beginAtZero: true,
              ticks: {
                color: theme.textSecondary,
                callback(value) {
                  return INR_FORMATTER.format(value);
                }
              },
              grid: { color: theme.gridColor }
            }
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: theme.tooltipBg,
              titleColor: theme.tooltipText,
              bodyColor: theme.tooltipText,
              callbacks: {
                label(context) {
                  const exactStr = trendAgg.expenseStrings?.[context.dataIndex];
                  const formatted = exactStr && moneyHelper
                    ? moneyHelper.formatRupeeStringINR(exactStr)
                    : INR_FORMATTER.format(context.parsed.y);
                  return `Expenses: ${formatted}`;
                }
              }
            }
          }
        }
      });
    }
  }

  // 4. Spending by Payment Method Horizontal Bar
  const paymentAgg = transformers.transformPaymentMethodBreakdown(
    data.paymentMethodBreakdown || []
  );
  destroyChart("analyticsPayment");

  if (paymentAgg.items.length === 0) {
    setChartContainerState("analytics-payment", "empty");
  } else if (typeof Chart === "undefined") {
    setChartContainerState("analytics-payment", "error", "Chart.js failed to load.");
  } else {
    const canvas = document.getElementById("analytics-payment-chart");
    if (canvas) {
      setChartContainerState("analytics-payment", "chart");
      const theme = getChartThemeColors();
      chartInstances.analyticsPayment = new Chart(canvas, {
        type: "bar",
        data: {
          labels: paymentAgg.items.map((i) => i.paymentMethod),
          datasets: [
            {
              label: "Expenses",
              data: paymentAgg.items.map((i) => i.amount),
              backgroundColor: theme.accentColor,
              borderRadius: 4
            }
          ]
        },
        options: {
          indexAxis: "y",
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            x: {
              beginAtZero: true,
              ticks: {
                color: theme.textSecondary,
                callback(value) {
                  return INR_FORMATTER.format(value);
                }
              },
              grid: { color: theme.gridColor }
            },
            y: {
              ticks: { color: theme.textSecondary },
              grid: { display: false }
            }
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: theme.tooltipBg,
              titleColor: theme.tooltipText,
              bodyColor: theme.tooltipText,
              callbacks: {
                label(context) {
                  const item = paymentAgg.items[context.dataIndex];
                  const formatted = item?.amountStr && moneyHelper
                    ? moneyHelper.formatRupeeStringINR(item.amountStr)
                    : INR_FORMATTER.format(context.parsed.x);
                  return `Expenses: ${formatted}`;
                }
              }
            }
          }
        }
      });
    }
  }
}

/* =========================================================
   Phase 7: Analytics Period Selector Modal
   ========================================================= */
function updateAnalyticsPeriodInputVisibility(type) {
  const monthGroup = document.getElementById("analytics-custom-month-group");
  const yearGroup = document.getElementById("analytics-custom-year-group");
  const rangeGroup = document.getElementById("analytics-custom-range-group");

  if (monthGroup) monthGroup.hidden = type !== "custom_month";
  if (yearGroup) yearGroup.hidden = type !== "custom_year";
  if (rangeGroup) rangeGroup.hidden = type !== "custom_range";
}

function clearAnalyticsPeriodError() {
  const errorEl = document.getElementById("analytics-period-error");
  if (errorEl) errorEl.textContent = "";
}

function openAnalyticsPeriodModal() {
  const modal = document.getElementById("analytics-period-modal");
  if (!modal) return;

  lastFocusedElement = document.activeElement;
  draftAnalyticsPeriodState = { ...analyticsPeriodState };

  const typeSelect = document.getElementById("analytics-period-type");
  const customMonthInput = document.getElementById("analytics-custom-month");
  const customYearInput = document.getElementById("analytics-custom-year");
  const dateFromInput = document.getElementById("analytics-date-from");
  const dateToInput = document.getElementById("analytics-date-to");

  if (typeSelect) typeSelect.value = draftAnalyticsPeriodState.type;
  if (customMonthInput) customMonthInput.value = draftAnalyticsPeriodState.customMonth;
  if (customYearInput) customYearInput.value = draftAnalyticsPeriodState.customYear;
  if (dateFromInput) dateFromInput.value = draftAnalyticsPeriodState.dateFrom;
  if (dateToInput) dateToInput.value = draftAnalyticsPeriodState.dateTo;

  updateAnalyticsPeriodInputVisibility(draftAnalyticsPeriodState.type);
  clearAnalyticsPeriodError();

  modal.hidden = false;
  setBackgroundInert(true);

  if (typeSelect) typeSelect.focus();
}

function closeAnalyticsPeriodModal() {
  const modal = document.getElementById("analytics-period-modal");
  if (!modal || modal.hidden) return;

  modal.hidden = true;
  clearAnalyticsPeriodError();
  setBackgroundInert(false);

  if (lastFocusedElement && typeof lastFocusedElement.focus === "function") {
    lastFocusedElement.focus();
    lastFocusedElement = null;
  }
}

function applyAnalyticsPeriodModal(event) {
  event.preventDefault();
  const validation = resolveAnalyticsPeriodRange(draftAnalyticsPeriodState, new Date());
  if (!validation.ok) {
    const errorEl = document.getElementById("analytics-period-error");
    if (errorEl) errorEl.textContent = validation.error;
    return;
  }

  analyticsPeriodState = { ...draftAnalyticsPeriodState };
  if (financialStore) {
    const analyticsState = financialStore.getAnalyticsState();
    analyticsState.appliedPeriod = { ...draftAnalyticsPeriodState };
    analyticsState.draftPeriod = { ...draftAnalyticsPeriodState };
    analyticsState.isStale = true;
    analyticsState.hasLoadedOnce = false;
  }
  closeAnalyticsPeriodModal();
  if (currentUser && typeof loadAnalyticsFromBackend === "function") {
    loadAnalyticsFromBackend({ force: true });
  } else {
    renderAnalytics();
  }
}

function resetAnalyticsPeriod() {
  draftAnalyticsPeriodState = { ...DEFAULT_ANALYTICS_PERIOD };
  analyticsPeriodState = { ...DEFAULT_ANALYTICS_PERIOD };
  if (financialStore) {
    const analyticsState = financialStore.getAnalyticsState();
    analyticsState.appliedPeriod = { ...DEFAULT_ANALYTICS_PERIOD };
    analyticsState.draftPeriod = { ...DEFAULT_ANALYTICS_PERIOD };
    analyticsState.isStale = true;
    analyticsState.hasLoadedOnce = false;
  }
  closeAnalyticsPeriodModal();
  if (currentUser && typeof loadAnalyticsFromBackend === "function") {
    loadAnalyticsFromBackend({ force: true });
  } else {
    renderAnalytics();
  }
}

/* =========================================================
   Phase 8: Budget LocalStorage, Calculations & Management
   ========================================================= */
function isValidBudgetMonth(monthStr) {
  return typeof monthStr === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(monthStr);
}

function setBudgetStorageWarningBanner(message) {
  const banner = document.getElementById("budget-storage-warning");
  if (!banner) return;
  if (!message) {
    banner.textContent = "";
    banner.hidden = true;
  } else {
    banner.textContent = message;
    banner.hidden = false;
  }
}

function isValidStoredBudget(record) {
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    return false;
  }
  if (typeof record.id !== "string" || record.id.trim() === "") {
    return false;
  }
  if (typeof record.category !== "string" || !CATEGORIES.expense.includes(record.category)) {
    return false;
  }
  if (!isValidBudgetMonth(record.month)) {
    return false;
  }
  if (
    typeof record.amount !== "number" ||
    !Number.isFinite(record.amount) ||
    record.amount <= 0
  ) {
    return false;
  }
  const paise = Math.round(record.amount * 100);
  if (!Number.isSafeInteger(paise) || Math.abs(record.amount - paise / 100) > 1e-9) {
    return false;
  }
  if (
    typeof record.createdAt !== "string" ||
    Number.isNaN(Date.parse(record.createdAt)) ||
    typeof record.updatedAt !== "string" ||
    Number.isNaN(Date.parse(record.updatedAt))
  ) {
    return false;
  }
  return true;
}

function loadBudgetsFromStorage() {
  isBudgetStorageWriteBlocked = false;
  setBudgetStorageWarningBanner("");

  let rawData = null;
  try {
    rawData = localStorage.getItem(BUDGETS_STORAGE_KEY);
  } catch (error) {
    isBudgetStorageWriteBlocked = true;
    const msg = getStorageErrorMessage(error);
    setBudgetStorageWarningBanner(msg);
    showToast(msg, "warning");
    return;
  }

  if (rawData === null) {
    return;
  }

  let parsed = null;
  try {
    parsed = JSON.parse(rawData);
  } catch (error) {
    isBudgetStorageWriteBlocked = true;
    const msg =
      "Saved budget data appears corrupted (invalid JSON). Existing budget data has been preserved, and budget writes are paused until resolved.";
    setBudgetStorageWarningBanner(msg);
    showToast(msg, "warning");
    return;
  }

  if (!Array.isArray(parsed)) {
    isBudgetStorageWriteBlocked = true;
    const msg =
      "Saved budget data has an unexpected format. Existing budget data has been preserved, and budget writes are paused until resolved.";
    setBudgetStorageWarningBanner(msg);
    showToast(msg, "warning");
    return;
  }

  const seenIds = new Set();
  const seenCategoryMonths = new Set();
  const validBudgets = [];
  let skippedCount = 0;

  parsed.forEach((item) => {
    if (!isValidStoredBudget(item)) {
      skippedCount += 1;
      return;
    }
    const comboKey = `${item.category}__${item.month}`;
    if (seenIds.has(item.id) || seenCategoryMonths.has(comboKey)) {
      skippedCount += 1;
      return;
    }
    seenIds.add(item.id);
    seenCategoryMonths.add(comboKey);
    validBudgets.push({
      id: item.id,
      category: item.category,
      month: item.month,
      amount: Math.round(item.amount * 100) / 100,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt
    });
  });

  budgets.splice(0, budgets.length, ...validBudgets);

  if (skippedCount > 0) {
    const msg = `${skippedCount} invalid or duplicate stored budget record(s) were skipped during loading.`;
    setBudgetStorageWarningBanner(msg);
    showToast(msg, "warning");
  }
}

function saveBudgetsToStorage(budgetList) {
  if (isBudgetStorageWriteBlocked) {
    return {
      ok: false,
      error:
        "Cannot save budget changes because existing stored budget data is corrupted or storage is restricted."
    };
  }
  try {
    localStorage.setItem(BUDGETS_STORAGE_KEY, JSON.stringify(budgetList));
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: getStorageErrorMessage(error)
    };
  }
}

function calculateBudgetMetrics(budget, transactionList) {
  const budgetPaise = Math.round(budget.amount * 100);
  if (!Number.isSafeInteger(budgetPaise) || budgetPaise <= 0) {
    return { ok: false, error: "Invalid budget limit precision." };
  }

  let actualSpendingPaise = 0;
  for (const tx of transactionList) {
    if (
      !tx ||
      tx.type !== "expense" ||
      tx.category !== budget.category ||
      typeof tx.date !== "string" ||
      tx.date.slice(0, 7) !== budget.month
    ) {
      continue;
    }
    if (typeof tx.amount !== "number" || !Number.isFinite(tx.amount)) {
      return { ok: false, error: "Invalid expense amount encountered." };
    }
    const paise = Math.round(tx.amount * 100);
    if (!Number.isSafeInteger(paise) || paise < 0 || !Number.isSafeInteger(actualSpendingPaise + paise)) {
      return { ok: false, error: "Budget spending exceeds safe integer precision." };
    }
    actualSpendingPaise += paise;
  }

  const remainingPaise = budgetPaise - actualSpendingPaise;
  const exceededPaise = Math.max(actualSpendingPaise - budgetPaise, 0);
  const utilizationPercent = (actualSpendingPaise * 100) / budgetPaise;

  let status = "within";
  let statusLabel = "Within Budget";
  if (actualSpendingPaise > budgetPaise) {
    status = "over";
    statusLabel = "Over Budget";
  } else if (actualSpendingPaise === budgetPaise) {
    status = "exhausted";
    statusLabel = "Budget Exhausted";
  } else if (actualSpendingPaise * 100 >= budgetPaise * 80) {
    status = "approaching";
    statusLabel = "Approaching Limit";
  }

  return {
    ok: true,
    budgetPaise,
    budgetAmount: budgetPaise / 100,
    actualSpendingPaise,
    actualSpending: actualSpendingPaise / 100,
    remainingPaise,
    remainingAmount: remainingPaise / 100,
    exceededPaise,
    exceededAmount: exceededPaise / 100,
    utilizationPercent,
    progressWidthPercent: Math.min(utilizationPercent, 100),
    status,
    statusLabel
  };
}

function calculateBudgetMonthSummary(budgetList, transactionList, month) {
  const monthBudgets = budgetList.filter((b) => b.month === month);
  let totalBudgetPaise = 0;
  let budgetUsedPaise = 0;

  for (const b of monthBudgets) {
    const metrics = calculateBudgetMetrics(b, transactionList);
    if (!metrics.ok) {
      return metrics;
    }
    if (
      !Number.isSafeInteger(totalBudgetPaise + metrics.budgetPaise) ||
      !Number.isSafeInteger(budgetUsedPaise + metrics.actualSpendingPaise)
    ) {
      return { ok: false, error: "Monthly budget summary exceeds safe integer precision." };
    }
    totalBudgetPaise += metrics.budgetPaise;
    budgetUsedPaise += metrics.actualSpendingPaise;
  }

  const remainingBudgetPaise = totalBudgetPaise - budgetUsedPaise;
  if (!Number.isSafeInteger(remainingBudgetPaise)) {
    return { ok: false, error: "Remaining budget exceeds safe integer precision." };
  }

  return {
    ok: true,
    totalBudget: totalBudgetPaise / 100,
    budgetUsed: budgetUsedPaise / 100,
    remainingBudget: remainingBudgetPaise / 100,
    remainingBudgetPaise,
    count: monthBudgets.length
  };
}

function evaluateBudgetWarningTransition(budget, previousTransactions, nextTransactions) {
  const prevMetrics = calculateBudgetMetrics(budget, previousTransactions);
  const nextMetrics = calculateBudgetMetrics(budget, nextTransactions);
  if (!prevMetrics.ok || !nextMetrics.ok) {
    return null;
  }

  const monthLabel = formatMonthLabel(budget.month);
  const spentText = INR_FORMATTER.format(nextMetrics.actualSpending);
  const limitText = INR_FORMATTER.format(nextMetrics.budgetAmount);

  if (
    nextMetrics.status === "over" &&
    nextMetrics.actualSpendingPaise > prevMetrics.actualSpendingPaise
  ) {
    const exceededText = INR_FORMATTER.format(nextMetrics.exceededAmount);
    return {
      variant: "error",
      message: `Over budget for ${budget.category} (${monthLabel}): Spent ${spentText} of ${limitText} (Exceeded by ${exceededText}).`
    };
  }

  if (nextMetrics.status === "exhausted" && prevMetrics.status !== "exhausted") {
    return {
      variant: "error",
      message: `Budget exhausted for ${budget.category} (${monthLabel}): Spent ${spentText} of ${limitText} (₹0.00 remaining).`
    };
  }

  if (nextMetrics.status === "approaching" && prevMetrics.status === "within") {
    const remText = INR_FORMATTER.format(nextMetrics.remainingAmount);
    return {
      variant: "warning",
      message: `Approaching budget limit for ${budget.category} (${monthLabel}): Spent ${spentText} of ${limitText} (${remText} remaining).`
    };
  }

  return null;
}

function checkAndNotifyBudgetThreshold(savedTx, previousTransactions, nextTransactions) {
  if (isBudgetStorageWriteBlocked || !savedTx || savedTx.type !== "expense") {
    return;
  }
  const txMonth = savedTx.date.slice(0, 7);
  const matchingBudget = budgets.find(
    (b) => b.category === savedTx.category && b.month === txMonth
  );
  if (!matchingBudget) {
    return;
  }
  const warning = evaluateBudgetWarningTransition(
    matchingBudget,
    previousTransactions,
    nextTransactions
  );
  if (warning) {
    showToast(warning.message, warning.variant);
  }
}

function getCategoryIconSvg(category) {
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("width", "18");
  svg.setAttribute("height", "18");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");

  const paths = {
    Food: ["M18 8h1a4 4 0 0 1 0 8h-1", "M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"],
    Travel: ["M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"],
    Shopping: ["M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z", "M3 6h18", "M16 10a4 4 0 0 1-8 0"],
    Education: ["M22 10v6M2 10l10-5 10 5-10 5z", "M6 12v5c3 3 9 3 12 0v-5"],
    Entertainment: ["M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z", "M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0"],
    Health: ["M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"],
    Bills: ["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z", "M14 2v6h6", "M16 13H8", "M16 17H8"],
    Other: ["M12 2v20", "M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"]
  };

  (paths[category] || paths.Other).forEach((d) => {
    const p = document.createElementNS(svgNS, "path");
    p.setAttribute("d", d);
    svg.appendChild(p);
  });

  return svg;
}

const BUDGET_STATUS_LABELS = Object.freeze({
  within: "Within Budget",
  approaching: "Approaching Limit",
  exhausted: "Budget Exhausted",
  over: "Over Budget"
});

function renderBudgets() {
  const totalEl = document.getElementById("budget-summary-total");
  const usedEl = document.getElementById("budget-summary-used");
  const remEl = document.getElementById("budget-summary-remaining");
  const excEl = document.getElementById("budget-summary-exceeded");
  const statusSummaryEl = document.getElementById("budget-status-summary");
  const emptyEl = document.getElementById("budgets-empty-state");
  const loadingEl = document.getElementById("budgets-loading-state");
  const errorEl = document.getElementById("budgets-error-state");
  const errorMsgEl = document.getElementById("budgets-error-message");
  const refreshingEl = document.getElementById("budgets-refreshing-indicator");
  const gridEl = document.getElementById("budgets-grid");
  const monthPicker = document.getElementById("budget-month-picker");
  const moneyHelper = window.ExpenseTrackerMoney;

  if (!totalEl || !usedEl || !remEl || !emptyEl || !gridEl) {
    return;
  }

  const budgetsState = financialStore ? financialStore.getBudgetsState() : null;
  const activeMonth = budgetsState?.selectedMonth || selectedBudgetMonth || getDefaultBudgetMonth();

  if (monthPicker && monthPicker.value !== activeMonth) {
    monthPicker.value = activeMonth;
  }

  gridEl.textContent = "";

  if (!currentUser || !budgetsState) {
    if (loadingEl) loadingEl.hidden = true;
    if (errorEl) errorEl.hidden = true;
    if (refreshingEl) refreshingEl.hidden = true;
    if (statusSummaryEl) statusSummaryEl.hidden = true;
    totalEl.textContent = "₹0.00";
    usedEl.textContent = "₹0.00";
    remEl.textContent = "₹0.00";
    if (excEl) excEl.textContent = "₹0.00";
    emptyEl.hidden = false;
    gridEl.hidden = true;
    return;
  }

  if (refreshingEl) {
    refreshingEl.hidden = !budgetsState.refreshing;
  }

  if (budgetsState.loading) {
    if (loadingEl) loadingEl.hidden = false;
    if (errorEl) errorEl.hidden = true;
    if (statusSummaryEl) statusSummaryEl.hidden = true;
    emptyEl.hidden = true;
    gridEl.hidden = true;
    return;
  }

  if (loadingEl) loadingEl.hidden = true;

  if (budgetsState.error && !budgetsState.hasLoadedOnce) {
    if (errorEl) errorEl.hidden = false;
    if (errorMsgEl) errorMsgEl.textContent = budgetsState.error;
    if (statusSummaryEl) statusSummaryEl.hidden = true;
    totalEl.textContent = "Unavailable";
    usedEl.textContent = "Unavailable";
    remEl.textContent = "Unavailable";
    if (excEl) excEl.textContent = "Unavailable";
    emptyEl.hidden = true;
    gridEl.hidden = true;
    return;
  }

  if (errorEl) errorEl.hidden = true;

  const summary = budgetsState.summary || {};
  totalEl.textContent = moneyHelper
    ? moneyHelper.formatRupeeStringINR(summary.totalBudget || "0.00")
    : "₹0.00";
  usedEl.textContent = moneyHelper
    ? moneyHelper.formatRupeeStringINR(summary.totalSpent || "0.00")
    : "₹0.00";
  remEl.textContent = moneyHelper
    ? moneyHelper.formatRupeeStringINR(summary.totalRemaining || "0.00")
    : "₹0.00";
  remEl.classList.remove("summary-value--negative");
  if (excEl) {
    excEl.textContent = moneyHelper
      ? moneyHelper.formatRupeeStringINR(summary.totalExceeded || "0.00")
      : "₹0.00";
  }

  const monthBudgets = budgetsState.items || [];

  if (statusSummaryEl) {
    const counts = summary.statusCounts || {};
    const totalCount = summary.budgetCount ?? monthBudgets.length;
    if (totalCount > 0) {
      statusSummaryEl.hidden = false;
      statusSummaryEl.textContent = `${totalCount} ${totalCount === 1 ? "budget" : "budgets"}: ${counts.within || 0} within, ${counts.approaching || 0} approaching, ${counts.exhausted || 0} exhausted, ${counts.over || 0} over`;
    } else {
      statusSummaryEl.hidden = true;
      statusSummaryEl.textContent = "";
    }
  }

  if (monthBudgets.length === 0) {
    emptyEl.hidden = false;
    gridEl.hidden = true;
    return;
  }

  emptyEl.hidden = true;
  gridEl.hidden = false;

  monthBudgets.forEach((budget) => {
    const status = budget.status || "within";
    const statusLabel = BUDGET_STATUS_LABELS[status] || "Within Budget";
    const visualWidth = moneyHelper
      ? moneyHelper.clampVisualProgressPercent(budget.usagePercentage)
      : 0;

    const card = document.createElement("article");
    card.className = "card budget-card";

    // Header
    const header = document.createElement("div");
    header.className = "budget-card-header";

    const titleWrap = document.createElement("div");
    titleWrap.className = "budget-card-title";

    const iconBox = document.createElement("span");
    iconBox.className = "budget-category-icon";
    iconBox.appendChild(getCategoryIconSvg(budget.category));

    const nameEl = document.createElement("h3");
    nameEl.className = "budget-category-name";
    nameEl.textContent = budget.category;

    titleWrap.appendChild(iconBox);
    titleWrap.appendChild(nameEl);

    const statusBadge = document.createElement("span");
    statusBadge.className = `budget-status-badge budget-status-badge--${status}`;
    statusBadge.textContent = statusLabel;

    header.appendChild(titleWrap);
    header.appendChild(statusBadge);

    // Amounts Row
    const amountsRow = document.createElement("div");
    amountsRow.className = "budget-amounts-row";

    const spentSpan = document.createElement("span");
    spentSpan.className = "budget-spent";
    spentSpan.textContent = `${moneyHelper ? moneyHelper.formatRupeeStringINR(budget.spent) : budget.spent} spent`;

    const limitSpan = document.createElement("span");
    limitSpan.className = "budget-limit";
    limitSpan.textContent = `of ${moneyHelper ? moneyHelper.formatRupeeStringINR(budget.amount) : budget.amount}`;

    amountsRow.appendChild(spentSpan);
    amountsRow.appendChild(limitSpan);

    // Progress Bar (visual width capped at 100%, uncapped percentage shown in meta)
    const track = document.createElement("div");
    track.className = "budget-progress-track";
    track.setAttribute("role", "progressbar");
    track.setAttribute("aria-valuemin", "0");
    track.setAttribute("aria-valuemax", "100");
    track.setAttribute("aria-valuenow", String(Math.round(visualWidth)));
    track.setAttribute("aria-label", `${budget.category} budget utilization`);

    const fill = document.createElement("div");
    fill.className = `budget-progress-fill budget-progress-fill--${status}`;
    fill.style.width = `${visualWidth}%`;
    track.appendChild(fill);

    // Meta Row (Uncapped Utilization + Remaining/Exceeded)
    const metaRow = document.createElement("div");
    metaRow.className = "budget-meta-row";

    const utilSpan = document.createElement("span");
    utilSpan.className = "budget-utilization";
    utilSpan.textContent = `${budget.usagePercentage}% used`;

    const remSpan = document.createElement("span");
    remSpan.className = "budget-remaining-text";
    if (status === "over") {
      remSpan.classList.add("budget-remaining-text--over");
      remSpan.textContent = `Exceeded by ${moneyHelper ? moneyHelper.formatRupeeStringINR(budget.exceeded) : budget.exceeded}`;
    } else if (status === "exhausted") {
      remSpan.classList.add("budget-remaining-text--over");
      remSpan.textContent = "₹0.00 remaining";
    } else {
      remSpan.textContent = `${moneyHelper ? moneyHelper.formatRupeeStringINR(budget.remaining) : budget.remaining} remaining`;
    }

    metaRow.appendChild(utilSpan);
    metaRow.appendChild(remSpan);

    // Footer Actions
    const footer = document.createElement("div");
    footer.className = "budget-card-footer";

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn btn-secondary btn-sm";
    editBtn.textContent = "Edit";
    editBtn.setAttribute("aria-label", `Edit ${budget.category} budget`);
    editBtn.addEventListener("click", () => openBudgetModal(budget));

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "btn btn-danger btn-sm";
    deleteBtn.textContent = "Delete";
    deleteBtn.setAttribute("aria-label", `Delete ${budget.category} budget`);
    deleteBtn.addEventListener("click", () => openDeleteBudgetModal(budget.id));

    footer.appendChild(editBtn);
    footer.appendChild(deleteBtn);

    card.appendChild(header);
    card.appendChild(amountsRow);
    card.appendChild(track);
    card.appendChild(metaRow);
    card.appendChild(footer);

    gridEl.appendChild(card);
  });
}

function populateBudgetCategoryOptions(month, selectedCategory = "", isEditMode = false) {
  const select = document.getElementById("budget-category");
  if (!select) return;

  select.textContent = "";

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "Select an expense category";
  select.appendChild(placeholder);

  const sourceBudgets = financialStore ? financialStore.getBudgetsState().items : budgets;
  const takenCategories = new Set(
    sourceBudgets.filter((b) => b.month === month).map((b) => b.category)
  );

  CATEGORIES.expense.forEach((cat) => {
    const option = document.createElement("option");
    option.value = cat;
    const isTaken = !isEditMode && takenCategories.has(cat);
    option.textContent = isTaken ? `${cat} (Already budgeted)` : cat;
    option.disabled = isTaken;
    if (cat === selectedCategory) {
      option.selected = true;
    }
    select.appendChild(option);
  });
}

function clearBudgetValidationErrors() {
  ["budget-category-error", "budget-month-error", "budget-amount-error"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.textContent = "";
  });
  document.querySelectorAll("#budget-form .is-invalid").forEach((el) => {
    el.classList.remove("is-invalid");
  });
}

async function openBudgetModal(budgetToEdit = null) {
  const modal = document.getElementById("budget-modal");
  const titleEl = document.getElementById("budget-modal-title");
  const saveBtn = document.getElementById("budget-save-btn");
  const categorySelect = document.getElementById("budget-category");
  const monthInput = document.getElementById("budget-month");
  const amountInput = document.getElementById("budget-amount");

  if (!modal || !categorySelect || !monthInput || !amountInput) return;

  lastFocusedElement = document.activeElement;
  clearBudgetValidationErrors();

  if (budgetToEdit) {
    let latestBudget = budgetToEdit;
    if (currentUser && window.ExpenseTrackerBudgetsApi) {
      try {
        const res = await window.ExpenseTrackerBudgetsApi.getBudget(budgetToEdit.id);
        if (!currentUser) return;
        if (res?.budget) {
          latestBudget = res.budget;
        }
      } catch (error) {
        if (error?.status === 401) {
          handleFinancialUnauthorized();
          return;
        }
        if (error?.status === 404) {
          showToast("This budget is no longer available. Refreshing budgets.", "warning");
          loadBudgetsFromBackend({ isBackgroundRefresh: true });
          return;
        }
        showToast(mapFinancialErrorMessage(error), "error");
        return;
      }
    }

    editingBudgetId = latestBudget.id;
    if (titleEl) titleEl.textContent = "Edit Budget";
    if (saveBtn) saveBtn.textContent = "Update Budget";

    populateBudgetCategoryOptions(latestBudget.month, latestBudget.category, true);
    monthInput.value = latestBudget.month;
    amountInput.value =
      typeof latestBudget.amount === "string"
        ? latestBudget.amount
        : Number(latestBudget.amount).toFixed(2);
    categorySelect.disabled = true;
    monthInput.disabled = true;
  } else {
    editingBudgetId = null;
    if (titleEl) titleEl.textContent = "Create Budget";
    if (saveBtn) saveBtn.textContent = "Save Budget";

    const activeMonth = financialStore
      ? financialStore.getBudgetsState().selectedMonth
      : selectedBudgetMonth;
    categorySelect.disabled = false;
    monthInput.disabled = false;
    monthInput.value = activeMonth || getDefaultBudgetMonth();
    amountInput.value = "";
    populateBudgetCategoryOptions(monthInput.value, "", false);
  }

  modal.hidden = false;
  setBackgroundInert(true);

  if (budgetToEdit) {
    amountInput.focus();
  } else {
    categorySelect.focus();
  }
}

function closeBudgetModal() {
  const modal = document.getElementById("budget-modal");
  if (!modal || modal.hidden) return;

  const wasEdit = Boolean(editingBudgetId);
  modal.hidden = true;
  editingBudgetId = null;
  isBudgetSubmitting = false;

  const saveBtn = document.getElementById("budget-save-btn");
  if (saveBtn) {
    setButtonLoadingState(saveBtn, false, "", wasEdit ? "Update Budget" : "Save Budget");
  }

  clearBudgetValidationErrors();
  setBackgroundInert(false);

  if (lastFocusedElement && typeof lastFocusedElement.focus === "function") {
    lastFocusedElement.focus();
    lastFocusedElement = null;
  }
}

function validateBudgetInput(category, month, rawAmount, ignoreBudgetId = null) {
  const errors = {};

  if (!category || !CATEGORIES.expense.includes(category)) {
    errors.category = "Please select a valid expense category.";
  }

  if (!isValidBudgetMonth(month)) {
    errors.month = "Please select a valid calendar month (YYYY-MM).";
  }

  if (!errors.category && !errors.month) {
    const duplicate = budgets.find(
      (b) => b.category === category && b.month === month && b.id !== ignoreBudgetId
    );
    if (duplicate) {
      errors.category = `A budget for ${category} in ${formatMonthLabel(month)} already exists.`;
    }
  }

  const trimmedAmount = (rawAmount || "").trim();
  let parsedAmount = NaN;
  if (!trimmedAmount) {
    errors.amount = "Please enter a budget amount.";
  } else if (!/^[+-]?\d+(\.\d+)?$/.test(trimmedAmount)) {
    errors.amount = "Please enter a valid numeric amount.";
  } else {
    parsedAmount = Number(trimmedAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      errors.amount = "Budget amount must be greater than zero.";
    } else if (!/^\d+(\.\d{1,2})?$/.test(trimmedAmount)) {
      errors.amount = "Budget amount can have at most two decimal places.";
    } else {
      const paise = Math.round(parsedAmount * 100);
      if (!Number.isSafeInteger(paise)) {
        errors.amount = "Budget amount exceeds safe precision.";
      }
    }
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      category,
      month,
      amount: Math.round(parsedAmount * 100) / 100
    }
  };
}

async function handleBudgetSubmit(event) {
  event.preventDefault();
  if (isBudgetSubmitting) return;

  const saveBtn = document.getElementById("budget-save-btn");
  const isEdit = Boolean(editingBudgetId);
  const idleLabel = isEdit ? "Update Budget" : "Save Budget";
  const loadingLabel = isEdit ? "Updating..." : "Saving...";

  isBudgetSubmitting = true;
  setButtonLoadingState(saveBtn, true, loadingLabel, idleLabel);

  clearBudgetValidationErrors();

  const categorySelect = document.getElementById("budget-category");
  const monthInput = document.getElementById("budget-month");
  const amountInput = document.getElementById("budget-amount");

  const rawCategory = categorySelect?.value || "";
  const rawMonth = monthInput?.value || "";
  const rawAmount = amountInput?.value || "";

  const errors = {};
  if (!rawCategory || !CATEGORIES.expense.includes(rawCategory)) {
    errors.category = "Please select a valid expense category.";
  }
  if (!isValidBudgetMonth(rawMonth)) {
    errors.month = "Please select a valid calendar month (YYYY-MM) between 1970 and 2100.";
  }
  const moneyHelper = window.ExpenseTrackerMoney;
  const amountCheck = moneyHelper
    ? moneyHelper.parseRupeesToPaise(rawAmount)
    : { ok: false, error: "Amount helper unavailable." };
  if (!amountCheck.ok) {
    errors.amount = amountCheck.error;
  }

  if (Object.keys(errors).length > 0) {
    if (errors.category) setFieldError("budget-category", "budget-category-error", errors.category);
    if (errors.month) setFieldError("budget-month", "budget-month-error", errors.month);
    if (errors.amount) setFieldError("budget-amount", "budget-amount-error", errors.amount);
    isBudgetSubmitting = false;
    setButtonLoadingState(saveBtn, false, loadingLabel, idleLabel);
    return;
  }

  const authGen = financialStore ? financialStore.getAuthGeneration() : 0;

  let savedResult;
  try {
    if (isEdit) {
      savedResult = await window.ExpenseTrackerBudgetsApi.updateBudget(
        editingBudgetId,
        amountCheck.normalized
      );
    } else {
      savedResult = await window.ExpenseTrackerBudgetsApi.createBudget({
        category: rawCategory,
        month: rawMonth,
        amount: amountCheck.normalized
      });
    }
  } catch (error) {
    isBudgetSubmitting = false;
    setButtonLoadingState(saveBtn, false, loadingLabel, idleLabel);

    if (error?.status === 401) {
      handleFinancialUnauthorized();
      return;
    }

    if (error?.status === 409 && error?.code === "BUDGET_ALREADY_EXISTS") {
      setFieldError(
        "budget-category",
        "budget-category-error",
        "A budget already exists for this category and month. Edit the existing budget instead."
      );
      showToast(
        "A budget already exists for this category and month. Edit the existing budget instead.",
        "warning"
      );
      return;
    }

    if (error?.status === 409 && error?.code === "BUDGET_CONFLICT") {
      showToast(
        "This budget was modified concurrently. Refreshing budgets before you retry.",
        "warning"
      );
      loadBudgetsFromBackend({ isBackgroundRefresh: true });
      return;
    }

    if (error?.status === 404) {
      closeBudgetModal();
      showToast("This budget is no longer available. Refreshing budgets.", "warning");
      loadBudgetsFromBackend({ isBackgroundRefresh: true });
      return;
    }

    if (error?.isNetworkError || error?.status === 500 || error?.status === 503) {
      showToast(
        "Could not confirm whether the budget was saved. Refreshing current budgets before you retry.",
        "warning"
      );
      loadBudgetsFromBackend({ isBackgroundRefresh: true });
      return;
    }

    showToast(mapFinancialErrorMessage(error), "error");
    return;
  }

  if (!currentUser || (financialStore && authGen !== financialStore.getAuthGeneration())) {
    return;
  }

  const savedMonth = savedResult?.budget?.month || rawMonth;
  const activeMonth = financialStore
    ? financialStore.getBudgetsState().selectedMonth
    : selectedBudgetMonth;

  closeBudgetModal();

  let refreshOk = true;
  if (savedMonth === activeMonth) {
    refreshOk = await loadBudgetsFromBackend({ month: activeMonth, isBackgroundRefresh: true });
  } else if (financialStore) {
    financialStore.getBudgetsState().staleMonths.add(savedMonth);
  }

  if (!refreshOk) {
    showToast(
      isEdit ? "Budget updated, but failed to refresh budgets." : "Budget created, but failed to refresh budgets.",
      "warning"
    );
  } else if (!isEdit && savedMonth !== activeMonth) {
    showToast(`Budget created for ${formatMonthLabel(savedMonth)}.`, "success");
  } else {
    showToast(isEdit ? "Budget updated successfully." : "Budget created successfully.", "success");
  }
}

function openDeleteBudgetModal(budgetId) {
  const items = financialStore ? financialStore.getBudgetsState().items : budgets;
  const budget = items.find((b) => b.id === budgetId);
  const modal = document.getElementById("delete-budget-modal");
  const msgEl = document.getElementById("delete-budget-message");
  if (!budget || !modal || !msgEl) return;

  lastFocusedElement = document.activeElement;
  deletingBudgetId = budgetId;

  const moneyHelper = window.ExpenseTrackerMoney;
  const formattedBudget = moneyHelper
    ? moneyHelper.formatRupeeStringINR(String(budget.amount || "0.00"))
    : INR_FORMATTER.format(Number(budget.amount) || 0);

  msgEl.textContent = `Delete the ${budget.category} budget for ${formatMonthLabel(budget.month)} (${formattedBudget})? Deleting this budget will not delete your expense transactions.`;

  modal.hidden = false;
  setBackgroundInert(true);

  const cancelBtn = document.getElementById("delete-budget-cancel-btn");
  if (cancelBtn) cancelBtn.focus();
}

function closeDeleteBudgetModal() {
  const modal = document.getElementById("delete-budget-modal");
  if (!modal || modal.hidden) return;

  modal.hidden = true;
  deletingBudgetId = null;
  isDeletingBudget = false;
  const confirmBtn = document.getElementById("delete-budget-confirm-btn");
  if (confirmBtn) {
    setButtonLoadingState(confirmBtn, false, "", "Delete Budget");
  }
  setBackgroundInert(false);

  if (lastFocusedElement && typeof lastFocusedElement.focus === "function") {
    lastFocusedElement.focus();
    lastFocusedElement = null;
  }
}

async function confirmDeleteBudget() {
  if (!deletingBudgetId || isDeletingBudget) return;

  const targetId = deletingBudgetId;
  const confirmBtn = document.getElementById("delete-budget-confirm-btn");
  isDeletingBudget = true;
  setButtonLoadingState(confirmBtn, true, "Deleting...", "Delete Budget");

  const authGen = financialStore ? financialStore.getAuthGeneration() : 0;

  try {
    await window.ExpenseTrackerBudgetsApi.deleteBudget(targetId);
  } catch (error) {
    isDeletingBudget = false;
    setButtonLoadingState(confirmBtn, false, "Deleting...", "Delete Budget");

    if (error?.status === 401) {
      handleFinancialUnauthorized();
      return;
    }

    if (error?.status === 404) {
      closeDeleteBudgetModal();
      showToast("This budget was already deleted. Refreshing budgets.", "info");
      await loadBudgetsFromBackend({ isBackgroundRefresh: true });
      return;
    }

    showToast(mapFinancialErrorMessage(error), "error");
    return;
  }

  if (!currentUser || (financialStore && authGen !== financialStore.getAuthGeneration())) {
    return;
  }

  closeDeleteBudgetModal();
  const refreshed = await loadBudgetsFromBackend({ isBackgroundRefresh: true });
  if (refreshed) {
    showToast("Budget deleted successfully.", "success");
  } else {
    showToast("Budget deleted, but failed to refresh budgets.", "warning");
  }
}

/* =========================================================
   Phase 16: Authenticated Backend Financial Integration
   ========================================================= */
let financialStore =
  typeof window !== "undefined" && window.ExpenseTrackerFinancialState
    ? window.ExpenseTrackerFinancialState.createFinancialStore("")
    : null;
let editingTransactionSnapshot = null;
let deletingTransactionSnapshot = null;
let isDeletingTransaction = false;
let isDeletingBudget = false;
let searchDebounceTimer = null;

function getDefaultBudgetMonth() {
  if (typeof window !== "undefined" && window.ExpenseTrackerBudgetsApi) {
    return window.ExpenseTrackerBudgetsApi.getCurrentMonthInBusinessTimezone("Asia/Kolkata");
  }
  return getCurrentLocalMonth();
}

function isSectionVisible(sectionId) {
  const el = document.getElementById(`section-${sectionId}`);
  return Boolean(el && !el.hidden);
}

function mapFinancialErrorMessage(error) {
  if (!error) {
    return "An unexpected error occurred. Please try again.";
  }
  if (error.isNetworkError) {
    return "Unable to connect to the server. Check your connection and try again.";
  }
  if (error.code === "VALIDATION_ERROR") {
    return error.message || "Please check your input and try again.";
  }
  if (error.code === "BUDGET_ALREADY_EXISTS") {
    return "A budget already exists for this category and month. Edit the existing budget instead.";
  }
  if (error.code === "TRANSACTION_NOT_FOUND") {
    return "The requested transaction could not be found.";
  }
  if (error.code === "BUDGET_NOT_FOUND") {
    return "The requested budget could not be found.";
  }
  if (error.code === "TRANSACTION_CONFLICT" || error.code === "BUDGET_CONFLICT") {
    return "This record was modified concurrently. Please refresh and try again.";
  }
  if (error.status === 403 && typeof error.code === "string" && error.code.startsWith("CSRF_")) {
    return "Your security session expired. Please try again.";
  }
  if (error.status === 429 || error.code === "RATE_LIMITED") {
    return error.retryAfterSeconds
      ? `Too many requests. Please wait ${error.retryAfterSeconds} seconds and try again.`
      : "Too many requests. Please try again shortly.";
  }
  if (error.code === "DATABASE_UNAVAILABLE" || error.status === 503) {
    return "Database is temporarily unavailable. Please try again.";
  }
  if (error.status >= 500) {
    return "A temporary server error occurred. Please try again.";
  }
  return error.message || "Unable to complete your request. Please try again.";
}

function handleFinancialUnauthorized() {
  clearAuthenticatedSessionState();
  if (typeof window !== "undefined" && window.ExpenseTrackerAuth) {
    window.ExpenseTrackerAuth.setFlashMessage(
      "Your session has expired. Please sign in again.",
      "info"
    );
  }
  if (typeof window !== "undefined") {
    window.location.replace("/login");
  }
}

async function loadTransactionsFromBackend({ isBackgroundRefresh = false } = {}) {
  if (!currentUser || !financialStore || !window.ExpenseTrackerTransactionsApi) {
    return false;
  }

  const txState = financialStore.getTransactionsState();
  const authGen = financialStore.getAuthGeneration();

  financialStore.abortPendingTransactions();
  const controller = new AbortController();
  txState.abortController = controller;
  const reqGen = ++txState.requestGeneration;

  if (isBackgroundRefresh && txState.hasLoadedOnce) {
    txState.refreshing = true;
    txState.loading = false;
  } else {
    txState.loading = true;
    txState.refreshing = false;
  }
  txState.error = null;
  renderTransactionHistory();

  try {
    const data = await window.ExpenseTrackerTransactionsApi.listTransactions(
      {
        page: txState.page,
        sort: txState.sort,
        search: txState.search,
        type: txState.appliedFilters.type,
        category: txState.appliedFilters.category,
        paymentMethod: txState.appliedFilters.paymentMethod,
        from: txState.appliedFilters.from,
        to: txState.appliedFilters.to
      },
      { signal: controller.signal }
    );

    if (!currentUser || authGen !== financialStore.getAuthGeneration() || reqGen !== txState.requestGeneration) {
      return false;
    }

    txState.abortController = null;
    txState.items = Array.isArray(data?.transactions) ? data.transactions : [];
    txState.pagination = data?.pagination || txState.pagination;
    txState.summary = data?.summary || txState.summary;
    txState.hasLoadedOnce = true;
    txState.loading = false;
    txState.refreshing = false;
    txState.error = null;
    renderTransactionHistory();
    return true;
  } catch (error) {
    if (error?.isAborted) {
      return false;
    }
    if (!currentUser || authGen !== financialStore.getAuthGeneration() || reqGen !== txState.requestGeneration) {
      return false;
    }
    txState.abortController = null;
    txState.loading = false;
    txState.refreshing = false;

    if (error?.status === 401) {
      handleFinancialUnauthorized();
      return false;
    }

    txState.error = mapFinancialErrorMessage(error);
    renderTransactionHistory();
    if (txState.hasLoadedOnce) {
      showToast(txState.error, "error");
    }
    return false;
  }
}

async function loadBudgetsFromBackend({
  month = null,
  isBackgroundRefresh = false
} = {}) {
  if (!currentUser || !financialStore || !window.ExpenseTrackerBudgetsApi) {
    return false;
  }

  const budgetsState = financialStore.getBudgetsState();
  const targetMonth = month || budgetsState.selectedMonth || getDefaultBudgetMonth();
  budgetsState.selectedMonth = targetMonth;
  selectedBudgetMonth = targetMonth;

  const authGen = financialStore.getAuthGeneration();
  financialStore.abortPendingBudgets();
  const controller = new AbortController();
  budgetsState.abortController = controller;
  const reqGen = ++budgetsState.requestGeneration;

  if (isBackgroundRefresh && budgetsState.hasLoadedOnce) {
    budgetsState.refreshing = true;
    budgetsState.loading = false;
  } else {
    budgetsState.loading = true;
    budgetsState.refreshing = false;
  }
  budgetsState.error = null;
  renderBudgets();

  try {
    const data = await window.ExpenseTrackerBudgetsApi.listBudgets(targetMonth, {
      signal: controller.signal
    });

    if (
      !currentUser ||
      authGen !== financialStore.getAuthGeneration() ||
      reqGen !== budgetsState.requestGeneration ||
      budgetsState.selectedMonth !== targetMonth
    ) {
      return false;
    }

    budgetsState.abortController = null;
    budgetsState.items = Array.isArray(data?.budgets) ? data.budgets : [];
    budgetsState.summary = data?.summary || budgetsState.summary;
    budgetsState.staleMonths.delete(targetMonth);
    budgetsState.hasLoadedOnce = true;
    budgetsState.loading = false;
    budgetsState.refreshing = false;
    budgetsState.error = null;
    renderBudgets();
    return true;
  } catch (error) {
    if (error?.isAborted) {
      return false;
    }
    if (
      !currentUser ||
      authGen !== financialStore.getAuthGeneration() ||
      reqGen !== budgetsState.requestGeneration
    ) {
      return false;
    }
    budgetsState.abortController = null;
    budgetsState.loading = false;
    budgetsState.refreshing = false;

    if (error?.status === 401) {
      handleFinancialUnauthorized();
      return false;
    }

    budgetsState.error = mapFinancialErrorMessage(error);
    renderBudgets();
    if (budgetsState.hasLoadedOnce) {
      showToast(budgetsState.error, "error");
    }
    return false;
  }
}

async function fetchBudgetSnapshotsForMonths(months, authGen) {
  const snapshots = new Map();
  if (!currentUser || !window.ExpenseTrackerBudgetsApi || !Array.isArray(months)) {
    return snapshots;
  }

  for (const month of months) {
    if (!currentUser || (financialStore && authGen !== financialStore.getAuthGeneration())) {
      break;
    }
    try {
      const data = await window.ExpenseTrackerBudgetsApi.listBudgets(month);
      if (Array.isArray(data?.budgets)) {
        snapshots.set(month, data.budgets);
      }
    } catch (error) {
      if (error?.status === 401) {
        handleFinancialUnauthorized();
        return snapshots;
      }
      // Best-effort snapshot: skip failed month without blocking transaction flow
    }
  }
  return snapshots;
}

async function refreshAffectedBudgetsAndEvaluateWarnings({
  beforeTx,
  afterTx,
  beforeBudgetsByMonth = new Map(),
  evaluateWarnings = false,
  authGen = 0
}) {
  if (!currentUser || !financialStore || !window.ExpenseTrackerFinancialState) {
    return;
  }
  if (authGen !== financialStore.getAuthGeneration()) {
    return;
  }

  const scopes = window.ExpenseTrackerFinancialState.computeAffectedBudgetScopes(
    beforeTx,
    afterTx
  );
  if (scopes.length === 0) {
    return;
  }

  const uniqueMonths = window.ExpenseTrackerFinancialState.getUniqueMonthsFromScopes(scopes);
  const budgetsState = financialStore.getBudgetsState();
  const budgetsVisible = isSectionVisible("budgets");

  const afterBudgetsByMonth = new Map();

  for (const month of uniqueMonths) {
    if (!currentUser || authGen !== financialStore.getAuthGeneration()) {
      return;
    }

    if (budgetsVisible && month === budgetsState.selectedMonth) {
      const ok = await loadBudgetsFromBackend({ month, isBackgroundRefresh: true });
      if (ok) {
        afterBudgetsByMonth.set(month, [...budgetsState.items]);
      }
    } else {
      budgetsState.staleMonths.add(month);
      if (evaluateWarnings) {
        try {
          const data = await window.ExpenseTrackerBudgetsApi.listBudgets(month);
          if (authGen !== financialStore.getAuthGeneration()) return;
          if (Array.isArray(data?.budgets)) {
            afterBudgetsByMonth.set(month, data.budgets);
            if (month === budgetsState.selectedMonth) {
              budgetsState.items = data.budgets;
              budgetsState.summary = data.summary || budgetsState.summary;
              budgetsState.hasLoadedOnce = true;
              budgetsState.staleMonths.delete(month);
            }
          }
        } catch (error) {
          if (error?.status === 401) {
            handleFinancialUnauthorized();
            return;
          }
        }
      }
    }
  }

  if (evaluateWarnings && window.ExpenseTrackerBudgetWarnings) {
    const warnings = window.ExpenseTrackerBudgetWarnings.evaluateWarningsForScopes({
      beforeBudgetsByMonth,
      afterBudgetsByMonth,
      affectedScopes: scopes
    });
    warnings.forEach((w) => {
      showToast(w.message, w.variant === "danger" ? "error" : "warning");
    });
  }
}

async function loadDashboardFromBackend({ isBackgroundRefresh = false, force = false } = {}) {
  if (!currentUser || !financialStore || !window.ExpenseTrackerDashboardApi) {
    return false;
  }

  const dashState = financialStore.getDashboardState();
  const currentBizMonth = getDefaultBudgetMonth();
  if (
    !force &&
    !dashState.isStale &&
    dashState.hasLoadedOnce &&
    dashState.data?.currentMonth === currentBizMonth
  ) {
    renderDashboard();
    return true;
  }

  const authGen = financialStore.getAuthGeneration();
  financialStore.abortPendingDashboard();
  const controller = new AbortController();
  dashState.abortController = controller;
  const reqGen = ++dashState.requestGeneration;

  if (isBackgroundRefresh && dashState.hasLoadedOnce) {
    dashState.refreshing = true;
    dashState.loading = false;
  } else {
    dashState.loading = true;
    dashState.refreshing = false;
  }
  dashState.error = null;
  renderDashboard();

  try {
    const data = await window.ExpenseTrackerDashboardApi.getDashboard({
      signal: controller.signal
    });

    if (
      !currentUser ||
      authGen !== financialStore.getAuthGeneration() ||
      reqGen !== dashState.requestGeneration
    ) {
      return false;
    }

    dashState.abortController = null;
    dashState.data = data;
    dashState.hasLoadedOnce = true;
    dashState.isStale = false;
    dashState.loading = false;
    dashState.refreshing = false;
    dashState.error = null;
    renderDashboard();
    return true;
  } catch (error) {
    if (error?.isAborted) {
      return false;
    }
    if (
      !currentUser ||
      authGen !== financialStore.getAuthGeneration() ||
      reqGen !== dashState.requestGeneration
    ) {
      return false;
    }
    dashState.abortController = null;
    dashState.loading = false;
    dashState.refreshing = false;

    if (error?.status === 401) {
      handleFinancialUnauthorized();
      return false;
    }

    dashState.error = mapFinancialErrorMessage(error);
    renderDashboard();
    if (dashState.hasLoadedOnce) {
      showToast(dashState.error, "error");
    }
    return false;
  }
}

async function loadAnalyticsFromBackend({ isBackgroundRefresh = false, force = false } = {}) {
  if (!currentUser || !financialStore || !window.ExpenseTrackerAnalyticsApi) {
    return false;
  }

  const analyticsState = financialStore.getAnalyticsState();
  const currentBizMonth = getDefaultBudgetMonth();
  const isCurrentMonthRollover =
    analyticsState.appliedPeriod?.type === "this_month" &&
    analyticsState.data?.period?.from?.slice(0, 7) !== currentBizMonth;
  if (!force && !analyticsState.isStale && analyticsState.hasLoadedOnce && !isCurrentMonthRollover) {
    renderAnalytics();
    return true;
  }

  const targetPeriod = { ...analyticsState.appliedPeriod };
  const authGen = financialStore.getAuthGeneration();
  financialStore.abortPendingAnalytics();
  const controller = new AbortController();
  analyticsState.abortController = controller;
  const reqGen = ++analyticsState.requestGeneration;

  if (isBackgroundRefresh && analyticsState.hasLoadedOnce) {
    analyticsState.refreshing = true;
    analyticsState.loading = false;
  } else {
    analyticsState.loading = true;
    analyticsState.refreshing = false;
  }
  analyticsState.error = null;
  renderAnalytics();

  try {
    const data = await window.ExpenseTrackerAnalyticsApi.getAnalytics(targetPeriod, {
      signal: controller.signal
    });

    if (
      !currentUser ||
      authGen !== financialStore.getAuthGeneration() ||
      reqGen !== analyticsState.requestGeneration
    ) {
      return false;
    }

    analyticsState.abortController = null;
    analyticsState.data = data;
    analyticsState.hasLoadedOnce = true;
    analyticsState.isStale = false;
    analyticsState.loading = false;
    analyticsState.refreshing = false;
    analyticsState.error = null;
    renderAnalytics();
    return true;
  } catch (error) {
    if (error?.isAborted) {
      return false;
    }
    if (
      !currentUser ||
      authGen !== financialStore.getAuthGeneration() ||
      reqGen !== analyticsState.requestGeneration
    ) {
      return false;
    }
    analyticsState.abortController = null;
    analyticsState.loading = false;
    analyticsState.refreshing = false;

    if (error?.status === 401) {
      handleFinancialUnauthorized();
      return false;
    }

    analyticsState.error = mapFinancialErrorMessage(error);
    renderAnalytics();
    if (analyticsState.hasLoadedOnce) {
      showToast(analyticsState.error, "error");
    }
    return false;
  }
}

async function invalidateAndRefreshAggregates(authGen = 0) {
  if (!currentUser || !financialStore) return;
  if (authGen && authGen !== financialStore.getAuthGeneration()) return;

  financialStore.invalidateAggregates();

  if (isSectionVisible("dashboard")) {
    const ok = await loadDashboardFromBackend({ isBackgroundRefresh: true, force: true });
    if (!ok && currentUser && authGen === financialStore.getAuthGeneration()) {
      showToast("Transaction saved, but failed to refresh Dashboard.", "warning");
    }
  }

  if (isSectionVisible("analytics")) {
    const ok = await loadAnalyticsFromBackend({ isBackgroundRefresh: true, force: true });
    if (!ok && currentUser && authGen === financialStore.getAuthGeneration()) {
      showToast("Transaction saved, but failed to refresh Analytics.", "warning");
    }
  }
}

/* =========================================================
   Phase 18: User Profile, Account Theme & Change Password
   ========================================================= */
let settingsProfileLoading = false;
let settingsProfileError = null;
let settingsProfileAbortController = null;
let settingsProfileRequestGen = 0;
let isProfileSaving = false;
let isThemeSaving = false;
let themeMutationGen = 0;
let isPasswordChanging = false;

function applyConfirmedTheme(themePreference, { updateCache = true, reRenderCharts = true } = {}) {
  const resolved = themePreference === "dark" ? "dark" : "light";
  if (typeof window !== "undefined" && window.ExpenseTrackerTheme) {
    window.ExpenseTrackerTheme.applyTheme(resolved);
    if (updateCache) {
      window.ExpenseTrackerTheme.saveTheme(resolved);
    }
  } else {
    applyTheme(resolved);
    if (updateCache) {
      saveTheme(resolved);
    }
  }
  if (reRenderCharts) {
    renderDashboard();
    renderAnalytics();
  }
}

function renderSettingsProfile() {
  const loadingEl = document.getElementById("settings-loading-state");
  const errorEl = document.getElementById("settings-error-state");
  const errorMsgEl = document.getElementById("settings-error-message");
  const contentEl = document.getElementById("settings-content");
  const avatarEl = document.getElementById("settings-profile-avatar");
  const nameEl = document.getElementById("settings-profile-name");
  const emailEl = document.getElementById("settings-profile-email");
  const verifiedEl = document.getElementById("settings-profile-verified");

  if (!contentEl) return;

  if (!currentUser) {
    if (loadingEl) loadingEl.hidden = true;
    if (errorEl) errorEl.hidden = true;
    contentEl.hidden = false;
    if (avatarEl) avatarEl.textContent = "?";
    if (nameEl) nameEl.textContent = "";
    if (emailEl) emailEl.textContent = "";
    if (verifiedEl) verifiedEl.textContent = "";
    return;
  }

  if (settingsProfileLoading && !currentUser.email) {
    if (loadingEl) loadingEl.hidden = false;
    if (errorEl) errorEl.hidden = true;
    contentEl.hidden = true;
    return;
  }

  if (loadingEl) loadingEl.hidden = true;

  if (settingsProfileError && !currentUser.email) {
    if (errorEl) errorEl.hidden = false;
    if (errorMsgEl) errorMsgEl.textContent = settingsProfileError;
    contentEl.hidden = true;
    return;
  }

  if (errorEl) errorEl.hidden = true;
  contentEl.hidden = false;

  const authHelper = window.ExpenseTrackerAuth;
  if (avatarEl) {
    avatarEl.textContent = authHelper ? authHelper.getUserInitials(currentUser.fullName) : "?";
  }
  if (nameEl) nameEl.textContent = currentUser.fullName || "";
  if (emailEl) emailEl.textContent = currentUser.email || "";
  if (verifiedEl) {
    verifiedEl.textContent = currentUser.emailVerified ? "Email Verified" : "Verification Pending";
  }
}

async function loadSettingsProfile() {
  if (!currentUser || !window.ExpenseTrackerUsersApi) {
    renderSettingsProfile();
    return false;
  }

  if (settingsProfileAbortController) {
    try {
      settingsProfileAbortController.abort();
    } catch {
      // Ignore abort error
    }
  }

  const authGen = authCheckGeneration;
  const startThemeGen = themeMutationGen;
  const controller = new AbortController();
  settingsProfileAbortController = controller;
  const reqGen = ++settingsProfileRequestGen;
  settingsProfileLoading = true;
  settingsProfileError = null;
  renderSettingsProfile();

  try {
    const res = await window.ExpenseTrackerUsersApi.getProfile({ signal: controller.signal });
    if (
      !currentUser ||
      authGen !== authCheckGeneration ||
      reqGen !== settingsProfileRequestGen
    ) {
      return false;
    }
    settingsProfileAbortController = null;
    settingsProfileLoading = false;
    settingsProfileError = null;
    if (res?.user) {
      currentUser = { ...currentUser, ...res.user };
      renderAuthenticatedUserCard(currentUser);
      if (!isThemeSaving && startThemeGen === themeMutationGen) {
        applyConfirmedTheme(currentUser.themePreference, {
          updateCache: true,
          reRenderCharts: true
        });
      }
    }
    renderSettingsProfile();
    return true;
  } catch (error) {
    if (error?.isAborted) return false;
    if (
      !currentUser ||
      authGen !== authCheckGeneration ||
      reqGen !== settingsProfileRequestGen
    ) {
      return false;
    }
    settingsProfileAbortController = null;
    settingsProfileLoading = false;

    if (error?.status === 401) {
      handleFinancialUnauthorized();
      return false;
    }

    settingsProfileError = mapFinancialErrorMessage(error);
    renderSettingsProfile();
    showToast(settingsProfileError, "error");
    return false;
  }
}

async function handleAuthenticatedThemeToggle() {
  if (!currentUser || !window.ExpenseTrackerUsersApi || isThemeSaving) {
    return;
  }

  const toggleBtn = document.getElementById("theme-toggle");
  const statusEl = document.getElementById("settings-theme-status");
  const lastConfirmedTheme = currentUser.themePreference === "dark" ? "dark" : "light";
  const nextTheme = lastConfirmedTheme === "dark" ? "light" : "dark";
  const authGen = authCheckGeneration;

  isThemeSaving = true;
  if (toggleBtn) toggleBtn.disabled = true;
  if (statusEl) statusEl.textContent = "Saving preference...";

  try {
    const res = await window.ExpenseTrackerUsersApi.updatePreferences({
      themePreference: nextTheme
    });

    if (!currentUser || authGen !== authCheckGeneration) {
      return;
    }

    const confirmedTheme =
      res?.preferences?.themePreference === "dark" ? "dark" : "light";
    themeMutationGen += 1;
    currentUser = { ...currentUser, themePreference: confirmedTheme };
    applyConfirmedTheme(confirmedTheme, { updateCache: true, reRenderCharts: true });

    if (window.ExpenseTrackerAuth) {
      window.ExpenseTrackerAuth.broadcastThemeChange(
        authBroadcastChannel,
        confirmedTheme,
        currentUser.id
      );
    }

    if (statusEl) {
      statusEl.textContent = `Saved (${confirmedTheme === "dark" ? "Dark" : "Light"} mode)`;
    }
    showToast(
      `Appearance updated to ${confirmedTheme === "dark" ? "Dark" : "Light"} mode.`,
      "success"
    );
  } catch (error) {
    if (!currentUser || authGen !== authCheckGeneration) {
      return;
    }

    if (error?.status === 401) {
      handleFinancialUnauthorized();
      return;
    }

    // Reconcile on ambiguous network/server error before reporting failure
    if (error?.isNetworkError || error?.status === 500 || error?.status === 503) {
      try {
        const profileRes = await window.ExpenseTrackerUsersApi.getProfile();
        if (!currentUser || authGen !== authCheckGeneration) return;
        const serverTheme =
          profileRes?.user?.themePreference === "dark" ? "dark" : "light";
        themeMutationGen += 1;
        currentUser = { ...currentUser, ...profileRes.user };
        applyConfirmedTheme(serverTheme, { updateCache: true, reRenderCharts: true });
        if (serverTheme === nextTheme) {
          if (statusEl) statusEl.textContent = "Preference synchronized.";
          showToast("Appearance preference saved.", "success");
          return;
        }
      } catch (reconcileError) {
        if (reconcileError?.status === 401) {
          handleFinancialUnauthorized();
          return;
        }
      }
    }

    applyConfirmedTheme(lastConfirmedTheme, { updateCache: true, reRenderCharts: true });
    const msg = mapFinancialErrorMessage(error);
    if (statusEl) statusEl.textContent = msg;
    showToast(msg, "error");
  } finally {
    isThemeSaving = false;
    if (toggleBtn) toggleBtn.disabled = false;
  }
}

function clearEditProfileErrors() {
  ["edit-profile-fullname-error", "edit-profile-form-error"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.textContent = "";
  });
  const input = document.getElementById("edit-profile-fullname");
  if (input) input.classList.remove("is-invalid");
}

function openEditProfileModal() {
  if (!currentUser) return;
  const modal = document.getElementById("edit-profile-modal");
  const nameInput = document.getElementById("edit-profile-fullname");
  const emailInput = document.getElementById("edit-profile-email");
  if (!modal || !nameInput || !emailInput) return;

  lastFocusedElement = document.activeElement;
  clearEditProfileErrors();
  nameInput.value = currentUser.fullName || "";
  emailInput.value = currentUser.email || "";

  modal.hidden = false;
  setBackgroundInert(true);
  nameInput.focus();
}

function closeEditProfileModal() {
  const modal = document.getElementById("edit-profile-modal");
  if (!modal || modal.hidden || isProfileSaving) return;

  modal.hidden = true;
  clearEditProfileErrors();
  setBackgroundInert(false);

  if (lastFocusedElement && typeof lastFocusedElement.focus === "function") {
    lastFocusedElement.focus();
    lastFocusedElement = null;
  }
}

async function handleEditProfileSubmit(event) {
  event.preventDefault();
  if (!currentUser || isProfileSaving || !window.ExpenseTrackerUsersApi) return;

  clearEditProfileErrors();
  const nameInput = document.getElementById("edit-profile-fullname");
  const formErrorEl = document.getElementById("edit-profile-form-error");
  const saveBtn = document.getElementById("edit-profile-save-btn");

  const authHelper = window.ExpenseTrackerAuth;
  const validation = authHelper
    ? authHelper.validateFullName(nameInput?.value || "")
    : { ok: Boolean((nameInput?.value || "").trim()), value: (nameInput?.value || "").trim(), error: "Please enter your full name." };

  if (!validation.ok) {
    setFieldError("edit-profile-fullname", "edit-profile-fullname-error", validation.error);
    if (nameInput) nameInput.focus();
    return;
  }

  const authGen = authCheckGeneration;
  isProfileSaving = true;
  setButtonLoadingState(saveBtn, true, "Saving...", "Save Changes");

  try {
    const res = await window.ExpenseTrackerUsersApi.updateProfile({
      fullName: validation.value
    });

    if (!currentUser || authGen !== authCheckGeneration) {
      return;
    }

    if (res?.user) {
      currentUser = { ...currentUser, ...res.user };
      renderAuthenticatedUserCard(currentUser);
      renderSettingsProfile();
    }

    isProfileSaving = false;
    setButtonLoadingState(saveBtn, false, "Saving...", "Save Changes");
    closeEditProfileModal();
    showToast("Profile updated successfully.", "success");
  } catch (error) {
    isProfileSaving = false;
    setButtonLoadingState(saveBtn, false, "Saving...", "Save Changes");
    if (!currentUser || authGen !== authCheckGeneration) {
      return;
    }

    if (error?.status === 401) {
      handleFinancialUnauthorized();
      return;
    }

    const msg = mapFinancialErrorMessage(error);
    if (error?.code === "VALIDATION_ERROR") {
      setFieldError("edit-profile-fullname", "edit-profile-fullname-error", msg);
    } else if (formErrorEl) {
      formErrorEl.textContent = msg;
    }
    showToast(msg, "error");
  }
}

function clearChangePasswordForm() {
  ["cp-current-password", "cp-new-password", "cp-confirm-password"].forEach((id) => {
    const input = document.getElementById(id);
    if (input) {
      input.value = "";
      input.type = "password";
      input.classList.remove("is-invalid");
    }
  });
  ["cp-current-toggle", "cp-new-toggle", "cp-confirm-toggle"].forEach((id) => {
    const btn = document.getElementById(id);
    if (btn) {
      btn.setAttribute("aria-pressed", "false");
      btn.setAttribute("aria-label", "Show password");
      const eyeOpen = btn.querySelector(".icon-eye-open");
      const eyeClosed = btn.querySelector(".icon-eye-closed");
      if (eyeOpen) eyeOpen.hidden = false;
      if (eyeClosed) eyeClosed.hidden = true;
    }
  });
  clearChangePasswordErrors();
}

function clearChangePasswordErrors() {
  [
    "cp-current-password-error",
    "cp-new-password-error",
    "cp-confirm-password-error",
    "cp-form-error"
  ].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.textContent = "";
  });
  document.querySelectorAll("#change-password-form .is-invalid").forEach((el) => {
    el.classList.remove("is-invalid");
  });
}

function openChangePasswordModal() {
  if (!currentUser) return;
  const modal = document.getElementById("change-password-modal");
  if (!modal) return;

  lastFocusedElement = document.activeElement;
  clearChangePasswordForm();
  modal.hidden = false;
  setBackgroundInert(true);

  const currInput = document.getElementById("cp-current-password");
  if (currInput) currInput.focus();
}

function closeChangePasswordModal({ force = false } = {}) {
  const modal = document.getElementById("change-password-modal");
  if (!modal || modal.hidden || (!force && isPasswordChanging)) return;

  modal.hidden = true;
  clearChangePasswordForm();
  setBackgroundInert(false);

  if (lastFocusedElement && typeof lastFocusedElement.focus === "function") {
    lastFocusedElement.focus();
    lastFocusedElement = null;
  }
}

function completePasswordChangeSignOut(flashMessage) {
  const auth = window.ExpenseTrackerAuth;
  clearAuthenticatedSessionState();
  const appShell = document.getElementById("app-shell");
  if (appShell) appShell.hidden = true;
  if (auth) {
    auth.broadcastLogout(authBroadcastChannel);
    auth.setFlashMessage(flashMessage, "success");
  }
  if (typeof window !== "undefined") {
    window.location.replace("/login");
  }
}

async function handleChangePasswordSubmit(event) {
  event.preventDefault();
  if (!currentUser || isPasswordChanging || !window.ExpenseTrackerUsersApi) return;

  clearChangePasswordErrors();

  const currInput = document.getElementById("cp-current-password");
  const newInput = document.getElementById("cp-new-password");
  const confirmInput = document.getElementById("cp-confirm-password");
  const formErrorEl = document.getElementById("cp-form-error");
  const saveBtn = document.getElementById("cp-save-btn");
  const cancelBtn = document.getElementById("cp-cancel-btn");
  const closeBtn = document.getElementById("change-password-modal-close");

  const authHelper = window.ExpenseTrackerAuth;
  const validation = authHelper.validateChangePasswordInput({
    currentPassword: currInput?.value || "",
    newPassword: newInput?.value || "",
    confirmNewPassword: confirmInput?.value || ""
  });

  if (!validation.ok) {
    if (validation.errors.currentPassword) {
      setFieldError("cp-current-password", "cp-current-password-error", validation.errors.currentPassword);
    }
    if (validation.errors.newPassword) {
      setFieldError("cp-new-password", "cp-new-password-error", validation.errors.newPassword);
    }
    if (validation.errors.confirmNewPassword) {
      setFieldError("cp-confirm-password", "cp-confirm-password-error", validation.errors.confirmNewPassword);
    }
    return;
  }

  const authGen = authCheckGeneration;
  isPasswordChanging = true;
  setButtonLoadingState(saveBtn, true, "Changing...", "Change Password");
  if (cancelBtn) cancelBtn.disabled = true;
  if (closeBtn) closeBtn.disabled = true;

  try {
    await window.ExpenseTrackerUsersApi.changePassword({
      currentPassword: validation.value.currentPassword,
      newPassword: validation.value.newPassword
    });

    isPasswordChanging = false;
    closeChangePasswordModal({ force: true });
    completePasswordChangeSignOut(
      "Password changed successfully. Please sign in with your new password."
    );
  } catch (error) {
    isPasswordChanging = false;
    setButtonLoadingState(saveBtn, false, "Changing...", "Change Password");
    if (cancelBtn) cancelBtn.disabled = false;
    if (closeBtn) closeBtn.disabled = false;

    if (!currentUser || authGen !== authCheckGeneration) {
      return;
    }

    if (error?.status === 401) {
      closeChangePasswordModal({ force: true });
      handleFinancialUnauthorized();
      return;
    }

    if (error?.code === "CURRENT_PASSWORD_INCORRECT") {
      setFieldError("cp-current-password", "cp-current-password-error", error.message);
      return;
    }

    if (error?.code === "PASSWORD_UNCHANGED" || error?.code === "VALIDATION_ERROR") {
      setFieldError("cp-new-password", "cp-new-password-error", error.message);
      return;
    }

    if (error?.code === "PASSWORD_CHANGE_CONFLICT") {
      closeChangePasswordModal({ force: true });
      completePasswordChangeSignOut(
        "Your password was changed by another session. Please sign in again."
      );
      return;
    }

    if (error?.isNetworkError || error?.status === 500 || error?.status === 503) {
      // Reconcile session status without automatically retrying the mutation
      try {
        const user = await authHelper.fetchCurrentUser();
        if (!user) {
          closeChangePasswordModal({ force: true });
          completePasswordChangeSignOut(
            "Your password change could not be confirmed and your session ended. Please sign in again."
          );
          return;
        }
      } catch (reconcileError) {
        if (reconcileError?.status === 401) {
          closeChangePasswordModal({ force: true });
          completePasswordChangeSignOut(
            "Your password change could not be confirmed and your session ended. Please sign in again."
          );
          return;
        }
      }
      const msg = "Could not confirm whether your password was changed. Your current session is still active; you may try again.";
      if (formErrorEl) formErrorEl.textContent = msg;
      showToast(msg, "warning");
      return;
    }

    const msg = mapFinancialErrorMessage(error);
    if (formErrorEl) formErrorEl.textContent = msg;
    showToast(msg, "error");
  }
}

function bindSettingsEvents() {
  const retryBtn = document.getElementById("settings-retry-btn");
  if (retryBtn) {
    retryBtn.addEventListener("click", () => {
      if (currentUser) loadSettingsProfile();
    });
  }

  const editProfileBtn = document.getElementById("open-edit-profile-btn");
  if (editProfileBtn) {
    editProfileBtn.addEventListener("click", openEditProfileModal);
  }

  const editProfileClose = document.getElementById("edit-profile-modal-close");
  if (editProfileClose) {
    editProfileClose.addEventListener("click", closeEditProfileModal);
  }

  const editProfileCancel = document.getElementById("edit-profile-cancel-btn");
  if (editProfileCancel) {
    editProfileCancel.addEventListener("click", closeEditProfileModal);
  }

  const editProfileBackdrop = document.getElementById("edit-profile-modal");
  if (editProfileBackdrop) {
    editProfileBackdrop.addEventListener("click", (event) => {
      if (event.target === editProfileBackdrop && !isProfileSaving) {
        closeEditProfileModal();
      }
    });
  }

  const editProfileForm = document.getElementById("edit-profile-form");
  if (editProfileForm) {
    editProfileForm.addEventListener("submit", handleEditProfileSubmit);
  }

  const changePwBtn = document.getElementById("open-change-password-btn");
  if (changePwBtn) {
    changePwBtn.addEventListener("click", openChangePasswordModal);
  }

  const changePwClose = document.getElementById("change-password-modal-close");
  if (changePwClose) {
    changePwClose.addEventListener("click", () => closeChangePasswordModal());
  }

  const changePwCancel = document.getElementById("cp-cancel-btn");
  if (changePwCancel) {
    changePwCancel.addEventListener("click", () => closeChangePasswordModal());
  }

  const changePwBackdrop = document.getElementById("change-password-modal");
  if (changePwBackdrop) {
    changePwBackdrop.addEventListener("click", (event) => {
      if (event.target === changePwBackdrop && !isPasswordChanging) {
        closeChangePasswordModal();
      }
    });
  }

  const changePwForm = document.getElementById("change-password-form");
  if (changePwForm) {
    changePwForm.addEventListener("submit", handleChangePasswordSubmit);
  }

  if (typeof window !== "undefined" && window.ExpenseTrackerAuth) {
    window.ExpenseTrackerAuth.bindPasswordToggle("cp-current-toggle", "cp-current-password");
    window.ExpenseTrackerAuth.bindPasswordToggle("cp-new-toggle", "cp-new-password");
    window.ExpenseTrackerAuth.bindPasswordToggle("cp-confirm-toggle", "cp-confirm-password");
  }
}

/* =========================================================
   Phase 13: Authenticated Shell, Logout & Data Isolation
   ========================================================= */
let currentUser = null;
let isLoggingOut = false;
let authCheckGeneration = 0;
let lastRevalidationAt = 0;
let authBroadcastChannel = null;

function renderAuthenticatedUserCard(user) {
  const card = document.getElementById("sidebar-user-card");
  const avatarEl = document.getElementById("sidebar-user-avatar");
  const nameEl = document.getElementById("sidebar-user-name");
  const emailEl = document.getElementById("sidebar-user-email");

  if (!card || !avatarEl || !nameEl || !emailEl) return;

  if (!user) {
    card.hidden = true;
    avatarEl.textContent = "?";
    nameEl.textContent = "";
    emailEl.textContent = "";
    renderSettingsProfile();
    return;
  }

  const authHelper = window.ExpenseTrackerAuth;
  avatarEl.textContent = authHelper ? authHelper.getUserInitials(user.fullName) : "?";
  nameEl.textContent = user.fullName || "";
  emailEl.textContent = user.email || "";
  card.hidden = false;
  renderSettingsProfile();
}

function applyAuthenticatedFinancialPlaceholders() {
  // Phase 17: Enable all Dashboard, Transactions, Analytics, and Budgets controls
  document.querySelectorAll(".js-add-transaction-btn").forEach((btn) => {
    btn.disabled = false;
    btn.removeAttribute("aria-disabled");
    btn.removeAttribute("title");
  });

  ["open-budget-modal-btn", "empty-create-budget-btn", "open-filter-modal-btn", "open-period-modal-btn"].forEach(
    (id) => {
      const btn = document.getElementById(id);
      if (btn) {
        btn.disabled = false;
        btn.removeAttribute("aria-disabled");
        btn.removeAttribute("title");
      }
    }
  );

  const dashboardPlaceholder = document.querySelector("#dashboard-recent-empty .empty-state-text");
  if (dashboardPlaceholder) {
    dashboardPlaceholder.textContent =
      "You have not added any transactions yet. Click \"+ Add Transaction\" to record your first income or expense.";
  }

  const txEmptyText = document.querySelector("#transactions-empty-state .empty-state-text");
  if (txEmptyText) {
    txEmptyText.textContent = "Click \"+ Add Transaction\" to record your first income or expense.";
  }

  const budgetEmptyText = document.querySelector("#budgets-empty-state .empty-state-text");
  if (budgetEmptyText) {
    budgetEmptyText.textContent = "Create a category budget for the selected month to track your spending limits.";
  }

  const txNote = document.querySelector("#section-transactions .phase-note");
  if (txNote) {
    txNote.textContent =
      "Transactions are saved to your account in PostgreSQL and synced across refreshes and devices.";
  }
}

function openLogoutModal() {
  const modal = document.getElementById("logout-modal");
  const errorEl = document.getElementById("logout-modal-error");
  if (!modal) return;

  lastFocusedElement = document.activeElement;
  if (errorEl) errorEl.textContent = "";

  modal.hidden = false;
  setBackgroundInert(true);

  const cancelBtn = document.getElementById("logout-cancel-btn");
  if (cancelBtn) cancelBtn.focus();
}

function closeLogoutModal() {
  const modal = document.getElementById("logout-modal");
  if (!modal || modal.hidden || isLoggingOut) return;

  modal.hidden = true;
  setBackgroundInert(false);

  if (lastFocusedElement && typeof lastFocusedElement.focus === "function") {
    lastFocusedElement.focus();
    lastFocusedElement = null;
  }
}

function setLogoutLoading(loading) {
  isLoggingOut = loading;
  const confirmBtn = document.getElementById("logout-confirm-btn");
  const cancelBtn = document.getElementById("logout-cancel-btn");
  const closeBtn = document.getElementById("logout-modal-close");

  if (confirmBtn) {
    confirmBtn.disabled = loading;
    confirmBtn.textContent = loading ? "Logging out..." : "Log out";
  }
  if (cancelBtn) cancelBtn.disabled = loading;
  if (closeBtn) closeBtn.disabled = loading;
}

function clearAuthenticatedSessionState() {
  authCheckGeneration += 1;
  currentUser = null;
  if (searchDebounceTimer) {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = null;
  }
  if (settingsProfileAbortController) {
    try {
      settingsProfileAbortController.abort();
    } catch {
      // Ignore abort errors
    }
    settingsProfileAbortController = null;
  }
  settingsProfileLoading = false;
  settingsProfileError = null;
  isProfileSaving = false;
  isThemeSaving = false;
  isPasswordChanging = false;
  analyticsPeriodState = { ...DEFAULT_ANALYTICS_PERIOD };
  draftAnalyticsPeriodState = { ...DEFAULT_ANALYTICS_PERIOD };
  if (financialStore) {
    financialStore.clearAll(getDefaultBudgetMonth());
  }
  closeTransactionModal();
  closeDeleteModal();
  closeFilterModal();
  closeBudgetModal();
  closeDeleteBudgetModal();
  closeAnalyticsPeriodModal();
  closeEditProfileModal();
  closeChangePasswordModal({ force: true });
  destroyAllCharts();
  const dashBreakdown = document.getElementById("dashboard-category-breakdown");
  if (dashBreakdown) dashBreakdown.textContent = "";
  const analyticsBreakdown = document.getElementById("analytics-category-breakdown");
  if (analyticsBreakdown) analyticsBreakdown.textContent = "";
  renderTransactionHistory();
  renderBudgets();
  renderDashboard();
  renderAnalytics();
  renderAuthenticatedUserCard(null);
  if (window.ExpenseTrackerApi) {
    window.ExpenseTrackerApi.clearCsrfToken();
  }
}

async function confirmLogout() {
  if (isLoggingOut) return;

  const api = window.ExpenseTrackerApi;
  const auth = window.ExpenseTrackerAuth;
  const errorEl = document.getElementById("logout-modal-error");
  if (errorEl) errorEl.textContent = "";

  setLogoutLoading(true);
  try {
    await api.requestWithCsrf("/api/auth/logout", { method: "POST" });
    clearAuthenticatedSessionState();
    if (auth) {
      auth.broadcastLogout(authBroadcastChannel);
    }
    window.location.replace("/login");
  } catch (error) {
    if (error && error.status === 401) {
      clearAuthenticatedSessionState();
      window.location.replace("/login");
      return;
    }
    if (errorEl) {
      errorEl.textContent = auth
        ? auth.mapAuthErrorMessage(error)
        : "Unable to log out right now. Please try again.";
    }
    setLogoutLoading(false);
  }
}

function bindAuthEvents() {
  const logoutBtn = document.getElementById("logout-btn");
  if (logoutBtn) {
    logoutBtn.addEventListener("click", openLogoutModal);
  }

  const logoutCancel = document.getElementById("logout-cancel-btn");
  if (logoutCancel) {
    logoutCancel.addEventListener("click", closeLogoutModal);
  }

  const logoutClose = document.getElementById("logout-modal-close");
  if (logoutClose) {
    logoutClose.addEventListener("click", closeLogoutModal);
  }

  const logoutConfirm = document.getElementById("logout-confirm-btn");
  if (logoutConfirm) {
    logoutConfirm.addEventListener("click", confirmLogout);
  }

  const logoutBackdrop = document.getElementById("logout-modal");
  if (logoutBackdrop) {
    logoutBackdrop.addEventListener("click", (event) => {
      if (event.target === logoutBackdrop && !isLoggingOut) {
        closeLogoutModal();
      }
    });
  }

  const retryBtn = document.getElementById("auth-retry-btn");
  if (retryBtn) {
    retryBtn.addEventListener("click", verifyAndBootAuthenticatedApp);
  }
}

async function revalidateSessionOnResume() {
  if (!currentUser || !window.ExpenseTrackerAuth) return;
  const gen = ++authCheckGeneration;
  try {
    const user = await window.ExpenseTrackerAuth.fetchCurrentUser();
    if (gen !== authCheckGeneration) return;
    if (!user) {
      clearAuthenticatedSessionState();
      window.ExpenseTrackerAuth.setFlashMessage(
        "Your session has expired. Please sign in again.",
        "info"
      );
      window.location.replace("/login");
      return;
    }

    const startThemeGen = themeMutationGen;
    const previousTheme = currentUser.themePreference;
    const previousName = currentUser.fullName;
    currentUser = { ...currentUser, ...user };
    if (!isProfileSaving && user.fullName !== previousName) {
      renderAuthenticatedUserCard(currentUser);
    }
    if (
      !isThemeSaving &&
      startThemeGen === themeMutationGen &&
      user.themePreference &&
      user.themePreference !== previousTheme
    ) {
      themeMutationGen += 1;
      applyConfirmedTheme(user.themePreference, { updateCache: true, reRenderCharts: true });
    }
  } catch (error) {
    if (gen !== authCheckGeneration) return;
    if (error && error.status === 401) {
      clearAuthenticatedSessionState();
      window.ExpenseTrackerAuth.setFlashMessage(
        "Your session has expired. Please sign in again.",
        "info"
      );
      window.location.replace("/login");
    }
  }
}

async function verifyAndBootAuthenticatedApp() {
  const loadingScreen = document.getElementById("auth-loading-screen");
  const unavailableScreen = document.getElementById("auth-unavailable-screen");
  const unavailableMsg = document.getElementById("auth-unavailable-message");
  const appShell = document.getElementById("app-shell");

  if (loadingScreen) loadingScreen.hidden = false;
  if (unavailableScreen) unavailableScreen.hidden = true;
  if (appShell) appShell.hidden = true;

  const gen = ++authCheckGeneration;
  const auth = window.ExpenseTrackerAuth;
  const api = window.ExpenseTrackerApi;

  try {
    const user = await auth.fetchCurrentUser();
    if (gen !== authCheckGeneration) return;

    if (!user) {
      window.location.replace("/login");
      return;
    }

    currentUser = user;
    lastRevalidationAt = Date.now();
    if (financialStore) {
      financialStore.clearAll(getDefaultBudgetMonth());
    }
    selectedBudgetMonth = getDefaultBudgetMonth();
    applyConfirmedTheme(user.themePreference || "light", {
      updateCache: true,
      reRenderCharts: false
    });
    renderAuthenticatedUserCard(user);
    applyAuthenticatedFinancialPlaceholders();

    if (loadingScreen) loadingScreen.hidden = true;
    if (appShell) appShell.hidden = false;

    navigateTo("dashboard");
    renderTransactionHistory();
    renderDashboard();
    renderAnalytics();
    renderBudgets();

    // Refresh CSRF token for authenticated session
    if (api) {
      api.fetchCsrfToken().catch(() => {});
    }

    console.log("Personal Expense Tracker: Authenticated session initialized.");
  } catch (error) {
    if (gen !== authCheckGeneration) return;

    if (error && error.status === 401) {
      window.location.replace("/login");
      return;
    }

    if (loadingScreen) loadingScreen.hidden = true;
    if (unavailableScreen) unavailableScreen.hidden = false;
    if (unavailableMsg && auth) {
      unavailableMsg.textContent = auth.mapAuthErrorMessage(error);
    }
  }
}

function initApp() {
  if (typeof window !== "undefined" && window.ExpenseTrackerTheme) {
    window.ExpenseTrackerTheme.applyTheme(window.ExpenseTrackerTheme.getSavedTheme());
  } else {
    applyTheme(getSavedTheme());
  }

  // Phase 13: Do NOT load legacy LocalStorage transactions or budgets into authenticated accounts
  populateFilterCategoryOptions("all", "all");
  updateAdvancedFilterUI();
  bindEvents();
  bindAuthEvents();
  bindSettingsEvents();

  if (typeof window !== "undefined" && window.ExpenseTrackerAuth) {
    authBroadcastChannel = window.ExpenseTrackerAuth.createAuthBroadcastChannel(
      () => {
        clearAuthenticatedSessionState();
        window.location.replace("/login");
      },
      (themePreference, eventUserId) => {
        if (currentUser && !isThemeSaving && eventUserId && currentUser.id === eventUserId) {
          themeMutationGen += 1;
          currentUser = { ...currentUser, themePreference };
          applyConfirmedTheme(themePreference, { updateCache: true, reRenderCharts: true });
        }
      }
    );

    window.addEventListener("pageshow", (event) => {
      if (event.persisted || currentUser) {
        revalidateSessionOnResume();
      }
    });

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && currentUser) {
        const now = Date.now();
        if (now - lastRevalidationAt > 30000) {
          lastRevalidationAt = now;
          revalidateSessionOnResume();
        }
      }
    });

    verifyAndBootAuthenticatedApp();
  }
}

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", initApp);
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    calculateDashboardTotals,
    formatBalance,
    getCategoriesForFilterType,
    validateDateRange,
    filterTransactions,
    sortTransactions,
    getFilteredAndSortedTransactions,
    getActiveAdvancedFilterCount,
    resolveAnalyticsPeriodRange,
    filterTransactionsByPeriod,
    aggregateExpensesByCategory,
    aggregateMonthlyTotals,
    aggregateSpendingTrend,
    aggregateExpensesByPaymentMethod,
    calculateAnalyticsInsights,
    isValidBudgetMonth,
    isValidStoredBudget,
    calculateBudgetMetrics,
    calculateBudgetMonthSummary,
    evaluateBudgetWarningTransition,
    validateBudgetInput,
    budgets
  };
}
