import { useEffect } from 'react';
import { cancelAnimation, Easing, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';

/** Eased (cubic-out) 0→1 progress of `p` between `a` and `b`. */
export function seg(p: number, a: number, b: number) {
  'worklet';
  const x = Math.min(1, Math.max(0, (p - a) / (b - a)));
  return 1 - (1 - x) * (1 - x) * (1 - x);
}

/** Like `seg`, with a small overshoot (back-out) for things that pop into place. */
export function pop(p: number, a: number, b: number) {
  'worklet';
  const y = Math.min(1, Math.max(0, (p - a) / (b - a))) - 1;
  return 1 + 2.70158 * y * y * y + 1.70158 * y * y;
}

type Loop = { ms: number; to?: number; reverse?: boolean; rest?: number };

/**
 * One clock per scene, all on the UI thread: `p` plays 0→1 once each time the scene becomes
 * active, then the optional `loop` runs (0→to, ping-pong or sawtooth). Both stop when the scene
 * is hidden. With reduced motion the final frame shows at once (`p` = 1, `loop` = rest).
 */
export function useSceneClock(active: boolean, duration: number, loop?: Loop) {
  const reduced = useReducedMotion();
  const ms = loop?.ms ?? 0; const to = loop?.to ?? 1; const reverse = loop?.reverse ?? true; const rest = loop?.rest ?? 0;
  const p = useSharedValue(reduced ? 1 : 0);
  const l = useSharedValue(reduced ? rest : 0);
  useEffect(() => {
    cancelAnimation(p); cancelAnimation(l);
    if (reduced) { p.set(1); l.set(rest); return; }
    if (!active) return;
    p.set(withSequence(withTiming(0, { duration: 0 }), withTiming(1, { duration, easing: Easing.linear })));
    if (ms) l.set(withSequence(withTiming(0, { duration: 0 }), withDelay(duration, withRepeat(withTiming(to, { duration: ms, easing: reverse ? Easing.inOut(Easing.sin) : Easing.linear }), -1, reverse))));
  }, [active, reduced, duration, ms, to, reverse, rest, p, l]);
  return { p, loop: l };
}
