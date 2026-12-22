import { z } from "zod";
import {
  BUDGET_CATEGORIES,
  MIN_BUDGET_YEAR,
  MAX_BUDGET_YEAR
} from "../config/budgets.js";
import { DEFAULT_BUSINESS_TIMEZONE } from "../config/transactions.js";
import { parseRupeesToPaise } from "../utils/money.js";
import {
  isValidBudgetMonthString,
  getCurrentMonthInTimezone
} from "../utils/dates.js";

export const budgetUuidParamSchema = z.strictObject({
  id: z.string().uuid("Invalid budget ID format.")
});

export const createBudgetSchema = z
  .strictObject({
    category: z.enum(BUDGET_CATEGORIES, {
      error: "Category must be a valid expense category."
    }),
    month: z.string({ error: "Budget month is required." }),
    amount: z.string({ error: "Amount must be a decimal string." })
  })
  .superRefine((data, ctx) => {
    if (!isValidBudgetMonthString(data.month, MIN_BUDGET_YEAR, MAX_BUDGET_YEAR)) {
      ctx.addIssue({
        code: "custom",
        path: ["month"],
        message: `Month must be a valid calendar month (YYYY-MM) between ${MIN_BUDGET_YEAR} and ${MAX_BUDGET_YEAR}.`
      });
    }

    const amountCheck = parseRupeesToPaise(data.amount);
    if (!amountCheck.ok) {
      ctx.addIssue({
        code: "custom",
        path: ["amount"],
        message: amountCheck.error
      });
    }
  })
  .transform((data) => ({
    category: data.category,
    month: data.month,
    amountPaise: parseRupeesToPaise(data.amount).paise
  }));

export const updateBudgetSchema = z
  .strictObject({
    amount: z.string({ error: "Amount must be a decimal string." })
  })
  .superRefine((data, ctx) => {
    const amountCheck = parseRupeesToPaise(data.amount);
    if (!amountCheck.ok) {
      ctx.addIssue({
        code: "custom",
        path: ["amount"],
        message: amountCheck.error
      });
    }
  })
  .transform((data) => ({
    amountPaise: parseRupeesToPaise(data.amount).paise
  }));

export function buildListBudgetsQuerySchema(businessTimezone = DEFAULT_BUSINESS_TIMEZONE) {
  return z
    .strictObject({
      month: z.string().optional()
    })
    .superRefine((query, ctx) => {
      if (
        query.month !== undefined &&
        !isValidBudgetMonthString(query.month, MIN_BUDGET_YEAR, MAX_BUDGET_YEAR)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["month"],
          message: `Month must be a valid calendar month (YYYY-MM) between ${MIN_BUDGET_YEAR} and ${MAX_BUDGET_YEAR}.`
        });
      }
    })
    .transform((query) => ({
      month: query.month || getCurrentMonthInTimezone(businessTimezone)
    }));
}
