// Pre-adhan verse cards: stable per prayer slot and complete in every language.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, 'src/ayat-cards.ts');
const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const mod = { exports: {} };
vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename: file })(() => ({}), mod, mod.exports);
const { AYAT_CARDS, ayatFor, ayatText, ayatRef } = mod.exports;

test('every card has Arabic and all three translations', () => {
  assert.ok(AYAT_CARDS.length >= 10);
  for (const card of AYAT_CARDS) {
    assert.ok(card.arabic.length > 10, `${card.s}:${card.a} arabic`);
    for (const lang of ['id', 'en', 'ms']) assert.ok(card.tr[lang].length > 10, `${card.s}:${card.a} ${lang}`);
    assert.doesNotMatch(card.tr.ms, /\w"\w/);
  }
});

test('the same prayer slot always shows the same verse, and slots vary', () => {
  assert.equal(ayatFor('2026-12-14:Zuhur'), ayatFor('2026-12-14:Zuhur'));
  const picks = new Set(['Subuh', 'Zuhur', 'Asar', 'Magrib', 'Isya'].map(p => ayatFor(`2026-12-14:${p}`).a));
  assert.ok(picks.size >= 3);
});

test('matches the native picker (31-hash, unsigned 32-bit)', () => {
  // Mirror of AyatCards.pick in BlockerStore.kt.
  const seed = '2026-12-14:Asar';
  let hash = 0n;
  for (const ch of seed) hash = (hash * 31n + BigInt(ch.charCodeAt(0))) & 0xFFFFFFFFn;
  assert.equal(ayatFor(seed), AYAT_CARDS[Number(hash % BigInt(AYAT_CARDS.length))]);
});

test('Arabic readers get the verse itself, others a translation and reference', () => {
  const card = AYAT_CARDS[0];
  assert.equal(ayatText(card, 'ar'), card.arabic);
  assert.equal(ayatText(card, 'en'), card.tr.en);
  assert.match(ayatRef(card, 'id'), /^QS .+ \d+:\d+$/);
});
