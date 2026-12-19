import { api } from '@/src/api';
import { storage } from '@/src/utils/storage';
import { dateKeyAddDays } from '@/src/utils/dateKeys';
import { configureLockVerse, previewLockVerse } from '@/modules/azam-blocker/src';

/**
 * "Ayat di layar kunci": the day's verse drawn as the lock-screen wallpaper (Android phones have no
 * lock-screen widgets). The phone keeps a week of verses so it can change the picture after midnight on its own.
 * `notify` sends the same verse as a quiet daily notification instead (or as well): it shows on every phone's
 * lock screen, also where the phone puts its own pictures there (Xiaomi Carousel Wallpaper).
 */
export type LockVerseDesign = 'verse' | 'translation' | 'arabic';
export type LockVersePosition = 'top' | 'middle' | 'bottom';
export type LockVerseTheme = 'night' | 'dawn' | 'sand';
export type LockVerseConfig = { enabled: boolean; notify: boolean; design: LockVerseDesign; position: LockVersePosition; theme: LockVerseTheme };
export type LockVerseItem = { date: string; arab: string; text: string; ref: string };

export const LOCK_VERSE_DESIGNS: LockVerseDesign[] = ['verse', 'translation', 'arabic'];
export const LOCK_VERSE_POSITIONS: LockVersePosition[] = ['top', 'middle', 'bottom'];
export const LOCK_VERSE_THEMES: LockVerseTheme[] = ['night', 'dawn', 'sand'];
export const DEFAULT_LOCK_VERSE: LockVerseConfig = { enabled: false, notify: false, design: 'verse', position: 'middle', theme: 'night' };
export const LOCK_VERSE_DAYS = 7;

const configKey = (userId: string) => `lock-verse:${userId}`;
const syncKey = (userId: string) => `lock-verse-sync:${userId}`;

/** The phone's own date (the wallpaper changes at the phone's midnight). */
export function localDateKey(value = new Date()) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

function pick<T extends string>(value: unknown, list: readonly T[], fallback: T): T {
  return list.includes(value as T) ? (value as T) : fallback;
}

export async function getLockVerse(userId: string): Promise<LockVerseConfig> {
  let saved: Partial<LockVerseConfig> | null = null;
  try { saved = JSON.parse(await storage.getItem<string>(configKey(userId), '') || 'null'); } catch { saved = null; }
  return {
    enabled: saved?.enabled === true,
    notify: saved?.notify === true,
    design: pick(saved?.design, LOCK_VERSE_DESIGNS, DEFAULT_LOCK_VERSE.design),
    position: pick(saved?.position, LOCK_VERSE_POSITIONS, DEFAULT_LOCK_VERSE.position),
    theme: pick(saved?.theme, LOCK_VERSE_THEMES, DEFAULT_LOCK_VERSE.theme),
  };
}

export function verseItem(date: string, verse: any): LockVerseItem | null {
  if (!verse?.teksArab && !verse?.teksIndonesia) return null;
  const ref = verse.surah ? `QS. ${verse.surah} ${verse.number ?? ''}${verse.number ? ':' : ''}${verse.nomorAyat ?? ''}` : '';
  return { date, arab: String(verse.teksArab || ''), text: String(verse.teksIndonesia || ''), ref: ref.trim() };
}

/**
 * Today's verse and the next days', in the app language (a day that fails to load is skipped). One at a time:
 * seven parallel requests for surahs the server has not cached yet failed all but one on a real phone.
 */
export async function loadLockVerses(lang: string, from = localDateKey(), days = LOCK_VERSE_DAYS): Promise<LockVerseItem[]> {
  const items: LockVerseItem[] = [];
  for (let index = 0; index < days; index += 1) {
    const date = dateKeyAddDays(from, index);
    const item = await api(`/quran/daily?day=${date}&lang=${lang}`).then(response => verseItem(date, response.data)).catch(() => null);
    if (item) items.push(item);
  }
  return items;
}

/** Whether anything is on: the lock-screen picture or the daily notification. */
export const lockVerseActive = (config: Pick<LockVerseConfig, 'enabled' | 'notify'>) => config.enabled || config.notify;

export function lockVersePayload(config: LockVerseConfig, verses: LockVerseItem[], badge: string) {
  return JSON.stringify({ ...config, badge, verses });
}

export async function previewLockVerseImage(config: LockVerseConfig, verse: LockVerseItem, badge: string) {
  return previewLockVerse(lockVersePayload({ ...config, enabled: false }, [verse], badge));
}

/**
 * Saves the choice and tells the phone. Turning on needs the verses; returns false if they or the phone failed.
 * A week that came back short is fetched again the next time the app opens.
 */
export async function saveLockVerse(userId: string, config: LockVerseConfig, lang: string, badge: string): Promise<boolean> {
  const active = lockVerseActive(config);
  const verses = active ? await loadLockVerses(lang) : [];
  if (active && !verses.length) return false;
  const ok = await configureLockVerse(lockVersePayload(config, verses, badge));
  if (!ok && active) return false;
  await storage.setItem(configKey(userId), JSON.stringify(config));
  if (active && verses.length >= LOCK_VERSE_DAYS) await storage.setItem(syncKey(userId), `${localDateKey()}|${lang}`);
  return true;
}

/** Android 13+ asks before an app may post notifications; this asks once (the user answers the system dialog). */
export async function ensureNotificationPermission(): Promise<boolean> {
  try {
    const n = await import('expo-notifications');
    let permission = await n.getPermissionsAsync();
    if (!permission.granted && permission.canAskAgain) permission = await n.requestPermissionsAsync();
    return permission.granted;
  } catch {
    return false;
  }
}

/** Once a day while the app is used: refill the week of verses (and follow a language change). */
export async function refreshLockVerse(userId: string, lang: string, badge: string) {
  const config = await getLockVerse(userId);
  if (!lockVerseActive(config)) return;
  if ((await storage.getItem<string>(syncKey(userId), '')) === `${localDateKey()}|${lang}`) return;
  await saveLockVerse(userId, config, lang, badge);
}
