import React, { memo } from 'react';
import { Image, Platform, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, Defs, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useTheme, type ThemeColors } from '@/src/theme';
import { useI18n } from '@/src/i18n';
import { IMG } from '@/src/assets';
import { Icon, T } from '@/src/components/ui';
import { pop, seg, useSceneClock } from './motion';

/** Every scene draws in a BOX×BOX design space; the tour scales it to the screen. */
export const BOX = 300;
export type SceneProps = { active: boolean };

// Brand mark pieces in a 100×100 space (same art as the app icon: crescent, gold shield, sparkles).
const CRESCENT = 'M50 10 A40 40 0 1 0 85.96 67.52 A34 34 0 1 1 50 10 Z';
const SHIELD = 'M50 6 L86 20 V48 C86 72 70 88 50 96 C30 88 14 72 14 48 V20 Z';
const star = (x: number, y: number, r: number) => `M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z`;
const STARS = [star(82, 15, 6), star(91, 31, 3.5), star(16, 80, 4.5), star(86, 84, 3.5)].join('');
const AYAH = 'إِنَّ الصَّلَاةَ كَانَتْ عَلَى الْمُؤْمِنِينَ كِتَابًا مَوْقُوتًا';
const APPS = [['logo-instagram', 'instagram'], ['logo-tiktok', 'tiktok'], ['logo-youtube', 'youtube'], ['logo-facebook', 'facebook'], ['game-controller', 'game'], ['logo-chrome', 'chrome']] as const;

function ShieldArt({ colors }: { colors: ThemeColors }) {
  return <G>
    <Path d={SHIELD} fill={colors.gold} stroke={colors.goldText} strokeWidth={3} />
    <Path d="M40 50 V41 A10 10 0 0 1 60 41 V50" stroke={colors.white} strokeWidth={7} fill="none" />
    <Rect x={34} y={48} width={32} height={26} rx={6} fill={colors.white} />
    <Circle cx={50} cy={60} r={4} fill={colors.goldText} />
  </G>;
}

function TileArt({ colors, id }: { colors: ThemeColors; id: string }) {
  return <>
    <Defs><LinearGradient id={id} x1="0" y1="0" x2="0.35" y2="1"><Stop offset="0" stopColor={colors.brand} /><Stop offset="1" stopColor={colors.brandDeep} /></LinearGradient></Defs>
    <Rect width={100} height={100} rx={26} fill={`url(#${id})`} />
  </>;
}

/** The brand mark: the real app icon (crescent + shield with the gold padlock). */
export function AzamMark({ size = 96 }: { size?: number }) {
  return <View style={{ borderRadius: size * 0.26, shadowColor: '#1E6FD9', shadowOpacity: 0.35, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 10 }}>
    <Image source={IMG.logoLarge} style={{ width: size, height: size, borderRadius: size * 0.26 }} accessibilityLabel="Azam" />
  </View>;
}

/** (a) The mark assembles: tile pops, crescent swings in, shield drops, sparkles + glow breathe. */
export const BrandScene = memo(function BrandScene({ active }: SceneProps) {
  const { colors } = useTheme();
  const { p, loop } = useSceneClock(active, 1900, { ms: 1800 });
  const glow = useAnimatedStyle(() => ({ opacity: seg(p.value, 0.15, 0.6) * (0.6 + 0.4 * loop.value), transform: [{ scale: 0.92 + 0.1 * loop.value }] }));
  const tile = useAnimatedStyle(() => ({ opacity: seg(p.value, 0, 0.2), transform: [{ scale: 0.4 + 0.6 * pop(p.value, 0, 0.42) }, { rotate: `${(1 - seg(p.value, 0, 0.42)) * -16}deg` }] }));
  const moon = useAnimatedStyle(() => { const k = seg(p.value, 0.22, 0.6); return { opacity: k, transform: [{ translateX: (1 - k) * -30 }, { rotate: `${(1 - k) * -60}deg` }] }; });
  const shield = useAnimatedStyle(() => ({ opacity: seg(p.value, 0.48, 0.6), transform: [{ scale: pop(p.value, 0.48, 0.8) }] }));
  const stars = useAnimatedStyle(() => ({ opacity: seg(p.value, 0.72, 1) * (0.45 + 0.55 * loop.value) }));
  const word = useAnimatedStyle(() => { const k = seg(p.value, 0.68, 1); return { opacity: k, transform: [{ translateY: (1 - k) * 12 }] }; });
  const u = 1.5; const top = 30; // 150px mark, centred
  const at = (x: number, y: number, size: number) => ({ position: 'absolute' as const, left: 75 + x * u, top: top + y * u, width: size * u, height: size * u });
  return <View style={s.box}>
    <Animated.View style={[s.glow, { top: top + 75 - 150 }, glow]}>
      <Svg width={BOX} height={BOX}><Defs><RadialGradient id="tourGlow" cx="50%" cy="50%" r="50%"><Stop offset="0" stopColor={colors.brand} stopOpacity={0.75} /><Stop offset="1" stopColor={colors.brand} stopOpacity={0} /></RadialGradient></Defs><Circle cx={150} cy={150} r={150} fill="url(#tourGlow)" /></Svg>
    </Animated.View>
    <Animated.View style={[at(0, 0, 100), tile]}><Svg width="100%" height="100%" viewBox="0 0 100 100"><TileArt colors={colors} id="tourTile" /></Svg></Animated.View>
    <Animated.View style={[at(12, 14, 64), moon]}><Svg width="100%" height="100%" viewBox="0 0 100 100"><Path d={CRESCENT} fill={colors.white} /></Svg></Animated.View>
    <Animated.View style={[at(52, 30, 36), shield]}><Svg width="100%" height="100%" viewBox="0 0 100 100"><ShieldArt colors={colors} /></Svg></Animated.View>
    <Animated.View style={[at(0, 0, 100), stars]}><Svg width="100%" height="100%" viewBox="0 0 100 100"><Path d={STARS} fill={colors.gold} /></Svg></Animated.View>
    <Animated.View style={[s.word, { top: top + 166 }, word]}><T size={44} weight="800" color={colors.heroInk} style={s.wordText}>Azam</T></Animated.View>
  </View>;
});

/** (b) Adhan time: the apps dim and a lock card slides over them. */
export const PauseScene = memo(function PauseScene({ active }: SceneProps) {
  const { colors } = useTheme(); const { t, prayer } = useI18n();
  const { p, loop } = useSceneClock(active, 2200, { ms: 1600, reverse: false });
  const phone = useAnimatedStyle(() => { const k = seg(p.value, 0, 0.25); return { opacity: k, transform: [{ translateY: (1 - k) * 24 }] }; });
  const chip = useAnimatedStyle(() => ({ opacity: seg(p.value, 0.18, 0.3), transform: [{ scale: 0.6 + 0.4 * pop(p.value, 0.18, 0.4) }] }));
  const apps = useAnimatedStyle(() => { const k = seg(p.value, 0.3, 0.5); return { opacity: 1 - 0.72 * k, transform: [{ scale: 1 - 0.06 * k }] }; });
  const lock = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - pop(p.value, 0.45, 0.85)) * 190 }] }));
  const ring = useAnimatedStyle(() => ({ opacity: seg(p.value, 0.85, 1) * (1 - loop.value) * 0.9, transform: [{ scale: 1 + 0.6 * loop.value }] }));
  return <View style={[s.box, s.ltr]}>
    <Animated.View style={[s.phone, { backgroundColor: colors.surface, borderColor: colors.surfaceInverse }, phone]}>
      <View style={s.status}><T size={10} weight="800">17.50</T><View style={s.statusIcons}><Icon name="wifi" size={10} /><Icon name="battery-half" size={12} /></View></View>
      <Animated.View style={[s.adhan, { backgroundColor: colors.brandSecondary }, chip]}><Icon name="volume-high" size={12} color={colors.brandDeep} /><T size={10} weight="700" color={colors.brandDeep}>{prayer('Magrib')} · 17.50</T></Animated.View>
      <Animated.View style={[s.apps, apps]}>{APPS.map(([icon, color]) => <View key={icon} style={[s.app, { backgroundColor: colors[color] }]}><Icon name={icon} size={18} color={colors.white} /></View>)}</Animated.View>
      <Animated.View style={[s.lock, { backgroundColor: colors.heroShade }, lock]}>
        <View style={s.lockIcon}>
          <Animated.View style={[s.ring, { borderColor: colors.gold }, ring]} />
          <View style={[s.lockDisc, { backgroundColor: colors.goldSoft }]}><Icon name="moon" size={22} color={colors.gold} /></View>
        </View>
        <T size={8} weight="800" color={colors.gold} style={s.eyebrow} numberOfLines={1}>{t('overlay.eyebrow')}</T>
        <T size={13} weight="800" color={colors.heroInk} style={s.center} numberOfLines={2}>{t('overlay.title', { prayer: prayer('Magrib') })}</T>
        <T size={20} weight="800" color={colors.gold}>17.50</T>
      </Animated.View>
    </Animated.View>
  </View>;
});

/** (c) Five minutes before: a notification drops in, then a verse card rises. */
export const ReminderScene = memo(function ReminderScene({ active }: SceneProps) {
  const { colors } = useTheme(); const { t, prayer, lang } = useI18n();
  const { p, loop } = useSceneClock(active, 2000, { ms: 2200, reverse: false });
  const clock = useAnimatedStyle(() => ({ opacity: seg(p.value, 0, 0.25) }));
  const banner = useAnimatedStyle(() => ({ opacity: seg(p.value, 0.15, 0.3), transform: [{ translateY: (1 - pop(p.value, 0.15, 0.5)) * -36 }] }));
  const bell = useAnimatedStyle(() => { const x = loop.value; return { transform: [{ rotate: `${x < 0.3 ? Math.sin(x * 62) * 18 * (1 - x / 0.3) : 0}deg` }] }; });
  const verse = useAnimatedStyle(() => { const k = seg(p.value, 0.5, 0.85); return { opacity: k, transform: [{ translateY: (1 - k) * 26 }] }; });
  return <View style={[s.box, s.column]}>
    <Animated.View style={clock}><T size={40} weight="800" style={s.center}>17.45</T></Animated.View>
    <Animated.View style={[s.banner, { backgroundColor: colors.surface, borderColor: colors.border }, banner]}>
      <Image source={IMG.logo} style={s.bannerIcon} />
      <View style={s.flex}>
        <View style={s.between}><T size={10} weight="700" muted>Azam</T><T size={10} muted>{t('ui6.tour.remind.now')}</T></View>
        <T size={13} weight="800" numberOfLines={1}>{t('ui6.tour.remind.notif', { prayer: prayer('Magrib') })}</T>
        <T size={11} muted numberOfLines={1}>{t('ui6.tour.remind.sub')}</T>
      </View>
      <Animated.View style={bell}><Icon name="notifications" size={18} color={colors.gold} /></Animated.View>
    </Animated.View>
    <Animated.View style={[s.verse, { backgroundColor: colors.brandSecondary }, verse]}>
      <T arabic size={17} style={s.center}>{AYAH}</T>
      {lang !== 'ar' && <T size={11} muted style={s.center}>{t('ui6.tour.remind.ayah')}</T>}
      <T size={10} weight="700" color={colors.onBrandSecondary} style={s.center}>{t('ui6.tour.remind.ref')}</T>
    </Animated.View>
  </View>;
});

function Digit({ n, phase, color }: { n: number; phase: SharedValue<number>; color: string }) {
  const style = useAnimatedStyle(() => { const k = seg(phase.value, n - 1, n - 0.82); return { opacity: k * (1 - seg(phase.value, n - 0.1, n)), transform: [{ translateY: (1 - k) * 14 }, { scale: 0.85 + 0.15 * k }] }; });
  return <Animated.View style={[s.digit, style]}><T size={48} weight="800" color={color} style={s.center}>{n}</T></Animated.View>;
}
function Dot({ at, phase, color }: { at: number; phase: SharedValue<number>; color: string }) {
  const style = useAnimatedStyle(() => ({ opacity: seg(phase.value, at, at + 0.15) }));
  return <View style={[s.dot, { borderColor: color }]}><Animated.View style={[s.dotFill, { backgroundColor: color }, style]} /></View>;
}

/** (d) Pro: phone on the prayer mat, the counter ticks 1→2→3→4. */
export const RakaatScene = memo(function RakaatScene({ active }: SceneProps) {
  const { colors } = useTheme(); const { t } = useI18n();
  const { p, loop } = useSceneClock(active, 1400, { ms: 4400, to: 4, reverse: false, rest: 3.5 });
  const mat = useAnimatedStyle(() => { const k = seg(p.value, 0, 0.4); return { opacity: k, transform: [{ scale: 0.9 + 0.1 * k }] }; });
  const phone = useAnimatedStyle(() => ({ opacity: seg(p.value, 0.3, 0.5), transform: [{ translateY: (1 - pop(p.value, 0.3, 0.75)) * -50 }] }));
  const badge = useAnimatedStyle(() => ({ opacity: seg(p.value, 0.6, 0.7), transform: [{ scale: pop(p.value, 0.6, 0.95) }] }));
  const fringe = Array.from({ length: 15 }, (_, i) => `M${15 + i * 10} 268V278`).join('');
  return <View style={[s.box, s.ltr]}>
    <Animated.View style={[s.mat, mat]}>
      <Svg width={170} height={280} viewBox="0 0 170 280">
        <Rect x={4} y={4} width={162} height={264} rx={14} fill={colors.brandDeep} />
        <Rect x={14} y={14} width={142} height={244} rx={8} fill="none" stroke={colors.gold} strokeWidth={2} opacity={0.8} />
        <Path d="M40 124V72Q40 36 85 26Q130 36 130 72V124Z" fill={colors.brandTertiary} opacity={0.35} stroke={colors.gold} strokeWidth={2} />
        <Path d={fringe} stroke={colors.gold} strokeWidth={2} />
      </Svg>
    </Animated.View>
    <Animated.View style={[s.matPhone, { backgroundColor: colors.surface, borderColor: colors.surfaceInverse }, phone]}>
      <View style={s.digits}>{[1, 2, 3, 4].map(n => <Digit key={n} n={n} phase={loop} color={colors.brandPrimary} />)}</View>
      <T size={10} weight="700" muted>{t('ui6.tour.rakaat.unit')}</T>
      <View style={s.dots}>{[0, 1, 2, 3].map(n => <Dot key={n} at={n} phase={loop} color={colors.brandPrimary} />)}</View>
    </Animated.View>
    <Animated.View style={[s.pro, { backgroundColor: colors.gold }, badge]}><Icon name="star" size={11} color={colors.goldInk} /><T size={10} weight="800" color={colors.goldInk}>PRO</T></Animated.View>
  </View>;
});

/** (e) A 7-day flame streak and a compass needle that swings to the qibla. */
export const StreakScene = memo(function StreakScene({ active }: SceneProps) {
  const { colors } = useTheme(); const { t } = useI18n();
  const { p, loop } = useSceneClock(active, 2000, { ms: 700 });
  const left = useAnimatedStyle(() => { const k = seg(p.value, 0, 0.3); return { opacity: k, transform: [{ translateY: (1 - k) * 20 }] }; });
  const right = useAnimatedStyle(() => { const k = seg(p.value, 0.1, 0.4); return { opacity: k, transform: [{ translateY: (1 - k) * 20 }] }; });
  const flame = useAnimatedStyle(() => ({ transform: [{ scale: pop(p.value, 0.15, 0.5) }, { scaleY: 0.96 + 0.08 * loop.value }, { scaleX: 1.02 - 0.04 * loop.value }] }));
  const needle = useAnimatedStyle(() => ({ transform: [{ rotate: `${150 + 145 * pop(p.value, 0.3, 0.9)}deg` }] }));
  const kaaba = useAnimatedStyle(() => ({ opacity: seg(p.value, 0.85, 1) }));
  const card = { backgroundColor: colors.surface, borderColor: colors.border };
  return <View style={[s.box, s.ltr, s.row]}>
    <Animated.View style={[s.card, card, left]}>
      <Animated.View style={[s.flame, flame]}>
        <Svg width={64} height={80} viewBox="0 0 64 80">
          <Defs><LinearGradient id="tourFlame" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={colors.gold} /><Stop offset="1" stopColor={colors.warning} /></LinearGradient></Defs>
          <Path d="M32 2C40 18 58 28 58 50C58 66 46 78 32 78C18 78 6 66 6 50C6 38 14 30 20 22C22 32 26 36 30 38C28 26 28 14 32 2Z" fill="url(#tourFlame)" />
          <Path d="M32 40C38 48 44 52 44 60C44 68 38 74 32 74C26 74 20 68 20 60C20 54 26 50 32 40Z" fill={colors.white} opacity={0.55} />
        </Svg>
      </Animated.View>
      <T size={40} weight="800" style={s.big}>7</T>
      <T size={11} weight="600" muted style={s.center} numberOfLines={1}>{t('ui6.tour.streak.days')}</T>
      <View style={s.week}>{Array.from({ length: 7 }, (_, i) => <Dot key={i} at={0.35 + i * 0.07} phase={p} color={colors.gold} />)}</View>
    </Animated.View>
    <Animated.View style={[s.card, card, right]}>
      <View style={s.compass}>
        <Svg width={110} height={110} viewBox="0 0 110 110">
          <Circle cx={55} cy={55} r={50} fill={colors.brandSecondary} stroke={colors.border} strokeWidth={2} />
          <Circle cx={55} cy={55} r={38} fill="none" stroke={colors.borderStrong} strokeWidth={1.5} strokeDasharray="2 7" />
          <Path d="M55 8L59 16H51Z" fill={colors.muted} />
          <Rect x={9} y={30.4} width={12} height={12} rx={2} fill={colors.surfaceInverse} />
          <Rect x={9} y={33.4} width={12} height={2.5} fill={colors.gold} />
        </Svg>
        <Animated.View style={[s.kaabaRing, { borderColor: colors.gold }, kaaba]} />
        <Animated.View style={[StyleSheet.absoluteFill, needle]}>
          <Svg width={110} height={110} viewBox="0 0 110 110">
            <Path d="M55 18L61 55H49Z" fill={colors.brandPrimary} />
            <Path d="M55 92L61 55H49Z" fill={colors.muted} opacity={0.5} />
            <Circle cx={55} cy={55} r={5} fill={colors.surface} stroke={colors.brandPrimary} strokeWidth={2} />
          </Svg>
        </Animated.View>
      </View>
      <T size={13} weight="800" style={s.center} numberOfLines={1}>{t('tab.qibla')} 295°</T>
    </Animated.View>
  </View>;
});

const s = StyleSheet.create({
  // Native mirrors absolute left/right in RTL; drawings keep their layout. (Web keeps `left` physical.)
  box: { width: BOX, height: BOX }, ltr: Platform.OS === 'web' ? {} : { direction: 'ltr' }, center: { textAlign: 'center' }, flex: { flex: 1 },
  column: { justifyContent: 'center', gap: 12, paddingHorizontal: 4 }, row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  glow: { position: 'absolute', left: 0, width: BOX, height: BOX },
  word: { position: 'absolute', left: 0, right: 0, alignItems: 'center' }, wordText: { letterSpacing: -1.2, textAlign: 'center' },
  phone: { position: 'absolute', left: 70, top: 4, width: 160, height: 292, borderRadius: 32, borderWidth: 6, overflow: 'hidden' },
  status: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingTop: 10 }, statusIcons: { flexDirection: 'row', gap: 4, alignItems: 'center' },
  adhan: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 10, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  apps: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10, marginTop: 16, paddingHorizontal: 12 },
  app: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  lock: { position: 'absolute', left: 8, right: 8, bottom: 8, height: 160, borderRadius: 22, alignItems: 'center', justifyContent: 'center', gap: 3, paddingHorizontal: 10 },
  lockIcon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  ring: { position: 'absolute', width: 48, height: 48, borderRadius: 24, borderWidth: 2 }, lockDisc: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  eyebrow: { letterSpacing: 1, textAlign: 'center' },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 20, borderWidth: 1 }, bannerIcon: { width: 32, height: 32, borderRadius: 9 },
  verse: { padding: 14, borderRadius: 20, gap: 4 },
  mat: { position: 'absolute', left: 65, top: 10, width: 170, height: 280 },
  matPhone: { position: 'absolute', left: 105, top: 100, width: 90, height: 146, borderRadius: 18, borderWidth: 4, alignItems: 'center', justifyContent: 'center', gap: 2 },
  digits: { width: 70, height: 66 }, digit: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  dots: { flexDirection: 'row', gap: 5, marginTop: 6 }, dot: { width: 9, height: 9, borderRadius: 5, borderWidth: 1.5, overflow: 'hidden' }, dotFill: { flex: 1 },
  pro: { position: 'absolute', right: 34, top: 18, flexDirection: 'row', alignItems: 'center', gap: 3, height: 24, paddingHorizontal: 9, borderRadius: 12 },
  card: { width: 138, height: 206, borderRadius: 24, borderWidth: 1, alignItems: 'center', justifyContent: 'center', gap: 4, padding: 12 },
  flame: { width: 64, height: 80, transformOrigin: 'bottom' }, big: { letterSpacing: -1, lineHeight: 46 },
  week: { flexDirection: 'row', gap: 4, marginTop: 6 },
  compass: { width: 110, height: 110, marginBottom: 8 }, kaabaRing: { position: 'absolute', left: 4, top: 25.4, width: 22, height: 22, borderRadius: 11, borderWidth: 2 },
});
