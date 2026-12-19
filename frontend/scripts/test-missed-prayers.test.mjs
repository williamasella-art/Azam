// Missed-prayer reminders: yesterday's card on Beranda and the evening recap notification.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => readFileSync(path.join(root, relative), 'utf8');
function loadTs(relative, mocks = {}) {
  const code = ts.transpileModule(read(relative), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  } }).outputText;
  const module = { exports: {} };
  const requireMock = name => { if (name in mocks) return mocks[name]; throw new Error(`Unexpected dependency: ${name}`); };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename: relative })(requireMock, module, module.exports);
  return module.exports;
}

const missed = loadTs('src/missed-prayers.ts');
const dateKeys = loadTs('src/utils/dateKeys.ts');
const offline = loadTs('src/checkin-offline.ts', {
  './api': { api: async () => ({}) }, './i18n': { translate: key => key }, './utils/storage': { storage: {} }, './utils/dateKeys': dateKeys,
});
const reminders = loadTs('src/prayer-reminders.ts');
const ALL = ['Subuh', 'Zuhur', 'Asar', 'Magrib', 'Isya'];
const progress = (over = {}) => ({ insights: { days: 12 }, excused_dates: [], recent: {}, calendar: {}, ...over });

test('yesterday card lists only the prayers yesterday is missing', () => {
  const data = progress({ recent: { '2026-12-19': ['Subuh', 'Zuhur', 'Magrib'], '2026-12-20': ['Subuh'] } });
  assert.deepEqual({ ...missed.missedYesterday(data, '2026-12-20') }, { date: '2026-12-19', prayers: ['Asar', 'Isya'] });
});

test('yesterday card stays away when yesterday is complete, excused, dismissed or before joining', () => {
  const full = progress({ recent: { '2026-12-19': ALL } });
  assert.equal(missed.missedYesterday(full, '2026-12-20'), null);
  const short = { '2026-12-19': ['Subuh'] };
  assert.equal(missed.missedYesterday(progress({ recent: short, excused_dates: ['2026-12-19'] }), '2026-12-20'), null);
  assert.equal(missed.missedYesterday(progress({ recent: short }), '2026-12-20', '2026-12-19'), null);
  assert.equal(missed.missedYesterday(progress({ recent: short, insights: { days: 0 } }), '2026-12-20'), null);
  // A dismissal is for one day only.
  assert.ok(missed.missedYesterday(progress({ recent: { '2026-12-20': ['Subuh'] } }), '2026-12-21', '2026-12-19'));
});

test('no daily nag for someone who logged nothing all week', () => {
  assert.equal(missed.missedYesterday(progress(), '2026-12-20'), null);
  // One log this week makes them a logger: an empty yesterday then asks about all five.
  assert.deepEqual(missed.missedYesterday(progress({ recent: { '2026-12-20': ['Subuh'] } }), '2026-12-20').prayers, ALL);
});

test('yesterday in last month is read from the last seven days, not the month on screen', () => {
  const data = progress({ recent: { '2026-11-30': ['Subuh', 'Zuhur', 'Asar', 'Magrib'] }, calendar: {} });
  assert.deepEqual(missed.missedYesterday(data, '2026-12-01').prayers, ['Isya']);
  assert.equal(missed.shiftDate('2026-03-01', -1), '2026-02-28');
  assert.equal(missed.shiftDate('2024-03-01', -1), '2024-02-29');
});

test('logging yesterday on the 1st keeps its other prayers (the month on screen has no row for it)', () => {
  const before = { today: [], date: '2026-12-01', calendar: {}, completed_dates: [], total: 4,
    recent: { '2026-11-30': ['Subuh', 'Zuhur', 'Asar', 'Magrib'] }, statuses: {} };
  const after = offline.applyLocalCheckin(before, '2026-11-30', 'Isya', true, '2026-12-01', [], { status: 'qadha' });
  assert.deepEqual([...after.recent['2026-11-30']], ALL);
  assert.ok(after.completed_dates.includes('2026-11-30'));
  assert.equal(after.statuses['2026-11-30'].Isya.status, 'qadha');
  assert.equal(missed.missedYesterday({ ...after, insights: { days: 3 }, excused_dates: [] }, '2026-12-01'), null);
});

const day = date => ALL.map((prayer, i) => ({ date, prayer, time: ['04:20', '11:50', '15:10', '17:55', '19:05'][i] }));
const plan = (over = {}) => reminders.planPrayerReminders([...day('2026-12-20'), ...day('2026-12-21')], {
  now: Date.UTC(2026, 11, 19, 20), timezone: 'Asia/Jakarta', prayers: ALL, before: 0, followup: 0, recap: true, ...over,
});

test('evening recap goes out at 21:00 local and names what is still unlogged today', () => {
  const recaps = plan({ completedToday: { date: '2026-12-20', prayers: ['Subuh', 'Zuhur', 'Magrib'] } }).filter(r => r.kind === 'recap');
  assert.equal(recaps.length, 2);
  // 21:00 in Jakarta (UTC+7) is 14:00 UTC.
  assert.equal(new Date(recaps[0].at).toISOString(), '2026-12-20T14:00:00.000Z');
  assert.deepEqual([...recaps[0].missing], ['Asar', 'Isya']);
  // A later day starts with nothing logged.
  assert.deepEqual([...recaps[1].missing], ALL);
});

test('no recap for a complete day, when switched off, and not tied to the Isya alert setting', () => {
  const recaps = plan({ completedToday: { date: '2026-12-20', prayers: ALL } }).filter(r => r.kind === 'recap');
  assert.deepEqual(recaps.map(r => r.date), ['2026-12-21']);
  assert.equal(plan({ recap: false }).filter(r => r.kind === 'recap').length, 0);
  // Isya's own alerts off: the recap still comes, and no Isya alert does.
  const noIsya = plan({ prayers: ['Subuh', 'Zuhur', 'Asar', 'Magrib'] });
  assert.equal(noIsya.filter(r => r.kind === 'recap').length, 2);
  assert.equal(noIsya.filter(r => r.prayer === 'Isya' && r.kind !== 'recap').length, 0);
});

test('recap time follows a late Isya and never runs past 23:30', () => {
  const at = (isya) => new Date(reminders.recapAt('2026-06-20', isya, 'Europe/London')).toISOString();
  // London in June is UTC+1: Isya 22:40 -> 23:30 local cap (22:30 UTC); Isya 20:00 -> 21:30 local (20:30 UTC).
  assert.equal(at('22:40'), '2026-06-20T22:30:00.000Z');
  assert.equal(at('20:00'), '2026-06-20T20:30:00.000Z');
  assert.equal(reminders.recapAt('2026-06-20', '23:25', 'Europe/London'), null);
});

test('the recap opens Beranda and the card suggests qadha without logging by itself', () => {
  const notif = read('src/components/PrayerNotifications.tsx');
  assert.match(notif, /item\.kind === 'recap' \? 'today'/);
  assert.match(notif, /uzur\?\.mode !== 'haid' && uzur\?\.mode !== 'nifas'/);
  const card = read('src/components/MissedPrayersCard.tsx');
  assert.match(card, /suggested: 'qadha'/);
  assert.doesNotMatch(card, /checkin\(/);
  assert.match(read('app/today.tsx'), /go\('home'\)/);
  assert.match(read('src/screens/Home.tsx'), /<MissedYesterdayCard \/>/);
});

test('every language has the new wording', () => {
  const text = read('src/i18n-ui6.ts');
  for (const key of ['ui9.missed.title', 'ui9.missed.sub', 'ui9.missed.sheetTitle', 'ui9.missed.dismiss', 'ui9.recap.title', 'ui9.recap.body', 'ui9.recap.none', 'ui9.recapPref.title', 'ui9.recapPref.sub']) {
    assert.equal(text.split(`"${key}":`).length - 1, 4, key);
  }
});

test('the "Prayed X yet?" follow-up is on by default at a minute value the sheet offers', () => {
  assert.match(read('../backend/server.py'), /notif_followup: Literal\[0, 15, 30, 60\] = 30/);
  assert.match(read('src/components/PrayerNotifications.tsx'), /DEFAULT_FOLLOWUP_MINUTES = 30;/);
  assert.match(read('src/components/SetupSheets.tsx'), /notif_followup \?\? DEFAULT_FOLLOWUP_MINUTES/);
  assert.doesNotMatch(read('src/components/PrayerNotifications.tsx'), /notif_followup \?\? 20/);
});
