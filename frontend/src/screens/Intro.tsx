import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Image, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import Animated, {
  cancelAnimation, Easing, FadeIn, FadeInDown, FadeInRight, interpolate, useAnimatedStyle, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated';
import { useApp } from '@/src/AppContext';
import { useTheme } from '@/src/theme';
import { Icon, Logo, T, Tap } from '@/src/components/ui';
import { DECOR_LOOPS } from '@/src/lite';
import { useI18n } from '@/src/i18n';
import { PermissionChecklist, type LocationPrefs } from '@/src/components/intro/PermissionChecklist';
import { Ambient, flameGeo, makeGeo, SceneArt } from '@/src/components/onboarding/SceneArt';
import { storage } from '@/src/utils/storage';
import { STORY_ART } from '@/src/assets';
import { STORY, Typewriter } from '@/src/components/onboarding/Typewriter';
import { QUIET_SCROLL } from '@/src/scroll';
import { hasPro } from '@/src/pro';
import { GUIDE_REASON, showProOffer } from '@/src/pro-offer';

type Key = Parameters<ReturnType<typeof useI18n>['t']>[0];

/** The story: a live demo, then illustrated scenes (two characters + 3D icons) that tell why, then permissions and Day 1. No survey. */
const SCENES = ['cover', 'hello', 'help', 'usage', 'days', 'salat', 'adhan', 'late', 'alone', 'design', 'stop', 'mat', 'month', 'demo', 'day', 'perm', 'end'] as const;
type Scene = typeof SCENES[number];
const LINES: Partial<Record<Scene, Key>> = {
  hello: 'ob.s.hello', help: 'ob.s.help', usage: 'ob.s.usage', days: 'ob.s.days', salat: 'ob.s.salat', adhan: 'ob.s.adhan',
  late: 'ob.s.late', alone: 'ob.s.alone', design: 'ob.s.design', stop: 'ob.s.stop', mat: 'ob.s.mat', month: 'ob.s.month',
  demo: 'ob.s.demo', day: 'ob.s.day',
};
const PERM = SCENES.indexOf('perm'); const LAST = SCENES.length - 1;
/** Set once the story reaches the permissions: if Android kills Azam while the user is in Settings, it reopens there. */
export const INTRO_AT_PERM_KEY = 'azam-intro-at-perm';
const BG = ['#04101F', '#071B31', '#0A2A47'] as const;
const DAY: [Key, Key][] = [['ob.d.1t', 'ob.d.1'], ['ob.d.2t', 'ob.d.2'], ['ob.d.3t', 'ob.d.3'], ['ob.d.4t', 'ob.d.4']];
const APPS = ['logo-instagram', 'logo-tiktok', 'logo-youtube', 'logo-facebook'];
const tick = () => { if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {}); };
const plain = (text: string) => text.replace(/[*!]/g, '');

export function Intro() {
  // The app context re-renders every second; the memoized story only takes stable props from it.
  const { finishIntro, setModal, settings, showIntro, setShowIntro, user } = useApp();
  // "Watch the guide again" always plays from the start; only a first-run onboarding that Android
  // killed while the user was in Settings resumes at the permissions.
  const [start, setStart] = useState<number | null>(() => (showIntro ? 0 : null));
  useEffect(() => {
    let live = true;
    if (showIntro) { void storage.removeItem(INTRO_AT_PERM_KEY).catch(() => {}); return; }
    void storage.getItem<boolean>(INTRO_AT_PERM_KEY, false).then(v => v, () => false).then(v => { if (live) setStart(v ? PERM : 0); });
    return () => { live = false; };
    // Decided once when the story opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // "Lihat lagi cara penggunaan" watched to the end: a signed-in member without Pro gets the Pro offer next (plans,
  // then the gift and the trial if they decline). Read from a ref so the memoized story keeps stable props.
  const offerAfter = useRef(false);
  useEffect(() => { offerAfter.current = showIntro && !!user && !hasPro(settings); });
  const finish = useCallback((prefs: object) => {
    void storage.removeItem(INTRO_AT_PERM_KEY).catch(() => {});
    const offer = offerAfter.current;
    finishIntro(prefs);
    if (offer) showProOffer('plans', GUIDE_REASON);
  }, [finishIntro]);
  const close = useCallback(() => setShowIntro(false), [setShowIntro]);
  if (start === null) return <LinearGradient colors={BG} style={StyleSheet.absoluteFill} />;
  return <Story start={start} finish={finish} openSheet={setModal} locationSet={!!settings?.location_set} replay={showIntro} close={close} />;
}

const Story = memo(function Story({ start, finish, openSheet, locationSet, replay, close }: { start: number; finish: (prefs: object) => void; openSheet: (modal: any) => void; locationSet: boolean; replay: boolean; close: () => void }) {
  const { t } = useI18n(); const { colors } = useTheme();
  const insets = useSafeAreaInsets(); const { width: W, height: H } = useWindowDimensions();
  const [index, setIndex] = useState(start); const [step, setStep] = useState(0);
  const [typed, setTyped] = useState(false); const [full, setFull] = useState(false);
  // The language follows the phone (see deviceLanguage); there is no picker here.
  const [prefs, setPrefs] = useState<Record<string, unknown>>({});
  const id = SCENES[index]; const lineKey = LINES[id]; const prevKey = index > 0 ? LINES[SCENES[index - 1]] : undefined;
  const geo = useMemo(() => makeGeo(W, H, insets.top, insets.bottom), [W, H, insets.top, insets.bottom]);
  const go = useCallback((next: number) => {
    tick(); setIndex(Math.max(0, Math.min(LAST, next))); setStep(0); setTyped(false); setFull(false);
  }, []);
  const onLocation = useCallback((patch: LocationPrefs) => setPrefs(current => ({ ...current, ...patch })), []);

  // Live demos: the cover loops feed → adhan lock; the later demo locks once.
  useEffect(() => {
    if ((id !== 'cover' && id !== 'demo') || (id === 'demo' && step === 1)) return;
    const timer = setTimeout(() => setStep(v => (id === 'cover' ? 1 - v : 1)), id === 'demo' ? 3600 : step === 0 ? 5400 : 3200);
    return () => clearTimeout(timer);
  }, [id, step]);
  // The hours count up by themselves once the line is typed.
  useEffect(() => {
    if (id !== 'usage' || !typed || step >= 3) return;
    const timer = setTimeout(() => setStep(v => v + 1), 1250);
    return () => clearTimeout(timer);
  }, [id, typed, step]);
  // Permissions send the user to Settings, where a weak phone may kill Azam: remember the spot.
  useEffect(() => { if (index >= PERM && !replay) void storage.setItem(INTRO_AT_PERM_KEY, true).catch(() => {}); }, [index, replay]);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    // Back steps one scene back; on the first scene a replay closes, a first run leaves the app.
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (index > 0) { go(index - 1); return true; }
      if (replay) { close(); return true; }
      return false;
    });
    return () => sub.remove();
  }, [index, go, replay, close]);

  const ready = (!lineKey || typed) && !(id === 'usage' && step < 3);
  const onStage = () => {
    if (id === 'perm' || id === 'end') return;
    if (id === 'cover') { go(1); return; }
    if (lineKey && !typed) { setFull(true); return; }
    if (id === 'usage' && step < 3) { setStep(3); return; }
    go(index + 1);
  };

  const over = () => {
    switch (id) {
      case 'cover': {
        const { py, ph } = geo.cover;
        return <>
          <View style={[styles.coverText, { top: py + ph + 24 }]} pointerEvents="none">
            <T size={W < 380 ? 23 : 26} weight="800" color={STORY.ink} style={styles.center}>{t('ob.cover.title')}</T>
            <View style={styles.apps}>{APPS.map(name => <View key={name} style={styles.appIcon}>
              <Icon name={name} size={18} color={STORY.muted} />
              <View style={styles.appLock}><Icon name="lock-closed" size={8} color={STORY.goldInk} /></View>
            </View>)}</View>
          </View>
          <View style={[styles.bottom, { bottom: insets.bottom + 20 }]}><GoldButton testID="intro-start-button" label={t('ob.cover.start')} onPress={() => go(1)} /></View>
        </>;
      }
      case 'day': return <>{geo.day.ys.map((y, k) => <Animated.View key={k} entering={FadeInRight.delay(500 + k * 450).duration(420)} style={[styles.dayItem, { top: y - 22, left: geo.day.x + 44 }]} pointerEvents="none">
        <T size={12} weight="800" color={STORY.gold}>{t(DAY[k][0])}</T>
        <T size={16} weight="800" color={STORY.ink}>{t(DAY[k][1])}</T>
      </Animated.View>)}</>;
      case 'perm': return <ScrollView scrollEventThrottle={QUIET_SCROLL} style={StyleSheet.absoluteFill} contentContainerStyle={[styles.perm, { paddingTop: insets.top + 64, paddingBottom: insets.bottom + 24 }]} showsVerticalScrollIndicator={false}>
        <Animated.View entering={FadeInDown.duration(420)} style={{ gap: 8 }}>
          <T testID="intro-title" size={24} weight="800" color={STORY.ink} style={styles.center}>{t('ui6.tour.perm.title')}</T>
          <T size={14} color={STORY.muted} style={styles.center}>{t('ui6.tour.perm.text')}</T>
        </Animated.View>
        {/* Asked first, so the excused-days menu (haid/nifas) and the greeting fit from day one. */}
        <Animated.View entering={FadeInDown.delay(80).duration(420)} style={styles.genderCard}>
          <T size={15} weight="800" color={STORY.ink} style={styles.center}>{t('ui9.ob.gender')}</T>
          <T size={12} color={STORY.muted} style={styles.center}>{t('ui9.ob.genderSub')}</T>
          <View style={styles.genderRow}>{(['pria', 'wanita'] as const).map(value => {
            const on = prefs.gender === value;
            return <Tap key={value} testID={`intro-gender-${value}`} onPress={() => setPrefs(current => ({ ...current, gender: value }))} style={[styles.genderTile, on && styles.genderOn]}
              accessibilityRole="radio" accessibilityState={{ selected: on }}>
              <Image source={value === 'pria' ? STORY_ART.wave : STORY_ART.hwave} style={styles.genderArt} resizeMode="contain" accessibilityIgnoresInvertColors />
              <T size={13} weight="800" color={on ? STORY.goldInk : STORY.ink}>{t(value === 'pria' ? 'settings.male' : 'settings.female')}</T>
            </Tap>;
          })}</View>
        </Animated.View>
        <Animated.View entering={FadeInDown.delay(150).duration(420)} style={[styles.permCard, { backgroundColor: colors.surface }]}>
          <PermissionChecklist active locationSet={locationSet} onLocation={onLocation} openSheet={openSheet} />
        </Animated.View>
        <GoldButton testID="intro-perm-next" label={t('ob.perm.cta')} onPress={() => go(LAST)} />
        <T size={11} color={STORY.muted} style={styles.center}>{t('ui6.tour.perm.note')}</T>
      </ScrollView>;
      case 'end': {
        const { F, y0 } = flameGeo(geo);
        return <>
          <View style={[styles.endBlock, { top: y0 + F * 1.15 + 22 }]} pointerEvents="none">
            <Animated.View entering={FadeInDown.delay(700).duration(450)}><T testID="intro-title" size={28} weight="800" color={STORY.ink} style={styles.center}>{t('ob.end.title')}</T></Animated.View>
            <Animated.View entering={FadeInDown.delay(850).duration(450)}><T size={14} color={STORY.muted} style={styles.center}>{t('ob.end.text')}</T></Animated.View>
            <Animated.View entering={FadeInDown.delay(1000).duration(450)} style={styles.week}>
              {t('ob.week').split(',').map((d, k) => <View key={k} style={styles.weekItem}>
                <View style={[styles.weekDot, k === 0 && styles.weekDotOn]}>{k === 0 && <Icon name="checkmark" size={15} color={STORY.goldInk} />}</View>
                <T size={11} weight="700" color={k === 0 ? STORY.gold : STORY.muted}>{d}</T>
              </View>)}
            </Animated.View>
          </View>
          <View style={[styles.bottom, { bottom: insets.bottom + 20 }]}><GoldButton testID="intro-finish-button" label={t('ob.end.cta')} onPress={() => finish(prefs)} /></View>
        </>;
      }
      default: return null;
    }
  };

  return <Pressable testID="intro-stage" accessible={false} onPress={onStage} style={styles.root}>
    <StatusBar style="light" />
    <LinearGradient colors={BG} style={StyleSheet.absoluteFill} />
    <Ambient W={W} H={H} />
    <View key={`u${index}`} style={StyleSheet.absoluteFill} pointerEvents="none"><SceneArt id={id} step={step} geo={geo} /></View>
    {lineKey && <View style={[styles.caption, { top: insets.top + 68 }]} pointerEvents="none">
      {prevKey ? <Animated.View key={`p${index}`} entering={FadeIn.duration(300)}>
        <T size={15} weight="700" color="rgba(214,231,247,0.34)" numberOfLines={1} style={styles.center}>{plain(t(prevKey))}</T>
      </Animated.View> : null}
      <Animated.View key={`c${index}`} entering={FadeInDown.duration(380)}>
        <Typewriter key={index} text={t(lineKey)} full={full} onDone={() => setTyped(true)} testID="intro-title" />
      </Animated.View>
    </View>}
    <View key={`o${index}`} style={StyleSheet.absoluteFill} pointerEvents="box-none">{over()}</View>
    <View style={[styles.top, { paddingTop: insets.top + 10 }]} pointerEvents="box-none">
      <Logo size={28} wordmark color={STORY.ink} />
      {id !== 'cover' && index < PERM ? <Tap testID="intro-skip-button" onPress={() => go(PERM)} style={styles.chip}>
        <T size={12} weight="700" color={STORY.muted}>{t('ob.skip')}</T>
      </Tap> : <View />}
    </View>
    {ready && id !== 'cover' && id !== 'perm' && id !== 'end' && <Animated.View key={`h${index}`} entering={FadeIn.delay(450).duration(400)} style={[styles.hint, { bottom: insets.bottom + 22 }]} pointerEvents="none">
      <TapHint label={t('ob.hint')} />
    </Animated.View>}
  </Pressable>;
});

function GoldButton({ label, onPress, testID }: { label: string; onPress: () => void; testID: string }) {
  return <Tap testID={testID} onPress={onPress} style={styles.goldWrap}>
    <LinearGradient colors={['#FFE3A3', '#F5C86A', '#E9A93A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.gold}>
      <T size={16} weight="800" color={STORY.goldInk}>{label}</T>
    </LinearGradient>
  </Tap>;
}

/** "Tap to continue" with a finger that taps and a ripple. */
function TapHint({ label }: { label: string }) {
  const v = useSharedValue(0);
  useEffect(() => {
    v.set(DECOR_LOOPS ? withRepeat(withTiming(1, { duration: 1300, easing: Easing.out(Easing.quad) }), -1) : 1);
    return () => cancelAnimation(v);
  }, [v]);
  const finger = useAnimatedStyle(() => ({ transform: [{ translateY: interpolate(v.get(), [0, 0.2, 0.4, 1], [0, 4, 0, 0]) }] }));
  const ripple = useAnimatedStyle(() => ({ opacity: interpolate(v.get(), [0.15, 0.3, 0.9], [0, 0.55, 0], 'clamp'), transform: [{ scale: interpolate(v.get(), [0.15, 0.9], [0.4, 1.7], 'clamp') }] }));
  return <View style={styles.hintRow}>
    <View style={styles.hintIcon}>
      <Animated.View style={[styles.ripple, ripple]} />
      <Animated.View style={finger}><Icon name="finger-print" size={16} color={STORY.muted} /></Animated.View>
    </View>
    <T size={12} weight="700" color={STORY.muted}>{label}</T>
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#04101F' },
  center: { textAlign: 'center' },
  row: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  caption: { position: 'absolute', left: 24, right: 24, gap: 6 },
  top: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 34, paddingHorizontal: 14, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  hint: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  hintRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36 },
  hintIcon: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center' },
  ripple: { position: 'absolute', width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: STORY.muted },
  bottom: { position: 'absolute', left: 20, right: 20 },
  goldWrap: { borderRadius: 28, shadowColor: '#F5C86A', shadowOpacity: 0.35, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  gold: { height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  coverText: { position: 'absolute', left: 24, right: 24, alignItems: 'center', gap: 14 },
  apps: { flexDirection: 'row', gap: 12 },
  appIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.07)' },
  appLock: { position: 'absolute', right: -3, bottom: -3, width: 15, height: 15, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: STORY.gold },
  dayItem: { position: 'absolute', right: 20, gap: 1 },
  perm: { paddingHorizontal: 20, gap: 16 },
  permCard: { borderRadius: 24, padding: 8 },
  genderCard: { gap: 6, padding: 14, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  genderRow: { flexDirection: 'row', gap: 10, marginTop: 6 },
  genderTile: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: 10, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.10)' },
  genderOn: { backgroundColor: STORY.gold, borderColor: STORY.gold },
  genderArt: { width: 78, height: 78 },
  endBlock: { position: 'absolute', left: 24, right: 24, alignItems: 'center', gap: 10 },
  week: { flexDirection: 'row', gap: 10, marginTop: 10 },
  weekItem: { alignItems: 'center', gap: 6 },
  weekDot: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: 'rgba(214,231,247,0.25)' },
  weekDotOn: { backgroundColor: STORY.gold, borderColor: STORY.gold },
});
