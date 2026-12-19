/**
 * Plans prayer reminders a few days ahead (so nothing is missed when the app stays closed),
 * within the iOS limit of 64 pending notifications shared with alarms and sunnah reminders.
 */
export type ReminderKind = 'adhan' | 'before' | 'followup' | 'recap';
/** `missing`: for the evening recap, the day's prayers not logged when it was planned. */
export type PlannedReminder = { at: number; date: string; prayer: string; kind: ReminderKind; minutes: number; missing?: string[] };
type Entry = { date: string; prayer: string; time: string };

/** Epoch ms of a wall-clock `date` + `time` in an IANA timezone (DST-safe). */
export function zonedEpoch(date: string, time: string, timezone: string): number {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const offsetAt = (epoch: number) => {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(new Date(epoch)).reduce((acc: Record<string, number>, part) => { if (part.type !== 'literal') acc[part.type] = Number(part.value); return acc; }, {});
    return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour % 24, parts.minute) - epoch;
  };
  let epoch = guess - offsetAt(guess);
  epoch = guess - offsetAt(epoch);
  return epoch;
}

export const REMINDER_BUDGET = 36;

const DAY_PRAYERS = ['Subuh', 'Zuhur', 'Asar', 'Magrib', 'Isya'];
/** The evening recap: 90 minutes after Isya, not before 21:00, never after 23:30 (still the same day). */
export const RECAP_AFTER_ISYA_MINUTES = 90;
const RECAP_EARLIEST = '21:00';
const RECAP_LATEST = '23:30';

/** When the evening recap of `date` goes out, or null when Isya is too late in the day for one. */
export function recapAt(date: string, isya: string, timezone: string): number | null {
  const isyaAt = zonedEpoch(date, isya, timezone);
  const at = Math.min(Math.max(isyaAt + RECAP_AFTER_ISYA_MINUTES * 60000, zonedEpoch(date, RECAP_EARLIEST, timezone)),
    zonedEpoch(date, RECAP_LATEST, timezone));
  return Number.isFinite(at) && at >= isyaAt + 15 * 60000 ? at : null;
}

export function planPrayerReminders(schedule: Entry[], opts: {
  now: number; timezone: string; prayers: string[]; before: number; followup: number;
  completedToday?: { date: string; prayers: string[] };
  /** One evening recap per day listing what is still unlogged (its own setting, whatever prayers are chosen above). */
  recap?: boolean;
}): PlannedReminder[] {
  const wanted = new Set(opts.prayers);
  const perPrayer = 1 + (opts.before > 0 ? 1 : 0) + (opts.followup > 0 ? 1 : 0) + (opts.recap ? 1 : 0);
  const done = new Set(opts.completedToday ? opts.completedToday.prayers.map(p => `${opts.completedToday!.date}:${p}`) : []);
  const out: PlannedReminder[] = [];
  const entries = [...schedule].filter(e => (wanted.has(e.prayer) || (opts.recap && e.prayer === 'Isya')) && /^\d{2}:\d{2}$/.test(e.time))
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  for (const entry of entries) {
    const at = zonedEpoch(entry.date, entry.time, opts.timezone);
    if (!Number.isFinite(at)) continue;
    const slots: PlannedReminder[] = [];
    if (wanted.has(entry.prayer)) {
      if (opts.before > 0) slots.push({ at: at - opts.before * 60000, date: entry.date, prayer: entry.prayer, kind: 'before', minutes: opts.before });
      slots.push({ at, date: entry.date, prayer: entry.prayer, kind: 'adhan', minutes: 0 });
      if (opts.followup > 0 && !done.has(`${entry.date}:${entry.prayer}`)) slots.push({ at: at + opts.followup * 60000, date: entry.date, prayer: entry.prayer, kind: 'followup', minutes: opts.followup });
    }
    if (opts.recap && entry.prayer === 'Isya') {
      // Today's list is known; a later day starts with nothing logged (the app plans again whenever a prayer is logged).
      const missing = DAY_PRAYERS.filter(name => !done.has(`${entry.date}:${name}`));
      const recap = recapAt(entry.date, entry.time, opts.timezone);
      if (missing.length && recap !== null) slots.push({ at: recap, date: entry.date, prayer: entry.prayer, kind: 'recap', minutes: 0, missing });
    }
    for (const slot of slots) if (slot.at > opts.now + 5000) out.push(slot);
    if (out.length >= REMINDER_BUDGET - perPrayer + 1) break;
  }
  return out.sort((a, b) => a.at - b.at).slice(0, REMINDER_BUDGET);
}
