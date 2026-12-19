import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Image, View } from 'react-native';
import { useApp } from '@/src/AppContext';
import { makeStyles, useTheme } from '@/src/theme';
import { Button, Card, T, Tap, Toggle } from '@/src/components/ui';
import { translate, useI18n } from '@/src/i18n';
import { hasPro } from '@/src/pro';
import { ICON3D } from '@/src/assets';
import { isNativeBlocker } from '@/src/blocker';
import { MINUTES, timeLimitMinutes, timeLimitMode, timeLimitPackageList } from '@/src/time-limit';
import { AppIcon, useInstalledApps } from '@/src/components/InstalledAppPicker';
import { showProOffer } from '@/src/pro-offer';
import { reels, type ReelsStatus } from '../../modules/azam-blocker/src';

const LIMITS = [15, 30, 50, 100] as const;
/** 20 was offered before 15; an account that chose it keeps it. */
const VALID_LIMITS: readonly number[] = [15, 20, 30, 50, 100];
export const reelsLimit = (settings: any) => VALID_LIMITS.includes(Number(settings?.reels_limit)) ? Number(settings.reels_limit) : 15;

export { timeLimitApps, timeLimitMinutes, timeLimitMode, timeLimitPackageList, timeLimitPackages } from '@/src/time-limit';
const BREAKS = [5, 10, 15, 30, 45, 60];
const clock = (ms: number) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

/** Texts for the native badge, bill card, break screen and lock toast (the service has no i18n of its own). */
function nativeTexts(): Record<string, string> {
  const keys = ['billTag', 'billTitle', 'rowReels', 'rowTime', 'rowQuran', 'rowTotal', 'minutes', 'pages', 'stamp', 'billNote', 'later', 'locked', 'timeUp',
    'lockPrayer', 'lockLater', 'lockedPrayer', 'lockedLater', 'shieldUntilPrayer',
    'shieldTag', 'shieldTitle', 'shieldBody', 'shieldLeft', 'shieldUntil', 'shieldStep', 'shieldRound', 'shieldOk', 'shieldOpen', 'shieldDone', 'shieldTomorrow', 'shieldReels'] as const;
  return Object.fromEntries(keys.map(key => [key, translate(`ui9.reels.n.${key}` as any)]));
}

/** Keeps the accessibility service's reels settings in step with the account and language. */
export function ReelsSync() {
  const { user, settings } = useApp();
  const enabled = settings?.reels_enabled !== false;
  const limit = reelsLimit(settings);
  const pro = hasPro(settings);
  const proProof = pro ? settings?.pro_entitlement?.offline_proof || '' : '';
  const lang = settings?.language;
  // The time limit is Pro; the device also checks the signed proof before it ever locks an app.
  const timeOn = pro && settings?.time_limit_enabled === true;
  const minutes = timeLimitMinutes(settings);
  const packages = timeLimitPackageList(settings).join(',');
  const mode = timeLimitMode(settings);
  useEffect(() => {
    if (!isNativeBlocker || !user?.user_id || !settings) return;
    const time = { enabled: timeOn, minutes, packages: packages ? packages.split(',') : [], mode };
    void reels.configure({ enabled, limit, userId: user.user_id, proProof, texts: nativeTexts(), time }).catch(() => {});
  }, [enabled, limit, proProof, user?.user_id, lang, settings, timeOn, minutes, packages, mode]);
  return null;
}

/** Blocker screen: today's reels, the on/off switch, and the daily limit. */
export function ReelsCard() {
  const { settings, updateSettings } = useApp(); const s = useStyles(); const { colors } = useTheme(); const { t } = useI18n();
  const [status, setStatus] = useState<ReelsStatus | null>(null);
  const enabled = settings?.reels_enabled !== false;
  const limit = reelsLimit(settings);
  const pro = hasPro(settings);
  const refresh = useCallback(() => { void reels.status().then(setStatus).catch(() => {}); }, []);
  useEffect(() => {
    const timer = setTimeout(refresh, 0);
    const sub = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    return () => { clearTimeout(timer); sub.remove(); };
  }, [refresh]);
  const count = status?.count ?? 0;
  const progress = Math.min(1, count / Math.max(1, limit));
  return <Card style={s.card} testID="reels-card">
    <View style={s.head}>
      <View style={s.icon}><Image source={ICON3D.tap} style={{ width: 34, height: 34 }} /></View>
      <View style={{ flex: 1 }}>
        <T size={15} weight="800">{t('ui9.reels.title')}</T>
        <T size={11} muted>{t('ui9.reels.sub', { n: limit })}</T>
      </View>
      <Toggle testID="reels-enabled-switch" value={enabled} onValueChange={value => void updateSettings({ reels_enabled: value })} />
    </View>
    {enabled && <>
      <View style={{ gap: 6 }}>
        <View style={s.row}><T size={26} weight="800">{count}</T><T size={12} muted>{t('ui9.reels.today', { n: limit, m: status?.minutes ?? 0 })}</T></View>
        <View style={s.track}><View style={[s.fill, { width: `${Math.round(progress * 100)}%` }]} /></View>
      </View>
      <View style={{ gap: 8 }}>
        <T size={12} weight="800">{t('ui9.reels.limit')}</T>
        <View style={s.chips}>{LIMITS.map(v => {
          const on = v === limit;
          return <Tap key={v} testID={`reels-limit-${v}`} onPress={() => void updateSettings({ reels_limit: v })} style={[s.chip, on && s.chipOn]} accessibilityRole="radio" accessibilityState={{ selected: on }}>
            <T size={12} weight="800" color={on ? colors.goldInk : colors.onSurface}>{v}</T>
          </Tap>;
        })}</View>
      </View>
      <Tap testID="reels-lock-info" onPress={() => { if (!pro) showProOffer('plans', 'reels'); }} style={s.lockRow}>
        <Image source={ICON3D.lock} style={{ width: 28, height: 28 }} />
        <T size={11} style={{ flex: 1, lineHeight: 16 }}>{pro ? t('ui9.reels.lockPro') : t('ui9.reels.lockFree')}</T>
        {!pro && <View style={s.proTag}><T size={9} weight="800" color={colors.goldInk}>PRO</T></View>}
      </Tap>
      {!isNativeBlocker && <T size={11} muted>{t('ui9.reels.androidOnly')}</T>}
    </>}
  </Card>;
}

/** Pro: how many minutes a day the chosen social apps may be used; then the device locks them, in breaks that grow
 * longer each time or until tomorrow. */
export function TimeLimitCard() {
  const { settings, updateSettings, setModal } = useApp(); const s = useStyles(); const { colors } = useTheme(); const { t } = useI18n();
  const [status, setStatus] = useState<ReelsStatus | null>(null);
  const pro = hasPro(settings);
  const enabled = pro && settings?.time_limit_enabled === true;
  const minutes = timeLimitMinutes(settings);
  const packages = timeLimitPackageList(settings);
  const { apps: installed } = useInstalledApps();
  const chosen = (installed || []).filter(app => packages.includes(app.packageName));
  const mode = timeLimitMode(settings);
  const refresh = useCallback(() => { void reels.status().then(setStatus).catch(() => {}); }, []);
  useEffect(() => {
    const timer = setTimeout(refresh, 0);
    const sub = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    return () => { clearTimeout(timer); sub.remove(); };
  }, [refresh, enabled, minutes, mode]);
  const used = status?.timeEnabled ? status.usedMinutes ?? 0 : 0;
  const up = enabled && !!status?.timeUp;
  const onBreak = up && status?.timeMode !== 'day' && !!status?.timeLockUntil;
  return <Card style={s.card} testID="time-limit-card">
    <View style={s.head}>
      <View style={s.icon}><Image source={ICON3D.timer} style={{ width: 34, height: 34 }} /></View>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <T size={15} weight="800">{t('ui9.time.title')}</T>
          {!pro && <View style={s.proTag}><T size={9} weight="800" color={colors.goldInk}>PRO</T></View>}
        </View>
        <T size={11} muted>{t('ui9.time.sub', { n: minutes })}</T>
      </View>
      {pro && <Toggle testID="time-limit-switch" value={enabled} onValueChange={value => void updateSettings({ time_limit_enabled: value })} />}
    </View>
    {!pro && <>
      <T size={12} style={{ lineHeight: 18 }}>{t('ui9.time.freeBody')}</T>
      <Button testID="time-limit-unlock" title={t('ui9.time.unlock')} icon="sparkles" variant="gold" onPress={() => showProOffer('plans', 'time')} />
    </>}
    {enabled && <>
      <View style={{ gap: 6 }}>
        <View style={s.row}><T size={26} weight="800">{used}</T><T size={12} muted>{t('ui9.time.used', { n: minutes })}</T></View>
        <View style={s.track}><View style={[s.fill, { width: `${Math.round(Math.min(1, used / minutes) * 100)}%` }, up && { backgroundColor: colors.error }]} /></View>
        {up && <T testID="time-limit-up" size={11} color={colors.error}>{onBreak
          ? t('ui9.time.onBreak', { k: status?.timeStep ?? 1, time: clock(status!.timeLockUntil!) })
          : t('ui9.time.up')}</T>}
      </View>
      <View style={{ gap: 8 }}>
        <T size={12} weight="800">{t('ui9.time.whenUp')}</T>
        <View style={s.modes}>{(['steps', 'day'] as const).map(value => {
          const on = value === mode;
          return <Tap key={value} testID={`time-limit-mode-${value}`} onPress={() => void updateSettings({ time_limit_mode: value })} style={[s.mode, on && s.modeOn]} accessibilityRole="radio" accessibilityState={{ selected: on }}>
            <T size={12} weight="800" color={on ? colors.goldInk : colors.onSurface}>{t(value === 'steps' ? 'ui9.time.modeSteps' : 'ui9.time.modeDay')}</T>
            <T size={10} color={on ? colors.goldInk : colors.muted} style={{ lineHeight: 14 }}>{value === 'steps' ? BREAKS.join(' → ') + ' ' + t('ui9.time.min') : t('ui9.time.modeDaySub')}</T>
          </Tap>;
        })}</View>
        {mode === 'steps' && <T size={11} muted style={{ lineHeight: 16 }}>{t('ui9.time.stepsHint')}</T>}
      </View>
      <View style={{ gap: 8 }}>
        <T size={12} weight="800">{t('ui9.time.minutes')}</T>
        <View style={s.chips}>{MINUTES.map(v => {
          const on = v === minutes;
          return <Tap key={v} testID={`time-limit-${v}`} onPress={() => void updateSettings({ time_limit_minutes: v })} style={[s.chip, on && s.chipOn]} accessibilityRole="radio" accessibilityState={{ selected: on }}>
            <T size={12} weight="800" color={on ? colors.goldInk : colors.onSurface}>{v}</T>
          </Tap>;
        })}</View>
      </View>
      <View style={{ gap: 8 }}>
        <T size={12} weight="800">{t('ui9.time.apps')}</T>
        <Tap testID="time-limit-apps-pick" onPress={() => setModal({ type: 'add-app', target: 'time', title: t('ui9.time.apps') })} style={s.appsRow}>
          <View style={s.appStack}>{chosen.slice(0, 6).map(app => <AppIcon key={app.packageName} uri={app.icon} size={30} />)}</View>
          <T size={12} weight="800" style={{ flex: 1 }} numberOfLines={1}>{t('ui9.time.appsN', { n: chosen.length || packages.length })}</T>
          <T size={12} weight="800" color={colors.brandDeep}>{t('ui9.time.appsEdit')}</T>
        </Tap>
      </View>
    </>}
  </Card>;
}

const useStyles = makeStyles(c => ({
  card: { gap: 14 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.tile, borderWidth: 1, borderColor: c.tileBorder },
  row: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  track: { height: 8, borderRadius: 4, backgroundColor: c.glass, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4, backgroundColor: c.gold },
  chips: { flexDirection: 'row', gap: 8 },
  chip: { flex: 1, minHeight: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  chipOn: { backgroundColor: c.gold, borderColor: c.gold },
  modes: { flexDirection: 'row', gap: 8 },
  mode: { flex: 1, gap: 3, padding: 10, borderRadius: 14, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  modeOn: { backgroundColor: c.gold, borderColor: c.gold },
  appsRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 12, borderRadius: 16, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  appStack: { flexDirection: 'row', gap: 4 },
  lockRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 16, backgroundColor: c.glass, borderWidth: 1, borderColor: c.border },
  proTag: { paddingHorizontal: 6, height: 17, borderRadius: 9, justifyContent: 'center', backgroundColor: c.gold },
}));
