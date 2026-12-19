import React, { memo, useCallback, useEffect, useId } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';
import Animated, { useAnimatedStyle, useFrameCallback, useSharedValue, type FrameInfo } from 'react-native-reanimated';
import { useDecorLoops } from '@/src/lite';
import { catFrameGap, catPose } from '@/src/cat-motion';
import { useTheme } from '@/src/theme';
import { useI18n } from '@/src/i18n';

/**
 * A cream tabby curled up on a navy, gold-piped cushion, drawn with soft gradients so it sits with the
 * app's 3D icon set. Motion is slow and small: the back rises with each breath, the tail tip sways,
 * one ear flicks now and then and (awake only) the eyes do a slow cat blink. No squash or bounce.
 * Low-end phones (DECOR_LOOPS off) get the same pose, still.
 */

// The art is drawn in a 100×100 box; OY lifts it so cushion + cat sit centred in their tile.
const OY = 12;
// Fixed art colours like the 3D icons; the night set is a little dimmer so the cream fur never glares.
const ART = {
  light: {
    furHi: '#FFFBF3', fur: '#F3E7D4', furLo: '#D9C4A3', stripe: '#D3A86C', tip: '#D9AF76', earIn: '#F1B0A1', nose: '#E3887E',
    line: '#7A5D4A', blush: '#F3A08F', whisker: '#A68F72', eye: '#EBB943', eyeLo: '#C48A1D', pupil: '#2A211C',
    cushHi: '#6384BA', cush: '#3F5D93', cushLo: '#2C4675', side: '#2B4371', sideLo: '#1D3055', piping: '#E4BF68', pipingHi: '#F8E2A0',
    shadow: '#0F2A44', shadowA: 0.24, aoA: 0.38, gloss: 0.6, cushGloss: 0.12,
  },
  dark: {
    furHi: '#EFE7DA', fur: '#DFD2BD', furLo: '#B39F80', stripe: '#BC955F', tip: '#C29A66', earIn: '#D99A8D', nose: '#CF7E75',
    line: '#5E4838', blush: '#D98E80', whisker: '#9C8769', eye: '#D7AA45', eyeLo: '#AE7C1E', pupil: '#221B17',
    cushHi: '#5A7AAE', cush: '#3A578B', cushLo: '#29416D', side: '#263D68', sideLo: '#1A2B4C', piping: '#CFAE62', pipingHi: '#E6CF92',
    shadow: '#03070D', shadowA: 0.42, aoA: 0.45, gloss: 0.3, cushGloss: 0.07,
  },
};
type Art = typeof ART.light;

// Joints, in art units from the centre of their layer: the tail tip's layer is frame(38, 70, 20, 17) and bends at
// (54, 81.2); the ear's is frame(14, 37, 14, 18) and turns at (21.5, 50.5).
const TAIL_JOINT = { x: 54 - (38 + 20 / 2), y: 81.2 - (70 + 17 / 2) };
const EAR_JOINT = { x: 21.5 - (14 + 14 / 2), y: 50.5 - (37 + 18 / 2) };

/** A cut-out of the art box at (x, y) in art units, placed where it sits in the full picture. */
const frame = (u: number, x: number, y: number, w: number, h: number) =>
  ({ position: 'absolute' as const, left: x * u, top: (y - OY) * u, width: w * u, height: h * u });

function FurDefs({ id, a }: { id: string; a: Art }) {
  return <Defs>
    {/* Light from the top left, like the 3D icons. */}
    <RadialGradient id={`${id}fur`} cx="0.36" cy="0.26" r="0.82" fx="0.32" fy="0.2">
      <Stop offset="0" stopColor={a.furHi} /><Stop offset="0.55" stopColor={a.fur} /><Stop offset="1" stopColor={a.furLo} />
    </RadialGradient>
    <LinearGradient id={`${id}tail`} x1="0" y1="0" x2="0" y2="1">
      <Stop offset="0" stopColor={a.furHi} /><Stop offset="1" stopColor={a.furLo} />
    </LinearGradient>
  </Defs>;
}

/** Memoized: the mixer re-renders on every volume step, and the cat needs none of them. */
export const AnimatedCat = memo(function AnimatedCat({ size = 120, sleepy = false }: { size?: number; sleepy?: boolean }) {
  const { scheme } = useTheme(); const { t } = useI18n();
  const a = ART[scheme === 'dark' ? 'dark' : 'light'];
  const id = `cat${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const u = size / 100;
  const breath = useSharedValue(0); const tail = useSharedValue(0); const ear = useSharedValue(0); const lids = useSharedValue(1);
  // When the cat appeared and when it was last posed (frame timestamps, ms).
  const born = useSharedValue(-1); const posed = useSharedValue(-1e9);

  // One frame callback poses every part from the time (src/cat-motion.ts) and redraws only as often as the motion
  // needs: about 15 a second while it breathes, 60 during an ear flick or a blink. Timed from when the cat appeared,
  // so waking it (sleepy changes, which registers a new callback) carries on mid-breath.
  const step = useCallback((frame: FrameInfo) => {
    'worklet';
    if (born.get() < 0) born.set(frame.timestamp);
    const time = frame.timestamp - born.get();
    if (time - posed.get() < catFrameGap(time, sleepy)) return;
    posed.set(time);
    const pose = catPose(time, sleepy);
    if (breath.get() !== pose.breath) breath.set(pose.breath);
    if (tail.get() !== pose.tail) tail.set(pose.tail);
    if (ear.get() !== pose.ear) ear.set(pose.ear);
    if (lids.get() !== pose.lids) lids.set(pose.lids);
  }, [born, posed, breath, tail, ear, lids, sleepy]);
  const loops = useDecorLoops();
  useFrameCallback(step, loops);
  // "Hemat animasi" switched on mid-motion: settle into the resting pose instead of freezing mid-blink.
  useEffect(() => {
    if (loops) return;
    const pose = catPose(0, sleepy);
    breath.set(pose.breath); tail.set(pose.tail); ear.set(pose.ear); lids.set(pose.lids);
  }, [loops, sleepy, breath, tail, ear, lids]);

  // The back swells from where the body rests on the cushion; the head rides up a touch with it.
  const bodyStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: 1 + breath.value * 0.008 }, { scaleY: 1 + breath.value * 0.032 }] }));
  const headStyle = useAnimatedStyle(() => ({ transform: [{ translateY: -breath.value * 0.6 * u }] }));
  // The tail tip and the ear turn about their joint by shifting to it, turning and shifting back (the joint is given in
  // art units from the centre of its layer). Not transformOrigin: on Android, while Reanimated drives the turn, a layer
  // with a transformOrigin vanished for as long as it was turned, so the ear went missing on every flick.
  const tailStyle = useAnimatedStyle(() => ({ transform: [{ translateX: TAIL_JOINT.x * u }, { translateY: TAIL_JOINT.y * u }, { rotate: `${tail.value * 9}deg` }, { translateX: -TAIL_JOINT.x * u }, { translateY: -TAIL_JOINT.y * u }] }));
  const earStyle = useAnimatedStyle(() => ({ transform: [{ translateX: EAR_JOINT.x * u }, { translateY: EAR_JOINT.y * u }, { rotate: `${-ear.value * 16}deg` }, { translateX: -EAR_JOINT.x * u }, { translateY: -EAR_JOINT.y * u }] }));
  const eyesStyle = useAnimatedStyle(() => ({ transform: [{ scaleY: lids.value }] }));

  const full = { position: 'absolute' as const, left: 0, top: 0, width: size, height: size };
  const box = `0 ${OY} 100 100`;
  return <View style={{ width: size, height: size }} accessibilityLabel={t('ui2.cat.label')} accessible>
    {/* Cushion, its shadow and the tail that wraps round the front. */}
    <Svg width={size} height={size} viewBox={box} style={full}>
      <FurDefs id={id} a={a} />
      <Defs>
        <RadialGradient id={`${id}floor`} cx="0.5" cy="0.5" r="0.5"><Stop offset="0" stopColor={a.shadow} stopOpacity={a.shadowA} /><Stop offset="1" stopColor={a.shadow} stopOpacity={0} /></RadialGradient>
        <RadialGradient id={`${id}ao`} cx="0.5" cy="0.5" r="0.5"><Stop offset="0" stopColor={a.shadow} stopOpacity={a.aoA} /><Stop offset="1" stopColor={a.shadow} stopOpacity={0} /></RadialGradient>
        <RadialGradient id={`${id}top`} cx="0.4" cy="0.3" r="0.78" fx="0.34" fy="0.22"><Stop offset="0" stopColor={a.cushHi} /><Stop offset="0.6" stopColor={a.cush} /><Stop offset="1" stopColor={a.cushLo} /></RadialGradient>
        <LinearGradient id={`${id}side`} x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={a.side} /><Stop offset="1" stopColor={a.sideLo} /></LinearGradient>
      </Defs>
      <Ellipse cx="50" cy="91.5" rx="42" ry="5" fill={`url(#${id}floor)`} />
      <Path d="M9 73 C9 83 27 91 50 91 C73 91 91 83 91 73 Z" fill={`url(#${id}side)`} />
      <Path d="M10.6 77.8 C13.5 85 30 89.4 50 89.4 C70 89.4 86.5 85 89.4 77.8" stroke={a.piping} strokeWidth={0.9} strokeOpacity={0.6} fill="none" />
      <Ellipse cx="50" cy="73" rx="41" ry="12.5" fill={`url(#${id}top)`} stroke={a.piping} strokeWidth={1.6} />
      <Path d="M13.6 69.2 C20 63.8 33 61 46 60.6" stroke={a.pipingHi} strokeWidth={0.7} strokeLinecap="round" fill="none" />
      <Ellipse cx="30" cy="70.5" rx="13" ry="3.2" fill="#FFFFFF" opacity={a.cushGloss} />
      <Ellipse cx="57" cy="77" rx="33" ry="6" fill={`url(#${id}ao)`} />
      <Path d="M83 69 C89.5 76 83 81.8 70 82.2 C63 82.4 58.5 82 54 81.2" stroke={`url(#${id}tail)`} strokeWidth={6.6} strokeLinecap="round" fill="none" />
      <Path d="M70.8 79.3 Q70.3 82.2 70.8 85 M62.8 79.2 Q62.3 82 62.8 84.9 M80.4 77.6 Q81.8 80.2 82.6 82" stroke={a.stripe} strokeWidth={1.6} strokeLinecap="round" strokeOpacity={0.55} fill="none" />
    </Svg>
    {/* Body: breathes from where it rests on the cushion. */}
    <Animated.View style={[full, { transformOrigin: `56% ${77 - OY}%` }, bodyStyle]}>
      <Svg width={size} height={size} viewBox={box}>
        <FurDefs id={id} a={a} />
        <Path d="M26 66 C26 53 40 43 58 43 C74 43 87 51 87 63 C87 72 80 77 66 77 L36 77 C30 77 26 72 26 66 Z" fill={`url(#${id}fur)`} />
        <Ellipse cx="74" cy="64.5" rx="12.5" ry="10.5" fill={`url(#${id}fur)`} stroke={a.furLo} strokeWidth={0.6} strokeOpacity={0.55} />
        <Path d="M47 44.6 Q49.6 48 48.2 52.2 M56 43.4 Q58.6 47 57.6 51.6 M65 44.2 Q67.2 47.6 66.6 52 M73.4 55.6 Q76.6 57.8 78.2 61.4 M79.4 56.4 Q82.4 58.6 83.6 62.2" stroke={a.stripe} strokeWidth={2.2} strokeLinecap="round" strokeOpacity={0.5} fill="none" />
        <Ellipse cx="53" cy="47.4" rx="9.5" ry="2.5" fill="#FFFFFF" opacity={a.gloss} transform="rotate(-7 53 47.4)" />
        <Ellipse cx="56" cy="76" rx="27" ry="1.8" fill={a.furLo} opacity={0.35} />
      </Svg>
    </Animated.View>
    {/* Front paws, tucked under the chin. */}
    <Svg width={size} height={size} viewBox={box} style={full}>
      <FurDefs id={id} a={a} />
      <Ellipse cx="27" cy="72.4" rx="4.7" ry="3.1" fill={`url(#${id}fur)`} stroke={a.furLo} strokeWidth={0.5} strokeOpacity={0.7} />
      <Ellipse cx="37.4" cy="73" rx="4.7" ry="3.1" fill={`url(#${id}fur)`} stroke={a.furLo} strokeWidth={0.5} strokeOpacity={0.7} />
      <Path d="M25.7 73.4 L25.9 75.2 M28.3 73.4 L28.1 75.2 M36.1 74 L36.3 75.8 M38.7 74 L38.5 75.8" stroke={a.furLo} strokeWidth={0.5} strokeLinecap="round" />
    </Svg>
    {/* Tail tip: sways round the joint at its base. */}
    <Animated.View testID="cat-tail-tip" style={[frame(u, 38, 70, 20, 17), tailStyle]}>
      <Svg width={20 * u} height={17 * u} viewBox="38 70 20 17">
        <FurDefs id={id} a={a} />
        <Path d="M54 81.2 C49.5 80.4 45.6 79 45.2 76" stroke={`url(#${id}tail)`} strokeWidth={6.4} strokeLinecap="round" fill="none" />
        <Path d="M46.8 78.8 C45.7 78 45.2 77 45.2 76" stroke={a.tip} strokeWidth={6.4} strokeLinecap="round" fill="none" />
        <Circle cx="44.6" cy="75.4" r="1.1" fill="#FFFFFF" opacity={a.gloss * 0.6} />
      </Svg>
    </Animated.View>
    {/* Head: resting on the paws, rises a little with each breath. */}
    <Animated.View style={[full, headStyle]}>
      <Animated.View testID="cat-ear" style={[frame(u, 14, 37, 14, 18), earStyle]}>
        <Svg width={14 * u} height={18 * u} viewBox="14 37 14 18">
          <FurDefs id={id} a={a} />
          <Path d="M18.6 54 Q16 46 17.4 40.6 Q18 38.8 19.6 39.9 Q24 43 26.2 47.6 Z" fill={`url(#${id}fur)`} stroke={a.furLo} strokeWidth={0.5} strokeOpacity={0.6} />
          <Path d="M20.2 50.6 Q18.8 46 19.4 42.6 Q22.6 45 24 48.4 Z" fill={a.earIn} />
        </Svg>
      </Animated.View>
      <Svg width={size} height={size} viewBox={box} style={full}>
        <FurDefs id={id} a={a} />
        <Path d="M38 47.6 Q40 43 44.6 39.9 Q46.2 38.8 46.6 40.6 Q48 46 45.4 54 Z" fill={`url(#${id}fur)`} stroke={a.furLo} strokeWidth={0.5} strokeOpacity={0.6} />
        <Path d="M40 48.4 Q41.4 45 44.6 42.6 Q45.2 46 43.8 50.6 Z" fill={a.earIn} />
        <Ellipse cx="32" cy="58" rx="14.6" ry="12.8" fill={`url(#${id}fur)`} />
        <Path d="M29.6 46.4 L30.2 49.4 M32 45.8 L32 49 M34.4 46.4 L33.8 49.4" stroke={a.stripe} strokeWidth={1.1} strokeLinecap="round" strokeOpacity={0.6} />
        <Ellipse cx="26.5" cy="50.6" rx="4.6" ry="1.8" fill="#FFFFFF" opacity={a.gloss} transform="rotate(-24 26.5 50.6)" />
        <Ellipse cx="23.4" cy="62.2" rx="2.6" ry="1.5" fill={a.blush} opacity={0.35} />
        <Ellipse cx="40.6" cy="62.2" rx="2.6" ry="1.5" fill={a.blush} opacity={0.35} />
        <Ellipse cx="30.2" cy="63.6" rx="2.6" ry="2" fill={a.furHi} />
        <Ellipse cx="33.8" cy="63.6" rx="2.6" ry="2" fill={a.furHi} />
        <Path d="M30.6 60.8 Q32 60.2 33.4 60.8 Q33 62.2 32 62.6 Q31 62.2 30.6 60.8 Z" fill={a.nose} />
        <Path d="M32 62.6 L32 63.4 M30.4 63.6 Q31.2 64.4 32 63.4 Q32.8 64.4 33.6 63.6" stroke={a.line} strokeWidth={0.55} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        <Path d="M27.4 63 L18 61.8 M27.4 64.4 L18.6 66.2 M36.6 63 L46 61.8 M36.6 64.4 L45.4 66.2" stroke={a.whisker} strokeWidth={0.45} strokeLinecap="round" strokeOpacity={0.75} />
        {sleepy && <Path d="M23.9 57.2 Q26.3 59.6 28.7 57.2 M35.3 57.2 Q37.7 59.6 40.1 57.2" stroke={a.line} strokeWidth={1.1} strokeLinecap="round" fill="none" />}
      </Svg>
      {!sleepy && <Animated.View style={[frame(u, 22, 53.6, 20, 7.4), eyesStyle]}>
        <Svg width={20 * u} height={7.4 * u} viewBox="22 53.6 20 7.4">
          <Defs>
            <RadialGradient id={`${id}eye`} cx="0.5" cy="0.62" r="0.6"><Stop offset="0" stopColor={a.eye} /><Stop offset="1" stopColor={a.eyeLo} /></RadialGradient>
          </Defs>
          {[26.3, 37.7].map(x => <React.Fragment key={x}>
            <Ellipse cx={x} cy="57.3" rx="2.5" ry="2.8" fill={`url(#${id}eye)`} stroke={a.line} strokeWidth={0.5} />
            <Ellipse cx={x} cy="57.4" rx="0.85" ry="2.1" fill={a.pupil} />
            <Circle cx={x - 0.8} cy="56.3" r="0.7" fill="#FFFFFF" opacity={0.9} />
          </React.Fragment>)}
        </Svg>
      </Animated.View>}
    </Animated.View>
  </View>;
});
