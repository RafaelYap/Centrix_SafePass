// Rules for password-stage sign-in tokens (middleware/authMiddleware.js).
const test = require("node:test");
const assert = require("node:assert/strict");

process.env.JWT_SECRET = process.env.JWT_SECRET || "session-stage-test-secret";
const { isSessionVerified, markSessionVerified } = require("../middleware/authMiddleware");

const NOW = Date.UTC(2026, 11, 13, 8, 0, 0);
const passwordToken = (jti, expSeconds = NOW / 1000 + 3600) => ({ userId: "u1", stage: "password", jti, exp: expSeconds });

test("tokens without a password stage count as verified (older sessions, Google/Apple, passkeys)", () => {
  assert.equal(isSessionVerified({}, { userId: "u1" }, NOW), true);
  assert.equal(isSessionVerified({}, { userId: "u1", stage: "verified" }, NOW), true);
});

test("a password-stage token is blocked until it is marked verified", () => {
  const user = { verifiedSessions: [] };
  const token = passwordToken("a");
  assert.equal(isSessionVerified(user, token, NOW), false);
  assert.equal(markSessionVerified(user, token, NOW), true);
  assert.equal(isSessionVerified(user, token, NOW), true);
  assert.equal(isSessionVerified(user, passwordToken("other"), NOW), false);
});

test("a verified session stops working when its token would have expired", () => {
  const user = { verifiedSessions: [] };
  const token = passwordToken("a", NOW / 1000 + 60);
  markSessionVerified(user, token, NOW);
  assert.equal(isSessionVerified(user, token, NOW + 59_000), true);
  assert.equal(isSessionVerified(user, token, NOW + 61_000), false);
});

test("marking prunes expired sessions, ignores duplicates and keeps at most 20", () => {
  const user = { verifiedSessions: [{ id: "old", expiresAt: new Date(NOW - 1000) }] };
  for (let index = 0; index < 25; index += 1) markSessionVerified(user, passwordToken(`s${index}`), NOW);
  markSessionVerified(user, passwordToken("s24"), NOW);
  const ids = user.verifiedSessions.map((session) => session.id);
  assert.equal(ids.length, 20);
  assert.ok(!ids.includes("old"));
  assert.equal(ids.filter((id) => id === "s24").length, 1);
  assert.equal(ids[ids.length - 1], "s24");
});

test("tokens that are not password-stage, or have no id, are never recorded", () => {
  const user = { verifiedSessions: [] };
  assert.equal(markSessionVerified(user, { userId: "u1", stage: "verified", jti: "x" }, NOW), false);
  assert.equal(markSessionVerified(user, { userId: "u1", stage: "password" }, NOW), false);
  assert.equal(isSessionVerified(user, { userId: "u1", stage: "password" }, NOW), false);
  assert.deepEqual(user.verifiedSessions, []);
});
