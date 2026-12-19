// Local-only tests for calculation-method choice and multi-day prayer reminders.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function loadTs(relative, mocks = {}) {
  const file = path.join(root, relative);
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  } }).outputText;
  const module = { exports: {} };
  const requireMock = name => {
    if (name in mocks) return mocks[name];
    throw new Error(`Unexpected dependency: ${name}`);
  };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename: file })(requireMock, module, module.exports);
  return module.exports;
}

const method = loadTs('src/prayer-method.ts');
const reminders = loadTs('src/prayer-reminders.ts');

test('recommends the local authority, then sensible defaults', () => {
  assert.equal(method.recommendedMethod('Asia/Jakarta'), 'kemenag');
  assert.equal(method.recommendedMethod('Asia/Kuala_Lumpur'), 'jakim');
  assert.equal(method.recommendedMethod('Europe/Istanbul'), 'diyanet');
  assert.equal(method.recommendedMethod('America/Chicago'), 'isna');
  assert.equal(method.recommendedMethod('Europe/London'), 'mwl');
  assert.equal(method.recommendedMethod(null), 'mwl');
  assert.equal(method.recommendedMadhab('Asia/Karachi'), 'hanafi');
  assert.equal(method.recommendedMadhab('Asia/Jakarta'), 'standard');
});

test('auto choices resolve from the timezone; explicit choices win', () => {
  const auto = method.resolvePrayerCalc({ timezone: 'Asia/Karachi' });
  assert.equal(auto.method, 'karachi'); assert.equal(auto.school, 1); assert.equal(auto.autoMethod, true);
  const manual = method.resolvePrayerCalc({ timezone: 'Asia/Karachi', calc_method: 'mwl', asr_madhab: 'standard' });
  assert.equal(manual.method, 'mwl'); assert.equal(manual.school, 0); assert.equal(manual.autoMadhab, false);
  const bogus = method.resolvePrayerCalc({ timezone: 'Asia/Jakarta', calc_method: 'nope', asr_madhab: 'x' });
  assert.equal(bogus.method, 'kemenag'); assert.equal(bogus.madhab, 'standard');
  assert.match(method.calcQuery(manual), /^&method=\d+&school=0$/);
});

test('every method has an AlAdhan id and a label', () => {
  for (const key of method.METHOD_ORDER) {
    assert.equal(typeof method.METHOD_ID[key], 'number', key);
    assert.ok(method.METHOD_LABEL[key], key);
  }
});

test('zonedEpoch converts wall time in a zone, including DST zones', () => {
  assert.equal(new Date(reminders.zonedEpoch('2026-12-14', '04:00', 'Asia/Jakarta')).toISOString(), '2026-12-13T21:00:00.000Z');
  assert.equal(new Date(reminders.zonedEpoch('2026-07-01', '13:00', 'Europe/London')).toISOString(), '2026-07-01T12:00:00.000Z');
  assert.equal(new Date(reminders.zonedEpoch('2026-12-01', '13:00', 'Europe/London')).toISOString(), '2026-12-01T13:00:00.000Z');
});

test('plans heads-up, adhan and follow-up across days, skipping the past and logged prayers', () => {
  const schedule = [
    { date: '2026-12-14', prayer: 'Subuh', time: '04:00' },
    { date: '2026-12-14', prayer: 'Zuhur', time: '11:50' },
    { date: '2026-12-15', prayer: 'Subuh', time: '04:01' },
  ];
  const now = reminders.zonedEpoch('2026-12-14', '05:00', 'Asia/Jakarta');
  const plan = reminders.planPrayerReminders(schedule, { now, timezone: 'Asia/Jakarta', prayers: ['Subuh', 'Zuhur'], before: 10, followup: 30,
    completedToday: { date: '2026-12-14', prayers: ['Zuhur'] } });
  assert.deepEqual(plan.map(p => `${p.date} ${p.prayer} ${p.kind}`), [
    '2026-12-14 Zuhur before', '2026-12-14 Zuhur adhan', '2026-12-15 Subuh before', '2026-12-15 Subuh adhan', '2026-12-15 Subuh followup',
  ]);
  assert.ok(plan.every((p, i) => i === 0 || p.at >= plan[i - 1].at));
});

test('never exceeds the iOS-safe budget', () => {
  const schedule = [];
  for (let d = 14; d < 28; d++) for (const [prayer, time] of [['Subuh', '04:00'], ['Zuhur', '11:50'], ['Asar', '15:10'], ['Magrib', '18:00'], ['Isya', '19:10']])
    schedule.push({ date: `2026-12-${d}`, prayer, time });
  const plan = reminders.planPrayerReminders(schedule, { now: reminders.zonedEpoch('2026-12-14', '00:00', 'Asia/Jakarta'), timezone: 'Asia/Jakarta',
    prayers: ['Subuh', 'Zuhur', 'Asar', 'Magrib', 'Isya'], before: 10, followup: 15 });
  assert.ok(plan.length <= reminders.REMINDER_BUDGET);
  assert.equal(plan[0].prayer, 'Subuh');
});
