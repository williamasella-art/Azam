/**
 * Which reciter plays. Mishary Rashid Alafasy until the user picks another one; the pick is saved in settings
 * (quran_qari_id) and kept from then on. equran.id names each reciter only in the audio link
 * (".../audio-full/Misyari-Rasyid-Al-Afasi/001.mp3"), so Alafasy is found by that folder, not by a number.
 */
export type QariOption = { id: string; url: string };

const ALAFASY_FOLDER = 'Misyari-Rasyid-Al-Afasi';
/** equran.id's number for Alafasy, and the server's default for quran_qari_id. */
export const DEFAULT_QARI_ID = '05';

export function qariFolder(url: string): string {
  return /audio-full\/([^/]+)\//.exec(url)?.[1] || '';
}

export function isAlafasy(id: string, url: string): boolean {
  const folder = qariFolder(url);
  return folder === ALAFASY_FOLDER || (!folder && id === DEFAULT_QARI_ID);
}

/** The default reciter first, so its chip is in view; the others keep equran.id's order. */
export function orderQari<T extends QariOption>(options: T[]): T[] {
  return [...options.filter(o => isAlafasy(o.id, o.url)), ...options.filter(o => !isAlafasy(o.id, o.url))];
}

/** The saved pick when this surah has it; otherwise Alafasy; otherwise the first reciter there is. */
export function pickQari<T extends QariOption>(options: T[], savedId?: string | null): T | undefined {
  return options.find(o => o.id === savedId) || options.find(o => isAlafasy(o.id, o.url)) || options[0];
}

export const LAST_SURAH = 114;

/** The same reciter's recording of another surah: equran.id names each file by surah number (".../Misyari-Rasyid-Al-Afasi/002.mp3"). */
export function surahAudioUrl(url: string, surah: number): string | null {
  if (!Number.isInteger(surah) || surah < 1 || surah > LAST_SURAH) return null;
  const match = /^(.*\/audio-full\/[^/]+\/)\d{3}(\.mp3(?:[?#].*)?)$/.exec(url);
  return match ? `${match[1]}${String(surah).padStart(3, '0')}${match[2]}` : null;
}

/**
 * The surah before (-1) or after (+1) a murottal track, read by the same reciter: what plays when a surah ends
 * or Previous/Next is pressed. Null before Al-Fatihah and after An-Nas, or for a link equran.id did not make.
 */
export function neighbourTrack<T extends { surah: number; name: string; url: string }>(track: T, step: 1 | -1, nameOf: (surah: number) => string | undefined): T | null {
  const surah = track.surah + step; const url = surahAudioUrl(track.url, surah); const name = nameOf(surah);
  return url && name ? { ...track, surah, name, url } : null;
}

/** A murottal time: "0:48", "12:05", or with hours for the long surahs ("2:05:39" for Al-Baqarah). */
export function audioClock(seconds: number): string {
  const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const hours = Math.floor(total / 3600); const minutes = Math.floor((total % 3600) / 60); const rest = String(total % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}
