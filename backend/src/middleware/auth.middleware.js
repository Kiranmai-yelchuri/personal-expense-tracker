import { findActiveSessionByToken } from "../services/session.service.js";
import { sanitizeUser } from "../services/auth.service.js";

/**
 * Resolve authenticated user & session from the session cookie if valid.
 * Never trusts client-supplied user IDs.
 */
export function createAuthMiddleware({ prisma, authConfig }) {
  async function attachSession(req, res, next) {
    try {
      const rawToken = req.cookies?.[authConfig.sessionCookieName];
      if (!rawToken) {
        req.auth = null;
        return next();
      }

      const session = await findActiveSessionByToken(rawToken, { prisma });
      if (!session) {
        req.auth = null;
        return next();
      }

      req.auth = {
        sessionId: session.id,
        tokenHash: session.tokenHash,
        expiresAt: session.expiresAt,
        rawToken,
        user: sanitizeUser(session.user)
      };
      return next();
    } catch (error) {
      return next(error);
    }
  }

  async function requireAuth(req, res, next) {
    await attachSession(req, res, (err) => {
      if (err) {
        return next(err);
      }
      if (!req.auth) {
        return res.status(401).json({
          error: {
            code: "UNAUTHORIZED",
            message: "Authentication required."
          }
        });
      }
      return next();
    });
  }

  return { attachSession, requireAuth };
}
