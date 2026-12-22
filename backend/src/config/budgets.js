import { CATEGORIES_BY_TYPE } from "./transactions.js";

export const BUDGET_CATEGORIES = CATEGORIES_BY_TYPE.expense;

export const MIN_BUDGET_YEAR = 1970;
export const MAX_BUDGET_YEAR = 2100;

export const BUDGET_STATUSES = Object.freeze({
  WITHIN: "within",
  APPROACHING: "approaching",
  EXHAUSTED: "exhausted",
  OVER: "over"
});
