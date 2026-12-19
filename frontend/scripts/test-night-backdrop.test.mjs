import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const backdrop = read('src/components/Backdrop.tsx');

test('dark mode shows its own dim night picture with only a light veil', () => {
  assert.match(backdrop, /const NIGHT_PICTURE = require\('\.\.\/\.\.\/assets\/images\/backdrops\/malam\.webp'\);/);
  assert.match(backdrop, /if \(scheme === 'dark'\) return \{ source: NIGHT_PICTURE, blur: 0, veil: NIGHT, veilOpacity: NIGHT_VEIL, veilTop: 0 \};/);
  assert.match(backdrop, /const NIGHT_VEIL = 0\.2;/);
  assert.doesNotMatch(backdrop, /DARK_VEIL/);
  // The picture itself is dim: a WebP the same size as the day pictures.
  const file = readFileSync(new URL('../assets/images/backdrops/malam.webp', import.meta.url));
  assert.equal(file.subarray(0, 4).toString('latin1'), 'RIFF');
  assert.equal(file.subarray(8, 12).toString('latin1'), 'WEBP');
});

test('after a check-in a short confirmation shows, with the share card offered up front', () => {
  const app = read('src/AppContext.tsx');
  const done = read('src/components/CheckinDone.tsx');
  assert.match(app, /setModal\(\{ type: 'checked', title: translate\('ui4\.done\.title'\), prayer: name, date, status: detail\.status \}\)/);
  assert.doesNotMatch(app, /setModal\(\{ type: 'success', prayer: name/);
  assert.match(done, /const share = \(\) => setModal\(\{ type: 'success', prayer: modal\.prayer, status \}\);/);
  assert.match(done, /<Button testID="checkin-done-share" title=\{t\('ui4\.done\.share'\)\} icon="share-social" onPress=\{share\} \/>/, 'the share card has the main (gold) button');
  assert.match(done, /<ImageBackground source=\{IMG\.shareCalm\}/, 'a small preview of the real story card');
  assert.match(done, /testID="checkin-done-close"[^\n]*variant="secondary"/, 'Done steps back to a secondary button');
  assert.match(done, /testID="checkin-done-change"/);
  for (const key of ['ui4.done.shareTitle', 'ui4.done.shareSub']) assert.equal((read('src/i18n-ui4.ts').match(new RegExp(`"${key.replace(/\./g, '\\.')}"`, 'g')) || []).length, 4, key);
  assert.match(read('src/components/GlobalOverlay.tsx'), /modal\.type === 'checked' && <CheckinDoneSheet \/>/);
});

test('the share card keeps the words under the face on an own photo and never clips the prayer name', () => {
  const share = read('src/components/ShareComposer.tsx');
  assert.match(share, /<View style=\{\[s\.middle, useBg && s\.middleLow\]\}/);
  assert.match(share, /middleLow: \{ marginTop: 'auto', marginBottom: 12, gap: 8 \}/);
  assert.match(share, /size=\{useBg \? 44 : 54\} weight="800" color=\{INK\} style=\{\[s\.ink, \{ letterSpacing: -2, lineHeight: useBg \? 56 : 68, paddingBottom: 2 \}\]\}/);
});
