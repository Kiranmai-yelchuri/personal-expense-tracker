import crypto from "node:crypto";

export const VERIFICATION_TOKEN_TTL_HOURS = 24;
export const VERIFICATION_TOKEN_TTL_MS = VERIFICATION_TOKEN_TTL_HOURS * 60 * 60 * 1000;

export const RESET_TOKEN_TTL_MINUTES = 30;
export const RESET_TOKEN_TTL_MS = RESET_TOKEN_TTL_MINUTES * 60 * 1000;

export function generateSecureToken() {
  return crypto.randomBytes(32).toString("base64url");
}

export function hashToken(rawToken) {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

/**
 * Invalidate previous unused verification tokens for the user and issue a new one.
 * Must be called inside a database transaction holding the user row lock.
 */
export async function issueVerificationToken(
  txClient,
  userId,
  now = new Date(),
  ttlMs = VERIFICATION_TOKEN_TTL_MS
) {
  const rawToken = generateSecureToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(now.getTime() + ttlMs);

  await txClient.emailVerificationToken.updateMany({
    where: {
      userId,
      usedAt: null
    },
    data: {
      usedAt: now
    }
  });

  const record = await txClient.emailVerificationToken.create({
    data: {
      userId,
      tokenHash,
      expiresAt
    },
    select: {
      id: true,
      expiresAt: true
    }
  });

  return { rawToken, record };
}

/**
 * Invalidate previous unused password-reset tokens for the user and issue a new one.
 * Must be called inside a database transaction holding the user row lock.
 */
export async function issuePasswordResetToken(
  txClient,
  userId,
  now = new Date(),
  ttlMs = RESET_TOKEN_TTL_MS
) {
  const rawToken = generateSecureToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(now.getTime() + ttlMs);

  await txClient.passwordResetToken.updateMany({
    where: {
      userId,
      usedAt: null
    },
    data: {
      usedAt: now
    }
  });

  const record = await txClient.passwordResetToken.create({
    data: {
      userId,
      tokenHash,
      expiresAt
    },
    select: {
      id: true,
      expiresAt: true
    }
  });

  return { rawToken, record };
}
