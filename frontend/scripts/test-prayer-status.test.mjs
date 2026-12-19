// Local-only tests for prayer status, uzur-aware streaks and prayer time offsets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { loadI18n } from './i18n-for-tests.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function loadTs(relative, mocks = {}) {
  const file = path.join(root, relative);
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  } }).outputText;
  const module = { exports: {} };
  const requireMock = name => {
    if (name in mocks) return mocks[name];
    if (/(^|\/)i18n$/.test(name)) return loadI18n();
    throw new Error(`Unexpected dependency: ${name}`);
  };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename: file })(requireMock, module, module.exports);
  return module.exports;
}

const dateKeys = loadTs('src/utils/dateKeys.ts');
const offline = loadTs('src/checkin-offline.ts', { './api': { api: async () => ({}) }, './utils/storage': { storage: {} }, './utils/dateKeys': dateKeys });
const offsets = loadTs('src/prayer-offsets.ts');
const status = loadTs('src/prayer-status.ts');

const list = [
  { name: 'Subuh', time: '04:07' }, { name: 'Zuhur', time: '11:47' }, { name: 'Asar', time: '15:14' },
  { name: 'Magrib', time: '18:01' }, { name: 'Isya', time: '19:17' },
];

test('prayer window: Subuh closes at sunrise, Isya stays open to midnight', () => {
  assert.equal(status.prayerWindow(list, 'Subuh', '04:30', '05:32'), 'open');
  assert.equal(status.prayerWindow(list, 'Subuh', '06:00', '05:32'), 'passed');
  assert.equal(status.prayerWindow(list, 'Zuhur', '11:00', '05:32'), 'upcoming');
  assert.equal(status.prayerWindow(list, 'Asar', '17:00', '05:32'), 'open');
  assert.equal(status.prayerWindow(list, 'Asar', '18:30', '05:32'), 'passed');
  assert.equal(status.prayerWindow(list, 'Isya', '23:50', '05:32'), 'open');
});

test('suggested status follows the window', () => {
  assert.equal(status.suggestedStatus('open', true), 'ontime');
  assert.equal(status.suggestedStatus('passed', true), 'ontime');
  assert.equal(status.suggestedStatus('passed', false), 'qadha');
});

test('offsets shift times, clamp to ±30 and never leave the day', () => {
  assert.equal(offsets.shiftTime('04:07', 3), '04:10');
  assert.equal(offsets.shiftTime('00:05', -10), '00:00');
  assert.equal(offsets.shiftTime('23:55', 10), '23:59');
  assert.deepEqual(offsets.normalizeOffsets({ Subuh: 45, Isya: -2, Asar: 0, Zuhur: 'x' }), { Subuh: 30, Isya: -2 });
  const shifted = offsets.applyPrayerOffsets({ prayers: list }, { Subuh: 2 });
  assert.equal(shifted.prayers[0].time, '04:09');
  assert.equal(shifted.prayers[0].original_time, '04:07');
  assert.equal(shifted.prayers[1].time, '11:47');
  const same = { prayers: list };
  assert.equal(offsets.applyPrayerOffsets(same, {}), same);
});

test('streak bridges uzur days without counting them, like the server', () => {
  const stats = offline.calculateProgressStats(['2026-12-06', '2026-12-07', '2026-12-11', '2026-12-12'], '2026-12-13', ['2026-12-08', '2026-12-09', '2026-12-10']);
  assert.equal(stats.streak, 4);
  assert.equal(stats.best, 4);
  const plain = offline.calculateProgressStats(['2026-12-06', '2026-12-07', '2026-12-11', '2026-12-12'], '2026-12-13');
  assert.equal(plain.streak, 2);
});

test('local check-in keeps status and drops the reason for on-time prayers', () => {
  const day = '2026-12-13';
  let value = offline.applyLocalCheckin(undefined, day, 'Subuh', true, day, [], { status: 'late', reason: 'tidur' });
  assert.deepEqual(value.statuses[day].Subuh, { status: 'late', reason: 'tidur' });
  value = offline.applyLocalCheckin(value, day, 'Zuhur', true, day, [], { status: 'ontime', reason: 'kerja' });
  assert.deepEqual(value.statuses[day].Zuhur, { status: 'ontime', reason: null });
  value = offline.applyLocalCheckin(value, day, 'Subuh', false, day);
  assert.equal(value.statuses[day].Subuh, undefined);
  assert.deepEqual(value.today, ['Zuhur']);
});
