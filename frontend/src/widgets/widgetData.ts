import { NativeModules, Platform, TurboModuleRegistry } from 'react-native';
import { storage } from '@/src/utils/storage';
import type { Lang } from '@/src/i18n';

export const WIDGET_DATA_KEY = 'azam-widget-data';
export const APP_GROUP = 'group.com.emergent.qurandaily.fst79v';
/** azan = next prayer 4×2 (the original countdown widget, restyled), azanMini = next prayer 2×2. */
export const ANDROID_WIDGETS = { ayat: 'AzamAyat', azan: 'AzamAzan', azanMini: 'AzamAzanMini', checkin: 'AzamCheckin' } as const;
export const PRAYER_WIDGETS = [ANDROID_WIDGETS.azan, ANDROID_WIDGETS.azanMini] as const;
/** Older builds: set once the widget was offered (or asked for). Read only to count that first offer. */
export const WIDGET_PROMPT_KEY = 'azam-widget-prompted';
/** True once a widget was asked for, or the last offer was shown: no more offers. */
export const WIDGET_OFFER_DONE_KEY = 'azam-widget-offer-done';
/** How many times the widget was offered and when last ("count|ms"); see widgetOffer.ts. */
export const WIDGET_OFFERS_KEY = 'azam-widget-offers';

/** True only in an Android native build that contains the widget module (false in Expo Go, where the JS exists but the native side does not). */
export function isNativeWidgetAvailable() {
  if (Platform.OS !== 'android') return false;
  try {
    return !!(TurboModuleRegistry.get('AndroidWidget') || NativeModules.AndroidWidget);
  } catch {
    return false;
  }
}

export type WidgetData = {
  city: string; timezone: string;
  prayers: { name: string; time: string }[];
  verse: { teksArab: string; teksIndonesia: string; surah: string; nomorAyat: number } | null;
  updatedAt: string;
  /** Quick check-in widget: who, which local day, what is already logged, and copy in the user's language. */
  userId?: string; date?: string; done?: string[];
  labels?: { heading: string; allDone: string; openApp: string; prayers: Record<string, string> };
  /** App language at sync time: the headless widget task starts with the phone's language, not the user's choice. */
  lang?: Lang;
  /** Today's Hijri date, already formatted ("24 Jumadil Akhir 1448 H"). */
  hijri?: string;
};

/** Local date and minutes-of-day in the schedule's timezone. */
export function localClock(timezone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone || 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(now);
  const v = (type: string) => parts.find(p => p.type === type)?.value || '00';
  return { date: `${v('year')}-${v('month')}-${v('day')}`, minutes: (Number(v('hour')) % 24) * 60 + Number(v('minute')) };
}

const toMinutes = (time: string) => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };

/** Which chips the check-in widget can log right now, and whether a tap counts as on time. */
export function widgetCheckinState(data: WidgetData, now = new Date()) {
  const clock = localClock(data.timezone, now);
  const sameDay = data.date === clock.date;
  const done = new Set(sameDay ? data.done || [] : []);
  return data.prayers.map((p, i) => {
    const start = toMinutes(p.time); const next = data.prayers[i + 1];
    const open = sameDay && clock.minutes >= start;
    return { name: p.name, time: p.time, done: done.has(p.name), open, status: !next || clock.minutes < toMinutes(next.time) ? 'ontime' as const : 'late' as const };
  });
}

/** Next prayer for the widget, computed at render time (widgets cannot tick every second). */
export function nextPrayer(data: WidgetData, now = new Date()) {
  const local = new Intl.DateTimeFormat('en-GB', { timeZone: data.timezone || 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
  const [h, m] = local.split(':').map(Number); const nowMin = h * 60 + m;
  const upcoming = data.prayers.find(p => { const [ph, pm] = p.time.split(':').map(Number); return ph * 60 + pm > nowMin; });
  const target = upcoming || data.prayers[0];
  if (!target) return null;
  const [th, tm] = target.time.split(':').map(Number);
  let diff = th * 60 + tm - nowMin; if (!upcoming) diff += 1440;
  // The widget turns `minutes` into text in the app language (prayerWidgetModel minutesLeftLabel).
  return { ...target, tomorrow: !upcoming, minutes: diff };
}

/* eslint-disable @typescript-eslint/no-require-imports -- native modules are loaded lazily so Expo Go / web never touch them. */

/**
 * Redraws only the two next-prayer widgets, with the minutes as of now.
 * Cadence: every minute while the app is open (WidgetSync), on every schedule sync, and in the
 * background by the system every 30 minutes (updatePeriodMillis; Android allows no less).
 * A placed widget can also be stale until then: tapping it opens Azam, which redraws it at once.
 */
export async function refreshPrayerWidgets(data?: WidgetData | null) {
  if (!isNativeWidgetAvailable()) return;
  try {
    const current = data ?? ((await storage.getItem<any>(WIDGET_DATA_KEY, null)) as WidgetData | null);
    const { requestWidgetUpdate } = require('react-native-android-widget');
    const { PrayerWidget } = require('./PrayerWidget');
    await requestWidgetUpdate({ widgetName: ANDROID_WIDGETS.azan, renderWidget: (info: { width: number; height: number }) => PrayerWidget({ data: current, size: 'wide', width: info.width, height: info.height }) });
    await requestWidgetUpdate({ widgetName: ANDROID_WIDGETS.azanMini, renderWidget: (info: { width: number; height: number }) => PrayerWidget({ data: current, size: 'square', width: info.width, height: info.height }) });
  } catch { /* A build without the widget module, or without the 2×2 receiver yet. */ }
}

/** How many next-prayer widgets are on the home screen (0 when unknown). */
export async function placedPrayerWidgets() {
  if (!isNativeWidgetAvailable()) return 0;
  try {
    const { getWidgetInfo } = require('react-native-android-widget');
    const lists = await Promise.all(PRAYER_WIDGETS.map(name => getWidgetInfo(name).catch(() => [])));
    return lists.reduce((sum: number, list: unknown[]) => sum + list.length, 0);
  } catch { return 0; }
}

/**
 * Asks the launcher to pin a widget (AppWidgetManager.requestPinAppWidget, Android 8+).
 * 'requested' means the launcher showed its own dialog; the user still confirms there.
 * 'unsupported': this launcher (or build) cannot pin from an app; the user adds it from the widget list.
 */
export async function pinWidget(widgetName: string): Promise<'requested' | 'unsupported'> {
  if (!isNativeWidgetAvailable()) return 'unsupported';
  try {
    const { requestPinWidget } = require('react-native-android-widget');
    return (await requestPinWidget({ widgetName })) ? 'requested' : 'unsupported';
  } catch { return 'unsupported'; }
}

/** Persists widget data and asks both platforms' widgets to redraw. No-op in Expo Go / web. */
export async function syncWidgets(data: WidgetData) {
  await storage.setItem(WIDGET_DATA_KEY, data as any);
  if (Platform.OS === 'android') {
    try {
      const { requestWidgetUpdate } = require('react-native-android-widget');
      const { AyatWidget, CheckinWidget } = require('./AzamWidgets');
      await requestWidgetUpdate({ widgetName: ANDROID_WIDGETS.ayat, renderWidget: () => AyatWidget({ data }) });
      await requestWidgetUpdate({ widgetName: ANDROID_WIDGETS.checkin, renderWidget: () => CheckinWidget({ data }) });
    } catch { /* Native widget module is only present in a development or store build. */ }
    await refreshPrayerWidgets(data);
  } else if (Platform.OS === 'ios') {
    try {
      const { ExtensionStorage } = require('@bacons/apple-targets');
      const store = new ExtensionStorage(APP_GROUP);
      store.set('widget', JSON.stringify(data));
      ExtensionStorage.reloadWidget();
    } catch { /* WidgetKit extension exists only in a native build. */ }
  }
}
