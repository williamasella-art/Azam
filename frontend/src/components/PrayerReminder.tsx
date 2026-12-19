import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp, useModal } from '@/src/AppContext';
import { ayatFor, ayatRef, ayatText } from '@/src/ayat-cards';
import { checkinId } from '@/src/blocker';
import { useI18n } from '@/src/i18n';
import { zonedEpoch } from '@/src/prayer-reminders';
import { hasPro } from '@/src/pro';
import { makeStyles, useTheme } from '@/src/theme';
import { Button, Icon, T, Tap } from './ui';
import { QUIET_SCROLL } from '@/src/scroll';

const pad = (value: number) => String(value).padStart(2, '0');
/** mm:ss, or h:mm:ss when the adhan is an hour or more away. */
const countdown = (ms: number) => {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(sec / 3600); const m = Math.floor((sec % 3600) / 60);
  return `${h ? `${h}:${pad(m)}` : pad(m)}:${pad(sec % 60)}`;
};

/**
 * Opened from the pre-adhan notification (or the native reminder). Before the adhan it shows a
 * verse card and a countdown; at adhan time the same screen turns into "time to pray" with the
 * Pro rak'ah counter. One 1 s timer while counting down, nothing animated in a loop.
 */
export function PrayerReminder() {
  const { setModal, blockerSchedule, prayers, settings, go } = useApp(); const modal = useModal();
  const { t, prayer: prayerName, lang } = useI18n();
  const { colors } = useTheme(); const s = useStyles(); const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const date: string = modal?.date || '';
  const prayer: string = modal?.prayer || 'Zuhur';
  const timezone = prayers.data?.timezone || settings?.timezone || 'Asia/Jakarta';
  const time: string | undefined = modal?.time || (blockerSchedule || []).find((entry: any) => entry.date === date && entry.prayer === prayer)?.time;
  const adhanAt = useMemo(() => (date && time ? zonedEpoch(date, time, timezone) : null), [date, time, timezone]);
  const [now, setNow] = useState(() => Date.now());
  const before = adhanAt != null && now < adhanAt;
  useEffect(() => {
    if (!before) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [before]);
  const card = useMemo(() => ayatFor(checkinId(date, prayer)), [date, prayer]);
  const left = adhanAt ? Math.max(0, adhanAt - now) : 0;
  const pro = hasPro(settings);
  const name = prayerName(prayer);
  const startRakaat = () => {
    if (!pro) { setModal(null); go('pro'); return; }
    setModal({ type: 'rakaat-preview', title: t('rakaat.title'), prayer });
  };
  const enter = (delay: number) => (reduce ? undefined : FadeInDown.delay(delay).duration(260));

  return <View testID="prayer-reminder" style={[s.root, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 16 }]}>
    <View style={s.top}>
      <View style={s.chip}><Icon name={before ? 'time-outline' : 'notifications'} size={14} color={colors.brandDeep} />
        <T size={12} weight="700" color={colors.brandDeep}>{before ? t('ui4.rem.soonChip', { prayer: name }) : t('ui4.rem.nowChip')}</T></View>
      <Tap testID="prayer-reminder-close" onPress={() => setModal(null)} style={s.close} accessibilityLabel={t('common.close')}><Icon name="close" size={22} /></Tap>
    </View>
    <ScrollView scrollEventThrottle={QUIET_SCROLL} contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
      <Animated.View entering={reduce ? undefined : FadeIn.duration(240)} style={{ gap: 6 }}>
        {before ? <>
          <T testID="prayer-reminder-countdown" size={56} weight="800" style={s.count}>{countdown(left)}</T>
          <T size={15} muted>{t('ui4.rem.soonSub', { prayer: name, time: (time || '').replace(':', '.') })}</T>
        </> : <>
          <T size={34} weight="800" style={{ letterSpacing: -0.5 }}>{t('ui4.rem.nowTitle', { prayer: name })}</T>
          <T size={15} muted>{t('ui4.rem.nowSub')}</T>
        </>}
      </Animated.View>
      <Animated.View entering={enter(80)} style={s.ayat} testID="prayer-reminder-ayat">
        <T size={24} arabic style={s.arabic}>{card.arabic}</T>
        {lang !== 'ar' && <T size={15} weight="500" style={{ lineHeight: 23 }}>{ayatText(card, lang)}</T>}
        <T size={12} weight="600" muted>{ayatRef(card, lang)}</T>
      </Animated.View>
    </ScrollView>
    <Animated.View entering={enter(140)} style={s.actions}>
      {before ? <Button testID="prayer-reminder-ready" title={t('ui4.rem.ready')} icon="checkmark" onPress={() => setModal(null)} />
        : <>
          <Button testID="prayer-reminder-rakaat" title={t('ui4.rem.rakaat')} icon={pro ? 'radio-outline' : 'sparkles'} variant={pro ? 'primary' : 'gold'} onPress={startRakaat} />
          {!pro && <T size={12} muted style={{ textAlign: 'center' }}>{t('ui4.rem.proHint')}</T>}
          <Button testID="prayer-reminder-later" title={t('ui4.rem.later')} variant="secondary" onPress={() => setModal(null)} />
        </>}
    </Animated.View>
  </View>;
}

const useStyles = makeStyles(c => ({
  root: { flex: 1, backgroundColor: c.pageTop, paddingHorizontal: 20 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: c.brandSecondary },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  scroll: { gap: 24, paddingTop: 28, paddingBottom: 24 },
  count: { letterSpacing: -2, fontVariant: ['tabular-nums'] },
  ayat: { gap: 12, padding: 20, borderRadius: 24, backgroundColor: c.surface },
  arabic: { textAlign: 'right', writingDirection: 'rtl' },
  actions: { gap: 10 },
}));
