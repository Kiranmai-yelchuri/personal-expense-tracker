import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { validateEmailConfig } from "./email.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ENV_FILE_PATH = path.resolve(__dirname, "../../.env");

const SUPPORTED_NODE_ENVS = new Set(["development", "test", "production"]);

/**
 * Load environment variables from backend/.env if present.
 */
export function loadEnvFile() {
  dotenv.config({ path: ENV_FILE_PATH, quiet: true });
}

function parsePositiveInt(rawValue, fallback, name) {
  if (rawValue === undefined || String(rawValue).trim() === "") {
    return fallback;
  }
  const str = String(rawValue).trim();
  if (!/^\d+$/.test(str)) {
    throw new Error(`Invalid ${name} "${str}": must be a positive integer.`);
  }
  const num = Number(str);
  if (!Number.isSafeInteger(num) || num < 1) {
    throw new Error(`Invalid ${name} "${str}": must be a positive integer.`);
  }
  return num;
}

/**
 * Validate environment configuration and return normalized values.
 */
export function validateEnv(sourceEnv = process.env) {
  const nodeEnv = (sourceEnv.NODE_ENV || "development").trim();
  if (!SUPPORTED_NODE_ENVS.has(nodeEnv)) {
    throw new Error(
      `Invalid NODE_ENV "${nodeEnv}". Expected one of: development, test, production.`
    );
  }

  const defaultHost = nodeEnv === "production" ? "0.0.0.0" : "127.0.0.1";
  const host = (sourceEnv.HOST !== undefined ? sourceEnv.HOST : defaultHost).trim();
  if (!host) {
    throw new Error("Invalid HOST: value cannot be empty.");
  }

  const defaultPort = nodeEnv === "production" ? "10000" : "3000";
  const rawPort = sourceEnv.PORT !== undefined ? String(sourceEnv.PORT).trim() : defaultPort;
  if (!/^\d+$/.test(rawPort)) {
    throw new Error(`Invalid PORT "${rawPort}": must be an integer between 1 and 65535.`);
  }

  const port = Number(rawPort);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT "${rawPort}": must be between 1 and 65535.`);
  }

  const databaseUrl = sourceEnv.DATABASE_URL ? String(sourceEnv.DATABASE_URL).trim() : "";
  if (
    databaseUrl &&
    !databaseUrl.startsWith("postgresql://") &&
    !databaseUrl.startsWith("postgres://")
  ) {
    throw new Error("Invalid DATABASE_URL: must use a postgresql:// or postgres:// scheme.");
  }

  const directUrl = sourceEnv.DIRECT_URL ? String(sourceEnv.DIRECT_URL).trim() : "";
  if (
    directUrl &&
    !directUrl.startsWith("postgresql://") &&
    !directUrl.startsWith("postgres://")
  ) {
    throw new Error("Invalid DIRECT_URL: must use a postgresql:// or postgres:// scheme.");
  }

  const rawCookieSecure =
    sourceEnv.COOKIE_SECURE !== undefined
      ? String(sourceEnv.COOKIE_SECURE).trim().toLowerCase()
      : nodeEnv === "production"
        ? "true"
        : "false";

  if (rawCookieSecure !== "true" && rawCookieSecure !== "false") {
    throw new Error(`Invalid COOKIE_SECURE "${rawCookieSecure}": must be "true" or "false".`);
  }
  const cookieSecure = rawCookieSecure === "true";

  if (nodeEnv === "production" && !cookieSecure) {
    throw new Error("Invalid COOKIE_SECURE: production requires COOKIE_SECURE=true.");
  }

  const defaultCookieName = cookieSecure
    ? "__Host-expense_tracker_session"
    : "expense_tracker_session";
  const sessionCookieName = (sourceEnv.SESSION_COOKIE_NAME || defaultCookieName).trim();
  if (!sessionCookieName || !/^[A-Za-z0-9_.-]+$/.test(sessionCookieName)) {
    throw new Error("Invalid SESSION_COOKIE_NAME.");
  }

  const sessionTtlHours = parsePositiveInt(sourceEnv.SESSION_TTL_HOURS, 24, "SESSION_TTL_HOURS");

  const csrfSecret = sourceEnv.CSRF_SECRET ? String(sourceEnv.CSRF_SECRET).trim() : "";
  if (nodeEnv === "production" && csrfSecret.length < 32) {
    throw new Error("Invalid CSRF_SECRET: production requires at least 32 characters.");
  }
  if (csrfSecret && csrfSecret.length < 32) {
    throw new Error("Invalid CSRF_SECRET: must be at least 32 characters.");
  }

  const defaultOrigin = `http://${host}:${port}`;
  const rawOrigin = sourceEnv.APP_ORIGIN ? String(sourceEnv.APP_ORIGIN).trim() : "";
  if (nodeEnv === "production" && !rawOrigin) {
    throw new Error("Invalid APP_ORIGIN: required in production.");
  }
  const originToParse = rawOrigin || defaultOrigin;
  let parsedOrigin;
  try {
    parsedOrigin = new URL(originToParse);
  } catch {
    throw new Error(`Invalid APP_ORIGIN "${originToParse}": must be a valid URL.`);
  }
  if (parsedOrigin.protocol !== "http:" && parsedOrigin.protocol !== "https:") {
    throw new Error(`Invalid APP_ORIGIN "${originToParse}": protocol must be http or https.`);
  }
  if (nodeEnv === "production" && parsedOrigin.protocol !== "https:") {
    throw new Error("Invalid APP_ORIGIN: production requires HTTPS.");
  }
  if (parsedOrigin.username || parsedOrigin.password) {
    throw new Error("Invalid APP_ORIGIN: must not include credentials.");
  }
  if (parsedOrigin.search || parsedOrigin.hash || (parsedOrigin.pathname && parsedOrigin.pathname !== "/")) {
    throw new Error("Invalid APP_ORIGIN: must be a bare origin without path, query, or fragment.");
  }
  const appOrigin = parsedOrigin.origin;

  if (nodeEnv === "production" && !databaseUrl) {
    throw new Error("Invalid DATABASE_URL: required in production.");
  }

  const rawTrustProxy =
    sourceEnv.TRUST_PROXY !== undefined
      ? String(sourceEnv.TRUST_PROXY).trim().toLowerCase()
      : nodeEnv === "production"
        ? "1"
        : "false";
  let trustProxy;
  if (rawTrustProxy === "false" || rawTrustProxy === "0") {
    trustProxy = false;
  } else if (/^[1-5]$/.test(rawTrustProxy)) {
    trustProxy = Number(rawTrustProxy);
  } else {
    throw new Error(
      `Invalid TRUST_PROXY "${rawTrustProxy}": must be "false" or an integer hop count between 1 and 5.`
    );
  }

  const emailConfig = validateEmailConfig(sourceEnv);

  const businessTimezone = (sourceEnv.BUSINESS_TIMEZONE || "Asia/Kolkata").trim();
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: businessTimezone }).format(new Date());
  } catch {
    throw new Error(`Invalid BUSINESS_TIMEZONE "${businessTimezone}": must be a valid IANA timezone.`);
  }

  return {
    nodeEnv,
    host,
    port,
    hasDatabaseUrl: Boolean(databaseUrl),
    hasDirectUrl: Boolean(directUrl),
    appOrigin,
    cookieSecure,
    sessionCookieName,
    sessionTtlHours,
    sessionTtlMs: sessionTtlHours * 60 * 60 * 1000,
    csrfSecret,
    trustProxy,
    emailConfig,
    businessTimezone,
    rateLimits: {
      registerMax: parsePositiveInt(sourceEnv.RATE_LIMIT_REGISTER_MAX, 5, "RATE_LIMIT_REGISTER_MAX"),
      registerWindowMs: parsePositiveInt(
        sourceEnv.RATE_LIMIT_REGISTER_WINDOW_MS,
        15 * 60 * 1000,
        "RATE_LIMIT_REGISTER_WINDOW_MS"
      ),
      loginIpMax: parsePositiveInt(sourceEnv.RATE_LIMIT_LOGIN_IP_MAX, 10, "RATE_LIMIT_LOGIN_IP_MAX"),
      loginIpWindowMs: parsePositiveInt(
        sourceEnv.RATE_LIMIT_LOGIN_IP_WINDOW_MS,
        15 * 60 * 1000,
        "RATE_LIMIT_LOGIN_IP_WINDOW_MS"
      ),
      loginAccountMax: parsePositiveInt(
        sourceEnv.RATE_LIMIT_LOGIN_ACCOUNT_MAX,
        5,
        "RATE_LIMIT_LOGIN_ACCOUNT_MAX"
      ),
      loginAccountWindowMs: parsePositiveInt(
        sourceEnv.RATE_LIMIT_LOGIN_ACCOUNT_WINDOW_MS,
        15 * 60 * 1000,
        "RATE_LIMIT_LOGIN_ACCOUNT_WINDOW_MS"
      ),
      csrfMax: parsePositiveInt(sourceEnv.RATE_LIMIT_CSRF_MAX, 60, "RATE_LIMIT_CSRF_MAX"),
      csrfWindowMs: parsePositiveInt(
        sourceEnv.RATE_LIMIT_CSRF_WINDOW_MS,
        60 * 1000,
        "RATE_LIMIT_CSRF_WINDOW_MS"
      )
    }
  };
}

/**
 * Load .env and return validated environment configuration.
 */
export function getEnvConfig() {
  loadEnvFile();
  return validateEnv(process.env);
}
