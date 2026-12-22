/**
 * Serialize a Prisma User record into an explicit, safe public object.
 * Never exposes passwordHash, emailVerifiedAt raw timestamps, or tokens.
 */
export function serializePublicUser(user, { includeTimestamps = false } = {}) {
  const base = {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    emailVerified: Boolean(user.emailVerifiedAt),
    themePreference: user.themePreference || "light"
  };

  if (includeTimestamps) {
    base.createdAt =
      user.createdAt instanceof Date ? user.createdAt.toISOString() : user.createdAt;
    base.updatedAt =
      user.updatedAt instanceof Date ? user.updatedAt.toISOString() : user.updatedAt;
  }

  return base;
}
