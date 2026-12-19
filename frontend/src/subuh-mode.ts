import type { Alarm } from './alarms';

export const SUBUH_PREFIX = 'subuh-mode-';
export const SUBUH_DAYS = 7;
export const SUBUH_OFFSETS = [0, 10, 20, 30] as const;
export const DEFAULT_SUBUH_PHRASE = 'Alhamdulillahilladzi ahyana';

type Entry = { date: string; prayer: string; time: string };

export function isSubuhModeAlarm(id?: string | null) {
  return typeof id === 'string' && id.startsWith(SUBUH_PREFIX);
}

function addMinutes(time: string, minutes: number) {
  const [h, m] = time.split(':').map(Number);
  const total = Math.min(23 * 60 + 59, h * 60 + m + minutes);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * Subuh Mode: one-time wake alarms that follow the real Subuh time each day (it shifts by
 * minutes through the year), so the user never has to re-set a fixed alarm.
 */
export function subuhModeAlarms(schedule: Entry[], settings: any, label: string, today: string): Alarm[] {
  if (!settings?.subuh_mode) return [];
  const offset = SUBUH_OFFSETS.includes(Number(settings.subuh_offset) as any) ? Number(settings.subuh_offset) : 10;
  const phrase = typeof settings.subuh_phrase === 'string' && settings.subuh_phrase.trim() ? settings.subuh_phrase.trim() : DEFAULT_SUBUH_PHRASE;
  return schedule
    .filter(entry => entry.prayer === 'Subuh' && entry.date >= today && /^\d{2}:\d{2}$/.test(entry.time))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, SUBUH_DAYS)
    .map(entry => ({
      id: `${SUBUH_PREFIX}${entry.date}`, label, time: addMinutes(entry.time, offset), repeat: 'once' as const, date: entry.date,
      weekdays: [], enabled: true, phrase, snooze_minutes: 5, timezone: settings.timezone || undefined, server_synced: true,
    }));
}
