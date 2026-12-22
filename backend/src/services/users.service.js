import { getPrismaClient } from "../config/database.js";
import { serializePublicUser } from "../utils/user-serializer.js";

export class UserError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = "UserError";
    this.status = status;
    this.code = code;
  }
}

const PUBLIC_USER_SELECT = {
  id: true,
  fullName: true,
  email: true,
  emailVerifiedAt: true,
  themePreference: true,
  createdAt: true,
  updatedAt: true
};

export async function getUserProfile(userId, { prisma = getPrismaClient() } = {}) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: PUBLIC_USER_SELECT
  });

  if (!user) {
    throw new UserError(404, "USER_NOT_FOUND", "User profile not found.");
  }

  return serializePublicUser(user, { includeTimestamps: true });
}

export async function updateUserProfile(
  userId,
  { fullName },
  { prisma = getPrismaClient() } = {}
) {
  const updated = await prisma.user.update({
    where: { id: userId },
    data: { fullName },
    select: PUBLIC_USER_SELECT
  });

  return serializePublicUser(updated);
}

export async function updateUserPreferences(
  userId,
  { themePreference },
  { prisma = getPrismaClient() } = {}
) {
  const updated = await prisma.user.update({
    where: { id: userId },
    data: { themePreference },
    select: {
      themePreference: true
    }
  });

  return {
    themePreference: updated.themePreference
  };
}
