/**
 * Decides whether what the phone heard is the dhikr the alarm asks for.
 *
 * Speech recognisers spell Arabic phrases in many ways ("laa ilaaha illallah", "lailahaillallah",
 * "la ilaha ilallah"), and an Arabic recogniser writes them in Arabic script. Both sides are folded to a
 * plain sound skeleton, then the phrase is searched inside the transcript allowing a few slips.
 */

/** Arabic spelling of every dhikr offered in the alarm form, for Arabic-script transcripts. */
export const DZIKIR_ARABIC: Record<string, string> = {
  'Alhamdulillah': 'الحمد لله',
  'Masya Allah': 'ما شاء الله',
  'Ya Rahman, Ya Rahim': 'يا رحمن يا رحيم',
  'Subhanallah': 'سبحان الله',
  'Allahu Akbar': 'الله أكبر',
  'La ilaha illallah': 'لا إله إلا الله',
  'Astaghfirullahal ‘adzim': 'أستغفر الله العظيم',
  'Bismillahirrahmanirrahim': 'بسم الله الرحمن الرحيم',
  'Hasbunallah wa ni‘mal wakil': 'حسبنا الله ونعم الوكيل',
  'La hawla wa la quwwata illa billah': 'لا حول ولا قوة إلا بالله',
  'Allahumma shalli ‘ala Muhammad': 'اللهم صل على محمد',
};

/** Share of the phrase that must be heard correctly. */
export const DZIKIR_MATCH_THRESHOLD = 0.75;

const ARABIC_LETTER = /[ء-ي]/;

/** Latin text folded to a sound skeleton: no case, spaces, marks, double letters or spelling variants. */
export function foldLatin(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z]/g, '')
    .replace(/dz|dh|zh/g, 'z').replace(/sy|sh|ch/g, 's').replace(/ts|th/g, 't').replace(/kh/g, 'h').replace(/gh/g, 'g')
    .replace(/q/g, 'k').replace(/ph|v/g, 'f')
    .replace(/o/g, 'u').replace(/e/g, 'i').replace(/w/g, 'u').replace(/y/g, 'i')
    .replace(/(.)\1+/g, '$1');
}

/** Arabic text without vowel marks, letter variants or spaces. */
export function foldArabic(text: string): string {
  return text.replace(/[ً-ٰٟۖ-ۭـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/[^ء-ي]/g, '')
    .replace(/(.)\1+/g, '$1');
}

/** Fewest edits that turn `target` into some stretch of `text` (words before and after are free). */
export function editsInside(target: string, text: string): number {
  const m = target.length; const n = text.length;
  if (!m) return 0;
  let prev = new Array<number>(n + 1).fill(0);
  for (let i = 1; i <= m; i++) {
    const cur = new Array<number>(n + 1);
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j - 1] + (target[i - 1] === text[j - 1] ? 0 : 1), prev[j] + 1, cur[j - 1] + 1);
    }
    prev = cur;
  }
  return Math.min(...prev);
}

function score(target: string, text: string) {
  if (!target || !text) return 0;
  return Math.max(0, 1 - editsInside(target, text) / target.length);
}

/** How well one transcript matches the phrase, 0 to 1. */
export function dzikirScore(phrase: string, transcript: string): number {
  if (ARABIC_LETTER.test(transcript)) {
    const arabic = DZIKIR_ARABIC[phrase] || (ARABIC_LETTER.test(phrase) ? phrase : '');
    return score(foldArabic(arabic), foldArabic(transcript));
  }
  return score(foldLatin(phrase), foldLatin(transcript));
}

/**
 * Best match among the recogniser's guesses. A guess that is plainly another dhikr from the list (it fits
 * that one better, as "Bismillahirrahmanirrahim" fits better than "Ya Rahman, Ya Rahim") does not count.
 */
export function matchDzikir(phrase: string, transcripts: string[]) {
  let best = { ok: false, score: 0, heard: transcripts[0] || '' };
  for (const heard of transcripts) {
    const value = dzikirScore(phrase, heard);
    if (value <= best.score) continue;
    const other = Object.keys(DZIKIR_ARABIC).some(known => known !== phrase && dzikirScore(known, heard) > value);
    best = { ok: value >= DZIKIR_MATCH_THRESHOLD && !other, score: value, heard };
  }
  return best;
}

/** Recogniser language: Arabic in Arabic, otherwise Indonesian/Malay, which spell these phrases best. */
export function speechLanguage(lang: string) {
  return lang === 'ar' ? 'ar-SA' : lang === 'ms' ? 'ms-MY' : 'id-ID';
}
