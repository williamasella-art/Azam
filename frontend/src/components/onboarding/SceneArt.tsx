import React, { useEffect, useRef, useState } from 'react';
import { Image, StyleSheet, View, type ImageSourcePropType, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import Animated, {
  cancelAnimation, Easing, FadeIn, FadeInDown, FadeInRight, interpolate, ZoomIn,
  useAnimatedProps, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withTiming, type SharedValue,
} from 'react-native-reanimated';
import { ICON3D, ICON3D_HERO, IMG, STORY_ART } from '@/src/assets';
import { DECOR_LOOPS } from '@/src/lite';
import { Icon, T } from '@/src/components/ui';
import { useI18n, type Lang } from '@/src/i18n';
import { STORY } from './Typewriter';

/**
 * The onboarding story's pictures: the two characters and the 3D icons, moved by code only.
 * Every piece enters once (pop / rise) and then idles with one slow loop (float, breathe, orbit,
 * pulse). Weak phones keep the entrances and skip the loops (DECOR_LOOPS).
 */

export type Rect = { px: number; py: number; pw: number; ph: number };
export type Geo = { W: number; H: number; top: number; bottom: number; cy: number; area: number; s: number; cover: Rect; demo: Rect; day: { x: number; ys: number[] } };

/** Screen geometry shared by the pictures and the text laid over them. */
export function makeGeo(W: number, H: number, top: number, bottom: number): Geo {
  const s = Math.min(W, 430) / 393;
  const coverPh = Math.max(240, Math.min(Math.min(W * 0.5, 220) * 2, H - top - bottom - 64 - 250));
  // The demo phone is 9:16, the shape of the reel pictures inside it, so each clip shows whole (it was 1:2 and cut the sides).
  const cover = { pw: coverPh * 9 / 16, ph: coverPh, px: (W - coverPh * 9 / 16) / 2, py: top + 64 };
  const area = H - top - bottom - 190 - 80; // between the caption and the "tap" hint
  const cy = Math.round(top + 190 + area / 2);
  const demoPh = Math.min(Math.min(W * 0.48, 210) * 2, area);
  const demo = { pw: demoPh * 9 / 16, ph: demoPh, px: (W - demoPh * 9 / 16) / 2, py: top + 190 + (area - demoPh) / 2 };
  const gap = Math.min(96, area / 4.2);
  return { W, H, top, bottom, cy, area, s, cover, demo, day: { x: 50, ys: [0, 1, 2, 3].map(k => cy - 1.5 * gap + k * gap) } };
}
export const flameGeo = (g: Geo) => { const F = Math.min(g.W * 0.4, 160, (g.H - g.top - g.bottom) * 0.2); return { F, y0: g.top + 70 }; };

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
export function formatNumber(n: number, lang: Lang) {
  const sep = lang === 'id' || lang === 'ms' ? '.' : lang === 'ar' ? '٬' : ',';
  const text = String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  return lang === 'ar' ? text.replace(/\d/g, d => AR_DIGITS[Number(d)]) : text;
}

// ---------- motion primitives ----------
const BACK = Easing.out(Easing.back(1.6));
const OUT = Easing.out(Easing.cubic);
const pop = (delay = 0, ms = 560) => ZoomIn.delay(delay).duration(ms).easing(BACK);
const rise = (delay = 0) => FadeInDown.delay(delay).duration(620).easing(OUT);

/** 0 → 1 forever (linear). Stays at 0 on weak phones. */
function useLoop(ms: number, delay = 0): SharedValue<number> {
  const v = useSharedValue(0);
  useEffect(() => {
    if (!DECOR_LOOPS) return;
    v.set(withDelay(delay, withRepeat(withTiming(1, { duration: ms, easing: Easing.linear }), -1, false)));
    return () => cancelAnimation(v);
  }, [v, ms, delay]);
  return v;
}

/** An absolutely placed box centred on (x, y). */
function At({ x, y, w, h, children, entering, style }: { x: number; y: number; w: number; h?: number; children?: React.ReactNode; entering?: any; style?: StyleProp<ViewStyle> }) {
  const hh = h ?? w;
  return <Animated.View entering={entering} pointerEvents="none"
    style={[{ position: 'absolute', left: x - w / 2, top: y - hh / 2, width: w, height: hh, alignItems: 'center', justifyContent: 'center' }, style]}>{children}</Animated.View>;
}

function Float({ children, amp = 6, ms = 3400, phase = 0 }: { children: React.ReactNode; amp?: number; ms?: number; phase?: number }) {
  const v = useLoop(ms);
  const a = useAnimatedStyle(() => ({ transform: [{ translateY: Math.sin((v.get() + phase) * Math.PI * 2) * amp }] }));
  return <Animated.View style={a}>{children}</Animated.View>;
}

/** A character "breathes": a tiny squash from the feet, so the figure feels alive without bouncing. */
function Breathe({ children, ms = 3000 }: { children: React.ReactNode; ms?: number }) {
  const v = useLoop(ms);
  const a = useAnimatedStyle(() => {
    const k = Math.sin(v.get() * Math.PI * 2);
    return { transform: [{ scaleY: 1 + k * 0.014 }, { scaleX: 1 - k * 0.007 }] };
  });
  return <Animated.View style={[st.feet, a]}>{children}</Animated.View>;
}

function Sprite({ src, size }: { src: ImageSourcePropType; size: number }) {
  return <Image source={src} style={{ width: size, height: size }} resizeMode="contain" fadeDuration={0} />;
}

let glowSeq = 0;
/** Soft radial light behind a subject. */
function Glow({ x, y, r, color, opacity = 0.4, delay = 0 }: { x: number; y: number; r: number; color: string; opacity?: number; delay?: number }) {
  const [id] = useState(() => `glow${glowSeq++}`);
  return <Animated.View entering={FadeIn.delay(delay).duration(900)} pointerEvents="none" style={{ position: 'absolute', left: x - r, top: y - r, width: 2 * r, height: 2 * r }}>
    <Svg width={2 * r} height={2 * r}>
      <Defs><RadialGradient id={id} cx="50%" cy="50%" r="50%">
        <Stop offset="0" stopColor={color} stopOpacity={opacity} /><Stop offset="0.55" stopColor={color} stopOpacity={opacity * 0.35} /><Stop offset="1" stopColor={color} stopOpacity={0} />
      </RadialGradient></Defs>
      <Circle cx={r} cy={r} r={r} fill={`url(#${id})`} />
    </Svg>
  </Animated.View>;
}

function PulseRing({ x, y, r, color, ms, delay }: { x: number; y: number; r: number; color: string; ms: number; delay: number }) {
  const v = useLoop(ms, delay);
  const a = useAnimatedStyle(() => ({ opacity: interpolate(v.get(), [0, 0.12, 1], [0, 0.7, 0]), transform: [{ scale: interpolate(v.get(), [0, 1], [0.35, 1]) }] }));
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: x - r, top: y - r, width: 2 * r, height: 2 * r, borderRadius: r, borderWidth: 2.5, borderColor: color }, a]} />;
}
/** Rings that keep spreading out, like sound or a shock wave. */
function Pulse({ x, y, r, color, count = 3, ms = 2600 }: { x: number; y: number; r: number; color: string; count?: number; ms?: number }) {
  return <>{Array.from({ length: count }, (_, k) => <PulseRing key={k} x={x} y={y} r={r} color={color} ms={ms} delay={(k * ms) / count} />)}</>;
}

const ACircle = Animated.createAnimatedComponent(Circle);
/** A progress ring that sweeps to `value` (0..1). */
function Progress({ size, stroke, value, color, delay = 0, ms = 1000, track = 'rgba(214,231,247,0.12)' }: { size: number; stroke: number; value: number; color: string; delay?: number; ms?: number; track?: string }) {
  const p = useSharedValue(0);
  useEffect(() => { p.set(withDelay(delay, withTiming(value, { duration: ms, easing: Easing.inOut(Easing.cubic) }))); }, [p, value, delay, ms]);
  const r = (size - stroke) / 2; const C = 2 * Math.PI * r;
  const props = useAnimatedProps(() => ({ strokeDashoffset: C * (1 - p.get()) }));
  return <Svg width={size} height={size} style={{ transform: [{ rotate: '-90deg' }] }}>
    <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
    <ACircle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${C} ${C}`} animatedProps={props} />
  </Svg>;
}

function Upright({ v, children }: { v: SharedValue<number>; children: React.ReactNode }) {
  const a = useAnimatedStyle(() => ({ transform: [{ rotate: `${-v.get() * 360}deg` }] }));
  return <Animated.View style={a}>{children}</Animated.View>;
}
/** Icons riding a slow circle around a centre, always kept upright. */
function Orbit({ x, y, r, icons, size, ms = 26000 }: { x: number; y: number; r: number; icons: ImageSourcePropType[]; size: number; ms?: number }) {
  const v = useLoop(ms);
  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${v.get() * 360}deg` }] }));
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: x - r, top: y - r, width: 2 * r, height: 2 * r }, spin]}>
    <Animated.View entering={FadeIn.delay(200).duration(800)} style={[StyleSheet.absoluteFill, { borderRadius: r, borderWidth: 1, borderColor: 'rgba(214,231,247,0.12)' }]} />
    {icons.map((src, k) => {
      const a = (k / icons.length) * Math.PI * 2 - Math.PI / 2;
      return <Animated.View key={k} entering={pop(350 + k * 120)} style={{ position: 'absolute', left: r + Math.cos(a) * r - size / 2, top: r + Math.sin(a) * r - size / 2, width: size, height: size }}>
        <Upright v={v}><Sprite src={src} size={size} /></Upright>
      </Animated.View>;
    })}
  </Animated.View>;
}

/** A small round chip that pops, rests, then hides again: notifications that never stop. */
function Bubble({ x, y, icon, color, badge, delay }: { x: number; y: number; icon: string; color: string; badge?: string; delay: number }) {
  const v = useLoop(2600, delay);
  const a = useAnimatedStyle(() => {
    const t = v.get();
    const k = DECOR_LOOPS ? interpolate(t, [0, 0.08, 0.14, 0.7, 0.8, 1], [0, 1.18, 1, 1, 0, 0], 'clamp') : 1;
    return { opacity: Math.min(1, k * 1.2), transform: [{ scale: k }, { translateY: interpolate(t, [0, 0.8], [6, -10]) }] };
  });
  return <Animated.View pointerEvents="none" style={[st.bubble, { left: x - 28, top: y - 28 }, a]}>
    <Icon name={icon} size={24} color={color} />
    {badge && <View style={st.badge}><T size={9} weight="800" color="#FFFFFF">{badge}</T></View>}
  </Animated.View>;
}

function Sparkle({ x, y, size, delay }: { x: number; y: number; size: number; delay: number }) {
  const v = useLoop(2200, delay);
  const a = useAnimatedStyle(() => {
    const k = DECOR_LOOPS ? Math.sin(v.get() * Math.PI) : 1;
    return { opacity: 0.25 + k * 0.75, transform: [{ scale: 0.6 + k * 0.5 }, { rotate: `${v.get() * 90}deg` }] };
  });
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: x - size / 2, top: y - size / 2 }, a]}><Icon name="sparkles" size={size} color={STORY.gold} /></Animated.View>;
}

/** The alarm clock rings: a quick shake, then a rest. */
function Shake({ children }: { children: React.ReactNode }) {
  const v = useLoop(1700, 400);
  const a = useAnimatedStyle(() => {
    const t = v.get();
    return { transform: [
      { rotate: `${interpolate(t, [0, 0.04, 0.08, 0.12, 0.16, 0.2, 0.24, 0.3, 1], [0, -13, 12, -11, 9, -6, 4, 0, 0])}deg` },
      { translateY: interpolate(t, [0, 0.04, 0.3, 1], [0, -3, 0, 0]) },
    ] };
  });
  return <Animated.View style={a}>{children}</Animated.View>;
}

/** Music notes drifting up from the minaret. */
function Note({ x, y, delay, dx }: { x: number; y: number; delay: number; dx: number }) {
  const v = useLoop(2800, delay);
  const a = useAnimatedStyle(() => {
    const t = v.get();
    return { opacity: DECOR_LOOPS ? interpolate(t, [0, 0.15, 0.8, 1], [0, 1, 0.6, 0]) : 0, transform: [{ translateX: t * dx }, { translateY: -t * 70 }, { rotate: `${t * 20}deg` }] };
  });
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: x - 10, top: y - 10 }, a]}><Icon name="musical-note" size={20} color={STORY.gold} /></Animated.View>;
}

/** A bar that grows to `value` of its track. */
function Bar({ value, color, delay }: { value: number; color: readonly [string, string]; delay: number }) {
  const p = useSharedValue(0);
  useEffect(() => { p.set(withDelay(delay, withTiming(value, { duration: 1100, easing: Easing.inOut(Easing.cubic) }))); }, [p, value, delay]);
  const a = useAnimatedStyle(() => ({ width: `${Math.max(0.02, p.get()) * 100}%` }));
  return <View style={st.track}><Animated.View style={[st.fill, a]}><LinearGradient colors={color} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} /></Animated.View></View>;
}

export function CountUp({ value, from, lang, size, color, delay = 0 }: { value: number; from?: number; lang: Lang; size: number; color: string; delay?: number }) {
  const [shown, setShown] = useState(from ?? value);
  const last = useRef(from ?? value);
  useEffect(() => {
    const start = last.current; let frame = 0; let began = 0;
    const timer = setTimeout(() => {
      began = Date.now();
      const run = () => {
        const p = Math.min(1, (Date.now() - began) / 800); const eased = 1 - Math.pow(1 - p, 3);
        setShown(Math.round(start + (value - start) * eased));
        if (p < 1) frame = requestAnimationFrame(run); else last.current = value;
      };
      frame = requestAnimationFrame(run);
    }, delay);
    return () => { clearTimeout(timer); cancelAnimationFrame(frame); };
  }, [value, delay]);
  return <T size={size} weight="800" color={color} style={{ letterSpacing: -1, textAlign: 'center' }}>{formatNumber(shown, lang)}</T>;
}

/** A feed that scrolls by itself, forever, inside a phone. */
function FeedLoop({ w, h }: { w: number; h: number }) {
  const card = w * 0.92; const gap = 8; const N = FEED.length; const step = card + gap;
  const v = useLoop(N * 1500);
  const a = useAnimatedStyle(() => ({ transform: [{ translateY: -v.get() * step * N }] }));
  return <View style={{ width: w, height: h, overflow: 'hidden', alignItems: 'center' }}>
    <Animated.View style={[{ gap, paddingTop: gap }, a]}>{[...FEED, ...FEED].map((src, k) => <View key={k} style={[st.post, { width: w - 12, height: card }]}>
      <Image source={src} style={[st.fillImage, { width: w - 12, height: card }]} resizeMode="cover" />
      <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.55)']} style={StyleSheet.absoluteFill} />
      <View style={st.postBar} /><View style={[st.postBar, { width: '40%', bottom: 10, opacity: 0.6 }]} />
    </View>)}</Animated.View>
  </View>;
}

const FEED = [IMG.cat, IMG.rain, IMG.heroBirds, IMG.hajj];

/** Made-up short videos for the demo: everyday clips (generated), pictures only. No captions, names or counts on them
 * (the founder asked for picture only), so the phone reads as a reels feed at a glance. */
const REELS: { bg: readonly [string, string]; photo: ImageSourcePropType }[] = [
  // The founder's own photo (a kitten in a peci with a mushaf and prayer beads), in place of the orange cat.
  { bg: ['#EFE6DA', '#C9A77E'], photo: require('../../../assets/images/reels/cat_peci.webp') },
  { bg: ['#1E1E2E', '#3A3A5C'], photo: require('../../../assets/images/reels/night_cat.webp') },
  { bg: ['#F5F1F4', '#E4DCE6'], photo: require('../../../assets/images/reels/sand.webp') },
  { bg: ['#2A1A10', '#5A3418'], photo: require('../../../assets/images/reels/satay.webp') },
  { bg: ['#1B2A3D', '#2C4A6B'], photo: require('../../../assets/images/reels/coffee.webp') },
];
const SWIPE_MS = 1300;

/** One full-screen reel inside the demo phone: the picture whole (the phone has its 9:16 shape) and the side buttons. */
function Reel({ reel, pw, ph, k }: { reel: typeof REELS[number]; pw: number; ph: number; k: number }) {
  return <View style={{ width: pw, height: ph, overflow: 'hidden' }}>
    <LinearGradient colors={reel.bg} style={StyleSheet.absoluteFill} />
    {/* Sized to the screen itself: a bundled image gets its file size (540×960 dp) ahead of the style, and absoluteFill
        only places it, so it drew 2.4× too big from the top-left corner (only the kitchen and an ear showed). */}
    <Image source={reel.photo} resizeMode="cover" style={[st.fillImage, { width: pw, height: ph }]} />
    {/* Light shade only where the counter and the buttons sit, so the picture itself stays clear. */}
    <LinearGradient colors={['rgba(0,0,0,0.3)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.25)']} locations={[0, 0.16, 0.72, 1]} style={StyleSheet.absoluteFill} />
    <View style={[st.reelIcons, { bottom: ph * 0.12 }]}>
      {['heart', 'chatbubble-ellipses', 'paper-plane'].map(name => <Icon key={name} name={name} size={19 * k} color="#FFFFFF" />)}
    </View>
  </View>;
}

/** A phone playing a short demo: reels swiped one after another (with Azam's counter), then Azam's adhan lock. */
export function PhoneDemo({ rect, locked }: { rect: Rect; locked: boolean }) {
  const { t } = useI18n();
  const { px, py, pw, ph } = rect; const k = pw / 196;
  const [count, setCount] = useState(37); const [left, setLeft] = useState(599);
  // The lock screen fades with a shared value instead of an `exiting` animation: Reanimated replays
  // exit animations of a removed scene's children, which left a ghost phone over the next scene.
  const shade = useSharedValue(locked ? 1 : 0);
  useEffect(() => { shade.set(withTiming(locked ? 1 : 0, { duration: locked ? 380 : 300 })); }, [locked, shade]);
  const lockStyle = useAnimatedStyle(() => ({ opacity: shade.get() }));
  // One strip of reels moves up a full screen per swipe; the copy of the first reel at the end makes the loop seamless.
  const pos = useSharedValue(0);
  useEffect(() => {
    if (locked) return;
    const timer = setInterval(() => {
      const next = (Math.round(pos.get()) % REELS.length) + 1;
      if (next === 1) pos.set(0);
      pos.set(withTiming(next, { duration: 420, easing: OUT }));
      setCount(v => v + 1);
    }, SWIPE_MS);
    return () => clearInterval(timer);
  }, [locked, pos]);
  useEffect(() => {
    if (!locked) return;
    const timer = setInterval(() => setLeft(v => Math.max(0, v - 1)), 1000);
    return () => { clearInterval(timer); setLeft(599); };
  }, [locked]);
  const strip = useAnimatedStyle(() => ({ transform: [{ translateY: -(pos.get() % REELS.length) * ph }] }));
  const finger = useAnimatedStyle(() => {
    const f = pos.get() - Math.floor(pos.get());
    return { opacity: interpolate(f, [0, 0.04, 0.8, 1], [0, 0.95, 0.95, 0], 'clamp'), transform: [{ translateY: interpolate(f, [0, 1], [0, -ph * 0.3], 'clamp') }] };
  });
  const pad = (n: number) => String(n).padStart(2, '0');
  const art = pw * 0.56;
  return <>
    <Glow x={px + pw / 2} y={py + ph / 2} r={ph * 0.62} color={locked ? '#F5C86A' : '#FF5E7E'} opacity={0.22} />
    <Animated.View entering={FadeIn.duration(500)} style={[st.bezel, { left: px - 7, top: py - 7, width: pw + 14, height: ph + 14, borderRadius: pw * 0.17 + 7 }]} pointerEvents="none" />
    <View style={[st.phone, { left: px, top: py, width: pw, height: ph, borderRadius: pw * 0.17 }]} pointerEvents="none">
      <Animated.View style={strip}>{[...REELS, REELS[0]].map((reel, i) => <Reel key={i} reel={reel} pw={pw} ph={ph} k={k} />)}</Animated.View>
      <View style={[st.notch, { width: pw * 0.3, left: pw * 0.35 }]} />
      <View style={[st.reelTop, { top: 24 * k, paddingHorizontal: 10 * k }]}>
        <View style={{ width: 15 * k }} />
        <View style={st.counter}>
          <Image source={IMG.logo} style={{ width: 14 * k, height: 14 * k, borderRadius: 4 * k }} />
          <T size={11 * k} weight="800" color={STORY.gold} style={{ fontVariant: ['tabular-nums'] }}>{count}</T>
        </View>
        <Icon name="camera-outline" size={15 * k} color="#FFFFFF" />
      </View>
      <Animated.View style={[st.finger, { left: pw * 0.5 - 15 * k, top: ph * 0.68, width: 30 * k, height: 30 * k, borderRadius: 15 * k }, finger]} />
      <Animated.View style={[StyleSheet.absoluteFill, lockStyle]}>
        <LinearGradient colors={['rgba(4,16,31,0.95)', 'rgba(10,42,71,0.97)']} style={StyleSheet.absoluteFill} />
        <View style={[st.lockRow, { top: ph * 0.07 }]}><View style={st.adhanChip}>
          <Icon name="moon" size={11 * k} color={STORY.gold} />
          <T size={10.5 * k} weight="800" color={STORY.gold}>{`${t('ob.cover.adhan')} · 19.02`}</T>
        </View></View>
        <Animated.View key={locked ? 'on' : 'off'} entering={pop(200, 600)} style={{ position: 'absolute', left: (pw - art) / 2, top: ph * 0.16, width: art, height: art }}>
          <Float amp={4}><Sprite src={ICON3D.mosque} size={art} /></Float>
        </Animated.View>
        <View style={[st.lockText, { top: ph * 0.17 + art + 10 }]}>
          <T size={16 * k} weight="800" color={STORY.ink} style={st.center}>{t('ob.cover.lock')}</T>
          <T size={11 * k} color={STORY.muted} style={st.center}>{t('ob.cover.wudu')}</T>
          <T size={24 * k} weight="800" color={STORY.gold} style={[st.center, { fontVariant: ['tabular-nums'] }]}>{`${pad(Math.floor(left / 60))}:${pad(left % 60)}`}</T>
        </View>
        <View style={[st.lockRow, { bottom: ph * 0.07 }]}><View style={st.donePill}>
          <Icon name="checkmark" size={12 * k} color={STORY.goldInk} />
          <T size={11 * k} weight="800" color={STORY.goldInk}>{t('ob.cover.done')}</T>
        </View></View>
      </Animated.View>
    </View>
  </>;
}

/** Two slow lights drifting behind the whole story (one layer, never re-mounted). */
export function Ambient({ W, H }: { W: number; H: number }) {
  const v = useLoop(18000);
  const a = useAnimatedStyle(() => { const k = v.get() * Math.PI * 2; return { transform: [{ translateX: Math.sin(k) * 30 }, { translateY: Math.cos(k) * 22 }] }; });
  const b = useAnimatedStyle(() => { const k = v.get() * Math.PI * 2; return { transform: [{ translateX: Math.cos(k) * -26 }, { translateY: Math.sin(k) * 30 }] }; });
  return <View style={StyleSheet.absoluteFill} pointerEvents="none">
    <Animated.View style={[StyleSheet.absoluteFill, a]}><Glow x={W * 0.1} y={H * 0.22} r={W * 0.75} color="#2E7BD6" opacity={0.22} /></Animated.View>
    <Animated.View style={[StyleSheet.absoluteFill, b]}><Glow x={W * 0.95} y={H * 0.86} r={W * 0.7} color="#C9962E" opacity={0.14} /></Animated.View>
  </View>;
}

const USAGE = [5, 35, 150, 1825];
const USAGE_UNIT = ['ob.n.day', 'ob.n.week', 'ob.n.month', 'ob.n.year'] as const;
const DAY_ICONS = [ICON3D.quran, ICON3D.adhan, ICON3D.rakaat, ICON3D.streak];

/** The picture for one scene of the story. Remount it (key) per scene so the entrances replay. */
export function SceneArt({ id, step, geo }: { id: string; step: number; geo: Geo }) {
  const { t, lang } = useI18n();
  const { W, cy, area: A, s } = geo; const cx = W / 2;
  switch (id) {
    case 'cover': return <PhoneDemo rect={geo.cover} locked={step === 1} />;
    case 'demo': return <PhoneDemo rect={geo.demo} locked={step === 1} />;
    case 'hello': {
      const L = Math.min(116 * s, A * 0.24); const R = Math.min(W * 0.36, A * 0.36); const icon = Math.min(54 * s, R * 0.4);
      return <>
        <Glow x={cx} y={cy} r={R * 1.35} color="#3B8EEA" opacity={0.3} />
        <Orbit x={cx} y={cy} r={R} size={icon} icons={[ICON3D.mosque, ICON3D.quran, ICON3D.shield, ICON3D.streak, ICON3D.adhan, ICON3D.rakaat]} />
        <At x={cx} y={cy} w={L} entering={pop(120, 650)}><Float amp={5}><View style={st.logoShadow}><Image source={IMG.logoLarge} style={{ width: L, height: L, borderRadius: L * 0.26 }} /></View></Float></At>
      </>;
    }
    case 'help': {
      const S = Math.min(A * 0.74, 320 * s); const ic = 70 * s;
      return <>
        <Glow x={cx} y={cy + A * 0.08} r={S * 0.62} color="#F5C86A" opacity={0.2} />
        <At x={cx} y={cy + A * 0.1} w={S} entering={rise(80)}><Breathe><Sprite src={STORY_ART.wave} size={S} /></Breathe></At>
        <At x={cx - W * 0.31} y={cy - A * 0.24} w={ic} entering={pop(550)}><Float phase={0}><Sprite src={ICON3D.mosque} size={ic} /></Float></At>
        <At x={cx + W * 0.31} y={cy - A * 0.14} w={ic} entering={pop(800)}><Float phase={0.5}><Sprite src={ICON3D.shield} size={ic} /></Float></At>
      </>;
    }
    case 'usage': {
      const ring = Math.min(150 * s, A * 0.34); const ry = cy - A * 0.24; const S = Math.min(A * 0.56, 260 * s);
      const apps = [['logo-instagram', '#E1306C', -0.36, 0.02], ['logo-tiktok', '#EAF3FB', 0.34, -0.02], ['logo-youtube', '#FF4E45', 0.3, 0.2]] as const;
      return <>
        <Glow x={cx} y={ry} r={ring} color={step >= 2 ? STORY.red : STORY.gold} opacity={0.22} />
        <At x={cx} y={ry} w={ring} entering={pop(80)}><Progress size={ring} stroke={10} value={[0.25, 0.5, 0.75, 1][step]} color={step >= 2 ? STORY.red : STORY.gold} ms={900} /></At>
        <At x={cx} y={ry - 8} w={ring} h={60}><CountUp value={USAGE[step]} lang={lang} size={step === 3 ? 34 : 40} color={step >= 2 ? STORY.red : STORY.gold} /></At>
        <Animated.View key={step} entering={FadeIn.duration(300)} style={[st.row, { top: ry + 18 }]} pointerEvents="none"><T size={12} weight="700" color={STORY.muted}>{t(USAGE_UNIT[step])}</T></Animated.View>
        <At x={cx} y={cy + A * 0.22} w={S} entering={rise(150)}><Breathe><Sprite src={STORY_ART.scroll} size={S} /></Breathe></At>
        {apps.map(([name, color, dx, dy], k) => <At key={name} x={cx + W * dx} y={cy + A * dy} w={44} entering={pop(500 + k * 160)}>
          <Float amp={5} phase={k * 0.33}><View style={st.appTile}><Icon name={name} size={22} color={color} /></View></Float></At>)}
      </>;
    }
    case 'days': {
      const cw = Math.min(176 * s, W * 0.46); const ch = cw * 1.04; const y = cy - A * 0.17; const S = Math.min(W * 0.84, 320 * s);
      return <>
        <Glow x={cx} y={y} r={cw} color={STORY.red} opacity={0.18} />
        <At x={cx} y={y} w={cw} h={ch} entering={rise(60)}><View style={[st.page, { opacity: 0.35, transform: [{ rotate: '-7deg' }] }]} /></At>
        <At x={cx} y={y} w={cw} h={ch} entering={rise(140)}><View style={[st.page, { opacity: 0.55, transform: [{ rotate: '5deg' }] }]} /></At>
        <At x={cx} y={y} w={cw} h={ch} entering={pop(240, 650)}>
          <View style={st.page}>
            <LinearGradient colors={['#FF8794', '#E5485A']} style={st.pageHead}><View style={st.pageRing} /><View style={st.pageRing} /></LinearGradient>
            <View style={st.pageBody}>
              <CountUp value={76} from={0} lang={lang} size={Math.round(cw * 0.36)} color="#C8283C" delay={500} />
              <T size={12} weight="800" color="#6B7A8C">{t('ui7.ob.daysUnit')}</T>
            </View>
          </View>
        </At>
        {/* The blanket fades out on the right in the source art: let that edge run off the screen. */}
        <At x={cx + W * 0.16} y={cy + A * 0.25} w={S} entering={rise(380)}><Breathe ms={3600}><Sprite src={STORY_ART.bed} size={S} /></Breathe></At>
      </>;
    }
    case 'salat': {
      const cw = W - 40; const tile = 54;
      const row = (icon: React.ReactNode, label: string, value: string, v: number, color: readonly [string, string], ink: string, delay: number) =>
        <Animated.View entering={FadeInRight.delay(delay).duration(500).easing(OUT)} style={st.cmpRow}>
          {icon}
          <View style={{ flex: 1, gap: 6 }}>
            <View style={st.cmpHead}><T size={13} weight="700" color={STORY.muted}>{label}</T><T size={16} weight="800" color={ink}>{value}</T></View>
            <Bar value={v} color={color} delay={delay + 350} />
          </View>
        </Animated.View>;
      return <>
        <Glow x={cx} y={cy} r={W * 0.6} color="#3B8EEA" opacity={0.16} />
        <At x={cx} y={cy - A * 0.02} w={cw} h={tile * 2 + 74} entering={FadeIn.duration(400)} style={st.cmpCard}>
          {row(<View style={[st.cmpTile, { backgroundColor: 'rgba(255,107,120,0.16)' }]}><Icon name="phone-portrait" size={26} color={STORY.red} /></View>, t('ob.l.phone'), t('ob.l.phoneV'), 1, ['#FF8A94', '#FF4D61'], STORY.red, 150)}
          {row(<View style={[st.cmpTile, { backgroundColor: 'rgba(245,200,106,0.16)' }]}><Sprite src={ICON3D.mosque} size={44} /></View>, t('ob.l.salat'), t('ob.l.salatV'), 50 / 300, ['#FFE3A3', '#F5C86A'], STORY.gold, 650)}
        </At>
      </>;
    }
    case 'adhan': {
      const mx = cx - W * 0.19; const my = cy - A * 0.2; const M = Math.min(150 * s, A * 0.3); const S = Math.min(A * 0.58, 270 * s);
      return <>
        <Glow x={mx} y={my} r={M * 1.3} color="#F5C86A" opacity={0.26} />
        <Pulse x={mx + M * 0.12} y={my - M * 0.05} r={M * 0.95} color="rgba(245,200,106,0.75)" />
        <At x={mx} y={my} w={M} entering={pop(80)}><Sprite src={ICON3D_HERO.adhan} size={M} /></At>
        {[0, 1, 2].map(k => <Note key={k} x={mx + M * 0.35} y={my - M * 0.2} delay={600 + k * 930} dx={30 + k * 14} />)}
        <At x={cx + W * 0.12} y={cy + A * 0.19} w={S} entering={rise(300)}><Breathe><Sprite src={STORY_ART.hscroll} size={S} /></Breathe></At>
      </>;
    }
    case 'late': {
      const R = Math.min(W * 0.3, A * 0.28);
      return <>
        <Glow x={cx} y={cy} r={R * 1.6} color={STORY.red} opacity={0.24} />
        <At x={cx} y={cy} w={R * 2} entering={FadeIn.duration(500)}><Progress size={R * 2} stroke={9} value={0.82} color={STORY.red} delay={500} ms={2600} /></At>
        <At x={cx} y={cy} w={R * 1.35} entering={pop(100)}><Shake><Sprite src={ICON3D_HERO.alarm} size={R * 1.35} /></Shake></At>
      </>;
    }
    case 'alone': {
      const S = Math.min(A * 0.8, 340 * s);
      return <>
        <Glow x={cx} y={cy} r={S * 0.62} color="#4FA3FF" opacity={0.24} />
        <At x={cx} y={cy + A * 0.04} w={S} entering={rise(80)}><Breathe><Sprite src={STORY_ART.duo} size={S} /></Breathe></At>
        <Sparkle x={cx - S * 0.42} y={cy - S * 0.3} size={22} delay={300} />
        <Sparkle x={cx + S * 0.4} y={cy - S * 0.36} size={18} delay={1100} />
        <Sparkle x={cx + S * 0.46} y={cy + S * 0.05} size={14} delay={1700} />
      </>;
    }
    case 'design': {
      const pw = Math.min(W * 0.4, 160 * s, A * 0.36); const ph = Math.min(pw * 2, A * 0.82);
      return <>
        <Glow x={cx} y={cy} r={ph * 0.7} color={STORY.red} opacity={0.2} />
        <At x={cx} y={cy} w={pw + 12} h={ph + 12} entering={rise(60)}>
          <View style={[st.miniPhone, { width: pw + 12, height: ph + 12, borderRadius: pw * 0.18 }]}>
            <View style={{ width: pw, height: ph, borderRadius: pw * 0.15, overflow: 'hidden', backgroundColor: '#0B1220' }}><FeedLoop w={pw} h={ph} /></View>
          </View>
        </At>
        <Bubble x={cx - pw * 0.82} y={cy - ph * 0.3} icon="heart" color="#FF5A6E" badge="99+" delay={300} />
        <Bubble x={cx + pw * 0.84} y={cy - ph * 0.12} icon="chatbubble-ellipses" color="#4FA3FF" badge="12" delay={950} />
        <Bubble x={cx - pw * 0.78} y={cy + ph * 0.18} icon="notifications" color="#F5C86A" badge="8" delay={1600} />
        <Bubble x={cx + pw * 0.8} y={cy + ph * 0.32} icon="play" color="#FF6B78" delay={2200} />
      </>;
    }
    case 'stop': {
      const S = Math.min(150 * s, A * 0.32); const y = cy - A * 0.19; const F = Math.min(A * 0.55, 260 * s);
      return <>
        <Glow x={cx} y={y} r={S * 1.25} color="#F5C86A" opacity={0.3} />
        <Pulse x={cx} y={y} r={S * 0.95} color="rgba(245,200,106,0.7)" count={2} ms={2200} />
        <At x={cx} y={y} w={S} entering={pop(120, 700)}><Float amp={4}><Sprite src={ICON3D_HERO.shield} size={S} /></Float></At>
        <At x={cx} y={cy + A * 0.22} w={F} entering={rise(450)}><Breathe><Sprite src={STORY_ART.putdown} size={F} /></Breathe></At>
      </>;
    }
    case 'mat': {
      const S = Math.min(A * 0.84, 360 * s);
      return <>
        <Glow x={cx} y={cy} r={S * 0.6} color="#5BD69A" opacity={0.2} />
        <At x={cx} y={cy + A * 0.02} w={S} entering={rise(80)}><Breathe ms={3800}><Sprite src={STORY_ART.takbir} size={S} /></Breathe></At>
        <Sparkle x={cx - S * 0.36} y={cy - S * 0.32} size={20} delay={400} />
        <Sparkle x={cx + S * 0.34} y={cy - S * 0.2} size={16} delay={1200} />
      </>;
    }
    case 'month': {
      const D = Math.min(W * 0.66, 270 * s, A * 0.68); const F = 70 * s;
      return <>
        <Glow x={cx} y={cy} r={D * 0.7} color={STORY.green} opacity={0.2} />
        <At x={cx} y={cy} w={D} entering={FadeIn.duration(500)}><Progress size={D} stroke={14} value={1} color={STORY.green} delay={300} ms={1800} /></At>
        <At x={cx} y={cy - 14} w={D} h={70}><CountUp value={150} from={0} lang={lang} size={46} color={STORY.green} delay={300} /></At>
        <Animated.View entering={FadeIn.delay(700)} style={[st.row, { top: cy + 22 }]} pointerEvents="none">
          <T size={13} weight="700" color={STORY.muted}>{`${t('ob.n.prayers')} · ${t('ui7.ob.onTime')}`}</T>
        </Animated.View>
        <At x={cx} y={cy - D / 2} w={F} entering={pop(1200, 600)}><Float amp={4}><Sprite src={ICON3D_HERO.streak} size={F} /></Float></At>
      </>;
    }
    case 'day': {
      const { x, ys } = geo.day; const I = 48;
      return <>
        <View style={[st.dayLine, { left: x - 1.5, top: ys[0], height: ys[3] - ys[0] }]} />
        {ys.map((y, k) => <At key={k} x={x} y={y} w={I + 12} entering={pop(500 + k * 450)}><View style={st.dayIcon}><Sprite src={DAY_ICONS[k]} size={I} /></View></At>)}
      </>;
    }
    case 'end': {
      const { F, y0 } = flameGeo(geo); const side = Math.min(F * 0.95, W * 0.34); const off = Math.min(F * 0.5 + side * 0.42, W / 2 - side * 0.42);
      return <>
        <Glow x={cx} y={y0 + F * 0.55} r={F * 1.1} color="#FF9A3C" opacity={0.32} />
        <At x={cx} y={y0 + F * 0.55} w={F * 1.1} entering={pop(150, 700)}><Float amp={5}><Sprite src={ICON3D_HERO.streak} size={F * 1.1} /></Float></At>
        <At x={cx + F * 0.36} y={y0 + F * 0.98} w={50} entering={pop(900)}><View style={st.dayOne}><T size={24} weight="800" color={STORY.goldInk}>{formatNumber(1, lang)}</T></View></At>
        <At x={cx - off} y={y0 + F * 0.72} w={side} entering={rise(500)}><Breathe><Sprite src={STORY_ART.celebrate} size={side} /></Breathe></At>
        <At x={cx + off} y={y0 + F * 0.72} w={side} entering={rise(650)}><Breathe ms={3300}><Sprite src={STORY_ART.hcelebrate} size={side} /></Breathe></At>
      </>;
    }
    default: return null;
  }
}

const st = StyleSheet.create({
  center: { textAlign: 'center' },
  feet: { transformOrigin: '50% 100%' },
  row: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  logoShadow: { borderRadius: 32, shadowColor: '#4FA3FF', shadowOpacity: 0.5, shadowRadius: 22, shadowOffset: { width: 0, height: 8 }, elevation: 12 },
  appTile: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  page: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderRadius: 22, backgroundColor: '#FFFFFF', overflow: 'hidden', shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 8 },
  pageHead: { height: '26%', flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center' },
  pageRing: { width: 12, height: 12, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.85)' },
  pageBody: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 },
  cmpCard: { borderRadius: 26, padding: 18, gap: 18, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', alignItems: 'stretch', justifyContent: 'center' },
  cmpRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  cmpTile: { width: 54, height: 54, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  cmpHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  track: { height: 12, borderRadius: 6, backgroundColor: 'rgba(214,231,247,0.1)', overflow: 'hidden' },
  fill: { height: 12, borderRadius: 6, overflow: 'hidden' },
  bubble: { position: 'absolute', width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(20,36,58,0.92)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  badge: { position: 'absolute', top: -4, right: -8, minWidth: 22, height: 18, paddingHorizontal: 4, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FF4D61' },
  miniPhone: { padding: 6, backgroundColor: '#111C2B', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.18)' },
  post: { borderRadius: 14, overflow: 'hidden', backgroundColor: '#1B2A3D' },
  postBar: { position: 'absolute', left: 10, bottom: 22, width: '62%', height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.9)' },
  dayLine: { position: 'absolute', width: 3, borderRadius: 2, backgroundColor: 'rgba(245,200,106,0.28)' },
  dayIcon: { width: 60, height: 60, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(20,36,58,0.95)', borderWidth: 1, borderColor: 'rgba(245,200,106,0.35)' },
  dayOne: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', backgroundColor: STORY.gold, borderWidth: 3, borderColor: '#0A2A47' },
  bezel: { position: 'absolute', borderWidth: 3, borderColor: 'rgba(245,200,106,0.55)', backgroundColor: '#0B1626', shadowColor: '#F5C86A', shadowOpacity: 0.25, shadowRadius: 18, shadowOffset: { width: 0, height: 0 }, elevation: 10 },
  phone: { position: 'absolute', overflow: 'hidden', backgroundColor: '#000000' },
  fillImage: { position: 'absolute', top: 0, left: 0 },
  notch: { position: 'absolute', top: 7, height: 14, borderRadius: 7, backgroundColor: '#000000' },
  reelTop: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  counter: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 3, paddingRight: 8, height: 22, borderRadius: 11, backgroundColor: 'rgba(7,27,49,0.85)', borderWidth: 1, borderColor: 'rgba(245,200,106,0.6)' },
  finger: { position: 'absolute', backgroundColor: 'rgba(255,255,255,0.55)', borderWidth: 2, borderColor: 'rgba(255,255,255,0.9)' },
  reelIcons: { position: 'absolute', right: 9, gap: 14, alignItems: 'center' },
  lockRow: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  adhanChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, backgroundColor: 'rgba(245,200,106,0.15)' },
  lockText: { position: 'absolute', left: 8, right: 8, alignItems: 'center', gap: 2 },
  donePill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16, backgroundColor: STORY.gold },
});
