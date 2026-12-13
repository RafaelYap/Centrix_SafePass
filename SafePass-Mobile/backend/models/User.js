const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const userSchema = new mongoose.Schema({
  employeeId: {
    type: String,
    unique: true,
    sparse: true,
    default: undefined,
    trim: true,
  },
  firstName: { type: String, required: true },
  lastName: { type: String, required: true },
  username: {
    type: String,
    unique: true,
    sparse: true,
    default: undefined,
    trim: true,
    lowercase: true,
  },
  email: { type: String, required: true, unique: true, lowercase: true },
  password: { type: String, required: true },
  phone: { type: String, default: "" },
  recoveryEmail: { type: String, select: false },
  verificationEmail: { type: String, unique: true, sparse: true, select: false },
  pendingVerificationEmail: { type: String, unique: true, sparse: true, select: false },
  assistedResetTokenHash: { type: String, select: false },
  assistedResetExpiresAt: { type: Date, select: false },
  // The exact email / mobile number (09XXXXXXXXX) that last passed a code. They count
  // as verified only while equal to email / phone (see utils/credentialUtils.js).
  // verifiedPhone is unique so two accounts can never sign in with the same number;
  // it is left unset (never "") so the sparse index skips unverified accounts.
  verifiedEmail: { type: String, lowercase: true, trim: true },
  verifiedPhone: { type: String, trim: true, unique: true, sparse: true },
  // Sessions issued before this time are signed out (set after a sign-in detail changes).
  sessionsRevokedAt: { type: Date, default: null },
  // Admin-assisted contact setup: after checking the person's identity, an admin lets
  // them add a personal email or mobile number from a password-only sign-in. Single use;
  // cleared when used, cancelled, or replaced. See routes/accountCredentialRoutes.js.
  contactSetupApprovedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", select: false },
  contactSetupApprovedAt: { type: Date, select: false },
  contactSetupExpiresAt: { type: Date, select: false },
  emergencyContact: { type: String, default: "" },
  parentName: { type: String, default: "", trim: true },
  parentEmail: { type: String, default: "", trim: true, lowercase: true },
  guardianName: { type: String, default: "", trim: true },
  guardianEmail: { type: String, default: "", trim: true, lowercase: true },
  profilePhoto: { type: String, default: "" },
  visitorId: { type: mongoose.Schema.Types.ObjectId, ref: "Visitor" },
  studentId: {
    type: String,
    unique: true,
    sparse: true,
    default: undefined,
    trim: true,
  },
  teacherId: {
    type: String,
    unique: true,
    sparse: true,
    default: undefined,
    trim: true,
  },
  course: { type: String, default: "", trim: true },
  yearLevel: { type: String, default: "", trim: true },
  section: { type: String, default: "", trim: true },
  scheduleProfile: {
    startTime: { type: String, default: "", trim: true },
    endTime: { type: String, default: "", trim: true },
    graceMinutes: { type: Number, default: 10 },
  },
  
  department: { type: String, default: "" },
  position: { type: String, default: "" },
  shift: { type: String, default: "" },

  // Social login IDs
  facebookId: { type: String, sparse: true },
  googleId: { type: String, sparse: true },
  appleId: { type: String, sparse: true },

  // WebAuthn fields
  webauthnCredentialID: { type: String, sparse: true },
  webauthnCredentialPublicKey: { type: String, sparse: true },
  webauthnCounter: { type: Number, default: 0 },
  webauthnChallenge: { type: String, sparse: true },

  role: {
  type: String,
  enum: ["visitor", "security", "guard", "admin", "staff", "student", "teacher"],
  default: "visitor",
},
  status: {
    type: String,
    enum: ["pending", "active", "suspended", "inactive"],
    default: "pending",
  },
  // Legacy field kept for backward compatibility with existing SafePass records.
  nfcCardId: { type: String, unique: true, sparse: true },
  safePassId: { type: String, unique: true, sparse: true, trim: true },
  physicalNfcUid: { type: String, unique: true, sparse: true, trim: true, uppercase: true },
  phoneNfcUid: { type: String, unique: true, sparse: true, trim: true, uppercase: true },
  virtualNfcToken: { type: String, unique: true, sparse: true, trim: true, uppercase: true },
  cardExpiry: {
    type: Date,
    default: () => {
      const date = new Date();
      date.setFullYear(date.getFullYear() + 1);
      return date;
    },
  },

  // Access Permissions
  accessPermissions: {
    canAccess: { type: [String], default: [] },
    restrictedAreas: { type: [String], default: [] },
    timeRestrictions: { type: [mongoose.Schema.Types.Mixed], default: [] },
    cardActive: { type: Boolean, default: true },
  },

  isVerified: { type: Boolean, default: false },
  verificationTokenHash: { type: String, default: "" },
  verificationExpiresAt: { type: Date, default: null },
  verificationOtpHash: { type: String, default: "" },
  verificationOtpExpiresAt: { type: Date, default: null },
  verificationOtpAttempts: { type: Number, default: 0 },
  passwordResetTokenHash: { type: String, default: "" },
  passwordResetOtpHash: { type: String, default: "" },
  passwordResetExpiresAt: { type: Date, default: null },
  passwordResetAttempts: { type: Number, default: 0 },
  passwordResetVerifiedAt: { type: Date, default: null },
  // Per-account login lockout (see utils/securityUtils.js recordFailedLogin).
  failedLoginAttempts: { type: Number, default: 0 },
  loginLockedUntil: { type: Date, default: null },
  // Password-login tokens that passed a second sign-in step (see middleware/authMiddleware.js).
  // Hidden from queries unless asked for with "+verifiedSessions", so it never
  // appears in profile or login responses.
  verifiedSessions: {
    type: [{ id: String, expiresAt: Date, _id: false }],
    default: [],
    select: false,
  },
  verifiedAt: { type: Date, default: null },
  dataPrivacyAccepted: { type: Boolean, default: false },
  dataPrivacyAcceptedAt: { type: Date, default: null },
  // Two-Factor Authentication
  isTwoFaEnabled: { type: Boolean, default: false },
  twoFaSecret: { type: String }, // TOTP secret key (base32 encoded)
  twoFaBackupCodes: { type: [String] }, // Hashed backup codes for account recovery
  trustedDeviceToken: { type: String, default: "" },
  trustedDeviceExpiresAt: { type: Date, default: null },
  lastUsedAt: { type: Date, default: null },
  // Trusted Device Management (Array of trusted devices)
  trustedDevices: [{
    deviceId: { type: String, required: true }, // Unique device identifier
    deviceName: { type: String, default: "" }, // User-friendly name
    tokenHash: { type: String, required: true }, // Hashed device token
    lastUsedAt: { type: Date, default: null },
    isTrusted: { type: Boolean, default: true },
    createdAt: { type: Date, default: Date.now }
  }],

  isActive: { type: Boolean, default: true },
  lastLogin: Date,
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

// Hash password before saving
userSchema.pre("save", async function () {
  if (this.employeeId === null || this.employeeId === "") {
    this.employeeId = undefined;
  }

  if (this.username === null || this.username === "") {
    this.username = undefined;
  }

  if (this.studentId === null || this.studentId === "") {
    this.studentId = undefined;
  }

  if (this.teacherId === null || this.teacherId === "") {
    this.teacherId = undefined;
  }

  if (this.nfcCardId === null || this.nfcCardId === "") {
    this.nfcCardId = undefined;
  }

  if (this.safePassId === null || this.safePassId === "") {
    this.safePassId = undefined;
  }

  if (this.physicalNfcUid === null || this.physicalNfcUid === "") {
    this.physicalNfcUid = undefined;
  }

  if (this.phoneNfcUid === null || this.phoneNfcUid === "") {
    this.phoneNfcUid = undefined;
  }

  if (this.virtualNfcToken === null || this.virtualNfcToken === "") {
    this.virtualNfcToken = undefined;
  }

  if (this.safePassId) {
    this.safePassId = String(this.safePassId).trim();
  }

  if (this.physicalNfcUid) {
    this.physicalNfcUid = String(this.physicalNfcUid).trim().toUpperCase();
  }

  if (this.phoneNfcUid) {
    this.phoneNfcUid = String(this.phoneNfcUid).trim().toUpperCase();
  }

  if (this.virtualNfcToken) {
    this.virtualNfcToken = String(this.virtualNfcToken).trim().toUpperCase();
  }

  if (this.email) {
    this.email = String(this.email).toLowerCase().trim();
  }

  if (this.username) {
    this.username = String(this.username).toLowerCase().trim();
  }

  if (!this.isModified("password")) return;

  this.assistedResetTokenHash = undefined;
  this.assistedResetExpiresAt = undefined;
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

// Compare password method
userSchema.methods.comparePassword = async function (candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

userSchema.index({ role: 1, isActive: 1 });
userSchema.index({ role: 1, status: 1, createdAt: -1 });
userSchema.index({ status: 1, createdAt: -1 });
userSchema.index({ createdAt: -1 });
userSchema.index({ lastLogin: -1, createdAt: 1 });
userSchema.index({ role: 1, email: 1 });

// Sign-in session ids are internal: never include them when a user is sent as JSON.
const hideVerifiedSessions = (doc, ret) => {
  delete ret.verifiedSessions;
  return ret;
};
userSchema.set("toJSON", { transform: hideVerifiedSessions });
userSchema.set("toObject", { transform: hideVerifiedSessions });

module.exports = mongoose.model("User", userSchema);
