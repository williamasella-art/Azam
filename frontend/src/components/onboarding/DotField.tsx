import React, { memo, useEffect, useMemo } from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import Animated, { useAnimatedProps, useFrameCallback, useReducedMotion, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnUI } from 'react-native-worklets';
import { LOW_END } from '@/src/lite';
import { GROUPS, toPayload, type Layout, type Payload } from './dots';

const APath = Animated.createAnimatedComponent(Path);
type State = Payload & { fx: number[]; fy: number[]; t0: number; still: boolean };
const EMPTY = GROUPS.map(() => 'M-9 -9');
/** Particles per scene. Weak phones draw the same field at 30 fps instead of 60. */
export const DOT_COUNT = 440;
const MIN_FRAME_MS = LOW_END ? 30 : 0;

/** Where particle i is at time t: a curved, staggered flight from its last place, then idle motion. */
function place(s: State, i: number, t: number, out: number[]) {
  'worklet';
  const e0 = (t - s.t0 - s.d[i]) / s.dur;
  const e = e0 <= 0 ? 0 : e0 >= 1 ? 1 : e0;
  const q = e < 0.5 ? 4 * e * e * e : 1 - Math.pow(-2 * e + 2, 3) / 2;
  const fx = s.fx[i]; const fy = s.fy[i]; const tx = s.tx[i]; const ty = s.ty[i];
  let x = fx + (tx - fx) * q; let y = fy + (ty - fy) * q;
  const dx = tx - fx; const dy = ty - fy; const len = Math.sqrt(dx * dx + dy * dy);
  if (len > 1) {
    const bend = Math.sin(Math.PI * q) * s.k[i] * Math.min(1, len / 220);
    x += (-dy / len) * bend; y += (dx / len) * bend;
  }
  let visible = 1;
  if (!s.still) {
    const time = t * 0.001; const rel = (t - s.t0) * 0.001; const m = s.m[i];
    if (m === 1 || m === 3) {
      const rx = x - s.cx; const ry = y - s.cy;
      let a = s.spin * rel;
      if (m === 3) a *= 2.4 - Math.min(2, Math.sqrt(rx * rx + ry * ry) / 60);
      const c = Math.cos(a); const sn = Math.sin(a);
      x = s.cx + rx * c - ry * sn; y = s.cy + rx * sn + ry * c;
    } else if (m === 2) {
      const rx = x - s.cx; const ry = y - s.cy; const r0 = Math.sqrt(rx * rx + ry * ry) || 1;
      const grow = (rel * s.speed) % s.span;
      const f = 1 + (q * grow) / r0;
      x = s.cx + rx * f; y = s.cy + ry * f;
      if (grow > s.span * 0.88) visible = 0;
    } else if (m === 4) {
      x += Math.sin(time * 0.25 + i) * 4 * q; y += Math.cos(time * 0.2 + i * 0.7) * 4 * q;
      if (Math.sin(time * 0.9 + i * 1.7) > 0.93) visible = 0;
    } else {
      x += Math.sin(time * 1.3 + i) * 0.7 * q; y += Math.cos(time * 1.1 + i * 1.7) * 0.7 * q;
    }
  }
  out[0] = x; out[1] = y; out[2] = visible;
}

const GroupPath = memo(function GroupPath({ k, paths }: { k: number; paths: SharedValue<string[]> }) {
  const props = useAnimatedProps(() => ({ d: paths.value[k] || 'M-9 -9' }));
  const g = GROUPS[k];
  return <APath animatedProps={props} stroke={g.color} strokeWidth={g.width} strokeLinecap="round" fill="none" />;
});

/**
 * A full-screen field of dots that flies from one layout to the next (the onboarding's motion
 * graphics). Drawn with react-native-svg, animated on the UI thread; touches pass through.
 */
export function DotField({ layout, width, height, active = true }: { layout: Layout; width: number; height: number; active?: boolean }) {
  const reduced = useReducedMotion();
  const state = useSharedValue<State | null>(null);
  const paths = useSharedValue<string[]>(EMPTY);
  const clock = useSharedValue(0);
  const last = useSharedValue(0);
  const payload = useMemo(() => toPayload(layout, DOT_COUNT, width, height), [layout, width, height]);

  const frame = useFrameCallback(info => {
    'worklet';
    const t = info.timestamp; clock.value = t;
    const s = state.value;
    if (!s) return;
    if (s.t0 < 0) s.t0 = t;
    if (t - last.value < MIN_FRAME_MS) return;
    last.value = t;
    const out = ['', '', '', '', '', '', '', ''];
    const tmp = [0, 0, 0];
    const rel = t - s.t0;
    for (let i = 0; i < s.n; i += 1) {
      const g = s.at[i] >= 0 && rel >= s.at[i] ? s.g2[i] : s.g[i];
      if (g < 0) continue;
      place(s, i, t, tmp);
      if (!tmp[2]) continue;
      out[g] += 'M' + Math.round(tmp[0] * 10) / 10 + ' ' + Math.round(tmp[1] * 10) / 10 + 'h0';
    }
    for (let g = 0; g < out.length; g += 1) if (!out[g]) out[g] = 'M-9 -9';
    paths.value = out;
  }, false);

  useEffect(() => { frame.setActive(active); return () => frame.setActive(false); }, [active, frame]);

  useEffect(() => {
    scheduleOnUI((p: Payload, still: boolean) => {
      'worklet';
      const s = state.value; const t = clock.value;
      const fx: number[] = []; const fy: number[] = []; const tmp = [0, 0, 0];
      for (let i = 0; i < p.n; i += 1) {
        if (s && i < s.n && t > 0) { place(s, i, t, tmp); fx.push(tmp[0]); fy.push(tmp[1]); }
        else { fx.push(p.cx + (p.tx[i] - p.cx) * 0.15); fy.push(p.cy + (p.ty[i] - p.cy) * 0.15); }
      }
      state.value = { ...p, dur: still ? 1 : p.dur, fx, fy, t0: t > 0 ? t : -1, still };
    }, payload, reduced);
  }, [payload, reduced, state, clock]);

  return <Svg width={width} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
    {GROUPS.map((_, k) => <GroupPath key={k} k={k} paths={paths} />)}
  </Svg>;
}
