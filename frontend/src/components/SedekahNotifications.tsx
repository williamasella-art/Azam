import { useEffect, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { useApp } from '@/src/AppContext';
import { useI18n } from '@/src/i18n';
import { readSedekahReminder, SEDEKAH_ENABLED, sedekahReminderVersion, subscribeSedekahReminder, syncSedekahReminder } from '@/src/sedekah';

/** A reminder tapped from a closed app opens Sedekah only if it was shown this recently. */
const COLD_TAP_MS = 10 * 60 * 1000;
let openedFrom = '';

/**
 * Keeps the weekly Friday 09:00 sedekah reminder scheduled: on by default per account, off with the
 * switch on the Sedekah screen, and only while reminders are on in Settings and the phone allows
 * notifications. A tap on it opens the Sedekah screen. While Sedekah is switched off (SEDEKAH_ENABLED) it only cancels
 * a reminder an earlier build scheduled, and a tap opens nothing.
 */
export function SedekahNotifications() {
  const { user, settings, notificationPermission, go } = useApp();
  const { lang } = useI18n();
  const version = useSyncExternalStore(subscribeSedekahReminder, sedekahReminderVersion, sedekahReminderVersion);
  const userId: string | undefined = user?.user_id;
  const allowed = !!settings?.notifications && notificationPermission === 'granted';
  useEffect(() => {
    if (Platform.OS === 'web' || !userId) return;
    let cancelled = false;
    (async () => {
      const on = await readSedekahReminder(userId);
      if (!cancelled) await syncSedekahReminder(SEDEKAH_ENABLED && on && allowed);
    })().catch(() => {});
    return () => { cancelled = true; };
  }, [userId, allowed, lang, version]);
  useEffect(() => {
    if (Platform.OS === 'web' || !userId) return;
    let cancelled = false; let sub: { remove: () => void } | null = null;
    const open = (response: any) => {
      const notification = response?.notification;
      if (!SEDEKAH_ENABLED || notification?.request?.content?.data?.type !== 'sedekah') return;
      const key = `${notification.request.identifier}:${notification.date}`;
      if (key === openedFrom) return;
      openedFrom = key; go('sedekah');
    };
    (async () => {
      const n = await import('expo-notifications');
      if (cancelled) return;
      sub = n.addNotificationResponseReceivedListener(open);
      const last = await n.getLastNotificationResponseAsync().catch(() => null);
      if (!cancelled && last && Date.now() - Number(last.notification.date) < COLD_TAP_MS) open(last);
    })().catch(() => {});
    return () => { cancelled = true; sub?.remove(); };
  }, [userId, go]);
  return null;
}
