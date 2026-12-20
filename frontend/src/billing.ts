import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState, Linking } from 'react-native';
import { api } from './api';
import { translate } from './i18n';
import { storage } from './utils/storage';
import { proUserKey, type ProEntitlement } from './pro';
import { GIFT_OFFER_ID } from './pro-offer';
import { forgetCheckout, rememberCheckout, reportConversion } from './meta-events';
import { playBilling, type BillingOffer, type BillingPlan, type BillingPurchase } from '../modules/azam-billing/src';

export type BillingState = 'idle' | 'checkout' | 'pending' | 'verifying' | 'retry' | 'error';
export type BillingPreparation = {
  product_id: string; base_plan_id: BillingPlan; offer_id: string | null;
  obfuscated_account_id: string; trial_eligible: boolean;
};
export function selectBillingOffer(offers: BillingOffer[], plan: BillingPlan, trialEligible: boolean, gift = false) {
  const matching = offers.filter(value => value.basePlanId === plan && value.productId === 'azam_pro');
  if (gift) return matching.find(value => value.offerId === GIFT_OFFER_ID && (value.introPriceMicros || 0) > 0) || null;
  return (trialEligible ? matching.find(value => value.offerId === `trial-${plan}-3d` && value.trialDays === 3) : undefined)
    || matching.find(value => value.offerId === null) || null;
}
const pendingKey = (userId: string) => `play-pending-${proUserKey(userId)}`;
export const clearPendingPurchases = (userId: string) => storage.secureRemove(pendingKey(userId));
async function pendingTokens(userId: string): Promise<string[]> {
  const value = await storage.secureGet<any>(pendingKey(userId), []);
  return typeof value === 'string' ? value ? [value] : [] : Array.isArray(value) ? value.filter(item => typeof item === 'string') : [];
}

/** Purchase callbacks may be lost on process death: query Play on resume and retry server verification. */
export function useBilling(user: { user_id: string; guest?: boolean } | null,
  accept: (value: ProEntitlement, userId: string) => Promise<ProEntitlement>) {
  const [offers, setOffers] = useState<BillingOffer[]>([]);
  const [state, setState] = useState<BillingState>('idle');
  const [error, setError] = useState('');
  const owner = useRef(user?.user_id);
  useLayoutEffect(() => { owner.current = user?.user_id; }, [user?.user_id]);
  const busy = useRef(false);
  const jobs = useRef(new Map<string, Promise<void>>());
  const lanes = useRef(new Map<string, Promise<void>>());
  const stateRef = useRef(state);
  useLayoutEffect(() => { stateRef.current = state; }, [state]);
  const restoreFlight = useRef<Promise<void> | null>(null);
  const verify = useCallback(async (purchase: BillingPurchase, userId: string) => {
    if (owner.current !== userId || !purchase.products.includes('azam_pro')) return;
    if (purchase.state === 'pending') { setState('pending'); return; }
    if (purchase.state !== 'purchased') return;
    const jobKey = `${userId}:${purchase.purchaseToken}`;
    if (jobs.current.has(jobKey)) return jobs.current.get(jobKey);
    const job = (lanes.current.get(userId) || Promise.resolve()).catch(() => {}).then(async () => {
      if (owner.current !== userId) return;
      setState('verifying'); setError('');
      // Retry queue is account-scoped and contains tokens only, never a grant.
      try {
        await storage.secureSet(pendingKey(userId), [...new Set([...await pendingTokens(userId), purchase.purchaseToken])] as any);
        const entitlement = await api<ProEntitlement>('/billing/verify', { purchase_token: purchase.purchaseToken }, 'POST', 30000, { fresh: true });
        await accept(entitlement, userId);
        void reportConversion(entitlement, purchase.purchaseToken);
        if (owner.current === userId) {
          const remaining = (await pendingTokens(userId)).filter(token => token !== purchase.purchaseToken);
          await storage.secureSet(pendingKey(userId), remaining as any);
          setState(remaining.length ? 'retry' : 'idle');
        }
      } catch (cause: any) {
        if (owner.current !== userId) return;
        if (cause.status && cause.status < 500 && cause.status !== 409) {
          await storage.secureSet(pendingKey(userId), (await pendingTokens(userId)).filter(token => token !== purchase.purchaseToken) as any);
          setState('error');
        } else setState('retry');
        setError(cause.message || translate('ui3.billing.verifying'));
      }
    });
    jobs.current.set(jobKey, job);
    lanes.current.set(userId, job);
    try { await job; } finally { jobs.current.delete(jobKey); if (lanes.current.get(userId) === job) lanes.current.delete(userId); }
  }, [accept]);
  const loadOffers = useCallback(async () => {
    const result = await playBilling.getProducts();
    setOffers(result); return result;
  }, []);
  const restore = useCallback(async (recoverCheckout = false) => {
    const userId = user?.user_id;
    if (!userId || !playBilling.supported) return;
    if (restoreFlight.current) return restoreFlight.current;
    const job = (async () => {
      const owned = await playBilling.getPurchases();
      if (owner.current !== userId) return;
      if (recoverCheckout) {
        busy.current = false;
        if (stateRef.current === 'checkout' && !owned.some(value => value.products.includes('azam_pro'))) setState('idle');
      }
      for (const purchase of owned) {
        if (owner.current !== userId) return;
        await verify(purchase, userId);
      }
      const tokens = await pendingTokens(userId);
      for (const token of tokens) {
        if (!owned.some(value => value.purchaseToken === token)) await verify({ purchaseToken: token, products: ['azam_pro'], state: 'purchased', accountId: null }, userId);
      }
      if (!owned.some(value => value.products.includes('azam_pro')) && !tokens.length && owner.current === userId
        && ![...jobs.current.keys()].some(key => key.startsWith(`${userId}:`)) && !busy.current) {
        setState('idle'); setError('');
      }
    })();
    restoreFlight.current = job;
    try { await job; } finally { if (restoreFlight.current === job) restoreFlight.current = null; }
  }, [user?.user_id, verify]);
  /** `trial: false` buys the plan straight away even when the account could still start the free trial; `gift` uses the welcome-gift discount offer. */
  const buy = useCallback(async (plan: BillingPlan, trial = true, gift = false) => {
    if (busy.current) return;
    // No sign-in needed: Google Play takes the payment; a guest account can subscribe and restore.
    if (!user?.user_id) throw new Error(translate('ui9.billing.noAccount'));
    const userId = user.user_id;
    busy.current = true; setError(''); setState('checkout');
    try {
      const preparation = await api<BillingPreparation>('/billing/prepare', { plan }, 'POST', 15000, { fresh: true });
      const freshOffers = await loadOffers();
      const owned = await playBilling.getPurchases();
      const current = owned.find(value => value.products.includes('azam_pro') && value.state === 'purchased');
      if (owned.some(value => value.products.includes('azam_pro') && value.state === 'pending')) { busy.current = false; setState('pending'); return; }
      const offer = selectBillingOffer(freshOffers, plan, trial && preparation.trial_eligible && !current, gift && !current);
      if (!offer) throw new Error(translate('ui3.billing.noOffer'));
      if (current && current.accountId && current.accountId !== preparation.obfuscated_account_id) throw new Error(translate('ui3.billing.otherAccount'));
      if (owner.current !== userId) return;
      // Ad measurement only (no-op without a Meta App ID): the first-year price for the welcome gift.
      rememberCheckout({ plan, currency: offer.currency,
        priceMicros: offer.offerId === GIFT_OFFER_ID && offer.introPriceMicros ? offer.introPriceMicros : offer.priceMicros });
      const result = await playBilling.purchase(offer, preparation.obfuscated_account_id, current?.purchaseToken || null);
      if (owner.current !== userId) return;
      if (result.code === 1) { forgetCheckout(); setState('idle'); busy.current = false; }
      // OK only means checkout launched, not payment completed. Callback grants nothing itself.
    } catch (cause: any) {
      forgetCheckout();
      if (owner.current === userId) { busy.current = false; setState('error'); setError(cause.message); }
      throw cause;
    }
  }, [loadOffers, user]);
  useEffect(() => {
    busy.current = false; restoreFlight.current = null;
    const reset = setTimeout(() => { setState('idle'); setError(''); }, 0);
    if (!user?.user_id || !playBilling.supported) return () => clearTimeout(reset);
    const userId = user.user_id;
    const listener = playBilling.subscribe(event => {
      if (owner.current !== userId) return;
      busy.current = false;
      if (event.code === 1) { forgetCheckout(); setState('idle'); return; }
      if (event.code !== 0) { forgetCheckout(); setState('error'); setError(translate('ui3.billing.payFailed')); return; }
      for (const purchase of event.purchases) void verify(purchase, userId);
    });
    let lastRestore = 0;
    const run = (recoverCheckout = false) => {
      if (busy.current && !recoverCheckout) return;
      lastRestore = Date.now();
      void restore(recoverCheckout).catch(() => {
        if (owner.current === userId && recoverCheckout && stateRef.current === 'checkout') {
          busy.current = false; setState('retry');
        }
      });
    };
    run();
    const subscription = AppState.addEventListener('change', value => { if (value === 'active') run(true); });
    const timer = setInterval(() => {
      if (['retry', 'pending'].includes(stateRef.current) || Date.now() - lastRestore >= 5 * 60000) run();
    }, 60000);
    return () => { clearTimeout(reset); listener.remove(); subscription.remove(); clearInterval(timer); };
  }, [restore, user?.user_id, verify]);
  return { supported: playBilling.supported, offers, state, error, loadOffers, buy, restore,
    manage: () => Linking.openURL('https://play.google.com/store/account/subscriptions?sku=azam_pro&package=com.emergent.qurandaily.fst79v') };
}
