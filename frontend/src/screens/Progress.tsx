import React, { useState } from 'react';
import { FlatList, ImageBackground, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useApp } from '@/src/AppContext';
import { makeStyles, useTheme } from '@/src/theme';
import { IMG, levelCopy } from '@/src/assets';
import { Art, Badge, Button, Card, Icon, Page, Paper, Section, Status, T, Tap } from '@/src/components/ui';
import { InsightCard } from '@/src/components/InsightCard';
import { StreakRepairCard } from '@/src/components/GrowthCards';
import { CircleCard } from '@/src/components/PrayerCircle';
import { useI18n } from '@/src/i18n';
import { PulseFlame } from '@/src/components/SkyLife';
import { LevelBadge } from '@/src/components/LevelBadge';
import { ProgressSkeleton } from '@/src/components/ProgressSkeleton';
import { dateKeyAddDays, dateKeyMonthParts, daysInMonth, formatDateKey, formatMonthKey, monthKeyAdd, weekdayIndex } from '@/src/utils/dateKeys';
import { TabSwipeNativeControl } from '@/src/tab-swipe';
import { Staged, useWarming } from '@/src/warm-stage';
export { LevelBadge };

export function AchievementSlides({ levels, best }: { levels: any[]; best: number }) {
  const s = useStyles(); const { colors } = useTheme(); const { width } = useWindowDimensions(); const [index, setIndex] = useState(0); const { setModal } = useApp();
  const cardWidth = Math.min(width, 560) - 44; const { t } = useI18n();
  // Each slide's badge is an SVG of ~20 native views; built ahead of time, all four in one go held the UI thread for an
  // 86 ms frame, so while the tab warms up they come one at a time.
  const warming = useWarming();
  return <View style={{ gap: 10 }}>
    <TabSwipeNativeControl><FlatList testID="achievement-slides" data={levels} horizontal pagingEnabled showsHorizontalScrollIndicator={false} keyExtractor={l => l.name} snapToInterval={cardWidth + 12} decelerationRate="fast"
      initialNumToRender={warming ? 1 : 10} maxToRenderPerBatch={warming ? 1 : 10} updateCellsBatchingPeriod={warming ? 120 : 50}
      onMomentumScrollEnd={e => setIndex(Math.round(e.nativeEvent.contentOffset.x / (cardWidth + 12)))} contentContainerStyle={{ gap: 12 }}
      renderItem={({ item }) => <ImageBackground source={IMG.shareBg} style={[s.slide, { width: cardWidth }]} imageStyle={{ borderRadius: 26 }} testID={`achievement-${item.name.toLowerCase()}`}>
        <LinearGradient colors={[colors.transparent, colors.overlay]} style={s.slideShade} />
        <LevelBadge name={item.name} size={120} locked={!item.unlocked} animate={false} />
        <View style={{ alignItems: 'center', gap: 4 }}><Badge text={item.unlocked ? t('ui2.progress.reached') : t('ui2.progress.daysStreak', { n: item.days })} gold={item.unlocked} light /><T size={24} weight="800" color={colors.heroInk}>{item.name}</T><T size={12} color={colors.heroMuted} style={{ textAlign: 'center' }}>{levelCopy(item.name)}</T></View>
        <View style={s.track}><View style={[s.fill, { width: `${Math.min(100, best / item.days * 100)}%` }]} /></View>
        <T size={10} color={colors.heroMuted}>{t('ui2.progress.daysOf', { a: Math.min(best, item.days), b: item.days })}</T>
        {item.unlocked && <Button size="sm" testID={`achievement-share-${item.name.toLowerCase()}`} title={t('ui2.progress.shareBadge')} icon="share-social" variant="gold" onPress={() => setModal({ type: 'share-badge', level: item })} />}
      </ImageBackground>} /></TabSwipeNativeControl>
    <View style={s.dots}>{levels.map((l, i) => <View key={l.name} style={[s.dot, i === index && s.dotOn]} />)}</View>
  </View>;
}
export function Progress() {
  const { t, locale } = useI18n();
  const { progress, go, day, month, setMonth, setModal, events, settings, user, pendingCheckins, checkinSyncState, syncOffline } = useApp(); const s = useStyles(); const { colors } = useTheme();
  const data = progress.data;
  const eventList: any[] = events.data || []; const eventByDate: Record<string, any> = {}; eventList.forEach(e => { eventByDate[e.date] = eventByDate[e.date] || e; });
  const upcoming = eventList.filter(e => e.days_until >= 0).slice(0, 6);
  dateKeyMonthParts(month);
  const timeZone = settings?.timezone || 'Asia/Jakarta';
  const first = weekdayIndex(`${month}-01`);
  const length = daysInMonth(month);
  const move = (amount: number) => setMonth(monthKeyAdd(month, amount));
  const level = data?.levels.filter((l: any) => l.unlocked).at(-1); const nextLevel = data?.levels.find((l: any) => !l.unlocked);
  const weekly = Array.from({ length: 7 }, (_, i) => { const key = dateKeyAddDays(day, -6 + i); return { key, count: data?.recent?.[key]?.length || 0 }; });
  const showSyncStatus = Boolean(user?.user_id && !user.guest);
  const pendingCount = pendingCheckins?.length || 0;
  const syncTitle = checkinSyncState === 'syncing' ? t('ui2.progress.syncing') : checkinSyncState === 'error' ? t('ui2.progress.syncError') : pendingCount ? t('ui2.progress.syncPending', { n: pendingCount }) : t('ui2.progress.synced');
  const syncMessage = checkinSyncState === 'error' ? t('ui2.progress.syncMsgError') : pendingCount ? t('ui2.progress.syncMsgPending') : t('ui2.progress.syncMsgDone');
  return <Page title={t('ui2.progress.title')} subtitle={t('ui2.progress.subtitle')} right={<Tap testID="progress-share-button" style={s.headerButton} onPress={() => setModal({ type: 'share-progress' })}><Icon name="share-social" size={18} color={colors.onAction} /><T size={12} weight="700" color={colors.onAction}>{t('ui2.progress.story')}</T></Tap>}>
    {progress.error ? <Status error={progress.error} retry={progress.refetch} /> : progress.isLoading && !data ? <ProgressSkeleton showSyncStatus={showSyncStatus} /> : !data ? <Status loading /> : <>
      {showSyncStatus && <Card testID="progress-sync-status" style={s.syncCard}><Icon name={checkinSyncState === 'error' ? 'cloud-offline-outline' : pendingCount ? 'cloud-upload-outline' : 'cloud-done-outline'} size={20} color={checkinSyncState === 'error' ? colors.error : pendingCount ? colors.goldText : colors.success} /><View style={{ flex: 1, gap: 2 }}><T size={12} weight="700">{syncTitle}</T><T size={10} muted>{syncMessage}</T></View>{checkinSyncState === 'error' && <Tap testID="progress-sync-retry" onPress={() => user?.user_id && void syncOffline(user.user_id)} style={s.syncRetry}><T size={10} weight="800" color={colors.brandDeep}>{t('ui2.progress.retry')}</T></Tap>}</Card>}
      <Card style={s.streakHero}><LinearGradient colors={[colors.warmTop, colors.warmMid, colors.warmBottom]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.heroBg} />
        <View style={{ flex: 1, gap: 6 }}>
          <View style={s.streakPill}><Icon name="flame" size={13} color={colors.warmAccent} /><T size={10} weight="700" color={colors.warmInk} style={{ letterSpacing: 0.35 }}>{level ? t('ui2.progress.levelPill', { name: level.name.toUpperCase() }) : t('ui2.progress.startFirst')}</T></View>
          <View style={s.streakNumber}><T testID="progress-streak-count" size={54} weight="800" color={colors.warmInk} style={{ lineHeight: 62, letterSpacing: -2 }}>{data.streak}</T><View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12 }}><T size={15} weight="600" color={colors.warmInk}>{t('ui2.progress.streakDays')}</T><PulseFlame size={20} color={colors.warmAccent} /></View></View>
          <T size={11} color={colors.warmMuted}>{nextLevel ? t('ui2.progress.daysToNext', { n: Math.max(0, nextLevel.days - data.best), name: nextLevel.name }) : t('ui2.progress.allDone')}</T></View>
        <LevelBadge name={level?.name || 'Awan'} size={104} locked={!level} tone="warm" animate={false} /></Card>
      <View style={s.statsRow}>{[[data.total, 'Salat tercatat', t('ui2.progress.statTotal'), 'checkmark-done-circle'], [data.best, 'Streak terbaik', t('ui2.progress.statBest'), 'trophy'], [data.complete_days, 'Hari lengkap', t('ui2.progress.statComplete'), 'sunny']].map(([value, id, label, icon]) => <Card key={String(id)} style={s.stat}><Art name={icon} size={28} /><T testID={`stat-${String(id).replaceAll(' ', '-').toLowerCase()}`} size={24} weight="800">{value}</T><T size={9} muted>{label}</T></Card>)}</View>
      <StreakRepairCard repair={data.repair} best={data.best} />
      <CircleCard />
      <InsightCard insights={data.insights} onShare={() => setModal({ type: 'insight-share', title: t('insightShare.title') })} />
      <Section title={t('ui2.progress.skyTitle')} action={t('ui2.progress.detail')} testID="progress-achievements-button" onPress={() => go('achievements')} />
      <AchievementSlides levels={data.levels} best={data.best} />
      <Paper style={s.calendar}><View style={s.monthRow}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Art name="calendar" size={25} /><T paper testID="calendar-month-label" weight="700" size={15}>{formatMonthKey(month, timeZone)}</T></View><View style={{ flexDirection: 'row' }}><Tap testID="calendar-previous-button" style={s.calendarNav} onPress={() => move(-1)}><Icon name="chevron-back" size={18} color={colors.onPaper} /></Tap><Tap testID="calendar-next-button" style={s.calendarNav} onPress={() => move(1)}><Icon name="chevron-forward" size={18} color={colors.onPaper} /></Tap></View></View>
        <View style={s.weekdays}>{[t('ui2.progress.wd0'), t('ui2.progress.wd1'), t('ui2.progress.wd2'), t('ui2.progress.wd3'), t('ui2.progress.wd4'), t('ui2.progress.wd5'), t('ui2.progress.wd6')].map((d, di) => <View key={di} style={s.weekday}><T paper muted size={10}>{d}</T></View>)}</View>
        <View style={s.calendarGrid}><Staged per={7}>{Array.from({ length: first + length }, (_, i) => {
          const n = i - first + 1; const date = `${month}-${String(n).padStart(2, '0')}`; const count = data.calendar?.[date]?.length || 0; const event = eventByDate[date]; const excused = count < 5 && (data.excused_dates || []).includes(date);
          if (n < 1) return <View key={i} style={s.dayCell} />;
          return <Tap testID={`calendar-day-${n}`} key={i} onPress={() => date > day ? (event ? setModal({ type: 'info', title: event.name, message: `${event.hijri} · ${formatDateKey(date, timeZone, locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}\n\n${event.description}` }) : null) : setModal({ type: 'day', date })} style={[s.dayCell, date === day && s.today, count === 5 && s.fullDay, event && date !== day && count !== 5 && s.eventDay, excused && s.excusedDay]}><T size={12} weight={date === day || event ? '800' : '500'} color={count === 5 ? colors.onBrandPrimary : event ? colors.paperGold : date > day ? colors.paperMuted : colors.onPaper}>{n}</T>{event ? <Icon name="star" size={7} color={count === 5 ? colors.onBrandPrimary : colors.paperGold} /> : excused ? <Icon name="leaf" size={7} color={colors.brandTertiary} /> : <View style={[s.dayDot, { backgroundColor: count === 5 ? colors.onBrandPrimary : count ? colors.brandTertiary : colors.paperBorder }]} />}</Tap>;
        })}</Staged></View>
        <View style={s.legend}>{[[colors.brandDeep, t('ui2.progress.legendFull')], [colors.brandTertiary, t('ui2.progress.legendPartial')], [colors.paperBorder, t('ui2.progress.legendNone')]].map(([color, label], li) => <View key={li} style={s.legendItem}><View style={[s.dayDot, { backgroundColor: color }]} /><T paper muted size={9}>{label}</T></View>)}<View style={s.legendItem}><Icon name="star" size={8} color={colors.goldText} /><T paper muted size={9}>{t('ui2.progress.islamicEvent')}</T></View><View style={s.legendItem}><Icon name="leaf" size={8} color={colors.brandTertiary} /><T paper muted size={9}>{t('uzur.day')}</T></View></View>
        {eventList.filter(e => e.date.startsWith(month)).map(e => <View key={e.key} testID={`calendar-event-${e.key}`} style={s.monthEvent}><Icon name={e.icon} size={16} color={colors.paperGold} /><View style={{ flex: 1 }}><T paper size={12} weight="700">{e.name}</T><T paper muted size={10}>{formatDateKey(e.date, timeZone, locale, { weekday: 'long', day: 'numeric', month: 'long' })} · {e.hijri}</T></View></View>)}
      </Paper>
      <Section title={t('ui2.progress.upcomingEvents')} />
      {events.isLoading ? <Status loading /> : <Card style={s.eventCard} testID="islamic-events-card">{upcoming.length ? <Staged per={2}>{upcoming.map((e, i) => <View key={e.key} testID={`islamic-event-${i}`} style={[s.eventRow, i === upcoming.length - 1 && { borderBottomWidth: 0 }]}><View style={s.eventIcon}><Art name={e.icon} size={28} /></View><View style={{ flex: 1, gap: 2 }}><T size={14} weight="700">{e.name}</T><T size={11} muted>{formatDateKey(e.date, timeZone, locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · {e.hijri}</T><T size={11} muted numberOfLines={2}>{e.description}</T></View><View style={s.countdown}><T size={16} weight="800" color={colors.goldText}>{e.days_until === 0 ? t('ui2.progress.countToday') : e.days_until}</T><T size={9} color={colors.goldText}>{e.days_until === 0 ? t('ui2.progress.countTodaySub') : t('ui2.progress.countDaysLeft')}</T></View></View>)}</Staged> : <T size={12} muted>{t('ui2.progress.noEvents')}</T>}<T size={9} muted>{t('ui2.progress.ummAlQura')}</T></Card>}
      {month === day.slice(0, 7) && <Card style={s.chart}><Section title={t('ui2.progress.thisWeek')} /><View style={s.chartBars}><Staged per={3}>{weekly.map(item => <View key={item.key} style={s.barColumn}><T size={10} color={colors.onBrandSecondary}>{item.count}/5</T><View style={s.barTrack}><LinearGradient colors={[colors.brandTertiary, colors.brandDeep]} style={[s.bar, { height: `${Math.max(4, item.count * 20)}%` }]} /></View><T size={10} muted>{formatDateKey(item.key, timeZone, locale, { weekday: 'short' })}</T></View>)}</Staged></View></Card>}
      <Button testID="achievement-share-button" title={t('ui2.progress.shareStreakStory')} icon="share-social" variant="gold" onPress={() => setModal({ type: 'share-progress' })} />
      <T size={10} muted style={{ textAlign: 'center' }}>{t('ui2.progress.streakNote')}</T>
    </>}
  </Page>;
}
export function Achievements() {
  const { t } = useI18n(); const { progress, setModal } = useApp(); const s = useStyles(); const { colors } = useTheme();
  const levels = progress.data?.levels || []; const best = progress.data?.best || 0;
  return <Page title={t('ui2.progress.achTitle')} subtitle={t('ui2.progress.achSubtitle')}>
    <AchievementSlides levels={levels} best={best} />
    {levels.map((level: any) => <Card key={level.name} testID={`achievement-row-${level.name.toLowerCase()}`} style={s.levelCard}><LevelBadge name={level.name} size={72} locked={!level.unlocked} /><View style={{ flex: 1, gap: 5 }}><View style={s.monthRow}><T size={17} weight="800">{level.name}</T><Icon name={level.unlocked ? 'checkmark-circle' : 'lock-closed-outline'} size={17} color={level.unlocked ? colors.success : colors.muted} /></View><T size={11} muted>{levelCopy(level.name)}</T><View style={s.trackDark}><View style={[s.fill, { width: `${Math.min(100, best / level.days * 100)}%` }]} /></View><T size={10} color={colors.onBrandSecondary}>{t('ui2.progress.daysConsecutive', { a: Math.min(best, level.days), b: level.days })}{level.unlocked ? ` · ${t('ui2.progress.achievedWord')}` : ''}</T>
      {level.unlocked && <Tap testID={`achievement-row-share-${level.name.toLowerCase()}`} onPress={() => setModal({ type: 'share-badge', level })} style={s.rowShare}><Icon name="share-social-outline" size={15} color={colors.goldText} /><T size={11} weight="700" color={colors.goldText}>{t('ui2.progress.shareBadgeStory')}</T></Tap>}</View></Card>)}
    <Button testID="achievement-share-button" title={t('ui2.progress.shareStory')} icon="share-social" variant="gold" onPress={() => setModal({ type: 'share-progress' })} />
  </Page>;
}
const useStyles = makeStyles(c => ({
  headerButton: { height: 42, paddingHorizontal: 14, backgroundColor: c.action, alignItems: 'center', justifyContent: 'center', borderRadius: 14, flexDirection: 'row', gap: 6 },
  syncCard: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 17 }, syncRetry: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 4 },
  streakHero: { flexDirection: 'row', alignItems: 'center', gap: 10, overflow: 'hidden', padding: 20, borderColor: c.warmBorder }, heroBg: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }, streakPill: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 11, backgroundColor: c.warmChip, borderWidth: 1, borderColor: c.warmChipBorder }, streakNumber: { flexDirection: 'row', gap: 8, alignItems: 'flex-end' },
  statsRow: { flexDirection: 'row', gap: 9 }, stat: { flex: 1, alignItems: 'center', paddingHorizontal: 3, paddingVertical: 16, gap: 4, borderRadius: 20 },
  slide: { minHeight: 330, borderRadius: 26, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 20, overflow: 'hidden' }, slideShade: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  rowShare: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, marginTop: 2 },
  track: { width: '70%', height: 6, borderRadius: 3, backgroundColor: c.glassStrong, overflow: 'hidden' }, trackDark: { height: 5, borderRadius: 3, backgroundColor: c.surfaceTertiary, overflow: 'hidden', marginTop: 4 }, fill: { height: '100%', borderRadius: 3, backgroundColor: c.gold },
  dots: { flexDirection: 'row', gap: 6, justifyContent: 'center' }, dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: c.glassStrong }, dotOn: { width: 18, backgroundColor: c.brandTertiary },
  calendar: { gap: 14 }, monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, calendarNav: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' }, weekdays: { flexDirection: 'row' }, weekday: { width: '14.2857%', alignItems: 'center' }, calendarGrid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 6 }, dayCell: { width: '14.2857%', height: 46, justifyContent: 'center', alignItems: 'center', gap: 5, borderRadius: 13 }, today: { backgroundColor: c.paperTint, borderWidth: 1, borderColor: c.brandDeep }, fullDay: { backgroundColor: c.brandDeep }, dayDot: { height: 5, width: 5, borderRadius: 3 }, legend: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 13, rowGap: 6, paddingTop: 4 }, legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  eventDay: { backgroundColor: c.goldSoft }, excusedDay: { backgroundColor: c.brandSecondary, borderWidth: 1, borderStyle: 'dashed', borderColor: c.brandTertiary }, monthEvent: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: c.paperBorder },
  eventCard: { gap: 4, padding: 14 }, eventRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.divider }, eventIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: c.tile, borderWidth: 1, borderColor: c.tileBorder, alignItems: 'center', justifyContent: 'center' }, countdown: { alignItems: 'center', minWidth: 52, paddingVertical: 6, paddingHorizontal: 8, borderRadius: 12, backgroundColor: c.goldSoft },
  chart: { gap: 16 }, chartBars: { flexDirection: 'row', gap: 8, justifyContent: 'space-between' }, barColumn: { flex: 1, alignItems: 'center', gap: 8 }, barTrack: { height: 86, width: '65%', borderRadius: 8, overflow: 'hidden', backgroundColor: c.glass, justifyContent: 'flex-end' }, bar: { width: '100%', borderRadius: 8 },
  levelCard: { flexDirection: 'row', gap: 15, alignItems: 'center', padding: 16 },
}));
