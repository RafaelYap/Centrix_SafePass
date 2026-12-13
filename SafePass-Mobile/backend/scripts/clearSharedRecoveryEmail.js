// Clear the recovery email on accounts where it is the shared SafePass inbox
// (sapphire.safepass@gmail.com, in any spelling Gmail treats as the same inbox).
// The accounts themselves are not changed otherwise. Sign-in codes for every
// account already go to that inbox (see /api/auth/request-sign-in-email-otp).
//
// Usage (from SafePass-Mobile/backend, with MONGODB_URI set or in .env):
//   node scripts/clearSharedRecoveryEmail.js            dry run: counts only
//   node scripts/clearSharedRecoveryEmail.js --apply    clear the field
//
// Undo: set recoveryEmail back to sapphire.safepass@gmail.com on the account IDs
// listed in the cleared-recovery-email-<time>.json file --apply writes.
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const { isSharedRecoveryInbox } = require("../utils/credentialUtils");

const apply = process.argv.includes("--apply");

async function main() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is not set.");
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 20000 });
  const users = mongoose.connection.db.collection("users");
  console.log(`Database: ${mongoose.connection.name}`);

  const withRecovery = await users
    .find({ recoveryEmail: { $type: "string", $ne: "" } }, { projection: { recoveryEmail: 1 } })
    .toArray();
  const targets = withRecovery.filter((user) => isSharedRecoveryInbox(user.recoveryEmail));
  console.log(`Accounts with a recovery email: ${withRecovery.length}`);
  console.log(`Recovery email is the shared SafePass inbox: ${targets.length}`);

  if (!apply) {
    console.log("Dry run: nothing changed. Add --apply to clear the field on those accounts.");
    return;
  }
  if (targets.length === 0) return;

  const listPath = path.resolve(`cleared-recovery-email-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  fs.writeFileSync(
    listPath,
    JSON.stringify({ clearedAt: new Date().toISOString(), database: mongoose.connection.name,
      accounts: targets.map((user) => ({ _id: String(user._id), recoveryEmail: user.recoveryEmail })) }, null, 2),
    { mode: 0o600 },
  );
  console.log(`List of changed accounts written to ${listPath}`);

  const result = await users.updateMany(
    { _id: { $in: targets.map((user) => user._id) } },
    { $unset: { recoveryEmail: "" }, $set: { updatedAt: new Date() } },
  );
  console.log(`Cleared the recovery email on ${result.modifiedCount} accounts.`);
}

main()
  .catch((error) => {
    console.error(`Failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
