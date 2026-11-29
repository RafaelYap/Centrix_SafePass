// Security and staff screens used toISOString().slice(0, 10), which is the UTC date.
// In Manila (UTC+8) that is still "yesterday" from midnight to 8 AM, so "today" filters
// and appointment day groups were off by one each morning. They now use localDateKey,
// the same helper the Attendance Records screen already uses.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;

const root = path.resolve(__dirname, '../..');

function loadDates() {
  const filename = path.join(root, 'utils/attendanceRecords.js');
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

const { localDateKey } = loadDates();

// 01:00 on 30 November in Manila is 17:00 on 29 November in UTC.
const MANILA_EARLY_MORNING = '2026-11-30T01:00:00+08:00';

function inManila(fn) {
  const old = process.env.TZ;
  process.env.TZ = 'Asia/Manila';
  try {
    const RealDate = Date;
    class Clock extends RealDate {
      constructor(...args) { super(...(args.length ? args : [MANILA_EARLY_MORNING])); }
    }
    return fn({ Date: Clock, Number, localDateKey });
  } finally {
    if (old === undefined) delete process.env.TZ; else process.env.TZ = old;
  }
}

const run = (file, name, context, ...args) =>
  vm.runInNewContext(`(${initializer(file, name)})(...args)`, { ...context, args });

test('security attendance "today" and "week" use the Manila calendar day early in the morning', () => {
  inManila((context) => {
    const file = 'screens/SecurityDashboardScreen.jsx';
    assert.deepEqual(
      { ...run(file, 'getSecurityAttendanceDateRange', context, 'today') },
      { dateFrom: '2026-11-30', dateTo: '2026-11-30' },
    );
    assert.deepEqual(
      { ...run(file, 'getSecurityAttendanceDateRange', context, 'week') },
      { dateFrom: '2026-11-24', dateTo: '2026-11-30' },
    );
  });
});

test('appointments shortly after midnight are grouped under their own local day', () => {
  inManila((context) => {
    const appointment = { visitDate: '2026-12-01T00:30:00+08:00' };
    for (const file of ['screens/SecurityDashboardScreen.jsx', 'screens/StaffDashboardScreen.jsx']) {
      assert.equal(run(file, 'getAppointmentDateKey', context, appointment), '2026-12-01', file);
      assert.equal(run(file, 'getAppointmentDateKey', context, {}), 'unscheduled', file);
    }
  });
});

test('visitor duplicate check compares local days', () => {
  inManila((context) => {
    const file = 'screens/SecurityDashboardScreen.jsx';
    assert.equal(run(file, 'getVisitorDuplicateDayKey', context, '2026-12-01T00:30:00+08:00'), '2026-12-01');
    assert.equal(run(file, 'getVisitorDuplicateDayKey', context, ''), '');
  });
});
