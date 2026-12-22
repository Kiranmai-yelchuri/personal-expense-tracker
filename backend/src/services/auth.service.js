import { getPrismaClient } from "../config/database.js";
import {
  hashPassword,
  verifyPassword,
  needsPasswordRehash,
  verifyWithDummyHash
} from "./password.service.js";
import { createSession, revokeSessionByToken, hashSessionToken } from "./session.service.js";
import {
  hashToken,
  issueVerificationToken,
  issuePasswordResetToken
} from "./email-token.service.js";
import { serializePublicUser } from "../utils/user-serializer.js";

export class AuthError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = "AuthError";
    this.status = status;
    this.code = code;
  }
}

export function sanitizeUser(user) {
  return serializePublicUser(user);
}

/**
 * Register a new unverified user account without creating a session.
 * Handles concurrent duplicate email races safely.
 */
export async function registerUser(
  { fullName, email, password },
  { prisma = getPrismaClient(), now = new Date() } = {}
) {
  const passwordHash = await hashPassword(password);

  try {
    const result = await prisma.$transaction(async (txClient) => {
      const createdUser = await txClient.user.create({
        data: {
          fullName,
          email,
          passwordHash,
          emailVerifiedAt: null
        },
        select: {
          id: true,
          fullName: true,
          email: true
        }
      });

      const { rawToken } = await issueVerificationToken(txClient, createdUser.id, now);
      return { createdUser, rawToken };
    });

    return {
      created: true,
      user: result.createdUser,
      rawVerificationToken: result.rawToken
    };
  } catch (error) {
    if (error?.code === "P2002") {
      return { created: false };
    }
    throw error;
  }
}

/**
 * Authenticate a verified user and create a new 24-hour server-side session.
 */
export async function loginUser(
  { email, password, rememberMe },
  { prisma = getPrismaClient(), sessionTtlMs, now = new Date() } = {}
) {
  const user = await prisma.user.findUnique({
    where: { email }
  });

  if (!user) {
    await verifyWithDummyHash(password);
    throw new AuthError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
  }

  const isPasswordValid = await verifyPassword(user.passwordHash, password);
  if (!isPasswordValid) {
    throw new AuthError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
  }

  // Only reveal email verification requirement after valid credentials are established
  if (!user.emailVerifiedAt) {
    throw new AuthError(
      403,
      "EMAIL_NOT_VERIFIED",
      "Email verification is required before login."
    );
  }

  let targetHash = user.passwordHash;
  if (needsPasswordRehash(user.passwordHash)) {
    targetHash = await hashPassword(password);
  }

  const { session, rawToken } = await prisma.$transaction(async (txClient) => {
    const lockedRows = await txClient.$queryRaw`
      SELECT id, password_hash, email_verified_at
      FROM users
      WHERE id = ${user.id}::uuid
      FOR UPDATE
    `;
    const lockedUser = lockedRows?.[0];
    if (!lockedUser || !lockedUser.email_verified_at || lockedUser.password_hash !== user.passwordHash) {
      throw new AuthError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
    }

    if (targetHash !== user.passwordHash) {
      await txClient.user.update({
        where: { id: user.id },
        data: { passwordHash: targetHash }
      });
    }

    const created = await createSession(user.id, {
      prisma: txClient,
      sessionTtlMs,
      now
    });
    return created;
  });

  return {
    user: sanitizeUser(user),
    rawToken,
    expiresAt: session.expiresAt,
    rememberMe: Boolean(rememberMe)
  };
}

/**
 * Change password for an authenticated user and atomically revoke all active sessions
 * and outstanding password reset tokens.
 */
export async function changePassword(
  { userId, rawToken, currentPassword, newPassword },
  { prisma = getPrismaClient(), now = new Date() } = {}
) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      passwordHash: true,
      emailVerifiedAt: true
    }
  });

  if (!user || !user.emailVerifiedAt) {
    throw new AuthError(401, "UNAUTHORIZED", "Authentication required.");
  }

  const isCurrentValid = await verifyPassword(user.passwordHash, currentPassword);
  if (!isCurrentValid) {
    throw new AuthError(400, "CURRENT_PASSWORD_INCORRECT", "Current password is incorrect.");
  }

  if (newPassword === currentPassword) {
    throw new AuthError(
      400,
      "PASSWORD_UNCHANGED",
      "New password must be different from your current password."
    );
  }

  // Generate Argon2id hash outside the database transaction / row lock
  const newPasswordHash = await hashPassword(newPassword);
  const currentTokenHash = rawToken ? hashSessionToken(rawToken) : null;

  await prisma.$transaction(async (txClient) => {
    const lockedRows = await txClient.$queryRaw`
      SELECT id, password_hash, email_verified_at
      FROM users
      WHERE id = ${userId}::uuid
      FOR UPDATE
    `;
    const lockedUser = lockedRows?.[0];
    if (!lockedUser || !lockedUser.email_verified_at) {
      throw new AuthError(401, "UNAUTHORIZED", "Authentication required.");
    }

    if (currentTokenHash) {
      const activeSession = await txClient.session.findUnique({
        where: { tokenHash: currentTokenHash },
        select: { id: true, revokedAt: true, expiresAt: true }
      });
      if (!activeSession || activeSession.revokedAt !== null || activeSession.expiresAt <= now) {
        throw new AuthError(401, "UNAUTHORIZED", "Authentication required.");
      }
    }

    if (lockedUser.password_hash !== user.passwordHash) {
      throw new AuthError(
        409,
        "PASSWORD_CHANGE_CONFLICT",
        "Your password was changed by another request. Please sign in again."
      );
    }

    const updated = await txClient.user.updateMany({
      where: {
        id: userId,
        passwordHash: user.passwordHash
      },
      data: {
        passwordHash: newPasswordHash
      }
    });

    if (updated.count === 0) {
      throw new AuthError(
        409,
        "PASSWORD_CHANGE_CONFLICT",
        "Your password was changed by another request. Please sign in again."
      );
    }

    await txClient.session.updateMany({
      where: {
        userId,
        revokedAt: null
      },
      data: {
        revokedAt: now
      }
    });

    await txClient.passwordResetToken.updateMany({
      where: {
        userId,
        usedAt: null
      },
      data: {
        usedAt: now
      }
    });
  });
}

/**
 * Revoke only the current session token (idempotent).
 */
export async function logoutSession(rawToken, { prisma = getPrismaClient(), now = new Date() } = {}) {
  await revokeSessionByToken(rawToken, { prisma, now });
}

/**
 * Issue a replacement verification token for an unverified account.
 * Returns { shouldSend: false } for unknown or already-verified accounts.
 */
export async function requestVerificationResend(
  { email },
  { prisma = getPrismaClient(), now = new Date() } = {}
) {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, emailVerifiedAt: true }
  });

  if (!user || user.emailVerifiedAt !== null) {
    return { shouldSend: false };
  }

  return prisma.$transaction(async (txClient) => {
    const lockedRows = await txClient.$queryRaw`
      SELECT id, full_name, email, email_verified_at
      FROM users
      WHERE id = ${user.id}::uuid
      FOR UPDATE
    `;
    const lockedUser = lockedRows?.[0];
    if (!lockedUser || lockedUser.email_verified_at !== null) {
      return { shouldSend: false };
    }

    const { rawToken } = await issueVerificationToken(txClient, lockedUser.id, now);
    return {
      shouldSend: true,
      user: {
        id: lockedUser.id,
        fullName: lockedUser.full_name,
        email: lockedUser.email
      },
      rawVerificationToken: rawToken
    };
  });
}

/**
 * Atomically verify an email address using a single-use verification token.
 * Does not create a session.
 */
export async function verifyEmailWithToken(
  { token },
  { prisma = getPrismaClient(), now = new Date() } = {}
) {
  const tokenHash = hashToken(token);

  await prisma.$transaction(async (txClient) => {
    const tokenRow = await txClient.emailVerificationToken.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        userId: true,
        expiresAt: true,
        usedAt: true
      }
    });

    if (!tokenRow || tokenRow.usedAt !== null || tokenRow.expiresAt <= now) {
      throw new AuthError(
        400,
        "INVALID_OR_EXPIRED_TOKEN",
        "Verification link is invalid or has expired."
      );
    }

    const lockedRows = await txClient.$queryRaw`
      SELECT id, email_verified_at
      FROM users
      WHERE id = ${tokenRow.userId}::uuid
      FOR UPDATE
    `;
    const lockedUser = lockedRows?.[0];
    if (!lockedUser) {
      throw new AuthError(
        400,
        "INVALID_OR_EXPIRED_TOKEN",
        "Verification link is invalid or has expired."
      );
    }

    const consumed = await txClient.emailVerificationToken.updateMany({
      where: {
        id: tokenRow.id,
        userId: tokenRow.userId,
        usedAt: null,
        expiresAt: { gt: now }
      },
      data: {
        usedAt: now
      }
    });

    if (consumed.count === 0) {
      throw new AuthError(
        400,
        "INVALID_OR_EXPIRED_TOKEN",
        "Verification link is invalid or has expired."
      );
    }

    await txClient.emailVerificationToken.updateMany({
      where: {
        userId: tokenRow.userId,
        usedAt: null
      },
      data: {
        usedAt: now
      }
    });

    if (!lockedUser.email_verified_at) {
      await txClient.user.update({
        where: { id: tokenRow.userId },
        data: { emailVerifiedAt: now }
      });
    }
  });
}

/**
 * Issue a password-reset token for an eligible verified account without altering password or sessions.
 */
export async function requestPasswordReset(
  { email },
  { prisma = getPrismaClient(), now = new Date() } = {}
) {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, emailVerifiedAt: true }
  });

  if (!user || user.emailVerifiedAt === null) {
    return { shouldSend: false };
  }

  return prisma.$transaction(async (txClient) => {
    const lockedRows = await txClient.$queryRaw`
      SELECT id, full_name, email, email_verified_at
      FROM users
      WHERE id = ${user.id}::uuid
      FOR UPDATE
    `;
    const lockedUser = lockedRows?.[0];
    if (!lockedUser || lockedUser.email_verified_at === null) {
      return { shouldSend: false };
    }

    const { rawToken } = await issuePasswordResetToken(txClient, lockedUser.id, now);
    return {
      shouldSend: true,
      user: {
        id: lockedUser.id,
        fullName: lockedUser.full_name,
        email: lockedUser.email
      },
      rawResetToken: rawToken
    };
  });
}

/**
 * Atomically reset a verified user's password using a single-use reset token,
 * revoke all existing sessions, and invalidate remaining unused reset tokens.
 */
export async function resetPasswordWithToken(
  { token, newPassword },
  { prisma = getPrismaClient(), now = new Date() } = {}
) {
  const tokenHash = hashToken(token);

  const tokenRow = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      userId: true,
      expiresAt: true,
      usedAt: true,
      user: {
        select: {
          id: true,
          passwordHash: true,
          emailVerifiedAt: true
        }
      }
    }
  });

  if (
    !tokenRow ||
    tokenRow.usedAt !== null ||
    tokenRow.expiresAt <= now ||
    !tokenRow.user ||
    !tokenRow.user.emailVerifiedAt
  ) {
    throw new AuthError(
      400,
      "INVALID_OR_EXPIRED_TOKEN",
      "Password reset link is invalid or has expired."
    );
  }

  const isSamePassword = await verifyPassword(tokenRow.user.passwordHash, newPassword);
  if (isSamePassword) {
    throw new AuthError(
      400,
      "PASSWORD_UNCHANGED",
      "New password must be different from your current password."
    );
  }

  // Generate Argon2id hash outside the database lock
  const newPasswordHash = await hashPassword(newPassword);

  await prisma.$transaction(async (txClient) => {
    const lockedRows = await txClient.$queryRaw`
      SELECT id, password_hash, email_verified_at
      FROM users
      WHERE id = ${tokenRow.userId}::uuid
      FOR UPDATE
    `;
    const lockedUser = lockedRows?.[0];
    if (!lockedUser || !lockedUser.email_verified_at) {
      throw new AuthError(
        400,
        "INVALID_OR_EXPIRED_TOKEN",
        "Password reset link is invalid or has expired."
      );
    }

    if (lockedUser.password_hash !== tokenRow.user.passwordHash) {
      throw new AuthError(
        409,
        "PASSWORD_RESET_CONFLICT",
        "Your password was updated by another request. Please request a new reset link if needed."
      );
    }

    const consumed = await txClient.passwordResetToken.updateMany({
      where: {
        id: tokenRow.id,
        userId: tokenRow.userId,
        usedAt: null,
        expiresAt: { gt: now }
      },
      data: {
        usedAt: now
      }
    });

    if (consumed.count === 0) {
      throw new AuthError(
        400,
        "INVALID_OR_EXPIRED_TOKEN",
        "Password reset link is invalid or has expired."
      );
    }

    const updated = await txClient.user.updateMany({
      where: {
        id: tokenRow.userId,
        passwordHash: tokenRow.user.passwordHash
      },
      data: {
        passwordHash: newPasswordHash
      }
    });

    if (updated.count === 0) {
      throw new AuthError(
        409,
        "PASSWORD_RESET_CONFLICT",
        "Your password was updated by another request. Please request a new reset link if needed."
      );
    }

    await txClient.session.updateMany({
      where: {
        userId: tokenRow.userId,
        revokedAt: null
      },
      data: {
        revokedAt: now
      }
    });

    await txClient.passwordResetToken.updateMany({
      where: {
        userId: tokenRow.userId,
        usedAt: null
      },
      data: {
        usedAt: now
      }
    });
  });

  return { userId: tokenRow.userId };
}
