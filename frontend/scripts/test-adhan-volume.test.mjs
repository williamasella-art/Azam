import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const K = 'modules/azam-blocker/android/src/main/java/com/azam/blocker/';
const service = read(`${K}AzamAdhanPlaybackService.kt`);

test('the adhan plays at the user\'s own level, on a squared curve, and a new level is heard at once', () => {
  const store = read(`${K}BlockerStore.kt`);
  assert.match(store, /fun adhanVolume\(context: Context\): Float = prefs\(context\)\.getFloat\(ADHAN_VOLUME, 1f\)\.coerceIn\(MIN_ADHAN_VOLUME, 1f\)/);
  assert.match(service, /private fun gain\(\): Float = BlockerStore\.adhanVolume\(this\)\.let \{ it \* it \}/);
  // Both the real adhan and its Settings test.
  assert.equal((service.match(/gain\(\)\.let \{ setVolume\(it, it\) \}/g) || []).length, 2);
  assert.match(service, /fun applyVolume\(\) \{\n\s+instance\?\.applyGain\(\)/);
  const module = read(`${K}AzamBlockerModule.kt`);
  assert.match(module, /AsyncFunction\("setAdhanVolume"\) \{ level: Double ->[\s\S]*?BlockerStore\.setAdhanVolume\(context, level\.toFloat\(\)\)\n\s+AzamAdhanPlaybackService\.applyVolume\(\)/);
  assert.match(module, /AsyncFunction\("getAdhanVolume"\)/);
});

test('the phone\'s volume buttons reach the adhan while it sounds, and are let go after', () => {
  assert.match(service, /MediaSession\(this, "AzamAdhan"\)\.apply \{\n\s+setPlaybackToLocal\(audioAttributes\(\)\)\n\s+setPlaybackState\(PlaybackState\.Builder\(\)\.setState\(PlaybackState\.STATE_PLAYING, 0L, 1f\)\.build\(\)\)\n\s+isActive = true/);
  assert.equal((service.match(/mediaPlayer = player\n\s+startVolumeKeys\(\)/g) || []).length, 2);
  // Real adhan finished, its test finished, and the service torn down.
  assert.equal((service.match(/mediaPlayer = null\n\s+stopVolumeKeys\(\)/g) || []).length, 3);
  assert.match(service, /session\.isActive = false; session\.release\(\)/);
});

test('one level serves the native adhan, the in-app player and both sliders', () => {
  const volume = read('src/adhan-volume.ts');
  assert.match(volume, /export const MIN_ADHAN_VOLUME = 0\.1;/);
  assert.match(volume, /export const adhanGain = \(level: number\) => clamp\(level\) \*\* 2;/);
  assert.match(volume, /if \(isNativeBlocker\) void blocker\.setAdhanVolume\(current\)/);
  const row = read('src/components/AdhanVolume.tsx');
  assert.match(row, /onValueChange=\{\(v: number\) => setAdhanVolume\(v, false\)\} onSlidingComplete=\{\(v: number\) => setAdhanVolume\(v\)\}/);
  // Gold, never blue.
  assert.match(row, /minimumTrackTintColor=\{colors\.actionDeep\}/);
  assert.doesNotMatch(row, /brandPrimary|brandTertiary/);
  const settings = read('src/screens/Settings.tsx');
  assert.match(settings, /\{settings\.adhan_sound && <AdhanVolumeRow testID="settings-adhan-volume" hint \/>\}/);
  const sheet = read('src/components/AdhanPlayer.tsx');
  assert.match(sheet, /\{playing && <AdhanVolumeRow testID="adhan-sheet-volume" \/>\}/);
  assert.match(sheet, /player\.volume = 0\.9 \* adhanGain\(adhanVolume\(\)\)/);
  assert.match(sheet, /player\.volume = 0\.9 \* adhanGain\(level\)/);
});

test('the volume copy is in all four languages', () => {
  const copy = read('src/i18n-ui6.ts');
  assert.equal((copy.match(/"ui9\.adhanVol\.title":/g) || []).length, 4);
  assert.equal((copy.match(/"ui9\.adhanVol\.hint":/g) || []).length, 4);
});
