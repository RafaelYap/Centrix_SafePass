const { normalizeVerificationEmail } = require("./credentialUtils");

const OTP_SENDER = "sapphire.safepass@gmail.com";
const OTP_SUBJECT = "SafePass - Verification OTP";

const isOtpSender = (address = "") =>
  normalizeVerificationEmail(String(address).match(/<([^>]+)>/)?.[1] || address) ===
  normalizeVerificationEmail(OTP_SENDER);

const createVerificationMail = (transport) => async (recipient, code, expiresInMinutes) => {
  if (!transport || typeof recipient !== "string" || recipient.length > 254 ||
      !/^[^\s@<>,;:"()\\]+@[a-z\d.-]+\.[a-z\d-]+$/i.test(recipient) ||
      isOtpSender(recipient)) {
    return { success: false, delivered: false };
  }

  try {
    const result = await transport.sendMail({
      from: { name: "SafePass", address: OTP_SENDER },
      to: recipient,
      subject: OTP_SUBJECT,
      text: `Your SafePass verification code is ${code}. It expires in ${expiresInMinutes} minutes. If you did not request this code, ignore this email.`,
    });
    const delivered = result.accepted?.length === 1;
    return { success: delivered, delivered };
  } catch {
    console.error("Verification email delivery failed.");
    return { success: false, delivered: false };
  }
};

module.exports = { OTP_SENDER, isOtpSender, createVerificationMail };
