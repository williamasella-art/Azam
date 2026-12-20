import React, { useEffect, useMemo, useState } from 'react';
import { Image, Modal, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { cancelAnimation, Easing, FadeIn, FadeInDown, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming, ZoomIn } from 'react-native-reanimated';
import { useApp, useNav, useModal } from '@/src/AppContext';
import { useI18n } from '@/src/i18n';
import { hasPro, trialInfo } from '@/src/pro';
import { ICON3D, STORY_ART } from '@/src/assets';
import { storage } from '@/src/utils/storage';
import { Icon, T, Tap } from '@/src/components/ui';
import { TrialTimeline } from '@/src/components/GrowthCards';
import { STORY } from '@/src/components/onboarding/Typewriter';
import { demoOffers, giftPricing, hideProOffer, OFFER_SEEN_KEY, planPricing, PREVIEW_REASON, sampleOffers, setOfferStep, showProOffer, useProOffer, type GiftPricing } from '@/src/pro-offer';
import { devToolsEnabled } from '@/src/components/DevTools';
import { useDecorLoops } from '@/src/lite';
import { QUIET_SCROLL } from '@/src/scroll';

const ENTER = (i: number) => FadeInDown.delay(80 + i * 70).duration(340).easing(Easing.out(Easing.cubic));
const BG = ['#04101F', '#071B31', '#0A2A47'] as const;
const APPS = ['logo-instagram', 'logo-tiktok', 'logo-youtube', 'logo-facebook'] as const;
const BENEFITS = [
  { art: ICON3D.shield, key: 'ui9.offer.b1' },
  { art: ICON3D.alarm, key: 'ui9.offer.b2' },
  { art: ICON3D.sunnah, key: 'ui9.offer.b3' },
  { art: ICON3D.rakaat, key: 'ui9.offer.b4' },
  { art: ICON3D.palette, key: 'ui9.offer.b5' },
] as const;

/** Opens the offer once, the first time a non-Pro user reaches Home after the intro (after the check-in tutorial, never over it). */
export function ProOfferGate() {
  const { user, settings, introDone } = useApp(); const modal = useModal(); const { screen } = useNav();
  const ready = !!user && !!settings?.onboarded && introDone && screen === 'home' && !hasPro(settings)
    && !modal;
  useEffect(() => {
    if (!ready) return;
    let live = true;
    const timer = setTimeout(() => {
      void storage.getItem(OFFER_SEEN_KEY, false).then(seen => {
        if (!live || seen) return;
        void storage.setItem(OFFER_SEEN_KEY, true);
        showProOffer('plans', 'intro');
      });
    }, 900);
    return () => { live = false; clearTimeout(timer); };
  }, [ready]);
  return <ProOffer />;
}

export function ProOffer() {
  const { settings, proAccess, billing, go, notify } = useApp();
  const { t, locale } = useI18n();
  const insets = useSafeAreaInsets();
  const offer = useProOffer();
  const [plan, setPlan] = useState<'annual' | 'semiannual' | 'monthly'>('annual');
  const pro = hasPro(settings);
  // Test builds only: the full walk with sample prices, even on a Pro account; nothing can be bought.
  const preview = devToolsEnabled && offer.reason === PREVIEW_REASON;
  const trialUsed = trialInfo(settings).used;
  // Unknown status (offline) still offers it: Play shows the real terms, and allows one trial per Play account.
  const trialPossible = preview || (!trialUsed && proAccess?.trial_eligible !== false);
  const canBuy = billing?.supported && proAccess?.billing_enabled;
  const loadOffers = billing?.loadOffers;
  useEffect(() => { if (offer.open && !preview && canBuy && loadOffers) void loadOffers().catch(() => {}); }, [offer.open, preview, canBuy, loadOffers]);
  // Bought (or restored): nothing left to sell.
  useEffect(() => { if (offer.open && pro && !preview) hideProOffer(); }, [offer.open, pro, preview]);
  const offers = useMemo(() => (preview ? sampleOffers() : demoOffers() ?? billing?.offers ?? []), [preview, billing?.offers]);
  const pricing = useMemo(() => planPricing(offers, locale), [offers, locale]);
  // The gift step exists only when Play really offers this account the first-year discount.
  const gift = useMemo(() => giftPricing(offers), [offers]);
  const busy = billing?.state === 'checkout' || billing?.state === 'verifying';

  // Declining walks down once: plans → welcome gift (if Play offers one) → 3-day trial (if possible) → closed.
  const decline = () => {
    if (offer.step === 'plans' && gift) { setOfferStep('gift'); return; }
    if (offer.step !== 'trial' && trialPossible) { setOfferStep('trial'); return; }
    hideProOffer();
  };
  const start = (mode: 'plan' | 'gift' | 'trial') => {
    if (preview) { notify(t('ui10.offer.previewOnly')); return; }
    const chosen = mode !== 'plan' || (plan === 'semiannual' && !pricing.semiannual) ? 'annual' : plan; // 6 months only while Play offers it
    if (!canBuy) { hideProOffer(); go('pro'); return; }
    billing.buy(chosen, mode === 'trial', mode === 'gift').catch((error: any) => notify(error.message));
  };

  const annualLine = pricing.annual ? t('ui9.offer.annualLine', { price: pricing.annual.price }) : t('ui9.offer.priceInPlay');
  return <Modal visible={offer.open} animationType="slide" statusBarTranslucent onRequestClose={decline}>
    <View style={st.root}>
      <LinearGradient colors={BG} style={StyleSheet.absoluteFill} />
      <View style={[st.top, { paddingTop: insets.top + 8 }]}>
        {preview && <View testID="offer-preview-tag" style={st.previewTag}><T size={10} weight="800" color={STORY.goldInk} style={{ letterSpacing: 1 }}>{t('ui10.offer.previewTag')}</T></View>}
        <Tap testID="offer-close" onPress={decline} style={st.close} accessibilityLabel={t('ui9.offer.later')}><Icon name="close" size={20} color={STORY.muted} /></Tap>
      </View>
      {offer.step === 'plans' ? <ScrollView scrollEventThrottle={QUIET_SCROLL} key="plans" contentContainerStyle={[st.body, { paddingBottom: insets.bottom + 24 }]} showsVerticalScrollIndicator={false}>
        <Animated.View entering={FadeIn.duration(400)} style={st.hero}>
          <Image source={STORY_ART.duo} style={st.heroArt} resizeMode="contain" accessibilityIgnoresInvertColors />
          <View style={st.apps}>{APPS.map(name => <View key={name} style={st.appIcon}>
            <Icon name={name} size={18} color={STORY.ink} />
            <View style={st.appLock}><Icon name="lock-closed" size={8} color={STORY.goldInk} /></View>
          </View>)}</View>
        </Animated.View>
        <Animated.View entering={ENTER(0)} style={{ gap: 6 }}>
          <T size={10} weight="800" color={STORY.gold} style={[st.center, { letterSpacing: 2 }]}>AZAM PRO</T>
          <T testID="offer-title" size={25} weight="800" color={STORY.ink} style={st.center}>{t('ui9.offer.title')}</T>
          <T size={13} color={STORY.muted} style={st.center}>{t('ui9.offer.sub')}</T>
        </Animated.View>
        <Animated.View entering={ENTER(1)} style={st.benefits}>{BENEFITS.map(b => <View key={b.key} style={st.benefit}>
          <Image source={b.art} style={st.benefitArt} />
          <T size={13} weight="700" color={STORY.ink} style={{ flex: 1 }}>{t(b.key)}</T>
          <Icon name="checkmark-circle" size={18} color={STORY.gold} />
        </View>)}</Animated.View>
        <Animated.View entering={ENTER(2)} style={{ gap: 10 }}>
          <Tap testID="offer-plan-annual" onPress={() => setPlan('annual')} style={[st.plan, plan === 'annual' && st.planOn]} accessibilityRole="radio" accessibilityState={{ selected: plan === 'annual' }}>
            {/* The one gold label on the page, so the yearly plan (preselected) reads as the clear choice. */}
            <View testID="offer-best-tag" style={st.saveTag}><T size={10} weight="800" color={STORY.goldInk}>{pricing.savePercent != null ? `${t('pro.best')} · ${t('ui9.offer.save', { n: pricing.savePercent })}` : t('pro.best')}</T></View>
            <View style={[st.radio, plan === 'annual' && st.radioOn]}>{plan === 'annual' && <View style={st.radioDot} />}</View>
            <View style={{ flex: 1 }}><T size={15} weight="800" color={STORY.ink}>{t('pro.yearly')}</T><T size={11} color={STORY.muted}>{annualLine}</T></View>
            {pricing.annual?.perMonth && <View style={{ alignItems: 'flex-end' }}><T size={16} weight="800" color={STORY.ink}>{pricing.annual.perMonth}</T><T size={10} color={STORY.muted}>{t('ui9.offer.perMonth')}</T></View>}
          </Tap>
          {pricing.semiannual && <Tap testID="offer-plan-semiannual" onPress={() => setPlan('semiannual')} style={[st.plan, plan === 'semiannual' && st.planOn]} accessibilityRole="radio" accessibilityState={{ selected: plan === 'semiannual' }}>
            <View style={[st.radio, plan === 'semiannual' && st.radioOn]}>{plan === 'semiannual' && <View style={st.radioDot} />}</View>
            <View style={{ flex: 1 }}><T size={15} weight="800" color={STORY.ink}>{t('ui9.pro.semi')}</T><T size={11} color={STORY.muted}>{t('ui9.offer.semiLine', { price: pricing.semiannual.price })}{pricing.semiSavePercent != null ? ` · ${t('ui9.pro.save', { n: pricing.semiSavePercent })}` : ''}</T></View>
            {pricing.semiannual.perMonth && <View style={{ alignItems: 'flex-end' }}><T size={16} weight="800" color={STORY.ink}>{pricing.semiannual.perMonth}</T><T size={10} color={STORY.muted}>{t('ui9.offer.perMonth')}</T></View>}
          </Tap>}
          <Tap testID="offer-plan-monthly" onPress={() => setPlan('monthly')} style={[st.plan, plan === 'monthly' && st.planOn]} accessibilityRole="radio" accessibilityState={{ selected: plan === 'monthly' }}>
            <View style={[st.radio, plan === 'monthly' && st.radioOn]}>{plan === 'monthly' && <View style={st.radioDot} />}</View>
            <View style={{ flex: 1 }}><T size={15} weight="800" color={STORY.ink}>{t('pro.monthly')}</T><T size={11} color={STORY.muted}>{t('ui9.offer.monthlySub')}</T></View>
            {pricing.monthly && <View style={{ alignItems: 'flex-end' }}><T size={16} weight="800" color={STORY.ink}>{pricing.monthly.price}</T><T size={10} color={STORY.muted}>{t('ui9.offer.perMonth')}</T></View>}
          </Tap>
        </Animated.View>
        <Animated.View entering={ENTER(3)} style={{ gap: 10 }}>
          <GoldButton testID="offer-continue" label={busy ? '…' : t('ui9.offer.continue')} onPress={() => start('plan')} />
          <T size={11} color={STORY.muted} style={st.center}>{plan === 'annual' ? t('ui9.offer.billedYearly') : plan === 'semiannual' ? t('ui9.offer.billedSemi') : t('ui9.offer.billedMonthly')}</T>
          <Tap testID="offer-later" onPress={decline} style={st.later}><T size={13} weight="700" color={STORY.muted}>{t('ui9.offer.later')}</T></Tap>
        </Animated.View>
      </ScrollView> : offer.step === 'gift' && gift ? <GiftStep key="gift" gift={gift} busy={busy} bottom={insets.bottom} onClaim={() => start('gift')} onSkip={decline} />
      : <ScrollView scrollEventThrottle={QUIET_SCROLL} key="trial" contentContainerStyle={[st.body, { paddingBottom: insets.bottom + 24 }]} showsVerticalScrollIndicator={false}>
        <Animated.View entering={FadeIn.duration(400)} style={st.hero}>
          <Image source={STORY_ART.celebrate} style={st.heroArt} resizeMode="contain" accessibilityIgnoresInvertColors />
        </Animated.View>
        <Animated.View entering={ENTER(0)} style={{ gap: 6 }}>
          <T size={10} weight="800" color={STORY.gold} style={[st.center, { letterSpacing: 2 }]}>{t('ui9.offer.trialTag')}</T>
          <T testID="offer-trial-title" size={25} weight="800" color={STORY.ink} style={st.center}>{t('ui9.offer.trialTitle')}</T>
          <T size={13} color={STORY.muted} style={st.center}>{t('ui9.offer.trialSub')}</T>
        </Animated.View>
        <Animated.View entering={ENTER(1)}><TrialTimeline price={pricing.annual?.price} plan="annual" /></Animated.View>
        <Animated.View entering={ENTER(2)} style={{ gap: 10 }}>
          <GoldButton testID="offer-trial-start" label={busy ? '…' : t('ui9.offer.trialStart')} onPress={() => start('trial')} />
          <T size={11} color={STORY.muted} style={st.center}>{pricing.annual ? t('ui9.offer.trialTerms', { line: annualLine }) : t('ui9.offer.trialTermsNoPrice')}</T>
          <Tap testID="offer-no-thanks" onPress={hideProOffer} style={st.later}><T size={13} weight="700" color={STORY.muted}>{t('ui9.offer.noThanks')}</T></Tap>
        </Animated.View>
      </ScrollView>}
    </View>
  </Modal>;
}

/** Pick one of three gifts; it opens into the welcome discount Play offers (same gift in every box, no luck claims). */
function GiftStep({ gift, busy, bottom, onClaim, onSkip }: { gift: GiftPricing; busy: boolean; bottom: number; onClaim: () => void; onSkip: () => void }) {
  const { t } = useI18n();
  const [picked, setPicked] = useState<number | null>(null);
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (picked === null) return;
    const timer = setTimeout(() => setOpened(true), 700);
    return () => clearTimeout(timer);
  }, [picked]);
  const box = (i: number) => <GiftBox key={i} index={i} picked={picked} onPick={setPicked} />;
  return <ScrollView scrollEventThrottle={QUIET_SCROLL} contentContainerStyle={[st.body, { paddingBottom: bottom + 24, flexGrow: 1 }]} showsVerticalScrollIndicator={false}>
    <Animated.View key={opened ? 'open' : 'closed'} entering={ENTER(0)} style={{ gap: 6, marginTop: 8 }}>
      <T size={10} weight="800" color={STORY.gold} style={[st.center, { letterSpacing: 2 }]}>{t('ui9.gift.tag')}</T>
      <T testID="offer-gift-title" size={25} weight="800" color={STORY.ink} style={st.center}>{opened ? t('ui9.gift.openedTitle') : t('ui9.gift.title')}</T>
      <T size={13} color={STORY.muted} style={st.center}>{opened ? t('ui9.gift.openedSub') : t('ui9.gift.sub')}</T>
    </Animated.View>
    {!opened ? <View style={st.boxes}>
      <View style={st.boxRow}>{box(0)}</View>
      <View style={st.boxRow}>{box(1)}{box(2)}</View>
      <Tap testID="offer-gift-skip" onPress={onSkip} style={[st.later, { marginTop: 12 }]}><T size={13} weight="700" color={STORY.muted}>{t('ui9.gift.skip')}</T></Tap>
    </View> : <View style={{ flex: 1, justifyContent: 'center', gap: 14, paddingBottom: 24 }}>
      <Animated.View entering={ZoomIn.duration(420).easing(Easing.out(Easing.cubic))} style={st.ticketWrap}>
        <LinearGradient colors={['#FFE3A3', '#F5C86A', '#E9A93A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={st.ticket}>
          <Image source={ICON3D.gift} style={st.ticketGift} />
          <T testID="offer-gift-percent" size={58} weight="800" color={STORY.goldInk} style={{ letterSpacing: -2, lineHeight: 64 }}>{`${gift.percent}%`}</T>
          <T size={12} weight="800" color={STORY.goldInk} style={{ letterSpacing: 3 }}>{t('ui9.gift.off')}</T>
          <View style={st.ticketCut} />
          <View style={st.priceRow}>
            <T size={14} weight="700" color={STORY.goldInk} style={st.strike}>{gift.regular}</T>
            <Icon name="arrow-forward" size={14} color={STORY.goldInk} />
            <T testID="offer-gift-price" size={20} weight="800" color={STORY.goldInk}>{gift.intro}</T>
          </View>
          <T size={11} weight="700" color={STORY.goldInk}>{t('ui9.gift.firstYear')}</T>
        </LinearGradient>
        <View style={[st.notch, { left: -13 }]} /><View style={[st.notch, { right: -13 }]} />
      </Animated.View>
      <Animated.View entering={ENTER(2)} style={{ gap: 10 }}>
        <T size={12} color={STORY.muted} style={st.center}>{t('ui9.gift.after', { price: gift.regular })}</T>
        <GoldButton testID="offer-gift-claim" label={busy ? '…' : t('ui9.gift.claim', { n: gift.percent })} onPress={onClaim} />
        <T size={11} color={STORY.muted} style={st.center}>{t('ui9.gift.newOnly')}</T>
        <Tap testID="offer-gift-later" onPress={onSkip} style={st.later}><T size={13} weight="700" color={STORY.muted}>{t('ui9.offer.later')}</T></Tap>
      </Animated.View>
    </View>}
  </ScrollView>;
}

/** One gift: floats slowly, the chosen one wiggles and grows, the others fade away. */
function GiftBox({ index, picked, onPick }: { index: number; picked: number | null; onPick: (i: number) => void }) {
  const { t } = useI18n();
  const float = useSharedValue(0); const pick = useSharedValue(0); const tilt = useSharedValue(0);
  const loops = useDecorLoops();
  useEffect(() => {
    if (!loops) { cancelAnimation(float); float.set(0); return; }
    float.set(withDelay(index * 380, withRepeat(withTiming(1, { duration: 1700, easing: Easing.inOut(Easing.sin) }), -1, true)));
    return () => cancelAnimation(float);
  }, [float, index, loops]);
  useEffect(() => {
    if (picked === null) return;
    const chosen = picked === index;
    pick.set(withTiming(chosen ? 1 : -1, { duration: 320, easing: Easing.out(Easing.cubic) }));
    if (chosen) tilt.set(withSequence(withTiming(-7, { duration: 90 }), withTiming(7, { duration: 120 }), withTiming(-4, { duration: 110 }), withTiming(0, { duration: 90 })));
  }, [index, pick, picked, tilt]);
  const style = useAnimatedStyle(() => {
    const p = pick.get();
    return { opacity: p < 0 ? 1 + p : 1, transform: [{ translateY: -float.get() * 6 }, { scale: 1 + (p > 0 ? p * 0.2 : p * 0.1) }, { rotate: `${tilt.get()}deg` }] };
  });
  return <Tap testID={`offer-gift-${index}`} haptic onPress={() => { if (picked === null) onPick(index); }} accessibilityLabel={t('ui9.gift.box', { n: index + 1 })} style={st.boxTap}>
    <View style={st.boxShadow} />
    <Animated.View style={style}>
      <Image source={ICON3D.gift} style={st.boxArt} />
    </Animated.View>
  </Tap>;
}

function GoldButton({ label, onPress, testID }: { label: string; onPress: () => void; testID: string }) {
  return <Tap testID={testID} onPress={onPress} style={st.goldWrap}>
    <LinearGradient colors={['#FFE3A3', '#F5C86A', '#E9A93A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={st.gold}>
      <T size={16} weight="800" color={STORY.goldInk}>{label}</T>
    </LinearGradient>
  </Tap>;
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#04101F' },
  top: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 10, paddingHorizontal: 16 },
  previewTag: { flex: 1, alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 14, backgroundColor: STORY.gold, alignItems: 'center' },
  close: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  body: { paddingHorizontal: 20, gap: 18 },
  center: { textAlign: 'center' },
  hero: { alignItems: 'center', gap: 10 },
  heroArt: { width: 200, height: 170 },
  apps: { flexDirection: 'row', gap: 12 },
  appIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  appLock: { position: 'absolute', right: -3, bottom: -3, width: 15, height: 15, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: STORY.gold },
  benefits: { gap: 4, padding: 10, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)' },
  benefit: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingHorizontal: 4 },
  benefitArt: { width: 32, height: 32 },
  plan: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.12)' },
  planOn: { borderColor: STORY.gold, backgroundColor: 'rgba(245,200,106,0.12)' },
  saveTag: { position: 'absolute', top: -10, right: 16, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 10, backgroundColor: STORY.gold },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: 'rgba(214,231,247,0.4)', alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: STORY.gold },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: STORY.gold },
  goldWrap: { borderRadius: 28, shadowColor: '#F5C86A', shadowOpacity: 0.35, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  gold: { height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  later: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  boxes: { flex: 1, justifyContent: 'center', gap: 6, paddingVertical: 12 },
  boxRow: { flexDirection: 'row', justifyContent: 'center', gap: 36 },
  boxTap: { width: 120, height: 120, alignItems: 'center', justifyContent: 'center' },
  boxShadow: { position: 'absolute', bottom: 8, width: 74, height: 12, borderRadius: 6, backgroundColor: 'rgba(0,0,0,0.35)' },
  boxArt: { width: 112, height: 112 },
  ticketWrap: { marginHorizontal: 14, marginTop: 8 },
  ticket: { borderRadius: 26, paddingVertical: 22, paddingHorizontal: 18, alignItems: 'center', gap: 2 },
  ticketGift: { position: 'absolute', top: -26, right: -10, width: 64, height: 64, transform: [{ rotate: '12deg' }] },
  ticketCut: { alignSelf: 'stretch', marginVertical: 12, borderTopWidth: 2, borderStyle: 'dashed', borderColor: 'rgba(59,38,6,0.35)' },
  notch: { position: 'absolute', top: '58%', width: 26, height: 26, borderRadius: 13, backgroundColor: '#071B31' },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  strike: { textDecorationLine: 'line-through', opacity: 0.6 },
});
