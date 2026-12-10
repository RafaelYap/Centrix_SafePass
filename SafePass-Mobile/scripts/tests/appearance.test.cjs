const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const source = fs.readFileSync(path.join(__dirname, "../../theme/appearance.js"), "utf8");
const appearance = import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);

test("appearance migrates legacy dark mode only when no valid preference exists", async () => {
  const { readAppearancePreference } = await appearance;
  assert.equal(readAppearancePreference(null, "true"), "dark");
  assert.equal(readAppearancePreference(null, "false"), "system");
  assert.equal(readAppearancePreference("system", "true"), "system");
  assert.equal(readAppearancePreference("light", "true"), "light");
});

test("system appearance follows the device with a light fallback", async () => {
  const { resolveAppearance } = await appearance;
  assert.equal(resolveAppearance("system", "dark"), "dark");
  assert.equal(resolveAppearance("system", null), "light");
  assert.equal(resolveAppearance("light", "dark"), "light");
});
