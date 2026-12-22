import { z } from "zod";
import { ANALYTICS_PERIOD_TYPES } from "../utils/analytics-periods.js";
import { isValidDateString } from "../utils/dates.js";
import { MIN_BUDGET_YEAR, MAX_BUDGET_YEAR } from "../config/budgets.js";

function isWithinSupportedYears(dateStr) {
  const yr = Number(dateStr.slice(0, 4));
  return yr >= MIN_BUDGET_YEAR && yr <= MAX_BUDGET_YEAR;
}

export const analyticsQuerySchema = z
  .strictObject({
    period: z
      .enum(ANALYTICS_PERIOD_TYPES, {
        error: "Unsupported analytics period."
      })
      .optional(),
    from: z.string().optional(),
    to: z.string().optional()
  })
  .superRefine((query, ctx) => {
    const period = query.period || "current_month";
    const hasFrom = query.from !== undefined && query.from !== "";
    const hasTo = query.to !== undefined && query.to !== "";

    if (period !== "custom" && (hasFrom || hasTo)) {
      ctx.addIssue({
        code: "custom",
        path: ["period"],
        message: "Date range parameters 'from' and 'to' are only allowed when period is 'custom'."
      });
      return;
    }

    if (period === "custom") {
      if (!hasFrom || !hasTo) {
        ctx.addIssue({
          code: "custom",
          path: ["from"],
          message: "Both 'from' and 'to' dates are required for custom analytics periods."
        });
        return;
      }

      if (!isValidDateString(query.from) || !isWithinSupportedYears(query.from)) {
        ctx.addIssue({
          code: "custom",
          path: ["from"],
          message: `'from' must be a valid YYYY-MM-DD date between ${MIN_BUDGET_YEAR} and ${MAX_BUDGET_YEAR}.`
        });
      }

      if (!isValidDateString(query.to) || !isWithinSupportedYears(query.to)) {
        ctx.addIssue({
          code: "custom",
          path: ["to"],
          message: `'to' must be a valid YYYY-MM-DD date between ${MIN_BUDGET_YEAR} and ${MAX_BUDGET_YEAR}.`
        });
      }

      if (
        isValidDateString(query.from) &&
        isValidDateString(query.to) &&
        query.from > query.to
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["from"],
          message: "'from' date cannot be later than 'to' date."
        });
      }
    }
  })
  .transform((query) => ({
    period: query.period || "current_month",
    from: query.from || null,
    to: query.to || null
  }));
