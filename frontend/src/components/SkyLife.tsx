import React, { memo, useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useDecorLoops } from '@/src/lite';
import { AppState, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useFrameCallback, useSharedValue, withDelay, withRepeat, withSequence, withTiming, type FrameInfo, type SharedValue } from 'react-native-reanimated';
import { useModal } from '@/src/AppContext';
import { useTheme } from '@/src/theme';
import { Icon } from './ui';

/** A single bird gliding across the sky with a wing flap. */
function Bird({ width, delay, top, duration, size, dark, stillX }: { width: number; delay: number; top: number; duration: number; size: number; dark?: boolean; stillX?: number }) {
  const { colors } = useTheme();
  const x = useSharedValue(stillX ?? -size * 2); const y = useSharedValue(0); const flap = useSharedValue(1);
  const loops = useDecorLoops();
  useEffect(() => {
    // Off (or switched off mid-flight): the bird waits out of sight, or at its still spot.
    if (!loops || stillX !== undefined) { cancelAnimation(x); cancelAnimation(y); cancelAnimation(flap); x.value = stillX ?? -size * 2; y.value = 0; flap.value = 1; return; }
    x.value = withDelay(delay, withRepeat(withTiming(width + size * 2, { duration, easing: Easing.linear }), -1, false));
    y.value = withDelay(delay, withRepeat(withSequence(withTiming(-10, { duration: 1400, easing: Easing.inOut(Easing.sin) }), withTiming(8, { duration: 1400, easing: Easing.inOut(Easing.sin) })), -1, true));
    flap.value = withDelay(delay, withRepeat(withSequence(withTiming(0.35, { duration: 260, easing: Easing.inOut(Easing.quad) }), withTiming(1, { duration: 260, easing: Easing.inOut(Easing.quad) })), -1, true));
  }, [x, y, flap, delay, duration, width, size, stillX, loops]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { translateY: y.value }, { scaleY: flap.value }] }));
  return <Animated.View style={[{ position: 'absolute', top }, style]} pointerEvents="none">
    <Svg width={size} height={size * 0.5} viewBox="0 0 40 20"><Path d="M2 12 Q11 2 20 11 Q29 2 38 12" stroke={dark ? colors.pageTop : colors.white} strokeWidth={3} strokeLinecap="round" fill="none" /></Svg>
  </Animated.View>;
}
/** A softly twinkling star. */
function Star({ left, top, delay, size = 4, still }: { left: number; top: number; delay: number; size?: number; still?: boolean }) {
  const { colors } = useTheme(); const glow = useSharedValue(still ? 0.75 : 0.2);
  const loops = useDecorLoops();
  useEffect(() => {
    if (!loops || still) { cancelAnimation(glow); glow.value = still ? 0.75 : 0.2; return; }
    glow.value = withDelay(delay, withRepeat(withSequence(withTiming(1, { duration: 900 }), withTiming(0.2, { duration: 1300 })), -1, true));
  }, [glow, delay, still, loops]);
  const style = useAnimatedStyle(() => ({ opacity: glow.value, transform: [{ scale: 0.6 + glow.value * 0.6 }] }));
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left, top, width: size, height: size, borderRadius: size / 2, backgroundColor: colors.goldText }, style]} />;
}
/**
 * Living sky layer: birds + stars, laid over hero illustrations. `still` places them once and never
 * animates: a forever-looping layer makes the whole screen redraw every frame, which a scrolling
 * screen (Home) cannot afford.
 */
export function SkyLife({ width, height, birds = 3, stars = 6, still = false }: { width: number; height: number; birds?: number; stars?: number; still?: boolean }) {
  return <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, width, height, overflow: 'hidden' }}>
    {Array.from({ length: stars }, (_, i) => <Star key={`s${i}`} left={((i * 137) % Math.max(1, width - 20)) + 10} top={((i * 71) % Math.max(1, height * 0.45)) + 8} delay={i * 350} size={i % 3 === 0 ? 5 : 3} still={still} />)}
    {Array.from({ length: birds }, (_, i) => <Bird key={`b${i}`} width={width} delay={i * 2600} top={height * (0.14 + i * 0.13)} duration={11000 + i * 2400} size={i === 1 ? 30 : 22}
      stillX={still ? width * (0.18 + i * 0.24) : undefined} />)}
  </View>;
}
/**
 * Birds crossing the home hero now and then. Light on purpose (the user wanted motion back, not the lag):
 * - one frame callback keeps one clock for all three birds, and it redraws 25 times a second, not 120 (a bird moves
 *   ~1.4 dp a step). Every redraw repaints the whole window (~12 ms of RenderThread on the Xiaomi 11T at idle clocks),
 *   so the rate is what costs: 30 a second measured ~350 ms of RenderThread per second;
 * - the three fly as one small flock, then the sky stays empty for ~16 s and nothing is redrawn (about half the time);
 * - it stops while Beranda is not on screen, a sheet is open over it, the app is in the background, or
 *   "Hemat animasi" is on (then the birds stand still, as before).
 */
export const FLOCK_GAP_MS = 40;
const FLOCK_CYCLE_MS = 32000;
const FLOCK = [
  { start: 600, pass: 12500, size: 22, row: 0.14 },
  { start: 1500, pass: 14500, size: 30, row: 0.27 },
  { start: 2700, pass: 13000, size: 22, row: 0.4 },
] as const;
/** ms into its pass, or -1 while the bird is out of sight. */
function flightTime(t: number, i: number) {
  'worklet';
  const bird = FLOCK[i];
  const at = (((t - bird.start) % FLOCK_CYCLE_MS) + FLOCK_CYCLE_MS) % FLOCK_CYCLE_MS;
  return t >= bird.start && at < bird.pass ? at : -1;
}
function flockFlying(t: number) {
  'worklet';
  return flightTime(t, 0) >= 0 || flightTime(t, 1) >= 0 || flightTime(t, 2) >= 0;
}
function FlockBird({ clock, i, width, height }: { clock: SharedValue<number>; i: number; width: number; height: number }) {
  const { colors } = useTheme(); const bird = FLOCK[i];
  // Glides across, bobbing gently (2.8 s) with an unhurried wing beat (0.6 s): the earlier looping curves, as functions of time.
  const style = useAnimatedStyle(() => {
    const at = flightTime(clock.get(), i);
    if (at < 0) return { opacity: 0, transform: [{ translateX: -bird.size * 2 }, { translateY: 0 }, { scaleY: 1 }] };
    return { opacity: 1, transform: [
      { translateX: -bird.size * 2 + (at / bird.pass) * (width + bird.size * 4) },
      { translateY: -1 + 9 * Math.sin((at / 2800) * 2 * Math.PI) },
      { scaleY: 0.675 + 0.325 * Math.cos((at / 600) * 2 * Math.PI) },
    ] };
  });
  return <Animated.View style={[{ position: 'absolute', top: height * bird.row, opacity: 0 }, style]} pointerEvents="none">
    <Svg width={bird.size} height={bird.size * 0.5} viewBox="0 0 40 20"><Path d="M2 12 Q11 2 20 11 Q29 2 38 12" stroke={colors.white} strokeWidth={3} strokeLinecap="round" fill="none" /></Svg>
  </Animated.View>;
}
function useAppActive() {
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setActive(state === 'active'));
    return () => subscription.remove();
  }, []);
  return active;
}
/**
 * The flock rests (birds hold still) while Beranda is scrolled past the hero, or while it is being scrolled.
 * Unseen, the birds still repainted the whole window 25 times a second (~0.3 s of drawing per second on the
 * Xiaomi 11T); during a swipe they doubled to tripled the late frames (measured 2–10% vs ~1%).
 */
export const HOME_SCROLL_REST_MS = 250;
let heroAway = false; let homeScrolling = false; let flockResting = false;
let scrollTimer: ReturnType<typeof setTimeout> | null = null;
const restListeners = new Set<() => void>();
function updateRest() {
  const next = heroAway || homeScrolling;
  if (next !== flockResting) { flockResting = next; restListeners.forEach(listener => listener()); }
}
export function setHeroAway(away: boolean) { heroAway = away; updateRest(); }
/** Called on each Beranda scroll event; the flock flies again once the scroll has been still for HOME_SCROLL_REST_MS. */
export function noteHomeScroll() {
  homeScrolling = true; updateRest();
  if (scrollTimer) clearTimeout(scrollTimer);
  scrollTimer = setTimeout(() => { scrollTimer = null; homeScrolling = false; updateRest(); }, HOME_SCROLL_REST_MS);
}
const subscribeRest = (listener: () => void) => { restListeners.add(listener); return () => { restListeners.delete(listener); }; };
const readRest = () => flockResting;

/** The home hero's birds (see FLOCK_GAP_MS). `onScreen`: Beranda is the tab on screen. */
export const HeroFlock = memo(function HeroFlock({ width, height, onScreen }: { width: number; height: number; onScreen: boolean }) {
  const loops = useDecorLoops(); const sheet = useModal(); const appActive = useAppActive();
  const rest = useSyncExternalStore(subscribeRest, readRest, readRest);
  const run = loops && onScreen && !sheet && appActive && !rest;
  // Flight time counts only while running, so a paused flock carries on where it stopped.
  const clock = useSharedValue(0); const elapsed = useSharedValue(0); const last = useSharedValue(-1); const posed = useSharedValue(-1e9);
  const step = useCallback((frame: FrameInfo) => {
    'worklet';
    if (last.get() < 0) { last.set(frame.timestamp); return; }
    const t = elapsed.get() + Math.min(frame.timestamp - last.get(), 100);
    last.set(frame.timestamp); elapsed.set(t);
    const before = posed.get();
    if (t - before < FLOCK_GAP_MS) return;
    posed.set(t);
    // Empty sky: no redraw at all until the next bird sets off.
    if (flockFlying(t) || flockFlying(before)) clock.set(t);
  }, [clock, elapsed, last, posed]);
  const frame = useFrameCallback(step, false);
  useEffect(() => {
    frame.setActive(run);
    if (!run) last.set(-1);
  }, [frame, run, last]);
  if (!loops) return <SkyLife still width={width} height={height} birds={3} stars={0} />;
  return <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, width, height, overflow: 'hidden' }}>
    {FLOCK.map((_, i) => <FlockBird key={i} clock={clock} i={i} width={width} height={height} />)}
  </View>;
});

/** Flame for streak counters. Still: a looping pulse would redraw the screen every frame. */
export function PulseFlame({ size = 18, color }: { size?: number; color: string }) {
  return <Icon name="flame" size={size} color={color} />;
}
