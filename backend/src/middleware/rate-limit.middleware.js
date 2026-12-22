const MAX_STORE_ENTRIES = 10000;
const stores = new Set();

function createStore() {
  const map = new Map();
  stores.add(map);
  return map;
}

/**
 * Reset all in-memory rate-limit counters (for isolated automated tests).
 */
export function resetRateLimiters() {
  for (const store of stores) {
    store.clear();
  }
}

function getClientIp(req) {
  return req.ip || req.socket?.remoteAddress || "unknown";
}

function setBoundedEntry(store, key, value) {
  if (store.size >= MAX_STORE_ENTRIES && !store.has(key)) {
    const oldestKey = store.keys().next().value;
    if (oldestKey !== undefined) {
      store.delete(oldestKey);
    }
  }
  store.set(key, value);
}

function createWindowCounter({ max, windowMs }) {
  const store = createStore();
  const inFlight = createStore();

  function getInFlightCount(key) {
    return inFlight.get(key) || 0;
  }

  function getStatus(key, now = Date.now()) {
    const entry = store.get(key);
    const activeCount = entry && now < entry.resetAt ? entry.count : 0;
    const totalPending = activeCount + getInFlightCount(key);
    if (totalPending >= max) {
      const resetAt = entry && now < entry.resetAt ? entry.resetAt : now + windowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - now) / 1000));
      return { limited: true, count: activeCount, retryAfterSeconds };
    }
    return { limited: false, count: activeCount, retryAfterSeconds: 0 };
  }

  function increment(key, now = Date.now()) {
    const entry = store.get(key);
    if (!entry || now >= entry.resetAt) {
      setBoundedEntry(store, key, { count: 1, resetAt: now + windowMs });
      return 1;
    }
    entry.count += 1;
    return entry.count;
  }

  function reserve(key, now = Date.now()) {
    const status = getStatus(key, now);
    if (status.limited) {
      return status;
    }
    setBoundedEntry(inFlight, key, getInFlightCount(key) + 1);
    return { limited: false, count: status.count, retryAfterSeconds: 0 };
  }

  function release(key, { failed = false, now = Date.now() } = {}) {
    const current = getInFlightCount(key);
    if (current <= 1) {
      inFlight.delete(key);
    } else {
      inFlight.set(key, current - 1);
    }
    if (failed) {
      increment(key, now);
    }
  }

  return { getStatus, increment, reserve, release };
}

function sendRateLimitedResponse(res, retryAfterSeconds) {
  res.set("Retry-After", String(retryAfterSeconds));
  return res.status(429).json({
    error: {
      code: "RATE_LIMITED",
      message: "Too many requests. Please try again later.",
      retryAfterSeconds
    }
  });
}

export function createAuthRateLimiters(rateLimits) {
  const csrfCounter = createWindowCounter({
    max: rateLimits.csrfMax,
    windowMs: rateLimits.csrfWindowMs
  });

  const registerCounter = createWindowCounter({
    max: rateLimits.registerMax,
    windowMs: rateLimits.registerWindowMs
  });

  const loginIpCounter = createWindowCounter({
    max: rateLimits.loginIpMax,
    windowMs: rateLimits.loginIpWindowMs
  });

  const loginAccountCounter = createWindowCounter({
    max: rateLimits.loginAccountMax,
    windowMs: rateLimits.loginAccountWindowMs
  });

  const passwordChangeUserCounter = createWindowCounter({
    max: rateLimits.passwordChangeUserMax ?? 5,
    windowMs: rateLimits.passwordChangeWindowMs ?? 15 * 60 * 1000
  });

  const passwordChangeIpCounter = createWindowCounter({
    max: rateLimits.passwordChangeIpMax ?? 20,
    windowMs: rateLimits.passwordChangeWindowMs ?? 15 * 60 * 1000
  });

  const resendEmailCounter = createWindowCounter({
    max: rateLimits.resendEmailMax ?? 3,
    windowMs: rateLimits.resendEmailWindowMs ?? 60 * 60 * 1000
  });

  const resendIpCounter = createWindowCounter({
    max: rateLimits.resendIpMax ?? 10,
    windowMs: rateLimits.resendIpWindowMs ?? 60 * 60 * 1000
  });

  const resendCooldownCounter = createWindowCounter({
    max: 1,
    windowMs: rateLimits.emailCooldownMs ?? 60 * 1000
  });

  const forgotEmailCounter = createWindowCounter({
    max: rateLimits.forgotEmailMax ?? 3,
    windowMs: rateLimits.forgotEmailWindowMs ?? 60 * 60 * 1000
  });

  const forgotIpCounter = createWindowCounter({
    max: rateLimits.forgotIpMax ?? 10,
    windowMs: rateLimits.forgotIpWindowMs ?? 60 * 60 * 1000
  });

  const forgotCooldownCounter = createWindowCounter({
    max: 1,
    windowMs: rateLimits.emailCooldownMs ?? 60 * 1000
  });

  const verifyTokenIpCounter = createWindowCounter({
    max: rateLimits.verifyTokenIpMax ?? 10,
    windowMs: rateLimits.tokenWindowMs ?? 15 * 60 * 1000
  });

  const resetTokenIpCounter = createWindowCounter({
    max: rateLimits.resetTokenIpMax ?? 10,
    windowMs: rateLimits.tokenWindowMs ?? 15 * 60 * 1000
  });

  function limitCsrf(req, res, next) {
    const ip = getClientIp(req);
    const status = csrfCounter.getStatus(ip);
    if (status.limited) {
      return sendRateLimitedResponse(res, status.retryAfterSeconds);
    }
    csrfCounter.increment(ip);
    return next();
  }

  function limitRegister(req, res, next) {
    const ip = getClientIp(req);
    const status = registerCounter.getStatus(ip);
    if (status.limited) {
      return sendRateLimitedResponse(res, status.retryAfterSeconds);
    }
    registerCounter.increment(ip);
    return next();
  }

  function checkLoginLimits(req, res, next) {
    const ip = getClientIp(req);
    const ipStatus = loginIpCounter.getStatus(ip);
    if (ipStatus.limited) {
      return sendRateLimitedResponse(res, ipStatus.retryAfterSeconds);
    }

    const rawEmail = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    if (rawEmail) {
      const accountStatus = loginAccountCounter.getStatus(rawEmail);
      if (accountStatus.limited) {
        return sendRateLimitedResponse(res, accountStatus.retryAfterSeconds);
      }
    }

    return next();
  }

  function recordFailedLogin(req) {
    const ip = getClientIp(req);
    loginIpCounter.increment(ip);

    const rawEmail = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    if (rawEmail) {
      loginAccountCounter.increment(rawEmail);
    }
  }

  function checkPasswordChangeLimits(req, res, next) {
    const ip = getClientIp(req);
    const ipStatus = passwordChangeIpCounter.getStatus(ip);
    if (ipStatus.limited) {
      return sendRateLimitedResponse(res, ipStatus.retryAfterSeconds);
    }

    const userId = req.auth?.user?.id;
    if (userId) {
      const userStatus = passwordChangeUserCounter.getStatus(userId);
      if (userStatus.limited) {
        return sendRateLimitedResponse(res, userStatus.retryAfterSeconds);
      }
    }

    return next();
  }

  function recordFailedPasswordChange(req) {
    const ip = getClientIp(req);
    passwordChangeIpCounter.increment(ip);

    const userId = req.auth?.user?.id;
    if (userId) {
      passwordChangeUserCounter.increment(userId);
    }
  }

  function reservePasswordChangeAttempt(req, res) {
    const ip = getClientIp(req);
    const ipReservation = passwordChangeIpCounter.reserve(ip);
    if (ipReservation.limited) {
      sendRateLimitedResponse(res, ipReservation.retryAfterSeconds);
      return false;
    }

    const userId = req.auth?.user?.id;
    if (userId) {
      const userReservation = passwordChangeUserCounter.reserve(userId);
      if (userReservation.limited) {
        passwordChangeIpCounter.release(ip, { failed: false });
        sendRateLimitedResponse(res, userReservation.retryAfterSeconds);
        return false;
      }
    }

    req._pwChangeRateLimitKeys = { ip, userId: userId || null };
    return true;
  }

  function releasePasswordChangeAttempt(req, { failed = false } = {}) {
    const keys = req._pwChangeRateLimitKeys;
    if (!keys) return;
    req._pwChangeRateLimitKeys = null;

    passwordChangeIpCounter.release(keys.ip, { failed });
    if (keys.userId) {
      passwordChangeUserCounter.release(keys.userId, { failed });
    }
  }

  function reserveEmailAction(req, res, { ipCounter, emailCounter, cooldownCounter }) {
    const ip = getClientIp(req);
    const emailKey =
      typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";

    const ipStatus = ipCounter.getStatus(ip);
    if (ipStatus.limited) {
      sendRateLimitedResponse(res, ipStatus.retryAfterSeconds);
      return false;
    }

    if (emailKey) {
      const cooldownStatus = cooldownCounter.getStatus(emailKey);
      if (cooldownStatus.limited) {
        sendRateLimitedResponse(res, cooldownStatus.retryAfterSeconds);
        return false;
      }

      const emailStatus = emailCounter.getStatus(emailKey);
      if (emailStatus.limited) {
        sendRateLimitedResponse(res, emailStatus.retryAfterSeconds);
        return false;
      }
    }

    ipCounter.increment(ip);
    if (emailKey) {
      cooldownCounter.increment(emailKey);
      emailCounter.increment(emailKey);
    }
    return true;
  }

  function reserveResendVerification(req, res) {
    return reserveEmailAction(req, res, {
      ipCounter: resendIpCounter,
      emailCounter: resendEmailCounter,
      cooldownCounter: resendCooldownCounter
    });
  }

  function reserveForgotPassword(req, res) {
    return reserveEmailAction(req, res, {
      ipCounter: forgotIpCounter,
      emailCounter: forgotEmailCounter,
      cooldownCounter: forgotCooldownCounter
    });
  }

  function reserveVerifyTokenAttempt(req, res) {
    const ip = getClientIp(req);
    const reservation = verifyTokenIpCounter.reserve(ip);
    if (reservation.limited) {
      sendRateLimitedResponse(res, reservation.retryAfterSeconds);
      return false;
    }
    req._verifyTokenRateKey = ip;
    return true;
  }

  function releaseVerifyTokenAttempt(req, { failed = false } = {}) {
    const ip = req._verifyTokenRateKey;
    if (!ip) return;
    req._verifyTokenRateKey = null;
    verifyTokenIpCounter.release(ip, { failed });
  }

  function reserveResetTokenAttempt(req, res) {
    const ip = getClientIp(req);
    const reservation = resetTokenIpCounter.reserve(ip);
    if (reservation.limited) {
      sendRateLimitedResponse(res, reservation.retryAfterSeconds);
      return false;
    }
    req._resetTokenRateKey = ip;
    return true;
  }

  function releaseResetTokenAttempt(req, { failed = false } = {}) {
    const ip = req._resetTokenRateKey;
    if (!ip) return;
    req._resetTokenRateKey = null;
    resetTokenIpCounter.release(ip, { failed });
  }

  return {
    limitCsrf,
    limitRegister,
    checkLoginLimits,
    recordFailedLogin,
    checkPasswordChangeLimits,
    recordFailedPasswordChange,
    reservePasswordChangeAttempt,
    releasePasswordChangeAttempt,
    reserveResendVerification,
    reserveForgotPassword,
    reserveVerifyTokenAttempt,
    releaseVerifyTokenAttempt,
    reserveResetTokenAttempt,
    releaseResetTokenAttempt
  };
}
