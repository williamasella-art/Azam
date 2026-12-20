import Constants from 'expo-constants';
import { Platform } from 'react-native';
import type { ProEntitlement } from './pro';
import { storage } from './utils/storage';

/**
 * Meta (Facebook) app events, so ads can be measured against real subscribers.
 *
 * This file sends two standard events, StartTrial and Subscribe, only after our server has verified the
 * Google Play purchase. The SDK itself also logs installs and app opens with the advertising ID
 * (autoLogAppEvents, see app.config.ts); Settings → Privacy says so. Nothing about prayers, location or
 * any other use of the app is ever sent.
 * Android builds made with a Meta App ID (META_APP_ID + META_CLIENT_TOKEN, see app.config.ts) only;
 * everywhere else every function here does nothing.
 *
 * A purchase counts once. A restore after reinstalling, or a subscription bought on another phone,
 * is not a new conversion: StartTrial needs a checkout started on this phone, and Subscribe needs
 * that checkout or a trial this phone reported earlier (the trial turning into a paid plan).
 */
export type MetaCheckout = { plan: string; priceMicros: number; currency: string; at: number };
export type MetaLedger = { trials: Record<string, { priceMicros: number; currency: string }>; paid: string[] };
export type MetaEvent = { name: 'StartTrial' | 'Subscribe'; value: number; currency: string; plan: string };
type MetaLogger = { logEvent(name: string, value: number, params: Record<string, string | number>): void };

const CHECKOUT_KEY = 'meta-checkout';
const LEDGER_KEY = 'meta-ledger';
/**
 * A checkout started this long ago still counts as "just bought": the app may be killed mid-way, and a
 * cash payment at a shop (a pending purchase in Play) can take a day or two. A cancelled or failed
 * checkout is forgotten at once, so only the purchase itself can use it.
 */
export const CHECKOUT_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 20;
export const EMPTY_LEDGER: MetaLedger = { trials: {}, paid: [] };

export const metaEnabled = Platform.OS === 'android' && Constants.expoConfig?.extra?.metaEnabled === true;

/** A short id for a purchase token, so the token itself is not stored a second time. */
export function tokenKey(token: string) {
  let a = 0x811c9dc5; let b = 0x01000193 ^ token.length;
  for (let i = 0; i < token.length; i++) {
    a = Math.imul(a ^ token.charCodeAt(i), 0x01000193) >>> 0;
    b = Math.imul(b ^ token.charCodeAt(token.length - 1 - i), 0x01000193) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

function readLedger(value: unknown): MetaLedger {
  const raw = value as Partial<MetaLedger> | null;
  const trials = raw && typeof raw.trials === 'object' && raw.trials ? raw.trials : {};
  const paid = Array.isArray(raw?.paid) ? raw.paid.filter(item => typeof item === 'string') : [];
  return { trials, paid };
}

function readCheckout(value: unknown): MetaCheckout | null {
  const raw = value as Partial<MetaCheckout> | null;
  return raw && typeof raw.at === 'number' && typeof raw.priceMicros === 'number' && typeof raw.currency === 'string'
    ? { plan: String(raw.plan || ''), priceMicros: raw.priceMicros, currency: raw.currency, at: raw.at } : null;
}

/** Pure decision: which events a verified entitlement adds, and the ledger after sending them. */
export function conversionEvents(entitlement: Pick<ProEntitlement, 'active' | 'source' | 'phase' | 'plan'> | null,
  token: string, checkout: MetaCheckout | null, ledger: MetaLedger, now: number) {
  const none = { events: [] as MetaEvent[], ledger, usedCheckout: false };
  if (!entitlement?.active || entitlement.source !== 'google_play' || !token) return none;
  const key = tokenKey(token);
  const fresh = checkout && now >= checkout.at && now - checkout.at <= CHECKOUT_WINDOW_MS ? checkout : null;
  const plan = entitlement.plan || fresh?.plan || 'unknown';
  if (entitlement.phase === 'trial') {
    if (ledger.trials[key] || ledger.paid.includes(key) || !fresh) return none;
    const kept = Object.entries(ledger.trials).slice(-(MAX_ENTRIES - 1));
    return {
      events: [{ name: 'StartTrial', value: 0, currency: fresh.currency, plan }] as MetaEvent[],
      ledger: { ...ledger, trials: { ...Object.fromEntries(kept), [key]: { priceMicros: fresh.priceMicros, currency: fresh.currency } } },
      usedCheckout: true,
    };
  }
  // Grace means a renewal payment failed: no money yet, so it waits for "paid".
  if (entitlement.phase !== 'paid' || ledger.paid.includes(key)) return none;
  const source = fresh || ledger.trials[key];
  if (!source) return none;
  const { [key]: _done, ...trials } = ledger.trials;
  return {
    events: [{ name: 'Subscribe', value: source.priceMicros / 1_000_000, currency: source.currency, plan }] as MetaEvent[],
    ledger: { trials, paid: [...ledger.paid, key].slice(-MAX_ENTRIES) },
    usedCheckout: !!fresh,
  };
}

let logger: MetaLogger | null | undefined;
function metaLogger(): MetaLogger | null {
  if (!metaEnabled) return null;
  if (logger === undefined) {
    try {
      logger = require('react-native-fbsdk-next').AppEventsLogger as MetaLogger; // eslint-disable-line @typescript-eslint/no-require-imports
    } catch { logger = null; }
  }
  return logger;
}

/** Called just before Google Play's checkout opens. */
export function rememberCheckout(checkout: Omit<MetaCheckout, 'at'>) {
  if (!metaEnabled) return;
  void storage.setItem(CHECKOUT_KEY, { ...checkout, at: Date.now() } as any);
}

/** Checkout cancelled or failed: a later restore must not look like a purchase. */
export function forgetCheckout() {
  if (!metaEnabled) return;
  void storage.removeItem(CHECKOUT_KEY);
}

let queue: Promise<void> = Promise.resolve();
/** After the server verified a purchase token. Never throws; checks run one at a time. */
export function reportConversion(entitlement: ProEntitlement | null, token: string): Promise<void> {
  const log = metaLogger();
  if (!log) return Promise.resolve();
  queue = queue.then(async () => {
    const result = conversionEvents(entitlement, token, readCheckout(await storage.getItem(CHECKOUT_KEY, null)),
      readLedger(await storage.getItem(LEDGER_KEY, null)), Date.now());
    if (!result.events.length) return;
    // Write first: a crash after this may lose one event, but can never send it twice.
    if (!await storage.setItem(LEDGER_KEY, result.ledger as any)) return;
    if (result.usedCheckout) await storage.removeItem(CHECKOUT_KEY);
    for (const event of result.events) {
      log.logEvent(event.name, event.value, { fb_currency: event.currency, fb_content_type: 'subscription', fb_content_id: event.plan });
    }
  }).catch(() => {});
  return queue;
}
