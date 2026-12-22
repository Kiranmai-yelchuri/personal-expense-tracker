import { z } from "zod";
import {
  TRANSACTION_TYPES,
  CATEGORIES_BY_TYPE,
  ALL_CATEGORIES,
  PAYMENT_METHODS,
  SORT_OPTIONS,
  MAX_PAGE,
  MAX_TITLE_LENGTH,
  MAX_NOTES_LENGTH,
  MAX_SEARCH_LENGTH,
  DEFAULT_BUSINESS_TIMEZONE
} from "../config/transactions.js";
import { parseRupeesToPaise } from "../utils/money.js";
import { isValidDateString, isFutureBusinessDate } from "../utils/dates.js";

export const uuidParamSchema = z.strictObject({
  id: z.string().uuid("Invalid transaction ID format.")
});

function normalizePaymentMethod(value) {
  if (value === undefined) return undefined;
  if (value === null || value === "" || value === "Not specified") return null;
  return value;
}

function normalizeNotes(value) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

export function buildCreateTransactionSchema(businessTimezone = DEFAULT_BUSINESS_TIMEZONE) {
  return z
    .strictObject({
      type: z.enum(TRANSACTION_TYPES, {
        error: "Transaction type must be 'income' or 'expense'."
      }),
      title: z
        .string({ error: "Transaction title is required." })
        .trim()
        .min(1, "Transaction title is required.")
        .max(MAX_TITLE_LENGTH, `Transaction title must be at most ${MAX_TITLE_LENGTH} characters.`),
      amount: z.string({ error: "Amount must be a decimal string." }),
      category: z.string({ error: "Category is required." }).min(1, "Category is required."),
      date: z.string({ error: "Transaction date is required." }),
      paymentMethod: z
        .union([z.enum(PAYMENT_METHODS), z.null()])
        .optional(),
      notes: z
        .union([
          z.string().max(MAX_NOTES_LENGTH, `Notes must be at most ${MAX_NOTES_LENGTH} characters.`),
          z.null()
        ])
        .optional()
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

      const validCategories = CATEGORIES_BY_TYPE[data.type] || [];
      if (!validCategories.includes(data.category)) {
        ctx.addIssue({
          code: "custom",
          path: ["category"],
          message: `Category "${data.category}" is not valid for ${data.type} transactions.`
        });
      }

      if (!isValidDateString(data.date)) {
        ctx.addIssue({
          code: "custom",
          path: ["date"],
          message: "Transaction date must be a valid calendar date in YYYY-MM-DD format."
        });
      } else if (isFutureBusinessDate(data.date, businessTimezone)) {
        ctx.addIssue({
          code: "custom",
          path: ["date"],
          message: "Future transaction dates are not allowed."
        });
      }
    })
    .transform((data) => {
      const { paise } = parseRupeesToPaise(data.amount);
      return {
        type: data.type,
        title: data.title,
        amountPaise: paise,
        category: data.category,
        date: data.date,
        paymentMethod: normalizePaymentMethod(data.paymentMethod) ?? null,
        notes: normalizeNotes(data.notes) ?? null
      };
    });
}

export function buildUpdateTransactionSchema(businessTimezone = DEFAULT_BUSINESS_TIMEZONE) {
  return z
    .strictObject({
      type: z
        .enum(TRANSACTION_TYPES, {
          error: "Transaction type must be 'income' or 'expense'."
        })
        .optional(),
      title: z
        .string({ error: "Transaction title must be a string." })
        .trim()
        .min(1, "Transaction title cannot be empty.")
        .max(MAX_TITLE_LENGTH, `Transaction title must be at most ${MAX_TITLE_LENGTH} characters.`)
        .optional(),
      amount: z.string({ error: "Amount must be a decimal string." }).optional(),
      category: z.string().min(1, "Category cannot be empty.").optional(),
      date: z.string().optional(),
      paymentMethod: z.union([z.enum(PAYMENT_METHODS), z.null()]).optional(),
      notes: z
        .union([
          z.string().max(MAX_NOTES_LENGTH, `Notes must be at most ${MAX_NOTES_LENGTH} characters.`),
          z.null()
        ])
        .optional()
    })
    .superRefine((data, ctx) => {
      if (Object.keys(data).length === 0) {
        ctx.addIssue({
          code: "custom",
          message: "At least one updatable field must be provided."
        });
        return;
      }

      if (data.amount !== undefined) {
        const amountCheck = parseRupeesToPaise(data.amount);
        if (!amountCheck.ok) {
          ctx.addIssue({
            code: "custom",
            path: ["amount"],
            message: amountCheck.error
          });
        }
      }

      if (data.category !== undefined && !ALL_CATEGORIES.includes(data.category)) {
        ctx.addIssue({
          code: "custom",
          path: ["category"],
          message: `Category "${data.category}" is not supported.`
        });
      }

      if (data.date !== undefined) {
        if (!isValidDateString(data.date)) {
          ctx.addIssue({
            code: "custom",
            path: ["date"],
            message: "Transaction date must be a valid calendar date in YYYY-MM-DD format."
          });
        } else if (isFutureBusinessDate(data.date, businessTimezone)) {
          ctx.addIssue({
            code: "custom",
            path: ["date"],
            message: "Future transaction dates are not allowed."
          });
        }
      }
    })
    .transform((data) => {
      const patch = {};
      if (data.type !== undefined) patch.type = data.type;
      if (data.title !== undefined) patch.title = data.title;
      if (data.amount !== undefined) patch.amountPaise = parseRupeesToPaise(data.amount).paise;
      if (data.category !== undefined) patch.category = data.category;
      if (data.date !== undefined) patch.date = data.date;
      if ("paymentMethod" in data) patch.paymentMethod = normalizePaymentMethod(data.paymentMethod);
      if ("notes" in data) patch.notes = normalizeNotes(data.notes);
      return patch;
    });
}

export const listTransactionsQuerySchema = z
  .strictObject({
    page: z.string().optional(),
    search: z
      .string()
      .trim()
      .max(MAX_SEARCH_LENGTH, `Search query must be at most ${MAX_SEARCH_LENGTH} characters.`)
      .optional(),
    type: z.enum(TRANSACTION_TYPES, { error: "Invalid transaction type filter." }).optional(),
    category: z.string().optional(),
    paymentMethod: z
      .enum(PAYMENT_METHODS, { error: "Invalid payment method filter." })
      .optional(),
    from: z.string().optional(),
    to: z.string().optional(),
    sort: z.enum(SORT_OPTIONS, { error: "Invalid sort option." }).optional()
  })
  .superRefine((query, ctx) => {
    if (query.page !== undefined) {
      if (!/^\d+$/.test(query.page)) {
        ctx.addIssue({
          code: "custom",
          path: ["page"],
          message: "Page must be a positive integer."
        });
      } else {
        const pageNum = Number(query.page);
        if (!Number.isSafeInteger(pageNum) || pageNum < 1 || pageNum > MAX_PAGE) {
          ctx.addIssue({
            code: "custom",
            path: ["page"],
            message: `Page must be an integer between 1 and ${MAX_PAGE}.`
          });
        }
      }
    }

    if (query.category !== undefined) {
      if (query.type) {
        const allowed = CATEGORIES_BY_TYPE[query.type] || [];
        if (!allowed.includes(query.category)) {
          ctx.addIssue({
            code: "custom",
            path: ["category"],
            message: `Category "${query.category}" is not valid for ${query.type} transactions.`
          });
        }
      } else if (!ALL_CATEGORIES.includes(query.category)) {
        ctx.addIssue({
          code: "custom",
          path: ["category"],
          message: `Category "${query.category}" is not supported.`
        });
      }
    }

    if (query.from !== undefined && !isValidDateString(query.from)) {
      ctx.addIssue({
        code: "custom",
        path: ["from"],
        message: "From date must be a valid YYYY-MM-DD calendar date."
      });
    }

    if (query.to !== undefined && !isValidDateString(query.to)) {
      ctx.addIssue({
        code: "custom",
        path: ["to"],
        message: "To date must be a valid YYYY-MM-DD calendar date."
      });
    }

    if (
      query.from !== undefined &&
      query.to !== undefined &&
      isValidDateString(query.from) &&
      isValidDateString(query.to) &&
      query.from > query.to
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["from"],
        message: "From date cannot be later than To date."
      });
    }
  })
  .transform((query) => ({
    page: query.page ? Number(query.page) : 1,
    search: query.search && query.search.length > 0 ? query.search : undefined,
    type: query.type,
    category: query.category,
    paymentMethod: query.paymentMethod,
    from: query.from,
    to: query.to,
    sort: query.sort || "date_desc"
  }));
