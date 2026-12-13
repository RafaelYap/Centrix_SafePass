const { normalizeVerificationEmail } = require("./credentialUtils");

const OTP_SENDER = "sapphire.safepass@gmail.com";
const OTP_SUBJECT = "SafePass - Verification OTP";

const isOtpSender = (address = "") =>
  normalizeVerificationEmail(String(address).match(/<([^>]+)>/)?.[1] || address) ===
  normalizeVerificationEmail(OTP_SENDER);

// accountLabel names the account when the code goes to the shared SafePass inbox.
const createVerificationMail = (transport) => async (recipient, code, expiresInMinutes, accountLabel = "") => {
  if (!transport || typeof recipient !== "string" || recipient.length > 254 ||
      !/^[^\s@<>,;:"()\\]+@[a-z\d.-]+\.[a-z\d-]+$/i.test(recipient)) {
    return { success: false, delivered: false };
  }
  const account = String(accountLabel || "").replace(/[\r\n]/g, " ").slice(0, 254);

  try {
    const result = await transport.sendMail({
      from: { name: "SafePass", address: OTP_SENDER },
      to: recipient,
      subject: account ? `${OTP_SUBJECT} - ${account}` : OTP_SUBJECT,
      text: `${account ? `Sign-in code for ${account}.\n\n` : ""}Your SafePass verification code is ${code}. It expires in ${expiresInMinutes} minutes. If you did not request this code, ignore this email.`,
    });
    const delivered = result.accepted?.length === 1;
    return { success: delivered, delivered };
  } catch {
    console.error("Verification email delivery failed.");
    return { success: false, delivered: false };
  }
};

module.exports = { OTP_SENDER, isOtpSender, createVerificationMail };
