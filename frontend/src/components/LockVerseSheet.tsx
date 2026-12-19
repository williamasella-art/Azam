import React, { useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Image, View } from 'react-native';
import { useApp } from '@/src/AppContext';
import { useI18n } from '@/src/i18n';
import { makeStyles, useTheme } from '@/src/theme';
import { lockVerseAvailable, lockVerseStatus, openLockScreenSettings, type LockVerseStatus } from '@/modules/azam-blocker/src';
import {
  DEFAULT_LOCK_VERSE, LOCK_VERSE_DESIGNS, LOCK_VERSE_POSITIONS, LOCK_VERSE_THEMES, ensureNotificationPermission, getLockVerse, localDateKey, previewLockVerseImage,
  refreshLockVerse, saveLockVerse, verseItem, type LockVerseConfig,
} from '@/src/lock-verse';
import { Art, Button, IconBox, T, Tap, Toggle } from './ui';

type I18nKey = Parameters<ReturnType<typeof useI18n>['t']>[0];
const DESIGN_KEYS: Record<LockVerseConfig['design'], I18nKey> = { verse: 'ui10.lv.design.verse', translation: 'ui10.lv.design.translation', arabic: 'ui10.lv.design.arabic' };
const POSITION_KEYS: Record<LockVerseConfig['position'], I18nKey> = { top: 'ui10.lv.pos.top', middle: 'ui10.lv.pos.middle', bottom: 'ui10.lv.pos.bottom' };
const THEME_KEYS: Record<LockVerseConfig['theme'], I18nKey> = { night: 'ui10.lv.theme.night', dawn: 'ui10.lv.theme.dawn', sand: 'ui10.lv.theme.sand' };

function Chips<K extends string>({ label, value, options, keys, onChange, testID }: { label: string; value: K; options: K[]; keys: Record<K, I18nKey>; onChange: (value: K) => void; testID: string }) {
  const s = useStyles(); const { colors } = useTheme(); const { t } = useI18n();
  return <View style={{ gap: 8 }}><T size={12} weight="800">{label}</T><View style={s.chips}>{options.map(option => {
    const on = option === value;
    return <Tap key={option} testID={`${testID}-${option}`} onPress={() => onChange(option)} style={[s.chip, on && s.chipOn]} accessibilityState={{ selected: on }}>
      <T size={12} weight="700" color={on ? colors.goldInk : colors.onActionSoft} numberOfLines={1}>{t(keys[option])}</T>
    </Tap>;
  })}</View></View>;
}

/**
 * Settings sheet: pick how the verse looks and where it sits, see it, put it on the lock screen (or take it off).
 * When the phone covers the lock wallpaper with its own pictures (Xiaomi Carousel Wallpaper), it says so and
 * opens the setting; the daily notification below shows the verse on the lock screen of any phone.
 */
export function LockVerseSheet() {
  const s = useStyles(); const { colors } = useTheme(); const { t, lang } = useI18n(); const { user, daily, notify } = useApp();
  const [config, setConfig] = useState<LockVerseConfig>(DEFAULT_LOCK_VERSE); const [saved, setSaved] = useState<LockVerseConfig | null>(null);
  const [image, setImage] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<LockVerseStatus | null>(() => lockVerseStatus());
  const native = lockVerseAvailable(); const badge = t('ui10.lv.badge');
  useEffect(() => {
    if (!user) return;
    let live = true;
    void getLockVerse(user.user_id).then(value => { if (live) { setConfig(value); setSaved(value); } });
    return () => { live = false; };
  }, [user]);
  // Back from the phone's settings (or after locking the phone): see again whether the verse is covered.
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => { if (state === 'active') setStatus(lockVerseStatus()); });
    return () => sub.remove();
  }, []);
  const verse = verseItem(localDateKey(), daily.data);
  const look = `${config.design}|${config.position}|${config.theme}|${verse?.ref ?? ''}|${badge}`;
  useEffect(() => {
    if (!native || !verse) return;
    let live = true;
    void previewLockVerseImage(config, verse, badge).then(uri => { if (live) setImage(uri); });
    return () => { live = false; };
  }, [look]); // eslint-disable-line react-hooks/exhaustive-deps -- `look` lists every input of the picture
  const change = (patch: Partial<LockVerseConfig>) => setConfig(current => ({ ...current, ...patch }));
  const apply = async (enabled: boolean) => {
    if (!user || busy) return;
    setBusy(true);
    try {
      const next = { ...config, enabled, notify: saved?.notify === true };
      const ok = await saveLockVerse(user.user_id, next, lang, badge);
      if (ok) { setConfig(next); setSaved(next); }
      notify(t(ok ? (enabled ? 'ui10.lv.done' : 'ui10.lv.offDone') : 'ui10.lv.fail'));
      setStatus(lockVerseStatus());
    } finally { setBusy(false); }
  };
  // The notification keeps the saved wallpaper look: unsaved chip changes stay unsaved.
  const toggleNotify = async (value: boolean) => {
    if (!user || busy) return;
    if (value && !(await ensureNotificationPermission())) { notify(t('ui10.lv.notifyDenied')); return; }
    setBusy(true);
    try {
      const next = { ...(saved ?? DEFAULT_LOCK_VERSE), notify: value };
      const ok = await saveLockVerse(user.user_id, next, lang, badge);
      if (ok) { setSaved(next); setConfig(current => ({ ...current, notify: value })); }
      notify(t(ok ? (value ? 'ui10.lv.notifyOn' : 'ui10.lv.notifyOff') : 'ui10.lv.fail'));
      setStatus(lockVerseStatus());
    } finally { setBusy(false); }
  };
  const on = saved?.enabled === true; const notifying = saved?.notify === true;
  const changed = !saved || saved.design !== config.design || saved.position !== config.position || saved.theme !== config.theme;
  // Carousel matters to anyone who may use the wallpaper; a replaced picture only once Azam's is on.
  const carousel = !!status?.carousel && (on || !notifying); const covered = carousel || (on && !!status?.replaced);
  if (!native) return <View style={s.body} testID="lock-verse-sheet"><T size={13} muted>{t('ui10.lv.androidOnly')}</T></View>;
  return <View style={s.body} testID="lock-verse-sheet">
    <T size={13} muted>{t('ui10.lv.sub')}</T>
    {covered && <View style={s.warn} testID={carousel ? 'lock-verse-carousel' : 'lock-verse-replaced'}>
      <View style={s.warnHead}><Art name="information-circle" size={30} /><T size={14} weight="800" style={{ flex: 1 }}>{t(carousel ? 'ui10.lv.carouselTitle' : 'ui10.lv.replacedTitle')}</T></View>
      <T size={12} muted>{t(carousel ? 'ui10.lv.carouselBody' : 'ui10.lv.replacedBody')}</T>
      {!notifying && <T size={12} muted>{t('ui10.lv.useNotify')}</T>}
      <Tap testID="lock-verse-covered-open" onPress={() => { openLockScreenSettings(carousel); }} style={s.warnButton}>
        <T size={13} weight="800" color={colors.onActionSoft}>{t('ui10.lv.openSettings')}</T>
      </Tap>
    </View>}
    <View style={s.stage}>{image ? <Image testID="lock-verse-preview" source={{ uri: image }} style={s.preview} resizeMode="cover" accessibilityLabel={t('ui10.lv.preview')} />
      : <View style={[s.preview, s.previewEmpty]}>{verse ? <ActivityIndicator color={colors.brandPrimary} /> : <T size={11} muted style={{ textAlign: 'center' }}>{t('ui10.lv.noVerse')}</T>}</View>}</View>
    <Chips testID="lock-verse-design" label={t('ui10.lv.designLabel')} value={config.design} options={LOCK_VERSE_DESIGNS} keys={DESIGN_KEYS} onChange={design => change({ design })} />
    <Chips testID="lock-verse-theme" label={t('ui10.lv.themeLabel')} value={config.theme} options={LOCK_VERSE_THEMES} keys={THEME_KEYS} onChange={theme => change({ theme })} />
    <Chips testID="lock-verse-position" label={t('ui10.lv.positionLabel')} value={config.position} options={LOCK_VERSE_POSITIONS} keys={POSITION_KEYS} onChange={position => change({ position })} />
    <T size={11} muted>{t('ui10.lv.note')}</T>
    {(!on || changed) && <Button testID="lock-verse-apply" title={t(on ? 'ui10.lv.save' : 'ui10.lv.apply')} icon="phone-portrait-outline" loading={busy} disabled={!verse} onPress={() => void apply(true)} />}
    {on && <Tap testID="lock-verse-off" onPress={() => void apply(false)} disabled={busy} style={s.off}><T size={13} weight="800" color={colors.onErrorSoft}>{t('ui10.lv.off')}</T></Tap>}
    <View style={s.notifyCard} testID="lock-verse-notify-card">
      <IconBox name="notifications" size={44} />
      <View style={{ flex: 1, gap: 2 }}>
        <T size={14} weight="800">{t('ui10.lv.notifyTitle')}</T>
        <T size={12} muted>{t('ui10.lv.notifySub')}</T>
      </View>
      <Toggle testID="lock-verse-notify" value={notifying} onValueChange={value => void toggleNotify(value)} disabled={busy || !saved || (!notifying && !verse)} tone="gold" accessibilityLabel={t('ui10.lv.notifyTitle')} />
    </View>
  </View>;
}

const useStyles = makeStyles(c => ({
  body: { gap: 16 },
  stage: { alignItems: 'center', padding: 14, borderRadius: 28, backgroundColor: c.tile, borderWidth: 1, borderColor: c.tileBorder },
  preview: { width: 168, aspectRatio: 9 / 20, borderRadius: 22, borderWidth: 3, borderColor: c.onSurface },
  previewEmpty: { alignItems: 'center', justifyContent: 'center', padding: 12, backgroundColor: c.surfaceTertiary },
  chips: { flexDirection: 'row', gap: 8 },
  chip: { flex: 1, minHeight: 40, paddingHorizontal: 8, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.actionSoft },
  chipOn: { backgroundColor: c.gold },
  off: { minHeight: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: c.errorSoft },
  warn: { gap: 10, padding: 14, borderRadius: 20, backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.gold },
  warnHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  warnButton: { minHeight: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.actionSoft },
  notifyCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 20, backgroundColor: c.tile, borderWidth: 1, borderColor: c.tileBorder },
}));

/** Keeps a week of verses on the phone while the app is used (and follows a language change). */
export function LockVerseSync() {
  const { user, day } = useApp(); const { t, lang } = useI18n(); const badge = t('ui10.lv.badge');
  const userId = user?.user_id as string | undefined;
  useEffect(() => { if (userId && lockVerseAvailable()) void refreshLockVerse(userId, lang, badge); }, [userId, lang, badge, day]);
  return null;
}
