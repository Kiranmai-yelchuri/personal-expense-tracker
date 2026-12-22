import { DEFAULT_BUSINESS_TIMEZONE } from "../config/transactions.js";

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validate a strict YYYY-MM-DD calendar date (including leap-year rules).
 */
export function isValidDateString(dateStr) {
  if (typeof dateStr !== "string" || !DATE_ONLY_REGEX.test(dateStr)) {
    return false;
  }
  const [year, month, day] = dateStr.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

/**
 * Return today's YYYY-MM-DD calendar date in the configured business timezone.
 */
export function getTodayInTimezone(
  timezone = DEFAULT_BUSINESS_TIMEZONE,
  referenceDate = new Date()
) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(referenceDate);
}

export function isFutureBusinessDate(
  dateStr,
  timezone = DEFAULT_BUSINESS_TIMEZONE,
  referenceDate = new Date()
) {
  return dateStr > getTodayInTimezone(timezone, referenceDate);
}

export function parseDateOnlyToUtcMidnight(dateStr) {
  return new Date(`${dateStr}T00:00:00.000Z`);
}

export function formatDateOnly(dateValue) {
  if (dateValue instanceof Date) {
    return dateValue.toISOString().slice(0, 10);
  }
  if (typeof dateValue === "string" && DATE_ONLY_REGEX.test(dateValue)) {
    return dateValue;
  }
  return "";
}

const MONTH_ONLY_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isValidBudgetMonthString(monthStr, minYear = 1970, maxYear = 2100) {
  if (typeof monthStr !== "string" || !MONTH_ONLY_REGEX.test(monthStr)) {
    return false;
  }
  const year = Number(monthStr.slice(0, 4));
  return Number.isSafeInteger(year) && year >= minYear && year <= maxYear;
}

export function getCurrentMonthInTimezone(
  timezone = DEFAULT_BUSINESS_TIMEZONE,
  referenceDate = new Date()
) {
  return getTodayInTimezone(timezone, referenceDate).slice(0, 7);
}

export function parseMonthToUtcStart(monthStr) {
  return new Date(`${monthStr}-01T00:00:00.000Z`);
}

export function getNextMonthUtcStart(monthStr) {
  const [yearStr, monthNumStr] = monthStr.split("-");
  let year = Number(yearStr);
  let month = Number(monthNumStr) + 1;
  if (month > 12) {
    month = 1;
    year += 1;
  }
  return new Date(`${year}-${String(month).padStart(2, "0")}-01T00:00:00.000Z`);
}

export function formatMonthOnly(dateValue) {
  return formatDateOnly(dateValue).slice(0, 7);
}
