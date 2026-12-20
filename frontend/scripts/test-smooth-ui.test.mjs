// Guards for the "smooth and light" pass: no looping or springy motion where it costs scrolling,
// the Al-Qur'an list ships with the app, and the share card's text boxes stay readable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => readFileSync(path.join(root, file), 'utf8');
const listSources = () => ['src', 'app'].flatMap(dir => readdirSync(path.join(root, dir), { recursive: true }).map(name => path.join(dir, String(name))).filter(name => /\.tsx?$/.test(name)));

test('buttons dim on press without scale, spring or a Reanimated driver', () => {
  const ui = read('src/components/ui.tsx');
  const tap = ui.slice(ui.indexOf('export function Tap('), ui.indexOf('export function Button('))
    .replace(/^\s*\/\/.*$/gm, '');
  assert.match(tap, /<Pressable /);
  assert.doesNotMatch(tap, /useSharedValue|useAnimatedStyle|scale|withSpring/);
});

test('Home has no full-rate loop: its birds are throttled and stop when unseen; its entrance replays on each visit', () => {
  const home = read('src/screens/Home.tsx');
  assert.doesNotMatch(home, /withRepeat/);
  assert.match(home, /<SkyLife still [^>]*birds=\{0\}/);
  assert.match(home, /<HeroFlock width=\{heroSize\.w\} height=\{heroSize\.h\} onScreen=\{onScreen\} \/>/);
  const sky = read('src/components/SkyLife.tsx');
  const flock = sky.slice(sky.indexOf('export const FLOCK_GAP_MS'), sky.indexOf('/** Flame for streak counters.'));
  assert.match(flock, /export const FLOCK_GAP_MS = 40;/);
  assert.doesNotMatch(flock, /withRepeat|withTiming/);
  assert.match(flock, /const run = loops && onScreen && !sheet && appActive && !rest;/);
  // Scrolled past the hero, or while scrolling: the birds rest instead of repainting the screen.
  assert.match(home, /setHeroAway\(heroSize\.h > 0 && y > heroSize\.h\); noteHomeScroll\(\);/);
  assert.match(sky, /const next = heroAway \|\| homeScrolling;/);
  assert.match(sky, /export const HOME_SCROLL_REST_MS = 250;/);
  assert.match(sky, /export function setHeroAway\(away: boolean\) \{ heroAway = away; updateRest\(\); \}/);
  assert.match(flock, /if \(flockFlying\(t\) \|\| flockFlying\(before\)\) clock\.set\(t\);/);
  // Entrance: one UI-thread clock, done within the check-in guide's 650 ms wait.
  assert.match(home, /const RISE_MS = 320; const RISE_STEP = 50; const RISE_ALL = RISE_MS \+ 4 \* RISE_STEP;/);
  assert.match(home, /const rise = useEntrance\(onScreen && contentReady, underCurtain\);/);
  assert.match(read('src/usePrayerCheckinTutorial.ts'), /\}, 650\);/);
});

test('main-tab badges and the streak flame stay still', () => {
  assert.equal((read('src/screens/Progress.tsx').match(/<LevelBadge [^>]*animate=\{false\}/g) || []).length, 2);
  const sky = read('src/components/SkyLife.tsx');
  const flame = sky.slice(sky.indexOf('export function PulseFlame'));
  assert.doesNotMatch(flame, /withRepeat/);
});

test('no springy pop on prayer status options, check marks or level-up', () => {
  assert.doesNotMatch(read('src/components/PrayerStatusSheets.tsx'), /withSpring|1\.035/);
  assert.doesNotMatch(read('src/components/PrayerCheckinCard.tsx'), /withTiming\(1\.15/);
  assert.doesNotMatch(read('src/components/LevelUp.tsx'), /withSpring|springify/);
});

test('the Al-Qur\'an list is bundled: 114 surahs, no network step before it shows', () => {
  const list = read('src/quran-surahs.ts');
  const rows = list.match(/^ {2}\[\d+, /gm) || [];
  assert.equal(rows.length, 114);
  const quran = read('src/screens/Quran.tsx');
  assert.match(quran, /SURAHS\.filter/);
  assert.doesNotMatch(quran, /api\('\/quran'\)/);
  assert.match(quran, /placeholderData: stored\?\.path === path/);
});

test('share card text boxes are solid white with dark text', () => {
  const share = read('src/components/ShareComposer.tsx');
  assert.match(share, /const BOX = '#FFFFFF'/);
  assert.match(share, /verseStrip: \{[^}]*backgroundColor: BOX/);
  assert.match(share, /statPill: \{[^}]*backgroundColor: BOX/);
  assert.doesNotMatch(share, /<SkyLife(?! still)/, 'no moving decoration on the card');
});

test('share card words on the picture are bright with a shadow, over dedicated 9:16 templates', () => {
  const share = read('src/components/ShareComposer.tsx');
  const assets = read('src/assets.ts');
  for (const name of ['langit', 'burung', 'tenang', 'haji']) assert.match(assets, new RegExp(`share/${name}\\.webp`));
  assert.match(share, /image: IMG\.shareSky \}.*image: IMG\.shareBirds \}/);
  assert.match(share, /image: IMG\.shareCalm \}.*image: IMG\.shareKaaba \}/);
  // The theme's muted blue faded into the blue pictures; the card uses fixed bright ink with a dark shadow.
  assert.doesNotMatch(share, /colors\.heroMuted|colors\.heroInk/);
  assert.match(share, /ink: \{ textShadowColor: 'rgba\(2,10,22,0\.85\)'/);
  assert.match(share, /colors=\{SCRIM\} locations=\{SCRIM_AT\}/, 'dark scrims behind the logo row and the date');
  // Tones are fixed opaque colours (the dark theme's brandDeep is pale blue) at partial strength, never theme tokens.
  assert.match(share, /const TONES: .*\['#0A5D95', '#08223B'\], \['#7A4E0A', '#08223B'\]\]/);
});

test('the adhan credit links to a source that still exists', () => {
  const credits = read('src/i18n-ui6.ts');
  assert.doesNotMatch(credits, /freesound\.org\/people\/ejaz215/);
  assert.equal((credits.match(/commons\.wikimedia\.org\/wiki\/File:33937_ejaz215/g) || []).length, 4);
});

test('share sheet choices are solid white with dark text; the chosen one is solid gold with dark ink, never a blue fill', () => {
  const share = read('src/components/ShareComposer.tsx');
  assert.match(share, /chip: \{[^}]*backgroundColor: c\.paper[^}]*\}/);
  assert.match(share, /chipOn: \{ backgroundColor: c\.gold, borderColor: c\.gold \}/);
  assert.match(share, /color=\{tint === i \? colors\.goldInk : colors\.onPaper\}/);
  assert.match(share, /color=\{caption === i \? colors\.goldInk : colors\.onPaper\}/);
  assert.match(share, /thumbOn: \{ borderColor: c\.gold \}/);
  assert.match(share, /switchItem: \{[^}]*backgroundColor: c\.paper[^}]*\}/);
  assert.match(share, /testID=\{`share-style-\$\{i\}`\} onPress=\{\(\) => setTint\(i\)\} style=\{\[s\.chip/);
  assert.doesNotMatch(share, /onBrandPrimary|c\.brandPrimary|c\.glass|variant="secondary"/);
});

test('the test-Pro switch says the test server needs the USB cable when it cannot be reached', () => {
  const dev = read('src/components/DevTools.tsx');
  assert.match(dev, /\[t\('ui3\.api\.disconnected'\), t\('ui3\.api\.unreachable'\)\]\.includes\(error\?\.message\)/);
  assert.match(dev, /notify\(offline \? t\('ui4\.dev\.noServer'\)/);
  assert.equal((read('src/i18n-ui4.ts').match(/"ui4\.dev\.noServer"/g) || []).length, 4);
});

test('the surah list builds each row once and keeps it; every main tab stays mounted after its first visit', () => {
  const quran = read('src/screens/Quran.tsx');
  assert.match(quran, /initialNumToRender=\{warming \? 1 : 8\} maxToRenderPerBatch=\{warming \? 1 : 4\} updateCellsBatchingPeriod=\{warming \? 16 : 50\} windowSize=\{41\} removeClippedSubviews=\{false\}/);
  // While warming, the list grows one row per stage (a finger on the screen pauses it), and all 114 rows are built:
  // FlatList's own batches kept going under a finger and stopped once the tab was put away (~60 rows left for later).
  assert.match(quran, /const count = useWarmCount\(items\.length, 1\);\n  const data = useMemo\(\(\) => count < items\.length \? items\.slice\(0, count\) : items, \[items, count\]\);/);
  assert.match(quran, /export const SURAH_LIST_STAGES = SURAHS\.length \+ 8;/);
  assert.match(quran, /<SurahList items=\{items\} extraData=\{guide\} contentContainerStyle=\{s\.list\} ListHeaderComponent=\{header\} renderItem=\{renderSurah\}/);
  assert.match(quran, /const renderSurah = useCallback\(/, 'one renderItem across renders: the cells skip app-wide re-renders');
  assert.match(quran, /<T size=\{15\} weight="700">\{item\.namaLatin\}\{'\\n'\}<T size=\{10\} muted>/, 'name and details share one text view');
  assert.match(quran, /<Art name=\{status === 'saved' \? 'checkmark-circle' : 'cloud-download'\} size=\{24\} \/>/, 'the 3D download icon stays (measured: cheaper than a font icon)');
  const shell = read('app/index.tsx');
  // Rebuilding a tab on every switch cost ~0.55 s; a visited tab is only shown again. <Activity> hidden mode also stops
  // the hidden tab's effects, so Kiblat still releases the compass sensors.
  assert.match(shell, /import React, \{ Activity, /);
  assert.match(shell, /const KEEP_SCREENS: ScreenName\[\] = \[\.\.\.TAB_KEYS, 'alarms', 'settings'\];/, 'the alarm and settings screens are kept too');
  assert.match(shell, /const nextKept: ScreenName\[\] = !user \? \[\] : KEEP_SCREENS\.includes\(screen\) && !kept\.includes\(screen\) \? \[\.\.\.kept, screen as ScreenName\] : kept;/);
  assert.match(shell, /\{!KEEP_SCREENS\.includes\(screen\) && <ScreenKey value=\{screen\}>\{screens\[screen as ScreenName\]\}<\/ScreenKey>\}\{nextKept\.map\(key => <View key=\{key\} collapsable=\{false\} style=\{key === screen \? s\.content : key === warming \|\| LAID_OUT_AWAY\.includes\(key\) \? s\.warming : s\.parked\} pointerEvents=\{key === screen \? 'box-none' : 'none'\} importantForAccessibility=\{key === screen \? 'auto' : 'no-hide-descendants'\} accessibilityElementsHidden=\{key !== screen\}><Activity mode=\{key === screen \|\| key === warming \|\| LAID_OUT_AWAY\.includes\(key\) \? 'visible' : 'hidden'\}>/);
  // Al-Qur'an and Beranda stay laid out while away: display:none made every return lay out and redraw them (73 ms, 22-60 ms).
  assert.match(shell, /const LAID_OUT_AWAY: ScreenName\[\] = \['quran', 'home', 'qibla'\];/);
  assert.match(shell, /<TabOnScreen value=\{key === screen\}><ScreenKey value=\{key\}><View collapsable=\{false\} style=\{s\.content\}>\{screens\[key\]\}<\/View><\/ScreenKey><\/TabOnScreen>/);
  // A tab switch re-renders none of the kept tabs: the screen elements are made once, and the app context
  // (read by every screen) no longer carries the screen. Readers of the screen use useNav().
  assert.match(shell, /const screens = useMemo<Record<ScreenName, React\.ReactNode>>\(\(\) => \(\{ home: <Home tutorialReady=\{powerGuideReady\} \/>,/);
  assert.match(shell, /sedekah: <SedekahScreen \/> \}\), \[powerGuideReady\]\);/);
  assert.match(shell, /const \{ screen, routeStack \} = useNav\(\);/);
  const context = read('src/AppContext.tsx');
  assert.match(context, /return <NavProvider><ModalProvider><AppCore>\{children\}<\/AppCore><\/ModalProvider><\/NavProvider>;/);
  // Opening a sheet re-renders only what reads the open sheet (useModal), not every screen through the app context.
  assert.match(context, /export const useModal = \(\) => useContext\(ModalStateContext\);/);
  assert.match(context, /const setModal = useContext\(ModalSetContext\);/);
  // Offline retries every 15 s must not flip the sync state (each flip re-rendered every screen).
  assert.match(context, /if \(queued\.length\) setCheckinSyncState\(current => current === 'error' \? current : 'syncing'\);/);
  assert.doesNotMatch(context, /toast, notify, modal, setModal/);
  for (const file of listSources()) assert.doesNotMatch(read(file), /const \{[^}]*\bmodal\b[^}:]*\} = useApp\(\)/, file);
  assert.match(context, /const \{ go, goBack, read, resetNav \} = useContext\(NavActionsContext\)!;/);
  assert.doesNotMatch(context, /\bscreen, go, goBack, routeStack\b/, 'the app context value carries no screen');
  assert.match(context, /refreshNotificationPermission, go, goBack, read, introDone,/);
  for (const file of ['src/recitation.tsx', 'src/components/AmbientCard.tsx', 'src/components/GlobalOverlay.tsx', 'src/components/NowPlayingBar.tsx', 'src/components/ProOffer.tsx', 'src/screens/Quran.tsx', 'app/index.tsx']) {
    for (const match of read(file).matchAll(/const \{([^}]*)\} = useApp\(\)/g)) {
      assert.doesNotMatch(match[1], /\b(screen|routeStack|surah|readerVerse)\b/, `${file} reads navigation from useNav()`);
    }
  }
  // Page knows its own screen, so another tab opening does not re-render every kept tab's header.
  assert.match(read('src/components/ui.tsx'), /const own = useContext\(ScreenKey\);\n  const showBack = !!back \|\| \(own !== null && !MAIN_SCREENS\.includes\(own\)\);/);
  // Beranda runs while away: its check-in tutorial waits until it is shown, and its countdown stands still.
  const home = read('src/screens/Home.tsx');
  assert.match(home, /<CheckinGuide ready=\{tutorialReady && onScreen && !offer\.open && !prayers\.isLoading\}/);
  assert.match(home, /function CheckinGuide\(props: Parameters<typeof usePrayerCheckinTutorial>\[0\]\) \{\n  usePrayerCheckinTutorial\(props\);\n  return null;/);
  assert.match(home, /const at = useSecondClock\(useTabOnScreen\(\)\);/);
  assert.match(read('src/clock.ts'), /return useSyncExternalStore\(live \? subscribe : still, snapshot, snapshot\) \* 1000;/);
  // The minute clock is not in the app context: at hh:mm:00 it re-rendered every screen at once (~350 ms of JS).
  // Each reader subscribes itself, and the app context only follows the day.
  assert.doesNotMatch(context, /\bsetNow\b|\bnow, day, localMinute\b/);
  assert.match(context, /const day = useMinuteValue\(now => dayInZone\(settings\?\.timezone, now\)\);/);
  assert.match(context, /const proActiveNow = useMinuteValue\(now => hasPro\(/);
  assert.match(read('src/clock.ts'), /export function useMinuteValue<T extends string \| number \| boolean \| null>\(read: \(now: Date\) => T\): T \{/);
  for (const file of ['src/screens/Home.tsx', 'src/screens/Focus.tsx', 'src/screens/Alarms.tsx', 'src/components/Fasting.tsx', 'src/widgets/WidgetShowcase.tsx', 'src/components/AdhanPlayer.tsx', 'src/components/WidgetSync.tsx']) {
    for (const match of read(file).matchAll(/const \{([^}]*)\} = useApp\(\)/g)) {
      assert.doesNotMatch(match[1], /\b(now|localMinute)\b/, `${file} reads the minute clock itself`);
    }
  }
  // Beranda re-renders only when the next prayer or the greeting changes; the alarm row moves on its own.
  assert.match(home, /const upcomingName = useMinuteValue\(now => list\.find\(\(p: any\) => p\.time > zonedMinute\(zone, now\)\)\?\.name \?\? null\);/);
  // Blocker re-renders on the minute only when the next blocked prayer changes; the alarm tile's "in N min" is its own
  // component. The fasting card follows the minute only on a fasting day or its eve.
  const focus = read('src/screens/Focus.tsx');
  assert.match(focus, /const nextBlockerId = useMinuteValue\(now => nextBlockerEntry\(settings, blockerSchedule \|\| \[\], now, completedCheckins\)\?\.id \?\? null\);/);
  assert.match(focus, /function AlarmTileTime\(\{ pro, alarms, activeAlarms \}/);
  assert.equal((focus.match(/useMinuteNow\(\)/g) || []).length, 1);
  assert.match(read('src/components/Fasting.tsx'), /const ms = useMinuteValue\(now => \(f\.todayFast \|\| f\.tomorrowFast \? now\.getTime\(\) : 0\)\);/);
  assert.match(home, /<NextAlarm alarms=\{alarms\.data\} \/>/);
  assert.match(home, /function NextAlarm\(\{ alarms \}: \{ alarms: any\[\] \| undefined \}\) \{\n  const \{ go \} = useApp\(\); const \{ t \} = useI18n\(\); const s = useStyles\(\); const \{ colors \} = useTheme\(\);\n  const now = useMinuteNow\(\);/);
  // Running while away, its guide and search field act only while it is shown.
  assert.match(quran, /if \(guide !== 'pick' \|\| !onScreen\) return undefined;/);
  assert.match(quran, /if \(!onScreen\) return undefined;\n    const input = searchRef\.current;\n    return \(\) => \{ input\?\.blur\(\); setTimeout\(/);
  assert.match(quran, /\{onScreen && guide === 'pick' && pickSpot && <GuideSpotlight/);
  // Warm-up: after the launch settles, untouched tabs are built hidden one at a time, only while nobody touches the screen.
  assert.match(shell, /const order: \[ScreenName, 'keep' \| 'draw'\]\[\] = \[\['focus', 'draw'\], \['progress', 'draw'\], \['quran', 'draw'\], \['qibla', 'keep'\], \['home', 'keep'\],/);
  // Kiblat is never drawn ahead (its effects start the compass and ask for location).
  assert.doesNotMatch(shell, /\['qibla', 'draw'\]/);
  assert.match(shell, /warming: \{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0 \}/);
  assert.match(shell, /const idle = \(\) => Date\.now\(\) - lastTouch\.current >= 1500 && !modalRef\.current;/);
  assert.match(shell, /if \(!idle\(\)\) \{ timer = setTimeout\(step, 800\); return; \}/);
  assert.match(shell, /onTouchStart=\{markTouch\} onTouchEnd=\{markTouch\}/);
  // Yoga zeroes and clones a display:none subtree whenever its parent is laid out; a clean 0×0 box is skipped instead.
  assert.match(shell, /parked: \{ position: 'absolute', width: 0, height: 0, overflow: 'hidden' \}/);
  assert.doesNotMatch(shell, /keepQuran/);
});

test('a tab built ahead of time grows a few parts per stage instead of in one long frame', () => {
  // Built in one go, the Blocker tab held the UI thread for an 86 ms frame (create) and a 125 ms frame (layout + draw).
  const stage = read('src/warm-stage.tsx');
  assert.match(stage, /export const WarmStage = createContext\(Infinity\);/);
  assert.match(stage, /return Number\.isFinite\(stage\) && Number\.isFinite\(start\) \? Math\.min\(total, Math\.max\(1, stage - start \+ 1\) \* per\) : total;/);
  assert.match(stage, /const \[start\] = useState\(stage\);/, 'a list counts its stages from when it appeared');
  const ui = read('src/components/ui.tsx');
  assert.match(ui, /if \(React\.isValidElement\(child\) && child\.type === React\.Fragment\) return pageParts\(/, 'fragments are opened up into parts');
  assert.match(ui, /const parts = pageParts\(children\); const shown = useWarmCount\(parts\.length, 1\);/);
  assert.match(ui, /<Animated\.View entering=\{FadeInDown\.duration\(300\)\} style=\{s\.body\}>\{body\}<\/Animated\.View>/);
  assert.match(read('src/screens/Focus.tsx'), /onLayout=\{event => setAppGridWidth\(event\.nativeEvent\.layout\.width\)\}><Staged per=\{3\}>\{APPS\.map/);
  assert.match(read('src/screens/Progress.tsx'), /<View style=\{s\.calendarGrid\}><Staged per=\{7\}>/);
  const shell = read('app/index.tsx');
  // Only a warming tab that has never been on screen is staged; a tab once opened is always whole.
  assert.match(shell, /<WarmStage value=\{warmStage\?\.key === key && !seen\.includes\(key\) \? warmStage\.stage : Infinity\}>/);
  assert.match(shell, /if \(!seen\.includes\(screen as ScreenName\)\) setSeen\(\[\.\.\.seen, screen as ScreenName\]\);/);
  assert.match(shell, /if \(key !== 'ambient' && seenRef\.current\.includes\(key\)\) stage = stages;/, 'opened meanwhile: built whole at once, and stays whole');
  assert.match(shell, /else if \(!idle\(\)\) \{ timer = setTimeout\(grow, 400\); return; \}/, 'a finger on the screen pauses the growth');
  assert.match(shell, /const WARM_STAGES = 22;\nconst WARM_STAGE_MS = 70;/);
  // On a timer alone, stages piled up behind a slow frame and two were mounted in one 143 ms frame: the next stage
  // starts only after this one was committed, mounted and drawn (two animation frames).
  assert.match(shell, /let frame = requestAnimationFrame\(\(\) => \{ frame = requestAnimationFrame\(drawnNext\); \}\);\n    return \(\) => cancelAnimationFrame\(frame\);\n  \}, \[warmStage\]\);/);
  assert.match(shell, /stageDrawn\.current = \(\) => \{ timer = setTimeout\(grow, WARM_STAGE_MS\); \};\n      setWarmStage\(\{ key, stage \}\);/);
  assert.match(shell, /if \(stage < stages\) \{ setWarmStage\(\{ key, stage \}\); return; \}/);
  assert.match(shell, /const warmStagesFor = \(key: ScreenName \| 'ambient'\) => key === 'quran' \? SURAH_LIST_STAGES : WARM_STAGES;/);
  // Hiding a tab (display:none, parked style) must not let Fabric flatten its views away and re-attach the whole tab.
  assert.match(shell, /<View collapsable=\{false\} style=\{s\.content\}>\{screens\[key\]\}<\/View>/);
  // While warming, the surah list adds one row per stage; five 30 px SVG skies cost 41 ms to draw.
  assert.match(stage, /export function useWarming\(\) \{\n  return Number\.isFinite\(useContext\(WarmStage\)\);/);
  const focus = read('src/screens/Focus.tsx');
  assert.match(focus, /<PrayerSkyTile name=\{name\} size=\{30\} radius=\{10\} \/>/);
  assert.doesNotMatch(focus, /react-native-svg|PrayerSky }/);
  assert.match(read('src/components/PrayerCheckinCard.tsx'), /<LinearGradient colors=\{SKY\[name\] \|\| SKY\.Zuhur\} style=\{StyleSheet\.absoluteFill\} \/>/);
  // Progres: the four SVG badges came in one 86 ms frame, the six events and seven bars in 70 and 62 ms frames.
  const progress = read('src/screens/Progress.tsx');
  assert.match(progress, /initialNumToRender=\{warming \? 1 : 10\} maxToRenderPerBatch=\{warming \? 1 : 10\} updateCellsBatchingPeriod=\{warming \? 120 : 50\}/);
  assert.match(progress, /\{upcoming\.length \? <Staged per=\{2\}>\{upcoming\.map\(/);
  assert.match(progress, /<View style=\{s\.chartBars\}><Staged per=\{3\}>\{weekly\.map\(/);
  // Kiblat: the dial's 72 ticks and 8 dots are four paths, not ~80 native SVG views.
  const qibla = read('src/screens/Qibla.tsx');
  assert.doesNotMatch(qibla, /<Line |length: 8 \}, \(_, i\) => <Circle/);
  assert.match(qibla, /<Path d=\{DIAL_TICKS\.cardinal\} stroke=\{colors\.brandTertiary\} strokeWidth=\{2\.5\} strokeLinecap="round" fill="none" \/>/);
  assert.match(qibla, /cardinal: tickPath\(i => i % 18 === 0, 152, 134\),\n  major: tickPath\(i => i % 6 === 0 && i % 18 !== 0, 152, 134\),\n  minor: tickPath\(i => i % 6 !== 0, 148, 140\),/);
});

test('sheets open in the app window (no Dialog) and the often-used ones stay mounted after the first open', () => {
  const overlay = read('src/components/GlobalOverlay.tsx');
  assert.match(overlay, /if \(!modal \|\| modal\.type === 'ambient' \|\| inWindowSheet\(modal\)\) return null;/);
  assert.doesNotMatch(overlay, /modal\.type === 'ambient' && <AmbientCard \/>/);
  // Only sheets with a text field keep the Dialog (its window shrinks for the keyboard).
  assert.match(overlay, /const DIALOG_SHEETS = new Set\(\['location', 'alarm-form', 'add-app', 'circle', 'profile'\]\);/);
  assert.match(overlay, /const KEEP_SHEET: Record<string, string> = \{ checkin: 'checkin', checked: 'checked', success: 'share', 'share-verse': 'share', 'share-progress': 'share', 'share-badge': 'share', day: 'day' \};/);
  assert.match(overlay, /<Activity mode=\{STILL_SLOTS\.has\(key\) \|\| \(shown && key === currentSlot\) \? 'visible' : 'hidden'\}><ModalScope value=\{kept\[key\]\}><SheetBody \/><\/ModalScope><\/Activity>/, 'a kept sheet reads its own last modal');
  // Effect-free sheets stay laid out (no view re-creation on open); closed, the layer takes no touch and no TalkBack.
  assert.match(overlay, /const STILL_SLOTS = new Set\(\['checkin', 'checked'\]\);/);
  // Both still sheets are built ahead of time after launch, before the tabs, so the first tap on a prayer only slides.
  assert.match(overlay, /checkin: \{ type: 'checkin', title: '', prayer: 'Zuhur', date: '', done: true, current: \{ status: 'ontime' \} \},/);
  assert.match(overlay, /export function SheetLayer\(\{ warm = \[\] \}: \{ warm\?: readonly string\[\] \}\)/);
  assert.match(overlay, /if \(warm\.some\(key => !kept\[key\]\)\) setKept\(current => warm\.reduce\(\(next, key\) => next\[key\] \? next : \{ \.\.\.next, \[key\]: WARM_SHEETS\[key\] \}, current\)\);/, 'a real open is never replaced by a placeholder');
  // Opening a sheet only switches the nested tab-swipe gesture off; the wrapper (and the list inside) stays.
  const swipe = read('src/tab-swipe.tsx');
  assert.match(swipe, /const gesture = useMemo\(\(\) => context && Gesture\.Native\(\)\r?\n\s+\.enabled\(context\.enabled\)/);
  assert.doesNotMatch(swipe, /if \(!context\?\.enabled\) return null;/);
  const shell = read('app/index.tsx');
  assert.match(shell, /const SHEETS_AHEAD = \['checkin', 'checked'\];/);
  assert.ok(shell.indexOf('const sheet = SHEETS_AHEAD.find(') > shell.indexOf('if (!idle()) { timer = setTimeout(step, 800); return; }'), 'only while nobody touches the screen');
  assert.ok(shell.indexOf('const sheet = SHEETS_AHEAD.find(') < shell.indexOf("const next = order.find("), 'before the tabs');
  assert.match(overlay, /<Activity mode=\{shown \|\| laidOut \? 'visible' : 'hidden'\}>/);
  assert.match(overlay, /pointerEvents=\{open \? 'auto' : 'none'\}\n\s+importantForAccessibility=\{open \? 'auto' : 'no-hide-descendants'\} accessibilityElementsHidden=\{!open\}>/);
  assert.match(overlay, /<View key=\{key\} collapsable=\{false\} style=\{key === currentSlot \? undefined : s\.parked\}/);
  assert.match(overlay, /export function AmbientLayer\(\{ warm = false, stage = Infinity \}/);
  // Warmed after launch in stages (one 144 ms frame in one go); once opened it is always whole.
  assert.match(overlay, /<WarmStage value=\{opened \? Infinity : stage\}><AmbientCard \/><\/WarmStage>/);
  assert.match(overlay, /if \(open && !opened\) setOpened\(true\);/);
  assert.match(read('src/components/AmbientCard.tsx'), /<Card style=\{s\.card\} testID="ambient-card"><Staged per=\{1\}>/);
  assert.match(read('app/index.tsx'), /const \[key, part\]: \[ScreenName \| 'ambient', 'keep' \| 'draw'\] = next \|\| \['ambient', 'keep'\];/);
  assert.match(overlay, /<Activity mode=\{shown \? 'visible' : 'hidden'\}>/);
  assert.match(overlay, /if \(done\) scheduleOnRN\(onHidden\);/, 'hidden only after the slide-down ends');
  assert.match(read('app/index.tsx'), /<GlobalOverlay \/><SheetLayer warm=\{warmSheets\} \/><AmbientLayer warm=\{warmAmbient\} stage=\{warmStage\?\.key === 'ambient' \? warmStage\.stage : Infinity\} \/><OverlayPortalHost \/>/);
  // The check-in sheet starts from the new prayer's status on every open, though it stays mounted.
  assert.match(read('src/components/PrayerStatusSheets.tsx'), /if \(opened !== modal\) \{ setOpened\(modal\); setStatus\(/);
  // Built ahead and kept, so it slides up whole: no entrance of its own running in the slide's frames.
  const statusSheet = read('src/components/PrayerStatusSheets.tsx');
  const checkinBody = statusSheet.slice(statusSheet.indexOf('function StatusOption'), statusSheet.indexOf('const UZUR_MODES'));
  assert.doesNotMatch(checkinBody.slice(0, checkinBody.indexOf('const save')), /entering=\{ENTER\(/);
  // The guide spotlight draws in the app window too.
  const spot = read('src/components/GuideSpotlight.tsx');
  assert.doesNotMatch(spot, /<Modal/);
  assert.match(spot, /useOverlayPortal\(/);
});

test('skipping step 1 of the Quran guide still shows step 2 in whichever surah opens next', () => {
  const quran = read('src/screens/Quran.tsx');
  assert.match(quran, /const endPick = \(\) => \{ setPickSpot\(null\); setQuranGuide\('sound'\); \};/);
  assert.match(quran, /if \(g === 'pick' \|\| \(g === 'sound' && !isReaderOpen\(\)\)\) setQuranGuide\(null\);/, 'leaving the list without opening a surah ends it');
  assert.match(quran, /markReaderOpen\(true\);/);
});

test('decorations stay still when the phone asks for less motion (Remove animations), like on low-end phones', () => {
  const lite = read('src/lite.ts');
  assert.match(lite, /export const SYSTEM_STILL = !!\(globalThis as \{ _REANIMATED_IS_REDUCED_MOTION\?: boolean \}\)\._REANIMATED_IS_REDUCED_MOTION;/);
  // "Hemat animasi": low-end, Remove animations, Battery Saver (live) or the user's switch stops the loops at once.
  assert.match(lite, /const loopsOn = \(value: MotionSaver\) => !value\.lowEnd && !value\.system && !value\.battery && !value\.user;/);
  assert.match(lite, /watchPowerSave\(on => \{ if \(on !== saver\.battery\) update\(\{ battery: on \}\); \}\);/);
  assert.match(lite, /export function useDecorLoops\(\): boolean \{ return useSyncExternalStore\(subscribe, decorLoops, decorLoops\); \}/);
  const native = read('modules/azam-blocker/android/src/main/java/com/azam/blocker/AzamBlockerModule.kt');
  assert.match(native, /IntentFilter\(PowerManager\.ACTION_POWER_SAVE_MODE_CHANGED\)/);
  assert.match(read('src/screens/Settings.tsx'), /<Toggle testID="settings-motion-saver-switch" value=\{saver\.user\} onValueChange=\{setUserMotionSaver\}/);
  for (const file of ['src/components/LevelBadge.tsx', 'src/components/SkyLife.tsx', 'src/components/MotionIcon.tsx', 'src/components/ProOffer.tsx', 'src/screens/Settings.tsx', 'src/components/AnimatedCat.tsx']) {
    assert.match(read(file), /useDecorLoops\(\)/, file);
  }
});

test('the 30-day insight shows its numbers and bars at once (no rolling number, no width animation)', () => {
  const card = read('src/components/InsightCard.tsx');
  assert.doesNotMatch(card, /requestAnimationFrame|useSharedValue|withTiming|entering=/);
  assert.match(card, /style=\{\{ height, width: `\$\{percent\}%`, backgroundColor: color \}\}/);
  assert.match(card, /style=\{s\.big\}>\{rate\}%<\/T>/);
});

test('Al-Qur\'an filter chips and search box are solid white; the chosen filter is solid gold with dark ink', () => {
  const quran = read('src/screens/Quran.tsx');
  assert.match(quran, /chip: \{[^}]*backgroundColor: c\.paper[^}]*\}/);
  assert.match(quran, / chipActive: \{ backgroundColor: c\.gold, borderColor: c\.gold \}/);
  assert.match(quran, /search: \{[^}]*backgroundColor: c\.paper[^}]*\}/);
  assert.match(quran, /style=\{\[s\.chip, filter === value && s\.chipActive\]\} accessibilityState=\{\{ selected: filter === value \}\}><T size=\{12\} weight=\{filter === value \? '800' : '600'\} color=\{filter === value \? colors\.goldInk : colors\.onPaper\}>/);
});

test('reader font-size and qari chips are solid white; the chosen one is solid gold with dark ink', () => {
  const quran = read('src/screens/Quran.tsx');
  assert.match(quran, /fontChip: \{[^}]*backgroundColor: c\.paper[^}]*\}/);
  assert.match(quran, /fontChipActive: \{ backgroundColor: c\.gold, borderColor: c\.gold \}/);
  assert.match(quran, /qariChip: \{[^}]*backgroundColor: c\.paper[^}]*\}/);
  assert.match(quran, /qariChipActive: \{ backgroundColor: c\.gold, borderColor: c\.gold \}/);
  assert.match(quran, /color=\{arabicSize === size \? colors\.goldInk : colors\.onPaper\}/);
  assert.match(quran, /color=\{currentAudio\?\.id === option\.id \? colors\.goldInk : colors\.onPaper\}/);
  assert.doesNotMatch(quran, /colors\.onBrandPrimary : colors\.onSurfaceTertiary/);
});

test('the share card has no entering animation (after a check-in it stayed invisible on Android)', () => {
  const share = read('src/components/ShareComposer.tsx');
  assert.doesNotMatch(share, /ZoomIn|entering=|react-native-reanimated/);
});

test('reader "Save offline" is a solid pale-gold secondary button with brown text', () => {
  const quran = read('src/screens/Quran.tsx');
  assert.match(quran, /panelButton: \{[^}]*backgroundColor: c\.actionSoft \}/);
  assert.doesNotMatch(quran, /panelButton: \{[^}]*c\.tile/);
});

test('scroll views without onScroll do not flood the UI thread with scroll events', () => {
  assert.match(read('src/scroll.ts'), /export const QUIET_SCROLL = 1000/);
  assert.match(read('src/components/ui.tsx'), /<ScrollView scrollEventThrottle=\{QUIET_SCROLL\}/);
  assert.match(read('src/components/GlobalOverlay.tsx'), /<ScrollView scrollEventThrottle=\{QUIET_SCROLL\}/);
});

test('secondary buttons are solid pale gold with brown text, never see-through', () => {
  const ui = read('src/components/ui.tsx');
  assert.match(ui, /\[colors\.actionSoft, colors\.actionSoft\]/);
  assert.match(ui, /variant === 'danger' \? colors\.onError : colors\.onActionSoft;/);
  assert.doesNotMatch(ui, /\[colors\.glassStrong, colors\.glass\]/);
  for (const [file, key] of [['src/components/GlobalOverlay.tsx', 'closeButton'], ['src/screens/Home.tsx', 'uzurChip'], ['src/screens/Quran.tsx', 'shortcut'], ['src/screens/Alarms.tsx', 'action'], ['src/components/PrayerStatusSheets.tsx', 'stepper']]) {
    assert.match(read(file), new RegExp(`\\b${key}: \\{[^}]*backgroundColor: c\\.actionSoft`), `${file} ${key}`);
  }
});

test('the tab bar is kept built on other screens instead of re-created on every return to a tab', () => {
  const index = read('app/index.tsx');
  assert.doesNotMatch(index, /\{tabScreen && <View style=\{\[s\.navWrap/);
  assert.match(index, /<View collapsable=\{false\} style=\{tabScreen \? undefined : s\.navAway\} pointerEvents=\{tabScreen \? 'auto' : 'none'\}/);
  assert.match(index, /navAway: \{ position: 'absolute', left: 0, right: 0, bottom: 0, opacity: 0 \}/);
});

test('a replayed guide covers the app instead of tearing it down and rebuilding it', () => {
  const index = read('app/index.tsx');
  assert.match(index, /const replay = showIntro && !!user && !!settings\?\.onboarded;/);
  assert.match(index, /needsIntro && !replay \? <Intro \/>/);
  assert.match(index, /<View collapsable=\{false\} style=\{replay \? s\.shellAway : s\.content\}/);
  assert.match(index, /\{replay && <View style=\{s\.introLayer\}>/);
  assert.match(index, /edges=\{user && \(!needsIntro \|\| replay\) \? \['top', 'bottom'\] : \[\]\}/);
});

test('Kiblat stays painted while away, and its compass sensors run only while it is on screen', () => {
  const qibla = read('src/screens/Qibla.tsx');
  assert.match(qibla, /const onScreen = useTabOnScreen\(\);/);
  assert.match(qibla, /useEffect\(\(\) => \{\n    if \(!onScreen\) return undefined;\n    let locationSubscription/);
  assert.match(qibla, /\}, \[onScreen, settings\.location_set, settings\.latitude, settings\.longitude\]\);/);
});

test('the native adhan popups and the blocker overlay use the app\'s gold buttons, never blue', () => {
  const popups = read('modules/azam-blocker/android/src/main/java/com/azam/blocker/PrayerPopups.kt');
  assert.match(popups, /background = rounded\(if \(primary\) ACTION else ACTION_SOFT, 16\)/);
  assert.match(popups, /val color = if \(primary\) ON_ACTION else ON_ACTION_SOFT/);
  assert.match(popups, /ACTION = Color\.parseColor\("#F2B93B"\)/);
  const a11y = read('modules/azam-blocker/android/src/main/java/com/azam/blocker/AzamAccessibilityService.kt');
  assert.match(a11y, /COLOR_PRIMARY = Color\.parseColor\("#F2B93B"\)/);
  assert.doesNotMatch(a11y, /#2188D9/);
  assert.match(a11y, /"soonReady", "Siap, ingatkan saat azan"\), 15f, COLOR_ON_ACTION/);
});

test('a closed in-window sheet is invisible, not only pushed one old screen height down', () => {
  const overlay = read('src/components/GlobalOverlay.tsx');
  assert.match(overlay, /const slide = useAnimatedStyle\(\(\) => \(\{ opacity: enter\.value > 0 \? 1 : 0, transform: \[\{ translateY: \(1 - enter\.value\) \* height \* 0\.92 \}\] \}\)\);/);
});
