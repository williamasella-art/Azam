// Regression tests for the Reader's murottal controls; no device, network or account writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { loadI18n } from './i18n-for-tests.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const filename = path.join(root, 'src/screens/Quran.tsx');
const compiled = ts.transpileModule(
  `${readFileSync(filename, 'utf8')}\nexport { ReaderContent as TestReader };`,
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } },
).outputText;
// The reciter rules are plain code: the real module, not a stand-in.
const qariFile = path.join(root, 'src/quran-qari.ts');
const qariModule = { exports: {} };
vm.runInThisContext(`(function(require,module,exports){${ts.transpileModule(readFileSync(qariFile, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText}\n})`, { filename: qariFile })(() => { throw new Error('no imports'); }, qariModule, qariModule.exports);

function find(tree, id) {
  if (!tree || typeof tree !== 'object') return;
  if (tree.props?.testID === id) return tree;
  for (const child of [tree.props?.children].flat(Infinity)) {
    const result = find(child, id);
    if (result) return result;
  }
}

/** Stands in for src/recitation: the app-wide murottal player the reader only drives. */
function recitationStore() {
  const calls = []; let playing = false, currentTime = 0, track = null;
  const store = {
    get track() { return track; },
    get status() { return track ? { playing, duration: 60, error: null } : { playing: false, duration: 0, error: null }; },
    get time() { return track ? currentTime : 0; },
    position: () => currentTime,
    play(next) { if (track?.url !== next.url) store.load(next); else track = next; playing = true; calls.push('play'); },
    pause() { playing = false; calls.push('pause'); },
    load(next) { playing = false; currentTime = 0; track = next; calls.push(['replace', next.url]); },
    seekTo(time) { currentTime = time; calls.push(['seek', time]); },
    stop() { playing = false; track = null; calls.push('stop'); },
    isPlaying: () => playing, calls,
  };
  return store;
}

function readerHarness({ audioFull = { '01': 'https://example.invalid/one.mp3', '05': 'https://example.invalid/five.mp3' }, width = 360, store = recitationStore(), lastVerse = 1, verses = 1 } = {}) {
  const slots = [], effects = [], pending = [], settingsUpdates = [];
  let cursor = 0, effectCursor = 0;
  let tree;
  const react = {
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
      return [slots[index], value => { slots[index] = typeof value === 'function' ? value(slots[index]) : value; }];
    },
    useRef(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { current: initial };
      return slots[index];
    },
    useMemo: fn => fn(),
    memo: component => component,
    useEffect(fn, deps) {
      const index = effectCursor++;
      const previous = effects[index];
      if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) {
        pending.push(() => { previous?.cleanup?.(); effects[index] = { deps, cleanup: fn() }; });
      }
    },
  };
  const settings = { last_surah: 1, last_verse: lastVerse, quran_qari_id: '05', quran_font_size: 'medium', translation: true, latin: true };
  const element = (type, props) => ({ type, props });
  const ui = Object.fromEntries(['Art', 'Badge', 'Button', 'Card', 'Icon', 'Page', 'Paper', 'Status', 'T', 'Tap', 'Toggle'].map(name => [name, name]));
  const mocks = {
    react,
    'react/jsx-runtime': { jsx: element, jsxs: element, Fragment: 'Fragment' },
    'react-native': { FlatList: 'FlatList', Platform: { OS: 'android' }, ScrollView: 'ScrollView', Switch: 'Switch', TextInput: 'TextInput', View: 'View', useWindowDimensions: () => ({ width }) },
    '@react-native-community/slider': 'Slider',
    '@tanstack/react-query': { useQuery: () => ({ data: [] }), useQueryClient: () => ({}) },
    'expo-linear-gradient': { LinearGradient: 'LinearGradient' },
    '@/src/recitation': { useRecitation: () => store, useRecitationTime: () => store.time },
    '@/src/AppContext': { useNav: () => ({ screen: 'reader', routeStack: ['quran'], surah: 1, readerVerse: null }), useApp: () => ({ settings,
      user: { user_id: 'reader-regression' }, notify: () => {}, setModal: () => {}, go: () => {},
      updateReadingProgress: () => {}, updateSettings: async patch => { settingsUpdates.push(patch); Object.assign(settings, patch); } }) },
    '@/src/pro': { hasPro: () => false },
    '@/src/ambient': { useAmbient: () => ({ active: [] }) },
    '@/src/api': {},
    '@/src/theme': { fontFor: () => 'font', makeStyles: fn => () => fn({}), useTheme: () => ({ colors: {} }) }, '@/src/scroll': { QUIET_SCROLL: 1000 },
    '@/src/warm-stage': { useWarming: () => false, useWarmCount: total => total, useTabOnScreen: () => true },
    '@/src/components/ui': ui,
    '@/src/i18n': { ...loadI18n(), useI18n: () => ({ ...loadI18n().useI18n(), lang: 'id' }) },
    '@/src/screenText': { screenText: () => ({ quran: { ayatBadge: count => `${count} ayat`, murottal: 'Murottal', pause: 'Jeda' } }) },
    '@/src/quranOffline': {},
    '@/src/tab-swipe': { TabSwipeNativeControl: 'TabSwipeNativeControl' },
    '@/src/quran-surahs': { SURAHS: [] },
    '@/src/quran-qari': qariModule.exports,
    '@/src/components/GuideSpotlight': { GuideSpotlight: 'GuideSpotlight' },
    '@/src/quran-guide': { getQuranGuide: () => null, setQuranGuide: () => {}, useQuranGuide: () => null },
  };
  const module = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${compiled}\n})`, { filename })(name => {
    if (name in mocks) return mocks[name];
    if (/(^|\/)i18n$/.test(name)) return loadI18n();
    throw new Error(`Unexpected dependency: ${name}`);
  }, module, module.exports);
  const data = { namaLatin: 'Al-Fatihah', audioFull, ayat: Array.from({ length: verses }, (_, i) => ({ nomorAyat: i + 1, teksArab: 'بسم الله', teksLatin: '', teksIndonesia: '' })) };
  const render = () => {
    cursor = 0; effectCursor = 0;
    // Child components (the murottal clock) render in the same pass, after their parent, like React does.
    const expand = node => Array.isArray(node) ? node.map(expand) : !node || typeof node !== 'object' ? node
      : typeof node.type === 'function' ? expand(node.type(node.props))
      : node.props?.children === undefined ? node : { ...node, props: { ...node.props, children: expand(node.props.children) } };
    tree = expand(module.exports.TestReader({ data }));
    while (pending.length) pending.shift()();
    return tree;
  };
  render();
  return { store, calls: store.calls, settingsUpdates, render,
    get: id => find(tree, id), isPlaying: () => store.isPlaying(),
    unmount: () => { for (const effect of effects) effect.cleanup?.(); },
  };
}

test('leaving the reader keeps murottal playing: it belongs to the app, not the page', () => {
  const h = readerHarness();
  h.get('reader-audio-button').props.onPress();
  assert.equal(h.isPlaying(), true);
  assert.deepEqual(h.store.track, { surah: 1, name: 'Al-Fatihah', qariId: '05', qari: 'Misyari Rasyid Alafasy', url: 'https://example.invalid/five.mp3' });
  assert.doesNotThrow(() => h.unmount());
  assert.equal(h.isPlaying(), true);
  assert.ok(!h.calls.includes('stop') && !h.calls.includes('pause'));
});

test('play/pause remains usable in the reader', () => {
  const h = readerHarness();
  h.get('reader-audio-button').props.onPress();
  h.render();
  h.get('reader-audio-button').props.onPress();
  assert.equal(h.isPlaying(), false);
  assert.doesNotThrow(() => h.unmount());
});

test('changing qari for the loaded surah loads the new reciter without autoplay', () => {
  const h = readerHarness();
  h.get('reader-audio-button').props.onPress();
  assert.equal(h.get('reader-qari-01'), undefined, 'reading settings start folded away');
  h.get('reader-settings-toggle').props.onPress();
  h.render();
  h.get('reader-qari-01').props.onPress();
  h.render();
  assert.equal(h.isPlaying(), false);
  assert.deepEqual(h.settingsUpdates, [{ quran_qari_id: '01' }]);
  assert.deepEqual(h.calls.filter(Array.isArray).at(-1), ['replace', 'https://example.invalid/one.mp3']);
});

test('another surah keeps playing in a reader until Play is pressed there', () => {
  const store = recitationStore();
  store.play({ surah: 2, name: 'Al-Baqarah', qariId: '05', qari: 'Alafasy', url: 'https://example.invalid/two.mp3' });
  const h = readerHarness({ store });
  assert.equal(h.get('reader-audio-button').props.accessibilityLabel, 'Murottal', 'this surah shows as not playing');
  h.get('reader-settings-toggle').props.onPress();
  h.render();
  h.get('reader-qari-01').props.onPress();
  assert.equal(store.track.surah, 2, 'picking a reciter here does not cut the other surah');
  assert.equal(h.isPlaying(), true);
  h.render();
  h.get('reader-audio-button').props.onPress();
  assert.equal(store.track.surah, 1);
  assert.deepEqual(h.calls.filter(Array.isArray).at(-1), ['replace', 'https://example.invalid/one.mp3']);
  assert.equal(h.isPlaying(), true);
});

test('offline/text-only surahs can also be opened and closed safely', () => {
  const h = readerHarness({ audioFull: {} });
  assert.ok(h.get('reader-verse-list'));
  assert.equal(h.get('reader-audio-seek'), undefined);
  assert.doesNotThrow(() => h.unmount());
});

test('seeking moves the loaded murottal only', () => {
  const h = readerHarness();
  h.get('reader-audio-seek').props.onSlidingComplete(15);
  assert.ok(!h.calls.some(call => Array.isArray(call) && call[0] === 'seek'), 'nothing loaded, nothing to seek');
  h.get('reader-audio-button').props.onPress();
  h.render();
  h.get('reader-audio-seek').props.onSlidingComplete(15);
  assert.ok(h.calls.some(call => Array.isArray(call) && call[0] === 'seek' && call[1] === 15));
});

test('twenty consecutive open/back cycles share one murottal without a render crash', () => {
  const store = recitationStore();
  for (let i = 0; i < 20; i++) {
    const h = readerHarness({ width: i % 2 ? 320 : 600, store });
    if (i % 3 === 0) h.get('reader-audio-button').props.onPress();
    assert.doesNotThrow(() => h.unmount());
  }
  assert.equal(store.calls.filter(Array.isArray).length, 1, 'the same surah is loaded once');
});

test('the app keeps murottal and calm sounds playing across screens, with a bar at the top to stop them', () => {
  const ambient = readFileSync(path.join(root, 'src/ambient.tsx'), 'utf8');
  assert.doesNotMatch(ambient, /previousScreen\.current === 'reader'/);
  const bar = readFileSync(path.join(root, 'src/components/NowPlayingBar.tsx'), 'utf8');
  for (const id of ['now-playing-murottal-toggle', 'now-playing-murottal-stop', 'now-playing-ambient-stop']) assert.match(bar, new RegExp(`testID="${id}"`));
  const index = readFileSync(path.join(root, 'app/index.tsx'), 'utf8');
  assert.match(index, /<NowPlayingBar \/>/);
  // A floating mini player above the tab bar: after the page, before the tabs, never at the top under the clock.
  const content = index.indexOf('testID="main-tab-swipe-area"'); const player = index.indexOf('<NowPlayingBar />'); const tabs = index.indexOf('s.navWrap, {');
  assert.ok(content > 0 && content < player && player < tabs, 'the mini player sits between the page and the tab bar');
  assert.doesNotMatch(bar, /position: 'absolute'/, 'part of the layout, so it never covers the page');
  assert.match(readFileSync(path.join(root, 'app/_layout.tsx'), 'utf8'), /<RecitationProvider>/);
});

test('a surah opened at a saved verse starts there and adds earlier verses, ten at a time, as you scroll up', () => {
  const h = readerHarness({ lastVerse: 62, verses: 286 });
  let list = h.get('reader-verse-list');
  assert.equal(list.props.data[0].nomorAyat, 62, 'no verse before the saved one is built on open');
  assert.equal(list.props.data.length, 225);
  assert.deepEqual(list.props.maintainVisibleContentPosition, { minIndexForVisible: 0 });
  assert.equal(list.props.ListHeaderComponent, null, 'the surah title card waits until verse 1 is reached');
  assert.equal(list.props.initialNumToRender, 5);
  list.props.onStartReached(); h.render();
  assert.equal(h.get('reader-verse-list').props.data[0].nomorAyat, 52);
  for (let i = 0; i < 10 && h.get('reader-verse-list').props.onStartReached; i++) { h.get('reader-verse-list').props.onStartReached(); h.render(); }
  list = h.get('reader-verse-list');
  assert.equal(list.props.data[0].nomorAyat, 1); assert.equal(list.props.data.length, 286);
  assert.equal(list.props.onStartReached, undefined);
  assert.ok(list.props.ListHeaderComponent);
  assert.doesNotThrow(() => h.unmount());
});

test('a surah opened from the top builds a few verses and keeps no scroll anchor', () => {
  const h = readerHarness({ lastVerse: 1, verses: 7 });
  const list = h.get('reader-verse-list');
  assert.equal(list.props.data.length, 7);
  assert.equal(list.props.maintainVisibleContentPosition, undefined);
  assert.equal(list.props.onStartReached, undefined);
  assert.ok(list.props.ListHeaderComponent);
});
