import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { Image } from 'expo-image';
import * as SplashScreen from 'expo-splash-screen';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withTiming, type SharedValue } from 'react-native-reanimated';
import { markLaunchPart, useLaunchPart } from '@/src/launch-signal';

/**
 * The opening move from the launch screen into the app.
 *
 * Mounted at the root (app/_layout.tsx) above everything, as an exact copy of Android's own launch
 * screen (app.json, expo-splash-screen). The app builds underneath while Android's launch screen stays
 * up, so the phone draws nothing until the first screen is ready with its data and pictures
 * (src/launch-signal.ts). Then Android's launch screen fades into this copy, the icon dips a little and
 * opens up as a window that grows past the screen edges, so the finished screen appears through it in
 * one move. Trailing copies of the icon and of the window edge give the
 * fast part a motion blur.
 */
// Must match app.json: expo-splash-screen backgroundColor, and image (drawn imageWidth = 150 dp wide).
// 150 dp keeps the whole rounded square inside Android's launch-icon mask (a 192 dp circle, a squircle on HyperOS).
// At 200 dp the phone trimmed the icon's sides, so the untrimmed copy below showed a light rim around it during the fade.
export const LAUNCH_BG = '#08223B';
const ICON = 150;
// Corner radius of splash-image.png (its rounded square, 47 at 200), at ICON size.
const ICON_RADIUS = 35;
/**
 * The band's hole sits this far inside the icon's edge. Once the window opens the navy base is gone, so where the
 * hole's soft (antialiased) edge met the icon's soft edge exactly, the light screen behind leaked through as a thin
 * white rim around the logo (seen at 3.60–3.70 s in a launch recording). Overlapping by 1 dp leaves no gap.
 */
const SEAM = 1;
// Android's launch screen cross-fades into this copy (SplashScreen.setOptions in app/_layout.tsx), which
// hides the small difference where some phones trim the icon with their own icon shape.
export const NATIVE_FADE_MS = 220;
/** Time for Android to draw the first frame under its launch screen before the fade is counted. */
const FIRST_DRAW_MS = 150;
/** The longest the curtain waits for the first screen before it opens anyway (first launch, slow network). */
const MAX_WAIT_MS = 3000;
const DIP_MS = 200;
const REVEAL_MS = 460;
const DIP_SCALE = 0.86;
/** Trailing copies for the motion blur: how far behind each one trails (share of the scale) and how strong. */
const TRAILS = [{ lag: 0.05, alpha: 0.5 }, { lag: 0.1, alpha: 0.3 }, { lag: 0.16, alpha: 0.15 }];
const LAUNCH_ICON = require('../../assets/images/gen/launch-icon.webp');
const navy = (alpha: number) => `rgba(8,34,59,${alpha})`;

export function LaunchCurtain() {
  const backdropReady = useLaunchPart('backdrop'); const homeReady = useLaunchPart('home'); const otherScreenReady = useLaunchPart('screen');
  const ready = backdropReady && (homeReady || otherScreenReady);
  const reduceMotion = useReducedMotion();
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [iconShown, setIconShown] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [opening, setOpening] = useState(false);
  const [gone, setGone] = useState(false);
  const started = useRef(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const scale = useSharedValue(1);
  // 0 while still, rising to 1 as the window speeds up: how far the trailing copies fall behind.
  const blur = useSharedValue(0);
  const iconOpacity = useSharedValue(1);
  const baseOpacity = useSharedValue(1);
  const curtainOpacity = useSharedValue(1);

  // The copy is ready to take over: the wait for the first screen starts.
  useEffect(() => {
    if (!iconShown) return;
    const timer = setTimeout(() => setTimedOut(true), MAX_WAIT_MS);
    return () => clearTimeout(timer);
  }, [iconShown]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  // No curtain on the web: nothing to wait for.
  useEffect(() => { if (Platform.OS === 'web') { markLaunchPart('opened'); markLaunchPart('settled'); } }, []);
  useEffect(() => {
    if (started.current || !size || !iconShown || !(ready || timedOut)) return;
    started.current = true;
    // Android's launch screen held the display while the first screen was built (drawing the app and its
    // animations under the curtain meanwhile slowed the build down). It fades into this copy now, and the
    // move starts once that fade is over.
    SplashScreen.hide();
    const delay = FIRST_DRAW_MS + NATIVE_FADE_MS;
    // Touches pass through once it starts to open, the app's status bar style returns as the window grows,
    // and it leaves the tree when done.
    const finish = (openFor: number, windowAt: number) => timers.current.push(setTimeout(() => setOpening(true), delay),
      setTimeout(() => markLaunchPart('opened'), windowAt), setTimeout(() => { setGone(true); markLaunchPart('settled'); }, openFor));
    if (reduceMotion) {
      curtainOpacity.value = withDelay(delay, withTiming(0, { duration: 220 }));
      finish(delay + 260, delay);
      return;
    }
    // Wide enough that the window (its inscribed circle, to be safe) clears the screen corners.
    const cover = (Math.hypot(size.width, size.height) / ICON) * 1.04;
    scale.value = withDelay(delay, withSequence(
      withTiming(DIP_SCALE, { duration: DIP_MS, easing: Easing.inOut(Easing.cubic) }),
      withTiming(cover, { duration: REVEAL_MS, easing: Easing.in(Easing.cubic) }),
    ));
    blur.value = withDelay(delay + DIP_MS, withTiming(1, { duration: REVEAL_MS, easing: Easing.in(Easing.quad) }));
    // The solid layer under the window goes the moment the window starts to grow (the icon still fills it).
    baseOpacity.value = withDelay(delay + DIP_MS, withTiming(0, { duration: 0 }));
    // The icon turns see-through as it flies past, so the screen shows through it.
    iconOpacity.value = withDelay(delay + DIP_MS + REVEAL_MS * 0.3, withTiming(0, { duration: REVEAL_MS * 0.5, easing: Easing.out(Easing.quad) }));
    finish(delay + DIP_MS + REVEAL_MS + 40, delay + DIP_MS);
  }, [size, iconShown, ready, timedOut, reduceMotion, scale, blur, iconOpacity, baseOpacity, curtainOpacity]);

  const curtainStyle = useAnimatedStyle(() => ({ opacity: curtainOpacity.value }));
  const baseStyle = useAnimatedStyle(() => ({ opacity: baseOpacity.value }));

  if (Platform.OS === 'web' || gone) return null;
  // The band around the window covers the whole screen even at the smallest (dipped) size.
  const band = size ? Math.ceil(Math.hypot(size.width, size.height) / 2 / DIP_SCALE - ICON_RADIUS + 8) : 0;
  return <Animated.View testID="launch-curtain" pointerEvents={opening ? 'none' : 'auto'} style={[StyleSheet.absoluteFill, curtainStyle]}
    onLayout={(event: LayoutChangeEvent) => { const { width, height } = event.nativeEvent.layout; setSize({ width, height }); }}>
    <Animated.View style={[StyleSheet.absoluteFill, s.base, baseStyle]} />
    {size && <>
      {/* Trailing edges first (under the sharp one): a soft, smeared rim while the window rushes out. */}
      {TRAILS.map(trail => <Band key={trail.lag} band={band} color={navy(trail.alpha)} lag={trail.lag} scale={scale} blur={blur} />)}
      <Band band={band} color={LAUNCH_BG} lag={0} scale={scale} blur={blur} />
    </>}
    {[...TRAILS].reverse().map(trail => <Icon key={trail.lag} lag={trail.lag} alpha={trail.alpha} scale={scale} blur={blur} opacity={iconOpacity} />)}
    <Icon lag={0} alpha={1} scale={scale} blur={blur} opacity={iconOpacity} onShown={() => setIconShown(true)} />
  </Animated.View>;
}

/** The navy band around the window, a rounded-square hole the shape of the icon, SEAM inside its edge. */
function Band({ band, color, lag, scale, blur }: { band: number; color: string; lag: number; scale: SharedValue<number>; blur: SharedValue<number> }) {
  const size = ICON + band * 2;
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value * (1 - lag * blur.value) }] }));
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, s.center]}>
    <Animated.View style={[{ width: size, height: size, borderRadius: ICON_RADIUS + band + SEAM, borderWidth: band + SEAM, borderColor: color }, style]} />
  </View>;
}

/** The icon; the trailing copies sit a little behind it in the zoom and fade with it. */
function Icon({ lag, alpha, scale, blur, opacity, onShown }: { lag: number; alpha: number; scale: SharedValue<number>; blur: SharedValue<number>; opacity: SharedValue<number>; onShown?: () => void }) {
  const style = useAnimatedStyle(() => ({
    opacity: lag ? opacity.value * alpha * blur.value : opacity.value,
    transform: [{ scale: scale.value * (1 - lag * blur.value) }],
  }));
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, s.center]}>
    <Animated.View style={style}>
      <Image source={LAUNCH_ICON} style={s.icon} cachePolicy="memory" accessibilityIgnoresInvertColors
        onLoad={onShown && (() => requestAnimationFrame(onShown))} onError={onShown} />
    </Animated.View>
  </View>;
}

const s = StyleSheet.create({
  base: { backgroundColor: LAUNCH_BG },
  center: { alignItems: 'center', justifyContent: 'center' },
  icon: { width: ICON, height: ICON },
});
