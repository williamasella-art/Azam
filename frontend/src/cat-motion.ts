/**
 * The calm-sounds cat's motion as plain functions of time, so one frame callback poses the whole cat and decides how
 * often it is worth redrawing. The curves are the cat's earlier Reanimated timings (each a withRepeat of a sequence).
 *
 * Why not withRepeat: four endless timings made the app redraw at the screen's full rate (120 a second on the
 * user's phone) for motion that moves less than a pixel a frame. Now the slow parts (breath, tail) are posed about 15
 * times a second and only the ear flick and the blink get 60.
 */

const HOLD = 0, SINE = 1, QUAD = 2, QUAD_OUT = 3;
/** One step of a looping track: [duration ms, from, to, easing]. */
type Step = readonly [number, number, number, number];
type Track = { readonly steps: readonly Step[]; readonly cycle: number };
const track = (...steps: Step[]): Track => ({ steps, cycle: steps.reduce((sum, step) => sum + step[0], 0) });

/** Easing.inOut(Easing.sin), Easing.inOut(Easing.quad) (withTiming's default) and Easing.out(Easing.quad). */
function ease(kind: number, x: number) {
  'worklet';
  if (kind === SINE) return (1 - Math.cos(Math.PI * x)) / 2;
  if (kind === QUAD) return x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) * (1 - x);
  if (kind === QUAD_OUT) return 1 - (1 - x) * (1 - x);
  return 0;
}
function along(path: Track, t: number) {
  'worklet';
  let at = ((t % path.cycle) + path.cycle) % path.cycle;
  for (let i = 0; i < path.steps.length; i++) {
    const [ms, from, to, kind] = path.steps[i];
    if (at < ms) return kind === HOLD ? from : from + (to - from) * ease(kind, at / ms);
    at -= ms;
  }
  return path.steps[path.steps.length - 1][2];
}

// Slow breathing: about 4.9 s a breath asleep, a little quicker awake.
const BREATH_ASLEEP = track([2300, 0, 1, SINE], [2600, 1, 0, SINE]);
const BREATH_AWAKE = track([1900, 0, 1, SINE], [2200, 1, 0, SINE]);
// The tail tip drifts out and back, then rests.
const TAIL = track([2600, 0, 1, SINE], [2800, 1, -0.4, SINE], [1600, -0.4, -0.4, HOLD], [1400, -0.4, 0, SINE]);
// An ear flick every ~8 s: a quick double twitch, like a cat hearing something in its sleep.
const EAR_REST = 6800;
const EAR = track([EAR_REST, 0, 0, HOLD], [130, 0, 1, QUAD_OUT], [220, 1, 0, QUAD], [140, 0, 0, HOLD], [120, 0, 0.7, QUAD], [260, 0.7, 0, QUAD]);
// Awake: a slow "cat kiss" blink every few seconds.
const LIDS_REST = 3600;
const LIDS = track([LIDS_REST, 1, 1, HOLD], [260, 1, 0.06, QUAD], [180, 0.06, 0.06, HOLD], [380, 0.06, 1, QUAD]);

/** Redraw gaps: ~15 a second for breath and tail (well under a pixel a step), ~60 for the flick and the blink. */
export const CALM_GAP_MS = 62;
export const QUICK_GAP_MS = 15;

export type CatPose = { breath: number; tail: number; ear: number; lids: number };

/** Where every moving part is `t` ms after the cat appeared. */
export function catPose(t: number, sleepy: boolean): CatPose {
  'worklet';
  return {
    breath: along(sleepy ? BREATH_ASLEEP : BREATH_AWAKE, t),
    tail: along(TAIL, t),
    ear: along(EAR, t),
    lids: sleepy ? 1 : along(LIDS, t),
  };
}

/**
 * How long the cat may wait before its next redraw: short from just before a flick or a blink until just after it
 * ends, so its first and last poses are drawn on time.
 */
export function catFrameGap(t: number, sleepy: boolean) {
  'worklet';
  const quickIn = (phase: number, rest: number) => phase >= rest - CALM_GAP_MS || phase < 2 * QUICK_GAP_MS;
  const quick = quickIn(t % EAR.cycle, EAR_REST) || (!sleepy && quickIn(t % LIDS.cycle, LIDS_REST));
  return quick ? QUICK_GAP_MS : CALM_GAP_MS;
}
