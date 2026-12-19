import { useEffect } from 'react';
import { useApp, useLocalMinute } from '@/src/AppContext';
import { refreshPrayerWidgets, syncWidgets } from '@/src/widgets/widgetData';
import { translate, useI18n } from '@/src/i18n';
import { PRAYER_NAMES } from '@/src/checkin-offline';
import { hijriLabel } from '@/src/islamic-calendar';

/** Pushes prayer times, the daily verse and today's check-ins to the home/lock-screen widgets. */
export function WidgetSync() {
  const { settings, prayers, daily, user, day, progress, pendingCheckins } = useApp(); const localMinute = useLocalMinute(); const { lang } = useI18n();
  const list = prayers.data?.prayers; const verse = daily.data;
  const hijriDate = prayers.data?.hijri;
  const hijri = hijriDate ? hijriLabel(hijriDate.day, hijriDate.month.number, hijriDate.year) : '';
  const hasSettings = !!settings;
  const serverDone: string[] = progress.data?.date === day && Array.isArray(progress.data?.today) ? progress.data.today : [];
  const pending = (pendingCheckins || []).filter((item: any) => item.date === day);
  const done = PRAYER_NAMES.filter(name => {
    const local = pending.filter((item: any) => item.prayer === name).sort((a: any, b: any) => b.updatedAt - a.updatedAt)[0];
    return local ? local.completed : serverDone.includes(name);
  }).join(',');
  const userId = user?.user_id;
  useEffect(() => {
    if (!hasSettings || !list?.length) return;
    void syncWidgets({
      city: settings.city, timezone: prayers.data?.timezone || settings.timezone, prayers: list,
      verse: verse ? { teksArab: verse.teksArab, teksIndonesia: verse.teksIndonesia, surah: verse.surah, nomorAyat: verse.nomorAyat } : null,
      updatedAt: new Date().toISOString(),
      userId, date: day, done: done ? done.split(',') : [],
      labels: {
        heading: translate('widget.checkinHeading'), allDone: translate('widget.allDone'), openApp: translate('widget.openApp'),
        prayers: Object.fromEntries(PRAYER_NAMES.map(name => [name, translate(`prayer.${name}` as any)])),
      },
      lang, hijri,
    }).catch(() => { /* Widgets are optional; the in-app schedule is unaffected. */ });
  }, [hasSettings, settings?.city, settings?.timezone, list, verse, prayers.data?.timezone, userId, day, done, lang, hijri]);
  // The next-prayer widgets show minutes left: redraw them each minute while the app is open.
  useEffect(() => { void refreshPrayerWidgets(); }, [localMinute]);
  return null;
}
