/**
 * Prayers left unlogged on a finished day. A day logged in full keeps the streak; a day left short breaks it
 * until its missing prayers are logged (prayed late, made up as qadha, or simply forgotten in the app). The
 * morning card on Beranda asks about yesterday; the evening recap notification (prayer-reminders.ts) asks
 * about today.
 */
export const DAY_PRAYERS = ['Subuh', 'Zuhur', 'Asar', 'Magrib', 'Isya'] as const;

/** `YYYY-MM-DD` moved by whole days (calendar dates, no timezone involved). */
export function shiftDate(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const unloggedPrayers = (logged?: readonly string[] | null): string[] =>
  DAY_PRAYERS.filter(name => !(logged || []).includes(name));

/** Someone who logged nothing all week does not use check-ins: no card and no recap to nag them. */
export const logsPrayers = (recent?: Record<string, string[]> | null): boolean =>
  Object.values(recent || {}).some(list => Array.isArray(list) && list.length > 0);

type ProgressLike = {
  recent?: Record<string, string[]>;
  calendar?: Record<string, string[]>;
  excused_dates?: string[];
  insights?: { days?: number };
} | null | undefined;

/** Yesterday's prayers that are still unlogged, or null when there is nothing to ask about. */
export function missedYesterday(progress: ProgressLike, today: string, dismissed?: string | null): { date: string; prayers: string[] } | null {
  if (!progress || !/^\d{4}-\d{2}-\d{2}$/.test(today)) return null;
  const date = shiftDate(today, -1);
  if (dismissed === date) return null;
  // The 30-day insight counts finished, non-excused days since the user joined: none means they joined today.
  if (!(Number(progress.insights?.days) > 0)) return null;
  // An excused (uzur) or restored day never breaks the streak.
  if ((progress.excused_dates || []).includes(date)) return null;
  if (!logsPrayers(progress.recent)) return null;
  // `recent` always covers the last seven days; `calendar` only the month on screen (yesterday may be last month).
  const prayers = unloggedPrayers(progress.recent?.[date] ?? progress.calendar?.[date]);
  return prayers.length ? { date, prayers } : null;
}
