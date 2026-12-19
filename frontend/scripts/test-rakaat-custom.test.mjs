import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const sheet = read('src/components/RakaatCounter.tsx');
const ui4 = read('src/i18n-ui4.ts');

test('a sunnah or other prayer takes a count the user sets, from 1 to 20', () => {
  assert.match(sheet, /const CUSTOM_MAX = 20;/);
  assert.match(sheet, /const \[customCount, setCustomCount\] = useState\(2\);/);
  assert.match(sheet, /const target = chosen === CUSTOM \? customCount : RAKAAT_TARGET\[chosen\] \|\| 4;/);
  assert.match(sheet, /testID="rakaat-prayer-custom" onPress=\{\(\) => setChosen\(CUSTOM\)\} style=\{\[s\.chip, chosen === CUSTOM && s\.chipOn\]\}/);
  assert.match(sheet, /\{chosen === CUSTOM && <View style=\{s\.stepper\} testID="rakaat-custom-count">/);
  assert.match(sheet, /disabled=\{customCount <= 1\} onPress=\{\(\) => setCustomCount\(n => Math\.max\(1, n - 1\)\)\}/);
  assert.match(sheet, /disabled=\{customCount >= CUSTOM_MAX\} onPress=\{\(\) => setCustomCount\(n => Math\.min\(CUSTOM_MAX, n \+ 1\)\)\}/);
  // Secondary buttons are solid pale gold, never see-through.
  assert.match(sheet, /stepButton: \{[^}]*backgroundColor: c\.actionSoft \}/);
});

test('the session counts to the chosen number and the result never logs a custom prayer as a fardhu', () => {
  assert.match(sheet, /prayer=\{chosen\} target=\{target\}/);
  assert.doesNotMatch(sheet, /const target = RAKAAT_TARGET\[chosen\] \|\| 4;\s+const finish/);
  assert.match(sheet, /onEnd\(\{ prayer: chosen, target, rakaat: summary\.rakaat,/);
  assert.match(sheet, /result\.rakaat !== result\.target && .*t\('rakaat\.mismatch', \{ n: result\.target \}\)/);
  assert.match(sheet, /\{result\.prayer === CUSTOM \? <Button testID="rakaat-close-button" title=\{t\('ui9\.rk\.done'\)\} icon="checkmark-circle" onPress=\{\(\) => setModal\(null\)\}/);
  for (const key of ['custom', 'customCount', 'customSub', 'less', 'more']) {
    assert.equal((ui4.match(new RegExp(`"ui4\\.rakaat\\.${key}": "`, 'g')) || []).length, 4, key);
  }
  assert.match(ui4, /"ui4\.rakaat\.custom": "Sunah \/ lainnya"/);
});
