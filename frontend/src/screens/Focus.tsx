import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Image, ImageBackground, Platform, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useApp } from '@/src/AppContext';
import { useMinuteNow, useMinuteValue } from '@/src/clock';
import { hasPro } from '@/src/pro';
import { makeStyles, useTheme } from '@/src/theme';
import { ICON3D, IMG } from '@/src/assets';
import { Badge, Button, Card, Icon, IconBox, Page, T, Tap } from '@/src/components/ui';
import { PrayerSkyTile } from '@/src/components/PrayerCheckinCard';
import { BlockerSkeleton } from '@/src/components/BlockerSkeleton';
import { APP_CATEGORIES } from '@/src/components/FormSheets';
import { showTime, soonest, untilText } from '@/src/alarms';
import { useI18n } from '@/src/i18n';
import { useBlockerHealth } from '@/src/components/SetupSheets';
import { blocker, blockerReadiness, isNativeBlocker, isSystemBlockerIncluded, nextBlockerEntry, packageCandidates } from '@/src/blocker';
import { blockerAppTileWidth, toggleBlockerAppSelection } from '@/src/blocker-apps';
import { ReelsCard, TimeLimitCard } from '@/src/components/ReelsCard';
import { AppIcon, useInstalledApps } from '@/src/components/InstalledAppPicker';
import { Staged } from '@/src/warm-stage';

export const APPS: { name: string; icon: string; color: string }[] = [
  { name: 'Instagram', icon: 'logo-instagram', color: 'instagram' }, { name: 'TikTok', icon: 'logo-tiktok', color: 'tiktok' }, { name: 'YouTube', icon: 'logo-youtube', color: 'youtube' },
  { name: 'X', icon: 'logo-twitter', color: 'x' }, { name: 'Facebook', icon: 'logo-facebook', color: 'facebook' }, { name: 'Chrome', icon: 'logo-chrome', color: 'chrome' }, { name: 'Game', icon: 'game-controller', color: 'game' },
];

const CATEGORY_KEYS: Record<string, 'ui2.cat.Sosmed' | 'ui2.cat.Game' | 'ui2.cat.Video' | 'ui2.cat.Belanja' | 'ui2.cat.Lainnya'> = { Sosmed: 'ui2.cat.Sosmed', Game: 'ui2.cat.Game', Video: 'ui2.cat.Video', Belanja: 'ui2.cat.Belanja', Lainnya: 'ui2.cat.Lainnya' };

/** Smooth, theme-aligned on/off toggle for the App Blocker (sits on the dark hero photo). */
function BlockerToggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  const s = useStyles(); const { colors } = useTheme(); const { t } = useI18n();
  const p = useSharedValue(value ? 1 : 0);
  useEffect(() => { p.value = withTiming(value ? 1 : 0, { duration: 240 }); }, [value, p]);
  const track = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(p.value, [0, 1], ['rgba(255,255,255,0.22)', colors.action]) }));
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: p.value * 26 }] }));
  return <Tap testID="blocker-enabled-toggle" haptic={false} onPress={() => onChange(!value)} style={s.togglePill} accessibilityRole="switch" accessibilityState={{ checked: value }}>
    <T size={11} weight="800" color={colors.heroInk} style={{ letterSpacing: 1 }}>{value ? t('ui2.focus.on') : t('ui2.focus.off')}</T>
    <Animated.View testID="blocker-enabled-switch" style={[s.toggleTrack, track]}><Animated.View style={[s.toggleKnob, knob]} /></Animated.View>
  </Tap>;
}
function FocusHead({ icon, title, sub, gold, colors }: { icon: string; title: string; sub?: string; gold?: boolean; colors: any }) {
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}><IconBox name={icon} size={40} icon={19} bg={gold ? colors.goldSoft : undefined} color={gold ? colors.goldText : undefined} /><View style={{ flex: 1 }}><T weight="700" size={15}>{title}</T>{sub && <T size={11} muted>{sub}</T>}</View></View>;
}
export function Focus() {
  const { settings, updateSettings, setModal, go, alarms, notify, progress, day, blockerSchedule, blockerScheduleLoading, blockerScheduleLoaded } = useApp(); const s = useStyles(); const { colors } = useTheme(); const { t, prayer } = useI18n();
  const [accessibilityEnabled, setAccessibilityEnabled] = useState(false);
  const [blockerSupported, setBlockerSupported] = useState(false);
  const [nativeConfigured, setNativeConfigured] = useState(false);
  // The phone's apps (cached list with each app's own icon), read once per visit instead of on every resume.
  const { apps: installedApps } = useInstalledApps();
  const installedPackages = installedApps ? new Set(installedApps.map(app => app.packageName)) : null;
  const installedAppsChecked = !isNativeBlocker || !!installedApps;
  const iconOf = (packages: string[]) => installedApps?.find(app => packages.includes(app.packageName))?.icon;
  const [appGridWidth, setAppGridWidth] = useState(0);
  const measuredTileWidth = blockerAppTileWidth(appGridWidth);
  const appTileStyle = measuredTileWidth ? { width: measuredTileWidth } : undefined;
  const refreshAccessibility = useCallback(async () => { if (!isNativeBlocker || !isSystemBlockerIncluded) { setBlockerSupported(false); setAccessibilityEnabled(false); setNativeConfigured(false); return; } const status = await blocker.getStatus().catch(() => ({ supported: false, enabled: false, serviceEnabled: false })); setBlockerSupported(status.supported); setAccessibilityEnabled(status.serviceEnabled); setNativeConfigured(status.enabled); if (settings.blocker_enabled && !status.serviceEnabled) void updateSettings({ blocker_enabled: false }); }, [settings.blocker_enabled, updateSettings]);
  useEffect(() => { const timer = setTimeout(() => { void refreshAccessibility(); }, 0); const sub = AppState.addEventListener('change', state => { if (state === 'active') void refreshAccessibility(); }); return () => { clearTimeout(timer); sub.remove(); }; }, [refreshAccessibility]);
  useEffect(() => {
    if (!isNativeBlocker) return;
    const timer = setTimeout(() => { void refreshAccessibility(); }, 350);
    return () => clearTimeout(timer);
  }, [blockerScheduleLoaded, blockerSchedule.length, refreshAccessibility, settings?.blocker_enabled]);
  const pro = hasPro(settings);
  const activeAlarms = pro ? (alarms.data || []).filter((a: any) => a.enabled).length : 0;
  const completedCheckins = Object.entries(progress?.data?.calendar || {}).flatMap(([date, names]) => (Array.isArray(names) ? names : []).map(name => `${date}:${String(name)}`));
  if (day && Array.isArray(progress?.data?.today)) completedCheckins.push(...progress.data.today.map((name: string) => `${day}:${name}`));
  const readiness = blockerReadiness(settings, blockerSchedule || []);
  // The minute only re-renders this screen when the next blocked prayer changes (it re-rendered whole every minute).
  const nextBlockerId = useMinuteValue(now => nextBlockerEntry(settings, blockerSchedule || [], now, completedCheckins)?.id ?? null);
  const nextBlocker = nextBlockerId === null ? null : (blockerSchedule || []).find((entry: any) => entry.id === nextBlockerId) ?? null;
  const nativeReady = isSystemBlockerIncluded && blockerScheduleLoaded && !blockerScheduleLoading && blockerSupported && accessibilityEnabled && readiness.ready;
  const on = isNativeBlocker ? isSystemBlockerIncluded && !!settings.blocker_enabled && nativeConfigured && nativeReady : !!settings.blocker_enabled;
  const blockerStatus = !isNativeBlocker ? t('focus.demo') : !isSystemBlockerIncluded ? t('ui2.focus.st.notIncluded') : on ? t('ui2.focus.st.active') : !blockerSupported || !accessibilityEnabled ? t('ui2.focus.st.permission') : !blockerScheduleLoaded || blockerScheduleLoading ? t('ui2.focus.st.preparing') : !readiness.ready ? t('ui2.focus.st.notReady') : t('ui2.focus.st.ready');
  const togglePrayer = (name: string) => updateSettings({ blocked_prayers: settings.blocked_prayers.includes(name) ? settings.blocked_prayers.filter((p: string) => p !== name) : [...settings.blocked_prayers, name] });
  const toggleApp = (name: string) => {
    if (name === 'Game' && isNativeBlocker) { setModal({ type: 'add-app', title: t('ui2.focus.pickInstalled'), category: 'Game' }); return; }
    return updateSettings(toggleBlockerAppSelection(settings, name));
  };
  const removeApp = (name: string) => {
    const app = (settings.custom_apps || []).find((item: any) => item.name === name);
    const currentPackages = Array.isArray(settings.blocked_packages) ? settings.blocked_packages : [];
    return updateSettings({ custom_apps: (settings.custom_apps || []).filter((a: any) => a.name !== name), blocked_apps: settings.blocked_apps.filter((p: string) => p !== name), blocked_packages: app?.package ? currentPackages.filter((pkg: string) => pkg !== app.package) : currentPackages });
  };
  const customApps: any[] = settings.custom_apps || [];
  const appIsInstalled = (name: string) => !isNativeBlocker || name === 'Game' || !installedAppsChecked || !installedPackages || packageCandidates(name).some(pkg => installedPackages.has(pkg));
  const appInstallStatus = (name: string) => {
    if (!isNativeBlocker) return null;
    if (name === 'Game') return t('ui2.focus.app.pickGame');
    if (!installedAppsChecked) return t('ui2.focus.app.checking');
    if (!installedPackages) return t('ui2.focus.app.cannotCheck');
    return appIsInstalled(name) ? t('ui2.focus.app.installed') : t('ui2.focus.app.notInstalled');
  };
  const toggleBlocker = async (value: boolean) => {
    if (!value) { await updateSettings({ blocker_enabled: false }); return; }
    if (!isNativeBlocker) { await updateSettings({ blocker_enabled: true }); return; }
    if (!isSystemBlockerIncluded) { setModal({ type: 'info', title: t('ui2.focus.noSysTitle'), message: t('ui2.focus.noSysMsg') }); return; }
    const status = await blocker.getStatus().catch(() => ({ supported: false, enabled: false, serviceEnabled: false }));
    if (!status.supported) { setModal({ type: 'info', title: t('ui2.focus.sysTitle'), message: t('ui2.focus.sysMsg') }); return; }
    if (!status.serviceEnabled) { setModal({ type: 'blocker-permission', title: t('ui2.focus.permTitle') }); return; }
    if (!readiness.blockedPrayerCount) { notify(t('ui2.focus.pickPrayerNotify')); return; }
    if (blockerScheduleLoading || !blockerScheduleLoaded || !readiness.scheduleCount) { notify(t('ui2.focus.scheduleNotReady')); return; }
    // Straight to the apps to pause (the usual distractions already ticked); saving there switches the blocker on.
    setModal({ type: 'add-app', enable: true, title: t('ui9.pick.titleBlocker') });
  };
  if (blockerScheduleLoading && !blockerScheduleLoaded && blockerSchedule.length === 0) return <Page title={t('focus.title')} subtitle={t('focus.subtitle')}><BlockerSkeleton /></Page>;
  return <Page title={t('focus.title')} subtitle={t('focus.subtitle')}>
    <LinearGradient colors={['#0B2B4C', '#0F3D68', '#16568A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.hero}>
      <View style={s.heroGlow} />
      <View style={s.heroTop}>
        <View style={s.shieldWrap}><View style={[s.shieldHalo, on && s.shieldHaloOn]} /><Image source={ICON3D.shield} style={[s.shield, !on && { opacity: 0.8 }]} /></View>
        <View style={{ flex: 1, gap: 3 }}>
          <T size={20} weight="800" color={colors.heroInk} style={{ letterSpacing: -0.5 }}>{t('focus.blocking')}</T>
          <T size={11} color={colors.heroMuted} numberOfLines={2}>{!isSystemBlockerIncluded && isNativeBlocker ? t('ui2.focus.heroSideload') : on ? t('focus.onSub', { n: settings.reminder_minutes }) : t('focus.offSub')}</T>
        </View>
        <BlockerToggle value={on} onChange={toggleBlocker} />
      </View>
      <View style={s.badgeRow}><Badge text={blockerStatus} icon={on ? 'shield-checkmark' : isNativeBlocker ? 'phone-portrait-outline' : 'sparkles-outline'} light gold={on} /></View>
        <View style={s.nextBlockerRow} testID="next-blocker-indicator"><View style={s.nextBlockerIcon}><Icon name={on ? 'shield-checkmark' : 'time-outline'} size={16} color={colors.gold} /></View><View style={{ flex: 1 }}><T size={9} weight="800" color={colors.heroMuted} style={{ letterSpacing: 0.8 }}>{!isSystemBlockerIncluded && isNativeBlocker ? t('ui2.focus.buildStatus') : on ? t('ui2.focus.blockingActive') : nextBlocker ? t('ui2.focus.nextBlock') : t('ui2.focus.blockSchedule')}</T><T size={12} weight="700" color={colors.heroInk}>{!isSystemBlockerIncluded && isNativeBlocker ? t('ui2.focus.sysUnavailableApk') : nextBlocker ? `${prayer(nextBlocker.prayer)} · ${nextBlocker.time.replace(':', '.')}` : blockerScheduleLoading || !blockerScheduleLoaded ? t('ui2.focus.loading7') : t('ui2.focus.noSchedule')}</T></View>{isSystemBlockerIncluded && nextBlocker && <T size={10} color={colors.heroMuted}>{nextBlocker.date === day ? t('ui2.focus.today') : nextBlocker.date}</T>}</View>
        <View style={s.statRow}>
          {[{ v: String(settings.reminder_minutes), id: 'menit', label: t('ui2.focus.unitMinutes'), icon: 'hourglass-outline' }, { v: String(readiness.blockedPrayerCount), id: 'salat', label: t('ui2.focus.unitPrayers'), icon: 'time-outline' }, { v: String(isNativeBlocker ? readiness.blockedPackageCount : settings.blocked_apps.length), id: 'aplikasi', label: t('ui2.focus.unitApps'), icon: 'apps-outline' }].map(({ v, id, label, icon }) => <View key={id} style={s.stat} testID={`blocker-stat-${id}`}><Icon name={icon} size={13} color={colors.gold} /><T size={14} weight="800" color={colors.heroInk}>{v}</T><T size={10} color={colors.heroMuted}>{label}</T></View>)}
        </View>
    </LinearGradient>
    <HealthChip />
    <ReelsCard />
    <TimeLimitCard />
    <Card style={s.card}>
      <FocusHead colors={colors} icon="hourglass-outline" gold title={t('ui2.focus.remindTitle')} sub={t('ui2.focus.remindSub')} />
      <View style={s.segment}>{[5, 10, 15, 30].map(m => { const sel = settings.reminder_minutes === m; return <Tap key={m} testID={`reminder-minutes-${m}`} onPress={() => updateSettings({ reminder_minutes: m })} style={[s.segmentItem, sel && s.segmentOn]} accessibilityState={{ selected: sel }}>{sel && <View style={[s.segmentBg, { backgroundColor: colors.gold }]} />}<T size={18} weight="800" color={sel ? colors.goldInk : colors.onSurface}>{m}</T><T size={9} weight="600" color={sel ? colors.goldInk : colors.muted}>{t('ui2.focus.unitMinutes')}</T></Tap>; })}</View>
      <FocusHead colors={colors} icon="time-outline" title={t('ui2.focus.prayersTitle')} sub={t('ui2.focus.prayersSub', { n: settings.blocked_prayers.length })} />
      <View style={s.chipRow}>{['Subuh', 'Zuhur', 'Asar', 'Magrib', 'Isya'].map(name => { const sel = settings.blocked_prayers.includes(name); return <Tap testID={`blocker-prayer-${name.toLowerCase()}`} key={name} onPress={() => togglePrayer(name)} style={[s.prayerChip, sel && s.prayerOn]} accessibilityState={{ selected: sel }}><View style={[s.skyWrap, !sel && s.skyOff]}><PrayerSkyTile name={name} size={30} radius={10} /></View><T size={10} weight="700" color={sel ? colors.onSurface : colors.muted}>{prayer(name)}</T>{sel && <View style={s.check}><Icon name="checkmark" size={10} color={colors.onSuccess} /></View>}</Tap>; })}</View>
    </Card>
    <Card style={s.card}>
      <FocusHead colors={colors} icon="apps-outline" title={t('ui2.focus.appsTitle')} sub={settings.blocked_apps.length ? t('ui2.focus.appsSelected', { n: settings.blocked_apps.length }) : t('ui2.focus.appsHint')} />
      <View testID="blocked-app-grid" style={s.appGrid} onLayout={event => setAppGridWidth(event.nativeEvent.layout.width)}><Staged per={3}>{APPS.map(app => { const sel = settings.blocked_apps.includes(app.name); const status = appInstallStatus(app.name); const installed = appIsInstalled(app.name); const statusColor = app.name === 'Game' || !installedAppsChecked || !installedPackages ? colors.muted : installed ? colors.success : colors.error; return <Tap key={app.name} testID={`select-app-${app.name.toLowerCase()}`} onPress={() => { if (isNativeBlocker && !sel && installedAppsChecked && installedPackages && !installed) { notify(t('ui2.focus.notInstalledHere', { name: app.name })); return; } void toggleApp(app.name); }} style={[s.appTile, appTileStyle, sel && s.appOn]} accessibilityRole="checkbox" accessibilityState={{ checked: sel }}>
        {app.name === 'Game' ? <View style={[s.appIcon, s.gameIcon, !sel && s.appIconOff]}><Image source={ICON3D.game} style={{ width: 34, height: 34 }} /></View>
          : iconOf(packageCandidates(app.name)) ? <View style={!sel && s.appIconOff}><AppIcon uri={iconOf(packageCandidates(app.name))} size={40} /></View>
          : <View style={[s.appIcon, { backgroundColor: (colors as any)[app.color] }, !sel && s.appIconOff]}><Icon name={app.icon} size={21} color={colors.white} /></View>}<T size={10} weight="700" numberOfLines={1} adjustsFontSizeToFit color={sel ? colors.onSurface : colors.onSurfaceTertiary}>{app.name}</T>{status && <T testID={`app-status-${app.name.toLowerCase()}`} size={8} weight="700" numberOfLines={1} adjustsFontSizeToFit color={statusColor}>{status}</T>}
        <View style={[s.appCheck, sel ? { backgroundColor: colors.success } : { backgroundColor: colors.glassStrong }]}><Icon name={sel ? 'lock-closed' : 'add'} size={10} color={sel ? colors.onSuccess : colors.onSurface} /></View>
      </Tap>; })}
        <Tap testID="add-app-button" accessibilityLabel={t('ui2.focus.addAppLabel')} onPress={() => setModal({ type: 'add-app', title: t('ui9.pick.titleBlocker') })} style={[s.appTile, appTileStyle, s.appAdd]}><View style={[s.appIcon, { backgroundColor: colors.action }]}><Icon name="add" size={24} color={colors.onAction} /></View><T size={10} weight="700" color={colors.onActionSoft}>{t('ui2.focus.add')}</T></Tap>
      {customApps.map(app => { const sel = settings.blocked_apps.includes(app.name); const cat = APP_CATEGORIES.find(c => c.key === app.category) || APP_CATEGORIES[4]; const customInstalled = !isNativeBlocker || !installedAppsChecked || !installedPackages || (typeof app.package === 'string' && app.package.length > 0 && installedPackages.has(app.package)); const customStatus = isNativeBlocker ? (!app.package ? t('ui2.focus.app.noPackage') : !installedAppsChecked ? t('ui2.focus.app.checking') : !installedPackages ? t('ui2.focus.app.cannotCheck') : customInstalled ? t('ui2.focus.app.installed') : t('ui2.focus.app.notInstalled')) : null; const customStatusColor = !app.package || !installedAppsChecked || !installedPackages ? colors.muted : customInstalled ? colors.success : colors.error; return <Tap key={app.name} testID={`custom-app-${app.name.toLowerCase().replaceAll(' ', '-')}`} onPress={() => { if (isNativeBlocker && !sel && installedAppsChecked && installedPackages && !customInstalled) { notify(t('ui2.focus.customNotInstalled', { name: app.name })); return; } void toggleApp(app.name); }} style={[s.appTile, appTileStyle, sel && s.appOn]} accessibilityRole="checkbox" accessibilityState={{ checked: sel }}>
        {app.package && iconOf([app.package]) ? <AppIcon uri={iconOf([app.package])} size={40} /> : <View style={[s.appIcon, { backgroundColor: colors.brandSecondary }]}><Icon name={cat.icon} size={22} color={colors.onBrandSecondary} /></View>}<T size={10} weight="700" numberOfLines={1}>{app.name}</T><T size={8} muted>{CATEGORY_KEYS[app.category] ? t(CATEGORY_KEYS[app.category]) : app.category}</T>{customStatus && <T size={8} weight="700" color={customStatusColor}>{customStatus}</T>}
        <View style={[s.appCheck, sel ? { backgroundColor: colors.success } : { backgroundColor: colors.glassStrong }]}><Icon name={sel ? 'lock-closed' : 'add'} size={10} color={sel ? colors.onSuccess : colors.onSurface} /></View>
        <Tap testID={`custom-app-remove-${app.name.toLowerCase().replaceAll(' ', '-')}`} onPress={() => removeApp(app.name)} style={s.appRemove} accessibilityLabel={t('ui2.focus.removeApp', { name: app.name })}><Icon name="close" size={10} color={colors.muted} /></Tap>
      </Tap>; })}</Staged></View>
      <Button testID="blocker-demo-button" title={t('ui2.focus.demoBtn')} icon="play" onPress={() => setModal({ type: 'blocker', prayer: 'Magrib', nativeBlocker: isNativeBlocker && isSystemBlockerIncluded, preview: true })} />
      <T size={10} muted style={{ textAlign: 'center' }}>{Platform.OS === 'android' ? isSystemBlockerIncluded ? t('ui2.focus.footSystem') : t('ui2.focus.footSideload') : t('ui2.focus.footWeb')}</T>
    </Card>
    <View style={s.moreRow}>
      <Tap testID="focus-alarm-tile" style={s.moreTile} onPress={() => pro ? go('alarms') : go('pro')} accessibilityLabel={t('ui2.focus.alarmTitle')}>
        <View style={[s.moreArt, { backgroundColor: colors.goldSoft }]}><Image source={ICON3D.alarm} style={s.moreImg} /></View>
        <T size={13} weight="800" numberOfLines={2}>{t('ui2.focus.alarmTitle')}</T>
        <AlarmTileTime pro={pro} alarms={alarms.data} activeAlarms={activeAlarms} />
        {!pro && <View style={s.proTag}><T size={8} weight="800" color={colors.goldInk}>PRO</T></View>}
      </Tap>
      <Tap testID="focus-ambient-button" style={s.moreTile} onPress={() => setModal({ type: 'ambient' })} accessibilityLabel={t('ui2.focus.calmTitle')}>
        <View style={[s.moreArt, { backgroundColor: colors.brandSecondary }]}><Image source={ICON3D.calm} style={s.moreImg} /></View>
        <T size={13} weight="800" numberOfLines={2}>{t('ui2.focus.calmTitle')}</T>
        <T size={11} muted numberOfLines={2}>{t('ui2.focus.calmSub')}</T>
      </Tap>
    </View>
    {!pro && <Tap testID="focus-pro-button" style={s.proCard} onPress={() => go('pro')}><LinearGradient colors={[colors.goldSoft, colors.transparent]} style={s.shade} /><ImageBackground source={IMG.hajj} style={s.proArt} imageStyle={{ borderRadius: 20 }} /><View style={{ flex: 1, gap: 4 }}><Badge text={pro ? t('ui2.focus.proActive') : 'AZAM PRO'} gold icon="sparkles" /><T size={15} weight="700">{t('ui2.focus.proFeatures')}</T><T size={11} muted>{pro ? t('ui2.focus.proExplore') : t('pro.trialNote')}</T></View><Icon name="arrow-forward" color={colors.goldText} /></Tap>}
  </Page>;
}
/** The alarm tile's "05.00 · in 6 h 12 min": its own component, so the minute that moves it re-renders only this text. */
function AlarmTileTime({ pro, alarms, activeAlarms }: { pro: boolean; alarms: any[] | undefined; activeAlarms: number }) {
  const { t } = useI18n(); const now = useMinuteNow();
  const nextAlarm = soonest(alarms, now);
  return <T testID="alarm-time" size={11} muted numberOfLines={2}>{!pro ? t('alarm.proText') : nextAlarm ? `${showTime(nextAlarm.alarm.time)} · ${untilText(nextAlarm.at, now)}` : activeAlarms ? t('ui2.focus.alarmActive', { n: activeAlarms }) : t('ui2.focus.alarmSet')}</T>;
}

const useStyles = makeStyles(c => ({
  healthChip: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 20, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  healthIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.tile, borderWidth: 1, borderColor: c.tileBorder },
  healthAlert: { position: 'absolute', top: -4, end: -4, width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: c.error },
  hero: { borderRadius: 28, padding: 16, gap: 12, overflow: 'hidden' }, heroGlow: { position: 'absolute', top: -60, left: -40, width: 200, height: 200, borderRadius: 100, backgroundColor: 'rgba(120,190,255,0.16)' }, heroTop: { flexDirection: 'row', alignItems: 'center', gap: 12 }, shieldWrap: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center' }, shieldHalo: { position: 'absolute', width: 60, height: 60, borderRadius: 30, backgroundColor: 'rgba(255,255,255,0.10)' }, shieldHaloOn: { backgroundColor: 'rgba(255,205,80,0.22)' }, shield: { width: 58, height: 58 }, togglePill: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 14, paddingRight: 6, paddingVertical: 6, borderRadius: 24, backgroundColor: c.glassStrong, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)' }, toggleTrack: { width: 52, height: 30, borderRadius: 15, padding: 3, justifyContent: 'center' }, toggleKnob: { width: 24, height: 24, borderRadius: 12, backgroundColor: c.white, shadowColor: c.black, shadowOpacity: 0.2, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 3 }, shade: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 28 }, heroBody: { padding: 18, gap: 12 },
  nextBlockerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, paddingVertical: 9, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' }, nextBlockerIcon: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,205,80,0.14)' },
  statRow: { flexDirection: 'row', gap: 8 }, badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 }, stat: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.14)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)' },
  card: { gap: 16 }, cardPro: { borderColor: c.gold, backgroundColor: c.goldSoft }, row: { flexDirection: 'row', alignItems: 'center', gap: 12 }, chipRow: { flexDirection: 'row', gap: 8 },
  segment: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: 20, backgroundColor: c.glass, borderWidth: 1, borderColor: c.border }, segmentItem: { flex: 1, minHeight: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }, segmentOn: { shadowColor: c.actionDeep, shadowOpacity: 0.3, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 4 }, segmentBg: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  prayerChip: { flex: 1, minHeight: 66, borderRadius: 18, alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: c.glass, borderWidth: 1, borderColor: c.border }, prayerOn: { backgroundColor: c.actionSoft, borderColor: c.gold }, skyWrap: { width: 30, height: 30 }, skyOff: { opacity: 0.45 }, check: { position: 'absolute', top: 5, right: 5, width: 16, height: 16, borderRadius: 8, backgroundColor: c.success, alignItems: 'center', justifyContent: 'center' },
  appGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, appTile: { width: '22.5%', minHeight: 80, borderRadius: 20, alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: c.glass, borderWidth: 1, borderColor: c.border }, appOn: { borderColor: c.gold, backgroundColor: c.actionSoft }, appIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' }, appIconOff: { opacity: 0.45 }, gameIcon: { backgroundColor: c.tile, borderWidth: 1, borderColor: c.tileBorder }, appCheck: { position: 'absolute', top: 6, right: 6, width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' }, appRemove: { position: 'absolute', top: 6, left: 6, width: 18, height: 18, borderRadius: 9, backgroundColor: c.glassStrong, alignItems: 'center', justifyContent: 'center' }, appAdd: { borderStyle: 'dashed', borderColor: c.gold },
  alarmArt: { width: 72, height: 72, borderRadius: 22, backgroundColor: c.brandSecondary, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }, alarmRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, editPill: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 44, paddingHorizontal: 14, backgroundColor: c.actionSoft, borderRadius: 14 },
  moreRow: { flexDirection: 'row', gap: 10 }, moreTile: { flex: 1, padding: 14, gap: 6, borderRadius: 22, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  moreArt: { width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' }, moreImg: { width: 42, height: 42 },
  proTag: { position: 'absolute', top: 10, right: 10, paddingHorizontal: 6, height: 17, borderRadius: 9, justifyContent: 'center', backgroundColor: c.gold },
  proCard: { padding: 16, borderRadius: 24, borderWidth: 1, borderColor: c.goldSoft, backgroundColor: c.surface, flexDirection: 'row', alignItems: 'center', gap: 12, overflow: 'hidden' }, proArt: { width: 64, height: 64, borderRadius: 20 },
}));

/** One-glance reliability score; opens the health sheet (battery, accessibility, brand guide). */
function HealthChip() {
  const { setModal } = useApp(); const { colors } = useTheme(); const { t } = useI18n(); const s = useStyles();
  const { health, ready, total } = useBlockerHealth();
  const ok = !!health && ready === total;
  return <Tap testID="focus-health-button" onPress={() => setModal({ type: 'blocker-health', title: t('health.title') })} style={s.healthChip}>
    <View style={s.healthIcon}><Image source={ICON3D.health} style={{ width: 30, height: 30 }} />{health && !ok && <View style={s.healthAlert}><Icon name="alert" size={10} color={colors.onError} /></View>}</View>
    <View style={{ flex: 1 }}><T weight="800" size={14}>{t('health.title')}</T><T size={11} muted>{health ? t('health.row', { n: ready, total }) : t('health.webNote')}</T></View>
    <Icon name="chevron-forward" size={18} color={colors.muted} />
  </Tap>;
}
