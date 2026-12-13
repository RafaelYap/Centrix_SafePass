// Sign-in credentials: verified email / mobile number and how a login identifier is read.
//
// An account's email or phone counts as verified only while it still equals the value
// that passed a code (verifiedEmail / verifiedPhone). If an admin later edits the
// email or phone, it simply becomes unverified again: nothing needs to be cleared.

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const normalizeEmail = (value = "") => String(value || "").trim().toLowerCase();

const normalizeVerificationEmail = (value) => {
  const email = normalizeEmail(value);
  const [local, domain, extra] = email.split("@");
  return extra === undefined && (domain === "gmail.com" || domain === "googlemail.com")
    ? `${local.split("+")[0].replace(/\./g, "")}@gmail.com`
    : email;
};

const isSharedRecoveryInbox = (value) => [
  "sapphire.safepass@gmail.com",
  process.env.SHARED_RECOVERY_EMAIL,
].some((email) => email && normalizeVerificationEmail(email) === normalizeVerificationEmail(value));

const isValidEmail = (value = "") => EMAIL_PATTERN.test(normalizeEmail(value));

/**
 * Normalize a Philippine mobile number to 09XXXXXXXXX.
 * Accepts 09XXXXXXXXX, +639XXXXXXXXX, 639XXXXXXXXX and 9XXXXXXXXX, with spaces,
 * dashes or brackets. Returns "" for anything else, so generated account IDs are
 * never mistaken for phone numbers.
 */
const normalizePhilippineMobile = (value = "") => {
  const raw = String(value || "").trim();
  if (!/^\+?[\d\s\-()]+$/.test(raw)) return "";
  const digits = raw.replace(/\D/g, "");
  if (/^09\d{9}$/.test(digits)) return digits;
  if (/^639\d{9}$/.test(digits)) return `0${digits.slice(2)}`;
  if (/^9\d{9}$/.test(digits)) return `0${digits}`;
  return "";
};

/** Work out whether a login identifier is an email, a mobile number or an account ID. */
const classifyLoginIdentifier = (value = "") => {
  const raw = String(value || "").trim();
  if (raw.includes("@")) return { type: "email", value: normalizeEmail(raw) };
  const mobile = normalizePhilippineMobile(raw);
  if (mobile) return { type: "phone", value: mobile };
  return { type: "username", value: raw.toLowerCase() };
};

const isEmailVerified = (user = {}) => {
  const email = normalizeEmail(user.email);
  if (!email) return false;
  if (user.verifiedEmail) return normalizeEmail(user.verifiedEmail) === email;
  // Visitors confirm their email with a code when they register (isVerified).
  return String(user.role || "").toLowerCase() === "visitor" && user.isVerified === true;
};

const isPhoneVerified = (user = {}) => {
  const phone = normalizePhilippineMobile(user.phone);
  return Boolean(phone) && normalizePhilippineMobile(user.verifiedPhone) === phone;
};

const buildSignInDetails = (user = {}) => ({
  accountId: String(user.username || ""),
  email: normalizeEmail(user.email),
  emailVerified: isEmailVerified(user),
  verificationEmail: user.verificationEmail || "",
  phone: normalizePhilippineMobile(user.phone) || String(user.phone || ""),
  phoneVerified: isPhoneVerified(user),
});

const maskEmail = (email = "") => {
  const [name = "", domain = ""] = normalizeEmail(email).split("@");
  return name && domain ? `${name[0]}***@${domain}` : "";
};

const maskPhone = (phone = "") => {
  const normalized = normalizePhilippineMobile(phone);
  return normalized ? `${normalized.slice(0, 4)}***${normalized.slice(-4)}` : "";
};

module.exports = {
  buildSignInDetails,
  classifyLoginIdentifier,
  isEmailVerified,
  isPhoneVerified,
  isValidEmail,
  isSharedRecoveryInbox,
  maskEmail,
  maskPhone,
  normalizeEmail,
  normalizeVerificationEmail,
  normalizePhilippineMobile,
};
