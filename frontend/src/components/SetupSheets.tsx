import React, { useCallback, useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import Animated, { Easing, FadeInDown, LinearTransition, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useApp } from '@/src/AppContext';
import { makeStyles, useTheme } from '@/src/theme';
import { Art, Badge, Button, Icon, T, Tap, Toggle } from '@/src/components/ui';
import { useI18n } from '@/src/i18n';
import { blocker, brandFamily, getNativeAlarmTimingStatus, isNativeBlocker, openNativeExactAlarmSettings } from '@/src/blocker';
import { openSettings, requestNotifications } from '@/src/permissions';
import { effectiveTone, isProTone, playSfx, previewTone, setSfxEnabled, toneLabelKey, type NotifSound } from '@/src/sfx';
import { hasPro } from '@/src/pro';
import { DEFAULT_FOLLOWUP_MINUTES } from '@/src/components/PrayerNotifications';
import {
  METHOD_LABEL, METHOD_ORDER, recommendedMadhab, recommendedMethod, resolvePrayerCalc,
  type CalcChoice, type MadhabChoice,
} from '@/src/prayer-method';

// Same motion language as the other sheets: 300 ms ease-out entrances, 60 ms stagger.
const ENTER = (index: number) => FadeInDown.delay(60 + index * 60).duration(300).easing(Easing.out(Easing.cubic));
const LAYOUT = LinearTransition.duration(220).easing(Easing.out(Easing.cubic));

export function Choice({ testID, title, sub, selected, onPress, badge, index = 0 }: { testID: string; title: string; sub?: string; selected: boolean; onPress: () => void; badge?: string; index?: number }) {
  const s = useStyles(); const { colors } = useTheme();
  return <Animated.View entering={ENTER(index)} layout={LAYOUT}>
    <Tap testID={testID} onPress={onPress} style={[s.option, selected && { borderColor: colors.gold, backgroundColor: colors.actionSoft }]} accessibilityRole="radio" accessibilityState={{ selected }}>
      <View style={[s.radio, selected && { borderColor: colors.gold }]}>{selected && <View style={[s.radioDot, { backgroundColor: colors.gold }]} />}</View>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={s.titleRow}><T weight="800" size={14} style={{ flexShrink: 1 }}>{title}</T>{badge ? <Badge text={badge} /> : null}</View>
        {sub ? <T size={11} muted style={{ lineHeight: 16 }}>{sub}</T> : null}
      </View>
    </Tap>
  </Animated.View>;
}

export function PrayerCalcSheet() {
  const { settings, updateSettings, setModal, notify } = useApp(); const s = useStyles(); const { colors } = useTheme(); const { t } = useI18n();
  const [method, setMethod] = useState<CalcChoice>((settings?.calc_method as CalcChoice) || 'auto');
  const [madhab, setMadhab] = useState<MadhabChoice>((settings?.asr_madhab as MadhabChoice) || 'auto');
  const [showAll, setShowAll] = useState(method !== 'auto');
  const [saving, setSaving] = useState(false);
  const zone = settings?.timezone;
  const recMethod = recommendedMethod(zone); const recMadhab = recommendedMadhab(zone);
  const resolved = resolvePrayerCalc({ calc_method: method, asr_madhab: madhab, timezone: zone });
  const madhabName = (key: 'standard' | 'hanafi') => t(key === 'hanafi' ? 'calc.hanafi' : 'calc.standard');
  const list = showAll ? METHOD_ORDER : METHOD_ORDER.filter(key => key === recMethod || key === method).slice(0, 2);
  const save = async () => {
    setSaving(true);
    const ok = await updateSettings({ calc_method: method, asr_madhab: madhab });
    setSaving(false);
    if (ok) { notify(t('calc.saved')); setModal(null); }
  };
  return <View style={s.body}>
    <Animated.View entering={ENTER(0)} style={s.hero}>
      <Art name="sparkles" size={28} />
      <View style={{ flex: 1, gap: 2 }}>
        <T size={11} weight="800" color={colors.brandDeep}>{t('calc.forLocation', { city: settings?.city || '—' }).toUpperCase()}</T>
        <T testID="calc-resolved" weight="800" size={15}>{METHOD_LABEL[resolved.method]}</T>
        <T size={12} muted>{t('calc.madhabTitle')}: {madhabName(resolved.madhab)}</T>
      </View>
    </Animated.View>
    <Animated.View entering={ENTER(1)}><T size={13} muted style={{ lineHeight: 20 }}>{t('calc.intro')}</T></Animated.View>

    <T weight="800" size={15}>{t('calc.madhabTitle')}</T>
    <View style={{ gap: 8 }}>
      <Choice index={2} testID="calc-madhab-auto" title={t('calc.auto')} sub={`${t('calc.recommended')}: ${madhabName(recMadhab)}`} badge={t('calc.recommended')} selected={madhab === 'auto'} onPress={() => setMadhab('auto')} />
      <Choice index={3} testID="calc-madhab-standard" title={t('calc.standard')} sub={t('calc.standardSub')} selected={madhab === 'standard'} onPress={() => setMadhab('standard')} />
      <Choice index={4} testID="calc-madhab-hanafi" title={t('calc.hanafi')} sub={t('calc.hanafiSub')} selected={madhab === 'hanafi'} onPress={() => setMadhab('hanafi')} />
    </View>

    <View style={{ gap: 2 }}><T weight="800" size={15}>{t('calc.methodTitle')}</T><T size={11} muted>{t('calc.methodSub')}</T></View>
    <View style={{ gap: 8 }}>
      <Choice index={5} testID="calc-method-auto" title={t('calc.auto')} sub={`${t('calc.recommended')}: ${METHOD_LABEL[recMethod]}`} badge={t('calc.recommended')} selected={method === 'auto'} onPress={() => setMethod('auto')} />
      {list.map((key, i) => <Choice key={key} index={6 + Math.min(i, 4)} testID={`calc-method-${key}`} title={METHOD_LABEL[key]} selected={method === key} onPress={() => setMethod(key)} />)}
      {!showAll && <Tap testID="calc-show-all" onPress={() => setShowAll(true)} style={s.more}><T size={12} weight="800" color={colors.brandDeep}>{t('calc.showAll')}</T><Icon name="chevron-down" size={16} color={colors.brandDeep} /></Tap>}
    </View>

    <Tap testID="calc-open-offsets" onPress={() => setModal({ type: 'prayer-offsets', title: t('offset.title') })} style={s.tip}>
      <Art name="time-outline" size={25} /><T size={12} style={{ flex: 1 }}>{t('calc.tip')}</T><Icon name="chevron-forward" size={16} color={colors.muted} />
    </Tap>
    <Button testID="calc-save-button" title={t('common.save')} icon="checkmark" loading={saving} onPress={save} />
  </View>;
}

const ALL_PRAYERS = ['Subuh', 'Zuhur', 'Asar', 'Magrib', 'Isya'] as const;
// Free tones, then the Pro tones (gold badge; anyone can preview), then the phone options.
const SOUNDS: NotifSound[] = ['soft', 'chime', 'dawn', 'embun', 'senandung', 'teduh', 'system', 'silent'];

function Chips<T extends string | number>({ testID, values, value, label, onChange }: { testID: string; values: T[]; value: T; label: (v: T) => string; onChange: (v: T) => void }) {
  const s = useStyles(); const { colors } = useTheme();
  return <View style={s.chips}>{values.map(v => {
    const on = v === value;
    return <Tap key={String(v)} testID={`${testID}-${v}`} onPress={() => { playSfx('tap'); onChange(v); }} style={[s.chip, on && s.chipOn]} accessibilityRole="radio" accessibilityState={{ selected: on }}>
      <T size={12} weight="800" color={on ? colors.goldInk : colors.onSurface}>{label(v)}</T>
    </Tap>;
  })}</View>;
}

export function NotificationPrefsSheet() {
  const { settings, updateSettings, setModal, notify, notificationPermission, go } = useApp(); const s = useStyles(); const { colors } = useTheme(); const { t, prayer } = useI18n();
  const pro = hasPro(settings);
  const [prayers, setPrayers] = useState<string[]>(Array.isArray(settings?.notif_prayers) ? settings.notif_prayers : [...ALL_PRAYERS]);
  const [before, setBefore] = useState<number>(Number(settings?.notif_before ?? 5));
  const [followup, setFollowup] = useState<number>(Number(settings?.notif_followup ?? DEFAULT_FOLLOWUP_MINUTES));
  const [recap, setRecap] = useState<boolean>(settings?.notif_recap !== false);
  // A Pro tone kept after Pro ended shows (and saves) as the tone that really plays.
  const [sound, setSound] = useState<NotifSound>(effectiveTone((settings?.notif_sound as NotifSound) || 'soft', pro));
  const [uiSounds, setUiSounds] = useState<boolean>(settings?.ui_sounds !== false);
  const [saving, setSaving] = useState(false);
  const togglePrayer = (name: string) => { playSfx('tap'); setPrayers(list => list.includes(name) ? list.filter(p => p !== name) : ALL_PRAYERS.filter(p => p === name || list.includes(p))); };
  const save = async () => {
    setSaving(true);
    const ok = await updateSettings({ notif_prayers: prayers, notif_before: before, notif_followup: followup, notif_recap: recap, notif_sound: effectiveTone(sound, pro), ui_sounds: uiSounds });
    setSaving(false);
    if (ok) { notify(t('notifp.saved')); setModal(null); }
  };
  const minutes = (n: number) => n ? t('notifp.minutes', { n }) : t('notifp.off');
  return <View style={s.body}>
    <Animated.View entering={ENTER(0)}><T size={13} muted style={{ lineHeight: 20 }}>{t('notifp.intro')}</T></Animated.View>
    {notificationPermission !== 'granted' && <Animated.View entering={ENTER(1)} style={s.tip}><Art name="notifications-off-outline" size={25} /><T size={12} style={{ flex: 1 }}>{t('notifp.needPermission')}</T></Animated.View>}

    <Animated.View entering={ENTER(1)} style={{ gap: 8 }}>
      <T weight="800" size={15}>{t('notifp.prayers')}</T>
      <View style={s.chips}>{ALL_PRAYERS.map(name => {
        const on = prayers.includes(name);
        return <Tap key={name} testID={`notifp-prayer-${name}`} onPress={() => togglePrayer(name)} style={[s.chip, on && s.chipOn]} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
          {on && <Icon name="checkmark" size={14} color={colors.goldInk} />}<T size={12} weight="800" color={on ? colors.goldInk : colors.onSurface}>{prayer(name)}</T>
        </Tap>;
      })}</View>
    </Animated.View>

    <Animated.View entering={ENTER(2)} style={{ gap: 8 }}>
      <View><T weight="800" size={15}>{t('notifp.before')}</T><T size={11} muted>{t('notifp.beforeSub')}</T></View>
      <Chips testID="notifp-before" values={[0, 5, 10, 15, 20, 30]} value={before} label={minutes} onChange={setBefore} />
    </Animated.View>

    <Animated.View entering={ENTER(3)} style={{ gap: 8 }}>
      <View><T weight="800" size={15}>{t('notifp.followup')}</T><T size={11} muted>{t('notifp.followupSub')}</T></View>
      <Chips testID="notifp-followup" values={[0, 15, 30, 60]} value={followup} label={minutes} onChange={setFollowup} />
    </Animated.View>

    <Animated.View entering={ENTER(3)} style={s.switchRow}>
      <View style={{ flex: 1 }}><T weight="800" size={14}>{t('ui9.recapPref.title')}</T><T size={11} muted>{t('ui9.recapPref.sub')}</T></View>
      <Toggle testID="notifp-recap" value={recap} onValueChange={setRecap} />
    </Animated.View>

    <Animated.View entering={ENTER(4)} style={{ gap: 8 }}>
      <T weight="800" size={15}>{t('notifp.sound')}</T>
      {SOUNDS.map((key, i) => {
        const proTone = isProTone(key); const locked = proTone && !pro; const label = t(toneLabelKey(key));
        // Selecting a Pro tone without Pro opens the paywall; the play button previews for everyone.
        const choose = () => { if (locked) { setModal(null); go('pro'); return; } setSound(key); previewTone(key); };
        return <View key={key} style={s.soundRow}>
          <View style={{ flex: 1 }}>
            <Choice index={5 + i} testID={`notifp-sound-${key}`} title={label} selected={sound === key} onPress={choose} />
            {proTone && <Animated.View entering={ENTER(5 + i)} style={s.proTag}><Badge gold icon={locked ? 'lock-closed' : undefined} text={t('ui5.proBadge')} /></Animated.View>}
          </View>
          {key !== 'system' && key !== 'silent' && <Tap testID={`notifp-preview-${key}`} onPress={() => previewTone(key)} style={s.play} accessibilityLabel={label}><Icon name="play" size={16} color={colors.onActionSoft} /></Tap>}
        </View>;
      })}
      {isNativeBlocker && <T size={11} muted>{t('notifp.androidNote')}</T>}
    </Animated.View>

    <View style={s.switchRow}>
      <View style={{ flex: 1 }}><T weight="800" size={14}>{t('notifp.uiSounds')}</T><T size={11} muted>{t('notifp.uiSoundsSub')}</T></View>
      <Toggle testID="notifp-ui-sounds" value={uiSounds} onValueChange={value => { setUiSounds(value); setSfxEnabled(value); if (value) playSfx('success'); }} />
    </View>
    <Button testID="notifp-save-button" title={t('common.save')} icon="checkmark" loading={saving} onPress={save} />
  </View>;
}

type Health = { service: boolean; serviceStale: boolean; notif: boolean; exact: boolean; exactSupported: boolean; battery: boolean; manufacturer: string };
const BRANDS = ['xiaomi', 'oppo', 'vivo', 'samsung', 'huawei', 'transsion', 'other'] as const;
const BRAND_LABEL: Record<(typeof BRANDS)[number], string> = { xiaomi: 'Xiaomi · Redmi · POCO', oppo: 'OPPO · realme · OnePlus', vivo: 'vivo · iQOO', samsung: 'Samsung', huawei: 'Huawei · Honor', transsion: 'Infinix · Tecno · itel', other: 'Android' };

/** Live checks of everything that silently breaks blockers on budget Android phones. */
export function useBlockerHealth() {
  const { notificationPermission, refreshNotificationPermission } = useApp();
  const [health, setHealth] = useState<Health | null>(null);
  const refresh = useCallback(async () => {
    await refreshNotificationPermission?.();
    if (!isNativeBlocker) { setHealth(null); return; }
    const status = await blocker.getStatus().catch(() => null);
    const timing = await getNativeAlarmTimingStatus().catch(() => null);
    setHealth({
      service: !!status?.serviceEnabled && status?.serviceRunning !== false,
      serviceStale: !!status?.serviceEnabled && status?.serviceRunning === false,
      notif: true, exact: !timing?.supported || !!timing?.exactGranted, exactSupported: !!timing?.supported,
      battery: status?.batteryUnrestricted !== false, manufacturer: status?.manufacturer || '',
    });
  }, [refreshNotificationPermission]);
  useEffect(() => {
    void Promise.resolve().then(refresh);
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    return () => sub.remove();
  }, [refresh]);
  const merged = health ? { ...health, notif: notificationPermission === 'granted' } : null;
  const checks = merged ? [merged.service, merged.notif, merged.exact, merged.battery] : [];
  return { health: merged, refresh, ready: checks.filter(Boolean).length, total: checks.length };
}

function HealthRow({ index, ok, title, sub, onFix, testID }: { index: number; ok: boolean; title: string; sub: string; onFix: () => void; testID: string }) {
  const s = useStyles(); const { colors } = useTheme(); const { t } = useI18n();
  return <Animated.View entering={ENTER(index)} layout={LAYOUT} style={s.healthRow}>
    <View style={[s.healthDot, { backgroundColor: ok ? 'rgba(21,128,61,0.14)' : 'rgba(220,38,38,0.12)' }]}><Icon name={ok ? 'checkmark' : 'alert'} size={16} color={ok ? colors.success : colors.error} /></View>
    <View style={{ flex: 1 }}><T weight="800" size={14}>{title}</T><T size={11} muted style={{ lineHeight: 16 }}>{sub}</T></View>
    {ok ? <T size={11} weight="800" color={colors.success}>{t('health.ok')}</T>
      : <Tap testID={testID} onPress={onFix} style={s.fixButton}><T size={12} weight="800" color={colors.onAction}>{t('health.fix')}</T></Tap>}
  </Animated.View>;
}

export function BlockerHealthSheet() {
  const s = useStyles(); const { colors } = useTheme(); const { t } = useI18n();
  const { health, refresh, ready, total } = useBlockerHealth();
  const [brandPick, setBrand] = useState<(typeof BRANDS)[number] | null>(null);
  const brand = brandPick ?? (health?.manufacturer ? brandFamily(health.manufacturer) : 'other');
  const ratio = total ? ready / total : 0;
  const fill = useSharedValue(0);
  useEffect(() => { fill.value = withTiming(ratio, { duration: 650, easing: Easing.out(Easing.cubic) }); }, [ratio, fill]);
  const barStyle = useAnimatedStyle(() => ({ width: `${Math.round(fill.value * 100)}%` }));
  return <View style={s.body}>
    <Animated.View entering={ENTER(0)}><T size={13} muted style={{ lineHeight: 20 }}>{t('health.intro')}</T></Animated.View>
    {health ? <>
      <Animated.View entering={ENTER(1)} style={s.scoreCard}>
        <View style={s.scoreHead}><T testID="health-score" weight="800" size={18}>{t('health.score', { n: ready, total })}</T>
          <Tap testID="health-recheck" onPress={() => void refresh()} style={s.recheck}><Icon name="refresh" size={14} color={colors.brandDeep} /><T size={11} weight="800" color={colors.brandDeep}>{t('health.recheck')}</T></Tap></View>
        <View style={s.track}><Animated.View style={[s.trackFill, { backgroundColor: ready === total ? colors.success : colors.gold }, barStyle]} /></View>
        {ready === total && <T size={12} color={colors.success} weight="700">{t('health.allGood')}</T>}
      </Animated.View>
      <HealthRow index={2} testID="health-fix-service" ok={health.service} title={t('health.service')} sub={health.serviceStale ? t('health.serviceStale') : t('health.serviceSub')} onFix={() => void blocker.openAccessibilitySettings()} />
      <HealthRow index={3} testID="health-fix-notif" ok={health.notif} title={t('health.notif')} sub={t('health.notifSub')} onFix={async () => { const r: any = await requestNotifications().catch(() => null); if (!r?.granted) openSettings(); void refresh(); }} />
      {health.exactSupported && <HealthRow index={4} testID="health-fix-exact" ok={health.exact} title={t('health.exact')} sub={t('health.exactSub')} onFix={() => void openNativeExactAlarmSettings()} />}
      <HealthRow index={5} testID="health-fix-battery" ok={health.battery} title={t('health.battery')} sub={t('health.batterySub')} onFix={() => { if (!blocker.openBatterySettings()) openSettings(); }} />
    </> : <Animated.View entering={ENTER(1)} style={s.tip}><Art name="phone-portrait-outline" size={25} /><T size={12} style={{ flex: 1 }}>{t('health.webNote')}</T></Animated.View>}

    <Animated.View entering={ENTER(6)} style={{ gap: 8 }}>
      <T weight="800" size={15}>{t('health.brandTitle', { brand: BRAND_LABEL[brand] })}</T>
      <View style={s.chips}>{BRANDS.map(key => <Tap key={key} testID={`health-brand-${key}`} onPress={() => setBrand(key)} style={[s.chip, brand === key && s.chipOn]}><T size={11} weight="800" color={brand === key ? colors.goldInk : colors.onSurface}>{BRAND_LABEL[key]}</T></Tap>)}</View>
      <View style={s.guide}><T testID="health-guide" size={13} style={{ lineHeight: 22 }}>{t(`guide.${brand}` as any)}</T></View>
    </Animated.View>

    {/* No shortcut settings: the pause screen offers a 5-minute pause, 3 times a day, and nothing else. */}
    <Animated.View entering={ENTER(7)} style={s.tip} testID="health-pause-note"><Art name="timer" size={25} /><T size={12} style={{ flex: 1 }}>{t('health.pauseNote')}</T></Animated.View>
  </View>;
}

const useStyles = makeStyles(c => ({
  body: { gap: 14 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 20, backgroundColor: c.brandSecondary },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 18, backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.border },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: c.borderStrong, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 40, paddingHorizontal: 14, borderRadius: 14, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  chipOn: { backgroundColor: c.gold, borderColor: c.gold },
  soundRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  play: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: c.actionSoft },
  proTag: { position: 'absolute', top: 0, bottom: 0, end: 14, justifyContent: 'center', pointerEvents: 'none' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  subuhCard: { gap: 12, padding: 14, borderRadius: 22, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  subuhIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.tile, borderWidth: 1, borderColor: c.tileBorder },
  proPill: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32, paddingHorizontal: 10, borderRadius: 12, backgroundColor: c.gold },
  healthRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 18, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  healthDot: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  fixButton: { minHeight: 36, paddingHorizontal: 14, borderRadius: 12, justifyContent: 'center', backgroundColor: c.action },
  scoreCard: { gap: 10, padding: 14, borderRadius: 20, backgroundColor: c.brandSecondary },
  scoreHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  recheck: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36, paddingHorizontal: 8 },
  track: { height: 8, borderRadius: 4, backgroundColor: c.glass, overflow: 'hidden' },
  trackFill: { height: 8, borderRadius: 4 },
  guide: { padding: 14, borderRadius: 16, backgroundColor: c.glass, borderWidth: 1, borderColor: c.border },
  tip: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 16, backgroundColor: c.glass, borderWidth: 1, borderColor: c.border },
}));

/** Subuh Mode (Pro): follows each day's Subuh time, wakes with dhikr, then opens the Subuh check-in. */
export function SubuhModeCard({ pro }: { pro: boolean }) {
  const { settings, updateSettings, notify, go, blockerSchedule, day } = useApp(); const s = useStyles(); const { colors } = useTheme(); const { t } = useI18n();
  const on = !!settings?.subuh_mode;
  const offset = [0, 10, 20, 30].includes(Number(settings?.subuh_offset)) ? Number(settings.subuh_offset) : 10;
  const next = (blockerSchedule || []).filter((entry: any) => entry.prayer === 'Subuh' && entry.date >= day).sort((a: any, b: any) => a.date.localeCompare(b.date))[0];
  const save = async (patch: Record<string, unknown>, message?: string) => { playSfx('tap'); if (await updateSettings(patch) && message) notify(message); };
  return <Animated.View entering={ENTER(0)} layout={LAYOUT} style={s.subuhCard} testID="subuh-mode-card">
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={s.subuhIcon}><Art name="Subuh" size={28} /></View>
      <View style={{ flex: 1 }}><T weight="800" size={15}>{t('subuh.title')}</T><T size={11} muted style={{ lineHeight: 16 }}>{t('subuh.sub')}</T></View>
      {pro ? <Toggle testID="subuh-mode-switch" value={on} onValueChange={value => void save({ subuh_mode: value }, value ? t('subuh.on') : t('subuh.off'))} />
        : <Tap testID="subuh-mode-pro" onPress={() => go('pro')} style={s.proPill}><Icon name="lock-closed" size={12} color={colors.goldInk} /><T size={11} weight="800" color={colors.goldInk}>Pro</T></Tap>}
    </View>
    {pro && on && <Animated.View entering={ENTER(1)} style={{ gap: 8 }}>
      <T size={12} weight="700">{t('subuh.offset')}</T>
      <Chips testID="subuh-offset" values={[0, 10, 20, 30]} value={offset} label={n => n === 0 ? t('subuh.atAdhan') : t('subuh.after', { n })} onChange={value => void save({ subuh_offset: value })} />
      {next && <T testID="subuh-next" size={11} muted>{t('subuh.next', { time: next.time, offset })}</T>}
    </Animated.View>}
  </Animated.View>;
}
