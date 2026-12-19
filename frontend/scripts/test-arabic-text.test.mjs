// The Quran's ruku' mark (U+08D6 after the last verse of a ruku') is shown, never removed: the app's Amiri carries a glyph for it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => readFileSync(path.join(root, relative), 'utf8');

// Smallest cmap reader: is a BMP code point mapped by a format 4 subtable (platform 3, encoding 1)?
function fontHas(file, codePoint) {
  const b = readFileSync(path.join(root, file));
  const tables = b.readUInt16BE(4);
  let cmap = -1;
  for (let i = 0; i < tables; i++) if (b.toString('latin1', 12 + i * 16, 16 + i * 16) === 'cmap') cmap = b.readUInt32BE(12 + i * 16 + 8);
  assert.ok(cmap > 0, 'cmap table');
  const count = b.readUInt16BE(cmap + 2);
  for (let i = 0; i < count; i++) {
    const rec = cmap + 4 + i * 8;
    if (b.readUInt16BE(rec) !== 3 || b.readUInt16BE(rec + 2) !== 1) continue;
    const sub = cmap + b.readUInt32BE(rec + 4);
    if (b.readUInt16BE(sub) !== 4) continue;
    const segs = b.readUInt16BE(sub + 6) / 2;
    const ends = sub + 14, starts = ends + segs * 2 + 2, deltas = starts + segs * 2, offsets = deltas + segs * 2;
    for (let s = 0; s < segs; s++) {
      const end = b.readUInt16BE(ends + s * 2), start = b.readUInt16BE(starts + s * 2);
      if (codePoint < start || codePoint > end) continue;
      const delta = b.readInt16BE(deltas + s * 2), ro = b.readUInt16BE(offsets + s * 2);
      if (!ro) return ((codePoint + delta) & 0xffff) !== 0;
      const glyph = b.readUInt16BE(offsets + s * 2 + ro + (codePoint - start) * 2);
      return glyph !== 0;
    }
  }
  return false;
}

test('Amiri draws the ruku mark, so the verse text is shown whole', () => {
  assert.ok(fontHas('assets/fonts/Amiri.ttf', 0x08d6), 'U+08D6 ARABIC SMALL HIGH AIN');
  assert.ok(fontHas('assets/fonts/Amiri.ttf', 0x0639), 'the ain it is drawn from');
  assert.match(read('assets/fonts/AMIRI-NOTE.md'), /U\+08D6 ARABIC SMALL HIGH AIN/);
});

test('nothing strips characters from the Quran text', () => {
  assert.equal(existsSync(path.join(root, 'src/arabic-text.ts')), false);
  for (const file of ['src/components/ui.tsx', 'src/AppContext.tsx', 'src/lock-verse.ts', 'src/components/ShareComposer.tsx', 'src/screens/Quran.tsx', 'src/screens/Home.tsx']) {
    assert.doesNotMatch(read(file), /u08D6|cleanArabic|cleanVerse/i, file);
  }
});

test('the lock-screen picture draws the verse with the same Amiri', () => {
  const kt = read('modules/azam-blocker/android/src/main/java/com/azam/blocker/AzamLockVerse.kt');
  assert.match(kt, /Typeface\.createFromAsset\(context\.assets, "fonts\/Amiri\.ttf"\)/);
  assert.equal(kt.match(/render\(config, verse, \w+, \w+, arabicFace\(context\)\)/g)?.length, 2);
  assert.match(kt, /typeface = arabicFace \}/);
});
