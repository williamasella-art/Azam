import type { PrayerName } from './checkin-offline';

export type PrayerOffsets = Partial<Record<PrayerName, number>>;
export const OFFSET_LIMIT = 30;

const clampMinute = (value: number) => Math.max(0, Math.min(23 * 60 + 59, value));

/** Shift an "HH:MM" time by whole minutes, staying inside the same day. */
export function shiftTime(time: string, minutes: number): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(time || '');
  if (!match || !minutes) return time;
  const total = clampMinute(Number(match[1]) * 60 + Number(match[2]) + minutes);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export function normalizeOffsets(value: unknown): PrayerOffsets {
  if (!value || typeof value !== 'object') return {};
  const result: PrayerOffsets = {};
  for (const [name, raw] of Object.entries(value as Record<string, unknown>)) {
    const minutes = Math.round(Number(raw));
    if (Number.isFinite(minutes) && minutes !== 0) result[name as PrayerName] = Math.max(-OFFSET_LIMIT, Math.min(OFFSET_LIMIT, minutes));
  }
  return result;
}

export const offsetsKey = (offsets: PrayerOffsets) => JSON.stringify(normalizeOffsets(offsets));

/**
 * Apply the user's per-prayer correction to a /prayers payload. Everything downstream
 * (home, notifications, blocker schedule, widgets) reads the corrected times.
 */
export function applyPrayerOffsets<T extends { prayers?: { name: string; time: string }[] }>(data: T, offsets: PrayerOffsets): T {
  const clean = normalizeOffsets(offsets);
  if (!data?.prayers || !Object.keys(clean).length) return data;
  return {
    ...data,
    prayers: data.prayers.map(prayer => {
      const minutes = clean[prayer.name as PrayerName] || 0;
      return minutes ? { ...prayer, time: shiftTime(prayer.time, minutes), original_time: prayer.time, offset: minutes } : prayer;
    }),
  };
}
