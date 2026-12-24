const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "integration-test-secret";
process.env.ARDUINO_DEVICE_KEY =
  process.env.ARDUINO_DEVICE_KEY || "integration-test-device-key";
process.env.NODE_ENV = "test";
process.env.ALLOW_SENSITIVE_DEBUG_LOGS = "false";
// Phone codes go to the log (the app's local-test mode, which only works against a
// local safepass_local_test database). Mongo itself is mocked below.
process.env.PHONE_OTP_BACKEND_LOG_MODE = "true";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/safepass_local_test";

mongoose.connect = async () => mongoose.connection;
const VisitorModel = require("../models/Visitor.js");
mongoose.connection.readyState = 1;

const state = {
  users: [],
  settings: null,
  accessLogCreates: [],
  accessLogSaves: [],
};

const cloneUserRecord = (record) => ({
  _id: record._id,
  email: record.email,
  username: record.username,
  password: record.password,
  role: record.role,
  status: record.status,
  isVerified: record.isVerified,
  firstName: record.firstName,
  lastName: record.lastName,
  phone: record.phone,
  department: record.department || "",
  position: record.position || "",
  employeeId: record.employeeId || "",
  visitorId: record.visitorId || null,
  nfcCardId: record.nfcCardId || null,
  passwordResetOtpHash: record.passwordResetOtpHash || "",
  passwordResetExpiresAt: record.passwordResetExpiresAt || null,
  passwordResetAttempts: record.passwordResetAttempts || 0,
  passwordResetVerifiedAt: record.passwordResetVerifiedAt || null,
  verificationOtpHash: record.verificationOtpHash || "",
  verificationOtpExpiresAt: record.verificationOtpExpiresAt || null,
  verificationOtpAttempts: record.verificationOtpAttempts || 0,
  verificationTokenHash: record.verificationTokenHash || "",
  verificationExpiresAt: record.verificationExpiresAt || null,
  verifiedAt: record.verifiedAt || null,
  trustedDeviceToken: record.trustedDeviceToken || "",
  trustedDeviceExpiresAt: record.trustedDeviceExpiresAt || null,
  createdAt: record.createdAt || new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: record.updatedAt || new Date("2026-01-01T00:00:00.000Z"),
  isActive: record.isActive !== false,
  verifiedSessions: record.verifiedSessions || [],
  verifiedEmail: record.verifiedEmail || undefined,
  verificationEmail: record.verificationEmail || undefined,
  pendingVerificationEmail: record.pendingVerificationEmail || undefined,
  verifiedPhone: record.verifiedPhone || undefined,
  sessionsRevokedAt: record.sessionsRevokedAt || null,
  contactSetupApprovedBy: record.contactSetupApprovedBy || undefined,
  contactSetupApprovedAt: record.contactSetupApprovedAt || undefined,
  contactSetupExpiresAt: record.contactSetupExpiresAt || undefined,
  failedLoginAttempts: record.failedLoginAttempts || 0,
  loginLockedUntil: record.loginLockedUntil || null,
});

const persistDoc = (doc) => {
  const normalized = cloneUserRecord(doc);
  const index = state.users.findIndex((item) => item._id === normalized._id);
  if (index >= 0) {
    state.users[index] = normalized;
  } else {
    state.users.push(normalized);
  }
};

const createUserDoc = (record) => {
  const doc = cloneUserRecord(record);

  doc.comparePassword = async (candidatePassword) => candidatePassword === doc.password;
  doc.save = async () => {
    doc.updatedAt = new Date();
    persistDoc(doc);
    return doc;
  };
  doc.toObject = () => ({ ...doc });
  doc.set = (updates) => Object.assign(doc, updates);

  return doc;
};

const findStoredUser = (predicate) => {
  const record = state.users.find(predicate);
  return record ? createUserDoc(record) : null;
};

class UserMock {
  constructor(data = {}) {
    Object.assign(this, cloneUserRecord(data));
    this._id = this._id || `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  }

  async comparePassword(candidatePassword) {
    return candidatePassword === this.password;
  }

  async save() {
    this.updatedAt = new Date();
    persistDoc(this);
    return this;
  }

  toObject() {
    return { ...this };
  }

  // Matches plain values, {$ne}, and $or across any fields, like the Mongo queries used here.
  static matches(user, query = {}) {
    return Object.entries(query).every(([key, value]) => {
      if (key === "$or") return value.some((condition) => UserMock.matches(user, condition));
      if (value && typeof value === "object" && !(value instanceof Date) && "$ne" in value) {
        return user[key] !== value.$ne;
      }
      return user[key] === value;
    });
  }

  static async findOne(query = {}) {
    if (query.$or && Object.keys(query).length === 1) {
      // Keep the order of $or conditions, as the login lookup relies on it.
      return query.$or.map((condition) => findStoredUser((user) => UserMock.matches(user, condition))).find(Boolean) || null;
    }
    return findStoredUser((user) => UserMock.matches(user, query)) || null;
  }

  static async updateMany(query = {}, update = {}) {
    let modifiedCount = 0;
    for (const record of state.users) {
      if (!UserMock.matches(record, query)) continue;
      for (const key of Object.keys(update.$unset || {})) delete record[key];
      Object.assign(record, update.$set || {});
      modifiedCount += 1;
    }
    return { modifiedCount };
  }

  static findById(id) {
    const getUser = () => findStoredUser((item) => item._id === id);
    return {
      // Like Mongoose: only an explicit "-password" projection drops the password.
      select: async (projection = "") => {
        const user = getUser();
        if (!user) return null;
        if (/(^|\s)-password(\s|$)/.test(String(projection))) delete user.password;
        return user;
      },
      then: (resolve, reject) => Promise.resolve(getUser()).then(resolve, reject),
    };
  }

  static async exists(query = {}) {
    return Boolean(await UserMock.findOne(query));
  }
}

class VisitorMock {
  constructor(data = {}) {
    Object.assign(this, data);
    this._id = this._id || `vis-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  }

  rejectRegistration(adminId, reason) {
    this.approvalStatus = "rejected";
    this.status = "rejected";
    this.rejectionReason = reason;
    this.rejectedBy = adminId;
  }

  async save() {
    return this;
  }

  static async countDocuments() {
    return 0;
  }

  static async findByIdAndUpdate(id, { $set }) {
    const visitor = await this.findById(id);
    return visitor && Object.assign(visitor, $set);
  }

  static async findById(id) {
    if (id === "visitor-nonexistent") return null;
    return new VisitorMock({
      _id: id,
      fullName: "Test Visitor",
      email: "visitor.test@example.com",
      status: "pending",
      approvalStatus: "pending",
      assignedOffice: "Registrar",
      visitDate: new Date(),
      visitTime: new Date(),
    });
  }
}

const AppSettingsMock = {
  findOneAndUpdate: async (_query, update = {}, _options = {}) => {
    const base =
      state.settings || {
        key: "system",
        maintenanceMode: false,
        emailNotifications: true,
        smsAlerts: true,
        sessionTimeout: "30",
        maxLoginAttempts: "5",
        autoApprove: false,
        darkMode: false,
        twoFactorAuth: false,
      };

    if (update.$setOnInsert && !state.settings) {
      state.settings = { ...base, ...update.$setOnInsert };
    }

    if (update.$set) {
      state.settings = { ...(state.settings || base), ...update.$set };
    }

    if (!state.settings) {
      state.settings = { ...base };
    }

    return {
      ...state.settings,
      toObject() {
        return { ...state.settings };
      },
    };
  },
};

class AccessLogMock {
  constructor(data) {
    this.data = data;
  }

  async save() {
    state.accessLogSaves.push(this.data);
    return this;
  }

  static async create(data) {
    state.accessLogCreates.push(data);
    return data;
  }
}

class NotificationMock {
  constructor(data) {
    Object.assign(this, data);
  }

  async save() {
    return this;
  }

  static async updateOne() { return { upsertedCount: 1 }; }

  static async create(data) {
    return new NotificationMock(data);
  }
}

const AttendanceRecordMock = {
  find: () => ({
    sort: () => ({
      limit: async () => [],
    }),
  }),
  findOne: async () => null,
  create: async (data) => data,
};
const VisitorMovementLogMock = {
  find: () => ({
    sort: () => ({
      limit: async () => [],
    }),
  }),
  findOne: async () => null,
  create: async (data) => data,
};
const NfcCheckpointMock = {
  // Mirrors a Mongoose query: awaitable directly or via .lean().
  findOne: () => ({
    lean: async () => null,
    then: (resolve, reject) => Promise.resolve(null).then(resolve, reject),
  }),
  find: () => ({
    sort: async () => [],
  }),
};
const SmsNotificationLogMock = {
  create: async (data) => data,
};
const CounterMock = {
  findOneAndUpdate: async () => ({ sequence: 1 }),
};

const registerMockModule = (relativePath, exportsValue) => {
  const resolvedPath = path.resolve(__dirname, relativePath);
  require.cache[resolvedPath] = {
    id: resolvedPath,
    filename: resolvedPath,
    loaded: true,
    exports: exportsValue,
  };
};

registerMockModule("../models/User.js", UserMock);
registerMockModule("../models/AppSettings.js", AppSettingsMock);
registerMockModule("../models/AccessLog.js", AccessLogMock);
registerMockModule("../models/Notification.js", NotificationMock);
registerMockModule("../models/Visitor.js", VisitorMock);
registerMockModule("../models/AttendanceRecord.js", AttendanceRecordMock);
registerMockModule("../models/VisitorMovementLog.js", VisitorMovementLogMock);
registerMockModule("../models/NfcCheckpoint.js", NfcCheckpointMock);
registerMockModule("../models/SmsNotificationLog.js", SmsNotificationLogMock);
registerMockModule("../models/Counter.js", CounterMock);
registerMockModule("../models/PushDevice.js", {});

const app = require("../server");

let server;
let baseUrl;

const requestJson = async (route, { method = "GET", body, headers = {} } = {}) => {
  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers: {
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await response.text();
  let parsedBody = {};
  try {
    parsedBody = text ? JSON.parse(text) : {};
  } catch {
    parsedBody = { raw: text };
  }

  return {
    status: response.status,
    headers: response.headers,
    body: parsedBody,
  };
};

test.before(async () => {
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

test.beforeEach(() => {
  state.users = [];
  state.settings = null;
  state.accessLogCreates = [];
  state.accessLogSaves = [];
});

test("API sends security headers and limits browser origins", async () => {
  const allowed = await requestJson("/api/health", {
    headers: { Origin: "https://siaacentrixsafepass.com" },
  });
  assert.equal(
    allowed.headers.get("access-control-allow-origin"),
    "https://siaacentrixsafepass.com",
  );
  assert.equal(allowed.headers.get("x-content-type-options"), "nosniff");
  assert.equal(allowed.headers.get("x-frame-options"), "DENY");
  assert.equal(allowed.headers.get("x-powered-by"), null);

  const blocked = await requestJson("/api/health", {
    headers: { Origin: "https://untrusted.example" },
  });
  assert.equal(blocked.headers.get("access-control-allow-origin"), null);
});

test("CORS allows approved web origins and rejects unknown origins", async () => {
  const allowedResponse = await requestJson("/api/test", {
    headers: { Origin: "https://siaacentrixsafepass.com" },
  });
  const localDevelopmentResponse = await requestJson("/api/test", {
    headers: { Origin: "http://192.168.1.25:19006" },
  });
  const rejectedResponse = await requestJson("/api/test", {
    headers: { Origin: "https://malicious.example" },
  });
  const unconfiguredPreviewResponse = await requestJson("/api/test", {
    headers: { Origin: "https://safepass-untrusted-preview.vercel.app" },
  });

  assert.equal(allowedResponse.status, 200);
  assert.equal(
    allowedResponse.headers.get("access-control-allow-origin"),
    "https://siaacentrixsafepass.com",
  );
  assert.equal(localDevelopmentResponse.status, 200);
  assert.equal(
    localDevelopmentResponse.headers.get("access-control-allow-origin"),
    "http://192.168.1.25:19006",
  );
  assert.equal(rejectedResponse.status, 403);
  assert.equal(rejectedResponse.headers.get("access-control-allow-origin"), null);
  assert.equal(rejectedResponse.body.error, "Origin is not allowed");
  assert.equal(unconfiguredPreviewResponse.status, 403);
});

test("request limits reject oversized ordinary JSON but allow image-route parsing", async () => {
  const oversizedValue = "x".repeat(1024 * 1024 + 1);
  const ordinaryResponse = await requestJson("/api/login", {
    method: "POST",
    body: { email: "large@example.com", password: oversizedValue },
  });
  const imageRouteResponse = await requestJson("/api/appointments/id-ocr/validate", {
    method: "POST",
    body: { idType: "School ID", imageUri: oversizedValue },
  });

  assert.equal(ordinaryResponse.status, 413);
  assert.equal(ordinaryResponse.body.error, "Request body is too large");
  assert.equal(imageRouteResponse.status, 401);
});

test("malformed JSON returns a client error without exposing parser details", async () => {
  const response = await fetch(`${baseUrl}/api/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: '{email:invalid}',
  });

  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "Invalid JSON body" });
});

test("public health response omits internal configuration and diagnostics", async () => {
  const response = await requestJson("/api/health");

  assert.equal(response.status, 200);
  assert.equal(response.body.status, "OK");
  assert.equal(response.body.success, true);
  assert.equal(response.body.service, "SafePass API");
  assert.equal(typeof response.body.timestamp, "string");
  assert.deepEqual(
    Object.keys(response.body).sort(),
    ["service", "status", "success", "timestamp"],
  );
});

test("login returns the same error for unknown users and wrong passwords", async () => {
  persistDoc({
    _id: "user-1",
    email: "known@example.com",
    username: "knownuser",
    password: "CorrectPass123",
    role: "visitor",
    status: "active",
    isVerified: true,
    firstName: "Known",
    lastName: "User",
  });

  const unknownUserResponse = await requestJson("/api/login", {
    method: "POST",
    body: { email: "missing@example.com", password: "WrongPass123" },
  });
  const wrongPasswordResponse = await requestJson("/api/login", {
    method: "POST",
    body: { email: "known@example.com", password: "WrongPass123" },
  });

  assert.equal(unknownUserResponse.status, 401);
  assert.equal(wrongPasswordResponse.status, 401);
  assert.equal(
    unknownUserResponse.body.error,
    wrongPasswordResponse.body.error,
  );
});

test("login rate limiting blocks repeated failed attempts", async () => {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const response = await requestJson("/api/login", {
      method: "POST",
      body: { email: "ratelimit@example.com", password: "WrongPass123" },
    });

    if (attempt < 5) {
      assert.equal(response.status, 401);
    } else {
      assert.equal(response.status, 429);
      assert.match(response.body.message, /Too many login attempts/i);
    }
  }
});

test("password reset rejects unavailable email delivery instead of simulating success", async () => {
  persistDoc({
    _id: "user-2",
    email: "visitor@example.com",
    username: "visitoruser",
    password: "CorrectPass123",
    role: "visitor",
    status: "active",
    isVerified: true,
    firstName: "Visitor",
    lastName: "Account",
  });

  const existingResponse = await requestJson("/api/auth/request-password-reset", {
    method: "POST",
    body: { email: "visitor@example.com" },
  });
  const missingResponse = await requestJson("/api/auth/request-password-reset", {
    method: "POST",
    body: { email: "missing@example.com" },
  });

  assert.equal(existingResponse.status, 500);
  assert.equal(missingResponse.status, 200);
});

test("passkey enrollment and 2FA routes are registered and require authentication", async () => {
  const passkeyResponse = await requestJson("/api/webauthn/register/options", {
    method: "POST",
    body: { email: "visitor@example.com" },
  });
  const twoFaResponse = await requestJson("/api/auth/enable-2fa", {
    method: "POST",
  });

  assert.equal(passkeyResponse.status, 401);
  assert.equal(twoFaResponse.status, 401);
});

test("trusted-device verification requires the matching server-issued token", async () => {
  const trustedDeviceToken = "trusted-device-token-for-test";
  persistDoc({
    _id: "trusted-user-1",
    email: "trusted@example.com",
    username: "trusteduser",
    password: "TrustedPass123",
    role: "student",
    status: "active",
    firstName: "Trusted",
    lastName: "User",
    trustedDeviceToken: crypto.createHash("sha256").update(trustedDeviceToken).digest("hex"),
    trustedDeviceExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  const token = jwt.sign({ userId: "trusted-user-1" }, process.env.JWT_SECRET, {
    expiresIn: "1h",
  });

  const acceptedResponse = await requestJson("/api/auth/verify-trusted-device", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: { trustedDeviceToken },
  });
  const rejectedResponse = await requestJson("/api/auth/verify-trusted-device", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: { trustedDeviceToken: "wrong-token" },
  });

  assert.equal(acceptedResponse.status, 200);
  assert.equal(acceptedResponse.body.success, true);
  assert.equal(rejectedResponse.status, 401);
  assert.equal(rejectedResponse.body.success, false);
});

test("admin settings can be updated and then read back through the API", async () => {
  persistDoc({
    _id: "admin-1",
    email: "admin@example.com",
    username: "adminuser",
    password: "AdminPass123",
    role: "admin",
    status: "active",
    isVerified: true,
    firstName: "Admin",
    lastName: "User",
  });

  const token = jwt.sign({ userId: "admin-1" }, process.env.JWT_SECRET, {
    expiresIn: "1h",
  });

  const updateResponse = await requestJson("/api/admin/settings", {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}` },
    body: {
      maintenanceMode: true,
      emailNotifications: false,
      sessionTimeout: 45,
      backupFrequency: "weekly",
    },
  });

  assert.equal(updateResponse.status, 200);
  assert.equal(updateResponse.body.settings.maintenanceMode, true);
  assert.equal(updateResponse.body.settings.emailNotifications, false);
  assert.equal(updateResponse.body.settings.sessionTimeout, "45");
  assert.equal("backupFrequency" in updateResponse.body.settings, false);

  const fetchResponse = await requestJson("/api/admin/settings", {
    headers: { Authorization: `Bearer ${token}` },
  });

  assert.equal(fetchResponse.status, 200);
  assert.equal(fetchResponse.body.settings.maintenanceMode, true);
  assert.equal(fetchResponse.body.settings.emailNotifications, false);
  assert.equal(fetchResponse.body.settings.sessionTimeout, "45");
  assert.equal("backupFrequency" in fetchResponse.body.settings, false);
});

test("admin health does not claim an unmonitored NFC reader is active", async () => {
  persistDoc({
    _id: "admin-health", email: "health-admin@example.com", username: "healthadmin",
    password: "AdminPass123", role: "admin", status: "active", isVerified: true,
  });
  const token = jwt.sign({ userId: "admin-health" }, process.env.JWT_SECRET, { expiresIn: "1h" });
  const response = await requestJson("/api/admin/health", {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(response.status, 200);
  assert.equal(response.body.health.nfcService, "Not monitored");
});

test("admin activity monitor filters events before applying its recent limit", async () => {
  persistDoc({
    _id: "admin-monitor", email: "monitor-admin@example.com", username: "monitoradmin",
    password: "AdminPass123", role: "admin", status: "active", isVerified: true,
  });
  const token = jwt.sign({ userId: "admin-monitor" }, process.env.JWT_SECRET, { expiresIn: "1h" });
  const originalFind = AccessLogMock.find;
  let query;
  let requestedLimit;
  AccessLogMock.find = (filter) => {
    query = filter;
    const chain = {
      sort: () => chain,
      limit: (value) => { requestedLimit = value; return chain; },
      populate: () => chain,
      then: (resolve, reject) => Promise.resolve([{
        activityType: "visitor_appointment_request", accessType: "system",
        relatedUser: null, relatedVisitor: null,
        toObject: () => ({ activityType: "visitor_appointment_request", accessType: "system" }),
      }]).then(resolve, reject),
    };
    return chain;
  };

  try {
    const response = await requestJson("/api/admin/activities?scope=monitor&limit=100", {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.activities[0].activityType, "visitor_appointment_request");
    assert.equal(requestedLimit, 100);
    assert.ok(query.$or[0].activityType.$in.includes("visitor_appointment_request"));
    assert.deepEqual(query.$or[1].accessType.$in, ["entry", "exit"]);
  } finally {
    AccessLogMock.find = originalFind;
  }
});

test("admin backup endpoint cannot report success without a real backup", async () => {
  persistDoc({
    _id: "admin-backup", email: "backup-admin@example.com", username: "backupadmin",
    password: "AdminPass123", role: "admin", status: "active", isVerified: true,
  });
  const token = jwt.sign({ userId: "admin-backup" }, process.env.JWT_SECRET, { expiresIn: "1h" });
  const response = await requestJson("/api/admin/backup", {
    method: "POST", headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(response.status, 501);
  assert.equal(response.body.success, false);
  assert.match(response.body.message, /MongoDB Atlas/);
});

test("non-admin roles receive 403 Forbidden on admin-only routes", async () => {
  persistDoc({
    _id: "student-1",
    email: "student@example.com",
    username: "studentuser",
    password: "StudentPass123",
    role: "student",
    status: "active",
    isVerified: true,
    firstName: "Student",
    lastName: "User",
  });

  const studentToken = jwt.sign({ userId: "student-1" }, process.env.JWT_SECRET, {
    expiresIn: "1h",
  });

  const settingsResponse = await requestJson("/api/admin/settings", {
    method: "PUT",
    headers: { Authorization: `Bearer ${studentToken}` },
    body: { maintenanceMode: true },
  });
  const createStaffResponse = await requestJson("/api/admin/staff/create", {
    method: "POST",
    headers: { Authorization: `Bearer ${studentToken}` },
    body: { firstName: "Test", lastName: "Staff", email: "test.staff@example.com" },
  });
  const rejectVisitorResponse = await requestJson("/api/admin/visitors/vis-1/reject", {
    method: "PUT",
    headers: { Authorization: `Bearer ${studentToken}` },
    body: { reason: "Not allowed" },
  });

  assert.equal(settingsResponse.status, 403);
  assert.equal(createStaffResponse.status, 403);
  assert.equal(rejectVisitorResponse.status, 403);
});

test("admin can create a staff account and generates an audit log", async () => {
  persistDoc({
    _id: "admin-1",
    email: "admin@example.com",
    username: "adminuser",
    password: "AdminPass123",
    role: "admin",
    status: "active",
    isVerified: true,
    firstName: "Admin",
    lastName: "User",
  });

  const adminToken = jwt.sign({ userId: "admin-1" }, process.env.JWT_SECRET, {
    expiresIn: "1h",
  });

  const initialLogCount = state.accessLogSaves.length;

  const createResponse = await requestJson("/api/admin/staff/create", {
    method: "POST",
    headers: { Authorization: `Bearer ${adminToken}` },
    body: {
      firstName: "Maria",
      lastName: "Santos",
      email: "maria.santos@sapphire.edu",
      department: "Registrar",
      position: "Registrar Officer",
      employeeId: "STF-2026-099",
      phone: "09171234567",
    },
  });

  assert.equal(createResponse.status, 201);
  assert.equal(createResponse.body.success, true);
  assert.equal(createResponse.body.user.email, "maria.santos@sapphire.edu");
  assert.equal(createResponse.body.user.role, "staff");
  assert.equal(createResponse.body.user.department, "Registrar");

  // Verify that an audit log was created
  assert.ok(state.accessLogSaves.length > initialLogCount);
  const lastLog = state.accessLogSaves[state.accessLogSaves.length - 1];
  assert.match(lastLog.notes, /Created staff account: maria\.santos@sapphire\.edu/i);
});

test("admin can create a security guard account", async () => {
  persistDoc({
    _id: "admin-1",
    email: "admin@example.com",
    username: "adminuser",
    password: "AdminPass123",
    role: "admin",
    status: "active",
    isVerified: true,
    firstName: "Admin",
    lastName: "User",
  });

  const adminToken = jwt.sign({ userId: "admin-1" }, process.env.JWT_SECRET, {
    expiresIn: "1h",
  });

  const createGuardResponse = await requestJson("/api/admin/security/create", {
    method: "POST",
    headers: { Authorization: `Bearer ${adminToken}` },
    body: {
      firstName: "Pedro",
      lastName: "Reyes",
      email: "pedro.guard@sapphire.edu",
      phone: "09181234567",
      employeeId: "SEC-2026-088",
      position: "Security Guard",
    },
  });

  assert.equal(createGuardResponse.status, 201);
  assert.equal(createGuardResponse.body.success, true);
  assert.equal(createGuardResponse.body.user.email, "pedro.guard@sapphire.edu");
  assert.ok(["guard", "security"].includes(createGuardResponse.body.user.role));
});

test("admin staff creation rejects duplicate employeeId or email", async () => {
  persistDoc({
    _id: "admin-1",
    email: "admin@example.com",
    username: "adminuser",
    password: "AdminPass123",
    role: "admin",
    status: "active",
    isVerified: true,
    firstName: "Admin",
    lastName: "User",
  });
  persistDoc({
    _id: "existing-staff-1",
    email: "existing.staff@sapphire.edu",
    username: "existingstaff",
    employeeId: "STF-2026-001",
    role: "staff",
    status: "active",
    firstName: "Existing",
    lastName: "Staff",
  });

  const adminToken = jwt.sign({ userId: "admin-1" }, process.env.JWT_SECRET, {
    expiresIn: "1h",
  });

  const duplicateResponse = await requestJson("/api/admin/staff/create", {
    method: "POST",
    headers: { Authorization: `Bearer ${adminToken}` },
    body: {
      firstName: "New",
      lastName: "Staff",
      email: "existing.staff@sapphire.edu",
      department: "Accounting",
      employeeId: "STF-2026-001",
    },
  });

  assert.equal(duplicateResponse.status, 400);
  assert.equal(duplicateResponse.body.success, false);
});

test("admin can reject a visitor registration with reason and log activity", async () => {
  persistDoc({
    _id: "admin-1",
    email: "admin@example.com",
    username: "adminuser",
    password: "AdminPass123",
    role: "admin",
    status: "active",
    isVerified: true,
    firstName: "Admin",
    lastName: "User",
  });

  const adminToken = jwt.sign({ userId: "admin-1" }, process.env.JWT_SECRET, {
    expiresIn: "1h",
  });

  const rejectResponse = await requestJson("/api/admin/visitors/vis-test-1/reject", {
    method: "PUT",
    headers: { Authorization: `Bearer ${adminToken}` },
    body: { reason: "Incomplete identification documents provided" },
  });

  assert.equal(rejectResponse.status, 200);
  assert.equal(rejectResponse.body.success, true);
  assert.match(rejectResponse.body.message, /Visitor rejected successfully/i);
});


test("attendance feed and summary reject invalid and reversed dates before querying", async () => {
  persistDoc({ _id: "admin-dates", email: "dates@example.com", role: "admin", status: "active", isVerified: true });
  const token = jwt.sign({ userId: "admin-dates" }, process.env.JWT_SECRET, { expiresIn: "1h" });
  for (const route of ["/api/attendance", "/api/attendance/summary"]) {
    for (const query of ["dateFrom=abc", "dateFrom=2026-02-30", "dateFrom=2026-11-10&dateTo=2026-11-01"]) {
      const response = await requestJson(`${route}?${query}`, { headers: { Authorization: `Bearer ${token}` } });
      assert.equal(response.status, 400);
      assert.equal(response.body.success, false);
    }
  }
});

test("attendance summary matches the feed search and status population", async () => {
  persistDoc({ _id: "admin-summary", email: "summary@example.com", role: "admin", status: "active", isVerified: true });
  const token = jwt.sign({ userId: "admin-summary" }, process.env.JWT_SECRET, { expiresIn: "1h" });
  const originals = { find: AttendanceRecordMock.find, countDocuments: AttendanceRecordMock.countDocuments, aggregate: AttendanceRecordMock.aggregate };
  let feedQuery, summaryQuery;
  AttendanceRecordMock.find = query => {
    feedQuery = query;
    return { sort: () => ({ skip: () => ({ limit: () => ({ lean: async () => [] }) }) }) };
  };
  AttendanceRecordMock.countDocuments = async () => 0;
  AttendanceRecordMock.aggregate = async pipeline => { summaryQuery = pipeline[0].$match; return []; };
  try {
    const headers = { Authorization: `Bearer ${token}` };
    const query = "dateFrom=2026-11-01&dateTo=2026-11-10&status=late&search=Jane%20(A)&userType=student";
    assert.equal((await requestJson(`/api/attendance?${query}`, { headers })).status, 200);
    assert.equal((await requestJson(`/api/attendance/summary?${query}`, { headers })).status, 200);
    assert.deepEqual(summaryQuery, feedQuery);
    assert.equal(summaryQuery.status, "late");
    assert.ok(new RegExp(summaryQuery.$or[0].name.$regex).test("Jane (A)"));
  } finally { Object.assign(AttendanceRecordMock, originals); }
});

test("retired demo endpoint cannot create public accounts with a fixed password", async () => {
  const response = await requestJson("/api/create-demo-user", { method: "POST", body: {} });
  assert.equal(response.status, 404);
  assert.equal(state.users.length, 0);
});

const persistActiveUser = (id, role, extra = {}) => {
  persistDoc({
    _id: id,
    email: `${id}@example.com`,
    username: id,
    password: "CorrectPass123",
    role,
    status: "active",
    isVerified: true,
    firstName: "Test",
    lastName: role,
    ...extra,
  });
  return jwt.sign({ userId: id }, process.env.JWT_SECRET, { expiresIn: "1h" });
};

test("security check-in records the lobby as the first checkpoint and keeps the assigned office", async (t) => {
  const now = new Date();
  const visitor = new VisitorModel({
    fullName: "Lobby Test Visitor",
    email: "lobby-visitor@example.com",
    requestCategory: "appointment",
    approvalFlow: "staff",
    appointmentStatus: "approved",
    approvalStatus: "approved",
    status: "approved",
    assignedOffice: "Registrar",
    appointmentDepartment: "Registrar",
    visitDate: now,
    visitTime: now,
  });
  t.mock.method(VisitorMock, "findById", async () => visitor);
  t.mock.method(visitor, "save", async () => visitor);
  const attendance = { _id: "lobby-attendance", save: async () => {} };
  t.mock.method(AttendanceRecordMock, "findOne", () => ({
    sort: async () => attendance,
  }));
  const token = persistActiveUser("lobby-guard", "security");
  const result = await requestJson(`/api/visitors/${visitor._id}/checkin`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}` },
  });

  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.visitor.status, "checked_in");
  assert.equal(result.body.visitor.currentLocation.office, "Lobby");
  assert.equal(result.body.visitor.currentLocation.floor, "ground");
  assert.equal(result.body.visitor.assignedOffice, "Registrar");
  assert.equal(attendance.checkpointIn, "lobby");
  assert.equal(attendance.checkpointHistory[0].office, "Lobby");
  assert.equal(state.accessLogSaves[0].location, "Lobby");
});

test("visitors can confirm a staff proposal even with a later appointment, and all guards can see it", async (t) => {
  const visitDate = new Date(Date.now() + 7 * 86400000);
  const visitTime = new Date(visitDate);
  const proposed = new VisitorModel({
    fullName: "Test Visitor",
    email: "proposal@example.com",
    requestCategory: "appointment",
    approvalFlow: "staff",
    appointmentStatus: "pending",
    visitDate,
    visitTime,
  });
  proposed.adjustAppointment(null, { visitDate, visitTime });
  const later = new VisitorModel({
    email: proposed.email,
    requestCategory: "appointment",
    appointmentStatus: "pending",
    visitDate: new Date(visitDate.getTime() + 86400000),
    visitTime: new Date(visitTime.getTime() + 86400000),
  });
  const appointments = [proposed, later];
  t.mock.method(proposed, "save", async () => proposed);
  t.mock.method(VisitorMock, "findById", (id) => ({
    populate() { return this; },
    then(resolve, reject) {
      return Promise.resolve(appointments.find((record) => String(record._id) === String(id))).then(resolve, reject);
    },
  }));
  const visitorsQuery = (query) => ({
    sort() { return this; },
    limit() { return this; },
    skip() { return this; },
    populate() { return this; },
    lean: async () => appointments.filter((record) => !query.status || record.status === query.status),
  });
  VisitorMock.find = visitorsQuery;
  t.mock.method(VisitorMock, "countDocuments", async (query) => (await visitorsQuery(query).lean()).length);
  UserMock.find = () => ({ select() { return this; }, lean: async () => [], then: (resolve) => resolve([]) });
  t.after(() => {
    delete VisitorMock.find;
    delete UserMock.find;
  });

  const visitorToken = persistActiveUser("proposal-owner", "visitor", { visitorId: proposed._id });
  const strangerToken = persistActiveUser("proposal-stranger", "visitor");
  const guardTokens = [
    persistActiveUser("proposal-guard", "guard"),
    persistActiveUser("proposal-security", "security"),
  ];
  const authorization = (token) => ({ Authorization: `Bearer ${token}` });
  const accept = (token, body) => requestJson(`/api/visitors/${proposed._id}/appointment/accept-adjustment`, {
    method: "PUT",
    headers: authorization(token),
    body,
  });
  const schedule = { visitDate, visitTime };
  assert.equal((await accept(strangerToken, schedule)).status, 403);
  assert.equal((await accept(visitorToken, { ...schedule, visitDate: later.visitDate })).status, 409);
  assert.equal(proposed.appointmentStatus, "adjustment_pending");

  const result = await accept(visitorToken, schedule);
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.visitor.appointmentStatus, "adjusted");
  assert.equal(result.body.visitor.status, "approved");
  assert.equal(result.body.visitor.visitDate, visitDate.toISOString());
  assert.equal(later.appointmentStatus, "pending");
  for (const token of guardTokens) {
    const list = await requestJson("/api/visitors?status=approved", { headers: authorization(token) });
    assert.equal(list.status, 200, JSON.stringify(list.body));
    assert.ok(list.body.visitors.some((record) => record._id === String(proposed._id)));
  }
});

// Audit H2 — the limiter used to key on X-Forwarded-For, so a new fake IP per request
// gave unlimited password guesses.
test("login rate limiting cannot be bypassed by rotating X-Forwarded-For", async () => {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const response = await requestJson("/api/login", {
      method: "POST",
      headers: { "X-Forwarded-For": `198.51.100.${attempt + 1}` },
      body: { email: "spoofed.ip@example.com", password: "WrongPass123" },
    });

    assert.equal(response.status, attempt < 5 ? 401 : 429, `attempt ${attempt + 1}`);
  }
});

test("a locked account is refused even with the correct password", async () => {
  persistActiveUser("locked-staff", "staff", {
    loginLockedUntil: new Date(Date.now() + 10 * 60 * 1000),
  });

  const response = await requestJson("/api/login", {
    method: "POST",
    body: { email: "locked-staff@example.com", password: "CorrectPass123" },
  });

  assert.equal(response.status, 429);
  assert.equal(response.body.token, undefined);
});

test("failed logins are counted on the account itself", async () => {
  persistActiveUser("counted-staff", "staff");

  const response = await requestJson("/api/login", {
    method: "POST",
    body: { email: "counted-staff@example.com", password: "WrongPass123" },
  });

  assert.equal(response.status, 401);
  const stored = state.users.find((user) => user._id === "counted-staff");
  assert.equal(stored.failedLoginAttempts, 1);
});

// Audit M1 — any signed-in account (visitors can self-register) could post office taps
// and rewrite other visitors' movement and access records.
test("visitor accounts cannot submit NFC office taps", async () => {
  const visitorToken = persistActiveUser("tap-visitor", "visitor");

  const response = await requestJson("/api/nfc/office-tap", {
    method: "POST",
    headers: { Authorization: `Bearer ${visitorToken}` },
    body: { visitorId: "vis-1", checkpointId: "registrar", office: "Registrar" },
  });

  assert.equal(response.status, 403);
});

test("security staff still reach the office-tap handler", async () => {
  const securityToken = persistActiveUser("tap-security", "security");

  const response = await requestJson("/api/nfc/office-tap", {
    method: "POST",
    headers: { Authorization: `Bearer ${securityToken}` },
    body: {},
  });

  assert.equal(response.status, 400);
  assert.equal(response.body.code, "MISSING_VISITOR_CARD");
});

test("office tap rejects a visitorId that is not a plain id string", async () => {
  const response = await requestJson("/api/nfc/office-tap", {
    method: "POST",
    headers: { "x-device-key": process.env.ARDUINO_DEVICE_KEY },
    body: { visitorId: { $ne: null }, checkpointId: "registrar", office: "Registrar" },
  });

  assert.equal(response.status, 400);
  assert.equal(response.body.code, "INVALID_VISITOR_ID");
});

// Audit M3 — any signed-in account could send mail to any address from the academy's
// mail account with caller-written text.
test("approval and rejection emails require a staff role", async () => {
  const visitorToken = persistActiveUser("mail-visitor", "visitor");

  for (const route of ["/api/emails/send-approval", "/api/emails/send-rejection"]) {
    const response = await requestJson(route, {
      method: "POST",
      headers: { Authorization: `Bearer ${visitorToken}` },
      body: { to: "victim@example.com", visitorName: "Victim", reason: "x" },
    });
    assert.equal(response.status, 403, route);
  }
});

test("approval and rejection emails need a visitorId instead of a caller-chosen recipient", async () => {
  const staffToken = persistActiveUser("mail-staff", "staff");

  for (const route of ["/api/emails/send-approval", "/api/emails/send-rejection"]) {
    const response = await requestJson(route, {
      method: "POST",
      headers: { Authorization: `Bearer ${staffToken}` },
      body: { to: "anyone@example.com", visitorName: "Anyone" },
    });
    assert.equal(response.status, 400, route);
  }
});


// ---- Sign-in verification must be enforced by the server, not only by the app ----
// A password alone used to return a token that opened every API, admin included,
// so the phone/email code step could be skipped by calling the API directly.

const loginWithPassword = async (email, password = "CorrectPass123") =>
  requestJson("/api/login", { method: "POST", body: { email, password } });

const captureLoggedOtp = async (action) => {
  const original = console.log;
  let code = null;
  console.log = (...args) => {
    const match = /OTP\s*:\s*(\d{6})/.exec(args.join(" "));
    if (match) code = match[1];
  };
  try {
    const response = await action();
    return { response, code };
  } finally {
    console.log = original;
  }
};

test("a password-only login token cannot open protected APIs", async () => {
  persistActiveUser("stage-admin", "admin", { phone: "09171230001" });

  const login = await loginWithPassword("stage-admin@example.com");
  assert.equal(login.status, 200);
  assert.ok(login.body.token);
  assert.equal(login.body.verificationRequired, true);

  for (const route of ["/api/profile", "/api/admin/users", "/api/admin/stats"]) {
    const response = await requestJson(route, { headers: { Authorization: `Bearer ${login.body.token}` } });
    assert.equal(response.status, 401, route);
    assert.equal(response.body.code, "VERIFICATION_REQUIRED", route);
  }
});

test("the account's own phone code upgrades the login token, including for older app versions", async () => {
  persistActiveUser("stage-guard", "security", { phone: "09171230002" });
  const login = await loginWithPassword("stage-guard@example.com");

  // Older installed apps request the code without a token and send it as tempToken.
  const { code } = await captureLoggedOtp(() =>
    requestJson("/api/auth/request-otp", { method: "POST", body: { phoneNumber: "09171230002" } }));
  assert.match(code, /^\d{6}$/);

  const verify = await requestJson("/api/auth/verify-otp", {
    method: "POST",
    body: { phoneNumber: "09171230002", otpCode: code, tempToken: login.body.token },
  });
  assert.equal(verify.status, 200);
  assert.equal(verify.body.verified, true);
  assert.ok(verify.body.token, "a fresh verified token is returned");

  for (const token of [verify.body.token, login.body.token]) {
    const profile = await requestJson("/api/profile", { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(profile.status, 200);
  }
});

test("a code sent to a different phone number cannot verify someone else's sign-in", async () => {
  persistActiveUser("stage-victim", "admin", { phone: "09171230003" });
  const login = await loginWithPassword("stage-victim@example.com");

  const { code } = await captureLoggedOtp(() =>
    requestJson("/api/auth/request-otp", { method: "POST", body: { phoneNumber: "09179999999" } }));
  const verify = await requestJson("/api/auth/verify-otp", {
    method: "POST",
    headers: { Authorization: `Bearer ${login.body.token}` },
    body: { phoneNumber: "09179999999", otpCode: code, tempToken: login.body.token },
  });
  assert.equal(verify.status, 403);
  assert.equal(verify.body.token, undefined);

  const profile = await requestJson("/api/profile", { headers: { Authorization: `Bearer ${login.body.token}` } });
  assert.equal(profile.status, 401);
});

test("a signed-in request for a code to another number is refused up front", async () => {
  persistActiveUser("stage-staff", "staff", { phone: "09171230004" });
  const login = await loginWithPassword("stage-staff@example.com");
  const response = await requestJson("/api/auth/request-otp", {
    method: "POST",
    headers: { Authorization: `Bearer ${login.body.token}` },
    body: { phoneNumber: "09179999998" },
  });
  assert.equal(response.status, 403);
});

test("a trusted device upgrades the login token", async () => {
  const trustedDeviceToken = "trusted-device-token-stage";
  persistActiveUser("stage-trusted", "student", {
    trustedDeviceToken: crypto.createHash("sha256").update(trustedDeviceToken).digest("hex"),
    trustedDeviceExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  const login = await loginWithPassword("stage-trusted@example.com");

  const verify = await requestJson("/api/auth/verify-trusted-device", {
    method: "POST",
    headers: { Authorization: `Bearer ${login.body.token}` },
    body: { trustedDeviceToken },
  });
  assert.equal(verify.status, 200);
  assert.ok(verify.body.token);

  const profile = await requestJson("/api/profile", { headers: { Authorization: `Bearer ${login.body.token}` } });
  assert.equal(profile.status, 200);
});

test("pending visitors keep signing in without a code, as before", async () => {
  persistActiveUser("stage-pending", "visitor", { status: "pending" });
  const login = await loginWithPassword("stage-pending@example.com");
  assert.equal(login.status, 200);
  assert.notEqual(login.body.verificationRequired, true);
  const profile = await requestJson("/api/profile", { headers: { Authorization: `Bearer ${login.body.token}` } });
  assert.equal(profile.status, 200);
});

test("a password-only session can still log out", async () => {
  persistActiveUser("stage-logout", "staff", { phone: "09171230005" });
  const login = await loginWithPassword("stage-logout@example.com");
  const response = await requestJson("/api/logout", {
    method: "POST",
    headers: { Authorization: `Bearer ${login.body.token}` },
  });
  assert.equal(response.status, 200);
});

// ---- Sign in with a verified email or mobile number, and change them with a code ----
// Admin-created accounts often sign in with a generated ID (e.g. stu-2026-123456) and
// an invented @sapphire.edu email. Users can now verify a real email or mobile number,
// and sign in with either, while the old ID keeps working.

const authHeader = (token) => ({ Authorization: `Bearer ${token}` });

test("sign in with a verified mobile number in any Philippine format", async () => {
  persistActiveUser("phone-user", "student", { username: "stu-2026-000111", phone: "09171112222", verifiedPhone: "09171112222" });
  for (const identifier of ["09171112222", "+63 917 111 2222", "639171112222", "9171112222"]) {
    const response = await loginWithPassword(identifier);
    assert.equal(response.status, 200, identifier);
    assert.equal(response.body.user.email, "phone-user@example.com", identifier);
  }
});

test("an unverified, or no longer current, mobile number cannot be used to sign in", async () => {
  persistActiveUser("unverified-phone", "staff", { phone: "09173334444" });
  persistActiveUser("stale-phone", "staff", { phone: "09175556666", verifiedPhone: "09170000099" });
  assert.equal((await loginWithPassword("09173334444")).status, 401);
  assert.equal((await loginWithPassword("09170000099")).status, 401);
});

test("generated account IDs and existing emails keep signing in", async () => {
  persistActiveUser("legacy-id", "student", { username: "stu-2026-123456", email: "juanstudent@sapphire.edu" });
  assert.equal((await loginWithPassword("stu-2026-123456")).status, 200);
  assert.equal((await loginWithPassword("STU-2026-123456")).status, 200);
  assert.equal((await loginWithPassword("juanstudent@sapphire.edu")).status, 200);
});

test("sign-in details show which email and mobile number are verified", async () => {
  const token = persistActiveUser("details-user", "student", {
    username: "stu-2026-777777", email: "maria@example.com", verifiedEmail: "maria@example.com", phone: "09178889999",
  });
  const response = await requestJson("/api/account/sign-in-details", { headers: authHeader(token) });
  assert.equal(response.status, 200);
  assert.deepEqual(
    { ...response.body.details },
    { accountId: "stu-2026-777777", email: "maria@example.com", emailVerified: true, verificationEmail: "", phone: "09178889999", phoneVerified: false },
  );
});

test("changing the mobile number needs the current password and a code sent to the new number", async () => {
  const token = persistActiveUser("change-phone", "staff", { username: "emp-2026-000222" });

  const wrongPassword = await requestJson("/api/account/sign-in-details/request", {
    method: "POST", headers: authHeader(token), body: { channel: "phone", value: "09172223333", currentPassword: "nope" },
  });
  assert.equal(wrongPassword.status, 403);

  const { response: sent, code } = await captureLoggedOtp(() => requestJson("/api/account/sign-in-details/request", {
    method: "POST", headers: authHeader(token), body: { channel: "phone", value: "+63 917 222 3333", currentPassword: "CorrectPass123" },
  }));
  assert.equal(sent.status, 200);
  assert.match(code, /^\d{6}$/);
  assert.equal(sent.body.code, undefined, "the code is never sent back to the client");

  // Nothing is saved before the code is verified.
  assert.equal(state.users.find((user) => user._id === "change-phone").verifiedPhone, undefined);
  assert.equal((await loginWithPassword("09172223333")).status, 401);

  const resend = await requestJson("/api/account/sign-in-details/request", {
    method: "POST", headers: authHeader(token), body: { channel: "phone", value: "09172223333", currentPassword: "CorrectPass123" },
  });
  assert.equal(resend.status, 429, "a new code needs a short wait");

  const verified = await requestJson("/api/account/sign-in-details/verify", {
    method: "POST", headers: authHeader(token), body: { channel: "phone", code },
  });
  assert.equal(verified.status, 200);
  assert.ok(verified.body.token, "the current device gets a fresh session");
  assert.equal(verified.body.details.phone, "09172223333");
  assert.equal(verified.body.details.phoneVerified, true);

  assert.equal((await loginWithPassword("09172223333")).status, 200);
  assert.equal((await requestJson("/api/profile", { headers: authHeader(verified.body.token) })).status, 200);
});

test("changing a credential signs out other sessions", async () => {
  const token = persistActiveUser("revoke-user", "staff");
  const { code } = await captureLoggedOtp(() => requestJson("/api/account/sign-in-details/request", {
    method: "POST", headers: authHeader(token), body: { channel: "phone", value: "09174445555", currentPassword: "CorrectPass123" },
  }));
  // Make the existing session clearly older than the change.
  const record = state.users.find((user) => user._id === "revoke-user");
  const oldToken = jwt.sign({ userId: "revoke-user", iat: Math.floor(Date.now() / 1000) - 120 }, process.env.JWT_SECRET, { expiresIn: "1h" });
  assert.equal(record.sessionsRevokedAt, null);
  const verified = await requestJson("/api/account/sign-in-details/verify", {
    method: "POST", headers: authHeader(token), body: { channel: "phone", code },
  });
  assert.equal(verified.status, 200);
  assert.equal((await requestJson("/api/profile", { headers: authHeader(oldToken) })).status, 401);
  assert.equal((await requestJson("/api/profile", { headers: authHeader(verified.body.token) })).status, 200);
});

test("changing the email sends a code to the new address and only then saves it", async () => {
  const token = persistActiveUser("change-email", "student", { username: "stu-2026-000333", email: "anastudent@sapphire.edu" });
  const { response: sent, code } = await captureLoggedOtp(() => requestJson("/api/account/sign-in-details/request", {
    method: "POST", headers: authHeader(token), body: { channel: "email", value: "Ana.Reyes@Example.com", currentPassword: "CorrectPass123" },
  }));
  assert.equal(sent.status, 200);
  assert.equal(state.users.find((user) => user._id === "change-email").email, "anastudent@sapphire.edu");

  const verified = await requestJson("/api/account/sign-in-details/verify", {
    method: "POST", headers: authHeader(token), body: { channel: "email", code },
  });
  assert.equal(verified.status, 200);
  assert.equal(verified.body.details.email, "ana.reyes@example.com");
  assert.equal(verified.body.details.emailVerified, true);
  assert.equal((await loginWithPassword("ana.reyes@example.com")).status, 200);
  assert.equal((await loginWithPassword("anastudent@sapphire.edu")).status, 401);
  assert.equal((await loginWithPassword("stu-2026-000333")).status, 200, "the account ID still works");
});

test("an email or mobile number already used by another account is refused", async () => {
  persistActiveUser("owner-a", "staff", { email: "taken@example.com", phone: "09176667777", verifiedPhone: "09176667777" });
  const token = persistActiveUser("owner-b", "staff");
  for (const [channel, value] of [["email", "TAKEN@example.com"], ["phone", "09176667777"]]) {
    const response = await requestJson("/api/account/sign-in-details/request", {
      method: "POST", headers: authHeader(token), body: { channel, value, currentPassword: "CorrectPass123" },
    });
    assert.equal(response.status, 409, channel);
  }
});

test("invalid values and wrong codes are rejected, and five wrong codes end the attempt", async () => {
  const token = persistActiveUser("bad-input", "staff");
  for (const [channel, value] of [["email", "not-an-email"], ["phone", "12345"], ["fax", "x"]]) {
    const response = await requestJson("/api/account/sign-in-details/request", {
      method: "POST", headers: authHeader(token), body: { channel, value, currentPassword: "CorrectPass123" },
    });
    assert.equal(response.status, 400, `${channel}:${value}`);
  }
  const { code } = await captureLoggedOtp(() => requestJson("/api/account/sign-in-details/request", {
    method: "POST", headers: authHeader(token), body: { channel: "phone", value: "09178881111", currentPassword: "CorrectPass123" },
  }));
  const wrong = code === "000000" ? "111111" : "000000";
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await requestJson("/api/account/sign-in-details/verify", {
      method: "POST", headers: authHeader(token), body: { channel: "phone", code: wrong },
    });
    assert.equal(response.status, 400);
  }
  const afterLimit = await requestJson("/api/account/sign-in-details/verify", {
    method: "POST", headers: authHeader(token), body: { channel: "phone", code },
  });
  assert.equal(afterLimit.status, 400, "the right code no longer works after five wrong ones");
});

test("verifying a number clears it from an account where it is no longer current", async () => {
  persistActiveUser("stale-holder", "staff", { phone: "09170000001", verifiedPhone: "09179990000" });
  const token = persistActiveUser("new-holder", "staff");
  const { code } = await captureLoggedOtp(() => requestJson("/api/account/sign-in-details/request", {
    method: "POST", headers: authHeader(token), body: { channel: "phone", value: "09179990000", currentPassword: "CorrectPass123" },
  }));
  const verified = await requestJson("/api/account/sign-in-details/verify", {
    method: "POST", headers: authHeader(token), body: { channel: "phone", code },
  });
  assert.equal(verified.status, 200);
  assert.equal(state.users.find((user) => user._id === "stale-holder").verifiedPhone, undefined);
  assert.equal((await loginWithPassword("09179990000")).body.user.email, "new-holder@example.com");
});

test("profile editing cannot change the email or mobile number without a code", async () => {
  const token = persistActiveUser("profile-guard", "staff", { email: "keep@example.com", phone: "09171231234" });
  for (const body of [{ email: "other@example.com" }, { phone: "09179879876" }]) {
    const response = await requestJson("/api/profile", { method: "PUT", headers: authHeader(token), body });
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.equal(response.body.field, Object.keys(body)[0]);
  }
  const stored = state.users.find((user) => user._id === "profile-guard");
  assert.equal(stored.email, "keep@example.com");
  assert.equal(stored.phone, "09171231234");
});

test("the legacy placeholder cannot request or verify a phone OTP", async () => {
  const phoneNumber = "09156717201";
  const requested = await requestJson("/api/auth/request-otp", { method: "POST", body: { phoneNumber } });
  assert.equal(requested.status, 400);
  assert.match(requested.body.message, /placeholder/i);
  const verified = await requestJson("/api/auth/verify-otp", {
    method: "POST", body: { phoneNumber, otpCode: "000000" },
  });
  assert.equal(verified.status, 400);
  assert.equal(verified.body.verified, false);
});

test("a duplicate SMS OTP request is rejected before sending another text", async () => {
  const phoneNumber = "09171230058";
  const { response, code } = await captureLoggedOtp(() =>
    requestJson("/api/auth/request-otp", { method: "POST", body: { phoneNumber } }));
  assert.equal(response.status, 200);
  assert.match(code, /^\d{6}$/);
  const duplicate = await requestJson("/api/auth/request-otp", { method: "POST", body: { phoneNumber } });
  assert.equal(duplicate.status, 429);
  assert.ok(Number(duplicate.headers.get("retry-after")) > 0);
  const verified = await requestJson("/api/auth/verify-otp", {
    method: "POST", body: { phoneNumber, otpCode: code },
  });
  assert.equal(verified.status, 200);
});

test("temporary placeholder recovery requires the specified admin and the same password sign-in session", async (t) => {
  const phoneNumber = "09156717201";
  persistActiveUser("recovery-admin", "admin", { phone: "09123456780" });
  persistActiveUser("recovery-other", "admin", { phone: phoneNumber });
  t.after(() => { delete process.env.ADMIN_SMS_RECOVERY; });
  process.env.ADMIN_SMS_RECOVERY = `recovery-admin@example.com|${phoneNumber}|${new Date(Date.now() + 60000).toISOString()}`;
  const login = await loginWithPassword("recovery-admin@example.com");
  const anotherLogin = await loginWithPassword("recovery-admin@example.com");
  const otherAdmin = await loginWithPassword("recovery-other@example.com");
  const attempt = (route, token, extra = {}) => requestJson(`/api/auth/${route}-otp`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: { phoneNumber, ...extra },
  });
  assert.equal((await attempt("request")).status, 400);
  assert.equal((await attempt("request", otherAdmin.body.token)).status, 400);
  const { response, code } = await captureLoggedOtp(() => attempt("request", login.body.token));
  assert.equal(response.status, 200);
  assert.match(code, /^\d{6}$/);
  assert.equal((await attempt("verify", anotherLogin.body.token, { otpCode: code })).status, 400);
  assert.equal((await attempt("verify", otherAdmin.body.token, { otpCode: code })).status, 400);
  const verified = await attempt("verify", login.body.token, { otpCode: code });
  assert.equal(verified.status, 200);
  assert.equal((await requestJson("/api/profile", {
    headers: { Authorization: `Bearer ${verified.body.token}` },
  })).status, 200);
  process.env.ADMIN_SMS_RECOVERY = `recovery-admin@example.com|${phoneNumber}|2000-01-01T00:00:00.000Z`;
  assert.equal((await attempt("request", anotherLogin.body.token)).status, 400);
});

test("assisted account recovery requires a different verified admin who confirms ownership", async () => {
  const admin = persistActiveUser("assisted-admin", "admin");
  const staff = persistActiveUser("assisted-staff", "staff");
  const approve = (id, token, identityVerified) => requestJson(`/api/admin/users/${id}/approve-recovery`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: { identityVerified },
  });
  assert.equal((await approve("assisted-admin", null, true)).status, 401);
  assert.equal((await approve("assisted-admin", staff, true)).status, 403);
  assert.equal((await approve("assisted-staff", admin, false)).status, 403);
  assert.equal((await approve("assisted-admin", admin, true)).status, 403);
});

test("assisted reset consumes a matching token once and revokes existing sessions", async (t) => {
  persistActiveUser("assisted-owner", "visitor");
  persistActiveUser("assisted-other", "visitor");
  const owner = state.users.find((user) => user._id === "assisted-owner");
  const token = "assisted-" + "a".repeat(64);
  const hash = crypto.createHash("sha256").update(
    JSON.stringify([token, owner._id, owner.email, owner.role, "", owner.password]),
  ).digest("hex");
  const originalFindOne = UserMock.findOne;
  const originalUpdateOne = UserMock.updateOne;
  t.after(() => {
    UserMock.findOne = originalFindOne;
    UserMock.updateOne = originalUpdateOne;
  });
  UserMock.findOne = function(query) {
    return { select: () => originalFindOne.call(this, query) };
  };
  let used = false;
  UserMock.updateOne = async (filter, update) => {
    if (used || filter._id !== owner._id || filter.assistedResetTokenHash !== hash) return { modifiedCount: 0 };
    assert.equal(filter.status, "active");
    assert.ok(filter.assistedResetExpiresAt.$gt instanceof Date);
    assert.notEqual(update.$set.password, "NewPass123!");
    assert.ok(update.$set.sessionsRevokedAt instanceof Date);
    assert.ok("assistedResetTokenHash" in update.$unset);
    used = true;
    return { modifiedCount: 1 };
  };
  const reset = (email) => requestJson("/api/auth/reset-password", {
    method: "POST",
    body: { email, newPassword: "NewPass123!", resetToken: token },
  });
  assert.equal((await reset("assisted-other@example.com")).status, 400);
  assert.equal((await reset(owner.email)).status, 200);
  assert.equal((await reset(owner.email)).status, 400);
});

test("sign-in verification never sends a code to a different typed email", async () => {
  persistActiveUser("otp-email-owner", "admin", { verifiedEmail: "otp-email-owner@example.com" });
  const login = await loginWithPassword("otp-email-owner@example.com");
  assert.equal(login.status, 200);
  const response = await requestJson("/api/auth/request-sign-in-email-otp", {
    method: "POST",
    headers: { Authorization: `Bearer ${login.body.token}` },
    body: { email: "another-address@example.com" },
  });
  assert.equal(response.status, 403);
  assert.match(response.body.message, /SafePass inbox/);
  assert.equal(response.body.destination, undefined);
});

test("a separate verification email needs inbox proof and leaves the login email intact", async () => {
  const token = persistActiveUser("email-factor-owner", "admin");
  const enrollment = (value) => requestJson("/api/account/sign-in-details/request", {
    method: "POST",
    headers: authHeader(token),
    body: { channel: "verificationEmail", value, currentPassword: "CorrectPass123" },
  });
  assert.equal((await enrollment("Sapphire.SafePass+test@googlemail.com")).status, 400);

  const alternate = "owner-inbox@example.com";
  const { response, code } = await captureLoggedOtp(() => enrollment(alternate));
  assert.equal(response.status, 200);
  assert.match(code, /^\d{6}$/);
  assert.equal(state.users.find((item) => item._id === "email-factor-owner").verificationEmail, undefined);

  const verify = (session) => requestJson("/api/account/sign-in-details/verify", {
    method: "POST",
    headers: authHeader(session),
    body: { channel: "verificationEmail", code },
  });
  const otherSession = jwt.sign({ userId: "email-factor-owner", jti: "other", stage: "verified" }, process.env.JWT_SECRET);
  assert.equal((await verify(otherSession)).status, 400);

  const enrolled = await verify(token);
  assert.equal(enrolled.status, 200);
  assert.equal(enrolled.body.details.email, "email-factor-owner@example.com");
  assert.equal(enrolled.body.details.verificationEmail, alternate);
  assert.equal((await loginWithPassword(alternate)).status, 401);
  const signIn = await loginWithPassword("email-factor-owner@example.com");
  assert.equal(signIn.status, 200);

  const requestCode = (email) => requestJson("/api/auth/request-sign-in-email-otp", {
    method: "POST",
    headers: authHeader(signIn.body.token),
    body: { email },
  });
  assert.equal((await requestCode("arbitrary@example.com")).status, 403);
  // Owner's decision: every account's email codes go to the shared SafePass inbox.
  assert.equal((await requestCode(alternate)).status, 403);
});

test("admin assigns an unverified OTP email separately from the login address", async () => {
  const admin = persistActiveUser("assign-email-admin", "admin");
  const owner = persistActiveUser("assign-email-owner", "security", { isVerified: false });
  const address = "assigned-otp@example.com";
  const assign = (session, value) => requestJson("/api/admin/users/assign-email-owner", {
    method: "PUT",
    headers: authHeader(session),
    body: { pendingVerificationEmail: value, verificationEmail: value },
  });
  assert.equal((await assign(owner, address)).status, 403);
  assert.equal((await assign(admin, "sapphire.safepass+shared@gmail.com")).status, 400);
  const saved = await assign(admin, address);
  assert.equal(saved.status, 200);
  assert.equal(saved.body.user.email, "assign-email-owner@example.com");
  assert.equal(saved.body.user.pendingVerificationEmail, address);
  assert.equal(saved.body.user.verificationEmail, undefined);
  assert.equal((await loginWithPassword(address)).status, 401);

  const login = await loginWithPassword("assign-email-owner@example.com");
  assert.equal(login.status, 200);
  const requestCode = (email) => requestJson("/api/auth/request-sign-in-email-otp", {
    method: "POST",
    headers: authHeader(login.body.token),
    body: { email },
  });
  assert.equal((await requestCode("someone-else@example.com")).status, 403);
  // Owner's decision: codes go to the shared SafePass inbox, not the assigned one.
  assert.equal((await requestCode(address)).status, 403);
  assert.equal((await requestCode()).status, 200);
});

test("admin OTP email assignment is limited to staff, teachers, and security", async () => {
  const token = persistActiveUser("assign-email-role-admin", "admin");
  for (const role of ["staff", "teacher", "security", "guard", "student", "visitor", "admin"]) {
    const id = `assign-role-${role}`;
    persistActiveUser(id, role, { department: "Registrar" });
    const response = await requestJson(`/api/admin/users/${id}`, {
      method: "PUT",
      headers: authHeader(token),
      body: { pendingVerificationEmail: `${role}-otp@example.com` },
    });
    assert.equal(response.status, ["staff", "teacher", "security", "guard"].includes(role) ? 200 : 403, role);
  }
});

// Owner's decision (2026-12-14): every account's email sign-in codes go to the shared
// SafePass inbox, sapphire.safepass@gmail.com. The email names the account it is for.
const captureEmailCode = async (action) => {
  const original = console.log;
  let code = null;
  let to = null;
  console.log = (...args) => {
    const text = args.join(" ");
    const block = /SIGN-IN EMAIL CODE[\s\S]*Email\s*:\s*(\S+)[\s\S]*OTP\s*:\s*(\d{6})/.exec(text);
    if (block) [, to, code] = block;
  };
  try {
    return { response: await action(), code, to };
  } finally {
    console.log = original;
  }
};
const requestSharedCode = (token, email) => requestJson("/api/auth/request-sign-in-email-otp", {
  method: "POST", headers: authHeader(token), body: email === undefined ? {} : { email },
});
const verifySharedCode = (token, otpCode) => requestJson("/api/auth/verify-sign-in-email-otp", {
  method: "POST", headers: authHeader(token), body: { otpCode },
});

test("a placeholder account's email code goes to the shared SafePass inbox and signs in once", async () => {
  persistActiveUser("shared-inbox-security", "security", { phone: "09156717201" });
  const login = await loginWithPassword("shared-inbox-security@example.com");
  const { response, code, to } = await captureEmailCode(() => requestSharedCode(login.body.token));
  assert.equal(response.status, 200);
  assert.equal(to, "sapphire.safepass@gmail.com");
  assert.equal(response.body.destination, "s***@gmail.com");
  assert.doesNotMatch(JSON.stringify(response.body), /\b\d{6}\b/, "no code in the response");

  const otherLogin = await loginWithPassword("shared-inbox-security@example.com");
  assert.equal((await verifySharedCode(otherLogin.body.token, code)).status, 400, "bound to this sign-in");
  const verified = await verifySharedCode(login.body.token, code);
  assert.equal(verified.status, 200);
  assert.ok(verified.body.token);
  assert.equal((await requestJson("/api/profile", { headers: authHeader(login.body.token) })).status, 200);
  assert.equal((await verifySharedCode(login.body.token, code)).status, 400, "single use");
});

test("every role, including accounts with their own saved email, gets codes at the shared inbox", async () => {
  for (const role of ["student", "teacher", "staff", "admin", "visitor"]) {
    const id = `shared-inbox-${role}`;
    persistActiveUser(id, role, { verifiedEmail: `${id}@example.com`, verificationEmail: `${id}-own@example.com` });
    const login = await loginWithPassword(`${id}@example.com`);
    assert.equal((await requestSharedCode(login.body.token, `${id}-own@example.com`)).status, 403, `${role}: own email not used`);
    const { response, to } = await captureEmailCode(() => requestSharedCode(login.body.token, "Sapphire.SafePass@gmail.com"));
    assert.equal(response.status, 200, role);
    assert.equal(to, "sapphire.safepass@gmail.com", role);
  }
});

test("signed SMS OTP accepts +63 and can be used only once in the requesting login session", async () => {
  persistActiveUser("flex-sms-owner", "staff", { phone: "09171235131" });
  const first = await loginWithPassword("flex-sms-owner@example.com");
  const second = await loginWithPassword("flex-sms-owner@example.com");
  const { response, code } = await captureLoggedOtp(() => requestJson("/api/auth/request-otp", {
    method: "POST",
    headers: authHeader(first.body.token),
    body: { phoneNumber: "+639171235131" },
  }));
  assert.equal(response.status, 200);
  assert.match(code, /^\d{6}$/);
  const verify = (token) => requestJson("/api/auth/verify-otp", {
    method: "POST",
    headers: authHeader(token),
    body: { phoneNumber: "09171235131", otpCode: code },
  });
  assert.equal((await verify(second.body.token)).status, 400);
  assert.equal((await verify(first.body.token)).status, 200);
  assert.equal((await verify(first.body.token)).status, 400);
});

// ---------------------------------------------------------------------------
// Admin-assisted contact setup. Accounts created with placeholder contacts can't
// receive a sign-in code. After an admin checks the person's identity and approves
// setup (time-limited, single use, never for their own account), the person signs in
// with their password and proves a personal email or mobile number with a code. The
// generated login email is kept. A typed contact alone never authorizes access.
// ---------------------------------------------------------------------------
const contactSetup = {
  approve: (adminToken, id) => requestJson(`/api/admin/users/${id}/contact-setup`, { method: "POST", headers: authHeader(adminToken) }),
  cancel: (adminToken, id) => requestJson(`/api/admin/users/${id}/contact-setup`, { method: "DELETE", headers: authHeader(adminToken) }),
  status: (token) => requestJson("/api/auth/contact-setup", { headers: authHeader(token) }),
  request: (token, contact) => requestJson("/api/auth/contact-setup/request", { method: "POST", headers: authHeader(token), body: { contact } }),
  verify: (token, code) => requestJson("/api/auth/contact-setup/verify", { method: "POST", headers: authHeader(token), body: { code } }),
};

test("contact setup: an approved placeholder account adds its own mobile number and finishes signing in", async () => {
  const admin = persistActiveUser("setup-admin", "admin");
  persistActiveUser("setup-student", "student", { phone: "09156717201" });
  const login = await loginWithPassword("setup-student@example.com");
  assert.equal(login.status, 200);

  assert.equal((await contactSetup.request(login.body.token, "09171234567")).status, 403, "needs admin approval first");
  assert.equal((await contactSetup.status(login.body.token)).body.approved, false);

  const approved = await contactSetup.approve(admin, "setup-student");
  assert.equal(approved.status, 200);
  assert.ok(Date.parse(approved.body.expiresAt) > Date.now());
  assert.equal((await contactSetup.status(login.body.token)).body.approved, true);

  assert.equal((await contactSetup.request(login.body.token, "09156717201")).status, 400, "placeholder number refused");
  const { response: sent, code } = await captureLoggedOtp(() => contactSetup.request(login.body.token, "+63 917 123 4567"));
  assert.equal(sent.status, 200);
  assert.equal(sent.body.channel, "phone");
  assert.doesNotMatch(JSON.stringify(sent.body), /09171234567|\b\d{6}\b/, "no full number or code in the response");
  assert.match(code, /^\d{6}$/);

  const otherLogin = await loginWithPassword("setup-student@example.com");
  assert.equal((await contactSetup.verify(otherLogin.body.token, code)).status, 400, "bound to the sign-in attempt");
  const wrong = code === "000000" ? "111111" : "000000";
  assert.equal((await contactSetup.verify(login.body.token, wrong)).status, 400);

  const verified = await contactSetup.verify(login.body.token, code);
  assert.equal(verified.status, 200);
  assert.ok(verified.body.token);
  const stored = state.users.find((user) => user._id === "setup-student");
  assert.equal(stored.phone, "09171234567");
  assert.equal(stored.verifiedPhone, "09171234567");
  assert.equal(stored.email, "setup-student@example.com", "login email kept");
  assert.ok(!stored.contactSetupExpiresAt, "approval used up");
  assert.ok(state.accessLogCreates.some((entry) => entry.activityType === "contact_setup_completed"));
  assert.equal((await requestJson("/api/profile", { headers: authHeader(login.body.token) })).status, 200);

  assert.equal((await contactSetup.verify(login.body.token, code)).status, 400, "single use");
  assert.equal((await contactSetup.request(login.body.token, "09171234568")).status, 403, "approval is single use");
  assert.equal((await loginWithPassword("09171234567")).status, 200, "new number signs in");
});

test("contact setup: a personal email becomes the code-only email and the login email stays", async () => {
  const admin = persistActiveUser("setup-email-admin", "admin");
  persistActiveUser("setup-email-staff", "staff", { phone: "09156717201" });
  const login = await loginWithPassword("setup-email-staff@example.com");
  assert.equal((await contactSetup.approve(admin, "setup-email-staff")).status, 200);

  assert.equal((await contactSetup.request(login.body.token, "sapphire.safepass@gmail.com")).status, 400, "shared inbox refused");
  assert.equal((await contactSetup.request(login.body.token, "setup-email-staff@example.com")).status, 400, "login address refused");
  assert.equal((await contactSetup.request(login.body.token, "setup-email-admin@example.com")).status, 409, "another account's address refused");

  const { response: sent, code } = await captureLoggedOtp(() => contactSetup.request(login.body.token, "Staff.Personal@Example.com"));
  assert.equal(sent.status, 200);
  assert.equal(sent.body.channel, "verificationEmail");
  const verified = await contactSetup.verify(login.body.token, code);
  assert.equal(verified.status, 200);
  const stored = state.users.find((user) => user._id === "setup-email-staff");
  assert.equal(stored.verificationEmail, "staff.personal@example.com");
  assert.equal(stored.email, "setup-email-staff@example.com");
  assert.equal((await loginWithPassword("staff.personal@example.com")).status, 401, "code-only email is not a login");
});

test("contact setup: only another admin can approve, and never for visitors", async () => {
  const admin = persistActiveUser("setup-guard-admin", "admin");
  const staff = persistActiveUser("setup-guard-staff", "staff");
  persistActiveUser("setup-guard-visitor", "visitor");
  assert.equal((await contactSetup.approve(admin, "setup-guard-admin")).status, 403, "not your own account");
  assert.equal((await contactSetup.approve(staff, "setup-guard-staff")).status, 403, "admins only");
  assert.equal((await contactSetup.approve(admin, "setup-guard-visitor")).status, 400, "visitors register their own contacts");
  persistActiveUser("setup-guard-admin-2", "admin");
  assert.equal((await contactSetup.approve(admin, "setup-guard-admin-2")).status, 200, "another admin can be set up");
});

test("contact setup: an expired or cancelled approval cannot be used", async () => {
  const admin = persistActiveUser("setup-expiry-admin", "admin");
  persistActiveUser("setup-expired", "teacher", {
    contactSetupApprovedBy: "setup-expiry-admin",
    contactSetupApprovedAt: new Date(Date.now() - 60 * 60 * 1000),
    contactSetupExpiresAt: new Date(Date.now() - 1000),
  });
  const expiredLogin = await loginWithPassword("setup-expired@example.com");
  assert.equal((await contactSetup.request(expiredLogin.body.token, "09171234570")).status, 403);

  persistActiveUser("setup-cancelled", "security");
  const login = await loginWithPassword("setup-cancelled@example.com");
  assert.equal((await contactSetup.approve(admin, "setup-cancelled")).status, 200);
  const { code } = await captureLoggedOtp(() => contactSetup.request(login.body.token, "09171234571"));
  assert.equal((await contactSetup.cancel(admin, "setup-cancelled")).status, 200);
  // Cancelling also discards the pending code.
  const afterCancel = await contactSetup.verify(login.body.token, code);
  assert.equal(afterCancel.status, 400);
  assert.equal(afterCancel.body.token, undefined);
  assert.equal(state.users.find((user) => user._id === "setup-cancelled").verifiedPhone, undefined);
});

test("contact setup: a number verified on another account is refused", async () => {
  const admin = persistActiveUser("setup-dup-admin", "admin");
  persistActiveUser("setup-dup-owner", "staff", { phone: "09171234580", verifiedPhone: "09171234580" });
  persistActiveUser("setup-dup-taker", "staff");
  const login = await loginWithPassword("setup-dup-taker@example.com");
  await contactSetup.approve(admin, "setup-dup-taker");
  assert.equal((await contactSetup.request(login.body.token, "09171234580")).status, 409);
});

test("contact setup: an expired code is rejected", async (t) => {
  const admin = persistActiveUser("setup-old-code-admin", "admin");
  persistActiveUser("setup-old-code", "student");
  const login = await loginWithPassword("setup-old-code@example.com");
  await contactSetup.approve(admin, "setup-old-code");
  const { response, code } = await captureLoggedOtp(() => contactSetup.request(login.body.token, "09171234590"));
  assert.equal(response.status, 200);
  const realNow = Date.now;
  t.mock.method(Date, "now", () => realNow() + 11 * 60 * 1000); // codes last 10 minutes
  const late = await contactSetup.verify(login.body.token, code);
  assert.equal(late.status, 400);
  assert.equal(late.body.token, undefined);
  assert.equal(state.users.find((user) => user._id === "setup-old-code").verifiedPhone, undefined);
});

test("visitor management protects workflow fields and visitor statistics by role", async () => {
  for (const role of ["visitor", "student", "staff", "security", "guard", "admin"]) {
    const userId = `visitor-management-${role}`;
    persistDoc({ _id: userId, role, status: "active", isVerified: true });
    const token = jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: "1h" });
    const headers = { Authorization: `Bearer ${token}` };
    const stats = await requestJson("/api/visitors/stats", { headers });
    const canViewStats = ["staff", "security", "guard", "admin"].includes(role);
    assert.equal(stats.status, canViewStats ? 200 : 403, role);
    if (canViewStats) assert.equal(stats.body.stats.total, 0);

    const canEdit = ["security", "guard", "admin"].includes(role);
    const edit = await requestJson("/api/visitors/manage-test", {
      method: "PUT",
      headers,
      body: { fullName: "  Updated Visitor  ", purposeOfVisit: "Campus tour", status: "approved" },
    });
    assert.equal(edit.status, canEdit ? 200 : 403, role);
    if (canEdit) {
      assert.equal(edit.body.visitor.fullName, "Updated Visitor");
      assert.equal(edit.body.visitor.status, "pending");
    }

    const manualLog = await requestJson("/api/access-log", { method: "POST", headers });
    assert.equal(manualLog.status, 410, role);
  }
});
