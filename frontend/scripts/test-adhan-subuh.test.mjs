// Subuh plays its own adhan (with "ash-shalatu khairum minan naum") in every path: the in-app player,
// the Android service at prayer time, and both test buttons in Settings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file, encoding = 'utf8') => readFileSync(path.join(root, file), encoding);
const service = 'modules/azam-blocker/android/src/main/java/com/azam/blocker/AzamAdhanPlaybackService.kt';

test('the Subuh recording ships identically to the app and the Android service', () => {
  const app = read('assets/audio/adhan_subuh.mp3', null);
  const raw = read('modules/azam-blocker/android/src/main/res/raw/adhan_subuh.mp3', null);
  assert.ok(app.length > 500_000);
  assert.ok(app.equals(raw));
  assert.ok(!app.subarray(0, 3).equals(globalThis.Buffer.from('ID3')), 'tags and cover art are stripped');
});

test('the in-app player picks the Subuh adhan for Subuh only', () => {
  const player = read('src/components/AdhanPlayer.tsx');
  assert.match(player, /Subuh: require\('\.\.\/\.\.\/assets\/audio\/adhan_subuh\.mp3'\)/);
  assert.match(player, /const adhanAudioFor = \(prayer\?: string\) => prayer === 'Subuh' \? 'Subuh' : 'regular';/);
  assert.match(player, /control\.play\(prayer\.name\);/);
  assert.match(player, /player\.replace\(ADHAN_AUDIO\[audio\]\)/);
});

test('the Android service picks the Subuh adhan at prayer time and in the preview', () => {
  const kt = read(service);
  assert.match(kt, /if \(prayer == "Subuh"\) R\.raw\.adhan_subuh else R\.raw\.adhan/);
  assert.match(kt, /openRawResourceFd\(adhanAudio\(entry\.prayer\)\)/);
  assert.match(kt, /openRawResourceFd\(adhanAudio\(prayer\)\)/);
  assert.doesNotMatch(kt, /openRawResourceFd\(R\.raw\.adhan\)/);
  assert.match(kt, /startPreview\(intent\.getStringExtra\(AzamAdhanScheduler\.EXTRA_PRAYER\)\)/);
  assert.match(read('modules/azam-blocker/android/src/main/java/com/azam/blocker/AzamBlockerModule.kt'), /AsyncFunction\("previewAdhan"\) \{ prayer: String\? ->/);
});

test('Settings can test the Subuh adhan, labelled in every language', () => {
  const settings = read('src/screens/Settings.tsx');
  assert.match(settings, /testID="settings-adhan-test-subuh-button"[^>]*onPress=\{\(\) => void testAdhan\('Subuh'\)\}/);
  assert.match(settings, /await blocker\.previewAdhan\(prayer\);/);
  assert.match(settings, /playAdhanPreview\(prayer\);/);
  assert.equal((read('src/i18n.ts').match(/settings\.adhanTestSubuh/g) || []).length, 4);
});

test('the credits name both adhan recordings', () => {
  const credits = read('src/i18n-ui6.ts');
  assert.match(credits, /"ui9\.credit\.msg": "Azan Subuh: rekaman milik Azam\.\\nAzan Zuhur sampai Isya: rekaman azan Masjid Nabawi/);
  assert.match(credits, /"ui9\.credit\.msg": "Fajr adhan: Azam's own recording\./);
});
