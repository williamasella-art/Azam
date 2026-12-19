import { translate } from './i18n';

/* Islamic events and Hijri dates arrive from the server in Indonesian ("5 Rajab 1448 H").
   These helpers show them in the app language. Indonesian output is unchanged. */

export function hijriLabel(day: number | string, month: number | string, year: number | string) {
  const m = Number(month);
  const name = m >= 1 && m <= 12 ? translate(`hijri.m${m}` as any) : String(month);
  return translate('hijri.format', { d: day, m: name, y: year });
}

/** `key` is "{hijriYear}-{month}-{day}" from /islamic-events. */
export function localizeEvent<T extends { key: string; name: string; description?: string; hijri?: string }>(event: T): T {
  const [year, month, day] = String(event.key).split('-').map(Number);
  if (!year || !month || !day) return event;
  const base = `event.${month}-${day}`;
  const name = translate(`${base}.name` as any);
  const description = translate(`${base}.desc` as any);
  return {
    ...event,
    name: name === `${base}.name` ? event.name : name,
    description: description === `${base}.desc` ? event.description : description,
    hijri: hijriLabel(day, month, year),
  };
}
