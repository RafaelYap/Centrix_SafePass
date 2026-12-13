// Sign-in details: see and change the email / mobile number used to sign in.
//
// A change needs a signed-in, verified session, the current password, and a code sent
// to the NEW email or number. Nothing is saved until that code is verified. Code
// delivery reuses the existing email sender and SMS provider (and, against a local
// test database only, the existing log-only code mode).
const crypto = require("crypto");
const express = require("express");
const { isOtpSender } = require("../utils/verificationMail");
const {
  buildSignInDetails,
  isEmailVerified,
  isPhoneVerified,
  isValidEmail,
  isSharedRecoveryInbox,
  maskEmail,
  maskPhone,
  normalizeEmail,
  normalizeVerificationEmail,
  normalizePhilippineMobile,
} = require("../utils/credentialUtils");

const CODE_TTL_MS = 10 * 60 * 1000;
const RESEND_AFTER_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;
const CHANNELS = new Set(["email", "phone", "verificationEmail"]);
const isEmailChannel = (channel) => channel !== "phone";

module.exports = function createAccountCredentialRoutes({
  User,
  authMiddleware,
  allowUnverifiedSession,
  completeSignInVerification,
  createSystemActivity,
  isPlaceholderPhone,
  isUnsupportedSmsSender,
  otpStore,
  sendVerificationEmail,
  sendPhoneOtp,
  getPhoneOtpDeliveryProvider,
  isPhoneOtpBackendLogModeEnabled,
  logPhoneOtpBackendFallback,
  requestLimiter,
  verifyLimiter,
  passwordLimiter,
  applyRateLimit,
  generateToken,
  syncVisitorRecordsForUserUpdate,
}) {
  const router = express.Router();
  const challengeKey = (userId, channel) => `credential:${userId}:${channel}`;

  const normalizeValue = (channel, value) => {
    if (!isEmailChannel(channel)) return normalizePhilippineMobile(value);
    if (typeof value !== "string" || value.length > 254 || !isValidEmail(value) || isOtpSender(value)) return "";
    return channel === "verificationEmail" ? normalizeVerificationEmail(value) : normalizeEmail(value);
  };

  const isSharedVerificationEmail = (channel, value) =>
    channel === "verificationEmail" && isSharedRecoveryInbox(value);

  /** Another account that already signs in with this email or verified number. */
  const findOtherOwner = async (user, channel, value) => {
    if (isEmailChannel(channel)) {
      const addresses = [{ email: value }];
      if (channel === "verificationEmail") addresses.push({ verificationEmail: value }, { pendingVerificationEmail: value });
      const conditions = addresses.length === 1 ? addresses[0] : { $or: addresses };
      return User.findOne({ ...conditions, _id: { $ne: user._id } });
    }
    const holder = await User.findOne({ verifiedPhone: value, _id: { $ne: user._id } });
    // A number verified on another account but no longer its current phone is stale.
    return holder && isPhoneVerified(holder) ? holder : null;
  };

  const deliverCode = async (channel, value, code) => {
    if (isEmailChannel(channel)) {
      if (isPhoneOtpBackendLogModeEnabled()) {
        console.log(`\n========== SIGN-IN EMAIL CODE (local test) ==========\nEmail  : ${value}\nOTP    : ${code}\n=====================================================\n`);
        return { ok: true };
      }
      const delivery = await sendVerificationEmail(value, code, CODE_TTL_MS / 60000);
      return delivery?.delivered
        ? { ok: true }
        : { ok: false, status: 502, message: "We couldn't send the email. Check the address and try again." };
    }

    const provider = getPhoneOtpDeliveryProvider();
    if (provider === "backend_log") {
      if (!isPhoneOtpBackendLogModeEnabled()) {
        return { ok: false, status: 503, message: "Text messages aren't available right now. Add an email address instead." };
      }
      logPhoneOtpBackendFallback({ phoneNumber: value, otpCode: code, method: "sms", reason: "Sign-in details change (local test mode)." });
      return { ok: true };
    }
    try {
      await sendPhoneOtp({ phoneNumber: value, otpCode: code, provider });
      return { ok: true };
    } catch (error) {
      // Log only the provider's status, never the message (it can echo the request).
      console.error("Sign-in code SMS rejected", { status: error?.status || null });
      return isUnsupportedSmsSender(error)
        ? { ok: false, status: 502, message: "Our SMS sender can't deliver to Smart or TNT numbers. Use a personal email address instead." }
        : { ok: false, status: 502, message: "We couldn't send the text. Check the number and try again." };
    }
  };

  router.get("/account/sign-in-details", authMiddleware, async (req, res) => {
    const user = await User.findById(req.user._id).select("+verificationEmail");
    if (!user) return res.status(404).json({ success: false, message: "Account not found." });
    return res.json({ success: true, details: buildSignInDetails(user) });
  });

  router.post("/account/sign-in-details/request", authMiddleware, async (req, res) => {
    try {
      const channel = String(req.body?.channel || "");
      if (!CHANNELS.has(channel)) {
        return res.status(400).json({ success: false, message: "Choose email or mobile number." });
      }
      const value = normalizeValue(channel, req.body?.value);
      if (!value) {
        return res.status(400).json({
          success: false,
          field: "value",
          message: isEmailChannel(channel)
            ? "Enter a valid email address."
            : "Enter a Philippine mobile number, like 09171234567 or +639171234567.",
        });
      }

      const user = await User.findById(req.user._id).select("+verificationEmail");
      if (!user) return res.status(404).json({ success: false, message: "Account not found." });

      const passwordLimit = passwordLimiter.hit({ req, identifier: `credential-password:${user._id}` });
      if (!passwordLimit.allowed) {
        return applyRateLimit(res, passwordLimit, "Too many attempts. Please wait a few minutes and try again.");
      }
      const currentPassword = typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
      if (!currentPassword || !(await user.comparePassword(currentPassword))) {
        return res.status(403).json({ success: false, field: "currentPassword", message: "Your current password is incorrect." });
      }

      if (isSharedVerificationEmail(channel, value)) {
        return res.status(400).json({ success: false, field: "value", message: "Use a personal email inbox that only you can access." });
      }

      const alreadyVerified = channel === "verificationEmail"
        ? user.verificationEmail === value
        : channel === "email"
          ? normalizeEmail(user.email) === value && isEmailVerified(user)
          : normalizePhilippineMobile(user.phone) === value && isPhoneVerified(user);
      if (alreadyVerified) {
        return res.status(400).json({ success: false, field: "value", message: "That's already your verified sign-in detail." });
      }

      if (await findOtherOwner(user, channel, value)) {
        return res.status(409).json({
          success: false,
          field: "value",
          message: isEmailChannel(channel)
            ? "That email address is already used by another account."
            : "That mobile number is already used by another account.",
        });
      }

      const key = challengeKey(user._id, channel);
      const previous = otpStore.get(key);
      if (previous && Date.now() - previous.createdAt < RESEND_AFTER_MS) {
        return res.status(429).json({ success: false, message: "Wait a minute before requesting another code." });
      }
      const limit = requestLimiter.hit({ req, identifier: `credential:${user._id}` });
      if (!limit.allowed) {
        return applyRateLimit(res, limit, "Too many code requests. Please wait a few minutes and try again.");
      }

      const code = crypto.randomInt(100000, 1000000).toString();
      const challenge = { code, channel, value, session: req.token, createdAt: Date.now(), expiresAt: Date.now() + CODE_TTL_MS, attempts: 0 };
      otpStore.set(key, challenge);
      const delivery = await deliverCode(channel, value, code);
      if (!delivery.ok) {
        otpStore.delete(key);
        return res.status(delivery.status).json({ success: false, message: delivery.message });
      }
      setTimeout(() => {
        if (otpStore.get(key) === challenge) otpStore.delete(key);
      }, CODE_TTL_MS).unref?.();

      return res.json({
        success: true,
        channel,
        destination: isEmailChannel(channel) ? maskEmail(value) : maskPhone(value),
        expiresInSeconds: CODE_TTL_MS / 1000,
        resendAfterSeconds: RESEND_AFTER_MS / 1000,
      });
    } catch (error) {
      console.error("Sign-in details request error:", error?.message || error);
      return res.status(500).json({ success: false, message: "Couldn't start the change. Please try again." });
    }
  });

  router.post("/account/sign-in-details/verify", authMiddleware, async (req, res) => {
    try {
      const channel = String(req.body?.channel || "");
      if (!CHANNELS.has(channel)) {
        return res.status(400).json({ success: false, message: "Choose email or mobile number." });
      }
      const limit = verifyLimiter.hit({ req, identifier: `credential-verify:${req.user._id}` });
      if (!limit.allowed) {
        return applyRateLimit(res, limit, "Too many attempts. Please wait a few minutes and try again.");
      }

      const key = challengeKey(req.user._id, channel);
      const challenge = otpStore.get(key);
      if (!challenge || challenge.expiresAt <= Date.now()) {
        otpStore.delete(key);
        return res.status(400).json({ success: false, message: "That code has expired. Request a new one." });
      }

      if (channel === "verificationEmail" && (challenge.session !== req.token ||
          isSharedVerificationEmail(channel, challenge.value))) {
        return res.status(400).json({ success: false, message: "Request a new code from this session." });
      }

      const code = String(req.body?.code || "").replace(/\D/g, "");
      const matches = code.length === 6 && crypto.timingSafeEqual(Buffer.from(code), Buffer.from(challenge.code));
      if (!matches) {
        challenge.attempts += 1;
        const remaining = MAX_ATTEMPTS - challenge.attempts;
        if (remaining <= 0) otpStore.delete(key);
        return res.status(400).json({
          success: false,
          field: "code",
          message: remaining > 0
            ? `That code isn't right. ${remaining} ${remaining === 1 ? "try" : "tries"} left.`
            : "Too many wrong codes. Request a new one.",
        });
      }

      const user = await User.findById(req.user._id).select("+verificationEmail +pendingVerificationEmail");
      if (!user) return res.status(404).json({ success: false, message: "Account not found." });

      if (channel === "verificationEmail") {
        if (otpStore.get(key) !== challenge) {
          return res.status(400).json({ success: false, message: "Request a new verification code." });
        }
        otpStore.delete(key);
      }

      // Checked again: someone else may have claimed it while the code was pending.
      if (await findOtherOwner(user, channel, challenge.value)) {
        otpStore.delete(key);
        return res.status(409).json({ success: false, message: "That sign-in detail was just taken by another account." });
      }

      const before = { email: user.email, phone: user.phone, role: user.role, _id: user._id };
      if (channel === "verificationEmail") {
        user.verificationEmail = challenge.value;
        user.pendingVerificationEmail = undefined;
      } else if (channel === "email") {
        user.email = challenge.value;
        user.verifiedEmail = challenge.value;
      } else {
        // Free the number from any account where it is no longer the current phone.
        await User.updateMany(
          { verifiedPhone: challenge.value, _id: { $ne: user._id } },
          { $unset: { verifiedPhone: 1 } },
        );
        user.phone = challenge.value;
        user.verifiedPhone = challenge.value;
      }
      // Sign out other devices; this one gets a fresh token below.
      user.sessionsRevokedAt = new Date();
      user.verifiedSessions = [];
      await user.save();
      otpStore.delete(key);

      // Visitor appointments are linked by email: keep them on the account.
      if (channel === "email" && String(user.role || "").toLowerCase() === "visitor") {
        await syncVisitorRecordsForUserUpdate(before, user);
      }

      return res.json({
        success: true,
        message: channel === "verificationEmail"
          ? "Verification email saved. You can receive sign-in codes there."
          : channel === "email" ? "Email verified. You can now sign in with it." : "Mobile number verified. You can now sign in with it.",
        token: generateToken(user._id),
        details: buildSignInDetails(user),
      });
    } catch (error) {
      if (error?.code === 11000) {
        return res.status(409).json({ success: false, message: "That sign-in detail is already used by another account." });
      }
      console.error("Sign-in details verify error:", error?.message || error);
      return res.status(500).json({ success: false, message: "Couldn't save the change. Please try again." });
    }
  });

  // ---------------------------------------------------------------------------
  // Admin-assisted contact setup
  //
  // Accounts created with placeholder contacts can't receive a sign-in code. After an
  // admin checks the person's identity, the admin approves setup (single use, expires,
  // never for their own account). The person then signs in with their password and
  // proves a personal email or mobile number with a code. That finishes the sign-in and
  // saves the contact for future codes; the generated login email is kept.
  // A typed contact alone never authorizes access: the approval is required.
  // ---------------------------------------------------------------------------
  const SETUP_APPROVAL_MS = 30 * 60 * 1000;
  const SETUP_FIELDS = "+contactSetupApprovedBy +contactSetupApprovedAt +contactSetupExpiresAt";
  const SETUP_ROLES = new Set(["student", "teacher", "staff", "security", "guard", "admin"]);
  const setupKey = (userId) => `contact-setup:${userId}`;
  const roleOf = (user) => String(user?.role || "").trim().toLowerCase();
  const isActiveAccount = (user) =>
    user && user.isActive !== false && !["inactive", "suspended", "pending", "rejected"].includes(user.status);
  const activeApprovalAt = (user, now = Date.now()) => {
    const expiresAt = user?.contactSetupExpiresAt ? new Date(user.contactSetupExpiresAt).getTime() : 0;
    const approvedAt = user?.contactSetupApprovedAt ? new Date(user.contactSetupApprovedAt).getTime() : 0;
    return approvedAt && expiresAt > now ? approvedAt : 0;
  };
  const clearApproval = (user) => {
    user.contactSetupApprovedBy = undefined;
    user.contactSetupApprovedAt = undefined;
    user.contactSetupExpiresAt = undefined;
  };
  const maskContact = (channel, value) => (isEmailChannel(channel) ? maskEmail(value) : maskPhone(value));
  const NO_APPROVAL = "Ask your SafePass administrator to check your ID and approve contact setup, then try again.";

  const loadSetupTarget = async (req, res) => {
    if (roleOf(req.user) !== "admin") {
      res.status(403).json({ success: false, message: "Access denied" });
      return null;
    }
    if (String(req.params.id) === String(req.user._id)) {
      res.status(403).json({ success: false, message: "Another administrator must approve setup for your own account." });
      return null;
    }
    const target = await User.findById(req.params.id).select(SETUP_FIELDS);
    if (!target) {
      res.status(404).json({ success: false, message: "Account not found." });
      return null;
    }
    return target;
  };

  router.post("/admin/users/:id/contact-setup", authMiddleware, async (req, res) => {
    try {
      const target = await loadSetupTarget(req, res);
      if (!target) return undefined;
      if (!SETUP_ROLES.has(roleOf(target))) {
        return res.status(400).json({ success: false, message: "Visitors add their own email and number when they register." });
      }
      if (!isActiveAccount(target)) {
        return res.status(400).json({ success: false, message: "Activate this account before approving contact setup." });
      }
      const now = Date.now();
      target.contactSetupApprovedBy = req.user._id;
      target.contactSetupApprovedAt = new Date(now);
      target.contactSetupExpiresAt = new Date(now + SETUP_APPROVAL_MS);
      await target.save();
      otpStore.delete(setupKey(target._id));
      await createSystemActivity({
        actorUser: req.user,
        relatedUser: target,
        activityType: "contact_setup_approved",
        status: "granted",
        location: "Admin",
        notes: `Contact setup approved after an identity check, for ${SETUP_APPROVAL_MS / 60000} minutes.`,
        metadata: { expiresAt: target.contactSetupExpiresAt },
      });
      return res.json({ success: true, expiresAt: target.contactSetupExpiresAt });
    } catch (error) {
      console.error("Contact setup approval error:", error?.message || error);
      return res.status(500).json({ success: false, message: "Couldn't approve contact setup. Please try again." });
    }
  });

  router.delete("/admin/users/:id/contact-setup", authMiddleware, async (req, res) => {
    try {
      const target = await loadSetupTarget(req, res);
      if (!target) return undefined;
      clearApproval(target);
      await target.save();
      otpStore.delete(setupKey(target._id));
      return res.json({ success: true });
    } catch (error) {
      console.error("Contact setup cancel error:", error?.message || error);
      return res.status(500).json({ success: false, message: "Couldn't cancel contact setup. Please try again." });
    }
  });

  router.get("/auth/contact-setup", allowUnverifiedSession, authMiddleware, async (req, res) => {
    const user = await User.findById(req.user._id).select(SETUP_FIELDS);
    const approved = Boolean(activeApprovalAt(user));
    return res.json({ success: true, approved, ...(approved ? { expiresAt: user.contactSetupExpiresAt } : {}) });
  });

  router.post("/auth/contact-setup/request", allowUnverifiedSession, authMiddleware, async (req, res) => {
    try {
      const user = await User.findById(req.user._id).select(`${SETUP_FIELDS} +verificationEmail`);
      const approvedAt = activeApprovalAt(user);
      if (!approvedAt || !isActiveAccount(user)) {
        return res.status(403).json({ success: false, message: NO_APPROVAL });
      }

      const input = typeof req.body?.contact === "string" ? req.body.contact.trim() : "";
      const channel = input.includes("@") ? "verificationEmail" : "phone";
      const value = normalizeValue(channel, input);
      if (!value || isSharedVerificationEmail(channel, value)) {
        return res.status(400).json({
          success: false,
          field: "contact",
          message: channel === "phone"
            ? "Enter a Philippine mobile number, like 09171234567 or +639171234567."
            : "Enter a personal email address that only you can open.",
        });
      }
      if (channel === "phone" && isPlaceholderPhone(value)) {
        return res.status(400).json({ success: false, field: "contact", message: "That's the placeholder number. Enter your own mobile number." });
      }
      if (channel !== "phone" && normalizeEmail(user.email) === normalizeEmail(value)) {
        return res.status(400).json({ success: false, field: "contact", message: "That's your SafePass login address. Enter a personal email you can open." });
      }
      if (await findOtherOwner(user, channel, value)) {
        return res.status(409).json({
          success: false,
          field: "contact",
          message: channel === "phone"
            ? "That mobile number is already used by another account."
            : "That email address is already used by another account.",
        });
      }

      const key = setupKey(user._id);
      const previous = otpStore.get(key);
      if (previous && Date.now() - previous.createdAt < RESEND_AFTER_MS) {
        return res.status(429).json({ success: false, message: "Wait a minute before requesting another code." });
      }
      const limit = requestLimiter.hit({ req, identifier: `contact-setup:${user._id}` });
      if (!limit.allowed) {
        return applyRateLimit(res, limit, "Too many code requests. Please wait a few minutes and try again.");
      }

      const code = crypto.randomInt(100000, 1000000).toString();
      const challenge = {
        purpose: "contact_setup",
        code,
        channel,
        value,
        session: req.token,
        approvedAt,
        createdAt: Date.now(),
        expiresAt: Date.now() + CODE_TTL_MS,
        attempts: 0,
      };
      otpStore.set(key, challenge);
      const delivery = await deliverCode(channel, value, code);
      if (!delivery.ok) {
        if (otpStore.get(key) === challenge) otpStore.delete(key);
        return res.status(delivery.status).json({ success: false, message: delivery.message });
      }
      setTimeout(() => {
        if (otpStore.get(key) === challenge) otpStore.delete(key);
      }, CODE_TTL_MS).unref?.();

      return res.json({
        success: true,
        channel,
        destination: maskContact(channel, value),
        expiresInSeconds: CODE_TTL_MS / 1000,
        resendAfterSeconds: RESEND_AFTER_MS / 1000,
      });
    } catch (error) {
      console.error("Contact setup request error:", error?.message || error);
      return res.status(500).json({ success: false, message: "Couldn't send a code. Please try again." });
    }
  });

  router.post("/auth/contact-setup/verify", allowUnverifiedSession, authMiddleware, async (req, res) => {
    try {
      const limit = verifyLimiter.hit({ req, identifier: `contact-setup-verify:${req.user._id}` });
      if (!limit.allowed) {
        return applyRateLimit(res, limit, "Too many attempts. Please wait a few minutes and try again.");
      }
      const key = setupKey(req.user._id);
      const challenge = otpStore.get(key);
      if (!challenge || challenge.purpose !== "contact_setup" || challenge.session !== req.token ||
          challenge.expiresAt <= Date.now()) {
        if (challenge && challenge.expiresAt <= Date.now()) otpStore.delete(key);
        return res.status(400).json({ success: false, message: "Request a new code from this sign-in." });
      }

      const code = String(req.body?.code || "").replace(/\D/g, "");
      if (code.length !== 6 || !crypto.timingSafeEqual(Buffer.from(code), Buffer.from(challenge.code))) {
        challenge.attempts += 1;
        const remaining = MAX_ATTEMPTS - challenge.attempts;
        if (remaining <= 0) otpStore.delete(key);
        return res.status(400).json({
          success: false,
          field: "code",
          message: remaining > 0
            ? `That code isn't right. ${remaining} ${remaining === 1 ? "try" : "tries"} left.`
            : "Too many wrong codes. Request a new one.",
        });
      }
      // Single use: consumed before anything else can await.
      otpStore.delete(key);

      const user = await User.findById(req.user._id).select(`${SETUP_FIELDS} +verificationEmail +pendingVerificationEmail`);
      if (!user || !isActiveAccount(user) || activeApprovalAt(user) !== challenge.approvedAt) {
        return res.status(403).json({ success: false, message: NO_APPROVAL });
      }
      if (await findOtherOwner(user, challenge.channel, challenge.value)) {
        return res.status(409).json({ success: false, message: "That contact was just taken by another account." });
      }

      if (challenge.channel === "phone") {
        // Free the number from any account where it is no longer the current phone.
        await User.updateMany(
          { verifiedPhone: challenge.value, _id: { $ne: user._id } },
          { $unset: { verifiedPhone: 1 } },
        );
        user.phone = challenge.value;
        user.verifiedPhone = challenge.value;
      } else {
        user.verificationEmail = challenge.value;
        if (user.pendingVerificationEmail === challenge.value) user.pendingVerificationEmail = undefined;
      }
      clearApproval(user);
      await user.save();

      await createSystemActivity({
        actorUser: user,
        relatedUser: user,
        activityType: "contact_setup_completed",
        status: "granted",
        location: "Sign-in",
        notes: `Personal ${challenge.channel === "phone" ? "mobile number" : "email"} added after admin approval.`,
        metadata: { channel: challenge.channel, destination: maskContact(challenge.channel, challenge.value) },
      });

      const token = await completeSignInVerification(user._id, req.tokenPayload);
      return res.json({
        success: true,
        verified: true,
        channel: challenge.channel,
        destination: maskContact(challenge.channel, challenge.value),
        message: challenge.channel === "phone"
          ? "Mobile number saved. Future sign-in codes will be sent there."
          : "Email saved. Future sign-in codes can be sent there.",
        ...(token ? { token } : {}),
      });
    } catch (error) {
      if (error?.code === 11000) {
        return res.status(409).json({ success: false, message: "That contact is already used by another account." });
      }
      console.error("Contact setup verify error:", error?.message || error);
      return res.status(500).json({ success: false, message: "Couldn't save your contact. Please try again." });
    }
  });

  return router;
};
