// Sedekah Jumat: honest "Segera" until payments open, Rupiah amounts, a weekly Friday reminder, strings in 4 languages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { loadI18n } from './i18n-for-tests.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => readFileSync(path.join(root, relative), 'utf8');

function load(relative, mocks) {
  const compiled = ts.transpileModule(read(relative), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const mod = { exports: {} };
  const scope = vm.createContext({ console, Promise, Math, Date, Number, String, Object, Array, Set });
  vm.runInContext(`(function(require,module,exports){${compiled}\n})`, scope, { filename: relative })(name => {
    if (name in mocks) return mocks[name];
    throw new Error(`Unexpected dependency in ${relative}: ${name}`);
  }, mod, mod.exports);
  return mod.exports;
}

function loadSedekah() {
  const stored = new Map();
  const storage = { getItem: async (key, fallback) => stored.has(key) ? stored.get(key) : fallback, setItem: async (key, value) => { stored.set(key, value); return true; } };
  const sedekah = load('src/sedekah.ts', {
    'react-native': { Platform: { OS: 'android' } },
    './api': { api: async () => ({}) },
    './i18n': { translate: key => key },
    './utils/storage': { storage },
  });
  return { sedekah, stored };
}

function fakeNotifications() {
  const calls = [];
  return {
    calls,
    SchedulableTriggerInputTypes: { WEEKLY: 'weekly' }, AndroidImportance: { DEFAULT: 3 },
    cancelScheduledNotificationAsync: async id => { calls.push(['cancel', id]); },
    setNotificationChannelAsync: async (id, channel) => { calls.push(['channel', id, channel]); },
    scheduleNotificationAsync: async request => { calls.push(['schedule', request]); return request.identifier; },
  };
}

test('Rupiah is written the Indonesian way and amounts stay within Rp5.000 to Rp10.000.000', () => {
  const { sedekah } = loadSedekah();
  assert.equal(sedekah.formatRupiah(10_000), 'Rp10.000');
  assert.equal(sedekah.formatRupiah(1_234_567), 'Rp1.234.567');
  assert.equal(sedekah.formatRupiah(0), 'Rp0');
  assert.deepEqual([...sedekah.SEDEKAH_AMOUNTS], [10_000, 25_000, 50_000, 100_000]);
  assert.equal(sedekah.validSedekahAmount(4_999), false);
  assert.equal(sedekah.validSedekahAmount(5_000), true);
  assert.equal(sedekah.validSedekahAmount(10_000_000), true);
  assert.equal(sedekah.validSedekahAmount(10_000_001), false);
});

test('giving opens only when the server takes payments or runs in test mode', () => {
  const { sedekah } = loadSedekah();
  assert.equal(sedekah.sedekahOpen(null), false);
  assert.equal(sedekah.sedekahOpen({ payments_live: false, test_mode: false }), false);
  assert.equal(sedekah.sedekahOpen({ payments_live: false, test_mode: true }), true);
  assert.equal(sedekah.sedekahOpen({ payments_live: true, test_mode: false }), true);
});

test('the reminder is a weekly Friday 09:00 notification on its own channel', async () => {
  const { sedekah } = loadSedekah();
  const n = fakeNotifications();
  await sedekah.syncSedekahReminder(true, n);
  const schedule = n.calls.find(call => call[0] === 'schedule')[1];
  assert.deepEqual({ ...schedule.trigger }, { type: 'weekly', weekday: 6, hour: 9, minute: 0, channelId: 'azam-sedekah' }, 'expo weekday 6 = Friday');
  assert.equal(schedule.identifier, 'azam-sedekah-friday');
  assert.equal(schedule.content.title, 'sedekah.n.title');
  assert.equal(schedule.content.data.type, 'sedekah');
  assert.deepEqual(n.calls[0], ['cancel', 'azam-sedekah-friday'], 'replaces any earlier one');
  assert.ok(n.calls.some(call => call[0] === 'channel' && call[1] === 'azam-sedekah'));
});

test('the reminder is on by default, can be switched off, and logout cancels it', async () => {
  const { sedekah, stored } = loadSedekah();
  assert.equal(await sedekah.readSedekahReminder('u1'), true);
  let heard = 0; const stop = sedekah.subscribeSedekahReminder(() => { heard += 1; });
  await sedekah.setSedekahReminder('u1', false);
  stop();
  assert.equal(await sedekah.readSedekahReminder('u1'), false);
  assert.equal(stored.get('azam-sedekah-reminder:u1'), false);
  assert.equal(heard, 1);
  const off = fakeNotifications();
  await sedekah.syncSedekahReminder(false, off);
  assert.deepEqual(off.calls, [['cancel', 'azam-sedekah-friday']]);
  const logout = fakeNotifications();
  await sedekah.cancelSedekahReminder('u1', logout);
  assert.deepEqual(logout.calls, [['cancel', 'azam-sedekah-friday']]);
});

test('the reminder respects the reminder switch in Settings and the phone permission', () => {
  const source = read('src/components/SedekahNotifications.tsx');
  assert.match(source, /const allowed = !!settings\?\.notifications && notificationPermission === 'granted';/);
  assert.match(source, /await syncSedekahReminder\(SEDEKAH_ENABLED && on && allowed\)/);
  assert.match(source, /go\('sedekah'\)/);
});

test('while payments are not live the screen says "Segera" and the give button cannot be pressed', () => {
  const screen = read('src/screens/Sedekah.tsx');
  assert.match(screen, /const open = sedekahOpen\(data\);/);
  assert.match(screen, /\{!open && <SoonBadge \/>\}/);
  assert.match(screen, /\{!open && <View style=\{s\.note\} testID="sedekah-soon-note">/);
  assert.match(screen, /title=\{open \? t\('sedekah\.give', \{ amount: formatRupiah\(amount\) \}\) : t\('sedekah\.soonButton'\)\}/);
  assert.match(screen, /disabled=\{!open \|\| !valid\}/);
  assert.match(screen, /\{!!data\?\.test_mode && <T[^>]*testID="sedekah-test-note"/);
  // The pool total (and how many gave) is never shown: only the Friday it is given out.
  assert.doesNotMatch(screen, /week\.total|week\.donors|last\.total|last\.donors|sedekah-week-card/);
  assert.match(screen, /t\('sedekah\.givenOn', \{ date: fridayLong\(week\.friday\) \}\)/);
  assert.doesNotMatch(screen, /total: \d|donors: \d/);
});

test('Home links to Sedekah beside Mode puasa, marked "Segera" until real payments are live', () => {
  const home = read('src/screens/Home.tsx');
  // Half a row each: one row to scroll past instead of two, and the shortcut row keeps its four icons.
  assert.match(home, /\{SEDEKAH_ENABLED \? <View style=\{s\.pair\}><FastingCard compact beside \/><SedekahHomeCard \/><\/View> : <FastingCard compact \/>\}/);
  assert.doesNotMatch(home, /key: 'sedekah'/);
  assert.match(home, /tileWrap: \{ width: '24%' \},/);
  assert.match(read('src/components/Fasting.tsx'), /<Tap testID="home-fasting-button" onPress=\{open\} style=\{\[s\.row, beside && s\.rowBeside\]\}/);
  const card = read('src/components/SedekahCard.tsx');
  // Narrow: Mode puasa keeps most of the row.
  assert.match(card, /<Tap testID="home-sedekah-button" onPress=\{\(\) => go\('sedekah'\)\} style=\{s\.card\}/);
  assert.match(card, /card: \{ flexGrow: 1, flexBasis: 92,/);
  assert.match(card, /const soon = !\(data \|\| stored\)\?\.payments_live;/);
  assert.match(card, /\{soon && <View style=\{s\.dot\} testID="home-sedekah-soon">/);
  assert.match(card, /enabled: false/, 'Home never calls the server for it');
  assert.doesNotMatch(card, /withRepeat|Animated/, 'no looping animation on Home');
  assert.match(card, /backgroundColor: c\.gold \}/, 'the badge is solid gold');
  assert.match(read('src/AppContext.tsx'), /\| 'sedekah';/);
});

test('after giving, a sheet thanks the giver with the prayer for whoever gives', () => {
  const screen = read('src/screens/Sedekah.tsx');
  assert.match(screen, /setModal\(\{ type: 'sedekah-thanks', title: t\('sedekah\.thanksTitle'\), amount: formatRupiah\(donation\.amount\), date: fridayLong\(donation\.friday\), test: donation\.test \}\);/);
  assert.doesNotMatch(screen, /sedekah\.thanks'/, 'no passing toast');
  const sheet = read('src/components/SedekahThanks.tsx');
  assert.match(sheet, /const GIVER_DUA = 'آجَرَكَ اللّٰهُ فِيمَا أَعْطَيْتَ\\nوَبَارَكَ لَكَ فِيمَا أَبْقَيْتَ\\nوَجَعَلَهُ لَكَ طَهُورًا';/);
  assert.doesNotMatch(sheet, /GIVER_DUA = '[^']*،/, 'no Arabic comma (reads like a mim in Amiri)');
  assert.match(sheet, /\{lang !== 'ar' && <T size=\{13\} muted style=\{s\.center\}>\{t\('sedekah\.thanksDua'\)\}<\/T>\}/);
  assert.match(sheet, /title=\{t\('sedekah\.amin'\)\}/);
  assert.doesNotMatch(sheet, /springify|withSpring|withRepeat/, 'calm motion only');
  assert.match(read('src/components/GlobalOverlay.tsx'), /\{modal\.type === 'sedekah-thanks' && <SedekahThanksSheet \/>\}/);
  assert.equal(loadI18n('id').translate('sedekah.amin'), 'Aamiin');
});

test('every Sedekah string exists in all four languages and is registered', () => {
  const source = read('src/i18n-sedekah.ts');
  const blocks = Object.fromEntries(['id', 'en', 'ms', 'ar'].map(lang => {
    const start = source.indexOf(`const ${lang}`);
    const end = source.indexOf(`// @end-${lang}`);
    assert.ok(start >= 0 && end > start, lang);
    return [lang, [...source.slice(start, end).matchAll(/"(sedekah\.[^"]+)": "([^"]*)"/g)].map(m => [m[1], m[2]])];
  }));
  const keys = blocks.id.map(([key]) => key);
  assert.ok(keys.length >= 30);
  for (const lang of ['en', 'ms', 'ar']) {
    assert.deepEqual(blocks[lang].map(([key]) => key), keys, `${lang} has the same keys in the same order`);
    for (const [key, value] of blocks[lang]) assert.ok(value.trim(), `${lang} ${key} is empty`);
  }
  assert.match(read('src/i18n.ts'), /\.\.\.SEDEKAH_TEXT\[lang\]/);
  for (const lang of ['id', 'en', 'ms', 'ar']) {
    const i18n = loadI18n(lang);
    assert.notEqual(i18n.translate('sedekah.soon'), 'sedekah.soon', lang);
  }
  const id = loadI18n('id');
  assert.equal(id.translate('sedekah.soon'), 'SEGERA');
  assert.equal(id.translate('sedekah.heroText'), 'Uang yang terkumpul tiap minggu dibagikan ke dhuafa setiap Jumat.');
  loadI18n('id');
});

test('the server refuses money with the same "segera hadir" message until a gateway exists', () => {
  const server = readFileSync(path.join(root, '../backend/sedekah.py'), 'utf8');
  assert.match(server, /raise HTTPException\(503, 'Sedekah Jumat segera hadir\.'\)/);
  assert.match(server, /^PAYMENT_GATEWAY = None$/m);
  assert.match(read('src/i18n-sedekah.ts'), /"sedekah\.soonToast": "Sedekah Jumat segera hadir\."/);
});

test('Sedekah has pictures, not only text: a hero picture, the dua picture after giving, 3D icons in the history', () => {
  const screen = read('src/screens/Sedekah.tsx');
  assert.match(screen, /<Image source=\{STORY_ART\.sedekahGive\}/);
  assert.match(screen, /<Art name="heart" size=\{30\} \/>/);
  assert.match(screen, /<Art name="gift" size=\{30\} \/>/);
  assert.match(read('src/components/SedekahThanks.tsx'), /<Image source=\{STORY_ART\.sedekahDua\}/);
  const assets = read('src/assets.ts');
  for (const file of ['sedekah-give', 'sedekah-dua']) {
    assert.match(assets, new RegExp(`require\\('\\.\\./assets/images/story/${file}\\.webp'\\)`));
    const size = statSync(new URL(`../assets/images/story/${file}.webp`, import.meta.url)).size;
    assert.ok(size > 5000 && size < 60000, `${file}.webp is ${size} bytes`);
  }
});

test('Sedekah is switched off for now but kept: one switch hides the Beranda card, the reminder and the reminder tap', () => {
  // Founder, 20 Dec 2026: hide it until it is time; keep everything so it can come back by flipping SEDEKAH_ENABLED.
  assert.match(read('src/sedekah.ts'), /^export const SEDEKAH_ENABLED = false;$/m);
  const notes = read('src/components/SedekahNotifications.tsx');
  assert.match(notes, /await syncSedekahReminder\(SEDEKAH_ENABLED && on && allowed\);/, 'an already scheduled reminder is cancelled');
  assert.match(notes, /if \(!SEDEKAH_ENABLED \|\| notification\?\.request/, 'an old reminder tap opens nothing');
  // Nothing else opens the screen.
  const entries = ['src/screens/Home.tsx', 'src/screens/Settings.tsx', 'src/components/GlobalOverlay.tsx', 'app/index.tsx']
    .filter(file => /go\('sedekah'\)/.test(read(file)));
  assert.deepEqual(entries, []);
  // Mode puasa keeps its long subtitle when it has the row alone.
  assert.match(read('src/components/Fasting.tsx'), /const sub = beside \? .*: \(n \? t\('ui9\.fast\.activeSub', \{ n \}\) : t\('ui9\.fast\.offSub'\)\);/);
});
