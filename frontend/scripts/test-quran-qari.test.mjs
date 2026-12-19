// Mishary Rashid Alafasy plays until the user picks another reciter; the pick is then kept.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, 'src/quran-qari.ts');
const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const mod = { exports: {} };
vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename: file })(() => { throw new Error('no imports'); }, mod, mod.exports);
const { pickQari, orderQari, isAlafasy, DEFAULT_QARI_ID } = mod.exports;

const url = folder => `https://cdn.equran.id/audio-full/${folder}/001.mp3`;
const EQURAN = [
  { id: '01', url: url('Abdullah-Al-Juhany') }, { id: '02', url: url('Abdul-Muhsin-Al-Qasim') },
  { id: '03', url: url('Abdurrahman-as-Sudais') }, { id: '04', url: url('Ibrahim-Al-Dossari') },
  { id: '05', url: url('Misyari-Rasyid-Al-Afasi') }, { id: '06', url: url('Yasser-Al-Dosari') },
];

test('a first open plays Alafasy, not the first reciter in the list', () => {
  assert.equal(pickQari(EQURAN, undefined).id, '05');
  assert.equal(pickQari(EQURAN, null).id, '05');
  assert.equal(pickQari(EQURAN, DEFAULT_QARI_ID).id, '05', 'the server default');
});

test('the reciter the user picked last is kept', () => {
  assert.equal(pickQari(EQURAN, '03').id, '03');
  assert.equal(pickQari(EQURAN, '06').id, '06');
});

test('Alafasy is found by the audio link even if equran.id renumbers reciters', () => {
  const renumbered = [{ id: '01', url: url('Misyari-Rasyid-Al-Afasi') }, { id: '05', url: url('Yasser-Al-Dosari') }];
  assert.equal(pickQari(renumbered, undefined).id, '01');
  assert.equal(isAlafasy('05', url('Yasser-Al-Dosari')), false);
  assert.equal(pickQari([{ id: '02', url: url('Abdul-Muhsin-Al-Qasim') }], '05').id, '02', 'a surah without Alafasy falls back to what there is');
  assert.equal(pickQari([], '05'), undefined);
});

test('Alafasy\'s chip comes first; the rest keep equran.id\'s order', () => {
  assert.deepEqual(orderQari(EQURAN).map(o => o.id), ['05', '01', '02', '03', '04', '06']);
});

test('the reader saves only a pick the user made', () => {
  const quran = readFileSync(path.join(root, 'src/screens/Quran.tsx'), 'utf8');
  assert.match(quran, /const selected = pickQari\(options, settings\.quran_qari_id\);/);
  assert.equal((quran.match(/quran_qari_id: /g) || []).length, 1, 'quran_qari_id is written in one place');
  assert.match(quran, /const changeQari = \(id: string\) => \{ setSelectedQari\(id\); void updateSettings\(\{ quran_qari_id: id \}\);/);
  const server = readFileSync(path.join(root, '../backend/server.py'), 'utf8');
  assert.match(server, /quran_qari_id: str = Field\(default='05'/);
});

test('the next and previous surah are read by the same reciter', () => {
  const { surahAudioUrl, neighbourTrack, LAST_SURAH } = mod.exports;
  const names = { 1: 'Al-Fatihah', 2: 'Al-Baqarah', 113: 'Al-Falaq', 114: 'An-Nas' };
  const nameOf = n => names[n];
  assert.equal(surahAudioUrl(url('Misyari-Rasyid-Al-Afasi').replace('001', '002'), 1), url('Misyari-Rasyid-Al-Afasi'));
  assert.equal(surahAudioUrl('https://cdn.equran.id/audio-full/Yasser-Al-Dosari/009.mp3', 114), 'https://cdn.equran.id/audio-full/Yasser-Al-Dosari/114.mp3');
  assert.equal(surahAudioUrl('https://example.invalid/five.mp3', 2), null, 'a link equran.id did not make');
  assert.equal(surahAudioUrl(url('Abdullah-Al-Juhany'), LAST_SURAH + 1), null);
  const fatihah = { surah: 1, name: 'Al-Fatihah', qariId: '05', qari: 'Misyari Rasyid Alafasy', url: url('Misyari-Rasyid-Al-Afasi') };
  assert.deepEqual(neighbourTrack(fatihah, 1, nameOf), { ...fatihah, surah: 2, name: 'Al-Baqarah', url: 'https://cdn.equran.id/audio-full/Misyari-Rasyid-Al-Afasi/002.mp3' });
  assert.equal(neighbourTrack(fatihah, -1, nameOf), null, 'nothing before Al-Fatihah');
  const nas = { ...fatihah, surah: 114, name: 'An-Nas', url: 'https://cdn.equran.id/audio-full/Misyari-Rasyid-Al-Afasi/114.mp3' };
  assert.equal(neighbourTrack(nas, 1, nameOf), null, 'An-Nas ends the Qur\'an');
  assert.equal(neighbourTrack(nas, -1, nameOf).name, 'Al-Falaq');
});

test('murottal times show hours for the long surahs', () => {
  const { audioClock } = mod.exports;
  assert.equal(audioClock(0), '0:00');
  assert.equal(audioClock(48.7), '0:48');
  assert.equal(audioClock(725), '12:05');
  assert.equal(audioClock(7539), '2:05:39', 'Al-Baqarah, not "125:39"');
  assert.equal(audioClock(NaN), '0:00');
  assert.equal(audioClock(-3), '0:00');
});
