import crypto from "node:crypto";
import { getPrismaClient } from "../config/database.js";

const SESSION_TOKEN_BYTES = 32;
const DEFAULT_SESSION_TTL_MS = 24 * 60 * 60 * 1000;

export function generateSessionToken() {
  return crypto.randomBytes(SESSION_TOKEN_BYTES).toString("base64url");
}

export function hashSessionToken(rawToken) {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function isValidSessionTokenFormat(rawToken) {
  return typeof rawToken === "string" && /^[A-Za-z0-9_-]{43,128}$/.test(rawToken);
}

export async function createSession(
  userId,
  { prisma = getPrismaClient(), sessionTtlMs = DEFAULT_SESSION_TTL_MS, now = new Date() } = {}
) {
  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const createdAt = now;
  const expiresAt = new Date(createdAt.getTime() + sessionTtlMs);

  const session = await prisma.session.create({
    data: {
      userId,
      tokenHash,
      createdAt,
      expiresAt,
      revokedAt: null
    }
  });

  return { session, rawToken };
}

export async function findActiveSessionByToken(
  rawToken,
  { prisma = getPrismaClient(), now = new Date() } = {}
) {
  if (!isValidSessionTokenFormat(rawToken)) {
    return null;
  }

  const tokenHash = hashSessionToken(rawToken);
  const session = await prisma.session.findUnique({
    where: { tokenHash },
    include: {
      user: {
        select: {
          id: true,
          fullName: true,
          email: true,
          emailVerifiedAt: true,
          themePreference: true
        }
      }
    }
  });

  if (!session || session.revokedAt !== null || session.expiresAt <= now) {
    return null;
  }

  if (!session.user || !session.user.emailVerifiedAt) {
    return null;
  }

  return session;
}

export async function revokeSessionByToken(
  rawToken,
  { prisma = getPrismaClient(), now = new Date() } = {}
) {
  if (!isValidSessionTokenFormat(rawToken)) {
    return { count: 0 };
  }

  const tokenHash = hashSessionToken(rawToken);
  return prisma.session.updateMany({
    where: {
      tokenHash,
      revokedAt: null
    },
    data: {
      revokedAt: now
    }
  });
}

export async function cleanupExpiredSessions({
  prisma = getPrismaClient(),
  now = new Date()
} = {}) {
  return prisma.session.deleteMany({
    where: {
      expiresAt: { lte: now }
    }
  });
}
