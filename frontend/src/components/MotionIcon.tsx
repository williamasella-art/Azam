import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation, Easing, interpolate, useAnimatedStyle, useReducedMotion, useSharedValue,
  withDelay, withRepeat, withSequence, withTiming,
} from 'react-native-reanimated';
import { useDecorLoops } from '@/src/lite';
import { Icon } from './ui';

/**
 * Small motion-graphic icons for feature tiles.
 *  - waves: signal rings ripple out (rak'ah counter)
 *  - ring:  a bell rings, then rests (alarm)
 *  - sway:  a crescent rocks gently while a star twinkles (sunnah)
 *  - swing: a compass needle swings and settles (hajj / qibla)
 * One shared value per icon drives everything on the UI thread. Each cycle plays, then rests,
 * so a row of tiles never feels busy. Low-end phones and "reduce motion" play it once only.
 */
export type MotionKind = 'waves' | 'ring' | 'sway' | 'swing';

const PLAY: Record<MotionKind, number> = { waves: 1600, ring: 900, sway: 2600, swing: 1300 };
const REST: Record<MotionKind, number> = { waves: 600, ring: 2600, sway: 0, swing: 2800 };

export function MotionIcon({ kind, name, color, size = 26, delay = 0 }: { kind: MotionKind; name: string; color: string; size?: number; delay?: number }) {
  const p = useSharedValue(0);
  const reduced = useReducedMotion();
  const loops = useDecorLoops();
  useEffect(() => {
    const play = withTiming(1, { duration: PLAY[kind], easing: kind === 'waves' ? Easing.out(Easing.quad) : Easing.inOut(Easing.quad) });
    if (!loops || reduced) { p.set(withDelay(delay, play)); return; }
    p.set(withDelay(delay, withRepeat(withSequence(withTiming(0, { duration: 0 }), play, withTiming(1, { duration: REST[kind] })), -1)));
    return () => cancelAnimation(p);
  }, [kind, delay, reduced, p, loops]);

  const icon = useAnimatedStyle(() => {
    const v = p.get();
    if (kind === 'ring') return { transform: [{ rotate: `${interpolate(v, [0, 0.12, 0.28, 0.44, 0.6, 0.76, 1], [0, -18, 15, -10, 7, -3, 0])}deg` }] };
    if (kind === 'sway') return { transform: [{ rotate: `${interpolate(v, [0, 0.5, 1], [-12, 10, -12])}deg` }] };
    if (kind === 'swing') return { transform: [{ rotate: `${interpolate(v, [0, 0.3, 0.55, 0.78, 1], [0, 45, -22, 9, 0])}deg` }] };
    return { transform: [{ scale: interpolate(v, [0, 0.15, 0.3, 1], [1, 1.12, 1, 1]) }] };
  });
  const ringA = useAnimatedStyle(() => {
    const v = p.get();
    return { opacity: interpolate(v, [0, 0.1, 1], [0, 0.55, 0]), transform: [{ scale: interpolate(v, [0, 1], [0.55, 1.35]) }] };
  });
  const ringB = useAnimatedStyle(() => {
    const v = (p.get() + 0.5) % 1;
    return { opacity: interpolate(v, [0, 0.1, 1], [0, 0.4, 0]), transform: [{ scale: interpolate(v, [0, 1], [0.55, 1.35]) }] };
  });
  const star = useAnimatedStyle(() => ({ opacity: interpolate(p.get(), [0, 0.25, 0.5, 0.75, 1], [0.2, 1, 0.3, 1, 0.2]) }));

  const box = size * 1.9;
  return <View style={{ width: box, height: box, alignItems: 'center', justifyContent: 'center' }} pointerEvents="none">
    {kind === 'waves' && <>
      <Animated.View style={[st.ring, { width: box, height: box, borderRadius: box / 2, borderColor: color }, ringA]} />
      <Animated.View style={[st.ring, { width: box, height: box, borderRadius: box / 2, borderColor: color }, ringB]} />
    </>}
    {kind === 'sway' && <Animated.View style={[st.star, star]}><Icon name="sparkles" size={size * 0.42} color={color} /></Animated.View>}
    <Animated.View style={[icon, kind === 'ring' && { transformOrigin: '50% 12%' }]}><Icon name={name} size={size} color={color} /></Animated.View>
  </View>;
}

const st = StyleSheet.create({
  ring: { position: 'absolute', borderWidth: 2 },
  star: { position: 'absolute', top: 2, right: 2 },
});
