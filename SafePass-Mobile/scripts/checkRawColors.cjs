const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const sources = ["screens", "components", "styles"];
const exclusions = new Set(["styles/PrintStyles.js"]);
const pattern = /(?<![\w#])#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{4}|[\da-f]{3})(?![\w])/gi;

function scanRawColors() {
  const results = {};
  function visit(relativePath) {
    if (exclusions.has(relativePath)) return;
    const absolutePath = path.join(root, relativePath);
    const stat = fs.statSync(absolutePath);
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(absolutePath).sort()) visit(`${relativePath}/${name}`);
      return;
    }
    if (!/\.[cm]?[jt]sx?$/.test(relativePath)) return;
    for (const match of fs.readFileSync(absolutePath, "utf8").matchAll(pattern)) {
      const key = `${relativePath} ${match[0].toUpperCase()}`;
      results[key] = (results[key] || 0) + 1;
    }
  }
  sources.forEach(visit);
  return results;
}

function findNewRawColors(baseline) {
  return Object.entries(scanRawColors()).filter(([key, count]) => count > (baseline[key] || 0));
}

if (require.main === module) {
  const baseline = require("./rawColorBaseline.json");
  const results = process.argv.includes("--all") ? Object.entries(scanRawColors()) : findNewRawColors(baseline);
  for (const [key, count] of results) console.log(`${key} (${count})`);
  if (!process.argv.includes("--all") && results.length) process.exitCode = 1;
}

module.exports = { findNewRawColors, scanRawColors };
