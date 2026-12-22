import { MAX_AMOUNT_PAISE } from "../config/transactions.js";

const DECIMAL_RUPEES_REGEX = /^\d+(?:\.\d{1,2})?$/;

/**
 * Convert a decimal rupee string (e.g. "250.50", "100", "0.01") into exact integer paise (BigInt).
 * Rejects floating-point inputs, signs, currency symbols, commas, scientific notation, and >2 decimals.
 */
export function parseRupeesToPaise(rawAmount) {
  if (typeof rawAmount !== "string") {
    return { ok: false, error: "Amount must be a decimal string." };
  }

  const trimmed = rawAmount.trim();
  if (!trimmed || trimmed !== rawAmount) {
    return { ok: false, error: "Amount must not be empty or contain surrounding whitespace." };
  }

  if (!DECIMAL_RUPEES_REGEX.test(trimmed)) {
    return {
      ok: false,
      error: "Amount must be a positive decimal number with at most two decimal places."
    };
  }

  const [wholePart, fracPart = ""] = trimmed.split(".");
  const paise = BigInt(wholePart) * 100n + BigInt(fracPart.padEnd(2, "0"));

  if (paise <= 0n) {
    return { ok: false, error: "Amount must be greater than zero." };
  }

  if (paise > MAX_AMOUNT_PAISE) {
    return { ok: false, error: "Amount exceeds the maximum supported limit." };
  }

  return { ok: true, paise };
}

/**
 * Format integer paise (BigInt) into a decimal rupee string with exactly two decimal places.
 */
export function formatPaiseToRupees(paiseValue) {
  const paise = typeof paiseValue === "bigint" ? paiseValue : BigInt(paiseValue || 0);
  const sign = paise < 0n ? "-" : "";
  const abs = paise < 0n ? -paise : paise;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${sign}${whole}.${frac}`;
}
