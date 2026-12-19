// The calm-sounds cat: on Android a layer that turns about a transformOrigin vanished while Reanimated turned it
// (the left ear went missing on every flick, the tail tip nearly all the time), so the turning layers pivot by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cat = readFileSync(path.join(root, 'src/components/AnimatedCat.tsx'), 'utf8');
const layer = testID => cat.slice(cat.indexOf(`testID="${testID}"`), cat.indexOf('>', cat.indexOf(`testID="${testID}"`)));

test('the ear and tail tip turn about their joint without transformOrigin', () => {
  for (const [testID, style] of [['cat-ear', 'earStyle'], ['cat-tail-tip', 'tailStyle']]) {
    assert.ok(cat.includes(`testID="${testID}"`), `${testID} layer exists`);
    assert.doesNotMatch(layer(testID), /transformOrigin/, `${testID} has no transformOrigin`);
    assert.match(layer(testID), new RegExp(`\\b${style}\\]`), `${testID} uses ${style}`);
  }
  // shift to the joint, turn, shift back
  assert.match(cat, /const earStyle = useAnimatedStyle\(\(\) => \(\{ transform: \[\{ translateX: EAR_JOINT\.x \* u \}, \{ translateY: EAR_JOINT\.y \* u \}, \{ rotate: `\$\{-ear\.value \* 16\}deg` \}, \{ translateX: -EAR_JOINT\.x \* u \}, \{ translateY: -EAR_JOINT\.y \* u \}\] \}\)\);/);
  assert.match(cat, /const tailStyle = useAnimatedStyle\(\(\) => \(\{ transform: \[\{ translateX: TAIL_JOINT\.x \* u \}, \{ translateY: TAIL_JOINT\.y \* u \}, \{ rotate: `\$\{tail\.value \* 9\}deg` \}, \{ translateX: -TAIL_JOINT\.x \* u \}, \{ translateY: -TAIL_JOINT\.y \* u \}\] \}\)\);/);
});

test('the joints sit where the old transformOrigins put them', () => {
  const joint = name => { const m = cat.match(new RegExp(`const ${name} = \\{ x: ([^,]+), y: ([^}]+) \\}`)); return { x: Function(`return ${m[1]}`)(), y: Function(`return ${m[2]}`)() }; };
  const ear = joint('EAR_JOINT'); const tail = joint('TAIL_JOINT');
  // old ear origin: 53.57% 75% of a 14 x 18 layer; old tail origin: 80% 65.9% of a 20 x 17 layer (offsets from the centre)
  assert.ok(Math.abs(ear.x - (0.5357 * 14 - 7)) < 0.01 && Math.abs(ear.y - (0.75 * 18 - 9)) < 0.01, JSON.stringify(ear));
  assert.ok(Math.abs(tail.x - (0.8 * 20 - 10)) < 0.01 && Math.abs(tail.y - (0.6588 * 17 - 8.5)) < 0.01, JSON.stringify(tail));
});
