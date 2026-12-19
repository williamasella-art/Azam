// Murottal keeps playing outside the app, moves on to the next surah, and stops only when Azam is swiped away.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => readFileSync(path.join(root, file), 'utf8');

function loadAudioMode(os = 'android') {
  const file = path.join(root, 'src/audio-mode.ts');
  const code = ts.transpileModule(read('src/audio-mode.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const calls = []; const mod = { exports: {} };
  const mocks = { 'react-native': { Platform: { OS: os } }, 'expo-audio': { setAudioModeAsync: async mode => { calls.push(mode); } } };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename: file })(name => mocks[name], mod, mod.exports);
  return { ...mod.exports, calls };
}

test('outside the app only murottal keeps playing; taps and calm sounds never pause other apps\' music', async () => {
  const audio = loadAudioMode();
  assert.deepEqual(audio.audioModeFor(true), { playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' });
  assert.deepEqual(audio.audioModeFor(false), { playsInSilentMode: true, shouldPlayInBackground: false, interruptionMode: 'mixWithOthers' });
  await audio.applyAudioMode();
  await audio.setMurottalAudio(true); await audio.setMurottalAudio(true);
  await audio.setMurottalAudio(false);
  assert.deepEqual(audio.calls.map(mode => mode.shouldPlayInBackground), [false, true, false], 'each change applied once');
  const web = loadAudioMode('web'); await web.setMurottalAudio(true);
  assert.equal(web.calls.length, 0);
  const adhan = read('src/components/AdhanPlayer.tsx');
  assert.match(adhan, /useEffect\(\(\) => \{ void applyAudioMode\(\); \}, \[\]\);/);
  assert.doesNotMatch(adhan, /setAudioModeAsync/, 'one place owns the audio mode');
});

test('murottal plays on the lock screen and stops for good only when turned off or swiped away', () => {
  const recitation = read('src/recitation.tsx');
  assert.match(recitation, /void setMurottalAudio\(true\)\.then\(\(\) => \{[\s\S]*?player\.setActiveForLockScreen\(true, lockScreenInfo\(next\), LOCK_SCREEN_CONTROLS\)[\s\S]*?player\.play\(\)/, 'the mode is set before Play');
  const stop = /const stop = useCallback\(\(\) => \{([\s\S]*?)\}, \[player, use\]\);/.exec(recitation)?.[1] || '';
  assert.match(stop, /player\.clearLockScreenControls\(\)/);
  assert.match(stop, /setMurottalAudio\(false\)/);
  assert.match(recitation, /onAppClosed\(stop\)/);
  assert.match(read('src/ambient.tsx'), /onAppClosed\(stop\)/, 'the calm sounds stop with it');
  const native = read('modules/azam-blocker/android/src/main/java/com/azam/blocker/AzamBlockerModule.kt');
  assert.match(native, /OnActivityDestroys \{[\s\S]*?activity\.isFinishing && !activity\.isChangingConfigurations\)\) sendEvent\("onAppClosed"/);
  assert.match(native, /Events\([^)]*"onAppClosed"[^)]*\)/);
  // Back only sends Azam behind, so a finishing activity can only mean Recents.
  assert.match(read('modules/azam-blocker/src/index.ts'), /native\.addListener\('onAppClosed'/);
});

test('when a surah ends the next one follows, even with the app in the background', () => {
  const recitation = read('src/recitation.tsx');
  assert.match(recitation, /player\.addListener\('playbackStatusUpdate', status => \{ if \(status\.didJustFinish\) advance\.current\(\); \}\)/, 'listens to the player, not to renders');
  assert.match(recitation, /const next = neighbourTrack\(current, 1, nameOf\);\s*if \(!next\) return;/);
  assert.match(recitation, /if \(view\.current\.screen === 'reader' && view\.current\.surah === current\.surah\) view\.current\.read\(next\.surah\);/, 'the reader turns the page along');
  assert.match(recitation, /now - advancedAt\.current < ADVANCE_GAP_MS/, 'one ending moves on once');
});

test('Previous / Next are in the mini player and in the reader\'s header', () => {
  const bar = read('src/components/NowPlayingBar.tsx');
  assert.match(bar, /testID="now-playing-murottal-prev" onPress=\{\(\) => recitation\.skip\(-1\)\} disabled=\{!recitation\.hasPrevious\}/);
  assert.match(bar, /testID="now-playing-murottal-next" onPress=\{\(\) => recitation\.skip\(1\)\} disabled=\{!recitation\.hasNext\}/);
  const quran = read('src/screens/Quran.tsx');
  assert.match(quran, /right=\{<SurahSteps surah=\{surah\} \/>\}/);
  assert.match(quran, /if \(recitation\.track\?\.surah === surah && recitation\.status\.playing\) recitation\.skip\(dir\);\s*read\(target\);/, 'murottal playing this surah moves along');
  for (const lang of ['ui10.now.prev', 'ui10.now.next']) assert.equal((read('src/i18n-ui6.ts').match(new RegExp(`"${lang}"`, 'g')) || []).length, 4);
});

test('one small floating card: Previous / Play / Next in the middle, a labelled Calm sounds button beside them', () => {
  const bar = read('src/components/NowPlayingBar.tsx');
  const controls = bar.slice(bar.indexOf('<View style={s.controls}>'), bar.indexOf('</> : <View style={s.head}>'));
  const order = ['now-playing-murottal-sounds', 'now-playing-murottal-prev', 'now-playing-murottal-toggle', 'now-playing-murottal-next'].map(id => controls.indexOf(`testID="${id}"`));
  assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])), 'calm sounds | prev, play, next | time');
  const center = controls.slice(controls.indexOf('<View style={s.center}>'), controls.indexOf('<View style={s.sideEnd}>'));
  for (const id of ['prev', 'toggle', 'next']) assert.ok(center.includes(`testID="now-playing-murottal-${id}"`), `${id} sits in the centred group`);
  assert.match(bar, /sideStart: \{ flex: 1, alignItems: 'flex-start' \}, sideEnd: \{ flex: 1, alignItems: 'flex-end' \}/, 'equal side columns centre the controls');
  // The calm sounds are found by name, not by a lone icon, and turn gold while they play.
  assert.match(bar, /testID="now-playing-murottal-sounds" onPress=\{openSounds\}[^>]*>\s*<Art name=\{soundArt\} size=\{18\} \/>\s*<T [^>]*>\{soundsOn \? names : t\('ui10\.now\.ambient'\)\}<\/T>/);
  assert.match(bar, /soundsPillOn: \{ backgroundColor: c\.gold \}/);
  assert.equal((bar.match(/style=\{s\.card\}/g) || []).length, 1, 'never a second floating card');
  // Small: two short rows, a 42 dp Play button.
  assert.match(bar, /play: \{ width: 42, height: 42/);
  assert.doesNotMatch(bar, /width: 5[0-9], height: 5[0-9]/);
});

test('murottal stays light while it plays: only the clocks tick, and the calm sounds send nothing', () => {
  const recitation = read('src/recitation.tsx');
  assert.match(recitation, /const STATUS_INTERVAL_MS = 1000;/);
  assert.match(recitation, /createAudioPlayer\(null, \{ updateInterval: STATUS_INTERVAL_MS \}\)/);
  assert.doesNotMatch(recitation.slice(recitation.indexOf('const status = useMemo')), /currentTime: native/, 'the position is not in the shared status');
  assert.match(recitation, /<Clock\.Provider value=\{seconds\}>/);
  const quran = read('src/screens/Quran.tsx');
  const reader = quran.slice(quran.indexOf('function ReaderContent('), quran.indexOf('function ReaderProgress('));
  assert.ok(reader.length > 1000);
  assert.doesNotMatch(reader, /useRecitationTime|currentTime/, 'the verses are not redrawn every second');
  assert.match(quran.slice(quran.indexOf('function ReaderProgress('), quran.indexOf('function SurahSteps(')), /useRecitationTime\(\)/);
  const bar = read('src/components/NowPlayingBar.tsx');
  assert.doesNotMatch(bar.slice(bar.indexOf('export function NowPlayingBar(')), /useRecitationTime|currentTime/, 'only Progress and Clock tick');
  const ambient = read('src/ambient.tsx');
  assert.match(ambient, /const NO_STATUS_UPDATES = \{ updateInterval: 60 \* 60 \* 1000 \};/);
  assert.match(ambient, /createAudioPlayer\(SOURCES\[kind\], NO_STATUS_UPDATES\)/);
});
