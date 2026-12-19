import { translate } from '@/src/i18n';
import { nextPrayer, type WidgetData } from './widgetData';

/** The 4×2 ("wide") and 2×2 ("square") next-prayer widgets. */
export type PrayerWidgetSize = 'wide' | 'square';

// Same scenes as the Home hero (PrayerHeroBackground): Magrib and Isya share the night sky.
const DAWN = require('../../assets/images/prayer-hero/subuh.webp');
const NOON = require('../../assets/images/prayer-hero/zuhur.webp');
const AFTERNOON = require('../../assets/images/prayer-hero/asar.webp');
const NIGHT = require('../../assets/images/gen/hero_birds.jpg');
export const WIDGET_SKY: Record<string, { image: number; ratio: number }> = {
  Subuh: { image: DAWN, ratio: 1152 / 768 }, Zuhur: { image: NOON, ratio: 1152 / 768 }, Asar: { image: AFTERNOON, ratio: 1152 / 768 },
  Magrib: { image: NIGHT, ratio: 1000 / 558 }, Isya: { image: NIGHT, ratio: 1000 / 558 },
};
export const skyFor = (prayer?: string) => WIDGET_SKY[prayer || 'Isya'] || WIDGET_SKY.Isya;

/** Size (dp) to scale the scene to so it covers a w×h box without stretching; the view then centre-crops it. */
export function coverSize(ratio: number, width: number, height: number) {
  const w = Math.max(width, height * ratio);
  return { width: Math.ceil(w), height: Math.ceil(w / ratio) };
}

export type PrayerWidgetModel = {
  /** Prayer whose scene is shown (tomorrow's Subuh after Isya). */
  sky: string;
  eyebrow: string; name: string; time: string; left: string; footer: string; city: string;
  row: { key: string; label: string; time: string; next: boolean; past: boolean }[];
};

const dotted = (time: string) => time.replace(':', '.');

/** Remaining time in the widget's language: "42 menit lagi", "1 j 05 mnt lagi". */
export function minutesLeftLabel(minutes: number, lang?: WidgetData['lang']) {
  const m = Math.max(1, Math.round(minutes));
  return m >= 60
    ? translate('ui5.widget.hourLeft', { h: Math.floor(m / 60), m: String(m % 60).padStart(2, '0') }, lang)
    : translate('ui5.widget.minLeft', { m }, lang);
}

/**
 * Everything the next-prayer widgets show, worked out at render time from the synced schedule.
 * A widget cannot tick, so the minutes are as of this render (see refreshPrayerWidgets for the cadence).
 */
export function prayerWidgetModel(data: WidgetData | null, now = new Date()): PrayerWidgetModel | null {
  const next = data?.prayers?.length ? nextPrayer(data, now) : null;
  if (!data || !next) return null;
  const lang = data.lang;
  const tr = (key: string) => translate(key as any, undefined, lang);
  const nextIndex = data.prayers.findIndex(p => p.name === next.name);
  return {
    sky: next.name,
    eyebrow: `${tr('ui3.widget.nextPrayer')}${next.tomorrow ? tr('ui3.widget.tomorrowSuffix') : ''}`,
    name: tr(`prayer.${next.name}`), time: dotted(next.time), left: minutesLeftLabel(next.minutes, lang),
    footer: data.hijri || '', city: data.city || '',
    row: data.prayers.map((p, i) => ({ key: p.name, label: tr(`prayer.${p.name}`), time: dotted(p.time),
      next: i === nextIndex, past: next.tomorrow ? i !== nextIndex : i < nextIndex })),
  };
}

/** A believable schedule for the in-app preview before the real one has loaded. */
export function sampleWidgetData(city: string, timezone: string, lang?: WidgetData['lang']): WidgetData {
  return { city, timezone, lang, verse: null, updatedAt: new Date().toISOString(),
    prayers: [{ name: 'Subuh', time: '04:30' }, { name: 'Zuhur', time: '11:55' }, { name: 'Asar', time: '15:15' }, { name: 'Magrib', time: '17:58' }, { name: 'Isya', time: '19:10' }] };
}
