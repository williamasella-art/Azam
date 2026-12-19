// Fasting-mode rules: which fast falls on a day, and which reminders are planned.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, 'src/fasting.ts');
const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const mod = { exports: {} };
vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename: file })(() => { throw new Error('no deps'); }, mod, mod.exports);
const { fastFor, fastsOn, parseHijri, planFastReminders, minusMinutes, weekdayOf } = mod.exports;

const h = (day, month, year = 1448) => ({ day, month, year });

test('Ramadan is automatic, whatever the user enabled', () => {
  assert.equal(fastFor(h(12, 9), 3, []), 'ramadan');
});

test('Eid and Tasyrik are never fasting days, even on a Monday or the 13th', () => {
  assert.deepEqual(fastsOn(h(1, 10), 1), []);
  assert.deepEqual(fastsOn(h(10, 12), 4), []);
  assert.deepEqual(fastsOn(h(13, 12), 1), []);
});

test('sunnah fasts only show when turned on; the rarer one wins', () => {
  assert.equal(fastFor(h(6, 7), 1, []), null);
  assert.equal(fastFor(h(6, 7), 1, ['senin_kamis']), 'senin_kamis');
  assert.equal(fastFor(h(9, 12), 4, ['senin_kamis', 'arafah']), 'arafah');
  assert.equal(fastFor(h(14, 3), 4, ['senin_kamis', 'ayyamul_bidh']), 'ayyamul_bidh');
  assert.equal(fastFor(h(10, 1), 2, ['asyura']), 'asyura');
  assert.equal(fastFor(h(9, 1), 2, ['asyura']), 'asyura');
  assert.equal(fastFor(h(5, 10), 2, ['syawal']), 'syawal');
  assert.equal(fastFor(null, 1, ['senin_kamis']), null);
});

test('parses the prayer API hijri object', () => {
  assert.deepEqual(parseHijri({ day: '06', month: { number: 7 }, year: '1448' }), h(6, 7));
  assert.equal(parseHijri(undefined), null);
  assert.equal(weekdayOf('2026-12-14'), 1);
  assert.equal(minusMinutes('04:08', 40), '03:28');
});

test('tomorrow\'s Monday fast plans niat tonight, sahur before imsak, and iftar at Maghrib', () => {
  const plan = planFastReminders(
    { date: '2026-12-13', hijri: h(5, 7), subuh: '04:07', magrib: '18:01' },
    { date: '2026-12-14', hijri: h(6, 7), subuh: '04:08', magrib: '18:02' },
    { kinds: ['senin_kamis'], sahurBefore: 30, iftar: true, niat: true });
  assert.deepEqual(plan.map(r => [r.kind, r.at.date, r.at.time]), [
    ['niat', '2026-12-13', '20:30'], ['sahur', '2026-12-14', '03:28'], ['iftar', '2026-12-14', '18:02'],
  ]);
});

test('Ramadan nights get sahur and iftar but no nightly niat nudge; nothing when no fast', () => {
  const plan = planFastReminders(
    { date: '2027-02-10', hijri: h(3, 9), subuh: '04:30', magrib: '18:20' },
    { date: '2027-02-11', hijri: h(4, 9), subuh: '04:30', magrib: '18:20' },
    { kinds: [], sahurBefore: 45, iftar: false, niat: true });
  assert.deepEqual(plan.map(r => r.kind), ['sahur', 'sahur']);
  assert.deepEqual(planFastReminders({ date: '2026-12-15', hijri: h(7, 7), subuh: '04:08' }, null, { kinds: ['senin_kamis'], sahurBefore: 30, iftar: true, niat: true }), []);
});
