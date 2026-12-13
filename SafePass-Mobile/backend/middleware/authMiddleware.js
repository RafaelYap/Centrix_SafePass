const jwt = require("jsonwebtoken");
const User = require("../models/User");

const normalizeRole = (role = "") => {
  const normalized = String(role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (
    [
      "guard",
      "security_staff",
      "security_officer",
      "security_guard",
      "guard_officer",
    ].includes(normalized)
  ) {
    return "security";
  }
  return normalized;
};

const isSecurityDepartmentUser = (user = {}) => {
  const role = normalizeRole(user?.role);
  if (role === "security") return true;

  const department = String(user?.department || "").trim().toLowerCase();
  const position = String(user?.position || "").trim().toLowerCase();
  return role === "staff" && (department.includes("security") || position.includes("security"));
};

const getRequiredEnvValue = (name) => {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
};

// ---- Sign-in stages ----
// A password login returns a token with stage "password". It only opens the
// verification routes (and logout) until the user passes a second step: the
// account's phone code, an email code, a trusted device or an authenticator code.
// Passing one records the token's id (jti) on the account, so the same token then
// works everywhere; that keeps installed app versions, which keep their login token,
// working. Tokens without a stage (issued before this change, or by Google/Apple/
// Facebook/passkey sign-in) are treated as verified until they expire.
const PASSWORD_STAGE = "password";
const MAX_VERIFIED_SESSIONS = 20;

const isSessionVerified = (user, tokenPayload, now = Date.now()) => {
  if (tokenPayload?.stage !== PASSWORD_STAGE) return true;
  const tokenId = String(tokenPayload?.jti || "");
  if (!tokenId) return false;
  return (user?.verifiedSessions || []).some(
    (session) => session?.id === tokenId && new Date(session.expiresAt).getTime() > now,
  );
};

/** Record that this login token passed verification. Caller saves the user. */
const markSessionVerified = (user, tokenPayload, now = Date.now()) => {
  const tokenId = String(tokenPayload?.jti || "");
  if (!user || tokenPayload?.stage !== PASSWORD_STAGE || !tokenId) return false;
  const expiresAt = new Date((Number(tokenPayload.exp) || 0) * 1000 || now);
  const current = (user.verifiedSessions || []).filter(
    (session) => session?.id && session.id !== tokenId && new Date(session.expiresAt).getTime() > now,
  );
  user.verifiedSessions = [...current, { id: tokenId, expiresAt }].slice(-MAX_VERIFIED_SESSIONS);
  return true;
};

/** Put before authMiddleware on the routes a password-only session may use. */
const allowUnverifiedSession = (req, res, next) => {
  req.allowUnverifiedSession = true;
  next();
};

const authMiddleware = async (req, res, next) => {
  try {
    const token = req.header("Authorization")?.replace("Bearer ", "");

    if (!token) {
      return res.status(401).json({ error: "No token provided" });
    }

    const decoded = jwt.verify(token, getRequiredEnvValue("JWT_SECRET"));
    const user = await User.findById(decoded.userId).select("-password +verifiedSessions");

    if (!user) {
      return res.status(401).json({ error: "User not found" });
    }

    // Changing an email or mobile number signs out sessions issued before the change.
    const revokedAt = user.sessionsRevokedAt ? new Date(user.sessionsRevokedAt).getTime() : 0;
    if (revokedAt && Number(decoded.iat || 0) < Math.floor(revokedAt / 1000)) {
      return res.status(401).json({
        success: false,
        code: "SESSION_REVOKED",
        error: "Your sign-in details changed. Please sign in again.",
      });
    }

    if (!req.allowUnverifiedSession && !isSessionVerified(user, decoded)) {
      return res.status(401).json({
        success: false,
        code: "VERIFICATION_REQUIRED",
        error: "Finish signing in with your verification code.",
      });
    }

    req.user = user;
    req.token = token;
    req.tokenPayload = decoded;
    next();
  } catch (error) {
    res.status(401).json({ error: "Please authenticate" });
  }
};

const requireRoles = (...roles) => {
  const allowedRoles = new Set(roles.flat().map(normalizeRole).filter(Boolean));

  return (req, res, next) => {
    const userRole = normalizeRole(req.user?.role);
    const securityDepartmentAllowed =
      allowedRoles.has("security") && isSecurityDepartmentUser(req.user);
    if (!userRole || (!allowedRoles.has(userRole) && !securityDepartmentAllowed)) {
      return res.status(403).json({
        success: false,
        message: "Access denied",
      });
    }
    next();
  };
};

module.exports = {
  allowUnverifiedSession,
  isSessionVerified,
  markSessionVerified,
  PASSWORD_STAGE,
  authMiddleware,
  isSecurityDepartmentUser,
  normalizeRole,
  requireRoles,
};
