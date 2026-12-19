import { useEffect } from 'react';
import { Platform } from 'react-native';
import { useApp } from '@/src/AppContext';
import { getLanguage, translate } from '@/src/i18n';
import { sunnahSlots, type SunnahKey } from '@/src/sunnah';
import { storage } from '@/src/utils/storage';
import { hasPro } from '@/src/pro';
import { cancelSunnahNotifications, sunnahNotificationKey } from '@/src/sunnah-notifications';
import { zonedEpoch } from '@/src/prayer-reminders';

/** iOS keeps at most 64 pending notifications; prayer reminders use up to 36 of them. */
const SUNNAH_BUDGET = 18;
const SUNNAH_DAYS = 3;
const toMin = (time: string) => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };

/**
 * Pro: schedules sunnah reminders (Tahajjud, Duha, Witr, Rawatib) for the next few days from
 * the multi-day prayer schedule, so they keep coming even if the app is not opened daily.
 */
export function SunnahNotifications() {
  const { user, settings, prayers, day, blockerSchedule } = useApp();
  const data = prayers.data; const keys: SunnahKey[] = settings?.sunnah_reminders || [];
  const signature = keys.join(',');
  const pro = hasPro(settings);
  const expiresAt = settings?.pro_entitlement?.expires_at;
  const timezone: string = data?.timezone || settings?.timezone || 'Asia/Jakarta';
  const sunrise: string | undefined = data?.sunrise;
  // Primitive signature: the provider re-renders every second, the schedule rarely changes.
  const scheduleKey = JSON.stringify((blockerSchedule || []).filter((e: any) => e.date >= day).map((e: any) => [e.date, e.prayer, e.time]));
  useEffect(() => {
    if (Platform.OS === 'web' || !user?.user_id) return;
    let cancelled = false;
    (async () => {
      const n = await import('expo-notifications');
      if (cancelled) return;
      await cancelSunnahNotifications(user.user_id, n);
      if (cancelled || !settings?.notifications || !pro || !keys.length) return;
      if (!(await n.getPermissionsAsync()).granted) return;
      const entries: [string, string, string][] = JSON.parse(scheduleKey);
      const days = [...new Set(entries.map(([date]) => date))].sort().slice(0, SUNNAH_DAYS);
      // Before the multi-day schedule loads, today's prayer times are enough for today.
      if (!days.length && data?.prayers?.length) { days.push(day); entries.push(...data.prayers.map((p: any) => [day, p.name, String(p.time).slice(0, 5)] as [string, string, string])); }
      const now = Date.now(); const expiry = Date.parse(expiresAt || ''); const lang = getLanguage();
      const planned: { at: number; key: SunnahKey; label: string }[] = [];
      for (const date of days) {
        const dayPrayers = entries.filter(([d]) => d === date).map(([, name, time]) => ({ name, time }));
        const magrib = dayPrayers.find(p => p.name === 'Magrib');
        const slots = sunnahSlots({ prayers: dayPrayers, sunrise: date === day ? sunrise : undefined });
        for (const key of keys) for (const slot of slots[key] || []) {
          let at = zonedEpoch(date, slot.time, timezone);
          // The last third of the night falls after midnight: it belongs to the next calendar day.
          if (key === 'tahajud' && magrib && toMin(slot.time) < toMin(magrib.time)) at += 86_400_000;
          if (!Number.isFinite(at) || at <= now + 30_000 || !(at < expiry)) continue;
          planned.push({ at, key, label: slot.label[lang] });
        }
      }
      planned.sort((a, b) => a.at - b.at);
      const ids: string[] = [];
      for (const item of planned.slice(0, SUNNAH_BUDGET)) {
        if (cancelled) break;
        const seconds = Math.round((item.at - Date.now()) / 1000);
        if (seconds <= 0) continue;
        ids.push(await n.scheduleNotificationAsync({
          content: { title: `${translate(`sunnah.${item.key}` as any)} · ${item.label}`, body: translate(`sunnah.${item.key}Desc` as any), sound: true, data: { type: 'sunnah', key: item.key } },
          trigger: { type: n.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds, repeats: false, channelId: 'prayers' },
        }));
      }
      if (cancelled) { for (const id of ids) await n.cancelScheduledNotificationAsync(id).catch(() => {}); }
      else await storage.setItem(sunnahNotificationKey(user.user_id), ids as any);
    })().catch(() => {});
    return () => { cancelled = true; };
  }, [user?.user_id, settings?.notifications, pro, expiresAt, signature, scheduleKey, day, timezone, sunrise]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
