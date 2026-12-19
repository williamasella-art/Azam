import { TrialReminder } from '@/src/components/TrialReminder';
import React, { Activity, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, I18nManager, Platform, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import * as Linking from 'expo-linking';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import Animated, { FadeIn } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { ScreenKey, useApp, useNav, ScreenName, useModal } from '@/src/AppContext';
import { makeStyles, useTheme } from '@/src/theme';
import { Art, T, Tap } from '@/src/components/ui';
import { AppBackdrop, useBackdropLook, useBackdropScene } from '@/src/components/Backdrop';
import { markLaunchPart, useLaunchPart } from '@/src/launch-signal';
import { TabOnScreen, WarmStage } from '@/src/warm-stage';
import { AmbientLayer, GlobalOverlay, SheetLayer, Toast } from '@/src/components/GlobalOverlay';
import { OverlayPortalHost } from '@/src/components/OverlayPortal';
import { hasPro } from '@/src/pro';
import { PrayerNotifications } from '@/src/components/PrayerNotifications';
import { FastNotifications } from '@/src/components/Fasting';
import { ProOfferGate } from '@/src/components/ProOffer';
import { ReelsSync } from '@/src/components/ReelsCard';
import { AlarmScheduler } from '@/src/components/AlarmScheduler';
import { AdhanPlayer } from '@/src/components/AdhanPlayer';
import { WidgetPromptWatcher } from '@/src/widgets/WidgetShowcase';
import { ProWelcomeWatcher } from '@/src/components/ProWelcome';
import { WidgetSync } from '@/src/components/WidgetSync';
import { Alarms } from '@/src/screens/Alarms';
import { Loading, Welcome } from '@/src/screens/Welcome';
import { Intro } from '@/src/screens/Intro';
import { Home } from '@/src/screens/Home';
import { Quran, Reader, SURAH_LIST_STAGES } from '@/src/screens/Quran';
import { Focus } from '@/src/screens/Focus';
import { Progress, Achievements } from '@/src/screens/Progress';
import { Qibla } from '@/src/screens/Qibla';
import { Pro, Settings } from '@/src/screens/Settings';
import { Hajj } from '@/src/screens/Hajj';
import { SunnahScreen } from '@/src/screens/Sunnah';
import { SunnahNotifications } from '@/src/components/SunnahNotifications';
import { SedekahScreen } from '@/src/screens/Sedekah';
import { SedekahNotifications } from '@/src/components/SedekahNotifications';
import { useI18n } from '@/src/i18n';
import { storage } from '@/src/utils/storage';
import { ANDROID_POWER_GUIDE_KEY } from '@/src/android-power-guide';
import { isNativeBlockerModuleAvailable } from '@/src/blocker';
import { markNestedTabSwipe, resetNestedTabSwipe, TabSwipeProvider, wasNestedTabSwipeStarted } from '@/src/tab-swipe';
import { NowPlayingBar } from '@/src/components/NowPlayingBar';
import { LockVerseSync } from '@/src/components/LockVerseSheet';

// Tab icons come from the app's 3D set; the inactive ones are dimmed so the active tab still stands out.
const TABS: { key: ScreenName; label: 'tab.home' | 'tab.qibla' | 'tab.focus' | 'tab.quran' | 'tab.progress'; art: string }[] = [
  { key: 'home', label: 'tab.home', art: 'mosque' },
  { key: 'qibla', label: 'tab.qibla', art: 'qibla' },
  { key: 'focus', label: 'tab.focus', art: 'shield' },
  { key: 'quran', label: 'tab.quran', art: 'quran' },
  { key: 'progress', label: 'tab.progress', art: 'streak' },
];
const TAB_KEYS: ScreenName[] = TABS.map(tab => tab.key);
// Screens kept mounted once opened: the main tabs, plus the alarm and settings screens that are opened and closed often.
const KEEP_SCREENS: ScreenName[] = [...TAB_KEYS, 'alarms', 'settings'];
// A tab built ahead of time grows one stage at a time (src/warm-stage.tsx): enough stages for the longest page
// (Progres: about 14 parts, then its calendar a week at a time), a few frames apart.
const WARM_STAGES = 22;
const WARM_STAGE_MS = 70;
// The prayer sheets come first, one per step: tapping a prayer on Beranda is the most common first tap (see WARM_SHEETS
// in GlobalOverlay). Each is small, so it is built whole.
const SHEETS_AHEAD = ['checkin', 'checked'];
// Al-Qur'an's surah list grows one row per stage, so it gets a stage for every surah.
const warmStagesFor = (key: ScreenName | 'ambient') => key === 'quran' ? SURAH_LIST_STAGES : WARM_STAGES;
// Tabs that stay laid out and drawn while away: see-through, untouchable and hidden from TalkBack instead of hidden
// under <Activity>. Hiding gave each of the 114 surah rows display:none, so every return laid out and redrew them all
// (a 73 ms frame, 356 texts) and leaving cost 62 ms; Beranda's return relaid and redrew its 61 texts (22-60 ms).
// Their effects keep running, so they read TabOnScreen. Kiblat too: its compass face is SVG, painted on the CPU, and
// display:none threw that painting away, so each return repainted it (a 22-60 ms frame). Its sensors follow TabOnScreen.
const LAID_OUT_AWAY: ScreenName[] = ['quran', 'home', 'qibla'];
// Light status bar icons while the navy launch curtain is still closed over the app. Its own component,
// so the curtain opening re-renders only this, not every screen during the animation.
function AppStatusBar({ dark }: { dark: boolean }) {
  const curtainClosed = !useLaunchPart('opened');
  return <StatusBar style={curtainClosed || dark ? 'light' : 'dark'} />;
}

// Background work (reminders, widgets, offers) waits until the launch curtain is gone, so it never slows
// the opening; its own component for the same reason as AppStatusBar.
function BackgroundWork({ children }: { children: React.ReactNode }) {
  return useLaunchPart('settled') ? children : null;
}

export default function Index() {
  const { user, loading, settings, go, goBack, setModal, introDone, showIntro } = useApp(); const modal = useModal(); const { screen, routeStack } = useNav(); const { colors, scheme } = useTheme(); const s = useStyles(); const { t } = useI18n(); const look = useBackdropLook(); const scene = useBackdropScene();
  const { width: windowWidth } = useWindowDimensions();
  const checkedPowerGuide = useRef(false);
  const [powerGuideReady, setPowerGuideReady] = useState(() => Platform.OS !== 'android' || !isNativeBlockerModuleAvailable());
  const needsIntro = showIntro || (!user && introDone === false) || (!!user && settings && !settings.onboarded);
  // The guide replayed by a signed-in user (Settings > Lihat lagi cara penggunaan) covers the app instead of replacing it.
  // Replacing it tore the whole app down and rebuilt it on the way back: a 246 ms frame, then 1.5 s of 20-124 ms frames,
  // and Settings lost its scroll position.
  const replay = showIntro && !!user && !!settings?.onboarded;
  // A first screen other than Home (intro, sign-in, a screen opened from a notification) is ready for the
  // launch curtain once rendered; Home reports itself when its content is on screen. Not subscribing to
  // those signals here keeps them from re-rendering the whole app during the launch.
  const otherFirstScreen = !loading && introDone !== null && (needsIntro || !user || screen !== 'home');
  useEffect(() => { if (otherFirstScreen) markLaunchPart('screen'); }, [otherFirstScreen]);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    // This listener is re-added on every render, so it runs before the intro's own one: while the
    // intro is up, leave Back to it (one scene back) instead of popping the screen underneath.
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (modal) { setModal(null); return true; }
      if (needsIntro) return false;
      if (routeStack.length) { goBack(); return true; }
      return false;
    });
    return () => subscription.remove();
  }, [goBack, modal, needsIntro, routeStack.length, setModal]);
  const tabScreen = TABS.some(tab => tab.key === screen);
  // Rebuilding a tab on every switch cost ~0.55 s on the phone (unmount, render, native views). Once opened, a main tab
  // stays mounted under <Activity>: switching back only shows it again and keeps its scroll position. A hidden tab's
  // effects are stopped (Kiblat releases the compass sensors, timers stop) and its re-renders wait for idle time.
  // Both views around a kept tab stay real native views (collapsable={false}). Hiding a tab gives its inner view
  // display:none and its wrapper a new style; a view Fabric may flatten away then turned into a real one (and back),
  // and each time Fabric detached and re-attached the whole tab (REMOVE + INSERT: 43-67 ms when a warmed tab was
  // parked). Tab switches flip the same two views.
  const [kept, setKept] = useState<ScreenName[]>([]);
  const nextKept: ScreenName[] = !user ? [] : KEEP_SCREENS.includes(screen) && !kept.includes(screen) ? [...kept, screen as ScreenName] : kept;
  if (nextKept.length !== kept.length) setKept(nextKept); // derived during render, so the first visit needs no extra pass
  // Screens that have been on screen: a tab opened while it was still warming up stays whole after you leave it.
  const [seen, setSeen] = useState<ScreenName[]>([]);
  if (!seen.includes(screen as ScreenName)) setSeen([...seen, screen as ScreenName]);
  // Warm-up, like Telegram's ready tabs: once the launch has settled, each main tab (then the calm-sounds sheet) is built
  // in the background, hidden, one at a time and only while nobody touches the screen. Its JS renders at the lowest
  // priority and its native views are made then, so even the first tap on a tab only shows it (it cost ~0.85 s).
  const settled = useLaunchPart('settled');
  const lastTouch = useRef(0);
  const keptRef = useRef(nextKept);
  const modalRef = useRef(modal);
  const seenRef = useRef(seen);
  useEffect(() => { keptRef.current = nextKept; modalRef.current = modal; seenRef.current = seen; });
  const pro = hasPro(settings);
  const [warmAmbient, setWarmAmbient] = useState(false);
  const [warmSheets, setWarmSheets] = useState<string[]>([]);
  const sheetsWarmed = useRef<string[]>([]);
  // A hidden tab has its views but has never been laid out or drawn: on the release build the first tap still cost
  // 290-370 ms (Progres, Blocker) against 115-125 ms for a revisit. So the busiest tabs are built on screen instead,
  // see-through and untouchable; their first layout, effects and drawing happen as they are built.
  // Kiblat is left out (its effects start the compass and ask for location).
  const [warming, setWarming] = useState<ScreenName | null>(null);
  // Built in one go, a tab held the UI thread for one long frame (Blocker: 86 ms to create, 125 ms to lay out and draw),
  // so a finger landing then or a scroll still gliding stopped. Now a warming tab builds a few parts per stage
  // (src/warm-stage.tsx), the next one WARM_STAGE_MS after the last is on screen, and only while nobody touches the screen.
  const [warmStage, setWarmStage] = useState<{ key: ScreenName | 'ambient'; stage: number } | null>(null);
  const ambientWarmed = useRef(false);
  // The next stage waits until this one is on screen: React commits it, the UI thread mounts it in the next frame and
  // draws it, then the second animation frame comes. On a timer alone, stages piled up behind a slow frame and were
  // mounted two at a time (a 143 ms frame).
  const stageDrawn = useRef<(() => void) | null>(null);
  useEffect(() => {
    const drawnNext = stageDrawn.current;
    if (!warmStage || !drawnNext) return undefined;
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(drawnNext); });
    return () => cancelAnimationFrame(frame);
  }, [warmStage]);
  const drawn = useRef(new Set<ScreenName>());
  useEffect(() => { drawn.current.add(screen as ScreenName); }, [screen]);
  const signedIn = !!user && !needsIntro;
  useEffect(() => {
    if (!settled || !signedIn) return undefined;
    // 'draw': built see-through on screen, so its first layout, effects and drawing happen too; 'keep': built hidden.
    const order: [ScreenName, 'keep' | 'draw'][] = [['focus', 'draw'], ['progress', 'draw'], ['quran', 'draw'], ['qibla', 'keep'], ['home', 'keep'],
      ...(pro ? [['alarms', 'keep'] as [ScreenName, 'keep']] : [])];
    let timer: ReturnType<typeof setTimeout>;
    const idle = () => Date.now() - lastTouch.current >= 1500 && !modalRef.current;
    const step = () => {
      if (!idle()) { timer = setTimeout(step, 800); return; }
      const sheet = SHEETS_AHEAD.find(key => !sheetsWarmed.current.includes(key));
      if (sheet) { sheetsWarmed.current = [...sheetsWarmed.current, sheet]; setWarmSheets(sheetsWarmed.current); timer = setTimeout(step, 1200); return; }
      const next = order.find(([key, part]) => part === 'keep' ? !keptRef.current.includes(key) : !drawn.current.has(key));
      // Last comes the calm-sounds sheet, built hidden in stages like a tab.
      const [key, part]: [ScreenName | 'ambient', 'keep' | 'draw'] = next || ['ambient', 'keep'];
      if (key === 'ambient') {
        if (ambientWarmed.current) return;
        ambientWarmed.current = true; setWarmAmbient(true);
      } else {
        if (part === 'draw') { drawn.current.add(key); setWarming(key); }
        setKept(current => current.includes(key) ? current : [...current, key]);
      }
      let stage = 1;
      const stages = warmStagesFor(key);
      const grow = () => {
        // Opened meanwhile: it is on screen and built whole now (the calm sheet stays whole by itself once opened).
        if (key !== 'ambient' && seenRef.current.includes(key)) stage = stages;
        else if (!idle()) { timer = setTimeout(grow, 400); return; }
        else stage += 1;
        if (stage < stages) { setWarmStage({ key, stage }); return; }
        stageDrawn.current = null;
        setWarmStage(null);
        timer = setTimeout(() => { setWarming(null); timer = setTimeout(step, 1200); }, part === 'draw' ? 300 : 0);
      };
      stageDrawn.current = () => { timer = setTimeout(grow, WARM_STAGE_MS); };
      setWarmStage({ key, stage });
    };
    timer = setTimeout(step, 2000);
    return () => { clearTimeout(timer); stageDrawn.current = null; setWarming(null); setWarmStage(null); };
  }, [settled, signedIn, pro]);
  // Made once (Home again when its tutorial gate opens): the same element is skipped on a re-render, so a tab switch
  // re-renders none of the kept tabs. A new element every render re-rendered all of them on every switch.
  const screens = useMemo<Record<ScreenName, React.ReactNode>>(() => ({ home: <Home tutorialReady={powerGuideReady} />, quran: <Quran />, focus: <Focus />, progress: <Progress />, reader: <Reader />, qibla: <Qibla />, achievements: <Achievements />, settings: <Settings />, pro: <Pro />, hajj: <Hajj />, alarms: <Alarms />, sunnah: <SunnahScreen />, sedekah: <SedekahScreen /> }), [powerGuideReady]);
  useEffect(() => {
    if (Platform.OS !== 'android' || !isNativeBlockerModuleAvailable() || needsIntro || !user?.user_id || !settings?.onboarded || modal || checkedPowerGuide.current) return;
    checkedPowerGuide.current = true;
    let cancelled = false;
    let settled = false;
    void (async () => {
      const shown = await storage.getItem(ANDROID_POWER_GUIDE_KEY, false);
      if (cancelled) return;
      settled = true;
      setPowerGuideReady(true);
      if (shown) return;
      setModal((current: any) => current || { type: 'info', title: t('settings.powerGuideTitle'), message: t('settings.powerGuideMessage'), actionTitle: t('settings.powerGuideAction'), action: () => Linking.openSettings() });
      void storage.setItem(ANDROID_POWER_GUIDE_KEY, true);
    })();
    return () => { cancelled = true; if (!settled) checkedPowerGuide.current = false; };
  }, [modal, needsIntro, settings?.onboarded, setModal, t, user?.user_id]);
  const tabSwipeGesture = useMemo(() => {
    const currentIndex = TABS.findIndex(tab => tab.key === screen);
    const edgeStartOnly = screen === 'qibla';
    const frameWidth = Math.min(windowWidth, 560);
    const frameLeft = Math.max(0, (windowWidth - frameWidth) / 2);
    return Gesture.Pan()
      .enabled(currentIndex >= 0 && !modal && routeStack.length === 0)
      .runOnJS(true)
      .activeOffsetX([-20, 20])
      .failOffsetY([-14, 14])
      .onTouchesDown((event, stateManager) => {
        resetNestedTabSwipe();
        if (!edgeStartOnly) return;
        const touch = event.allTouches[0];
        if (!touch) return;
        const localX = touch.absoluteX - frameLeft;
        const startsNearSide = (localX >= 28 && localX <= 72)
          || (localX >= frameWidth - 72 && localX <= frameWidth - 28);
        if (!startsNearSide) stateManager.fail();
      })
      .onEnd(event => {
        if (wasNestedTabSwipeStarted()) return;
        const dx = event.translationX;
        const dy = event.translationY;
        if (Math.abs(dx) < 72 || Math.abs(dx) < Math.abs(dy) * 1.25) return;
        const step = I18nManager.isRTL ? (dx > 0 ? 1 : -1) : (dx < 0 ? 1 : -1);
        const nextTab = TABS[currentIndex + step];
        if (nextTab) go(nextTab.key);
      });
  }, [go, modal, routeStack.length, screen, windowWidth]);
  const tabSwipeContext = useMemo(() => ({
    parentGesture: tabSwipeGesture,
    enabled: tabScreen && !modal && routeStack.length === 0,
    markNestedGesture: markNestedTabSwipe,
  }), [modal, routeStack.length, tabScreen, tabSwipeGesture]);
  const markTouch = () => { lastTouch.current = Date.now(); };
  return <View style={[s.root, { backgroundColor: look.mid }]} onTouchStart={markTouch} onTouchEnd={markTouch}><AppStatusBar dark={scheme === 'dark'} />
    <AppBackdrop />
    <SafeAreaView style={[s.frame, { backgroundColor: scene ? 'transparent' : look.mid }]} edges={user && (!needsIntro || replay) ? ['top', 'bottom'] : []}>
      {loading || introDone === null ? <Loading /> : needsIntro && !replay ? <Intro /> : !user ? <Welcome /> : <View collapsable={false} style={replay ? s.shellAway : s.content} pointerEvents={replay ? 'none' : 'auto'} importantForAccessibility={replay ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={replay}>
        <TabSwipeProvider value={tabSwipeContext}><GestureDetector gesture={tabSwipeGesture}><View testID="main-tab-swipe-area" style={s.content}>{!KEEP_SCREENS.includes(screen) && <ScreenKey value={screen}>{screens[screen as ScreenName]}</ScreenKey>}{nextKept.map(key => <View key={key} collapsable={false} style={key === screen ? s.content : key === warming || LAID_OUT_AWAY.includes(key) ? s.warming : s.parked} pointerEvents={key === screen ? 'box-none' : 'none'} importantForAccessibility={key === screen ? 'auto' : 'no-hide-descendants'} accessibilityElementsHidden={key !== screen}><Activity mode={key === screen || key === warming || LAID_OUT_AWAY.includes(key) ? 'visible' : 'hidden'}><WarmStage value={warmStage?.key === key && !seen.includes(key) ? warmStage.stage : Infinity}><TabOnScreen value={key === screen}><ScreenKey value={key}><View collapsable={false} style={s.content}>{screens[key]}</View></ScreenKey></TabOnScreen></WarmStage></Activity></View>)}</View></GestureDetector></TabSwipeProvider>
        {/* The murottal / calm sounds mini player floats above the tab bar (at the foot of other screens). */}
        <View style={{ backgroundColor: scene ? 'transparent' : look.bottom, paddingBottom: tabScreen ? 0 : 8 }}><NowPlayingBar /></View>
        {/* The tab bar stays built on the other screens (Settings, Hajj, a surah…), invisible and untouchable at the foot:
            unmounting it there meant re-creating its five icons and labels on every return to a tab (a 70–90 ms frame). */}
        <View collapsable={false} style={tabScreen ? undefined : s.navAway} pointerEvents={tabScreen ? 'auto' : 'none'} importantForAccessibility={tabScreen ? 'auto' : 'no-hide-descendants'} accessibilityElementsHidden={!tabScreen}>
        <View style={[s.navWrap, { backgroundColor: scene ? 'transparent' : look.bottom }]}><View style={s.nav}>{TABS.map(tab => {
          const active = screen === tab.key;
          return <Tap testID={`tab-${tab.key}`} key={tab.key} onPress={() => go(tab.key)} style={s.tab} accessibilityRole="tab" accessibilityState={{ selected: active }}>
            {active && <Animated.View entering={FadeIn.duration(250)} style={s.tabActiveBg}><LinearGradient colors={[colors.action, colors.actionDeep]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.tabGradient} /></Animated.View>}
            <Art name={tab.art} size={active ? 28 : 25} style={!active && s.tabIdle} /><T size={9} weight="700" color={active ? colors.onAction : colors.onSurfaceTertiary}>{t(tab.label)}</T>
          </Tap>;
        })}</View></View></View>
        <BackgroundWork>{<><PrayerNotifications /><FastNotifications /><ProOfferGate /><ReelsSync /><SunnahNotifications /><SedekahNotifications /><AlarmScheduler /><AdhanPlayer /><WidgetSync /><WidgetPromptWatcher /><LockVerseSync /><ProWelcomeWatcher /><TrialReminder /></>}</BackgroundWork>
      </View>}
      {!modal && <Toast />}
    </SafeAreaView>{replay && <View style={s.introLayer}><View style={[s.frame, { backgroundColor: scene ? 'transparent' : look.mid }]}><Intro /></View></View>}<GlobalOverlay /><SheetLayer warm={warmSheets} /><AmbientLayer warm={warmAmbient} stage={warmStage?.key === 'ambient' ? warmStage.stage : Infinity} /><OverlayPortalHost />
  </View>;
}
const useStyles = makeStyles(c => ({
  root: { flex: 1, backgroundColor: c.pageTop }, frame: { flex: 1, width: '100%', maxWidth: 560, alignSelf: 'center', backgroundColor: c.pageTop }, content: { flex: 1 },
  // A hidden tab sits in a 0×0 box: Yoga re-zeroes (and clones) a display:none subtree every time its parent is laid out,
  // which here was every clock tick; a clean parked box is skipped from the layout cache instead.
  parked: { position: 'absolute', width: 0, height: 0, overflow: 'hidden' },
  // A tab drawn once ahead of time: full size, under nothing, invisible and untouchable.
  warming: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0 },
  navAway: { position: 'absolute', left: 0, right: 0, bottom: 0, opacity: 0 },
  // Under a replayed guide the app stays built and laid out, only not drawn (an opacity flip, no new layout).
  shellAway: { flex: 1, opacity: 0 }, introLayer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center' },
  navWrap: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8, backgroundColor: c.pageBottom },
  nav: { flexDirection: 'row', justifyContent: 'space-between', borderRadius: 26, padding: 6, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, gap: 2, shadowColor: c.black, shadowOpacity: 0.12, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 10 },
  tab: { flex: 1, minHeight: 58, borderRadius: 20, alignItems: 'center', justifyContent: 'center', gap: 3, overflow: 'hidden' }, tabIdle: { opacity: 0.55 }, tabActiveBg: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }, tabGradient: { flex: 1, borderRadius: 20 },
}));
