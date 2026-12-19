import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { useApp } from '@/src/AppContext';
import { storage } from '@/src/utils/storage';
import { checkinId, nativeAdhanPlays } from '@/src/blocker';
import { getLanguage, translate } from '@/src/i18n';
import { ayatFor, ayatRef, ayatText } from '@/src/ayat-cards';
import { effectiveTone, NOTIF_TONES, type NotifSound } from '@/src/sfx';
import { hasPro } from '@/src/pro';
import { planPrayerReminders, type PlannedReminder } from '@/src/prayer-reminders';
import { logsPrayers } from '@/src/missed-prayers';

const IDS_KEY = 'prayer-notification-ids';
const ADHAN_CATEGORY = 'prayer-adhan-v1';
/** Pre-adhan reminder lead time when the user never picked one. */
export const DEFAULT_BEFORE_MINUTES = 5;
/** "Prayed X yet?" lead time when the user never picked one (matches the server default; one of the sheet's chips). */
export const DEFAULT_FOLLOWUP_MINUTES = 30;

/**
 * Cancels only the prayer reminders, leaving user alarms scheduled. Not only the ids stored by the last run: runs that
 * overlapped used to overwrite each other's list and leave reminders behind, which then fired twice, or at the times
 * of a city the user had left. Every scheduled reminder of type 'prayer' goes.
 */
export async function cancelPrayerNotifications() {
  if (Platform.OS === 'web') return;
  const n = await import('expo-notifications');
  const ids = new Set(((await storage.getItem<any>(IDS_KEY, null)) as string[] | null) || []);
  const scheduled = await n.getAllScheduledNotificationsAsync().catch(() => []);
  for (const item of scheduled) if ((item.content?.data as any)?.type === 'prayer') ids.add(item.identifier);
  for (const id of ids) await n.cancelScheduledNotificationAsync(id).catch(() => {});
  await storage.setItem(IDS_KEY, [] as any);
}

/** A logged prayer no longer needs its follow-up nudge. */
export async function cancelPrayerFollowup(date: string, prayer: string) {
  if (Platform.OS === 'web') return;
  const n = await import('expo-notifications');
  await n.cancelScheduledNotificationAsync(`prayer-followup:${date}:${prayer}`).catch(() => {});
}

const channelId = (sound: NotifSound, silent: boolean) => silent || sound === 'silent' ? 'prayers-silent' : `prayers-${sound}-v1`;

async function ensureChannel(n: typeof import('expo-notifications'), sound: NotifSound, silent: boolean) {
  if (Platform.OS !== 'android') return;
  const id = channelId(sound, silent);
  if (id === 'prayers-silent') {
    await n.setNotificationChannelAsync(id, { name: translate('notif.channelSilent'), importance: n.AndroidImportance.DEFAULT, sound: null, vibrationPattern: [0] });
    return;
  }
  await n.setNotificationChannelAsync(id, {
    name: translate('notif.channel'),
    importance: n.AndroidImportance.HIGH,
    sound: sound === 'system' ? 'default' : NOTIF_TONES[sound as keyof typeof NOTIF_TONES].file,
    vibrationPattern: [0, 180, 120, 180],
  });
}

function content(item: PlannedReminder, sound: NotifSound, silent: boolean) {
  const prayer = translate(`prayer.${item.prayer}` as any);
  const title = item.kind === 'before' ? translate('ui4.notif.beforeTitle', { prayer, minutes: item.minutes })
    : item.kind === 'followup' ? translate('notif.followTitle', { prayer })
      : item.kind === 'recap' ? translate('ui9.recap.title')
        : translate('notif.title', { prayer });
  const missing = item.missing || [];
  // The pre-adhan reminder carries a verse; the same one opens on the in-app reminder card.
  const card = item.kind === 'before' ? ayatFor(checkinId(item.date, item.prayer)) : null;
  const body = card ? `${ayatText(card, getLanguage())} (${ayatRef(card, getLanguage())})`
    : item.kind === 'followup' ? translate('notif.followBody')
      : item.kind === 'recap' ? missing.length >= 5 ? translate('ui9.recap.none')
        : translate('ui9.recap.body', { prayers: missing.map(name => translate(`prayer.${name}` as any)).join(', ') })
        : translate('notif.body');
  const iosSound = silent || sound === 'silent' ? false : sound === 'system' ? true : NOTIF_TONES[sound as keyof typeof NOTIF_TONES].file;
  const query = `date=${item.date}&prayer=${encodeURIComponent(item.prayer)}`;
  return {
    title, body, sound: iosSound as any,
    // "Prayed X yet?" and the evening recap open Beranda, where today's prayers are logged.
    data: { type: 'prayer', prayer: item.prayer, date: item.date, kind: item.kind, deeplink: item.kind === 'followup' || item.kind === 'recap' ? 'today' : `reminder?${query}`, rakaat: `rakaat?${query}` },
    ...(item.kind === 'adhan' ? { categoryIdentifier: ADHAN_CATEGORY } : {}),
  };
}

export function PrayerNotifications() {
  const { settings, blockerSchedule, prayers, notify, notificationPermission, progress, day, uzur } = useApp();
  const notifyRef = useRef(notify);
  useEffect(() => { notifyRef.current = notify; });
  const prefs = {
    enabled: !!settings?.notifications,
    prayers: Array.isArray(settings?.notif_prayers) ? settings.notif_prayers : ['Subuh', 'Zuhur', 'Asar', 'Magrib', 'Isya'],
    before: Number(settings?.notif_before ?? DEFAULT_BEFORE_MINUTES),
    followup: Number(settings?.notif_followup ?? DEFAULT_FOLLOWUP_MINUTES),
    // A lapsed Pro user (or an unknown value) falls back to the free tone.
    sound: effectiveTone((settings?.notif_sound || 'soft') as NotifSound, hasPro(settings)),
    // The evening recap of unlogged prayers: for people who log prayers, and not while haid or nifas excuses them.
    recap: settings?.notif_recap !== false && logsPrayers(progress.data?.recent) && uzur?.mode !== 'haid' && uzur?.mode !== 'nifas',
  };
  const timezone = prayers.data?.timezone || settings?.timezone || 'Asia/Jakarta';
  // Today's logged prayers: no follow-up for those.
  const done: string[] = progress.data?.recent?.[day] || (progress.data?.date === day ? progress.data?.today : null) || [];
  const signature = JSON.stringify([prefs, timezone, settings?.adhan_sound, settings?.blocker_enabled, notificationPermission,
    (blockerSchedule || []).map((e: any) => `${e.date}${e.prayer}${e.time}`).join(','), done, settings?.language]);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    if (!prefs.enabled) { void cancelPrayerNotifications(); return; }
    if (!blockerSchedule?.length) return;
    let cancelled = false;
    (async () => {
      const n = await import('expo-notifications');
      const permission = await n.getPermissionsAsync();
      if (!permission.granted) { await cancelPrayerNotifications(); return; }
      const plan = planPrayerReminders(blockerSchedule, {
        now: Date.now(), timezone, prayers: prefs.prayers, before: prefs.before, followup: prefs.followup,
        completedToday: { date: day, prayers: done }, recap: prefs.recap,
      });
      if (cancelled) return;
      // "Count rakaat" button on the adhan alert (opens the app; the Pro gate lives there).
      await n.setNotificationCategoryAsync(ADHAN_CATEGORY, [
        { identifier: 'rakaat', buttonTitle: translate('ui4.notif.rakaatAction'), options: { opensAppToForeground: true } },
      ]).catch(() => {});
      await cancelPrayerNotifications();
      const ids: string[] = [];
      for (const item of plan) {
        // Pre-alerts and follow-ups never use the adhan path, so only the on-time alert is silenced.
        // When Android plays the full adhan itself, its on-time alert stays silent.
        const silent = item.kind === 'adhan' && nativeAdhanPlays(settings, item.prayer);
        await ensureChannel(n, prefs.sound, silent);
        // A newer run replaces this one: stop, so its older times cannot overwrite the newer ones.
        if (cancelled) break;
        // Fixed ids, so one slot is never scheduled twice. The follow-up is cancelled after a check-in, and Android
        // removes the pre-adhan one when it shows its card in the middle of the screen instead (PrayerPopups.kt).
        const id = `prayer-${item.kind}:${item.date}:${item.prayer}`;
        try {
          ids.push(await n.scheduleNotificationAsync({
            identifier: id,
            content: content(item, prefs.sound, silent),
            trigger: { type: n.SchedulableTriggerInputTypes.DATE, date: new Date(item.at), channelId: channelId(prefs.sound, silent) } as any,
          }));
        } catch { /* skip one bad slot, keep the rest */ }
      }
      // Ids are stored even when this run was superseded, so the next run can cancel them.
      await storage.setItem(IDS_KEY, ids as any);
    })().catch(() => notifyRef.current(translate('notif.failed')));
    return () => { cancelled = true; };
  }, [signature]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
