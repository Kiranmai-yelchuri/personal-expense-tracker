// Exact Decimal-String & BigInt Paise Monetary Utilities (No Floating-Point Math)
(function initMoneyModule(globalObj) {
  const MAX_AMOUNT_PAISE = 999999999999999n; // 9,999,999,999,999.99 INR
  const UNSIGNED_DECIMAL_REGEX = /^\d+(?:\.\d{1,2})?$/;
  const SIGNED_DECIMAL_REGEX = /^-?\d+(?:\.\d{1,2})?$/;

  function parseRupeesToPaise(rawAmount) {
    if (typeof rawAmount !== "string") {
      return { ok: false, error: "Amount must be a decimal string." };
    }

    const trimmed = rawAmount.trim();
    if (!trimmed) {
      return { ok: false, error: "Please enter an amount." };
    }

    if (!UNSIGNED_DECIMAL_REGEX.test(trimmed)) {
      return {
        ok: false,
        error: "Amount must be a positive number with at most two decimal places."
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

    return {
      ok: true,
      paise,
      normalized: formatPaiseToRupees(paise)
    };
  }

  function parseSignedRupeesToPaise(rawAmount) {
    if (typeof rawAmount !== "string") {
      return 0n;
    }
    const trimmed = rawAmount.trim();
    if (!SIGNED_DECIMAL_REGEX.test(trimmed)) {
      return 0n;
    }
    const isNegative = trimmed.startsWith("-");
    const unsigned = isNegative ? trimmed.slice(1) : trimmed;
    const [wholePart, fracPart = ""] = unsigned.split(".");
    const paise = BigInt(wholePart) * 100n + BigInt(fracPart.padEnd(2, "0"));
    return isNegative ? -paise : paise;
  }

  function formatPaiseToRupees(paiseValue) {
    const paise = typeof paiseValue === "bigint" ? paiseValue : BigInt(paiseValue || 0);
    const sign = paise < 0n ? "-" : "";
    const abs = paise < 0n ? -paise : paise;
    const whole = abs / 100n;
    const frac = (abs % 100n).toString().padStart(2, "0");
    return `${sign}${whole}.${frac}`;
  }

  function formatIndianIntegerDigits(digits) {
    if (digits.length <= 3) return digits;
    const lastThree = digits.slice(-3);
    const rest = digits.slice(0, -3);
    const groupedRest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",");
    return `${groupedRest},${lastThree}`;
  }

  function formatRupeeStringINR(rawAmount) {
    const str = typeof rawAmount === "string" ? rawAmount.trim() : "0.00";
    if (!SIGNED_DECIMAL_REGEX.test(str)) {
      return "₹0.00";
    }
    const isNegative = str.startsWith("-");
    const unsigned = isNegative ? str.slice(1) : str;
    const [wholeRaw, fracRaw = ""] = unsigned.split(".");
    const wholeNormalized = wholeRaw.replace(/^0+(?=\d)/, "") || "0";
    const frac = fracRaw.padEnd(2, "0").slice(0, 2);
    const formatted = `${formatIndianIntegerDigits(wholeNormalized)}.${frac}`;
    return isNegative ? `-₹${formatted}` : `₹${formatted}`;
  }

  function clampVisualProgressPercent(usagePercentageStr) {
    if (typeof usagePercentageStr !== "string") return 0;
    const trimmed = usagePercentageStr.trim();
    if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) return 0;
    const [wholePart, fracPart = ""] = trimmed.split(".");
    const hundredths = BigInt(wholePart) * 100n + BigInt(fracPart.padEnd(2, "0"));
    if (hundredths <= 0n) return 0;
    if (hundredths >= 10000n) return 100;
    return Number(hundredths) / 100;
  }

  const exported = {
    MAX_AMOUNT_PAISE,
    parseRupeesToPaise,
    parseSignedRupeesToPaise,
    formatPaiseToRupees,
    formatRupeeStringINR,
    clampVisualProgressPercent
  };

  globalObj.ExpenseTrackerMoney = exported;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
})(typeof window !== "undefined" ? window : globalThis);
