const SUPPORTED_EMAIL_PROVIDERS = new Set(["smtp", "brevo"]);

function parsePort(rawValue, fallback) {
  if (rawValue === undefined || String(rawValue).trim() === "") {
    return fallback;
  }
  const str = String(rawValue).trim();
  if (!/^\d+$/.test(str)) {
    throw new Error(`Invalid SMTP_PORT "${str}": must be an integer between 1 and 65535.`);
  }
  const port = Number(str);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid SMTP_PORT "${str}": must be between 1 and 65535.`);
  }
  return port;
}

function parseBoolean(rawValue, fallback, name) {
  if (rawValue === undefined || String(rawValue).trim() === "") {
    return fallback;
  }
  const str = String(rawValue).trim().toLowerCase();
  if (str !== "true" && str !== "false") {
    throw new Error(`Invalid ${name} "${str}": must be "true" or "false".`);
  }
  return str === "true";
}

function isValidEmailAddress(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function validateEmailConfig(sourceEnv = process.env) {
  const nodeEnv = (sourceEnv.NODE_ENV || "development").trim();
  const defaultProvider = nodeEnv === "production" ? "brevo" : "smtp";
  const emailProvider = (sourceEnv.EMAIL_PROVIDER || defaultProvider).trim().toLowerCase();

  if (!SUPPORTED_EMAIL_PROVIDERS.has(emailProvider)) {
    throw new Error(
      `Invalid EMAIL_PROVIDER "${emailProvider}". Expected one of: smtp, brevo.`
    );
  }

  if (nodeEnv === "production" && emailProvider !== "brevo") {
    throw new Error(
      'Invalid EMAIL_PROVIDER: production deployment requires EMAIL_PROVIDER="brevo".'
    );
  }

  if (emailProvider === "brevo") {
    const brevoApiKey = sourceEnv.BREVO_API_KEY ? String(sourceEnv.BREVO_API_KEY).trim() : "";
    const brevoFromName = (sourceEnv.BREVO_FROM_NAME || "Personal Expense Tracker").trim();
    const brevoFromEmail = (sourceEnv.BREVO_FROM_EMAIL || "").trim().toLowerCase();
    const brevoApiUrl = (
      sourceEnv.BREVO_API_URL || "https://api.brevo.com/v3/smtp/email"
    ).trim();

    if (!brevoApiKey) {
      throw new Error("Invalid BREVO_API_KEY: required when EMAIL_PROVIDER=brevo.");
    }
    if (!brevoFromName) {
      throw new Error("Invalid BREVO_FROM_NAME: cannot be empty.");
    }
    if (!brevoFromEmail || !isValidEmailAddress(brevoFromEmail)) {
      throw new Error("Invalid BREVO_FROM_EMAIL: must be a valid sender email address.");
    }

    let parsedApiUrl;
    try {
      parsedApiUrl = new URL(brevoApiUrl);
    } catch {
      throw new Error("Invalid BREVO_API_URL: must be a valid URL.");
    }
    if (nodeEnv === "production" && parsedApiUrl.protocol !== "https:") {
      throw new Error("Invalid BREVO_API_URL: production requires HTTPS.");
    }

    return {
      nodeEnv,
      emailProvider,
      brevoApiKey,
      brevoFromName,
      brevoFromEmail,
      brevoApiUrl: parsedApiUrl.toString(),
      requestTimeoutMs: 10000
    };
  }

  const smtpHost = sourceEnv.SMTP_HOST ? String(sourceEnv.SMTP_HOST).trim() : "";
  const smtpPort = parsePort(sourceEnv.SMTP_PORT, 1025);
  const smtpSecure = parseBoolean(
    sourceEnv.SMTP_SECURE,
    nodeEnv === "production",
    "SMTP_SECURE"
  );
  const smtpUser = sourceEnv.SMTP_USER ? String(sourceEnv.SMTP_USER).trim() : "";
  const smtpPass = sourceEnv.SMTP_PASS ? String(sourceEnv.SMTP_PASS) : "";
  const smtpFromName = (sourceEnv.SMTP_FROM_NAME || "Personal Expense Tracker").trim();
  const smtpFromEmail = (
    sourceEnv.SMTP_FROM_EMAIL || "no-reply@expense-tracker.local"
  )
    .trim()
    .toLowerCase();

  if (!smtpFromName) {
    throw new Error("Invalid SMTP_FROM_NAME: cannot be empty.");
  }
  if (!isValidEmailAddress(smtpFromEmail)) {
    throw new Error("Invalid SMTP_FROM_EMAIL: must be a valid email address.");
  }

  return {
    nodeEnv,
    emailProvider,
    smtpHost,
    smtpPort,
    smtpSecure,
    smtpUser,
    smtpPass,
    smtpFromName,
    smtpFromEmail,
    connectionTimeoutMs: 5000,
    greetingTimeoutMs: 5000,
    socketTimeoutMs: 10000
  };
}
