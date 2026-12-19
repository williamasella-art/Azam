/**
 * Rak'ah counter from the ambient light sensor (next to the front camera).
 *
 * The phone lies screen-up on the prayer mat under where the chest is in sujud, between the hands
 * and the knees: nobody prostrates on it. In sujud the body shades the sensor, so illuminance
 * drops well below the standing baseline. Two sujud make one rak'ah.
 * No camera is opened and no image exists: the sensor only reports a lux number.
 *
 * Android reports light "on change": a steady reading sends no events. Callers must feed the
 * latest lux on a fixed timer (see RAKAAT_TICK_MS), or a still, shaded sensor never confirms.
 */
export const RAKAAT_TICK_MS = 120;
/**
 * Seconds to put the phone down before anything is read. Hands shade the sensor, and in touch mode
 * the fingers carrying the phone to the mat would otherwise be counted as the first sujud.
 */
export const RAKAAT_PLACE_SECONDS = 5;
export const RAKAAT_TARGET: Record<string, number> = { Subuh: 2, Zuhur: 4, Asar: 4, Magrib: 3, Isya: 4 };

/**
 * How counted sujud turn into rak'ah, shared by both modes. A rak'ah is two sujud with a short
 * sitting between them, so sujud are paired by time and not by the running total: one stray or
 * missed sujud then costs at most its own rak'ah instead of shifting every later one.
 */
export type RakaatTally = {
  sujud: number;            // every sujud counted
  rakaat: number;           // completed pairs
  openAt: number | null;    // start of a first sujud still waiting for its second
  unpaired: number;         // first sujud whose second never came
  rest: Rested | null;      // the count as it stood before the latest sujud that came after a long pause
};

/** A point to fall back to: `at` is when the sujud after the pause began, the rest is the count before it. */
type Rested = { at: number; sujud: number; rakaat: number; openAt: number | null; unpaired: number };

export const PAIR_TUNING = {
  pairMs: 20_000,           // the second sujud starts within this long after the first one ended
  restMs: 10_000,           // longer than any sitting between two sujud: "sujud" that come after such a pause...
  leaveMs: 10_000,          // ...are the hand picking the phone up when the last of them ended this close before Done...
  fumbleMs: 20_000,         // ...and the first began no longer ago than picking a phone up takes
} as const;

function pairSujud(tally: RakaatTally, startAt: number, lastEndAt: number | null, p = PAIR_TUNING) {
  // A sujud after a long pause, and any that follow it closely, may turn out to be the hand
  // picking the phone up (see rakaatSummary): keep the count from before it.
  const rest = lastEndAt != null && startAt - lastEndAt > p.restMs
    ? { at: startAt, sujud: tally.sujud, rakaat: tally.rakaat, openAt: tally.openAt, unpaired: tally.unpaired } : tally.rest;
  const together = tally.openAt != null && lastEndAt != null && startAt - lastEndAt <= p.pairMs;
  if (together) return { rakaat: tally.rakaat + 1, openAt: null, unpaired: tally.unpaired, rest };
  // Nothing to pair with, or the sitting was far too long: this one opens a new rak'ah.
  return { rakaat: tally.rakaat, openAt: startAt, unpaired: tally.unpaired + (tally.openAt != null ? 1 : 0), rest };
}

export type RakaatState = RakaatTally & {
  smooth: number | null;
  baseline: number | null;
  threshold: number | null;
  dark: boolean;
  candidateSince: number | null;
  darkSince: number | null;
  samples: number[];
  startedAt: number | null;
  lastEndAt: number | null; // when the latest counted sujud ended
  nearSince: number | null; // since when the proximity sensor has said "near"
  nearWorks: boolean;       // the proximity sensor has really gone from far to near
  inner: RakaatState | null; // a second detector inside a shade, in case that shade is the room (see feedRakaat)
  riseSince: number | null; // inner detector only: since when the light has been well above what it learned
  shadeFrom: number | null; // the room light against which this detector last saw the light go down for a sujud
  low: number | null;       // the darkest reading of the shade in progress
  lastDeep: number | null;  // how dark the latest counted shade got, as a share of the room's light
  pairDeep: number | null;  // that share for the shade it completed a rak'ah with
  bow: number | null;       // that share for a bow (ruku') that was first taken for a sujud
};

export const RAKAAT_TUNING = {
  alpha: 0.35,            // smoothing for sensor noise and flicker
  calibrateMs: 2500,      // standing still to learn the room's light
  darkRatio: 0.5,         // shaded = below half of the baseline...
  lowRatio: 0.25,         // ...or lower in a room where bowing shades the phone too, but never under a quarter: darker is sujud...
  bowRatio: 1.5,          // (a bow, ruku', lets at least half as much light again through as a sujud)
  minDelta: 4,            // ...and at least this many lux darker (dim rooms)
  release: 0.4,           // ...and it stays shaded until 40% of the way back up (no flicker at the edge)
  enterMs: 500,           // must stay shaded this long to count as sujud
  exitMs: 350,            // must stay bright this long to end it
  minSujudMs: 900,        // shorter shade = a hand or a shadow passing
  maxSujudMs: 45_000,     // longer = the phone was covered, or the room itself got darker
  mergeMs: 900,           // a shade back this soon after a counted one is the same sujud
  adapt: 0.01,            // per-sample drift of the baseline while standing (lamps, clouds)
  settle: 0.25,           // a reading within 25% of its own average has stopped moving
} as const;

export function initialRakaat(): RakaatState {
  return { smooth: null, baseline: null, threshold: null, dark: false, candidateSince: null, darkSince: null, samples: [], startedAt: null,
    lastEndAt: null, nearSince: null, nearWorks: false, inner: null, riseSince: null, shadeFrom: null, low: null, lastDeep: null, pairDeep: null, bow: null,
    sujud: 0, rakaat: 0, openAt: null, unpaired: 0, rest: null };
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
}

type Shade = { darkRatio: number; lowRatio: number; bowRatio: number; minDelta: number };
/** What a new room forgets: how dark its shades get is not known yet. */
const UNLEARNED = { low: null, lastDeep: null, pairDeep: null, bow: null };

/**
 * The light level below which the sensor counts as shaded: half the room's light. Under the chest
 * the phone is shaded by more than sujud, though: with a lamp overhead, bowing (ruku') puts the
 * back in its way. Once such a bow has been told apart (`bow`: how dark it got, as a share of the
 * room's light), the line sits just under it, so the next bow no longer reads as a shade.
 */
function shadeThreshold(baseline: number, t: Shade, bow: number | null = null) {
  const ratio = bow == null ? t.darkRatio : Math.min(t.darkRatio, Math.max(t.lowRatio, bow / Math.sqrt(t.bowRatio)));
  return Math.max(0, Math.min(baseline * ratio, baseline - t.minDelta));
}

/**
 * A shade from `start` to `end` was a sujud: count it, unless it continues the one before.
 * `share` is how dark it got, as a share of the room's light (null when only the proximity sensor saw it).
 */
function countSujud(state: RakaatState, start: number, end: number, t: Shade & { mergeMs: number }, share: number | null, p = PAIR_TUNING) {
  // Light slipping in for a moment (the body shifting) must not turn one sujud into two.
  if (state.lastEndAt != null && start - state.lastEndAt < t.mergeMs) {
    return { lastEndAt: end, lastDeep: state.lastDeep != null && share != null ? Math.min(state.lastDeep, share) : state.lastDeep };
  }
  // A third shade only a sitting after a pair: a bow and two sujud, never three sujud. When the
  // first was clearly the lightest, it was the bow and the two after it are the pair: the rak'ah
  // that was counted one sujud early stands, and nothing is left waiting for a second sujud.
  if (state.pairDeep != null && state.lastDeep != null && share != null && state.lastEndAt != null
    && start - state.lastEndAt <= p.restMs && state.pairDeep > t.bowRatio * Math.max(state.lastDeep, share)) {
    return { lastEndAt: end, lastDeep: share, pairDeep: null, bow: state.pairDeep };
  }
  const paired = pairSujud(state, start, state.lastEndAt, p);
  return { ...paired, sujud: state.sujud + 1, lastEndAt: end, lastDeep: share, pairDeep: paired.rakaat > state.rakaat ? state.lastDeep : null };
}

/**
 * Proximity sensors (by the front camera) report near/far, not lux. Mapping them onto two light
 * levels lets the same shade detector count sujud: near = shaded, far = lit.
 */
export const PROXIMITY_FAR_LUX = 100;
export const proximityLux = (near: boolean) => (near ? 0 : PROXIMITY_FAR_LUX);

/** Optional manual calibration: lux while standing and while the sensor is shaded (a test sujud). */
export function calibratedThreshold(bright: number, shaded: number) {
  if (!(bright > 0) || shaded >= bright) return null;
  return shaded + (bright - shaded) * 0.55;
}

/** Marks a proximity sensor as covered: it is ignored until it reads "far" again. */
const NEAR_STUCK = Number.NEGATIVE_INFINITY;

/**
 * `lux` is the light reading (or PROXIMITY_FAR_LUX on a phone without a light sensor) and `near`
 * the proximity sensor. They are separate evidence: "near" means shaded whatever the light says,
 * so it also works in a room too dim for the light threshold, and it never rewrites the baseline.
 */
export function feedRakaat(state: RakaatState, lux: number, at: number, t = RAKAAT_TUNING, near = false, depth = 0): RakaatState {
  if (!Number.isFinite(lux) || lux < 0) return state;
  const smooth = state.smooth == null ? lux : state.smooth + t.alpha * (lux - state.smooth);
  const nearSince = near ? state.nearSince ?? at : null;
  const next: RakaatState = { ...state, smooth, nearSince, startedAt: state.startedAt ?? at };
  if (next.threshold == null) {
    next.samples = [...state.samples, lux].slice(-120);
    if (at - (next.startedAt as number) >= t.calibrateMs && next.samples.length >= 3) {
      const baseline = median(next.samples);
      next.baseline = baseline;
      next.threshold = shadeThreshold(baseline, t);
      next.samples = [];
      // Nobody is prostrating yet: a sensor that already says "near" is under a case or stuck.
      if (near) next.nearSince = NEAR_STUCK;
    }
    return next;
  }
  const baseline = next.baseline ?? smooth;
  const close = nearSince != null && at - nearSince <= t.maxSujudMs;
  if (close) next.nearWorks = true;
  // The reading the detector currently believes. Leaving it takes a clear move past the other
  // level, so a shade that hovers around the threshold neither restarts nor splits a sujud.
  const believed = state.dark !== (state.candidateSince != null);
  const dim = smooth < (believed ? next.threshold + (baseline - next.threshold) * t.release : next.threshold);
  const shaded = close || dim;
  next.low = shaded || state.dark ? Math.min(state.low ?? smooth, smooth) : null;
  // A shade is a sujud, or the room itself got darker (a lamp went off). Which one is only known
  // when it ends, so once the reading has settled a second detector takes the shaded light as its
  // room and counts the sujud made inside it. Light coming back means it was a sujud: the shade is
  // one sujud and the inner count is dropped (but see where the shade ends, below). A shade that
  // outlasts any sujud was the room: the inner count stands. (Two levels: the lamp may go off
  // during a sujud.)
  const settled = lux > smooth * (1 - t.settle) && lux < smooth * (1 + t.settle);
  const room = Math.min(smooth, lux); // the lower one: too high a guess could never be left again
  next.inner = depth < 2 && state.dark && state.darkSince != null
    && (state.inner != null || (dim && settled && at - state.darkSince >= t.calibrateMs))
    ? feedRakaat(state.inner ?? { ...state, baseline: room, threshold: shadeThreshold(room, t), dark: false, darkSince: null,
      candidateSince: null, startedAt: state.darkSince, riseSince: null, shadeFrom: null, ...UNLEARNED }, lux, at, t, near, depth + 1)
    : null;
  if (state.dark && state.darkSince != null && at - state.darkSince > t.maxSujudMs) {
    // Longer than any sujud. Either the room itself got darker (a lamp went off, dusk), so the
    // current light is the new normal, or something covers the proximity sensor. Without this
    // the detector stays "in sujud" for the rest of the prayer and counts nothing more.
    const inner = next.inner;
    if (dim && inner) return { ...inner, startedAt: state.startedAt, riseSince: null };
    const relearn = dim ? { baseline: smooth, threshold: shadeThreshold(smooth, t), ...UNLEARNED } : {};
    return { ...next, ...relearn, nearSince: near ? NEAR_STUCK : null, dark: false, darkSince: null, candidateSince: null, inner: null, low: null };
  }
  if (depth > 0) {
    // The inner detector was born inside a shade (`startedAt` is when that shade began), so what it
    // took for its room may have been a sujud: the lamp went off while the head was down. Light
    // coming partly back says so, when the level it learned now reads as shaded itself. That rise
    // is the room, and the shade up to it was one sujud unless this detector has counted since.
    const rising = !state.dark && baseline < shadeThreshold(smooth, t);
    const since = rising ? state.riseSince ?? at : null;
    next.riseSince = since;
    if (since != null && at - since >= t.exitMs) {
      const start = state.startedAt ?? at;
      const up: RakaatState = { ...next, baseline: room, threshold: shadeThreshold(room, t), riseSince: null, candidateSince: null, ...UNLEARNED };
      const counted = state.lastEndAt != null && state.lastEndAt >= start;
      return counted || since - start < t.minSujudMs ? up : { ...up, ...countSujud({ ...state, ...UNLEARNED }, start, since, t, null) };
    }
  }
  if (!shaded && !state.dark && state.candidateSince == null) {
    // Follow slow room-light changes while standing, so a lamp switched on mid-prayer
    // does not leave the threshold far below every later sujud.
    const followed = baseline + t.adapt * (smooth - baseline);
    next.baseline = followed;
    next.threshold = shadeThreshold(followed, t, state.bow);
  }
  if (shaded === state.dark) return { ...next, candidateSince: null };
  const since = state.candidateSince ?? at;
  if (at - since < (shaded ? t.enterMs : t.exitMs)) return { ...next, candidateSince: since };
  if (shaded) return { ...next, dark: true, darkSince: since, candidateSince: null };
  const start = state.darkSince ?? since;
  const length = since - start;
  const lit: RakaatState = { ...next, dark: false, darkSince: null, candidateSince: null, inner: null, low: null };
  // The detector inside this shade saw the light go down again, from a level that still had a good
  // part of the room's light. Then this shade was no sujud but a posture that keeps some light off
  // the phone (a body standing or sitting between the lamp and the phone), and what was counted
  // inside it are the real sujud. Their darkness was measured against that posture, so it says
  // nothing about a bow. (A shade that only continues the last sujud stays that sujud.)
  const inner = next.inner;
  const resumed = state.lastEndAt != null && start - state.lastEndAt < t.mergeMs;
  if (inner && inner.shadeFrom != null && inner.shadeFrom > baseline * t.lowRatio && !resumed) {
    return { ...lit, sujud: inner.sujud, rakaat: inner.rakaat, openAt: inner.openAt, unpaired: inner.unpaired, rest: inner.rest,
      lastEndAt: inner.lastEndAt, lastDeep: null, pairDeep: null };
  }
  if (length < t.minSujudMs || length > t.maxSujudMs) return lit;
  // How dark it got only teaches something when it was the light that went down, not just the proximity sensor.
  const share = state.low != null && baseline > 0 && state.low < next.threshold ? state.low / baseline : null;
  const counted: RakaatState = { ...lit, ...countSujud(state, start, since, t, share), shadeFrom: share == null ? state.shadeFrom : baseline };
  return { ...counted, threshold: shadeThreshold(baseline, t, counted.bow) };
}

type Counted = RakaatTally & { inner?: Counted | null; lastEndAt?: number | null; lastUpAt?: number | null; downAt?: number | null; counted?: boolean };

/**
 * Works for both modes: pass the light state or the touch state. `doneAt` is the moment the user
 * ended the session (leave it out for the live count): two things are only known then.
 */
export function rakaatSummary(state: Counted & { threshold?: number | null; nearWorks?: boolean }, target: number, doneAt?: number, p = PAIR_TUNING) {
  // Nobody presses Done from sujud: a shade still on by then is the room, so the sujud counted inside it stand.
  let tally: Counted = state;
  while (doneAt != null && tally.inner) tally = tally.inner;
  // The hand that picks the phone up reads like more sujud, one grip or several: they come long
  // after the last real one (the final sitting lies between) and end moments before Done, so the
  // count from before them is the prayer. Real sujud are older than that: the last rak'ah is
  // followed by its sitting, and a first sujud whose second was missed still warns. With no rak'ah
  // counted yet nothing is dropped, so a quick try of the counter shows what was held.
  // "Ended" is named differently by the light and the touch state; a touch still held has not ended.
  const ended = tally.downAt != null && tally.counted ? doneAt : tally.lastEndAt ?? tally.lastUpAt;
  const rest = tally.rest;
  const kept = doneAt != null && rest != null && rest.rakaat > 0 && ended != null
    && doneAt - ended <= p.leaveMs && doneAt - rest.at <= p.fumbleMs ? rest : tally;
  return {
    rakaat: kept.rakaat,
    sujud: kept.sujud,
    dropped: tally.sujud - kept.sujud, // counted while the session ran, taken for the hand at Done
    sujudInRakaat: kept.openAt == null ? 0 : 1,
    calibrating: state.threshold === null,
    // Below ~1 lux nothing can get darker: the room needs light, a working proximity sensor, or the touch mode.
    tooDark: state.threshold != null && state.threshold < 1 && !state.nearWorks,
    complete: target > 0 && kept.rakaat >= target,
    // A sujud without its pair is worth a gentle "check" (possible sahwi).
    odd: kept.openAt != null || kept.unpaired > 0,
  };
}

/**
 * Finger-touch counting: the phone lies screen-up under the chest position, and each sujud is
 * marked by a fingertip held on the glass, anywhere on it. It needs no sensor, works in a dark
 * room and on every phone (on iPhone it is the only mode: iOS gives apps no light sensor). A touch
 * must last `holdMs` to count (a brushing hand or sleeve does not), and a new touch that comes
 * within `gapMs` of the last counted one is the same sujud (the finger shifting).
 */
export const TOUCH_TUNING = { holdMs: 400, gapMs: 900 } as const;

export type TouchState = RakaatTally & { downAt: number | null; counted: boolean; lastUpAt: number | null };

export function initialTouch(): TouchState {
  return { downAt: null, counted: false, lastUpAt: null, sujud: 0, rakaat: 0, openAt: null, unpaired: 0, rest: null };
}

export function touchDown(state: TouchState, at: number): TouchState {
  return state.downAt == null ? { ...state, downAt: at, counted: false } : state;
}

/** Call while a touch is held (a timer after touchDown); counts the sujud once it was held long enough. */
export function touchTick(state: TouchState, at: number, t = TOUCH_TUNING): TouchState {
  if (state.downAt == null || state.counted || at - state.downAt < t.holdMs) return state;
  if (state.lastUpAt != null && state.downAt - state.lastUpAt < t.gapMs) return state;
  // `lastUpAt` is still the lift of the previous counted sujud: the sitting is measured from it.
  return { ...state, ...pairSujud(state, state.downAt, state.lastUpAt), counted: true, sujud: state.sujud + 1 };
}

export function touchUp(state: TouchState, at: number, t = TOUCH_TUNING): TouchState {
  if (state.downAt == null) return state;
  const ticked = touchTick(state, at, t);
  // A counted sujud, or a re-touch that belonged to it, moves the "last lifted" mark.
  const sameSujud = ticked.counted || (state.lastUpAt != null && state.downAt - state.lastUpAt < t.gapMs);
  return { ...ticked, downAt: null, counted: false, lastUpAt: sameSujud ? at : state.lastUpAt };
}
