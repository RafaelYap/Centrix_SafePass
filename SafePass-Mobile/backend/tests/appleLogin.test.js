// Audit H1 — Sign in with Apple.
// Before the fix: (1) Apple's signing key was imported with Buffer JWK fields, which Node
// rejects (ERR_CRYPTO_INVALID_JWK), so every Apple sign-in failed; and (2) once that is
// fixed, a token without an `email` claim made `User.findOne({ email: undefined })`
// match the first user in the database (Mongoose drops undefined filter keys), linking
// the attacker's Apple ID to that account. These tests sign real RS256 tokens with a
// local key pair served as a fake Apple JWKS.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");

process.env.JWT_SECRET = process.env.JWT_SECRET || "apple-test-secret";
process.env.APPLE_CLIENT_ID = "com.sapphire.centrixsafepass";

const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const KEY_ID = "test-apple-key";
const appleJwk = { ...publicKey.export({ format: "jwk" }), kid: KEY_ID, alg: "RS256", use: "sig" };

const users = [];

// Mirrors Mongoose: keys whose value is undefined are removed, so `{ email: undefined }`
// becomes `{}` and matches the first document.
const matches = (user, query) =>
  Object.entries(query)
    .filter(([, value]) => value !== undefined)
    .every(([key, value]) => user[key] === value);

class UserMock {
  constructor(data = {}) {
    Object.assign(this, data);
  }

  async save() {
    if (!users.includes(this)) users.push(this);
    return this;
  }

  toObject() {
    return { ...this };
  }

  static async findOne(query = {}) {
    return users.find((user) => matches(user, query)) || null;
  }
}

const registerMockModule = (relativePath, exportsValue) => {
  const resolvedPath = require.resolve(path.resolve(__dirname, relativePath));
  require.cache[resolvedPath] = {
    id: resolvedPath,
    filename: resolvedPath,
    loaded: true,
    exports: exportsValue,
  };
};

registerMockModule("../models/User.js", UserMock);
registerMockModule("../node_modules/axios", {
  get: async (url) => {
    assert.equal(url, "https://appleid.apple.com/auth/keys");
    return { data: { keys: [appleJwk] } };
  },
});

const { appleLogin } = require("../controllers/authController");

const signAppleToken = (claims = {}, options = {}) =>
  jwt.sign({ sub: "apple-user-001", ...claims }, privateKey, {
    algorithm: "RS256",
    keyid: KEY_ID,
    audience: process.env.APPLE_CLIENT_ID,
    issuer: "https://appleid.apple.com",
    expiresIn: "5m",
    ...options,
  });

const callAppleLogin = async (body) => {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  await appleLogin({ body }, res);
  return res;
};

const seedUser = (data) => {
  const user = new UserMock(data);
  users.push(user);
  return user;
};

test.beforeEach(() => {
  users.length = 0;
});

test("Apple token without an email cannot sign in as an existing account", async () => {
  const admin = seedUser({ _id: "admin-1", email: "admin@example.com", role: "admin" });

  const res = await callAppleLogin({ identityToken: signAppleToken() });

  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, "SOCIAL_ACCOUNT_NOT_LINKED");
  assert.equal(res.body.token, undefined);
  assert.equal(admin.appleId, undefined);
});

test("Apple token cannot claim an existing account by matching its email", async () => {
  const staff = seedUser({ _id: "staff-1", email: "staff@example.com", role: "staff" });

  const res = await callAppleLogin({
    identityToken: signAppleToken({ email: "staff@example.com", email_verified: true }),
  });

  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, "SOCIAL_ACCOUNT_NOT_LINKED");
  assert.equal(staff.appleId, undefined);
  assert.equal(users.length, 1);
});

test("a linked Apple ID signs in to its own account", async () => {
  seedUser({ _id: "admin-1", email: "admin@example.com", role: "admin" });
  seedUser({ _id: "visitor-1", email: "visitor@example.com", role: "visitor", appleId: "apple-user-001" });

  const res = await callAppleLogin({ identityToken: signAppleToken() });

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.user._id, "visitor-1");
  assert.equal(res.body.user.password, undefined);
  const decoded = jwt.verify(res.body.token, process.env.JWT_SECRET);
  assert.equal(decoded.userId, "visitor-1");
});

test("Apple token issued for another app is rejected", async () => {
  seedUser({ _id: "visitor-1", email: "visitor@example.com", role: "visitor", appleId: "apple-user-001" });

  const res = await callAppleLogin({
    identityToken: signAppleToken({}, { audience: "com.someone.else" }),
  });

  assert.equal(res.statusCode, 401);
});
