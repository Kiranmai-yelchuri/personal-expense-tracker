export const TRANSACTION_TYPES = Object.freeze(["income", "expense"]);

export const CATEGORIES_BY_TYPE = Object.freeze({
  income: Object.freeze(["Salary", "Pocket Money", "Freelance", "Gift", "Other"]),
  expense: Object.freeze([
    "Food",
    "Travel",
    "Shopping",
    "Education",
    "Entertainment",
    "Health",
    "Bills",
    "Other"
  ])
});

export const ALL_CATEGORIES = Object.freeze(
  Array.from(new Set([...CATEGORIES_BY_TYPE.income, ...CATEGORIES_BY_TYPE.expense]))
);

export const PAYMENT_METHODS = Object.freeze([
  "Not specified",
  "Cash",
  "UPI",
  "Debit Card",
  "Credit Card",
  "Bank Transfer",
  "Other"
]);

export const STORED_PAYMENT_METHODS = Object.freeze([
  "Cash",
  "UPI",
  "Debit Card",
  "Credit Card",
  "Bank Transfer",
  "Other"
]);

export const SORT_OPTIONS = Object.freeze([
  "date_desc",
  "date_asc",
  "amount_desc",
  "amount_asc"
]);

export const PAGE_SIZE = 10;
export const MAX_PAGE = 10000;
export const MAX_TITLE_LENGTH = 100;
export const MAX_NOTES_LENGTH = 300;
export const MAX_SEARCH_LENGTH = 100;
export const MAX_AMOUNT_PAISE = 999999999999999n; // 9,999,999,999,999.99 INR (within BIGINT)
export const DEFAULT_BUSINESS_TIMEZONE = "Asia/Kolkata";
