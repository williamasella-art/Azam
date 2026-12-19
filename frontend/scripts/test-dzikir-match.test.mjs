// The dzikir alarm turns off only when the chosen phrase was heard.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function loadTs(relative) {
  const code = ts.transpileModule(readFileSync(path.join(root, relative), 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(code, { module, exports: module.exports, require: name => { throw new Error(`Unexpected dependency: ${name}`); } });
  return module.exports;
}
const m = loadTs('src/dzikir-match.ts');
const form = readFileSync(path.join(root, 'src/components/FormSheets.tsx'), 'utf8');
const DZIKIR = JSON.parse(form.match(/export const DZIKIR = (\[[^\]]+\])/)[1].replace(/'/g, '"'));

// Spellings a recogniser really produces for each phrase (Indonesian and Arabic models).
const HEARD = {
  'Alhamdulillah': ['alhamdulillah', 'Alhamdulilah', 'al hamdu lillah', 'الحمد لله'],
  'Masya Allah': ['masyaallah', 'Masya Allah', 'masha allah', 'ما شاء الله'],
  'Ya Rahman, Ya Rahim': ['ya rahman ya rahim', 'yarohman yarohim', 'يا رحمن يا رحيم'],
  'Subhanallah': ['subhanallah', 'subhanalloh', 'Subhan Allah', 'سبحان الله'],
  'Allahu Akbar': ['allahu akbar', 'Allahuakbar', 'allohu akbar', 'الله أكبر'],
  'La ilaha illallah': ['la ilaha illallah', 'laa ilaaha illallaah', 'lailahaillallah', 'laila hailallah', 'la ilaha ilallah', 'لا إله إلا الله'],
  'Astaghfirullahal ‘adzim': ['astaghfirullahal adzim', 'astagfirullah hal adzim', 'astaghfirullahaladzim', 'أستغفر الله العظيم'],
  'Bismillahirrahmanirrahim': ['bismillahirrahmanirrahim', 'bismillah ir rahman ir rahim', 'bismillahirohmanirohim', 'بسم الله الرحمن الرحيم'],
  'Hasbunallah wa ni‘mal wakil': ['hasbunallah wanikmal wakil', 'hasbunallah wa nimal wakil', 'حسبنا الله ونعم الوكيل'],
  'La hawla wa la quwwata illa billah': ['laa haula walaa quwwata illaa billah', 'la hawla wala quwwata illa billah', 'لا حول ولا قوة إلا بالله'],
  'Allahumma shalli ‘ala Muhammad': ['allahumma sholli ala muhammad', 'allahumma salli ala muhammad', 'اللهم صل على محمد'],
};

test('every alarm dzikir has an Arabic spelling and test speech', () => {
  for (const phrase of DZIKIR) {
    assert.ok(m.DZIKIR_ARABIC[phrase], `Arabic for ${phrase}`);
    assert.ok(HEARD[phrase], `samples for ${phrase}`);
  }
});

test('common recogniser spellings turn the alarm off', () => {
  for (const [phrase, samples] of Object.entries(HEARD)) {
    for (const heard of samples) {
      const result = m.matchDzikir(phrase, [heard]);
      assert.ok(result.ok, `${phrase} ← "${heard}" scored ${result.score.toFixed(2)}`);
    }
  }
});

test('words around the phrase do not matter', () => {
  assert.ok(m.matchDzikir('La ilaha illallah', ['eh la ilaha illallah ya']).ok);
  assert.ok(m.matchDzikir('Subhanallah', ['hmm', 'oke subhanallah']).ok);
});

test('another dzikir does not turn the alarm off', () => {
  for (const phrase of DZIKIR) {
    for (const [other, samples] of Object.entries(HEARD)) {
      if (other === phrase) continue;
      for (const heard of samples) {
        const result = m.matchDzikir(phrase, [heard]);
        assert.ok(!result.ok, `${phrase} must not accept "${heard}" (${result.score.toFixed(2)})`);
      }
    }
  }
});

test('ordinary speech and silence do not turn the alarm off', () => {
  const noise = ['', 'matikan alarm', 'selamat pagi', 'halo', 'astaga', 'allah', 'lima menit lagi', 'stop', 'ya ampun'];
  for (const phrase of DZIKIR) for (const heard of noise) assert.ok(!m.matchDzikir(phrase, [heard]).ok, `${phrase} ← "${heard}"`);
});

test('the recogniser speaks Arabic in Arabic and Indonesian otherwise', () => {
  assert.equal(m.speechLanguage('ar'), 'ar-SA');
  assert.equal(m.speechLanguage('ms'), 'ms-MY');
  assert.equal(m.speechLanguage('id'), 'id-ID');
  assert.equal(m.speechLanguage('en'), 'id-ID');
});
