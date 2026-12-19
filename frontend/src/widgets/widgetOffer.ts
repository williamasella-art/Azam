/**
 * When Azam offers the next-prayer widget (Android):
 * 1. once, right after the first real use of the blocker or the social-media time limit;
 * 2. once more, 7 days later, if the user said "later" and still has no Azam widget on the home screen;
 * never again after that, or once a widget was asked for. The Settings "Widget" row always works.
 */
export const WIDGET_REOFFER_DAYS = 7;
export const WIDGET_MAX_OFFERS = 2;
const DAY_MS = 24 * 60 * 60 * 1000;

export type WidgetOfferState = { done: boolean; offers: number; lastAt: number };

export function widgetOfferDue(state: WidgetOfferState, used: boolean, now: number): boolean {
  if (state.done || state.offers >= WIDGET_MAX_OFFERS) return false;
  if (state.offers === 0) return used;
  return now - state.lastAt >= WIDGET_REOFFER_DAYS * DAY_MS;
}

/** Stored as "count|lastShownMs". */
export function parseWidgetOffers(raw: string | null | undefined): { offers: number; lastAt: number } | null {
  if (!raw) return null;
  const [count, at] = raw.split('|').map(Number);
  return { offers: Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0, lastAt: Number.isFinite(at) ? at : 0 };
}

export const formatWidgetOffers = (offers: number, lastAt: number) => `${offers}|${lastAt}`;
