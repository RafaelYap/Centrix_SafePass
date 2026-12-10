const assert = require("node:assert/strict");
const test = require("node:test");
const baseline = require("../rawColorBaseline.json");
const { findNewRawColors } = require("../checkRawColors.cjs");

test("screens, components, and styles introduce no raw hex colors", () => {
  const results = findNewRawColors(baseline);
  assert.deepEqual(results, [], results.map(([entry]) => entry).join("\n"));
});
