// A ringing dzikir alarm plays the chosen sound and turns off only after the chosen dhikr is said.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => readFileSync(path.join(root, relative), 'utf8');
const native = 'modules/azam-blocker/android/src/main/java/com/azam/blocker/';
const ring = read('src/components/AlarmRing.tsx');
const service = read(`${native}AzamDzikirAlarmService.kt`);
const tones = read('src/alarm-tones.ts');

test('no text-to-speech anywhere in the alarm', () => {
  for (const file of ['src/components/AlarmRing.tsx', 'src/components/DemoOverlay.tsx', 'src/components/FormSheets.tsx', `${native}AzamDzikirAlarmService.kt`]) {
    assert.doesNotMatch(read(file), /speakDzikir|TextToSpeech/, file);
  }
});

test('the service loops the phone alarm sound on the alarm stream and can go quiet while the user speaks', () => {
  assert.match(service, /USAGE_ALARM/);
  assert.match(service, /isLooping = true/);
  assert.match(service, /fun setDucked\(value: Boolean\)/);
  assert.match(service, /AzamAlarmSounds\.sources\(this, activeTone\)/);
  const sounds = read(`${native}AzamAlarmSounds.kt`);
  // Picked sound, then the phone's alarm sound, then Azam's own tone so it never rings silent.
  assert.match(sounds, /listOfNotNull\(picked, phone, Settings\.System\.DEFAULT_ALARM_ALERT_URI, bundled/);
  assert.match(sounds, /ACTION_RINGTONE_PICKER/);
  assert.match(sounds, /TYPE_ALARM\)/);
  assert.ok(existsSync(path.join(root, 'assets/audio/dzikir_alarm.mp3')));
  // Old Azam tone names saved on a phone now mean "the phone's alarm sound".
  assert.match(tones, /export const DEFAULT_ALARM_TONE: AlarmTone = '';/);
  assert.doesNotMatch(tones, /azam_embun|ALARM_TONE_KEYS/);
});

test('neither notification can turn the alarm off: they open the alarm screen or snooze', () => {
  assert.doesNotMatch(service, /stopPendingIntent\(\)/);
  assert.match(service, /setFullScreenIntent\(open, true\)/);
  assert.match(service, /authority\("alarm-ring"\)/);
  assert.doesNotMatch(read('src/alarms.ts'), /identifier: 'dismiss'/);
  assert.doesNotMatch(read('src/components/AlarmScheduler.tsx'), /stopNativeDzikirAlarm\(\); open\(/);
  assert.ok(existsSync(path.join(root, 'app/alarm-ring.tsx')));
});

test('a ringing alarm has no close button and ignores Back', () => {
  assert.match(ring, /\{preview && <Tap testID="alarm-ring-close"/);
  assert.match(read('src/components/GlobalOverlay.tsx'), /onRequestClose=\{\(\) => \{ if \(!ringing\) setModal\(null\); \}\}/);
});

test('the alarm stops only after a match (or the fallback hold), and the music comes back after a long hold', () => {
  assert.match(ring, /if \(result\.ok\) \{ void turnOff\(\); return; \}/);
  assert.match(ring, /const MAX_LISTEN_MS = 10000;/);
  assert.match(ring, /duration=\{10000\}/);
  assert.match(ring, /fails >= FALLBACK_AFTER/);
  assert.equal((ring.match(/stopNativeDzikirAlarm\(\)/g) || []).length, 2, 'turnOff and a scheduled snooze only');
});

test('Android can find the speech service and show the alarm over the lock screen', () => {
  const manifest = read('modules/azam-blocker/android/src/main/AndroidManifest.xml');
  assert.match(manifest, /android\.speech\.RecognitionService/);
  assert.match(manifest, /USE_FULL_SCREEN_INTENT/);
  assert.match(read(`${native}AzamBlockerModule.kt`), /setShowWhenLocked\(active\)/);
});

test('the Alarm screen tells when Android 14 blocks the full-screen alarm and opens its setting', () => {
  assert.match(read(`${native}AzamDzikirAlarmScheduler.kt`), /canUseFullScreenIntent\(\)/);
  assert.match(read(`${native}AzamDzikirAlarmScheduler.kt`), /ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT/);
  const screen = read('src/screens/Alarms.tsx');
  assert.match(screen, /timingStatus\.lockScreen === false/);
  assert.match(screen, /openNativeFullScreenAlarmSettings\(\)/);
});
