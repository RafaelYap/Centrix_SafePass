const DEFAULT_IDENTIFIER = "global";

const createRateLimiter = ({ windowMs, max, getKey }) => {
  const store = new Map();

  return {
    hit(context = {}) {
      const now = Number(context.now || Date.now());
      const keyValue = typeof getKey === "function" ? getKey(context) : DEFAULT_IDENTIFIER;
      const key = keyValue || DEFAULT_IDENTIFIER;
      const windowStart = now - windowMs;

      const existing = store.get(key);
      const recentHits = existing
        ? existing.hits.filter((timestamp) => timestamp > windowStart)
        : [];

      recentHits.push(now);
      store.set(key, { hits: recentHits });

      const count = recentHits.length;
      const resetAt = recentHits[0] + windowMs;

      return {
        allowed: count <= max,
        count,
        remaining: Math.max(0, max - count),
        resetAt,
      };
    },

    reset(key) {
      store.delete(key || DEFAULT_IDENTIFIER);
    },
  };
};

const buildClientIdentifier = ({ ip = "", identifier = "", scope = "" } = {}) =>
  [scope, String(ip || "unknown").trim(), String(identifier || DEFAULT_IDENTIFIER).trim()]
    .filter(Boolean)
    .join(":");

// Never read X-Forwarded-For directly: the client controls it, so a new fake value per
// request would dodge every limit. req.ip is Express's answer, and it only trusts
// forwarded headers from the proxy hops configured with app.set("trust proxy", ...).
const getRateLimitKey = ({ req, identifier = "", scope = "" }) =>
  buildClientIdentifier({
    ip: req?.ip || req?.socket?.remoteAddress || "unknown",
    identifier,
    scope,
  });

// Per-account lockout. The IP limiter alone can't stop guessing spread across many real
// IPs, so failures are also counted on the account and lock it for a while.
const LOGIN_LOCKOUT_THRESHOLD = 10;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;

const isLoginLocked = (user, now = Date.now()) => {
  const lockedUntil = user?.loginLockedUntil ? new Date(user.loginLockedUntil).getTime() : 0;
  return lockedUntil > now;
};

/**
 * Count one failed password attempt on the account.
 * @returns {boolean} true when this attempt locked the account.
 */
const recordFailedLogin = (user, now = Date.now()) => {
  const attempts = (Number(user.failedLoginAttempts) || 0) + 1;
  if (attempts >= LOGIN_LOCKOUT_THRESHOLD) {
    user.failedLoginAttempts = 0;
    user.loginLockedUntil = new Date(now + LOGIN_LOCKOUT_MS);
    return true;
  }
  user.failedLoginAttempts = attempts;
  return false;
};

/**
 * Reset the failed-attempt state after a successful sign-in.
 * @returns {boolean} true when something changed (so the caller knows to save).
 */
const clearFailedLogins = (user) => {
  const changed = Boolean(Number(user.failedLoginAttempts) || user.loginLockedUntil);
  user.failedLoginAttempts = 0;
  user.loginLockedUntil = null;
  return changed;
};

module.exports = {
  buildClientIdentifier,
  clearFailedLogins,
  createRateLimiter,
  getRateLimitKey,
  isLoginLocked,
  LOGIN_LOCKOUT_MS,
  LOGIN_LOCKOUT_THRESHOLD,
  recordFailedLogin,
};
