// Sign-in details: see and change the email / mobile number used to sign in.
//
// A change needs a signed-in, verified session, the current password, and a code sent
// to the NEW email or number. Nothing is saved until that code is verified. Code
// delivery reuses the existing email sender and SMS provider (and, against a local
// test database only, the existing log-only code mode).
const crypto = require("crypto");
const express = require("express");
const {
  buildSignInDetails,
  isEmailVerified,
  isPhoneVerified,
  isValidEmail,
  maskEmail,
  maskPhone,
  normalizeEmail,
  normalizePhilippineMobile,
} = require("../utils/credentialUtils");

const CODE_TTL_MS = 10 * 60 * 1000;
const RESEND_AFTER_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;
const CHANNELS = new Set(["email", "phone"]);

module.exports = function createAccountCredentialRoutes({
  User,
  authMiddleware,
  otpStore,
  sendEmail,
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

  const normalizeValue = (channel, value) =>
    channel === "email"
      ? (isValidEmail(value) ? normalizeEmail(value) : "")
      : normalizePhilippineMobile(value);

  /** Another account that already signs in with this email or verified number. */
  const findOtherOwner = async (user, channel, value) => {
    if (channel === "email") {
      return User.findOne({ email: value, _id: { $ne: user._id } });
    }
    const holder = await User.findOne({ verifiedPhone: value, _id: { $ne: user._id } });
    // A number verified on another account but no longer its current phone is stale.
    return holder && isPhoneVerified(holder) ? holder : null;
  };

  const deliverCode = async (channel, value, code) => {
    if (channel === "email") {
      if (isPhoneOtpBackendLogModeEnabled()) {
        console.log(`\n========== SIGN-IN EMAIL CODE (local test) ==========\nEmail  : ${value}\nOTP    : ${code}\n=====================================================\n`);
        return { ok: true };
      }
      const delivery = await sendEmail(
        value,
        "Confirm your SafePass email",
        `Your SafePass code is ${code}. Enter it in Sign-in details to use this email to sign in. It expires in 10 minutes. If you didn't ask for this, ignore this email.`,
      );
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
      console.error("Sign-in details SMS error:", error?.message || error);
      return { ok: false, status: 502, message: "We couldn't send the text. Check the number and try again." };
    }
  };

  router.get("/account/sign-in-details", authMiddleware, async (req, res) => {
    res.json({ success: true, details: buildSignInDetails(req.user) });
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
          message: channel === "email"
            ? "Enter a valid email address."
            : "Enter a Philippine mobile number, like 09171234567 or +639171234567.",
        });
      }

      const user = await User.findById(req.user._id);
      if (!user) return res.status(404).json({ success: false, message: "Account not found." });

      const passwordLimit = passwordLimiter.hit({ req, identifier: `credential-password:${user._id}` });
      if (!passwordLimit.allowed) {
        return applyRateLimit(res, passwordLimit, "Too many attempts. Please wait a few minutes and try again.");
      }
      const currentPassword = typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
      if (!currentPassword || !(await user.comparePassword(currentPassword))) {
        return res.status(403).json({ success: false, field: "currentPassword", message: "Your current password is incorrect." });
      }

      const alreadyVerified = channel === "email"
        ? normalizeEmail(user.email) === value && isEmailVerified(user)
        : normalizePhilippineMobile(user.phone) === value && isPhoneVerified(user);
      if (alreadyVerified) {
        return res.status(400).json({ success: false, field: "value", message: "That's already your verified sign-in detail." });
      }

      if (await findOtherOwner(user, channel, value)) {
        return res.status(409).json({
          success: false,
          field: "value",
          message: channel === "email"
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
      const challenge = { code, channel, value, createdAt: Date.now(), expiresAt: Date.now() + CODE_TTL_MS, attempts: 0 };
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
        destination: channel === "email" ? maskEmail(value) : maskPhone(value),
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

      const user = await User.findById(req.user._id);
      if (!user) return res.status(404).json({ success: false, message: "Account not found." });

      // Checked again: someone else may have claimed it while the code was pending.
      if (await findOtherOwner(user, channel, challenge.value)) {
        otpStore.delete(key);
        return res.status(409).json({ success: false, message: "That sign-in detail was just taken by another account." });
      }

      const before = { email: user.email, phone: user.phone, role: user.role, _id: user._id };
      if (channel === "email") {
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
        message: channel === "email" ? "Email verified. You can now sign in with it." : "Mobile number verified. You can now sign in with it.",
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

  return router;
};
