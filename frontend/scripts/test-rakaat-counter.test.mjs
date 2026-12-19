// Local-only tests for the light-sensor rak'ah counter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function loadTs(relative, mocks = {}) {
  const file = path.join(root, relative);
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  } }).outputText;
  const module = { exports: {} };
  const requireMock = name => {
    if (name in mocks) return mocks[name];
    throw new Error(`Unexpected dependency: ${name}`);
  };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename: file })(requireMock, module, module.exports);
  return module.exports;
}

const { feedRakaat, initialRakaat, rakaatSummary, calibratedThreshold } = loadTs('src/rakaat-counter.ts');

/** Feed a timeline: [[lux, durationMs, near?], ...] at 100 ms per sample. `lux` may be a function of the sample index. */
function play(segments, state = initialRakaat(), start = 0) {
  let at = start;
  for (const [lux, ms, near = false] of segments) for (let i = 0; i < ms; i += 100) {
    state = feedRakaat(state, typeof lux === 'function' ? lux(i / 100) : lux, at, undefined, near); at += 100;
  }
  return state;
}

const stand = [200, 4000];
const sujud = [20, 2500];
const sit = [200, 1500];

test('learns the baseline before counting', () => {
  const state = play([[200, 1000]]);
  assert.equal(rakaatSummary(state, 2).calibrating, true);
  const ready = play([[200, 3000]]);
  assert.equal(ready.baseline, 200);
  assert.ok(ready.threshold > 20 && ready.threshold < 200);
});

test('two sujud make one rakaat; a full Subuh is two', () => {
  const one = play([stand, sujud, sit, sujud, stand]);
  assert.equal(one.sujud, 2);
  assert.equal(rakaatSummary(one, 2).rakaat, 1);
  const subuh = play([stand, sujud, sit, sujud, stand, sujud, sit, sujud, sit]);
  const sum = rakaatSummary(subuh, 2);
  assert.equal(sum.rakaat, 2); assert.equal(sum.complete, true); assert.equal(sum.odd, false);
});

test('brief shadows and flicker are ignored', () => {
  const state = play([stand, [20, 300], stand, [20, 600], stand]);
  assert.equal(state.sujud, 0);
});

test('covering the phone for a long time does not count', () => {
  const state = play([stand, [5, 60000], stand]);
  assert.equal(state.sujud, 0);
});

test('works in a dim room by relative drop', () => {
  const state = play([[30, 4000], [6, 2500], [30, 1500], [6, 2500], [30, 2000]]);
  assert.equal(state.sujud, 2);
});

test('odd sujud count is flagged', () => {
  const state = play([stand, sujud, sit, sujud, stand, sujud, stand]);
  assert.equal(rakaatSummary(state, 2).odd, true);
});

test('manual calibration threshold sits between bright and shaded', () => {
  const value = calibratedThreshold(200, 20);
  assert.ok(value > 20 && value < 200);
  assert.equal(calibratedThreshold(20, 200), null);
});

/** Sparse "on change" events replayed through the fixed re-feed tick, as the session does. */
function playEvents(events, untilMs, tick = 120) {
  let state = initialRakaat(); let lux = null; let i = 0;
  for (let at = 0; at <= untilMs; at += tick) {
    while (i < events.length && events[i][0] <= at) { lux = events[i][1]; i += 1; }
    if (lux != null) state = feedRakaat(state, lux, at);
  }
  return state;
}

test('a steady shaded reading still counts when re-fed on a timer', () => {
  // One event per change only, exactly like Android's on-change light sensor.
  const events = [[0, 200], [4000, 15], [6500, 200], [8000, 15], [10500, 200]];
  assert.equal(playEvents(events, 13000).sujud, 2);
});

test('the baseline follows a lamp switched on while standing', () => {
  let state = play([[40, 4000], [300, 20000]]);
  assert.ok(state.baseline > 200, `baseline ${state.baseline}`);
  state = play([[30, 2500], [300, 1500]], state, 24000);
  assert.equal(state.sujud, 1);
});

test('a pitch-dark room is reported instead of silently counting nothing', () => {
  const state = play([[0.5, 4000]]);
  assert.equal(rakaatSummary(state, 2).tooDark, true);
  assert.equal(rakaatSummary(play([stand]), 2).tooDark, false);
});

test('the proximity sensor (near = head down) counts sujud even in a dark room', () => {
  const { proximityLux } = loadTs('src/rakaat-counter.ts');
  // Stand 4 s, two sujud of ~2.5 s with a sitting between, then stand: one rak'ah.
  const events = [[0, false], [4000, true], [6500, false], [9000, true], [11500, false]].map(([at, near]) => [at, proximityLux(near)]);
  const state = playEvents(events, 14000);
  assert.equal(state.sujud, 2);
  assert.equal(rakaatSummary(state, 4).rakaat, 1);
  assert.equal(rakaatSummary(state, 4).tooDark, false);
});

test('a hand passing over the proximity sensor is not a sujud', () => {
  const { proximityLux } = loadTs('src/rakaat-counter.ts');
  const events = [[0, false], [4000, true], [4300, false]].map(([at, near]) => [at, proximityLux(near)]);
  assert.equal(playEvents(events, 7000).sujud, 0);
});

const { initialTouch, touchDown, touchTick, touchUp } = loadTs('src/rakaat-counter.ts');
/** Touch timeline: [[holdMs, thenUpMs], ...] starting at `start`. */
function touches(list, start = 0) {
  let state = initialTouch(); let at = start;
  for (const [hold, up] of list) {
    state = touchDown(state, at);
    for (let t = 0; t <= hold; t += 100) state = touchTick(state, at + t);
    at += hold; state = touchUp(state, at); at += up;
  }
  return state;
}

test('forehead touch: each held touch is a sujud, two make a rakaat', () => {
  const state = touches([[2500, 1500], [2500, 6000], [2500, 1500], [2500, 3000]]);
  assert.equal(state.sujud, 4);
  assert.equal(rakaatSummary(state, 2).rakaat, 2);
});

test('forehead touch: a quick brush does not count', () => {
  assert.equal(touches([[200, 2000], [300, 2000]]).sujud, 0);
});

test('forehead touch: a short lift inside one sujud is not a second sujud', () => {
  // Held, lifted for 200 ms while adjusting, touched again for 2 s: still one sujud.
  assert.equal(touches([[1500, 200], [2000, 1500]]).sujud, 1);
  // A real sitting between the two sujud (over a second) counts both.
  assert.equal(touches([[1500, 1200], [2000, 1500]]).sujud, 2);
});

test('forehead touch: the count does not need a tick to land on lift', () => {
  // A touch that lifts exactly at the hold time, with no timer tick in between, still counts.
  let state = touchDown(initialTouch(), 0);
  state = touchUp(state, 450);
  assert.equal(state.sujud, 1);
});

// --- Pairing: a rak'ah is two sujud with a short sitting between them, not "every second sujud". ---
const qiyam = [200, 30000];
const rakaatLight = [qiyam, sujud, sit, sujud];

test('a lone sujud does not shift the rakaat that follow', () => {
  // Rak'ah 1 loses its second sujud (not read). Rak'ah 2 and 3 must still land on their own second sujud.
  const afterFirstOfTwo = play([stand, qiyam, sujud, ...[qiyam, sujud, [200, 1000]]]);
  assert.equal(rakaatSummary(afterFirstOfTwo, 4).rakaat, 0, 'the first sujud of rak\'ah 2 must not complete a pair with rak\'ah 1');
  const state = play([stand, qiyam, sujud, ...rakaatLight, ...rakaatLight, qiyam]);
  const sum = rakaatSummary(state, 4);
  assert.equal(state.sujud, 5);
  assert.equal(sum.rakaat, 2);
  assert.equal(sum.odd, true);
});

test('a sitting far longer than any real one does not make a pair', () => {
  const state = play([stand, sujud, [200, 25000], sujud, stand]);
  assert.equal(state.sujud, 2);
  assert.equal(rakaatSummary(state, 2).rakaat, 0);
  assert.equal(rakaatSummary(state, 2).odd, true);
});

test('sujud in quick succession still pair two by two', () => {
  const state = play([stand, sujud, sit, sujud, sit, sujud, sit, sujud, stand]);
  assert.equal(rakaatSummary(state, 2).rakaat, 2);
  assert.equal(rakaatSummary(state, 2).odd, false);
  assert.equal(touches([[1000, 1200], [1000, 1200], [1000, 1200], [1000, 1200]]).rakaat, 2);
});

test('forehead touch: the hand at the start and the hand at the end never add up to a rakaat', () => {
  // A grip while the phone is put down, four rak'ah, then a grip to pick it up.
  const fourRakaat = Array.from({ length: 4 }, () => [[3000, 4000], [3000, 40000]]).flat();
  const state = touches([[800, 40000], ...fourRakaat, [700, 1000]]);
  assert.equal(state.sujud, 10);
  assert.equal(state.rakaat, 4);
  assert.equal(rakaatSummary(state, 4).odd, true);
});

test('forehead touch: one sujud read twice does not add a rakaat', () => {
  // Contact drops for 1.2 s inside the first sujud of each rak'ah (still prostrating), so it is read as two.
  const rakaat = [[1500, 1200], [1800, 4000], [3000, 40000]];
  const state = touches([...rakaat, ...rakaat]);
  assert.equal(state.rakaat, 2);
});

// --- Light sensor robustness. ---
test('light slipping in for a moment is still the same sujud', () => {
  const split = [[20, 1500], [200, 600], [20, 1500]];
  const state = play([stand, ...split, sit, sujud, stand]);
  assert.equal(state.sujud, 2);
  assert.equal(rakaatSummary(state, 2).rakaat, 1);
});

test('a shade hovering around the threshold is one sujud, not none or several', () => {
  // Baseline 200, threshold 100: the reading swings 60 / 135 around it for three seconds.
  const hover = [i => (i % 2 ? 135 : 60), 3000];
  const state = play([stand, hover, sit, hover, stand]);
  assert.equal(state.sujud, 2);
});

test('a room that gets darker mid-prayer is learned instead of staying "in sujud"', () => {
  // One lamp goes off: 300 -> 120 lux is below the old threshold for good.
  let state = play([[300, 4000], [30, 2500], [300, 1500], [30, 2500], [300, 10000], [120, 50000]]);
  assert.equal(state.dark, false);
  assert.ok(state.baseline > 100 && state.baseline < 140, `baseline ${state.baseline}`);
  state = play([[12, 2500], [120, 1500], [12, 2500], [120, 3000]], state, 70500);
  assert.equal(rakaatSummary(state, 4).rakaat, 2);
});

// --- Proximity is its own evidence, never a fake lux value. ---
test('proximity counts sujud in a room too dim for the light threshold', () => {
  const state = play([[3, 4000], [1, 2500, true], [3, 1500], [1, 2500, true], [3, 2000]]);
  assert.equal(state.threshold, 0);
  assert.equal(state.sujud, 2);
  assert.equal(rakaatSummary(state, 2).tooDark, false);
});

test('a dim room without a working proximity sensor is still reported as too dark', () => {
  assert.equal(rakaatSummary(play([[3, 6000]]), 2).tooDark, true);
});

test('a proximity sensor stuck on "near" neither blinds the light sensor nor counts', () => {
  // Covered by a case from the start: the room light is still learned and the shade still counts.
  const state = play([[300, 4000, true], [20, 2500, true], [300, 1500, true], [20, 2500, true], [300, 60000, true]]);
  assert.ok(state.baseline > 250, `baseline ${state.baseline}`);
  assert.equal(state.sujud, 2);
  assert.equal(rakaatSummary(state, 2).tooDark, false);
});

test('a proximity sensor covered for a long time mid-prayer is not a sujud', () => {
  let state = play([[300, 4000], [300, 60000, true], [300, 2000]]);
  assert.equal(state.sujud, 0);
  assert.equal(state.dark, false);
  // Once it has read "far" again it is trusted again.
  state = play([[300, 2500, true], [300, 1500], [300, 2500, true], [300, 2000]], state, 66000);
  assert.equal(state.sujud, 2);
});

// --- What is only known when the user presses "Done". ---
const total = segments => segments.reduce((sum, [, ms]) => sum + ms, 0);

test('forehead touch: the hand that picks the phone up before "Done" is not a sujud', () => {
  // Two rak'ah, the final sitting (40 s), then a 0.7 s grip at 100.0 s and Done three seconds later.
  const twoRakaat = Array.from({ length: 2 }, () => [[3000, 4000], [3000, 40000]]).flat();
  const state = touches([...twoRakaat, [700, 0]]);
  const live = rakaatSummary(state, 2);
  assert.deepEqual([live.sujud, live.odd], [5, true], 'while the session runs the grip is just a touch');
  const done = rakaatSummary(state, 2, 103000);
  assert.deepEqual([done.rakaat, done.sujud, done.sujudInRakaat, done.odd], [2, 4, 0, false]);
});

test('a real first sujud whose second was missed still warns at "Done"', () => {
  // Rak'ah 2 lost its second sujud; the final sitting takes 40 s before Done.
  const state = touches([[3000, 4000], [3000, 40000], [3000, 0]]);
  const done = rakaatSummary(state, 2, 53000 + 40000);
  assert.deepEqual([done.rakaat, done.sujud, done.odd], [1, 3, true]);
});

test('holds made while trying the counter out are kept at "Done"', () => {
  assert.equal(rakaatSummary(touches([[1000, 0]]), 2, 3000).sujud, 1, 'one hold, then Done');
  // A pair and a third hold right after it: too close to the pair to be a hand picking the phone up.
  const three = rakaatSummary(touches([[1000, 1200], [1000, 3000], [1000, 0]]), 2, 9000);
  assert.deepEqual([three.rakaat, three.sujud, three.odd], [1, 3, true]);
});

test('a hand shading the sensor while picking the phone up is not a sujud', () => {
  const segments = [stand, ...rakaatLight, ...rakaatLight, [200, 40000], [10, 1500], [200, 1000]];
  const state = play(segments);
  assert.equal(rakaatSummary(state, 2).odd, true);
  const done = rakaatSummary(state, 2, total(segments) + 1000);
  assert.deepEqual([done.rakaat, done.sujud, done.odd], [2, 4, false]);
});

test('sujud made right after a lamp went off are counted, not lost while the darker room is learned', () => {
  const bright = [[300, 30000], [30, 2500], [300, 1500], [30, 2500]];
  const dimmed = [[120, 30000], [12, 2500], [120, 1500], [12, 2500]];
  // The lamp goes off at 45.5 s, after rak'ah 1. Both sujud of rak'ah 2 fall inside the 45 s that shade may still be a head.
  const upToTwo = [[300, 4000], ...bright, [300, 5000], ...dimmed, [120, 2000]];
  let state = play(upToTwo);
  const at = total(upToTwo);
  assert.equal(rakaatSummary(state, 4).rakaat, 1, 'live: head or room is still undecided');
  assert.equal(rakaatSummary(state, 4, at + 20000).rakaat, 2, 'Done pressed first: nobody is prostrating, so it was the room');
  state = play([[120, 10000]], state, at);
  assert.equal(state.dark, false);
  assert.equal(rakaatSummary(state, 4).rakaat, 2, 'the shade outlasted any sujud: what was counted inside it stands');
  state = play([...dimmed, ...dimmed, [120, 5000]], state, at + 10000);
  const sum = rakaatSummary(state, 4);
  assert.deepEqual([sum.rakaat, sum.sujud, sum.odd], [4, 8, false]);
});

test('a head settling deeper inside one long sujud is still one sujud', () => {
  // 200 -> 60 lux for 4 s, 15 lux for 2 s, 60 lux for 2 s: inside the shade that looks like a sujud of its own.
  const state = play([stand, [60, 4000], [15, 2000], [60, 2000], sit, sujud, stand]);
  assert.equal(state.sujud, 2);
  assert.equal(rakaatSummary(state, 2).rakaat, 1);
});

test('forehead touch: gripping the phone twice or three times before "Done" adds no rakaat', () => {
  // Two rak'ah, the final sitting, then grips at 100.0 s and 102.2 s (and 104.5 s), Done a moment later.
  const twoRakaat = Array.from({ length: 2 }, () => [[3000, 4000], [3000, 40000]]).flat();
  const twice = touches([...twoRakaat, [700, 1500], [600, 0]]);
  assert.equal(rakaatSummary(twice, 2).rakaat, 3, 'while the session runs two grips look like a pair');
  const done = rakaatSummary(twice, 2, 105000);
  assert.deepEqual([done.rakaat, done.sujud, done.sujudInRakaat, done.odd, done.dropped], [2, 4, 0, false, 2]);
  const thrice = rakaatSummary(touches([...twoRakaat, [700, 1500], [600, 1700], [600, 0]]), 2, 107000);
  assert.deepEqual([thrice.rakaat, thrice.sujud, thrice.odd, thrice.dropped], [2, 4, false, 3]);
  // A slow pick-up: the first grip is 14 s old when Done is pressed, the last one 2 s.
  const slow = rakaatSummary(touches([...twoRakaat, [2000, 3000], [2500, 4000], [800, 0]]), 2, 114300);
  assert.deepEqual([slow.rakaat, slow.sujud, slow.odd], [2, 4, false]);
  // The thumb is still on the glass when Done is pressed with the other hand.
  let held = touches([...twoRakaat, [700, 1500]]);
  held = touchTick(touchDown(held, 102200), 102700);
  assert.equal(held.rakaat, 3);
  assert.deepEqual([rakaatSummary(held, 2, 115000).rakaat, rakaatSummary(held, 2, 115000).sujud], [2, 4]);
});

test('the last rakaat is never taken for the hand: its final sitting lies before "Done"', () => {
  // Rak'ah 2 is two quick sujud (50-52 s, 54-56 s); the final sitting takes 15 s, far less than a real one.
  const state = touches([[3000, 4000], [3000, 40000], [2000, 2000], [2000, 0]]);
  const done = rakaatSummary(state, 2, 56000 + 15000);
  assert.deepEqual([done.rakaat, done.sujud, done.odd, done.dropped], [2, 4, false, 0]);
  // Known limit, by design: with no sitting at all (Done 3 s after the pair) it cannot be told from two grips.
  assert.equal(rakaatSummary(state, 2, 56000 + 3000).rakaat, 1);
});

test('a first sujud left open before the grips still warns at "Done"', () => {
  // Rak'ah 1 complete, rak'ah 2 lost its second sujud, 40 s later two grips (93.0 s, 95.2 s), then Done.
  const state = touches([[3000, 4000], [3000, 40000], [3000, 40000], [700, 1500], [600, 0]]);
  assert.equal(rakaatSummary(state, 2).rakaat, 2);
  const done = rakaatSummary(state, 2, 97000);
  assert.deepEqual([done.rakaat, done.sujud, done.sujudInRakaat, done.odd], [1, 3, 1, true]);
});

test('trying the counter out: pairs made in a row are all kept at "Done"', () => {
  const done = rakaatSummary(touches([[1000, 1200], [1000, 3000], [1000, 1200], [1000, 0]]), 2, 11000);
  assert.deepEqual([done.rakaat, done.sujud, done.odd], [2, 4, false]);
});

test('a hand shading the sensor twice while picking the phone up adds no rakaat', () => {
  const segments = [stand, ...rakaatLight, ...rakaatLight, [200, 40000], [10, 1500], [200, 1500], [10, 1200], [200, 1000]];
  const state = play(segments);
  assert.equal(rakaatSummary(state, 2).rakaat, 3);
  const done = rakaatSummary(state, 2, total(segments) + 1000);
  assert.deepEqual([done.rakaat, done.sujud, done.odd], [2, 4, false]);
});

// ---- Phone under the chest position: more than sujud shades it there ----

test('under a lamp, the bow before the first sujud is not a third sujud, and later bows are not read at all', () => {
  // Room 200 lux. Bowing puts the back between lamp and phone: 80 lux. Sujud: 20 lux.
  const bow = [80, 5000], upright = [200, 3000], down = [20, 5000];
  const first = [[200, 20000], bow, upright, down, upright, down, upright];
  let state = play(first);
  assert.deepEqual([state.sujud, rakaatSummary(state, 2).rakaat, rakaatSummary(state, 2).odd], [2, 1, false]);
  assert.ok(state.threshold < 80, 'the line now sits under the bow');
  const second = [[200, 25000], bow, upright, down, upright, down, [200, 30000]];
  state = play(second, state, total(first));
  const done = rakaatSummary(state, 2, total(first) + total(second));
  assert.deepEqual([done.rakaat, done.sujud, done.odd], [2, 4, false]);
});

test('three shades as dark as each other stay three: nothing is called a bow without a clear difference', () => {
  const state = play([stand, sujud, sit, sujud, sit, sujud, stand]);
  const sum = rakaatSummary(state, 2);
  assert.deepEqual([state.sujud, sum.rakaat, sum.odd], [3, 1, true]);
});

test('a lighter first sujud is not a bow when the third shade comes after standing, not after a sitting', () => {
  // A quick prayer: sujud at 35 lux, then 20 lux, then 14 s of standing and bowing in full light, then the next rak'ah.
  const state = play([stand, [35, 3000], sit, [20, 3000], [200, 14000], [20, 3000], sit, [20, 3000], stand]);
  const sum = rakaatSummary(state, 2);
  assert.deepEqual([state.sujud, sum.rakaat, sum.odd], [4, 2, false]);
});

test('a sitting that keeps part of the light off the phone still separates two sujud', () => {
  // Sitting up reads 120 of 200 lux: not enough to end the shade, yet clearly not sujud (20 lux).
  const state = play([[200, 6000], [20, 5000], [120, 3000], [20, 5000], [200, 5000]]);
  const sum = rakaatSummary(state, 2);
  assert.deepEqual([state.sujud, sum.rakaat, sum.odd], [2, 1, false]);
});

test('a body that shades the phone while standing does not swallow the sujud before and after it', () => {
  // The lamp is behind: standing reads 90-100 lux, sitting 200, sujud 15. After the long sitting of
  // rak'ah 2 the detector has learned 200, so standing itself is a shade, with sujud at both ends.
  const down = [15, 4000], sitUp = [200, 3000];
  const segments = [[100, 4000], [100, 20000], down, sitUp, down, [100, 20000], down, sitUp, down, [200, 30000],
    [90, 20000], down, sitUp, down, [90, 15000], down, sitUp, down, [200, 20000]];
  const state = play(segments);
  const sum = rakaatSummary(state, 4, total(segments));
  assert.deepEqual([sum.rakaat, sum.sujud, sum.odd], [4, 8, false]);
});

test('the proximity sensor staying "near" through a sujud that let light in is no second sujud', () => {
  const state = play([stand, [70, 4000, true], [190, 600, false], [70, 4000, true], stand]);
  assert.equal(state.sujud, 1);
});

test('a head or chest settling deeper inside a dark sujud is still one sujud', () => {
  // 200 -> 30 lux for 4 s, 8 lux for 3 s, 30 lux for 3 s: the darker stretch is part of the same sujud.
  const state = play([stand, [30, 4000], [8, 3000], [30, 3000], sit, sujud, stand]);
  assert.deepEqual([state.sujud, rakaatSummary(state, 2).rakaat], [2, 1]);
});
