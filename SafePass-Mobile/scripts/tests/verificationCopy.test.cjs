// The student/teacher verification screen told teachers it was opening their
// "student campus dashboard", and the Teacher label depended on the raw role casing.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;

const root = path.resolve(__dirname, '../..');

function loadModule(file) {
  const filename = path.join(root, file);
  const { code } = babel.transformSync(fs.readFileSync(filename, 'utf8'), {
    filename, babelrc: false, configFile: false,
    plugins: [require('@babel/plugin-transform-modules-commonjs')],
  });
  const context = { exports: {}, require: () => ({}) };
  vm.runInNewContext(code, context);
  return context.exports;
}

function initializer(file, name) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  let result;
  traverse(parser.parse(source, { sourceType: 'module', plugins: ['jsx'] }), {
    VariableDeclarator(p) {
      if (p.node.id.name === name) result = source.slice(p.node.init.start, p.node.init.end);
    },
  });
  assert.ok(result, `${name} not found in ${file}`);
  return result;
}

const { normalizeRole } = loadModule('utils/authFlow.js');
const getVerificationConfig = vm.runInNewContext(
  `(${initializer('screens/VerificationScreen.jsx', 'getVerificationConfig')})`,
  { normalizeRole },
);

test('teachers are told they are opening the teacher dashboard', () => {
  for (const role of ['teacher', 'Teacher']) {
    const config = getVerificationConfig(role);
    assert.equal(config.roleLabel, 'Teacher', role);
    assert.match(config.subtitle, /your teacher campus dashboard/, role);
    assert.doesNotMatch(config.subtitle, /student/, role);
  }
});

test('students keep the student wording', () => {
  const config = getVerificationConfig('student');
  assert.equal(config.roleLabel, 'Student');
  assert.match(config.subtitle, /your student campus dashboard/);
});
