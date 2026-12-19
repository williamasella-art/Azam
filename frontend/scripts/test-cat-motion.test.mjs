// The calm-sounds cat moves as before (same timings and easings) but redraws far less often: its four endless
// withRepeat timings kept the whole sheet redrawing at the screen's full rate (120 a second) for sub-pixel motion.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, 'src/cat-motion.ts');
const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const mod = { exports: {} };
vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename: file })(() => { throw new Error('no deps'); }, mod, mod.exports);
const { catPose, catFrameGap, CALM_GAP_MS, QUICK_GAP_MS } = mod.exports;
const cat = readFileSync(path.join(root, 'src/components/AnimatedCat.tsx'), 'utf8');

// Reanimated's own easing definitions, written out independently.
const sin = t => 1 - Math.cos((t * Math.PI) / 2);
const quad = t => t * t;
const inOut = e => t => (t < 0.5 ? e(t * 2) / 2 : 1 - e((1 - t) * 2) / 2);
const out = e => t => 1 - e(1 - t);
const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 1e-9, `${label}: ${actual} vs ${expected}`);

test('the poses match the old timings', () => {
  for (const sleepy of [true, false]) {
    const half = sleepy ? 2300 : 1900; const cycle = half * 2 + 300;
    near(catPose(0, sleepy).breath, 0, 'breath starts low');
    near(catPose(half / 2, sleepy).breath, inOut(sin)(0.5), 'breath half way up');
    near(catPose(half, sleepy).breath, 1, 'breath full');
    near(catPose(half + (half + 300) * 0.25, sleepy).breath, 1 - inOut(sin)(0.25), 'breath on the way down');
    near(catPose(cycle, sleepy).breath, 0, 'next breath starts low');
  }
  const tail = t => catPose(t, true).tail;
  near(tail(0), 0, 'tail'); near(tail(1300), inOut(sin)(0.5), 'tail out'); near(tail(2600), 1, 'tail out full');
  near(tail(2600 + 700), 1 - 1.4 * inOut(sin)(0.25), 'tail back'); near(tail(5400), -0.4, 'tail back full');
  near(tail(6900), -0.4, 'tail rests'); near(tail(7000 + 700), -0.4 + 0.4 * inOut(sin)(0.5), 'tail returns'); near(tail(8400), 0, 'tail loops');
  const ear = t => catPose(t, true).ear;
  near(ear(6799), 0, 'ear still'); near(ear(6800 + 65), out(quad)(0.5), 'ear flicks'); near(ear(6930), 1, 'ear flicked');
  near(ear(6930 + 110), 1 - inOut(quad)(0.5), 'ear back'); near(ear(7200), 0, 'ear pauses');
  near(ear(7290 + 60), 0.7 * inOut(quad)(0.5), 'second twitch'); near(ear(7410), 0.7, 'second twitch top'); near(ear(7670), 0, 'ear loops');
  const lids = t => catPose(t, false).lids;
  near(lids(3599), 1, 'eyes open'); near(lids(3600 + 130), 1 - 0.94 * inOut(quad)(0.5), 'blinking'); near(lids(3860), 0.06, 'eyes shut');
  near(lids(4040 + 190), 0.06 + 0.94 * inOut(quad)(0.5), 'opening'); near(lids(4420), 1, 'blink loops');
  for (const t of [0, 3800, 9999]) near(catPose(t, true).lids, 1, 'asleep: eyes stay as drawn');
});

test('the motion never jumps, also where each loop starts again', () => {
  for (const sleepy of [true, false]) {
    let prev = catPose(0, sleepy);
    for (let t = 1; t <= 60000; t++) {
      const pose = catPose(t, sleepy);
      for (const key of ['breath', 'tail', 'ear', 'lids']) assert.ok(Math.abs(pose[key] - prev[key]) < 0.02, `${key} jumps at ${t} ms (sleepy ${sleepy})`);
      prev = pose;
    }
  }
});

/** The cat's redraw loop on a phone refreshing `hz` times a second, as in AnimatedCat's frame callback. */
function redraws(sleepy, hz, seconds) {
  const frames = []; let posed = -1e9;
  for (let i = 0; i <= hz * seconds; i++) {
    const time = (i * 1000) / hz;
    if (time - posed < catFrameGap(time, sleepy)) continue;
    posed = time; frames.push(time);
  }
  return frames;
}

test('slow parts redraw about 15 times a second, the flick and the blink 60', () => {
  assert.equal(CALM_GAP_MS, 62); assert.equal(QUICK_GAP_MS, 15);
  for (const [sleepy, most] of [[true, 22], [false, 30]]) {
    for (const hz of [60, 90, 120]) {
      const perSecond = redraws(sleepy, hz, 60).length / 60;
      assert.ok(perSecond <= most && perSecond >= 14, `${perSecond.toFixed(1)} redraws a second at ${hz} Hz (sleepy ${sleepy})`);
    }
  }
  // Every flick and every blink is drawn at 60 a second from its first moment to its end.
  for (const sleepy of [true, false]) {
    const frames = redraws(sleepy, 120, 30);
    for (let i = 1; i < frames.length; i++) {
      const [a, b] = [frames[i - 1], frames[i]];
      // a flick runs 6800–7670 ms of its loop, a blink 3600–4420 ms; each ends with the loop
      const quickAt = t => (t % 7670) >= 6800 - 1 || (t > 7670 && t % 7670 < 1) || (!sleepy && ((t % 4420) >= 3600 - 1 || (t > 4420 && t % 4420 < 1)));
      for (let t = Math.ceil(a); t < b; t++) if (quickAt(t)) assert.ok(b - a <= 17, `a quick moment at ${t} ms waited ${b - a} ms`);
    }
  }
});

test('between calm redraws the cat moves well under a pixel', () => {
  // At 90 dp on a 2.75x screen: the body is ~84 px tall (breath scales it 3.2%), the tail tip ~22 px from its joint (9°).
  for (const sleepy of [true, false]) {
    let breathStep = 0; let tailStep = 0;
    for (let t = 0; t < 60000; t++) {
      if (catFrameGap(t, sleepy) !== CALM_GAP_MS) continue;
      const [a, b] = [catPose(t, sleepy), catPose(t + CALM_GAP_MS, sleepy)];
      breathStep = Math.max(breathStep, Math.abs(b.breath - a.breath) * 0.032 * 84);
      tailStep = Math.max(tailStep, Math.abs(b.tail - a.tail) * 9 * (Math.PI / 180) * 22);
    }
    assert.ok(breathStep < 0.2 && tailStep < 0.4, `breath ${breathStep.toFixed(2)} px, tail ${tailStep.toFixed(2)} px (sleepy ${sleepy})`);
  }
});

test('AnimatedCat runs one throttled frame callback, no endless timings', () => {
  assert.doesNotMatch(cat, /withRepeat|withTiming|withSequence/);
  assert.match(cat, /const loops = useDecorLoops\(\);\n  useFrameCallback\(step, loops\);/, 'the loop follows "Hemat animasi" live');
  assert.match(cat, /if \(loops\) return;\n    const pose = catPose\(0, sleepy\);/, 'switched off, the cat settles into its resting pose');
  assert.match(cat, /if \(time - posed\.get\(\) < catFrameGap\(time, sleepy\)\) return;/);
  assert.match(cat, /const pose = catPose\(time, sleepy\);/);
  assert.match(cat, /export const AnimatedCat = memo\(/);
});
