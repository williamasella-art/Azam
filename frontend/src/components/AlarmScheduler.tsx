import { useCallback, useEffect, useMemo, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { useApp } from '@/src/AppContext';
import { Alarm, dismissPresentedAlarm, nextFire, scheduleSnooze, syncAlarmNotifications } from '@/src/alarms';
import { configureNativeDzikirAlarms, isNativeBlockerModuleAvailable, stopNativeDzikirAlarm } from '@/src/blocker';
import { alarmTone } from '@/src/alarm-tones';
import { hasPro } from '@/src/pro';
import { isSubuhModeAlarm, subuhModeAlarms } from '@/src/subuh-mode';
import { translate } from '@/src/i18n';

/**
 * Keeps the OS notification schedule in step with the saved alarms and routes taps on
 * alarm notifications (or their Tunda action) back into the app. Nothing here turns a ringing alarm off:
 * that happens only on the alarm screen, after the chosen dhikr is said (or on Snooze).
 */
let syncChain: Promise<unknown> = Promise.resolve();

export function AlarmScheduler() {
  const { user, alarms, saveAlarm, setModal, notify, settings, proAccessLoaded, blockerSchedule, day } = useApp();
  // Subuh Mode adds device-only alarms that follow each day's real Subuh time.
  const subuhKey = `${settings?.subuh_mode ? 1 : 0}:${settings?.subuh_offset ?? 10}:${settings?.subuh_phrase || ''}:${settings?.timezone || ''}`;
  const subuhSchedule = JSON.stringify((blockerSchedule || []).filter((entry: any) => entry.prayer === 'Subuh').map((entry: any) => [entry.date, entry.time]));
  const subuh = useMemo(() => subuhModeAlarms(JSON.parse(subuhSchedule).map(([date, time]: string[]) => ({ date, time, prayer: 'Subuh' })),
    { subuh_mode: subuhKey.startsWith('1'), subuh_offset: settings?.subuh_offset, subuh_phrase: settings?.subuh_phrase, timezone: settings?.timezone },
    translate('subuh.alarmLabel'), day || ''), [subuhSchedule, subuhKey, day]); // eslint-disable-line react-hooks/exhaustive-deps
  const list: Alarm[] | undefined = useMemo(() => alarms.data ? [...alarms.data, ...subuh] : undefined, [alarms.data, subuh]);
  // Dhikr alarms require a verified trial / paid entitlement with a finite expiry.
  const pro = hasPro(settings);
  const proExpiresAt = pro ? Date.parse(settings.pro_entitlement.expires_at) : null;
  const proProof = settings?.pro_entitlement?.offline_proof || '';
  const listRef = useRef<Alarm[] | undefined>(list);
  useEffect(() => { listRef.current = list; }, [list]);
  const pending = useRef<string | null>(null);
  // The provider re-renders every second (clock tick), so callbacks and settings are read
  // through refs: effects must only re-run when the alarm list or entitlement really changes.
  const saveRef = useRef(saveAlarm);
  const notifyRef = useRef(notify);
  const settingsRef = useRef(settings);
  const setModalRef = useRef(setModal);
  useEffect(() => { saveRef.current = saveAlarm; notifyRef.current = notify; settingsRef.current = settings; setModalRef.current = setModal; });
  const finish = useCallback((a: Alarm) => { if (isSubuhModeAlarm(a.id)) return; if (a.repeat === 'once' && a.enabled) void saveRef.current({ ...a, enabled: false }, a.id).catch(() => {}); }, []);
  const open = (id: string) => {
    const alarm = listRef.current?.find(a => a.id === id);
    if (alarm) { pending.current = null; setModalRef.current({ type: 'alarm', alarm }); } else pending.current = id;
  };
  useEffect(() => {
    if (Platform.OS === 'web' || !list || !user?.user_id || !proAccessLoaded) return;
    let cancelled = false;
    if (pending.current) open(pending.current);
    // One-time alarms whose moment has passed are switched off so the list stays honest.
    for (const a of list) if (a.repeat === 'once' && a.enabled && !nextFire(a)) finish(a);
    const run = async () => {
      const alarms = pro ? list : [];
      const nativeCandidate = isNativeBlockerModuleAvailable();
      let result = await syncAlarmNotifications(user.user_id, alarms, { silent: nativeCandidate, expiresAt: proExpiresAt }).catch(() => 'no-permission' as const);
      // A newer run is queued behind this one and will replace the schedule: never wipe it here.
      if (cancelled) return;
      let nativeTts = false;
      if (nativeCandidate && result === 'ok') {
        try { nativeTts = await configureNativeDzikirAlarms(alarms.filter(a => a.enabled).map(a => ({ id: a.id, label: a.label, time: a.time, repeat: a.repeat, date: a.date, weekdays: a.weekdays, phrase: a.phrase, snoozeMinutes: a.snooze_minutes, audioUri: a.custom_audio_uri || '', tone: alarmTone(a.tone) })), proExpiresAt, user.user_id, proProof); } catch { nativeTts = false; }
        if (!nativeTts && !cancelled) {
          // A missing/mismatched signing key must not look like a scheduled
          // native alarm or silently bypass proof checks via an MP3 notification.
          await syncAlarmNotifications(user.user_id, [], { expiresAt: null }).catch(() => {});
          if (alarms.some(a => a.enabled)) notifyRef.current(translate('ui3.alarm.proProofInvalid'));
          return;
        }
      } else if (nativeCandidate) {
        await configureNativeDzikirAlarms([], null).catch(() => {});
      }
      if (!cancelled && result !== 'ok' && alarms.some(a => a.enabled)) notifyRef.current(translate('ui3.alarm.cannotSchedule'));
    };
    // Runs are serialized so two overlapping syncs can never leak or wipe scheduled ids.
    const queue = () => { syncChain = syncChain.then(run, run).catch(() => {}); };
    queue();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') queue(); });
    return () => { cancelled = true; sub.remove(); };
  }, [finish, list, pro, proAccessLoaded, proExpiresAt, proProof, user?.user_id]);
  useEffect(() => {
    if (Platform.OS === 'web' || !user) return;
    let subs: { remove: () => void }[] = []; let cancelled = false;
    const respond = (response: any) => {
      const data = response?.notification?.request?.content?.data; if (data?.type !== 'alarm') return;
      const alarm = listRef.current?.find(a => a.id === data.alarmId);
      const notificationId = response?.notification?.request?.identifier;
      if (response.actionIdentifier === 'snooze') { void dismissPresentedAlarm(notificationId); void stopNativeDzikirAlarm(); if (!hasPro(settingsRef.current)) { notifyRef.current(translate('ui3.alarm.proExpired')); return; } if (alarm && user?.user_id) { void scheduleSnooze(user.user_id, alarm, proExpiresAt); notify(translate('ui3.demo.snoozed', { n: alarm.snooze_minutes })); } return; }
      // Older notifications may still carry a "dismiss" button: it only opens the alarm screen now.
      void dismissPresentedAlarm(notificationId);
      open(data.alarmId);
    };
    (async () => {
      const n = await import('expo-notifications');
      n.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }) });
      if (cancelled) return;
      subs = [
        n.addNotificationReceivedListener(event => { const data = event.request.content.data; if (data?.type === 'alarm' && AppState.currentState === 'active') { void dismissPresentedAlarm(event.request.identifier); open(String(data.alarmId)); } }),
        n.addNotificationResponseReceivedListener(respond),
      ];
      const last = await n.getLastNotificationResponseAsync().catch(() => null);
      if (last) { respond(last); await n.clearLastNotificationResponseAsync().catch(() => {}); }
    })().catch(() => {});
    return () => { cancelled = true; subs.forEach(s => s.remove()); };
  }, [finish, user?.user_id]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
