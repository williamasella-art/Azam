/**
 * Fasting mode. Ramadan switches on by itself (from the Hijri date the prayer API returns);
 * the sunnah fasts are opt-in. Hijri days come from the same API as the prayer times, so the
 * app follows the user's region instead of guessing the calendar on the phone.
 */
export const SUNNAH_FASTS = ['senin_kamis', 'ayyamul_bidh', 'arafah', 'asyura', 'syawal'] as const;
export type SunnahFast = typeof SUNNAH_FASTS[number];
export type FastKind = 'ramadan' | SunnahFast;
export type HijriDay = { day: number; month: number; year: number };
/** Minutes between imsak and Subuh (the common Indonesian/Malaysian schedule). */
export const IMSAK_BEFORE_SUBUH = 10;

/** Stronger (rarer) fasts win when two fall on the same day, e.g. Arafah on a Thursday. */
const PRIORITY: FastKind[] = ['ramadan', 'arafah', 'asyura', 'ayyamul_bidh', 'syawal', 'senin_kamis'];

/** Read the prayer API's hijri object ({ day: "06", month: { number: 7 }, year: "1448" }). */
export function parseHijri(raw: any): HijriDay | null {
  const day = Number(raw?.day); const month = Number(raw?.month?.number ?? raw?.month); const year = Number(raw?.year);
  return day >= 1 && day <= 30 && month >= 1 && month <= 12 && year > 0 ? { day, month, year } : null;
}

/** Days on which fasting is forbidden: both Eids and the days of Tasyrik. */
export function isForbiddenFastDay(h: HijriDay) {
  return (h.month === 10 && h.day === 1) || (h.month === 12 && h.day >= 10 && h.day <= 13);
}

/** Every fast that falls on this day. `weekday` is 0 = Sunday … 6 = Saturday. */
export function fastsOn(h: HijriDay, weekday: number): FastKind[] {
  if (isForbiddenFastDay(h)) return [];
  if (h.month === 9) return ['ramadan'];
  const kinds: FastKind[] = [];
  if (h.month === 12 && h.day === 9) kinds.push('arafah');
  if (h.month === 1 && (h.day === 9 || h.day === 10)) kinds.push('asyura');
  if (h.day >= 13 && h.day <= 15) kinds.push('ayyamul_bidh');
  if (h.month === 10 && h.day >= 2) kinds.push('syawal');
  if (weekday === 1 || weekday === 4) kinds.push('senin_kamis');
  return kinds;
}

/** The fast to show for a day: Ramadan always, a sunnah fast only when the user turned it on. */
export function fastFor(h: HijriDay | null, weekday: number, enabled: readonly string[]): FastKind | null {
  if (!h) return null;
  const kinds = fastsOn(h, weekday).filter(kind => kind === 'ramadan' || enabled.includes(kind));
  return PRIORITY.find(kind => kinds.includes(kind)) || null;
}

export const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
export function nextDate(date: string) { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); }

/** i18n key for the fast's name on a given day ("Puasa Senin", "Tasu'a", "Ramadan"…). */
export function fastNameKey(kind: FastKind, weekday: number, hijriDay: number) {
  if (kind === 'senin_kamis') return weekday === 1 ? 'ui9.fast.name.senin' : 'ui9.fast.name.kamis';
  if (kind === 'asyura') return hijriDay === 9 ? 'ui9.fast.name.tasua' : 'ui9.fast.name.asyura';
  return `ui9.fast.name.${kind}` as const;
}

/** "04:08" minus minutes → "03:58" (stays on the same clock day; imsak is never before midnight). */
export function minusMinutes(time: string, minutes: number) {
  const [h, m] = time.split(':').map(Number);
  const total = Math.max(0, h * 60 + m - minutes);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export type FastDay = { date: string; hijri: HijriDay | null; subuh?: string; magrib?: string };
export type FastPrefs = { kinds: SunnahFast[]; sahurBefore: number; iftar: boolean; niat: boolean };
export const DEFAULT_FAST_PREFS: FastPrefs = { kinds: [], sahurBefore: 30, iftar: true, niat: true };
/** `on` is the fasting day (the niat reminder rings the evening before it). */
export type FastReminder = { id: string; at: { date: string; time: string }; kind: 'niat' | 'sahur' | 'iftar'; fast: FastKind; on: string; hijriDay: number };
/** The evening reminder to set the intention and plan sahur for tomorrow's fast. */
export const NIAT_TIME = '20:30';

/**
 * Reminders for today and tomorrow (re-planned whenever the app opens):
 * niat the evening before, sahur before imsak, and iftar at Maghrib.
 */
export function planFastReminders(today: FastDay, tomorrow: FastDay | null, prefs: FastPrefs): FastReminder[] {
  const out: FastReminder[] = [];
  const add = (day: FastDay, fast: FastKind) => {
    if (prefs.sahurBefore > 0 && day.subuh) {
      out.push({ id: `fast:${day.date}:sahur`, at: { date: day.date, time: minusMinutes(day.subuh, IMSAK_BEFORE_SUBUH + prefs.sahurBefore) }, kind: 'sahur', fast, on: day.date, hijriDay: day.hijri?.day ?? 0 });
    }
    if (prefs.iftar && day.magrib) out.push({ id: `fast:${day.date}:iftar`, at: { date: day.date, time: day.magrib }, kind: 'iftar', fast, on: day.date, hijriDay: day.hijri?.day ?? 0 });
  };
  const todayFast = fastFor(today.hijri, weekdayOf(today.date), prefs.kinds);
  if (todayFast) add(today, todayFast);
  const tomorrowFast = tomorrow ? fastFor(tomorrow.hijri, weekdayOf(tomorrow.date), prefs.kinds) : null;
  if (tomorrow && tomorrowFast) {
    // Ramadan nights need no nudge each evening; a sunnah fast is easy to forget.
    if (prefs.niat && tomorrowFast !== 'ramadan') out.push({ id: `fast:${tomorrow.date}:niat`, at: { date: today.date, time: NIAT_TIME }, kind: 'niat', fast: tomorrowFast, on: tomorrow.date, hijriDay: tomorrow.hijri?.day ?? 0 });
    add(tomorrow, tomorrowFast);
  }
  return out;
}
