import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const sheet = read('src/components/RakaatCounter.tsx');
const assets = read('src/assets.ts');
const ui4 = read('src/i18n-ui4.ts');

/** Width and height of a VP8X WebP (24-bit little-endian, minus one, at bytes 24 and 27). */
function webpSize(path) {
  const art = readFileSync(new URL(`../${path}`, import.meta.url));
  assert.equal(art.subarray(0, 4).toString(), 'RIFF');
  assert.equal(art.subarray(8, 12).toString(), 'WEBP');
  assert.equal(art.subarray(12, 16).toString(), 'VP8X');
  return [art.readUIntLE(24, 3) + 1, art.readUIntLE(27, 3) + 1];
}

test('the chosen prayer and counting mode are solid gold with dark ink, never a blue fill', () => {
  assert.match(sheet, /chip: \{[^}]*backgroundColor: c\.paper, borderWidth: 2, borderColor: c\.paperBorder \}/);
  assert.match(sheet, /chipOn: \{ backgroundColor: c\.gold, borderColor: c\.gold \}/);
  assert.match(sheet, /segmentItem: \{[^}]*backgroundColor: c\.paper, borderWidth: 2, borderColor: c\.paperBorder \}/);
  assert.match(sheet, /segmentOn: \{ backgroundColor: c\.gold, borderColor: c\.gold \}/);
  assert.match(sheet, /color=\{chosen === name \? colors\.goldInk : colors\.onPaper\}/);
  assert.match(sheet, /color=\{mode === item \? colors\.goldInk : colors\.onPaper\}/);
  assert.doesNotMatch(sheet, /chipOn: \{[^}]*brandPrimary/);
  assert.doesNotMatch(sheet, /segmentOn: \{[^}]*brandPrimary/);
  assert.doesNotMatch(sheet, /colors\.onBrandPrimary/);
  assert.match(sheet, /accessibilityState=\{\{ selected: chosen === name \}\}/);
  assert.match(sheet, /accessibilityState=\{\{ selected: mode === item \}\}/);
});

test('each mode has its own guide picture: phone under the chest, and a finger on it in touch mode', () => {
  assert.match(assets, /sujudTouch: require\('\.\.\/assets\/images\/story\/sujud-touch\.webp'\)/);
  assert.match(sheet, /source=\{lightMode \? STORY_ART\.sujud : STORY_ART\.sujudTouch\}/);
  const style = sheet.match(/artImage: \{ width: (\d+), height: (\d+) \}/);
  assert.ok(style, 'artImage has a fixed width and height');
  for (const path of ['assets/images/story/sujud.webp', 'assets/images/story/sujud-touch.webp']) {
    const [width, height] = webpSize(path);
    assert.ok(width > height * 2, `${path}: expected a wide side view, got ${width}×${height}`);
    assert.ok(Math.abs(Number(style[1]) / Number(style[2]) - width / height) < 0.05, `${path} keeps its proportions`);
  }
});

test('a light sensor stuck at 0 lux is reported before the salat; without a front camera finger touch is picked once', () => {
  assert.match(sheet, /if \(illuminance >= 1\) litAt = Date\.now\(\)/);
  assert.match(sheet, /if \(!seen \|\| Date\.now\(\) - litAt < 2500\) return;\s+setLightZero\(true\);/);
  assert.match(sheet, /if \(!frontCamera && !picked\.current && !switched\) \{ switched = true; setMode\('touch'\); \}/);
  assert.match(sheet, /onPress=\{\(\) => \{ picked\.current = true; setMode\(item\); \}\}/);
  assert.match(sheet, /\{sensor && lightZero && <View style=\{s\.warn\} testID="rakaat-light-zero">/);
  assert.match(sheet, /t\(frontCamera \? 'ui4\.rakaat\.cameraSwitch' : 'ui4\.rakaat\.sensorZero'\)/);
  assert.match(sheet, /if \(!sensor \|\| running \|\| lightZero\) return;/);
  assert.equal((ui4.match(/"ui4\.rakaat\.sensorZero": "/g) || []).length, 4);
  assert.match(ui4, /"ui4\.rakaat\.sensorZero": "Sensor cahaya HP ini membaca 0 lux/);
});

test('the prayer screen is readable from standing: large soft-grey count and hints on black', () => {
  assert.match(sheet, /const ink = '#C8C8C8';/);
  assert.match(sheet, /const soft = '#9A9A9A';/);
  assert.match(sheet, /testID="rakaat-count" size=\{96\} weight="800" color=\{view\.complete \? doneInk : ink\}/);
  assert.match(sheet, /<T size=\{15\} color=\{view\.tooDark \|\| cameraFailed \? doneInk : soft\}/);
  assert.match(sheet, /<T size=\{15\} weight="700" color=\{soft\}>\{t\('ui9\.rk\.done'\)\}/);
  assert.match(sheet, /backgroundColor: '#000'/);
  // The old near-invisible greys are gone.
  assert.doesNotMatch(sheet, /#2E2E2E|#262626|#1C1C1C|const dim = '#3A3A3A'/);
});
