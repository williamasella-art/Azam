import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

/**
 * The full-screen Pro offer: shown once after the intro, and whenever a Pro-only action
 * (such as locking reels) needs it. Prices only ever come from Google Play; the saving is the
 * real difference between twelve monthly payments and one yearly payment, never a made-up
 * "was" price.
 */
export type OfferStep = 'plans' | 'gift' | 'trial';
export type OfferPrice = {
  basePlanId: 'monthly' | 'semiannual' | 'annual'; offerId: string | null; price: string; priceMicros: number; currency: string;
  period?: string; introPrice?: string | null; introPriceMicros?: number; introPeriod?: string | null; introCycles?: number;
};
/** Play offer on the annual base plan with a discounted first year (new subscribers only, set in Play Console). */
export const GIFT_OFFER_ID = 'gift-annual';
export type GiftPricing = { intro: string; regular: string; percent: number };
export type PlanPricing = {
  annual: { price: string; perMonth: string | null } | null;
  /** Six months paid at once: only when Play offers the "semiannual" base plan. */
  semiannual: { price: string; perMonth: string | null } | null;
  monthly: { price: string } | null;
  /** Whole percent saved by paying yearly; null when it cannot be computed honestly. */
  savePercent: number | null;
  /** The same against six monthly payments. */
  semiSavePercent: number | null;
};

export const OFFER_SEEN_KEY = 'azam-pro-offer-seen';

export function planPricing(offers: OfferPrice[], locale: string): PlanPricing {
  const base = (plan: OfferPrice['basePlanId']) => offers.find(o => o.basePlanId === plan && o.offerId === null) || null;
  const annual = base('annual'); const semiannual = base('semiannual'); const monthly = base('monthly');
  const money = (micros: number, currency: string) => {
    try { return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: currency === 'IDR' ? 0 : 2 }).format(micros / 1_000_000); }
    catch { return null; }
  };
  // The real gap to paying monthly for the same months, rounded down; null when it cannot be computed honestly.
  const saving = (plan: OfferPrice | null, months: number) => {
    if (!plan || !monthly || plan.currency !== monthly.currency || monthly.priceMicros <= 0) return null;
    const asMonthly = monthly.priceMicros * months;
    const percent = plan.priceMicros < asMonthly ? Math.floor(((asMonthly - plan.priceMicros) / asMonthly) * 100) : 0;
    return percent > 0 ? percent : null;
  };
  return {
    annual: annual ? { price: annual.price, perMonth: money(Math.round(annual.priceMicros / 12), annual.currency) } : null,
    semiannual: semiannual ? { price: semiannual.price, perMonth: money(Math.round(semiannual.priceMicros / 6), semiannual.currency) } : null,
    monthly: monthly ? { price: monthly.price } : null,
    savePercent: saving(annual, 12),
    semiSavePercent: saving(semiannual, 6),
  };
}

/**
 * The welcome-gift discount, only when Play really offers it to this account: a first-year price below the
 * regular yearly price. The percent is the real difference; no offer means no gift step at all.
 */
export function giftPricing(offers: OfferPrice[]): GiftPricing | null {
  const gift = offers.find(o => o.basePlanId === 'annual' && o.offerId === GIFT_OFFER_ID);
  if (!gift?.introPrice || !gift.introPriceMicros || gift.priceMicros <= 0) return null;
  if (gift.introPriceMicros >= gift.priceMicros || (gift.introCycles ?? 1) !== 1) return null;
  if (gift.period && gift.introPeriod && gift.period !== gift.introPeriod) return null;
  const percent = Math.floor(((gift.priceMicros - gift.introPriceMicros) / gift.priceMicros) * 100);
  return percent >= 1 ? { intro: gift.introPrice, regular: gift.price, percent } : null;
}

/** Sample prices for previews in test builds only; marked as samples on screen, never sold. */
export function sampleOffers(): OfferPrice[] {
  return [
    { basePlanId: 'monthly', offerId: null, price: 'Rp16.900', priceMicros: 16_900_000_000, currency: 'IDR', period: 'P1M' },
    { basePlanId: 'semiannual', offerId: null, price: 'Rp89.000', priceMicros: 89_000_000_000, currency: 'IDR', period: 'P6M' },
    { basePlanId: 'annual', offerId: null, price: 'Rp169.000', priceMicros: 169_000_000_000, currency: 'IDR', period: 'P1Y' },
    { basePlanId: 'annual', offerId: GIFT_OFFER_ID, price: 'Rp169.000', priceMicros: 169_000_000_000, currency: 'IDR', period: 'P1Y', introPrice: 'Rp84.500', introPriceMicros: 84_500_000_000, introPeriod: 'P1Y', introCycles: 1 },
  ];
}

/**
 * Web preview only (`?demoPrices=1` in a dev build): sample offers so the paywall, gift and trial screens can be
 * checked without Play. Native builds always read Play.
 */
export function demoOffers(): OfferPrice[] | null {
  if (!__DEV__ || Platform.OS !== 'web' || typeof window === 'undefined' || !window.location?.search?.includes('demoPrices')) return null;
  return sampleOffers();
}

/**
 * Test builds: the whole offer (plans, gift, trial) with sample prices, also for a Pro account. Buttons buy nothing.
 * Opened with this reason from the test tools in Settings.
 */
export const PREVIEW_REASON = 'preview';
/** "Lihat lagi cara penggunaan" ends on the offer for members without Pro. */
export const GUIDE_REASON = 'guide';

let current: { open: boolean; step: OfferStep; reason: string } = { open: false, step: 'plans', reason: '' };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(listener => listener());
export function showProOffer(step: OfferStep = 'plans', reason = '') { current = { open: true, step, reason }; emit(); }
export function setOfferStep(step: OfferStep) { current = { ...current, step }; emit(); }
export function hideProOffer() { if (current.open) { current = { ...current, open: false }; emit(); } }
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const snapshot = () => current;
export const useProOffer = () => useSyncExternalStore(subscribe, snapshot, snapshot);
