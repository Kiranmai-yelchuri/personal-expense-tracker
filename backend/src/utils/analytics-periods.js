import {
  getTodayInTimezone,
  getCurrentMonthInTimezone,
  parseDateOnlyToUtcMidnight,
  formatDateOnly
} from "./dates.js";
import { DEFAULT_BUSINESS_TIMEZONE } from "../config/transactions.js";

export const ANALYTICS_PERIOD_TYPES = Object.freeze([
  "current_month",
  "last_month",
  "last_3_months",
  "last_6_months",
  "current_year",
  "all_time",
  "custom"
]);

function pad2(n) {
  return String(n).padStart(2, "0");
}

function getMonthDaysCount(year, month1To12) {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

export function addMonthsToYearMonth(yearMonthStr, deltaMonths) {
  const [yStr, mStr] = yearMonthStr.split("-");
  const totalMonths = Number(yStr) * 12 + (Number(mStr) - 1) + deltaMonths;
  const year = Math.floor(totalMonths / 12);
  const month = (totalMonths % 12 + 12) % 12 + 1;
  return `${String(year).padStart(4, "0")}-${pad2(month)}`;
}

export function getMonthStartAndEndDates(yearMonthStr) {
  const [yStr, mStr] = yearMonthStr.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const lastDay = getMonthDaysCount(year, month);
  return {
    from: `${yearMonthStr}-01`,
    to: `${yearMonthStr}-${pad2(lastDay)}`
  };
}

export function addDaysToDateString(dateStr, deltaDays) {
  const dt = parseDateOnlyToUtcMidnight(dateStr);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return formatDateOnly(dt);
}

export function getDayDifferenceInclusive(fromStr, toStr) {
  const start = parseDateOnlyToUtcMidnight(fromStr);
  const end = parseDateOnlyToUtcMidnight(toStr);
  return Math.floor((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000)) + 1;
}

export function enumerateMonthsBetween(fromDateStr, toDateStr) {
  const startMonth = fromDateStr.slice(0, 7);
  const endMonth = toDateStr.slice(0, 7);
  const months = [];
  let cursor = startMonth;
  while (cursor <= endMonth) {
    months.push(cursor);
    cursor = addMonthsToYearMonth(cursor, 1);
  }
  return months;
}

export function enumerateDaysBetween(fromDateStr, toDateStr) {
  const days = [];
  let cursor = fromDateStr;
  while (cursor <= toDateStr) {
    days.push(cursor);
    cursor = addDaysToDateString(cursor, 1);
  }
  return days;
}

export function resolveAnalyticsPeriod(
  { period = "current_month", from = null, to = null } = {},
  businessTimezone = DEFAULT_BUSINESS_TIMEZONE,
  now = new Date()
) {
  const currentMonth = getCurrentMonthInTimezone(businessTimezone, now);
  const today = getTodayInTimezone(businessTimezone, now);
  const currentYear = Number(today.slice(0, 4));

  if (period === "current_month") {
    const bounds = getMonthStartAndEndDates(currentMonth);
    return {
      type: "current_month",
      from: bounds.from,
      to: bounds.to,
      exclusiveEnd: addDaysToDateString(bounds.to, 1),
      timezone: businessTimezone
    };
  }

  if (period === "last_month") {
    const prevMonth = addMonthsToYearMonth(currentMonth, -1);
    const bounds = getMonthStartAndEndDates(prevMonth);
    return {
      type: "last_month",
      from: bounds.from,
      to: bounds.to,
      exclusiveEnd: addDaysToDateString(bounds.to, 1),
      timezone: businessTimezone
    };
  }

  if (period === "last_3_months") {
    const startMonth = addMonthsToYearMonth(currentMonth, -2);
    const startBounds = getMonthStartAndEndDates(startMonth);
    const endBounds = getMonthStartAndEndDates(currentMonth);
    return {
      type: "last_3_months",
      from: startBounds.from,
      to: endBounds.to,
      exclusiveEnd: addDaysToDateString(endBounds.to, 1),
      timezone: businessTimezone
    };
  }

  if (period === "last_6_months") {
    const startMonth = addMonthsToYearMonth(currentMonth, -5);
    const startBounds = getMonthStartAndEndDates(startMonth);
    const endBounds = getMonthStartAndEndDates(currentMonth);
    return {
      type: "last_6_months",
      from: startBounds.from,
      to: endBounds.to,
      exclusiveEnd: addDaysToDateString(endBounds.to, 1),
      timezone: businessTimezone
    };
  }

  if (period === "current_year") {
    const fromDate = `${currentYear}-01-01`;
    const toDate = `${currentYear}-12-31`;
    return {
      type: "current_year",
      from: fromDate,
      to: toDate,
      exclusiveEnd: addDaysToDateString(toDate, 1),
      timezone: businessTimezone
    };
  }

  if (period === "custom") {
    return {
      type: "custom",
      from,
      to,
      exclusiveEnd: addDaysToDateString(to, 1),
      timezone: businessTimezone
    };
  }

  return {
    type: "all_time",
    from: null,
    to: null,
    exclusiveEnd: null,
    timezone: businessTimezone
  };
}
