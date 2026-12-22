import crypto from "node:crypto";
import { getCsrfCookieOptions } from "../utils/cookies.js";
import { hashSessionToken, isValidSessionTokenFormat } from "../services/session.service.js";

function computeHmac(secret, context, nonce) {
  return crypto
    .createHmac("sha256", secret)
    .update(`${context}:${nonce}`)
    .digest("base64url");
}

function timingSafeEqualString(a, b) {
  if (typeof a !== "string" || typeof b !== "string") {
    return false;
  }
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function extractRequestOrigin(req) {
  const originHeader = req.get("origin");
  if (originHeader) {
    try {
      return new URL(originHeader).origin;
    } catch {
      return null;
    }
  }

  const refererHeader = req.get("referer");
  if (refererHeader) {
    try {
      return new URL(refererHeader).origin;
    } catch {
      return null;
    }
  }

  return undefined;
}

/**
 * Signed double-submit CSRF protection bound to the current auth context
 * ("anon" when unauthenticated, "session:<tokenHash>" when authenticated).
 */
export function createCsrfMiddleware({ authConfig }) {
  function resolveContext(req) {
    if (req.auth?.tokenHash) {
      return `session:${req.auth.tokenHash}`;
    }
    const rawSession = req.cookies?.[authConfig.sessionCookieName];
    if (isValidSessionTokenFormat(rawSession)) {
      return `session:${hashSessionToken(rawSession)}`;
    }
    return "anon";
  }

  function issueCsrfToken(req, res) {
    const context = resolveContext(req);
    const nonce = crypto.randomBytes(32).toString("base64url");
    const signature = computeHmac(authConfig.csrfSecret, context, nonce);
    const token = `${nonce}.${signature}`;

    res.set("Cache-Control", "no-store");
    res.cookie(authConfig.csrfCookieName, token, getCsrfCookieOptions(authConfig));
    return token;
  }

  function verifyCsrf(req, res, next) {
    const requestOrigin = extractRequestOrigin(req);
    if (requestOrigin === null || (requestOrigin !== undefined && requestOrigin !== authConfig.appOrigin)) {
      return res.status(403).json({
        error: {
          code: "CSRF_INVALID_ORIGIN",
          message: "Cross-origin state-changing request rejected."
        }
      });
    }

    const headerToken = req.get("x-csrf-token");
    const cookieToken = req.cookies?.[authConfig.csrfCookieName];

    if (
      typeof headerToken !== "string" ||
      typeof cookieToken !== "string" ||
      !headerToken ||
      !cookieToken
    ) {
      return res.status(403).json({
        error: {
          code: "CSRF_TOKEN_MISSING",
          message: "Missing CSRF token."
        }
      });
    }

    if (!timingSafeEqualString(headerToken, cookieToken)) {
      return res.status(403).json({
        error: {
          code: "CSRF_TOKEN_MISMATCH",
          message: "Invalid CSRF token."
        }
      });
    }

    const parts = headerToken.split(".");
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      return res.status(403).json({
        error: {
          code: "CSRF_TOKEN_INVALID",
          message: "Malformed CSRF token."
        }
      });
    }

    const [nonce, providedSig] = parts;
    const context = resolveContext(req);
    const expectedSig = computeHmac(authConfig.csrfSecret, context, nonce);

    if (!timingSafeEqualString(providedSig, expectedSig)) {
      return res.status(403).json({
        error: {
          code: "CSRF_TOKEN_INVALID",
          message: "Invalid CSRF token signature."
        }
      });
    }

    return next();
  }

  return { issueCsrfToken, verifyCsrf };
}
