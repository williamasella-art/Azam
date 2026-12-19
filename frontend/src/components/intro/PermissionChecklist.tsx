import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Platform, StyleSheet, View } from 'react-native';
import * as Location from 'expo-location';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { api, dayInZone } from '@/src/api';
import { useI18n } from '@/src/i18n';
import { useTheme } from '@/src/theme';
import { getNotificationPermission, openSettings, requestLocation, requestNotifications } from '@/src/permissions';
import { blocker, isNativeBlocker, isNativeBlockerModuleAvailable, isSystemBlockerIncluded } from '@/src/blocker';
import { ANDROID_POWER_GUIDE_KEY } from '@/src/android-power-guide';
import { storage } from '@/src/utils/storage';
import { Icon, T, Tap } from '@/src/components/ui';
import { seg, useSceneClock } from './motion';

type State = 'on' | 'off' | 'blocked' | 'na';
type Key = 'notif' | 'loc' | 'blocker' | 'battery';
export type LocationPrefs = { city: string; latitude: number; longitude: number; timezone?: string; location_set: true };

/** GPS fix → the same prefs the old intro saved (city, coordinates, timezone); applied to settings at login. */
async function readLocation(fallbackName: string): Promise<LocationPrefs> {
  const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
  const { latitude, longitude } = position.coords;
  let city = fallbackName;
  if (Platform.OS !== 'web') { try { const places = await Location.reverseGeocodeAsync(position.coords); city = places[0]?.city || places[0]?.subregion || city; } catch { /* keep the generic name */ } }
  try {
    const r = await api(`/prayers?latitude=${latitude}&longitude=${longitude}&day=${dayInZone()}`, undefined, 'GET', 5000);
    return { city, latitude, longitude, timezone: r.data.timezone, location_set: true };
  } catch { return { city, latitude, longitude, location_set: true }; }
}

function Row({ index, p, icon, title, sub, state, busy, action, testID, onPress }: { index: number; p: SharedValue<number>; icon: string; title: string; sub: string; state: State; busy: boolean; action: string; testID: string; onPress: () => void }) {
  const { colors } = useTheme(); const { t } = useI18n();
  const style = useAnimatedStyle(() => { const k = seg(p.value, index * 0.12, index * 0.12 + 0.5); return { opacity: k, transform: [{ translateY: (1 - k) * 16 }] }; });
  const on = state === 'on';
  return <Animated.View style={style}>
    <Tap testID={testID} onPress={on || busy ? undefined : onPress} style={[s.row, { backgroundColor: colors.surface, borderColor: on ? colors.success : colors.border }]}
      accessibilityLabel={`${title}. ${sub}`} accessibilityState={{ checked: on, busy }}>
      <View style={[s.tile, { backgroundColor: colors.brandSecondary }]}><Icon name={on ? 'checkmark' : icon} size={22} color={on ? colors.success : colors.brandDeep} /></View>
      <View style={s.text}><T size={14} weight="800" numberOfLines={1}>{title}</T><T size={11} muted numberOfLines={2}>{sub}</T></View>
      <View testID={testID.replace('-button', '-status')}>{on
        ? <View style={s.on}><Icon name="checkmark-circle" size={18} color={colors.success} /><T size={11} weight="800" color={colors.success}>{t('ui6.tour.perm.on')}</T></View>
        : <View style={[s.pill, { backgroundColor: colors.action }]}>{busy ? <ActivityIndicator size="small" color={colors.onAction} /> : <T size={12} weight="800" color={colors.onAction}>{action}</T>}</View>}</View>
    </Tap>
  </Animated.View>;
}

/**
 * The tour's last step: tap through notifications, location, the Android blocker and battery.
 * Uses the existing helpers only; every row re-checks when the user comes back from Settings.
 */
export function PermissionChecklist({ active, locationSet, onLocation, openSheet }: { active: boolean; locationSet: boolean; onLocation: (prefs: LocationPrefs) => void; openSheet: (modal: any) => void }) {
  const { t } = useI18n();
  const [hasBlocker] = useState(() => isNativeBlocker && isSystemBlockerIncluded && isNativeBlockerModuleAvailable());
  const [status, setStatus] = useState<Record<Key, State>>({ notif: Platform.OS === 'web' ? 'na' : 'off', loc: 'off', blocker: 'off', battery: 'off' });
  const [busy, setBusy] = useState<Key | null>(null);
  const [city, setCity] = useState('');
  const { p } = useSceneClock(active, 1000);
  const refresh = useCallback(async () => {
    const [notif, loc, native] = await Promise.all([
      getNotificationPermission(),
      Location.getForegroundPermissionsAsync().catch(() => null),
      hasBlocker ? blocker.getStatus().catch(() => null) : Promise.resolve(null),
    ]);
    setStatus({
      notif: notif === 'granted' ? 'on' : notif === 'denied' ? 'blocked' : notif === 'unsupported' ? 'na' : 'off',
      loc: loc?.granted ? 'on' : loc && !loc.canAskAgain && Platform.OS !== 'web' ? 'blocked' : 'off',
      blocker: native?.serviceEnabled ? 'on' : 'off',
      battery: native && native.batteryUnrestricted !== false ? 'on' : 'off',
    });
  }, [hasBlocker]);
  useEffect(() => {
    void Promise.resolve().then(refresh);
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    return () => sub.remove();
  }, [refresh]);
  const fallbackName = t('intro.loc.mine');
  const locate = useCallback(async () => {
    const prefs = await readLocation(fallbackName).catch(() => null);
    if (prefs) { onLocation(prefs); setCity(prefs.city); }
  }, [fallbackName, onLocation]);
  // Already allowed (e.g. a reinstall): read the position once, unless the account already has one.
  const autoLocate = status.loc === 'on' && !locationSet && !city;
  useEffect(() => { if (autoLocate) void Promise.resolve().then(locate); }, [autoLocate, locate]);

  const run = async (key: Key) => {
    setBusy(key);
    try {
      if (key === 'notif') { const r: any = await requestNotifications(); if (!r.granted && !r.canAskAgain && !r.unsupported) await openSettings(); }
      if (key === 'loc') { const r = await requestLocation(); if (r.granted) await locate(); else if (!r.canAskAgain && Platform.OS !== 'web') await openSettings(); }
      if (key === 'blocker') openSheet({ type: 'blocker-permission', title: t('ui2.focus.permTitle') });
      if (key === 'battery') { void storage.setItem(ANDROID_POWER_GUIDE_KEY, true); if (!blocker.openBatterySettings()) await openSettings(); }
    } catch { /* The row keeps its state; the user can tap again. */ }
    finally { setBusy(null); void refresh(); }
  };
  const label = (key: Key, setup: boolean) => t(status[key] === 'blocked' ? 'ui6.tour.perm.settings' : setup ? 'ui6.tour.perm.setup' : 'ui6.tour.perm.allow');
  const rows = [
    status.notif !== 'na' && { key: 'notif' as const, icon: 'notifications-outline', title: t('ui6.tour.perm.notif'), sub: t('ui6.tour.perm.notifSub'), action: label('notif', false), testID: 'intro-notif-button' },
    { key: 'loc' as const, icon: 'location-outline', title: t('ui6.tour.perm.loc'), sub: city ? t('intro.loc.picked', { name: city }) : t('ui6.tour.perm.locSub'), action: label('loc', false), testID: 'intro-location-button' },
    hasBlocker && { key: 'blocker' as const, icon: 'shield-checkmark-outline', title: t('ui6.tour.perm.blocker'), sub: t('ui6.tour.perm.blockerSub'), action: label('blocker', true), testID: 'intro-blocker-button' },
    hasBlocker && { key: 'battery' as const, icon: 'battery-charging-outline', title: t('ui6.tour.perm.battery'), sub: t('ui6.tour.perm.batterySub'), action: label('battery', true), testID: 'intro-battery-button' },
  ].filter((row): row is Exclude<typeof row, false> => !!row);
  return <View style={s.list} testID="intro-permission-checklist">
    {rows.map(({ key, ...row }, index) => <Row key={key} index={index} p={p} {...row} state={status[key]} busy={busy === key} onPress={() => void run(key)} />)}
    {Platform.OS === 'web' && <T size={11} muted style={s.center}>{t('ui6.tour.perm.webNote')}</T>}
  </View>;
}

const s = StyleSheet.create({
  list: { gap: 10 }, center: { textAlign: 'center' }, text: { flex: 1, gap: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 20, borderWidth: 1, minHeight: 72 },
  tile: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  pill: { minWidth: 72, height: 36, paddingHorizontal: 14, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  on: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36 },
});
