import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, ImageBackground, ScrollView, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, FadeInDown, LayoutAnimationConfig, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { ICON3D, IMG } from '@/src/assets';
import { FastingCard } from '@/src/components/Fasting';
import { MissedYesterdayCard } from '@/src/components/MissedPrayersCard';
import { SedekahHomeCard } from '@/src/components/SedekahCard';
import { SEDEKAH_ENABLED } from '@/src/sedekah';
import { PrayerHeroBackground } from '@/src/components/PrayerHeroBackground';
import { HeroFlock, noteHomeScroll, setHeroAway, SkyLife } from '@/src/components/SkyLife';
import { useApp } from '@/src/AppContext';
import { hasPro } from '@/src/pro';
import { makeStyles, useTheme } from '@/src/theme';
import { PrayerCheckinCard } from '@/src/components/PrayerCheckinCard';
import { HomeSkeleton } from '@/src/components/HomeSkeleton';
import { Art, Badge, Bg, Icon, Logo, Status, T, Tap } from '@/src/components/ui';
import { Avatar } from '@/src/components/Avatar';
import { useI18n } from '@/src/i18n';
import { describeRepeat, showTime, soonest, untilText } from '@/src/alarms';
import { usePrayerCheckinTutorial } from '@/src/usePrayerCheckinTutorial';
import { useProOffer } from '@/src/pro-offer';
import type { TutorialPrayer } from '@/src/prayer-checkin-tutorial';
import { prayerWindow, suggestedStatus, UZUR_ICON } from '@/src/prayer-status';
import { hijriLabel } from '@/src/islamic-calendar';
import { useMinuteNow, useMinuteValue, useSecondClock, zonedMinute } from '@/src/clock';
import { useTabOnScreen } from '@/src/warm-stage';
import { isLaunchPartDone, markLaunchPart } from '@/src/launch-signal';

/** The only per-second label on Home: it re-renders alone instead of the whole screen, and only while Home is shown. */
function Countdown({ to, zone, color }: { to?: string; zone?: string; color: string }) {
  const at = useSecondClock(useTabOnScreen());
  const clock = useMemo(() => new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }), [zone]);
  let seconds = 0;
  if (to) {
    const [h, m] = to.split(':').map(Number); const [nh, nm, ns] = clock.format(at).split(':').map(Number);
    seconds = h * 3600 + m * 60 - nh * 3600 - nm * 60 - ns; if (seconds < 0) seconds += 86400;
  }
  const text = `${String(Math.floor(seconds / 3600)).padStart(2, '0')}:${String(Math.floor((seconds % 3600) / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  return <T testID="prayer-countdown" size={13} weight="700" color={color} style={{ fontVariant: ['tabular-nums'] }}>{text}</T>;
}

export function Home({ tutorialReady = true }: { tutorialReady?: boolean }) {
  const { settings, user, go, prayers, tomorrowPrayers, progress, daily, setModal, checkin, checking, read, alarms, uzur, day, events } = useApp();
  const { t, prayer, locale, lang } = useI18n();
  const s = useStyles(); const { colors } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const [prayerRowWidth, setPrayerRowWidth] = useState(0);
  const prayerRow = useRef<View>(null);
  const scroll = useRef<ScrollView>(null);
  const scrollOffset = useRef(0);
  // A new Beranda starts at the top: its birds fly again (setHeroAway follows the scroll from there).
  useEffect(() => () => setHeroAway(false), []);
  const tutorialSchedule = useMemo<TutorialPrayer[]>(() => (prayers.data?.prayers || [])
    .map((p: TutorialPrayer) => ({ name: p.name, time: p.time })), [prayers.data?.prayers]);
  const offer = useProOffer();
  // Home stays laid out while another tab is shown (app/index.tsx): its tutorial waits until it is back.
  const onScreen = useTabOnScreen();
  const availableWidth = prayerRowWidth || Math.max(1, windowWidth - 44);
  // Reserve exactly five equal slots. Compact gaps keep all prayers on one line
  // even on small phones; the cap prevents oversized cards on tablets/landscape.
  const prayerGap = Math.min(6, availableWidth * 0.012);
  const prayerCardSize = Math.max(1, Math.min(112, Math.floor((availableWidth - 4 * prayerGap) / 5)));
  const zone = prayers.data?.timezone || settings.timezone;
  const list = prayers.data?.prayers || [];
  // Home reads the minute clock only for what it shows: it re-renders when the next prayer or the greeting changes,
  // not every minute (labels that change every minute subscribe for themselves, like NextAlarm below).
  const upcomingName = useMinuteValue(now => list.find((p: any) => p.time > zonedMinute(zone, now))?.name ?? null);
  const greetKey = useMinuteValue(now => {
    const hour = Number(zonedMinute(zone, now).slice(0, 2));
    return hour < 11 ? 'home.morning' : hour < 15 ? 'home.noon' : hour < 18 ? 'home.afternoon' : 'home.night';
  });
  const upcomingToday = upcomingName ? list.find((p: any) => p.name === upcomingName) : undefined;
  const isTomorrow = list.length > 0 && !upcomingToday;
  const next = upcomingToday || tomorrowPrayers.data?.prayers[0];
  const nextQuery = isTomorrow ? tomorrowPrayers : prayers;
  const complete = progress.data?.today || [];
  const todayStatuses = progress.data?.statuses?.[progress.data?.date || day] || {};
  const prayerFree = uzur?.mode === 'haid' || uzur?.mode === 'nifas';
  // One tap logs the prayer whose time is open right now as on time. Anything else
  // (a passed prayer, an edit, an undo) opens the status sheet, so a mis-tap never erases a log.
  const onPrayerPress = (p: any) => {
    const title = t('checkin.title', { prayer: prayer(p.name) });
    if (complete.includes(p.name)) { setModal({ type: 'checkin', title, prayer: p.name, date: day, done: true, current: todayStatuses[p.name] }); return; }
    const window = prayerWindow(list, p.name, zonedMinute(zone, new Date()), prayers.data?.sunrise);
    if (window === 'open') { void checkin(p.name, day, { status: 'ontime' }); return; }
    if (window === 'upcoming') { setModal({ type: 'checkin', title, prayer: p.name, date: day, upcoming: true, time: p.time }); return; }
    setModal({ type: 'checkin', title, prayer: p.name, date: day, suggested: suggestedStatus(window, true) });
  };
  const salutation = settings.gender === 'wanita' ? t('home.sister') : settings.gender === 'pria' ? t('home.brother') : t('home.friend');
  const greet = t(greetKey);
  const firstName = user.guest ? '' : user.name.split(' ')[0];
  const hijri = prayers.data?.hijri ? hijriLabel(prayers.data.hijri.day, prayers.data.hijri.month.number, prayers.data.hijri.year) : '';
  const showPhoto = !!settings.home_photo && !!user.photo_path;
  const [heroSize, setHeroSize] = useState({ w: 0, h: 0 });
  // The next Islamic holiday within a month, shown beside the Hijri date (full list lives in Progress).
  const nextEvent = ((events.data || []) as any[]).find(e => e.days_until >= 0 && e.days_until <= 30);
  const eventText = !nextEvent ? '' : nextEvent.days_until === 0 ? t('ui8.ev.today', { name: nextEvent.name })
    : nextEvent.days_until === 1 ? t('ui8.ev.tomorrow', { name: nextEvent.name }) : t('ui8.ev.days', { name: nextEvent.name, n: nextEvent.days_until });
  const contentReady = !(prayers.isLoading && !prayers.data);
  // Opened under the launch curtain: the curtain's reveal is the entrance, so the cards' own entering
  // animations are skipped (they would play unseen, and cost work while the app opens).
  const [underCurtain] = useState(() => !isLaunchPartDone('opened'));
  // Each time Beranda comes on screen its blocks rise in, one after another (not under the launch curtain: that is the entrance).
  const rise = useEntrance(onScreen && contentReady, underCurtain);
  const rise0 = useRise(rise, 0); const rise1 = useRise(rise, 1); const rise2 = useRise(rise, 2); const rise3 = useRise(rise, 3); const rise4 = useRise(rise, 4);
  if (!contentReady) return <HomeSkeleton />;
  const pro = hasPro(settings);
  const nightSky = !next || next.name === 'Magrib' || next.name === 'Isya';
  // Four feature tiles with the glossy 3D icons. Still images: no looping motion on the home screen.
  const tiles: { key: string; art: number; label: string; pro?: boolean; onPress: () => void }[] = [
    { key: 'rakaat', art: ICON3D.rakaat, label: t('ui4.home.rakaat'), pro: true,
      onPress: () => pro ? setModal({ type: 'rakaat-preview', title: t('rakaat.title'), prayer: next?.name }) : go('pro') },
    { key: 'alarm', art: ICON3D.alarm, label: t('ui4.home.alarm'), pro: true, onPress: () => go('alarms') },
    { key: 'sunnah', art: ICON3D.sunnah, label: t('ui4.home.sunnah'), pro: true, onPress: () => go('sunnah') },
    { key: 'hajj', art: ICON3D.hajj, label: t('ui4.home.hajj'), onPress: () => go('hajj') },
  ];
  // The launch curtain opens on Home with its content (never the skeleton), once it is laid out and
  // mounted on screen, so the opening does not compete with drawing it (src/launch-signal.ts).
  return <LayoutAnimationConfig skipEntering={underCurtain}><Bg>
    <Animated.View style={[s.header, rise0]} onLayout={() => markLaunchPart('home')}>
      <Tap testID="home-brand-button" onPress={() => go('settings')} haptic={false} accessibilityLabel="Azam">
        <View style={pro && [s.proRing, !showPhoto && s.proRingLogo]}>{showPhoto ? <Avatar photoPath={user.photo_path} size={42} testID="home-avatar" /> : <Logo size={42} />}</View>
        {pro && <View style={s.proCrown} testID="home-pro-mark"><Image source={ICON3D.crown} style={{ width: 16, height: 16 }} /></View>}</Tap>
      <View style={{ flex: 1 }}>
        <T size={12} weight="600" muted numberOfLines={1} testID="home-greet-line">{greet}, {salutation}{firstName ? ` ${firstName}` : ''}</T>
        <T size={22} weight="800" numberOfLines={1} adjustsFontSizeToFit testID="home-greeting" style={s.salam}>{t('home.salam')} ✨</T>
      </View>
      <Tap testID="home-streak-button" onPress={() => go('progress')} style={s.streak} accessibilityLabel={t('common.days')}>
        <LinearGradient colors={[colors.gold, colors.warning]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.fill} />
        <Image source={ICON3D.streak} style={{ width: 22, height: 22 }} /><T weight="800" color={colors.goldInk}>{progress.data?.streak ?? 0}</T></Tap>
      <Tap testID="home-settings-button" style={s.round} onPress={() => go('settings')} accessibilityLabel={t('common.settings')}><Art name="settings" size={28} /></Tap>
    </Animated.View>
    <ScrollView ref={scroll} showsVerticalScrollIndicator={false} contentContainerStyle={s.content}
      onScroll={event => {
        const y = event.nativeEvent.contentOffset.y; scrollOffset.current = y;
        // The hero is the first block (top 0): past its height its birds cannot be seen.
        setHeroAway(heroSize.h > 0 && y > heroSize.h); noteHomeScroll();
      }} scrollEventThrottle={32}>
      <View style={s.contentInner}>
        <Animated.View style={[s.hero, rise1]} testID="next-prayer-card"
          onLayout={e => setHeroSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
          <PrayerHeroBackground prayerName={next?.name} />
          <LinearGradient colors={[colors.transparent, colors.overlay, colors.heroShade]} locations={[0, 0.5, 1]} style={s.fill} />
          {heroSize.w > 0 && <SkyLife still width={heroSize.w} height={heroSize.h} birds={0} stars={nightSky ? 6 : next?.name === 'Subuh' ? 2 : 0} />}
          {heroSize.w > 0 && <HeroFlock width={heroSize.w} height={heroSize.h} onScreen={onScreen} />}
          <Tap testID="home-location-button" style={s.city} onPress={() => setModal({ type: 'location' })}>
            <Icon name="location" size={12} color={colors.heroInk} /><T numberOfLines={1} size={11} weight="700" color={colors.heroInk} style={{ maxWidth: 120 }}>{settings.city}</T>
            <Icon name="chevron-down" size={11} color={colors.heroInk} /></Tap>
          <View style={s.heroContent}>
            <View style={s.eyebrow}><LiveDot color={colors.gold} /><T size={10} weight="800" color={colors.heroMuted} style={{ letterSpacing: 1 }}>{t('home.nextPrayer')}{isTomorrow ? ` · ${t('home.tomorrow')}` : ''}</T></View>
            {nextQuery.isLoading ? <Status loading /> : nextQuery.error ? <Tap testID="prayer-retry-button" onPress={() => nextQuery.refetch()}><T color={colors.heroInk} size={13}>{t('common.retry')}</T></Tap> : <View style={s.heroRow}>
              <Animated.View key={next?.name} entering={FadeInDown.delay(120).duration(380)}>
                <T testID="next-prayer-name" size={22} weight="700" color={colors.heroInk}>{next ? prayer(next.name) : ''}</T>
                <T testID="next-prayer-time" size={46} weight="800" color={colors.heroInk} style={s.heroTime}>{next?.time.replace(':', '.')}</T>
              </Animated.View>
              <View style={s.countdown}><Art name="hourglass" size={18} /><Countdown to={next?.time} zone={zone} color={colors.heroInk} /></View>
            </View>}
            <View style={s.heroFooter}><Icon name="calendar-clear-outline" size={12} color={colors.heroMuted} /><T size={10} color={colors.heroMuted} numberOfLines={1} style={{ flexShrink: 1 }}>{hijri || new Date(`${day}T12:00:00Z`).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}</T>
              {nextEvent && <Tap testID="home-next-event" onPress={() => go('progress')} style={s.eventChip} accessibilityLabel={eventText}>
                <Art name="calendar" size={14} /><T size={10} weight="700" color={colors.gold} numberOfLines={1} style={{ flexShrink: 1 }}>{eventText}</T></Tap>}</View>
          </View>
        </Animated.View>
        <Animated.View style={[s.card, rise2]}>
          <View style={s.rowBetween}><T size={15} weight="800">{t('home.today')}</T>
            <View style={s.sectionRight}><T testID="today-prayer-count" size={12} weight="600" muted>{complete.length}/5</T>
              {!uzur && <Tap testID="home-uzur-button" onPress={() => setModal({ type: 'uzur', title: t('uzur.title') })} style={s.uzurChip}><Art name="lotus" size={16} /><T size={11} weight="700" color={colors.onActionSoft}>{t('uzur.ask')}</T></Tap>}</View></View>
          {uzur && <Tap testID="home-uzur-banner" onPress={() => setModal({ type: 'uzur', title: t('uzur.title') })} style={s.uzurBanner}>
            <Art name={UZUR_ICON[uzur.mode]} size={22} />
            <T size={12} weight="700" style={{ flex: 1 }} numberOfLines={1}>{t('uzur.active', { mode: t(`uzur.${uzur.mode}` as any) })}</T>
            <Icon name="chevron-forward" size={14} color={colors.muted} /></Tap>}
          <View ref={prayerRow} collapsable={false} testID="today-prayer-row" style={[s.prayerRow, { gap: prayerGap }]} onLayout={event => setPrayerRowWidth(event.nativeEvent.layout.width)}>{list.map((p: any) => {
            const done = complete.includes(p.name); const active = !isTomorrow && next?.name === p.name;
            return <PrayerCheckinCard key={p.name} name={p.name} label={prayer(p.name)} time={p.time}
              done={done} active={active} busy={checking} size={prayerCardSize} status={todayStatuses[p.name]?.status}
              dimmed={prayerFree} onPress={() => onPrayerPress(p)} />;
          })}</View>
          {prayers.error && <T size={11} muted>{t('common.retry')}</T>}
        </Animated.View>
        <Animated.View style={[s.contentInner, rise3]}>
        <MissedYesterdayCard />
        <FastingCard />
        <View style={s.grid}>{tiles.map(tile => <View key={tile.key} style={s.tileWrap}>
          <Tap testID={`home-${tile.key}-button`} onPress={tile.onPress} style={s.tile} accessibilityLabel={tile.label}>
            <View style={s.tileIcon}><Image source={tile.art} style={s.tileArt} accessibilityIgnoresInvertColors />
              {tile.pro && !pro && <View style={s.proDot}><T size={8} weight="800" color={colors.goldInk}>PRO</T></View>}</View>
            <T size={12} weight="700" numberOfLines={1} style={{ textAlign: 'center' }}>{tile.label}</T>
          </Tap></View>)}</View>
        </Animated.View>
        <Animated.View style={[s.contentInner, rise4]}>
        <Tap testID="home-focus-button" onPress={() => go('focus')} style={s.row}>
          <View style={s.rowIcon}><Image source={ICON3D.shield} style={s.rowArt} />
            {settings.blocker_enabled && <View style={s.onDot} />}</View>
          <View style={{ flex: 1 }}><T size={14} weight="700">{t('home.pauseApps')}</T>
            <T size={12} muted numberOfLines={1}>{settings.blocker_enabled ? t('home.beforeAdhan', { n: settings.reminder_minutes, apps: settings.blocked_apps.length }) : t('home.tapEnable')}</T></View>
          <Icon name="chevron-forward" size={18} color={colors.muted} /></Tap>
        {/* Mode puasa and a narrow Sedekah Jumat card side by side: one row to scroll past instead of two. While a fast
            is on, its big card shows above and Sedekah fills this row alone. Sedekah is switched off for now
            (SEDEKAH_ENABLED): Mode puasa is then a full row again. */}
        {SEDEKAH_ENABLED ? <View style={s.pair}><FastingCard compact beside /><SedekahHomeCard /></View> : <FastingCard compact />}
        <NextAlarm alarms={alarms.data} />
        {!pro && <Tap testID="home-pro-banner" onPress={() => go('pro')} style={s.proBanner}>
          <ImageBackground source={IMG.heroBirds} style={s.proBg} imageStyle={{ borderRadius: 24 }}>
            <LinearGradient colors={[colors.heroShade, colors.overlay, colors.transparent]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={s.fill} />
            <View style={s.proBody}><Badge text="AZAM PRO" gold icon="sparkles" style={{ backgroundColor: colors.gold }} />
              <T size={16} weight="800" color={colors.heroInk}>{t('home.proTitle')}</T>
              <View style={s.proCta}><T size={11} weight="800" color={colors.goldInk}>{t('home.proTry')}</T><Icon name="arrow-forward" size={13} color={colors.goldInk} /></View></View>
          </ImageBackground></Tap>}
        <Tap testID="daily-verse-card" onPress={() => daily.data && read(daily.data.number)} style={s.card}>
          {daily.isLoading ? <Status loading /> : daily.error ? <Status error={daily.error} retry={daily.refetch} /> : <>
            <View style={s.rowBetween}><View style={s.sectionRight}><Art name="quran" size={24} /><T size={15} weight="800">{t('home.verse')}</T></View>
              <Tap testID="daily-share-button" onPress={() => setModal({ type: 'share-verse', verse: daily.data })} style={s.share} accessibilityLabel="share"><Icon name="share-social-outline" size={18} color={colors.brandDeep} /></Tap></View>
            <T arabic size={22} testID="daily-arabic-text" style={s.arabic} numberOfLines={3}>{daily.data?.teksArab}</T>
            <T size={13} muted style={{ lineHeight: 20 }} numberOfLines={3}>{daily.data?.teksIndonesia}</T>
            <T size={11} weight="700" color={colors.brandDeep}>{t('ui3.common.quranRef', { s: (lang === 'ar' && daily.data?.surah_ar) || daily.data?.surah || '', n: daily.data?.nomorAyat ?? '' })}</T>
          </>}
        </Tap>
        <T testID="prayer-data-source" muted size={10} style={{ textAlign: 'center' }}>{prayers.data?.method || 'Kemenag RI · AlAdhan'} · {settings.city}{!settings.location_set ? ` ${t('home.initialLocation')}` : ''}</T>
        </Animated.View>
      </View>
    </ScrollView>
    {/* One layer at a time: the tutorial waits while the Pro offer is open. */}
    <CheckinGuide ready={tutorialReady && onScreen && !offer.open && !prayers.isLoading} schedule={tutorialSchedule}
      row={prayerRow} scroll={scroll} scrollOffset={scrollOffset} rowWidth={prayerRowWidth} />
  </Bg></LayoutAnimationConfig>;
}

/** The first-run check-in guide. Its own component: it reads the open sheet, so a sheet opening re-renders only this
 *  (it re-rendered all of Beranda, ~190 ms of JS while the check-in sheet was about to slide up). */
function CheckinGuide(props: Parameters<typeof usePrayerCheckinTutorial>[0]) {
  usePrayerCheckinTutorial(props);
  return null;
}

// Home's entrance: header, hero, today's prayers, tiles, then the rest rise 14 dp and fade in, 50 ms apart, 320 ms
// each (ease-out, no overshoot): 520 ms in all, inside the check-in guide's 650 ms wait. One shared clock on the UI
// thread drives it: no layout animation and no re-render.
const RISE_MS = 320; const RISE_STEP = 50; const RISE_ALL = RISE_MS + 4 * RISE_STEP;
function useEntrance(onScreen: boolean, skipFirst: boolean) {
  const clock = useSharedValue(skipFirst ? 1 : 0);
  const first = useRef(skipFirst);
  useEffect(() => {
    // Away, Beranda is see-through (LAID_OUT_AWAY): reset there, so it comes back hidden rather than flashing whole.
    if (!onScreen) { clock.set(0); return; }
    if (first.current) { first.current = false; clock.set(1); return; }
    clock.set(0);
    clock.set(withTiming(1, { duration: RISE_ALL, easing: Easing.linear }));
  }, [clock, onScreen]);
  return clock;
}
function useRise(clock: SharedValue<number>, order: number) {
  return useAnimatedStyle(() => {
    const p = Math.min(1, Math.max(0, (clock.get() * RISE_ALL - order * RISE_STEP) / RISE_MS));
    const e = 1 - (1 - p) * (1 - p) * (1 - p);
    return { opacity: e, transform: [{ translateY: (1 - e) * 14 }] };
  });
}

/** The next alarm and how long until it rings: its own component, so the minute that moves it re-renders only this row. */
function NextAlarm({ alarms }: { alarms: any[] | undefined }) {
  const { go } = useApp(); const { t } = useI18n(); const s = useStyles(); const { colors } = useTheme();
  const now = useMinuteNow();
  const nextAlarm = soonest(alarms, now);
  if (!nextAlarm) return null;
  return <Tap testID="home-alarm-button" onPress={() => go('alarms')} style={s.row}>
    <View style={s.rowIcon}><Image source={ICON3D.alarm} style={s.rowArt} /></View>
    <View style={{ flex: 1 }}><T size={14} weight="700">{showTime(nextAlarm.alarm.time)} · {nextAlarm.alarm.label}</T>
      <T size={12} muted numberOfLines={1}>{describeRepeat(nextAlarm.alarm)} · {t('home.in')} {untilText(nextAlarm.at, now)}</T></View>
    <Icon name="chevron-forward" size={18} color={colors.muted} /></Tap>;
}

/** The "live" dot next to NEXT PRAYER, with a soft still halo. Home has no looping motion: a loop makes
 * the whole screen redraw every frame, and scrolling then has to share that work. */
function LiveDot({ color }: { color: string }) {
  return <View style={{ width: 12, height: 12, alignItems: 'center', justifyContent: 'center' }}>
    <View style={{ position: 'absolute', width: 12, height: 12, borderRadius: 6, backgroundColor: color, opacity: 0.3 }} />
    <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }} />
  </View>;
}

const useStyles = makeStyles(c => ({
  header: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 10, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 64 },
  salam: { letterSpacing: -0.6 },
  streak: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 42, paddingHorizontal: 12, borderRadius: 16, overflow: 'hidden' },
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  round: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.tile, borderWidth: 1, borderColor: c.tileBorder },
  content: { paddingHorizontal: 20, paddingBottom: 28 }, contentInner: { gap: 16 },
  hero: { height: 236, borderRadius: 28, overflow: 'hidden', justifyContent: 'flex-end', backgroundColor: c.brandDeep },
  city: { position: 'absolute', top: 14, right: 14, flexDirection: 'row', alignItems: 'center', gap: 4, height: 30, paddingHorizontal: 10, borderRadius: 15, backgroundColor: c.glassStrong },
  heroContent: { padding: 20, gap: 6 },
  eyebrow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  heroRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  heroTime: { letterSpacing: -2, lineHeight: 54 },
  countdown: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.glassStrong, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 12, marginBottom: 8 },
  heroFooter: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  eventChip: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 'auto', maxWidth: '62%', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: 1, borderColor: 'rgba(245,200,106,0.35)' },
  card: { padding: 16, gap: 12, borderRadius: 24, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  rowBetween: { flexDirection: 'row', gap: 8, justifyContent: 'space-between', alignItems: 'center' },
  sectionRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  uzurChip: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 30, paddingHorizontal: 10, borderRadius: 15, backgroundColor: c.actionSoft },
  uzurBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, height: 40, borderRadius: 14, backgroundColor: c.brandSecondary },
  prayerRow: { flexDirection: 'row', flexWrap: 'nowrap', justifyContent: 'center', alignItems: 'center' },
  grid: { flexDirection: 'row', justifyContent: 'space-between' },
  tileWrap: { width: '24%' },
  pair: { flexDirection: 'row', gap: 12 },
  tile: { alignItems: 'center', gap: 6 },
  tileIcon: { width: 68, height: 68, borderRadius: 22, alignItems: 'center', justifyContent: 'center', overflow: 'visible', backgroundColor: c.tile, borderWidth: 1, borderColor: c.tileBorder },
  tileArt: { width: 52, height: 52 },
  rowArt: { width: 34, height: 34 },
  onDot: { position: 'absolute', right: 2, bottom: 2, width: 11, height: 11, borderRadius: 6, backgroundColor: c.success, borderWidth: 2, borderColor: c.surface },
  proDot: { position: 'absolute', top: -6, right: -6, paddingHorizontal: 5, height: 16, borderRadius: 8, justifyContent: 'center', backgroundColor: c.gold },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 20, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  rowIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: c.tile, borderWidth: 1, borderColor: c.tileBorder },
  proBanner: { borderRadius: 24, overflow: 'hidden', borderWidth: 1, borderColor: c.gold },
  // Pro members: a gold ring round the avatar and a small crown on it. The ring follows the picture's
  // shape: round for a photo, and for the logo (a rounded square, radius 0.28 × 42) the same corner
  // plus the ring's 2 px and 1 px gap, so its corners never poke through a circle.
  proRing: { borderRadius: 24, borderWidth: 2, borderColor: c.gold, padding: 1 },
  proRingLogo: { borderRadius: 15 },
  proCrown: { position: 'absolute', right: -5, bottom: -5, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: c.paper, borderWidth: 1.5, borderColor: c.gold },
  proBg: { minHeight: 132, justifyContent: 'center' },
  proBody: { padding: 16, gap: 8, maxWidth: '78%' },
  proCta: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: c.gold, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 12 },
  share: { height: 36, width: 36, alignItems: 'center', justifyContent: 'center' },
  arabic: { textAlign: 'right', writingDirection: 'rtl' },
}));
