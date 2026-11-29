const test = require("node:test");
const assert = require("node:assert/strict");

const {
  buildClientIdentifier,
  clearFailedLogins,
  createRateLimiter,
  getRateLimitKey,
  isLoginLocked,
  LOGIN_LOCKOUT_MS,
  LOGIN_LOCKOUT_THRESHOLD,
  recordFailedLogin,
} = require("../utils/securityUtils");

test("buildClientIdentifier combines scope ip and identifier", () => {
  assert.equal(
    buildClientIdentifier({ scope: "login", ip: "127.0.0.1", identifier: "user@example.com" }),
    "login:127.0.0.1:user@example.com",
  );
});

test("getRateLimitKey falls back to request ip", () => {
  const key = getRateLimitKey({
    req: { ip: "10.0.0.8", headers: {} },
    identifier: "visitor@example.com",
    scope: "reset",
  });

  assert.equal(key, "reset:10.0.0.8:visitor@example.com");
});

test("createRateLimiter blocks requests after max within the same window", () => {
  const limiter = createRateLimiter({
    windowMs: 1000,
    max: 2,
    getKey: ({ identifier }) => identifier,
  });

  assert.equal(limiter.hit({ identifier: "login", now: 100 }).allowed, true);
  assert.equal(limiter.hit({ identifier: "login", now: 200 }).allowed, true);
  assert.equal(limiter.hit({ identifier: "login", now: 300 }).allowed, false);
});

test("createRateLimiter resets after the window passes", () => {
  const limiter = createRateLimiter({
    windowMs: 1000,
    max: 1,
    getKey: ({ identifier }) => identifier,
  });

  assert.equal(limiter.hit({ identifier: "otp", now: 100 }).allowed, true);
  assert.equal(limiter.hit({ identifier: "otp", now: 200 }).allowed, false);
  assert.equal(limiter.hit({ identifier: "otp", now: 1201 }).allowed, true);
});

// Audit H2: X-Forwarded-For is client-controlled. Keying limits on it let an attacker
// send a new fake IP with every request and never hit the limit. Express's req.ip
// only honours forwarded headers from proxies configured via "trust proxy".
test("getRateLimitKey ignores a client-supplied X-Forwarded-For header", () => {
  const key = getRateLimitKey({
    req: { ip: "10.0.0.8", headers: { "x-forwarded-for": "203.0.113.9" } },
    identifier: "admin@example.com",
    scope: "auth",
  });

  assert.equal(key, "auth:10.0.0.8:admin@example.com");
});

test("recordFailedLogin locks the account once the threshold is reached", () => {
  const user = { failedLoginAttempts: 0, loginLockedUntil: null };
  const now = 1_000_000;

  for (let attempt = 1; attempt < LOGIN_LOCKOUT_THRESHOLD; attempt += 1) {
    assert.equal(recordFailedLogin(user, now), false);
    assert.equal(user.failedLoginAttempts, attempt);
  }

  assert.equal(recordFailedLogin(user, now), true);
  assert.equal(user.failedLoginAttempts, 0);
  assert.equal(new Date(user.loginLockedUntil).getTime(), now + LOGIN_LOCKOUT_MS);
  assert.equal(isLoginLocked(user, now + LOGIN_LOCKOUT_MS - 1), true);
  assert.equal(isLoginLocked(user, now + LOGIN_LOCKOUT_MS + 1), false);
});

test("clearFailedLogins resets the counter and reports whether anything changed", () => {
  const user = { failedLoginAttempts: 3, loginLockedUntil: null };

  assert.equal(clearFailedLogins(user), true);
  assert.equal(user.failedLoginAttempts, 0);
  assert.equal(user.loginLockedUntil, null);
  assert.equal(clearFailedLogins(user), false);
});
