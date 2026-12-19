import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import { useApp, useModal } from '@/src/AppContext';
import { translate, useI18n } from '@/src/i18n';
import { cachedInstalledApps, loadInstalledApps } from '@/src/blocker';
import { blockerSelectionPatch, isInstalledBlockerAppSelected, RECOMMENDED_PACKAGES, type InstalledBlockerApp } from '@/src/blocker-apps';
import { timeLimitPackageList } from '@/src/time-limit';
import { fontFor, makeStyles, useTheme } from '@/src/theme';
import { Button, Icon, Status, T, Tap } from './ui';

/** Rows drawn per frame: the list appears at once and fills in without blocking a slow phone. */
const CHUNK = 30;
const MAX_TIME_APPS = 30;

/** An installed app's own icon (a small cached file), or a neutral tile. */
export const AppIcon = memo(function AppIcon({ uri, size = 40 }: { uri?: string; size?: number }) {
  const s = useStyles(); const { colors } = useTheme();
  if (uri) return <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size * 0.28 }} cachePolicy="memory" recyclingKey={uri} />;
  return <View style={[s.blank, { width: size, height: size, borderRadius: size * 0.28 }]}><Icon name="apps-outline" size={size * 0.48} color={colors.onBrandSecondary} /></View>;
});

/** The phone's apps, from the cache at once and refreshed once per open. */
export function useInstalledApps() {
  const [apps, setApps] = useState<InstalledBlockerApp[] | null>(cachedInstalledApps);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    void loadInstalledApps().then(list => { if (!live) return; if (list) setApps(list); setFailed(!list); });
    return () => { live = false; };
  }, [attempt]);
  const retry = useCallback(() => { setFailed(false); setAttempt(n => n + 1); }, []);
  return { apps, failed, retry };
}

const Row = memo(function Row({ app, on, onToggle }: { app: InstalledBlockerApp; on: boolean; onToggle: (pkg: string) => void }) {
  const s = useStyles(); const { colors } = useTheme();
  return <Tap testID={`installed-app-${app.packageName}`} haptic={false} onPress={() => onToggle(app.packageName)} style={s.row}
    accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={app.label}>
    <AppIcon uri={app.icon} />
    <T size={14} weight="600" numberOfLines={1} style={{ flex: 1 }}>{app.label}</T>
    <View style={[s.box, on && s.boxOn]}>{on && <Icon name="checkmark" size={14} color={colors.goldInk} />}</View>
  </Tap>;
});

/**
 * Multi-select of the phone's apps. Target "blocker" (default): the apps paused at prayer time; with `enable` the
 * save also switches the blocker on. Target "time": the apps sharing the daily social-media minutes.
 * A first selection starts with the recommended apps already ticked.
 */
export function InstalledAppPicker() {
  const { settings, updateSettings, setModal, notify } = useApp(); const modal = useModal();
  const s = useStyles(); const { colors } = useTheme(); const { t } = useI18n();
  const target: 'blocker' | 'time' = modal?.target === 'time' ? 'time' : 'blocker';
  const enable = target === 'blocker' && modal?.enable === true;
  const { apps, failed, retry } = useInstalledApps();
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(CHUNK);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const savingRef = useRef(false);

  const recommended = useMemo(() => new Set(RECOMMENDED_PACKAGES), []);
  // The starting ticks once the list is known (the current choice, else the recommended apps); edits replace them.
  const initial = useMemo(() => {
    if (!apps) return null;
    const current = target === 'time'
      ? apps.filter(app => timeLimitPackageList(settings).includes(app.packageName))
      : apps.filter(app => isInstalledBlockerAppSelected(settings, app));
    const start = current.length ? current : apps.filter(app => recommended.has(app.packageName));
    return new Set(start.map(app => app.packageName));
  }, [apps, settings, target, recommended]);
  const selected = picked ?? initial;

  // Recommended first, then A-Z; the search narrows by name.
  const ordered = useMemo(() => {
    if (!apps) return [];
    const q = query.trim().toLowerCase();
    const list = q ? apps.filter(app => app.label.toLowerCase().includes(q)) : apps;
    return [...list.filter(app => recommended.has(app.packageName)), ...list.filter(app => !recommended.has(app.packageName))];
  }, [apps, query, recommended]);
  useEffect(() => {
    if (shown >= ordered.length) return;
    const frame = requestAnimationFrame(() => setShown(n => n + CHUNK));
    return () => cancelAnimationFrame(frame);
  }, [shown, ordered.length]);

  const toggle = useCallback((pkg: string) => setPicked(current => {
    const next = new Set(current ?? initial ?? []);
    if (next.has(pkg)) next.delete(pkg); else next.add(pkg);
    return next;
  }), [initial]);

  const save = async () => {
    if (!apps || !selected || savingRef.current) return;
    if (!selected.size) { setError(t('ui9.pick.none')); return; }
    if (target === 'time' && selected.size > MAX_TIME_APPS) { setError(translate('ui1.apps.max')); return; }
    savingRef.current = true; setSaving(true); setError('');
    try {
      const patch = target === 'time' ? { time_limit_packages: [...selected] }
        : { ...blockerSelectionPatch(settings, apps, selected, modal?.category), ...(enable ? { blocker_enabled: true } : {}) };
      if (await updateSettings(patch)) {
        setModal(null);
        notify(enable ? t('ui9.pick.enabled', { n: selected.size }) : t('ui9.pick.saved', { n: selected.size }));
      } else setError(t('ui1.picker.addFail'));
    } catch (e) {
      setError(e instanceof Error ? e.message : t('ui1.picker.addFailShort'));
    } finally {
      savingRef.current = false; setSaving(false);
    }
  };

  if (Platform.OS !== 'android') return <View style={s.body} testID="installed-apps-unavailable">
    <T muted size={13}>{t('ui1.picker.androidOnly')}</T>
    <Button testID="add-app-close-button" title={t('ui1.picker.close')} variant="secondary" onPress={() => setModal(null)} />
  </View>;
  const count = selected?.size ?? 0;
  const saveTitle = enable ? t('ui9.pick.enable', { n: count }) : t('ui9.pick.save', { n: count });
  return <View style={s.body} testID="installed-app-picker">
    <T muted size={12}>{target === 'time' ? t('ui9.pick.introTime') : t('ui9.pick.introBlocker')}</T>
    <View style={s.search}><Icon name="search" size={16} color={colors.muted} />
      <TextInput testID="installed-app-search" value={query} onChangeText={text => { setQuery(text); setShown(CHUNK); }} placeholder={t('ui9.pick.search')}
        placeholderTextColor={colors.muted} style={s.searchInput} autoCorrect={false} />
    </View>
    {!apps || !apps.length ? (failed || apps ? <View style={s.body}>
      <T testID="add-app-error" size={12} color={colors.error}>{apps ? t('ui1.picker.empty') : t('ui1.picker.readFail')}</T>
      <Button testID="add-app-retry-button" title={t('ui1.picker.reload')} icon="refresh" variant="secondary" onPress={retry} />
    </View> : <Status loading message={t('ui1.picker.loading')} />) : <>
      {error !== '' && <T testID="add-app-error" size={12} color={colors.error} accessibilityLiveRegion="polite">{error}</T>}
      <Button testID="installed-app-save" title={saveTitle} icon={enable ? 'shield-checkmark' : 'checkmark'} loading={saving} disabled={!selected} onPress={() => void save()} />
      <View>{ordered.slice(0, shown).map(app => <Row key={app.packageName} app={app} on={!!selected?.has(app.packageName)} onToggle={toggle} />)}</View>
      {!ordered.length && <T testID="installed-apps-empty" muted size={12}>{t('ui9.pick.noMatch')}</T>}
    </>}
  </View>;
}

const useStyles = makeStyles(c => ({
  body: { gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: c.border },
  box: { width: 24, height: 24, borderRadius: 8, borderWidth: 2, borderColor: c.borderStrong, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: c.gold, borderColor: c.gold },
  blank: { alignItems: 'center', justifyContent: 'center', backgroundColor: c.brandSecondary },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 46, paddingHorizontal: 14, borderRadius: 15, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface },
  searchInput: { flex: 1, fontFamily: fontFor('500'), fontSize: 14, color: c.onSurface, paddingVertical: 0 },
}));
