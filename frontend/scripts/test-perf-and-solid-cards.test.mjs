// Guards two fixes that are easy to undo by accident.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => readFileSync(path.join(root, relative), 'utf8');

test('Reanimated updates transform/opacity on Android without a shadow-tree commit per frame', () => {
  // Without it every animation frame (the Qibla needle, decorative loops) re-commits the whole
  // React tree on the main thread: 35-85% CPU measured on a Xiaomi 11T, and taps queue behind it.
  const flags = JSON.parse(read('package.json')).reanimated?.staticFeatureFlags ?? {};
  assert.equal(flags.ANDROID_SYNCHRONOUSLY_UPDATE_UI_PROPS, true);
  assert.notEqual(flags.ENABLE_SHARED_ELEMENT_TRANSITIONS, true, 'cannot be combined with synchronous UI props');
});

test('the Pro plan and trial cards are solid, not a see-through tint over the backdrop', () => {
  const source = read('src/screens/Settings.tsx');
  for (const name of ['planItem', 'planOn', 'trialCard']) {
    const style = source.match(new RegExp(`\\b${name}: \\{[^}]*\\}`))?.[0];
    assert.ok(style, name);
    assert.doesNotMatch(style, /goldSoft|glass|brandSecondary|c\.surface\b/, `${name}: ${style}`);
  }
});
