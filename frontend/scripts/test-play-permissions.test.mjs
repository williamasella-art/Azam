// Google Play permission policy: nothing the app does not use, photos only through the system picker.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => readFileSync(path.join(root, relative), 'utf8');

test('unused or policy-restricted permissions are removed from the Android build', () => {
  const config = read('app.config.ts');
  const blocked = config.match(/blockedPermissions: \[([^\]]*)\]/)?.[1] || '';
  for (const name of ['ACTIVITY_RECOGNITION', 'READ_MEDIA_IMAGES', 'READ_MEDIA_VIDEO', 'SYSTEM_ALERT_WINDOW']) {
    assert.ok(blocked.includes(`'android.permission.${name}'`), `${name} is blocked`);
  }
  const requested = config.match(/\n\s*permissions: \[([^\]]*)\]/)?.[1] || '';
  assert.doesNotMatch(requested, /READ_MEDIA|ACTIVITY_RECOGNITION|SYSTEM_ALERT_WINDOW/);
});

test('Android never asks for photo access: the system photo picker needs none', () => {
  const settings = read('src/screens/Settings.tsx');
  assert.match(settings, /if \(Platform\.OS === 'ios'\) \{\n\s*let permission = await ImagePicker\.getMediaLibraryPermissionsAsync\(\);/);
  const share = read('src/components/ShareComposer.tsx');
  assert.match(share, /if \(Platform\.OS !== 'web' && \(camera \|\| Platform\.OS === 'ios'\)\) \{/);
});

test('Google Play reviewers reach Pro through a hidden code field (five taps on Version)', () => {
  const settings = read('src/screens/Settings.tsx');
  assert.match(settings, /versionTaps\.current\.length >= 5\) \{ versionTaps\.current = \[\]; setModal\(\{ type: 'review-access'/);
  assert.match(settings, /testID="settings-version-button"[^\n]*onPress=\{openVersion\}/);
  const overlay = read('src/components/GlobalOverlay.tsx');
  assert.match(overlay, /api\('\/review-access', \{ code: code\.trim\(\) \}, 'POST'/);
  assert.match(overlay, /modal\.type === 'review-access' && <ReviewAccessSheet \/>/);
  const strings = read('src/i18n-ui6.ts');
  for (const key of ['ui9.review.title', 'ui9.review.hint', 'ui9.review.placeholder', 'ui9.review.submit', 'ui9.review.done', 'ui9.review.failed']) {
    assert.equal(strings.split(`"${key}":`).length - 1, 4, `${key} in id, en, ms and ar`);
  }
});
