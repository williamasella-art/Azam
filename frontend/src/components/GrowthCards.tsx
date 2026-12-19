import React, { useRef, useState } from 'react';
import { Platform, Share, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Sharing from 'expo-sharing';
import ViewShot from 'react-native-view-shot';
import Animated, { Easing, FadeInDown, ZoomIn } from 'react-native-reanimated';
import { useApp } from '@/src/AppContext';
import { api } from '@/src/api';
import { makeStyles, themes, useTheme } from '@/src/theme';
import { Art, Button, Icon, Logo, T } from './ui';
import { useI18n } from '@/src/i18n';
import { playSfx } from '@/src/sfx';
import { formatDateKey } from '@/src/utils/dateKeys';

const easeOut = Easing.out(Easing.cubic);
type Repair = { day: string | null; available: boolean; repaired: string[] };

/**
 * Free streak restore (once a month). Shown only when exactly one recent day broke a streak
 * worth keeping, so it reads as grace, not as a feature to farm.
 */
export function StreakRepairCard({ repair, best }: { repair?: Repair | null; best: number }) {
  const { progress, notify, settings } = useApp(); const s = useStyles(); const { t, locale } = useI18n();
  const [busy, setBusy] = useState(false);
  if (!repair?.day || best < 3) return null;
  const label = formatDateKey(repair.day, settings?.timezone || 'UTC', locale, { weekday: 'long', day: 'numeric', month: 'long' });
  const restore = async () => {
    setBusy(true);
    try {
      await api('/streak/repair', { date: repair.day });
      playSfx('levelup'); notify(t('repair.done'));
      await progress.refetch();
    } catch (error: any) { notify(error?.message || t('repair.failed')); } finally { setBusy(false); }
  };
  return <Animated.View entering={FadeInDown.duration(320).easing(easeOut)} testID="streak-repair-card" style={s.repair}>
    <View style={s.repairIcon}><Art name="medkit" size={28} /></View>
    <View style={{ flex: 1, gap: 3 }}>
      <T weight="800" size={14}>{repair.available ? t('repair.title') : t('repair.usedTitle')}</T>
      <T size={12} muted style={{ lineHeight: 17 }}>{repair.available ? t('repair.sub', { day: label }) : t('repair.usedSub')}</T>
      {repair.available && <Button testID="streak-repair-button" size="sm" variant="gold" icon="flame" title={t('repair.cta')} loading={busy} onPress={() => void restore()} style={{ alignSelf: 'flex-start', marginTop: 6 }} />}
    </View>
  </Animated.View>;
}

/** 30-day insight as a story card: on-time rate, the hardest prayer, no shaming numbers. */
export function InsightShareSheet() {
  const { progress, notify } = useApp(); const s = useStyles(); const { colors } = useTheme(); const { t, prayer } = useI18n();
  const shot = useRef<any>(null); const [busy, setBusy] = useState(false);
  const insights = progress.data?.insights;
  const counts = insights?.counts || { ontime: 0, late: 0, qadha: 0, missed: 0 };
  const logged = counts.ontime + counts.late + counts.qadha;
  const total = logged + counts.missed;
  const rate = total ? Math.round((counts.ontime / total) * 100) : 0;
  const strongest = Object.entries(insights?.missed_by_prayer || {}).sort((a: any, b: any) => a[1] - b[1])[0]?.[0];
  const message = t('insightShare.message', { rate, n: logged });
  const share = async () => {
    setBusy(true);
    try {
      if (Platform.OS !== 'web' && shot.current?.capture && await Sharing.isAvailableAsync()) {
        const uri = await shot.current.capture();
        await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: t('insightShare.title'), UTI: 'public.png' });
      } else await Share.share({ message });
      playSfx('tap');
    } catch { notify(t('insightShare.failed')); } finally { setBusy(false); }
  };
  return <View style={{ gap: 14 }}>
    <ViewShot ref={shot} options={{ format: 'png', quality: 1 }}>
      <Animated.View entering={ZoomIn.duration(300).easing(easeOut)} style={s.card} testID="insight-share-card">
        {/* A shared picture: the same deep blue-green in both schemes (night brandDeep is a light text blue). */}
        <LinearGradient colors={[themes.light.brandDeep, '#0B3B2E', '#06231B']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.fill} />
        <View style={s.cardTop}><Logo size={26} wordmark color={colors.heroInk} /><T size={10} weight="800" color={colors.gold} style={{ letterSpacing: 1 }}>{t('insightShare.badge', { n: insights?.days || 30 })}</T></View>
        <View style={{ gap: 2 }}>
          <T size={72} weight="800" color={colors.heroInk} style={{ letterSpacing: -3, lineHeight: 80 }}>{rate}%</T>
          <T size={14} color={colors.heroMuted}>{t('insightShare.rate')}</T>
        </View>
        <View style={s.statRow}>
          <View style={s.stat}><T size={22} weight="800" color={colors.heroInk}>{logged}</T><T size={10} color={colors.heroMuted}>{t('insightShare.logged')}</T></View>
          {strongest ? <View style={s.stat}><T size={22} weight="800" color={colors.heroInk}>{prayer(strongest)}</T><T size={10} color={colors.heroMuted}>{t('insightShare.strongest')}</T></View> : null}
        </View>
        <T size={12} color={colors.heroMuted} style={{ fontStyle: 'italic' }}>{t('insightShare.quote')}</T>
      </Animated.View>
    </ViewShot>
    <Button testID="insight-share-button" title={t('insightShare.cta')} icon="share-social" variant="gold" loading={busy} disabled={!total} onPress={() => void share()} />
    {!total && <T size={11} muted>{t('insight.empty')}</T>}
  </View>;
}

const useStyles = makeStyles(c => ({
  repair: { flexDirection: 'row', gap: 12, padding: 14, borderRadius: 22, backgroundColor: c.goldSoft, borderWidth: 1, borderColor: c.gold },
  repairIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.tile, borderWidth: 1, borderColor: c.tileBorder },
  card: { aspectRatio: 4 / 5, borderRadius: 28, overflow: 'hidden', padding: 24, justifyContent: 'space-between' },
  fill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  statRow: { flexDirection: 'row', gap: 12 },
  stat: { flex: 1, padding: 12, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.08)', gap: 2 },
}));

/**
 * Honest trial: what happens on each day, the exact price after it, and how to cancel.
 * Google Play keeps a payment method on file for trials, so we never claim "no card".
 */
export function TrialTimeline({ price, plan }: { price?: string; plan: 'monthly' | 'semiannual' | 'annual' }) {
  const s = useTimelineStyles(); const { colors } = useTheme(); const { t } = useI18n();
  const steps = [
    { icon: 'lock-open', title: t('trial.today'), sub: t('trial.todaySub') },
    { icon: 'notifications', title: t('trial.day2'), sub: t('trial.day2Sub') },
    { icon: 'card', title: t('trial.day3'), sub: price ? t('trial.day3Sub', { price, period: plan === 'annual' ? t('trial.perYear') : plan === 'semiannual' ? t('ui9.pro.per6') : t('trial.perMonth') }) : t('trial.day3SubNoPrice') },
  ] as const;
  return <View testID="trial-timeline" style={s.wrap}>
    {steps.map((step, index) => <Animated.View key={step.title} entering={FadeInDown.delay(index * 60).duration(300).easing(easeOut)} style={s.row}>
      <View style={{ alignItems: 'center' }}>
        <View style={[s.dot, index === 0 && { backgroundColor: colors.gold }]}><Icon name={step.icon as any} size={14} color={index === 0 ? colors.goldInk : colors.brandDeep} /></View>
        {index < steps.length - 1 && <View style={s.line} />}
      </View>
      <View style={{ flex: 1, paddingBottom: index < steps.length - 1 ? 14 : 0 }}><T weight="800" size={13}>{step.title}</T><T size={11} muted style={{ lineHeight: 16 }}>{step.sub}</T></View>
    </Animated.View>)}
    <T size={11} muted style={{ lineHeight: 16 }}>{t('trial.cancel')}</T>
  </View>;
}

const useTimelineStyles = makeStyles(c => ({
  wrap: { gap: 0, padding: 14, borderRadius: 20, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  row: { flexDirection: 'row', gap: 12 },
  dot: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.brandSecondary },
  line: { width: 2, flex: 1, minHeight: 14, backgroundColor: c.border, marginVertical: 2 },
}));
