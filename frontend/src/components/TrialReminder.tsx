import { useEffect } from 'react';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useApp } from '@/src/AppContext';
import { translate } from '@/src/i18n';

const ID = 'azam-trial-ending';

/** Local reminder 24 h before a Play trial converts, so nobody is charged by surprise. */
export function TrialReminder() {
  const { proAccess, notificationPermission } = useApp();
  const phase = proAccess?.phase; const expires = proAccess?.expires_at; const renew = !!proAccess?.auto_renew;
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let cancelled = false;
    (async () => {
      await Notifications.cancelScheduledNotificationAsync(ID).catch(() => {});
      if (cancelled || phase !== 'trial' || !renew || !expires || notificationPermission !== 'granted') return;
      const at = Date.parse(expires) - 24 * 3600 * 1000;
      if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('azam-account', { name: translate('trial.channel'), importance: Notifications.AndroidImportance.DEFAULT }).catch(() => {});
      if (!Number.isFinite(at) || at <= Date.now() + 60_000) return;
      await Notifications.scheduleNotificationAsync({
        identifier: ID,
        content: { title: translate('trial.reminderTitle'), body: translate('trial.reminderBody'), data: { screen: 'pro' } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(at), channelId: Platform.OS === 'android' ? 'azam-account' : undefined },
      }).catch(() => {});
    })();
    return () => { cancelled = true; };
  }, [phase, expires, renew, notificationPermission]);
  return null;
}
