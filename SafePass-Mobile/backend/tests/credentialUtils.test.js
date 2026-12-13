const test = require("node:test");
const assert = require("node:assert/strict");
const {
  buildSignInDetails,
  classifyLoginIdentifier,
  isEmailVerified,
  isPhoneVerified,
  maskEmail,
  maskPhone,
  normalizePhilippineMobile,
} = require("../utils/credentialUtils");

test("Philippine mobile numbers normalize to 09XXXXXXXXX in every common format", () => {
  for (const input of ["09171234567", "+639171234567", "639171234567", "9171234567", "+63 917 123 4567", "0917-123-4567", "(0917) 123 4567"]) {
    assert.equal(normalizePhilippineMobile(input), "09171234567", input);
  }
});

test("generated account IDs and other values are never treated as mobile numbers", () => {
  for (const input of ["STU-2026-123456", "EMP-2026-0042", "12345", "0817123456", "091712345678", "0917 123 456x", ""]) {
    assert.equal(normalizePhilippineMobile(input), "", input);
  }
});

test("a login identifier is read as an email, a mobile number or an account ID", () => {
  assert.deepEqual(classifyLoginIdentifier(" Ana@Example.COM "), { type: "email", value: "ana@example.com" });
  assert.deepEqual(classifyLoginIdentifier("+63 917 123 4567"), { type: "phone", value: "09171234567" });
  assert.deepEqual(classifyLoginIdentifier("STU-2026-123456"), { type: "username", value: "stu-2026-123456" });
});

test("an email or phone is verified only while it equals the value that passed a code", () => {
  assert.equal(isEmailVerified({ email: "a@x.com", verifiedEmail: "A@x.com" }), true);
  assert.equal(isEmailVerified({ email: "new@x.com", verifiedEmail: "a@x.com" }), false);
  assert.equal(isEmailVerified({ email: "staff@sapphire.edu", role: "staff", isVerified: true }), false);
  assert.equal(isEmailVerified({ email: "v@x.com", role: "visitor", isVerified: true }), true, "visitors verify at registration");
  assert.equal(isPhoneVerified({ phone: "+639171234567", verifiedPhone: "09171234567" }), true);
  assert.equal(isPhoneVerified({ phone: "09170000000", verifiedPhone: "09171234567" }), false);
  assert.equal(isPhoneVerified({ phone: "09171234567" }), false);
});

test("sign-in details and masks never expose more than needed", () => {
  assert.deepEqual(
    buildSignInDetails({ username: "stu-1", email: "A@x.com", verifiedEmail: "a@x.com", phone: "+639171234567", password: "secret" }),
    { accountId: "stu-1", email: "a@x.com", emailVerified: true, verificationEmail: "", phone: "09171234567", phoneVerified: false },
  );
  assert.equal(maskEmail("maria@example.com"), "m***@example.com");
  assert.equal(maskPhone("+639171234567"), "0917***4567");
});

test("verification mail sends the backend code and expiry from the dedicated mailbox", async () => {
  const { createVerificationMail, OTP_SENDER } = require("../utils/verificationMail");
  const messages = [];
  const send = createVerificationMail({
    async sendMail(message) {
      messages.push(message);
      return { accepted: [message.to] };
    },
  });
  assert.equal((await send("owner@example.com", "530182", 5)).delivered, true);
  assert.deepEqual(messages[0].from, { name: "SafePass", address: OTP_SENDER });
  assert.equal(messages[0].to, "owner@example.com");
  assert.equal(messages[0].subject, "SafePass - Verification OTP");
  assert.match(messages[0].text, /530182.*5 minutes/);
  // Owner's decision: sign-in codes may go to the shared SafePass inbox, naming the account.
  assert.equal((await send(OTP_SENDER, "604215", 5, "security@sapphire.edu")).delivered, true);
  assert.equal(messages[1].to, OTP_SENDER);
  assert.match(messages[1].subject, /security@sapphire\.edu/);
  assert.match(messages[1].text, /Sign-in code for security@sapphire\.edu[\s\S]*604215/);
  assert.equal((await send("bad address", "530182", 5)).delivered, false);
  assert.equal(messages.length, 2);
});
