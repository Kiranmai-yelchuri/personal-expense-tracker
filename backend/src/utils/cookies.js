/**
 * Build cookie attributes for the authentication session cookie.
 * Domain is intentionally omitted to create a host-only cookie.
 */
export function getSessionCookieOptions({ rememberMe, expiresAt, config }) {
  const base = {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: Boolean(config.cookieSecure)
  };

  if (rememberMe && expiresAt instanceof Date) {
    const remainingMs = Math.max(0, expiresAt.getTime() - Date.now());
    return {
      ...base,
      expires: expiresAt,
      maxAge: remainingMs
    };
  }

  return base;
}

/**
 * Build matching cookie attributes for clearing the session cookie on logout.
 */
export function getClearSessionCookieOptions(config) {
  return {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: Boolean(config.cookieSecure)
  };
}

/**
 * Build cookie attributes for the signed double-submit CSRF cookie.
 */
export function getCsrfCookieOptions(config) {
  return {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: Boolean(config.cookieSecure)
  };
}
