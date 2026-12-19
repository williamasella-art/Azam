import { Platform } from 'react-native';
import { api } from './api';
import { translate } from './i18n';
import { storage } from './utils/storage';

/**
 * Sedekah Jumat: what is given during the week goes into one pool, given to the poor (dhuafa) every
 * Friday. Until the official account and a payment gateway exist the server answers payments_live=false
 * and giving is shown as "Segera" (coming soon); a local test backend records test donations without money.
 */

/**
 * Sedekah Jumat is switched off for now (founder, 20 Dec 2026: "hilangkan dulu… simpan biar sewaktu waktu sudah saatnya
 * di pasang"). Everything stays in the code: set this to true to bring back the Beranda card (beside Mode puasa), the
 * screen and the Friday 09:00 reminder. While it is false nothing opens the screen, and a reminder an earlier build
 * scheduled is cancelled.
 */
export const SEDEKAH_ENABLED = false;
export type SedekahDonation = { id: string; amount: number; created_at: string; friday: string; test: boolean };
export type SedekahWeek = { friday: string; total: number; donors: number };
export type SedekahState = {
  payments_live: boolean; test_mode: boolean; week: SedekahWeek; mine: SedekahDonation[];
  last_given: (SedekahWeek & { given_at: string }) | null;
};

export const SEDEKAH_PATH = '/sedekah';
export const SEDEKAH_AMOUNTS = [10_000, 25_000, 50_000, 100_000];
export const SEDEKAH_MIN = 5_000;
export const SEDEKAH_MAX = 10_000_000;

export const fetchSedekah = () => api<SedekahState>(SEDEKAH_PATH);
/** `clientId` is made once per attempt, so a retried request is never counted twice. */
export const donateSedekah = (amount: number, clientId: string) =>
  api<SedekahState & { donation: SedekahDonation }>('/sedekah/donate', { amount, client_id: clientId }, 'POST');
export const newDonationId = () => `don_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

/** Giving is open only when the server takes real payments or runs in test mode. */
export const sedekahOpen = (state?: Pick<SedekahState, 'payments_live' | 'test_mode'> | null) => !!state && (state.payments_live || state.test_mode);

/** Rupiah the Indonesian way (id-ID): Rp10.000. */
export function formatRupiah(value: number) {
  const n = Math.max(0, Math.round(Number(value) || 0));
  return `Rp${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}
export const validSedekahAmount = (value: number) => Number.isInteger(value) && value >= SEDEKAH_MIN && value <= SEDEKAH_MAX;

// ---- Weekly Friday reminder (local notification, on by default, per account) ----
export const SEDEKAH_REMINDER_ID = 'azam-sedekah-friday';
export const SEDEKAH_CHANNEL = 'azam-sedekah';
/** expo-notifications weekdays run 1 (Sunday) to 7 (Saturday): Friday is 6. Friday 09:00 on the phone's clock. */
export const SEDEKAH_REMINDER_AT = { weekday: 6, hour: 9, minute: 0 } as const;
export const sedekahReminderKey = (userId: string) => `azam-sedekah-reminder:${userId}`;

const listeners = new Set<() => void>();
let version = 0;
export function subscribeSedekahReminder(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
export const sedekahReminderVersion = () => version;

export async function readSedekahReminder(userId: string) {
  return (await storage.getItem<boolean>(sedekahReminderKey(userId), true)) !== false;
}
export async function setSedekahReminder(userId: string, on: boolean) {
  await storage.setItem(sedekahReminderKey(userId), on);
  version += 1;
  listeners.forEach(fn => fn());
}

/** Schedules (or replaces) the weekly Friday reminder, or removes it when `enabled` is false. */
export async function syncSedekahReminder(enabled: boolean, notifications?: any) {
  if (Platform.OS === 'web') return;
  const n = notifications || await import('expo-notifications');
  await n.cancelScheduledNotificationAsync(SEDEKAH_REMINDER_ID).catch(() => {});
  if (!enabled) return;
  if (Platform.OS === 'android') {
    await n.setNotificationChannelAsync(SEDEKAH_CHANNEL, { name: translate('sedekah.channel'), importance: n.AndroidImportance.DEFAULT }).catch(() => {});
  }
  await n.scheduleNotificationAsync({
    identifier: SEDEKAH_REMINDER_ID,
    content: { title: translate('sedekah.n.title'), body: translate('sedekah.n.body'), data: { type: 'sedekah' } },
    trigger: { type: n.SchedulableTriggerInputTypes.WEEKLY, ...SEDEKAH_REMINDER_AT, channelId: SEDEKAH_CHANNEL },
  });
}

/**
 * Logout: stops the Friday reminder of the departing account. Its on/off choice stays stored under
 * `sedekahReminderKey(userId)`, so the reminder comes back as it was when that account signs in again.
 */
export async function cancelSedekahReminder(_userId?: string | null, notifications?: any) {
  await syncSedekahReminder(false, notifications);
}
