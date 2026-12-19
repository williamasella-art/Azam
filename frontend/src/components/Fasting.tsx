import React, { useEffect, useMemo, useState } from 'react';
import { Image, Platform, View } from 'react-native';
import Animated, { Easing, FadeInDown } from 'react-native-reanimated';
import { useApp } from '@/src/AppContext';
import { useMinuteValue } from '@/src/clock';
import { makeStyles, useTheme } from '@/src/theme';
import { Button, Icon, T, Tap, Toggle } from '@/src/components/ui';
import { translate, useI18n } from '@/src/i18n';
import { ICON3D } from '@/src/assets';
import { storage } from '@/src/utils/storage';
import { zonedEpoch } from '@/src/prayer-reminders';
import { untilText } from '@/src/alarms';
import {
  DEFAULT_FAST_PREFS, fastFor, fastNameKey, IMSAK_BEFORE_SUBUH, minusMinutes, nextDate, parseHijri, planFastReminders,
  SUNNAH_FASTS, weekdayOf, type FastDay, type FastKind, type FastPrefs, type SunnahFast,
} from '@/src/fasting';

/**
 * Fasting mode. Ramadan needs no setup; the sunnah fasts are chosen in the sheet. Home shows a card
 * on fasting days (and the evening before), and reminders ring for niat, sahur and iftar.
 */
const FAST_IDS_KEY = 'fast-notification-ids';
const CHANNEL = 'fasting-v1';
const ENTER = (index: number) => FadeInDown.delay(60 + index * 60).duration(300).easing(Easing.out(Easing.cubic));
/** Women on haid/nifas do not fast (they make it up later): no card nudges or reminders then. */
const NO_FAST_UZUR = ['haid', 'nifas'];

export function fastPrefs(settings: any): FastPrefs {
  const kinds = Array.isArray(settings?.fast_kinds) ? settings.fast_kinds.filter((k: string) => (SUNNAH_FASTS as readonly string[]).includes(k)) : [];
  return { kinds, sahurBefore: Number(settings?.fast_sahur ?? DEFAULT_FAST_PREFS.sahurBefore), iftar: settings?.fast_iftar !== false, niat: settings?.fast_niat !== false };
}

function dayOf(data: any, date: string): FastDay {
  const time = (name: string) => data?.prayers?.find((p: any) => p.name === name)?.time as string | undefined;
  return { date, hijri: parseHijri(data?.hijri), subuh: time('Subuh'), magrib: time('Magrib') };
}

const clock = (time?: string) => (time || '--:--').replace(':', '.');

export function fastName(kind: FastKind, date: string, hijriDay: number) {
  return translate(fastNameKey(kind, weekdayOf(date), hijriDay) as any);
}

/** Today's and tomorrow's fasts, with the times that matter. */
export function useFasting() {
  const { settings, prayers, tomorrowPrayers, day, uzur } = useApp();
  return useMemo(() => {
    const prefs = fastPrefs(settings);
    const today = dayOf(prayers.data, day);
    const tomorrowDay = nextDate(day);
    const tomorrow = tomorrowPrayers.data ? dayOf(tomorrowPrayers.data, tomorrowDay) : null;
    const excused = !!uzur && NO_FAST_UZUR.includes(uzur.mode);
    return {
      prefs, today, tomorrow, excused,
      timezone: (prayers.data?.timezone || settings?.timezone || 'Asia/Jakarta') as string,
      todayFast: fastFor(today.hijri, weekdayOf(day), prefs.kinds),
      tomorrowFast: tomorrow ? fastFor(tomorrow.hijri, weekdayOf(tomorrowDay), prefs.kinds) : null,
    };
  }, [settings, prayers.data, tomorrowPrayers.data, day, uzur]);
}

/** What Home should say right now. `null` = nothing fasting-related today or tonight. */
function useFastStatus() {
  const f = useFasting();
  // Follows the minute only on a fasting day or its eve; on other days (most) the clock never re-renders the card.
  const ms = useMinuteValue(now => (f.todayFast || f.tomorrowFast ? now.getTime() : 0));
  const at = (date: string, time?: string) => (time ? zonedEpoch(date, time, f.timezone) : NaN);
  if (f.todayFast) {
    const imsak = f.today.subuh ? minusMinutes(f.today.subuh, IMSAK_BEFORE_SUBUH) : undefined;
    const start = at(f.today.date, imsak); const end = at(f.today.date, f.today.magrib);
    if (!(ms >= end)) {
      const progress = ms > start && end > start ? Math.min(1, (ms - start) / (end - start)) : 0;
      return { ...f, mode: 'today' as const, kind: f.todayFast, date: f.today.date, hijriDay: f.today.hijri?.day ?? 0, imsak, iftar: f.today.magrib, beforeImsak: ms < start, progress, end, now: ms };
    }
  }
  if (f.tomorrowFast && f.tomorrow) {
    const imsak = f.tomorrow.subuh ? minusMinutes(f.tomorrow.subuh, IMSAK_BEFORE_SUBUH) : undefined;
    return { ...f, mode: 'tomorrow' as const, kind: f.tomorrowFast, date: f.tomorrow.date, hijriDay: f.tomorrow.hijri?.day ?? 0, imsak, iftar: f.tomorrow.magrib, beforeImsak: true, progress: 0, end: NaN, now: ms };
  }
  return { ...f, mode: null, now: ms };
}

/** Home card: the fast in progress, tomorrow's fast, or a quiet entry to the settings. */
export function FastingCard({ compact, beside }: { compact?: boolean; beside?: boolean }) {
  const { setModal } = useApp(); const s = useStyles(); const { colors } = useTheme(); const { t } = useI18n();
  const status = useFastStatus();
  const open = () => setModal({ type: 'fasting', title: t('ui9.fast.title') });
  if (!status.mode) {
    if (!compact) return null;
    const n = status.prefs.kinds.length;
    // The same plain row as "Jeda aplikasi saat azan" above it; `beside`: sharing its row with the narrow Sedekah card.
    const sub = beside ? (n ? t('ui9.fast.shortOn', { n }) : t('ui9.fast.shortOff')) : (n ? t('ui9.fast.activeSub', { n }) : t('ui9.fast.offSub'));
    return <Tap testID="home-fasting-button" onPress={open} style={[s.row, beside && s.rowBeside]} accessibilityLabel={t('ui9.fast.title')}>
      <View style={s.rowIcon}><Image source={ICON3D.iftar} style={s.rowArt} />
        {n > 0 && <View style={s.onDot} />}</View>
      <View style={{ flex: 1 }}><T size={14} weight="700" numberOfLines={1}>{t('ui9.fast.title')}</T>
        <T size={12} muted numberOfLines={1}>{sub}</T></View>
      <Icon name="chevron-forward" size={18} color={colors.muted} /></Tap>;
  }
  if (compact) return null;
  const name = status.kind === 'ramadan' ? t('ui9.fast.ramadanDay', { n: status.hijriDay }) : fastName(status.kind, status.date, status.hijriDay);
  const today = status.mode === 'today';
  const excusedNote = status.excused ? t('ui9.fast.excused') : null;
  return <Tap testID="home-fasting-card" onPress={open} style={s.card} accessibilityLabel={name}>
    <View style={s.cardHead}>
      <View style={s.rowIcon}><Image source={ICON3D.iftar} style={s.rowArt} /></View>
      <View style={{ flex: 1 }}>
        <T size={10} weight="800" color={colors.goldText} style={{ letterSpacing: 1 }}>{today ? t('ui9.fast.todayTag') : t('ui9.fast.tomorrowTag')}</T>
        <T size={15} weight="800" numberOfLines={1}>{name}</T>
      </View>
      <Icon name="chevron-forward" size={18} color={colors.muted} />
    </View>
    {excusedNote ? <T size={12} muted>{excusedNote}</T> : <>
      <View style={s.times}>
        <View style={s.timeBox}><T size={10} weight="700" muted>{t('ui9.fast.imsak')}</T><T size={17} weight="800">{clock(status.imsak)}</T></View>
        <View style={s.timeBox}><T size={10} weight="700" muted>{t('ui9.fast.iftar')}</T><T size={17} weight="800">{clock(status.iftar)}</T></View>
      </View>
      {today && !status.beforeImsak && <View style={{ gap: 6 }}>
        <View style={s.track}><View style={[s.trackFill, { width: `${Math.round(status.progress * 100)}%` }]} /></View>
        <T testID="home-fasting-left" size={12} weight="700" color={colors.brandDeep}>{t('ui9.fast.untilIftar', { left: untilText(new Date(status.end), new Date(status.now)) })}</T>
      </View>}
      {(!today || status.beforeImsak) && <T size={12} muted>{t('ui9.fast.sahurBy', { time: clock(status.imsak) })}</T>}
    </>}
  </Tap>;
}

const LEADS = [0, 15, 30, 45, 60] as const;

export function FastingSheet() {
  const { settings, updateSettings, notify, setModal } = useApp(); const s = useStyles(); const { colors } = useTheme(); const { t, lang } = useI18n();
  const start = fastPrefs(settings);
  const [kinds, setKinds] = useState<SunnahFast[]>(start.kinds);
  const [sahur, setSahur] = useState<number>(start.sahurBefore);
  const [iftar, setIftar] = useState(start.iftar);
  const [niat, setNiat] = useState(start.niat);
  const [saving, setSaving] = useState(false);
  const status = useFastStatus();
  const toggle = (kind: SunnahFast) => setKinds(list => list.includes(kind) ? list.filter(k => k !== kind) : SUNNAH_FASTS.filter(k => k === kind || list.includes(k)));
  const save = async () => {
    setSaving(true);
    const ok = await updateSettings({ fast_kinds: kinds, fast_sahur: sahur, fast_iftar: iftar, fast_niat: niat });
    setSaving(false);
    if (ok) { notify(t('ui9.fast.saved')); setModal(null); }
  };
  const ramadanNiat = status.mode && status.kind === 'ramadan';
  return <View style={s.body}>
    <Animated.View entering={ENTER(0)} style={s.intro}>
      <Image source={ICON3D.iftar} style={{ width: 44, height: 44 }} />
      <T size={13} style={{ flex: 1, lineHeight: 19 }}>{t('ui9.fast.intro')}</T>
    </Animated.View>
    {status.mode && <Animated.View entering={ENTER(1)}><FastingCard /></Animated.View>}

    <Animated.View entering={ENTER(2)} style={{ gap: 8 }}>
      <T weight="800" size={15}>{t('ui9.fast.kinds')}</T>
      {SUNNAH_FASTS.map(kind => {
        const on = kinds.includes(kind);
        return <Tap key={kind} testID={`fast-kind-${kind}`} onPress={() => toggle(kind)} style={[s.option, on && s.optionOn]} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
          <View style={[s.check, on && s.checkOn]}>{on && <Icon name="checkmark" size={14} color={colors.goldInk} />}</View>
          <View style={{ flex: 1 }}><T size={14} weight="700">{t(`ui9.fast.kind.${kind}` as any)}</T><T size={11} muted>{t(`ui9.fast.when.${kind}` as any)}</T></View>
        </Tap>;
      })}
    </Animated.View>

    <Animated.View entering={ENTER(3)} style={{ gap: 8 }}>
      <View><T weight="800" size={15}>{t('ui9.fast.sahur')}</T><T size={11} muted>{t('ui9.fast.sahurSub')}</T></View>
      <View style={s.chips}>{LEADS.map(v => {
        const on = v === sahur;
        return <Tap key={v} testID={`fast-sahur-${v}`} onPress={() => setSahur(v)} style={[s.chip, on && s.chipOn]} accessibilityRole="radio" accessibilityState={{ selected: on }}>
          <T size={12} weight="800" color={on ? colors.goldInk : colors.onSurface}>{v ? t('notifp.minutes', { n: v }) : t('notifp.off')}</T>
        </Tap>;
      })}</View>
    </Animated.View>

    <Animated.View entering={ENTER(4)} style={s.switchRow}>
      <View style={{ flex: 1 }}><T weight="800" size={14}>{t('ui9.fast.iftarToggle')}</T><T size={11} muted>{t('ui9.fast.iftarSub')}</T></View>
      <Toggle testID="fast-iftar-switch" value={iftar} onValueChange={setIftar} />
    </Animated.View>
    <Animated.View entering={ENTER(5)} style={s.switchRow}>
      <View style={{ flex: 1 }}><T weight="800" size={14}>{t('ui9.fast.niat')}</T><T size={11} muted>{t('ui9.fast.niatSub')}</T></View>
      <Toggle testID="fast-niat-switch" value={niat} onValueChange={setNiat} />
    </Animated.View>

    <Animated.View entering={ENTER(6)} style={s.dua}>
      <T size={10} weight="800" color={colors.goldText} style={{ letterSpacing: 1 }}>{t('ui9.fast.niatTitle')}</T>
      <T arabic size={20} style={s.arabic}>{ramadanNiat ? NIAT_RAMADAN.arab : NIAT_SUNNAH.arab}</T>
      {lang !== 'ar' && <T size={12} weight="600" color={colors.brandDeep} style={s.latin}>{ramadanNiat ? NIAT_RAMADAN.latin : NIAT_SUNNAH.latin}</T>}
      {lang !== 'ar' && <T size={12} muted style={s.center}>{t(ramadanNiat ? 'ui9.fast.niatRamadanArti' : 'ui9.fast.niatSunnahArti')}</T>}
    </Animated.View>
    <Animated.View entering={ENTER(7)} style={s.dua}>
      <T size={10} weight="800" color={colors.goldText} style={{ letterSpacing: 1 }}>{t('ui9.fast.doaTitle')}</T>
      <T arabic size={20} style={s.arabic}>{DOA_IFTAR.arab}</T>
      {lang !== 'ar' && <T size={12} weight="600" color={colors.brandDeep} style={s.latin}>{DOA_IFTAR.latin}</T>}
      {lang !== 'ar' && <T size={12} muted style={s.center}>{t('ui9.fast.doaArti')}</T>}
    </Animated.View>
    <T size={11} muted>{t('ui9.fast.hijriNote')}</T>
    <Button testID="fast-save-button" title={t('common.save')} icon="checkmark" loading={saving} onPress={save} />
  </View>;
}

const NIAT_RAMADAN = {
  arab: 'نَوَيْتُ صَوْمَ غَدٍ عَنْ أَدَاءِ فَرْضِ شَهْرِ رَمَضَانَ هٰذِهِ السَّنَةِ لِلّٰهِ تَعَالَى',
  latin: 'Nawaitu shauma ghadin ‘an adā’i fardhi syahri Ramadhāna hādzihis-sanati lillāhi ta‘ālā',
};
const NIAT_SUNNAH = {
  arab: 'نَوَيْتُ صَوْمَ غَدٍ سُنَّةً لِلّٰهِ تَعَالَى',
  latin: 'Nawaitu shauma ghadin sunnatan lillāhi ta‘ālā',
};
/** Abu Dawud 2357. */
const DOA_IFTAR = {
  arab: 'ذَهَبَ الظَّمَأُ وَابْتَلَّتِ الْعُرُوقُ وَثَبَتَ الْأَجْرُ إِنْ شَاءَ اللّٰهُ',
  latin: 'Dzahabazh-zhama’u wabtallatil-‘urūqu wa tsabatal-ajru in syā’ Allāh',
};

/** Schedules niat, sahur and iftar reminders for today and tomorrow; re-planned whenever the inputs change. */
export function FastNotifications() {
  const { settings, notificationPermission } = useApp();
  const f = useFasting();
  const plan = useMemo(() => (f.excused ? [] : planFastReminders(f.today, f.tomorrow, f.prefs)), [f]);
  const enabled = !!settings?.notifications && notificationPermission === 'granted';
  const signature = JSON.stringify([plan, f.timezone, enabled, settings?.language]);
  useEffect(() => {
    if (Platform.OS === 'web' || !settings) return;
    void (async () => {
      const n = await import('expo-notifications');
      const old = ((await storage.getItem<any>(FAST_IDS_KEY, null)) as string[] | null) || [];
      for (const id of old) await n.cancelScheduledNotificationAsync(id).catch(() => {});
      const ids: string[] = [];
      if (enabled && plan.length) {
        if (Platform.OS === 'android') {
          await n.setNotificationChannelAsync(CHANNEL, { name: translate('ui9.fast.channel'), importance: n.AndroidImportance.HIGH, sound: 'default', vibrationPattern: [0, 180, 120, 180] }).catch(() => {});
        }
        for (const item of plan) {
          const at = zonedEpoch(item.at.date, item.at.time, f.timezone);
          if (!(at > Date.now() + 30_000)) continue;
          const name = item.fast === 'ramadan' ? translate('ui9.fast.name.ramadan') : fastName(item.fast, item.on, item.hijriDay);
          const title = translate(`ui9.fast.n.${item.kind}Title` as any, { name });
          const body = translate(`ui9.fast.n.${item.kind}Body` as any, { name, time: clock(item.kind === 'sahur' ? minusMinutes(item.at.time, -f.prefs.sahurBefore) : item.at.time) });
          try {
            ids.push(await n.scheduleNotificationAsync({
              identifier: item.id,
              content: { title, body, sound: true, data: { type: 'fasting', kind: item.kind, date: item.on } },
              trigger: { type: n.SchedulableTriggerInputTypes.DATE, date: new Date(at), channelId: CHANNEL } as any,
            }));
          } catch { /* skip one slot, keep the rest */ }
        }
      }
      await storage.setItem(FAST_IDS_KEY, ids as any);
    })().catch(() => {});
  }, [signature]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

const useStyles = makeStyles(c => ({
  body: { gap: 14 },
  intro: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 20, backgroundColor: c.brandSecondary },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 20, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  rowIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: c.tile, borderWidth: 1, borderColor: c.tileBorder },
  rowArt: { width: 34, height: 34 },
  // Takes all the width the narrow Sedekah card beside it leaves (Home.tsx `pair`).
  rowBeside: { flexGrow: 100, flexShrink: 1, flexBasis: 0 },
  onDot: { position: 'absolute', right: 2, bottom: 2, width: 11, height: 11, borderRadius: 6, backgroundColor: c.success, borderWidth: 2, borderColor: c.surface },
  card: { gap: 12, padding: 14, borderRadius: 22, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  times: { flexDirection: 'row', gap: 10 },
  timeBox: { flex: 1, gap: 2, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 16, backgroundColor: c.glass, borderWidth: 1, borderColor: c.border },
  track: { height: 8, borderRadius: 4, backgroundColor: c.glass, overflow: 'hidden' },
  trackFill: { height: 8, borderRadius: 4, backgroundColor: c.gold },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 18, backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.border },
  optionOn: { backgroundColor: c.actionSoft, borderColor: c.gold },
  check: { width: 24, height: 24, borderRadius: 8, borderWidth: 2, borderColor: c.borderStrong, alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: c.gold, borderColor: c.gold },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 40, paddingHorizontal: 14, borderRadius: 14, justifyContent: 'center', backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  chipOn: { backgroundColor: c.gold, borderColor: c.gold },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  dua: { gap: 8, padding: 14, borderRadius: 20, alignItems: 'center', backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  arabic: { textAlign: 'center', lineHeight: 38 },
  latin: { textAlign: 'center', fontStyle: 'italic', lineHeight: 19 },
  center: { textAlign: 'center' },
}));
