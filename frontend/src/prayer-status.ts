import type { PrayerStatus } from './checkin-offline';

type PrayerTime = { name: string; time: string };

/**
 * Where "now" sits relative to one prayer's window. Subuh ends at sunrise; every other
 * prayer runs until the next one starts (Isya runs to the end of the day).
 */
export function prayerWindow(list: PrayerTime[], name: string, nowHHMM: string, sunrise?: string): 'upcoming' | 'open' | 'passed' {
  const index = list.findIndex(item => item.name === name);
  if (index < 0) return 'passed';
  const start = list[index].time;
  if (nowHHMM < start) return 'upcoming';
  const end = name === 'Subuh' && sunrise ? sunrise : list[index + 1]?.time;
  return !end || nowHHMM < end ? 'open' : 'passed';
}

/**
 * The pre-selected status in the sheet. People often log a prayer they did on time only
 * later in the day, so a passed prayer still defaults to on time; earlier days default to qadha.
 */
export function suggestedStatus(_window: ReturnType<typeof prayerWindow>, isToday: boolean): PrayerStatus {
  return isToday ? 'ontime' : 'qadha';
}

export const STATUS_ICON: Record<PrayerStatus, string> = { ontime: 'checkmark-circle', late: 'time', qadha: 'refresh-circle' };
export const REASON_ICON: Record<string, string> = {
  kerja: 'briefcase-outline', tidur: 'bed-outline', lupa: 'help-circle-outline',
  perjalanan: 'car-outline', gawai: 'phone-portrait-outline', lainnya: 'ellipsis-horizontal-circle-outline',
};
export const UZUR_ICON: Record<string, string> = { haid: 'flower-outline', nifas: 'heart-outline', safar: 'airplane-outline', sakit: 'medkit-outline' };
