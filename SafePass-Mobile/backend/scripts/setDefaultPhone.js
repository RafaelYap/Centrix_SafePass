// Give accounts a placeholder mobile number until they add their real one.
//
// The placeholder becomes the "number on file": sign-in codes go there until the
// person enters their own number (Sign-in details, or "use a different number" at the
// code step), which then replaces it and becomes their verified number.
//
// Usage (from SafePass-Mobile/backend, with MONGODB_URI set or in .env):
//   node scripts/setDefaultPhone.js                 dry run: counts only, changes nothing
//   node scripts/setDefaultPhone.js --apply         back up, then fill accounts that have
//                                                   no valid Philippine mobile number
//   node scripts/setDefaultPhone.js --apply --all   back up, then overwrite EVERY account
//   --number 09XXXXXXXXX                            placeholder (default 09156717201)
//
// --apply first writes every account's current phone/verifiedPhone to
// phone-backup-<timestamp>.json (readable only by you), so the change can be undone:
//   node scripts/setDefaultPhone.js --restore phone-backup-<timestamp>.json
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const { normalizePhilippineMobile } = require("../utils/credentialUtils");

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};

const placeholder = normalizePhilippineMobile(option("--number", "09156717201"));
const apply = flag("--apply");
const overwriteAll = flag("--all");
const restoreFile = option("--restore", "");

async function main() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is not set.");
  if (!placeholder) throw new Error("--number must be a Philippine mobile number like 09171234567.");
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 20000 });
  const users = mongoose.connection.db.collection("users");
  console.log(`Database: ${mongoose.connection.name}`);

  if (restoreFile) {
    const backup = JSON.parse(fs.readFileSync(restoreFile, "utf8"));
    let restored = 0;
    for (const entry of backup.accounts) {
      const update = { $set: { phone: entry.phone ?? "" } };
      if (entry.verifiedPhone) update.$set.verifiedPhone = entry.verifiedPhone;
      else update.$unset = { verifiedPhone: "" };
      const result = await users.updateOne({ _id: new mongoose.Types.ObjectId(entry._id) }, update);
      restored += result.modifiedCount;
    }
    console.log(`Restored ${restored} of ${backup.accounts.length} accounts from ${restoreFile}.`);
    return;
  }

  const all = await users.find({}, { projection: { phone: 1, verifiedPhone: 1 } }).toArray();
  const targets = all.filter((user) => overwriteAll || !normalizePhilippineMobile(user.phone));
  console.log(`Accounts: ${all.length}`);
  console.log(`With a valid mobile number already: ${all.length - all.filter((u) => !normalizePhilippineMobile(u.phone)).length}`);
  console.log(`Would set ${placeholder} on: ${targets.length}${overwriteAll ? " (every account, --all)" : " (accounts with no valid mobile number)"}`);

  if (!apply) {
    console.log("Dry run: nothing changed. Add --apply to make the change.");
    return;
  }

  const backupPath = path.resolve(`phone-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  const backup = {
    createdAt: new Date().toISOString(),
    database: mongoose.connection.name,
    accounts: all.map((user) => ({ _id: String(user._id), phone: user.phone ?? "", verifiedPhone: user.verifiedPhone || null })),
  };
  fs.writeFileSync(backupPath, JSON.stringify(backup, null, 2), { mode: 0o600 });
  console.log(`Backup of all ${all.length} accounts written to ${backupPath}`);

  // Only "phone" changes. verifiedPhone is left alone: the placeholder is never a
  // verified number, and an account whose phone no longer equals its verifiedPhone
  // simply counts as unverified until its owner verifies a real number.
  const result = await users.updateMany(
    { _id: { $in: targets.map((user) => user._id) } },
    { $set: { phone: placeholder, updatedAt: new Date() } },
  );
  console.log(`Updated ${result.modifiedCount} accounts.`);
}

main()
  .catch((error) => {
    console.error(`Failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
