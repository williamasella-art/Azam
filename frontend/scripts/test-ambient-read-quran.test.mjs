// "Suasana tenang" can take the user straight to the Qur'an with the calm sound still playing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const card = readFileSync(path.join(root, 'src/components/AmbientCard.tsx'), 'utf8');
const i18n = readFileSync(path.join(root, 'src/i18n-ui6.ts'), 'utf8');

test('the calm sounds sheet opens the Qur\'an without stopping or choosing a sound for the user', () => {
  assert.match(card, /const readQuran = \(\) => \{ setQuranGuide\('pick'\); setModal\(null\); go\('quran'\); \};/);
  assert.doesNotMatch(card, /toggle\('rain'\)/);
  assert.match(card, /testID="ambient-read-quran"/); assert.match(card, /!compact && !reading &&/);
  assert.doesNotMatch(card.slice(card.indexOf('const readQuran')), /^\s*stop\(\)/m);
  for (const key of ['ui10.amb.read', 'ui10.amb.readOnly', 'ui10.amb.pickFirst']) assert.equal((i18n.match(new RegExp(`"${key}":`, 'g')) || []).length, 4, key);
});

test('a two-step guide follows: pick a surah (Al-Fatihah suggested), then the reader spotlights the sound button', () => {
  const quran = readFileSync(path.join(root, 'src/screens/Quran.tsx'), 'utf8');
  // Step 1 is a spotlight on the Al-Fatihah row (like the sound button in step 2), never a card in the list header:
  // adding and removing that card left the bookmark/download row with a stale width on Android.
  assert.match(quran, /guide === 'pick' && pickSpot && <GuideSpotlight rect=\{pickSpot\}/);
  assert.match(quran, /okLabel=\{t\('ui10\.guide\.skip'\)\} onClose=\{endPick\} onPress=\{openFatihah\}/);
  assert.match(quran, /const openFatihah = \(\) => \{ setPickSpot\(null\); setQuranGuide\('sound'\); read\(1\); \};/);
  assert.match(quran, /rowRef=\{item\.nomor === 1 \? fatihahRef : undefined\}/);
  assert.match(quran, /const header = listHeader;/);
  assert.doesNotMatch(quran, /<Card testID="quran-guide-pick"/);
  assert.match(quran, /spot=\{guide === 'pick' && item\.nomor === 1\}/);
  assert.match(quran, /if \(getQuranGuide\(\) === 'pick'\) setQuranGuide\('sound'\)/);
  assert.match(quran, /guide === 'sound' && spot && <GuideSpotlight/);
  // The reader's sound and "Aa" buttons are pale gold, never blue.
  assert.match(quran, /toolButton: \{[^}]*backgroundColor: c\.actionSoft/);
  for (const key of ['ui10.guide.step', 'ui10.guide.pick', 'ui10.guide.sound', 'ui10.guide.ok']) assert.equal((i18n.match(new RegExp(`"${key}":`, 'g')) || []).length, 4, key);
});

test('every reciter is listed by name, taken from the equran.id audio link', () => {
  const quran = readFileSync(path.join(root, 'src/screens/Quran.tsx'), 'utf8');
  assert.match(quran, /'Abdurrahman-as-Sudais': 'Abdurrahman As-Sudais'/);
  assert.match(quran, /if \(isAlafasy\(id, url\)\) return translate\('ui2\.quran\.alafasy'/);
  assert.match(readFileSync(path.join(root, 'src/quran-qari.ts'), 'utf8'), /const ALAFASY_FOLDER = 'Misyari-Rasyid-Al-Afasi';/);
  assert.match(quran, /label: qariName\(id, String\(url\), lang\)/);
});
