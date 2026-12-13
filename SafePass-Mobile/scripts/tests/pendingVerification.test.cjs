const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');

const filename = path.resolve(__dirname, '../../utils/pendingVerification.js');
const { code } = babel.transformSync(fs.readFileSync(filename, 'utf8'), {
  filename, babelrc: false, configFile: false,
  plugins: [require('@babel/plugin-transform-modules-commonjs')],
});

// Loads the module fresh, as a page reload does, sharing one tab's sessionStorage.
const load = (sessionStorage, now = () => Date.now()) => {
  const context = { exports: {}, window: { sessionStorage }, Date: { now } };
  vm.runInNewContext(code, context, { filename });
  return context.exports;
};
const memoryStorage = () => {
  const items = new Map();
  return {
    getItem: (key) => (items.has(key) ? items.get(key) : null),
    setItem: (key, value) => items.set(key, String(value)),
    removeItem: (key) => items.delete(key),
    size: () => items.size,
  };
};

test('a web reload keeps the sign-in step for the code screen', () => {
  const storage = memoryStorage();
  load(storage).setPendingVerification({ email: 'security@sapphire.edu', tempToken: 'jwt-1', user: { role: 'security' } });
  const restored = load(storage).getPendingVerification();
  assert.equal(restored.email, 'security@sapphire.edu');
  assert.equal(restored.tempToken, 'jwt-1');
  assert.equal(restored.user.role, 'security');
});

test('the saved sign-in step expires after 10 minutes and is cleared after use', () => {
  const storage = memoryStorage();
  const start = 1_800_000_000_000;
  load(storage, () => start).setPendingVerification({ email: 'a@sapphire.edu', tempToken: 'jwt-2' });
  assert.equal(load(storage, () => start + 11 * 60 * 1000).getPendingVerification(), null);

  load(storage, () => start).setPendingVerification({ email: 'a@sapphire.edu', tempToken: 'jwt-3' });
  load(storage, () => start).clearPendingVerification();
  assert.equal(load(storage, () => start).getPendingVerification(), null);
  assert.equal(storage.size(), 0);
});

test('without web storage (mobile) it still works in memory', () => {
  const context = { exports: {} };
  vm.runInNewContext(code, context, { filename });
  context.exports.setPendingVerification({ tempToken: 'jwt-4' });
  assert.equal(context.exports.getPendingVerification().tempToken, 'jwt-4');
});
