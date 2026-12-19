// "Ayat di layar kunci": static checks of the native renderer, its wiring and the settings sheet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => readFileSync(path.join(root, file), 'utf8');
const kotlin = read('modules/azam-blocker/android/src/main/java/com/azam/blocker/AzamLockVerse.kt');

test('the verse is set on the lock screen only, and turning it off gives the lock screen back', () => {
  assert.match(kotlin, /setBitmap\(bitmap, null, true, WallpaperManager\.FLAG_LOCK\)/);
  assert.doesNotMatch(kotlin, /FLAG_SYSTEM/, 'the home screen wallpaper is never touched');
  assert.match(kotlin, /clear\(WallpaperManager\.FLAG_LOCK\)/);
  assert.match(kotlin, /"top" -> h \* 0\.3f/);
  assert.match(kotlin, /"bottom" -> h \* 0\.8f - cardHeight/);
});

test('the phone changes the verse after midnight from a stored week, without the app', () => {
  assert.match(kotlin, /setAndAllowWhileIdle\(AlarmManager\.RTC_WAKEUP/);
  assert.match(kotlin, /set\(Calendar\.HOUR_OF_DAY, 0\); set\(Calendar\.MINUTE, 1\)/);
  assert.match(kotlin, /filter \{ it\.date <= day \}\.maxByOrNull \{ it\.date \}/);
  const manifest = read('modules/azam-blocker/android/src/main/AndroidManifest.xml');
  assert.match(manifest, /android\.permission\.SET_WALLPAPER/);
  assert.match(manifest, /android:name="\.AzamLockVerseReceiver"/);
  const lock = read('src/lock-verse.ts');
  assert.match(lock, /export const LOCK_VERSE_DAYS = 7;/);
  assert.match(lock, /\/quran\/daily\?day=\$\{date\}&lang=\$\{lang\}/);
});

test('the sheet offers designs, colours and positions with a real preview, and an honest note', () => {
  const sheet = read('src/components/LockVerseSheet.tsx');
  for (const id of ['lock-verse-design', 'lock-verse-theme', 'lock-verse-position', 'lock-verse-preview', 'lock-verse-apply', 'lock-verse-off']) assert.match(sheet, new RegExp(`testID=(\\{?)"?${id}`));
  assert.match(sheet, /backgroundColor: c\.errorSoft/);
  assert.match(sheet, /chipOn: \{ backgroundColor: c\.gold \}/);
  const settings = read('src/screens/Settings.tsx');
  assert.match(settings, /testID="settings-lock-verse-button"/);
  const i18n = read('src/i18n-ui6.ts');
  for (const key of ['ui10.lv.title', 'ui10.lv.note', 'ui10.lv.pos.top', 'ui10.lv.design.translation', 'ui10.lv.theme.dawn']) assert.equal((i18n.match(new RegExp(`"${key}":`, 'g')) || []).length, 4, key);
});

// ---- Behaviour of src/lock-verse.ts with the server, storage and phone faked ----

function loadLockVerse({ fail = [], permission = { granted: true, canAskAgain: true } } = {}) {
  const calls = { api: [], configure: [], asked: 0, active: 0, most: 0 };
  const store = new Map();
  const fakes = {
    '@/src/api': { api: async url => {
      calls.api.push(url); calls.active += 1; calls.most = Math.max(calls.most, calls.active);
      await new Promise(resolve => setTimeout(resolve, 1)); calls.active -= 1;
      const day = /day=([\d-]+)/.exec(url)[1];
      if (fail.includes(day)) throw new Error('offline');
      return { data: { teksArab: 'آية', teksIndonesia: `Arti ${day}`, surah: 'Al-Insyirah', number: 94, nomorAyat: 5 } };
    } },
    '@/src/utils/storage': { storage: { getItem: async (key, fallback) => (store.has(key) ? store.get(key) : fallback), setItem: async (key, value) => { store.set(key, value); } } },
    '@/src/utils/dateKeys': { dateKeyAddDays: (from, days) => { const d = new Date(`${from}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); } },
    '@/modules/azam-blocker/src': { configureLockVerse: async json => { calls.configure.push(JSON.parse(json)); return true; }, previewLockVerse: async () => null },
    'expo-notifications': {
      getPermissionsAsync: async () => permission,
      requestPermissionsAsync: async () => { calls.asked += 1; return { granted: true, canAskAgain: true }; },
    },
  };
  const source = read('src/lock-verse.ts');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const mod = { exports: {} };
  const requireFake = name => { if (!(name in fakes)) throw new Error(`Unexpected dependency ${name}`); return fakes[name]; };
  vm.runInThisContext(`(function (require, module, exports) {${js}\n})`)(requireFake, mod, mod.exports);
  return { lv: mod.exports, calls, store };
}

test('a week of verses is fetched one day at a time, skipping a day that fails', async () => {
  const { lv, calls } = loadLockVerse({ fail: ['2026-12-21'] });
  const verses = await lv.loadLockVerses('id', '2026-12-19');
  assert.equal(calls.most, 1, 'never two requests at once');
  assert.equal(calls.api.length, 7);
  assert.deepEqual(verses.map(v => v.date), ['2026-12-19', '2026-12-20', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25']);
  assert.equal(verses[0].ref, 'QS. Al-Insyirah 94:5');
});

test('the notification alone is enough to send the week to the phone; the wallpaper stays off', async () => {
  const { lv, calls, store } = loadLockVerse();
  const ok = await lv.saveLockVerse('u1', { ...lv.DEFAULT_LOCK_VERSE, notify: true }, 'id', 'Ayat hari ini');
  assert.equal(ok, true);
  const sent = calls.configure.at(-1);
  assert.equal(sent.notify, true); assert.equal(sent.enabled, false); assert.equal(sent.verses.length, 7);
  assert.equal(JSON.parse(store.get('lock-verse:u1')).notify, true);
  assert.equal((await lv.getLockVerse('u1')).notify, true);
  assert.match(store.get('lock-verse-sync:u1'), /\|id$/);
});

test('a short week is not marked done, so the next app start fetches it again', async () => {
  const { lv, calls, store } = loadLockVerse({ fail: [lvDay(2), lvDay(4)] });
  assert.equal(await lv.saveLockVerse('u1', { ...lv.DEFAULT_LOCK_VERSE, notify: true }, 'id', 'Ayat hari ini'), true);
  assert.equal(calls.configure.at(-1).verses.length, 5);
  assert.equal(store.has('lock-verse-sync:u1'), false);
  await lv.refreshLockVerse('u1', 'id', 'Ayat hari ini');
  assert.equal(calls.configure.length, 2, 'refreshed again');
});

test('turning both off sends nothing to load and nothing is refreshed', async () => {
  const { lv, calls } = loadLockVerse();
  assert.equal(await lv.saveLockVerse('u1', lv.DEFAULT_LOCK_VERSE, 'id', 'Ayat hari ini'), true);
  assert.equal(calls.api.length, 0);
  await lv.refreshLockVerse('u1', 'id', 'Ayat hari ini');
  assert.equal(calls.configure.length, 1);
});

test('notification permission is asked only when it is missing and may still be asked', async () => {
  let loaded = loadLockVerse({ permission: { granted: true, canAskAgain: true } });
  assert.equal(await loaded.lv.ensureNotificationPermission(), true); assert.equal(loaded.calls.asked, 0);
  loaded = loadLockVerse({ permission: { granted: false, canAskAgain: true } });
  assert.equal(await loaded.lv.ensureNotificationPermission(), true); assert.equal(loaded.calls.asked, 1);
  loaded = loadLockVerse({ permission: { granted: false, canAskAgain: false } });
  assert.equal(await loaded.lv.ensureNotificationPermission(), false); assert.equal(loaded.calls.asked, 0);
});

function lvDay(offset) { const d = new Date(); d.setDate(d.getDate() + offset); const pad = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }

test('the phone says when Carousel Wallpaper covers the verse, and the notification is quiet and readable when locked', () => {
  assert.match(kotlin, /Settings\.System\.getString\(context\.contentResolver, LockVerseRules\.PROVIDER_KEY\)/);
  assert.match(kotlin, /"carousel" to LockVerseRules\.carouselActive\(authority\)/);
  assert.match(kotlin, /putInt\(KEY_WALLPAPER_ID, id\)/);
  assert.match(kotlin, /LockVerseRules\.mayClear\(ours, lockWallpaperId\(context\)\)/, 'turning off never wipes the phone\'s own picture');
  assert.match(kotlin, /Intent\("com\.miui\.android\.fashiongallery\.setting\.SETTING"\)/);
  assert.match(kotlin, /NotificationManager\.IMPORTANCE_DEFAULT\)\.apply \{\s*setSound\(null, null\); enableVibration\(false\)/);
  assert.match(kotlin, /lockscreenVisibility = Notification\.VISIBILITY_PUBLIC/);
  assert.match(kotlin, /setVisibility\(Notification\.VISIBILITY_PUBLIC\)/);
  assert.match(kotlin, /intent\?\.action == Intent\.ACTION_BOOT_COMPLETED/, 'a reboot clears notifications, so it is posted again');
  const rules = read('modules/azam-blocker/android/src/main/java/com/azam/blocker/LockVerseRules.kt');
  assert.match(rules, /!value\.contains\("none_provider", ignoreCase = true\)/);
  const sheet = read('src/components/LockVerseSheet.tsx');
  for (const id of ['lock-verse-covered-open', 'lock-verse-notify-card', 'lock-verse-notify']) assert.match(sheet, new RegExp(`testID="${id}"`));
  assert.match(sheet, /testID=\{carousel \? 'lock-verse-carousel' : 'lock-verse-replaced'\}/);
  assert.match(sheet, /AppState\.addEventListener\('change', state => \{ if \(state === 'active'\) setStatus\(lockVerseStatus\(\)\); \}\)/);
  assert.match(sheet, /warnButton: \{[^}]*backgroundColor: c\.actionSoft \}/, 'secondary button is pale gold, never blue');
  const i18n = read('src/i18n-ui6.ts');
  for (const key of ['ui10.lv.carouselTitle', 'ui10.lv.carouselBody', 'ui10.lv.replacedBody', 'ui10.lv.useNotify', 'ui10.lv.openSettings', 'ui10.lv.notifyTitle', 'ui10.lv.notifySub', 'ui10.lv.notifyOn', 'ui10.lv.notifyOff', 'ui10.lv.notifyDenied']) {
    assert.equal((i18n.match(new RegExp(`"${key}":`, 'g')) || []).length, 4, key);
  }
});

test('the verse notification is shown on locked HyperOS lock screens', () => {
  const service = read('modules/azam-blocker/android/src/main/java/com/azam/blocker/AzamAccessibilityService.kt');
  // Posted anew each time: HyperOS keeps notifications seen while the phone was in use off the lock screen.
  assert.match(kotlin, /manager\.cancel\(NOTIFICATION_ID\)\s+manager\.notify\(NOTIFICATION_ID/);
  assert.match(service, /if \(LockVerseRules.mayRepost\(screenOffAt, verseRepostPausedUntil\)\) mainHandler.post\(verseRepost\)/);
  assert.match(service, /keepWaitingForLock\(now, screenOffAt\)\) mainHandler.postDelayed\(this, LockVerseRules.REPOST_POLL_MS\)/);
  assert.match(service, /if \(LockVerseRules.shouldPause\(verseRepostWakes\)\) \{ verseRepostPausedUntil = now \+ LockVerseRules.WAKE_PAUSE_MS/);
  // Swiped away: no more reposts that day.
  assert.match(kotlin, /setDeleteIntent\(/);
  assert.match(kotlin, /getString\(KEY_DISMISSED, null\) == today\(\)\) return false/);
});
