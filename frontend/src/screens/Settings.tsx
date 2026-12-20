import React, { useEffect, useRef, useState } from 'react';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { ActivityIndicator, AppState, Image, ImageBackground, Linking, Platform, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useQueryClient } from '@tanstack/react-query';
import { useApp } from '@/src/AppContext';
import { BACKDROPS, type BackdropId, makeStyles, useBackdrop, useTheme } from '@/src/theme';
import { BackdropSwatch } from '@/src/components/Backdrop';
import { chooseBackdrop, PHOTO_LEVELS, setBackdropPhoto, useBackdropPhoto, type PhotoLevel } from '@/src/backdrop-pref';
import { ICON3D, IMG } from '@/src/assets';
import { PRO_AMBIENTS } from '@/src/ambient';
import { effectiveTone, toneLabelKey } from '@/src/sfx';
import { api, uploadPhoto } from '@/src/api';
import { LANGUAGES, useI18n } from '@/src/i18n';
import { METHOD_LABEL, type ResolvedCalc } from '@/src/prayer-method';
import { hasPro, trialInfo } from '@/src/pro';
import { selectBillingOffer } from '@/src/billing';
import { metaEnabled } from '@/src/meta-events';
import { PRIVACY_POLICY_URL } from '@/src/legal';
import { billingText } from '@/src/billingText';
import { TrialTimeline } from '@/src/components/GrowthCards';
import { prayerTutorialText } from '@/src/prayerTutorialText';
import type { BillingPlan } from '../../modules/azam-billing/src';
import { Avatar } from '@/src/components/Avatar';
import { AdhanVolumeRow } from '@/src/components/AdhanVolume';
import { pauseAdhanPreview, playAdhanPreview, resumeAdhanPreview, stopAdhan, useAdhanPreviewState, type AdhanPreviewState } from '@/src/components/AdhanPlayer';
import { blocker, getNativeAlarmTimingStatus, isNativeBlockerModuleAvailable, isSystemBlockerIncluded } from '@/src/blocker';
import { Art, Badge, Button, Card, Icon, IconBox, Page, Section, T, Tap, Toggle } from '@/src/components/ui';
import { DevProToggle } from '@/src/components/DevTools';
import { setUserMotionSaver, useDecorLoops, useMotionSaver } from '@/src/lite';

/**
 * "Hemat animasi": the user's own switch to stop the decorative loops. It also turns on by itself with the phone's
 * Battery Saver, "Remove animations" or on a low-end phone; the line under it says so. The switch shows only the
 * user's choice, so turning it off never looks broken while Battery Saver keeps decorations still.
 */
function MotionSaverRow() {
  const s = useStyles(); const { t } = useI18n(); const saver = useMotionSaver();
  const why = saver.battery ? t('ui4.saver.battery') : saver.system ? t('ui4.saver.system') : saver.lowEnd ? t('ui4.saver.lowEnd') : '';
  return <View style={s.settingRow} testID="settings-motion-saver"><IconBox name="lotus" size={40} icon={19} /><View style={{ flex: 1 }}><T size={13} weight="600">{t('ui4.saver.title')}</T>
    <T size={10} muted testID="settings-motion-saver-note">{saver.user ? t('ui4.saver.on') : why ? t('ui4.saver.auto', { why }) : t('ui4.saver.off')}</T></View>
    <Toggle testID="settings-motion-saver-switch" value={saver.user} onValueChange={setUserMotionSaver} accessibilityLabel={t('ui4.saver.title')} /></View>;
}

function SettingRow({ icon, title, value, onPress, testID, children, gold }: any) {
  const s = useStyles(); const { colors } = useTheme();
  return <Tap testID={testID} onPress={onPress} style={s.settingRow}><IconBox name={icon} size={40} icon={19} bg={gold ? colors.goldSoft : undefined} color={gold ? colors.goldText : undefined} /><View style={{ flex: 1 }}><T size={13} weight="600">{title}</T>{value && <T size={10} muted>{value}</T>}</View>{children || <Icon name="chevron-forward" color={colors.muted} size={17} />}</Tap>;
}
const backdropFileName = () => `backdrop-${Date.now()}.jpg`;
/** Page theme: illustrated scenes (Langit free, the rest Pro), "by time", and the user's own photo. */
function BackdropPicker() {
  const { settings, go, notify } = useApp(); const { t } = useI18n(); const { scheme, colors } = useTheme(); const s = useStyles();
  const pro = hasPro(settings); const current = useBackdrop(); const photo = useBackdropPhoto();
  const [busy, setBusy] = useState(false);
  const pickPhoto = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const ImagePicker = await import('expo-image-picker');
      // Android's system photo picker needs no storage permission.
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [9, 16], quality: 0.85 });
      const picked = result.canceled ? null : result.assets?.[0]?.uri;
      if (!picked) return;
      let uri = picked;
      if (Platform.OS !== 'web') {
        // Keep a private copy: the picker's cache file can be cleaned up by Android at any time.
        const fs = await import('expo-file-system/legacy');
        uri = `${fs.documentDirectory}${backdropFileName()}`;
        await fs.copyAsync({ from: picked, to: uri });
        if (photo?.uri && photo.uri !== uri) void fs.deleteAsync(photo.uri, { idempotent: true }).catch(() => {});
      }
      await setBackdropPhoto({ uri, level: photo?.level || 'medium' });
      await chooseBackdrop('foto');
    } catch { notify(t('ui9.bd.pickFailed')); } finally { setBusy(false); }
  };
  const pick = (id: BackdropId) => {
    if (id !== 'langit' && !pro) { notify(t('pro.needTrial')); go('pro'); return; }
    if (id === 'foto' && (!photo || current === 'foto')) { void pickPhoto(); return; }
    void chooseBackdrop(id);
  };
  const setLevel = (level: PhotoLevel) => { if (photo) void setBackdropPhoto({ ...photo, level }); };
  return <View style={s.themeBlock} testID="settings-backdrop">
    <View style={s.themeHead}><IconBox name="palette" size={40} bg={pro ? undefined : colors.goldSoft} />
      <View style={{ flex: 1 }}><T size={13} weight="600">{t('ui8.bd.title')}</T><T size={10} muted>{pro ? t(`ui8.bd.${current}` as any) : t('ui8.bd.sub')}</T></View></View>
    <View style={s.themeRow}>{BACKDROPS.map(id => {
      const locked = id !== 'langit' && !pro; const on = current === id;
      return <Tap key={id} testID={`settings-backdrop-${id}`} onPress={() => pick(id)} style={s.themeItem}
        accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={t(`ui8.bd.${id}` as any)}>
        <View style={[s.swatchRing, on && { borderColor: colors.gold }]}>
          <BackdropSwatch id={id} scheme={scheme} size={48} photo={photo} />
          {id === 'waktu' && <Image source={ICON3D.clock} style={s.swatchIcon} />}
          {id === 'foto' && !photo && <View style={s.swatchAdd}><Icon name="image-outline" size={20} color={colors.brandDeep} /></View>}
          {locked && <View style={s.swatchLock}><Icon name="lock-closed" size={10} color={colors.goldInk} /></View>}
        </View>
        <T size={10} weight={on ? '800' : '600'} numberOfLines={1} muted={!on}>{t(`ui8.bd.${id}` as any)}</T>
      </Tap>;
    })}</View>
    {scheme === 'dark' && <T size={10} muted testID="settings-backdrop-night-note">{t('ui10.bd.nightNote')}</T>}
    {current === 'foto' && photo && <View style={s.photoControls} testID="settings-backdrop-photo">
      <T size={11} weight="700">{t('ui9.bd.level')}</T>
      <View style={s.levelRow}>{PHOTO_LEVELS.map(level => <Tap key={level} testID={`settings-backdrop-level-${level}`} onPress={() => setLevel(level)} style={[s.levelChip, photo.level === level && s.levelChipOn]}>
        <T size={11} weight="700" color={photo.level === level ? colors.goldInk : colors.onSurface}>{t(`ui9.bd.${level}` as any)}</T></Tap>)}</View>
      <View style={s.levelRow}><T size={10} muted style={{ flex: 1 }}>{t('ui9.bd.photoHint')}</T>
        <Tap testID="settings-backdrop-change" onPress={() => void pickPhoto()} style={s.changePhoto} disabled={busy}><Icon name="image-outline" size={15} color={colors.onActionSoft} /><T size={11} weight="700" color={colors.onActionSoft}>{t('ui9.bd.change')}</T></Tap></View>
    </View>}
  </View>;
}
/** Profile photo picker: contextual permission ask, one retry, then a Settings deep link (never a dead end). */
function ProfilePhoto() {
  const { user, setUser, notify, setModal } = useApp(); const { t } = useI18n(); const s = useStyles(); const { colors } = useTheme();
  const [busy, setBusy] = useState(false); const queryClient = useQueryClient();
  const requireGoogle = () => setModal({ type: 'link-google', title: t('auth.linkGoogleTitle'), reason: 'profile' });
  const pick = async () => {
    if (busy) return;
    if (user.guest) { requireGoogle(); return; }
    const ImagePicker = await import('expo-image-picker');
    // Android uses the system photo picker, which needs no permission; only iOS asks for photo access.
    if (Platform.OS === 'ios') {
      let permission = await ImagePicker.getMediaLibraryPermissionsAsync();
      if (!permission.granted && permission.canAskAgain) permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) { setModal({ type: 'info', title: t('settings.changePhoto'), message: t('settings.photoPermission'), actionTitle: t('settings.openSettings'), action: () => Linking.openSettings() }); return; }
    }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8 });
    if (result.canceled || !result.assets?.[0]) return;
    setBusy(true);
    try {
      const asset = result.assets[0];
      const mimeType = (asset.mimeType || 'image/jpeg').split(';')[0].trim().toLowerCase();
      const extension = mimeType === 'image/jpeg' ? 'jpg' : (mimeType.split('/')[1] || 'jpg');
      const fileName = asset.fileName || `profile-${Date.now()}.${extension}`;
      const next = await uploadPhoto(asset.uri, mimeType, fileName);
      setUser(next); queryClient.invalidateQueries({ queryKey: ['me'] }); notify(t('settings.photoSaved'));
    }
    catch (e: any) { notify(e.message); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (user.guest) { requireGoogle(); return; }
    if (busy) return; setBusy(true);
    try { setUser(await api('/profile/photo', undefined, 'DELETE')); notify(t('settings.photoRemoved')); } catch (e: any) { notify(e.message); } finally { setBusy(false); }
  };
  return <View style={s.photoCol}>
    <Tap testID="settings-photo-button" onPress={pick} style={s.avatarWrap} accessibilityLabel={user.guest ? t('auth.linkGoogleTitle') : t('settings.changePhoto')}>
      <Avatar name={user.name} photoPath={user.photo_path} size={72} testID="settings-avatar" />
      <View style={s.camBadge}>{busy ? <ActivityIndicator size="small" color={colors.onAction} /> : <Icon name="camera" size={13} color={colors.onAction} />}</View>
    </Tap>
    {user.photo_path && <Tap testID="settings-photo-remove-button" onPress={remove} style={{ minHeight: 32, justifyContent: 'center' }}><T size={10} color={colors.error} weight="600">{t('settings.removePhoto')}</T></Tap>}
  </View>;
}
export function Settings() {
  const { user, settings, updateSettings, setModal, go, uzur, prayerCalc, setShowIntro, requestCheckinTutorial, alarms, notify, notificationPermission, refreshNotificationPermission } = useApp(); const s = useStyles(); const { colors } = useTheme(); const { t, lang } = useI18n();
  const guideText = prayerTutorialText(lang);
  // Google Play's reviewers get a code (App content → Login details): five quick taps on Version open its field.
  const versionTaps = useRef<number[]>([]);
  const openVersion = () => {
    const now = Date.now();
    versionTaps.current = [...versionTaps.current.filter(at => now - at < 4000), now];
    if (versionTaps.current.length >= 5) { versionTaps.current = []; setModal({ type: 'review-access', title: t('ui9.review.title') }); return; }
    setModal({ type: 'info', title: t('ui2.settings.versionTitle'), message: t('ui2.settings.versionMsg') });
  };
  useEffect(() => { void refreshNotificationPermission(); }, [refreshNotificationPermission]);
  const gender = settings.gender === 'wanita' ? t('settings.female') : settings.gender === 'pria' ? t('settings.male') : t('settings.unset');
  const language = LANGUAGES.find(l => l.key === settings.language) || LANGUAGES[0];
  const trial = trialInfo(settings); const pro = hasPro(settings);
  const requireGoogle = () => setModal({ type: 'link-google', title: t('auth.linkGoogleTitle'), reason: 'profile' });
  const nativeModuleAvailable = Platform.OS === 'android' && isNativeBlockerModuleAvailable();
  const fallbackPreviewState = useAdhanPreviewState();
  const [previewSource, setPreviewSource] = useState<'native' | 'fallback' | null>(null);
  const [nativePreviewState, setNativePreviewState] = useState<AdhanPreviewState>('idle');
  const [androidSystemStatus, setAndroidSystemStatus] = useState<{ supported: boolean; enabled: boolean; serviceEnabled: boolean; exactSupported: boolean; exactGranted: boolean } | null>(null);
  const previewState = previewSource === 'native' ? nativePreviewState : previewSource === 'fallback' ? fallbackPreviewState : 'idle';
  useEffect(() => {
    if (!nativeModuleAvailable) return;
    let active = true;
    const sync = async () => {
      try {
        const status = await blocker.getAdhanPreviewStatus();
        if (active) setNativePreviewState(status.active ? (status.playing ? 'playing' : 'paused') : 'idle');
      } catch { /* Older APKs do not expose preview status; the new build does. */ }
    };
    void sync();
    const timer = setInterval(() => void sync(), 600);
    return () => { active = false; clearInterval(timer); };
  }, [nativeModuleAvailable]);
  useEffect(() => {
    if (!nativeModuleAvailable) return;
    let active = true;
    const refresh = async () => {
      const [blockerStatus, alarmStatus] = await Promise.all([
        blocker.getStatus().catch(() => ({ supported: false, enabled: false, serviceEnabled: false })),
        getNativeAlarmTimingStatus().catch(() => ({ supported: false, exactGranted: false, usingExact: false })),
      ]);
      if (active) setAndroidSystemStatus({
        supported: blockerStatus.supported,
        enabled: blockerStatus.enabled,
        serviceEnabled: blockerStatus.serviceEnabled,
        exactSupported: alarmStatus.supported,
        exactGranted: alarmStatus.exactGranted,
      });
    };
    void refresh();
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    return () => { active = false; subscription.remove(); };
  }, [nativeModuleAvailable]);
  const notificationValue = !settings.notifications ? t('settings.notifOff') : notificationPermission === 'granted' ? t('settings.notifGranted') : notificationPermission === 'denied' ? t('settings.notifDenied') : notificationPermission === 'unsupported' ? t('settings.notifUnsupported') : t('settings.notifUndetermined');
  const toggleDark = (v: boolean) => { if (!pro) { notify(t('pro.needTrial')); go('pro'); return; } updateSettings({ dark: v }); };
  const toggleAdhan = async (value: boolean) => {
    if (!value) {
      await stopPreview();
    }
    await updateSettings({ adhan_sound: value });
  };
  const stopPreview = async () => {
    stopAdhan();
    await blocker.stopAdhanPreview().catch(() => {});
    setPreviewSource(null);
    setNativePreviewState('idle');
  };
  /** `prayer` 'Subuh' plays the Subuh adhan; otherwise the adhan of the other four prayers. */
  const testAdhan = async (prayer?: string) => {
    if (!settings.adhan_sound) { notify(t('settings.adhanTestOff')); return; }
    await stopPreview();
    try {
      if (nativeModuleAvailable) {
        await blocker.previewAdhan(prayer);
        setPreviewSource('native');
        setNativePreviewState('playing');
        notify(t('settings.adhanTestNative'));
        return;
      }
    } catch {
      // Expo Go and a native build without the module use the in-app fallback.
    }
    playAdhanPreview(prayer);
    setPreviewSource('fallback');
    notify(t('settings.adhanTestFallback'));
  };
  const pausePreview = async () => {
    if (previewSource === 'native') {
      try { await blocker.pauseAdhanPreview(); setNativePreviewState('paused'); } catch { notify(t('settings.adhanTestFallback')); }
    } else if (previewSource === 'fallback') pauseAdhanPreview();
  };
  const resumePreview = async () => {
    if (previewSource === 'native') {
      try { await blocker.resumeAdhanPreview(); setNativePreviewState('playing'); } catch { notify(t('settings.adhanTestFallback')); }
    } else if (previewSource === 'fallback') resumeAdhanPreview();
  };
  return <Page title={t('settings.title')} subtitle={t('settings.subtitle')}>
    <DevProToggle />
    {user.guest && <Card style={s.groupCard}><SettingRow testID="settings-link-google-button" icon="logo-google" title={t('settings.linkGoogle')} value={t('settings.linkGoogleSub')} onPress={() => setModal({ type: 'link-google', title: t('auth.linkGoogleTitle') })} /></Card>}
    <Card style={s.profile} testID="settings-profile-card"><ProfilePhoto /><View style={{ flex: 1, gap: 2 }}><T size={18} weight="800" testID="settings-user-name">{user.name}</T><T size={11} muted>{user.guest ? t('settings.guest') : user.email}</T><Tap testID="settings-edit-name-button" onPress={user.guest ? requireGoogle : () => setModal({ type: 'profile' })} style={s.editName}><Icon name={user.guest ? 'lock-closed-outline' : 'pencil'} size={12} color={colors.onBrandSecondary} /><T size={11} weight="700" color={colors.onBrandSecondary}>{t('settings.editName')}</T></Tap></View><Badge text={pro ? trial.active ? `PRO · ${trial.daysLeft} ${t('common.days').toUpperCase()}` : 'PRO' : t('ui2.settings.friend')} gold={pro} /></Card>
    <Tap testID="settings-pro-button" style={s.proBanner} onPress={() => go('pro')}><ImageBackground source={IMG.heroBirds} style={s.proBg} imageStyle={{ borderRadius: 26 }}><LinearGradient colors={[colors.heroShade, colors.transparent]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={s.proShade} /><View style={{ flex: 1, gap: 8, padding: 20, maxWidth: '72%' }}><Badge text="AZAM PRO" gold icon="sparkles" light /><T size={19} weight="800" color={colors.heroInk}>{pro ? t('ui9.pro.memberSince') : t('settings.proBanner')}</T><T size={12} weight="800" color={colors.gold}>{pro ? t('ui9.pro.memberLink') : t('settings.proLink')}</T></View></ImageBackground></Tap>
    <View style={s.group}><Section title={t('settings.worship')} /><Card style={s.groupCard}>
      <SettingRow testID="settings-location-button" icon="location-outline" title={t('settings.location')} value={`${settings.city} · Kemenag RI`} onPress={() => setModal({ type: 'location' })} />
      <SettingRow testID="settings-calc-button" icon="compass-outline" title={t('calc.title')} value={`${settings.calc_method && settings.calc_method !== 'auto' ? '' : t('calc.auto') + ' · '}${METHOD_LABEL[(prayerCalc as ResolvedCalc).method]} · ${t(prayerCalc.madhab === 'hanafi' ? 'calc.hanafi' : 'calc.standard')}`} onPress={() => setModal({ type: 'prayer-calc', title: t('calc.title') })} />
      <SettingRow testID="settings-offsets-button" icon="time-outline" title={t('offset.row')} value={Object.keys(settings.prayer_offsets || {}).filter(k => settings.prayer_offsets[k]).length ? t('offset.changed', { n: Object.keys(settings.prayer_offsets).filter(k => settings.prayer_offsets[k]).length }) : t('offset.rowSub')} onPress={() => setModal({ type: 'prayer-offsets', title: t('offset.title') })} />
      <SettingRow testID="settings-uzur-button" icon="leaf-outline" title={t('uzur.title')} value={uzur ? t('uzur.active', { mode: t(`uzur.${uzur.mode}` as any) }) : t('uzur.ask')} onPress={() => setModal({ type: 'uzur', title: t('uzur.title') })} />
      <SettingRow testID="settings-fasting-button" icon="moon-outline" title={t('ui9.fast.title')} value={Array.isArray(settings.fast_kinds) && settings.fast_kinds.length ? t('ui9.fast.activeSub', { n: settings.fast_kinds.length }) : t('ui9.fast.offSub')} onPress={() => setModal({ type: 'fasting', title: t('ui9.fast.title') })} />
      <SettingRow testID="settings-notifications-button" icon="notifications-outline" title={t('settings.notifications')} value={notificationValue} onPress={() => setModal({ type: 'notifications' })} />
      <SettingRow testID="settings-notif-prefs-button" icon="options-outline" title={t('notifp.title')} value={t('notifp.row', { n: (Array.isArray(settings.notif_prayers) ? settings.notif_prayers : [1, 2, 3, 4, 5]).length, sound: t(toneLabelKey(effectiveTone(settings.notif_sound || 'soft', hasPro(settings)))) })} onPress={() => setModal({ type: 'notif-prefs', title: t('notifp.title') })} />
      <View style={s.settingRow}><IconBox name="volume-high-outline" size={40} icon={19} /><View style={{ flex: 1 }}><T size={13} weight="600">{t('settings.adhan')}</T><T size={10} muted>{settings.adhan_sound ? t('settings.adhanOn') : t('settings.adhanOff')}</T></View><Toggle testID="settings-adhan-switch" value={!!settings.adhan_sound} onValueChange={(v) => void toggleAdhan(v)} /></View>
      {settings.adhan_sound && <AdhanVolumeRow testID="settings-adhan-volume" hint />}
      {previewState === 'idle' ? <View style={s.adhanPreviewControls}>
          <Button testID="settings-adhan-test-button" title={t('settings.adhanTest')} icon="play-circle-outline" variant="secondary" size="sm" style={{ flex: 1 }} onPress={() => void testAdhan()} />
          <Button testID="settings-adhan-test-subuh-button" title={t('settings.adhanTestSubuh')} icon="play-circle-outline" variant="secondary" size="sm" style={{ flex: 1 }} onPress={() => void testAdhan('Subuh')} />
        </View>
        : <View style={s.adhanPreviewControls}>
          <Button testID="settings-adhan-pause-button" title={previewState === 'paused' ? t('settings.adhanResume') : t('settings.adhanPause')} icon={previewState === 'paused' ? 'play-circle-outline' : 'pause-circle-outline'} variant="secondary" size="sm" style={{ flex: 1 }} onPress={() => void (previewState === 'paused' ? resumePreview() : pausePreview())} />
          <Button testID="settings-adhan-stop-button" title={t('settings.adhanStop')} icon="stop-circle-outline" variant="danger" size="sm" style={{ flex: 1 }} onPress={() => void stopPreview()} />
        </View>}
      <SettingRow testID="settings-sunnah-button" icon="moon-outline" gold title={t('settings.sunnah')} value={t('settings.sunnahValue', { n: (settings.sunnah_reminders || []).length })} onPress={() => go('sunnah')} />
      <SettingRow testID="settings-hajj-button" icon="hajj" title={t('settings.hajj')} value={t('settings.hajjValue')} onPress={() => go('hajj')} />
      <SettingRow testID="settings-reminder-button" icon="hourglass-outline" title={t('settings.blockBefore')} value={t('settings.blockValue', { n: settings.reminder_minutes })} onPress={() => go('focus')} />
      <SettingRow testID="settings-alarm-button" icon="alarm-outline" title={t('settings.alarm')} value={t('settings.alarmValue', { n: (alarms.data || []).filter((a: any) => a.enabled).length })} onPress={() => go('alarms')} />
      <View style={s.settingRow}><IconBox name="people-outline" size={40} icon={19} /><View style={{ flex: 1 }}><T size={13} weight="600">{t('settings.gender')}</T><T size={10} muted>{gender}</T></View><View style={{ flexDirection: 'row', gap: 6 }}>{[['pria', 'man'], ['wanita', 'woman']].map(([key, icon]) => <Tap key={key} testID={`settings-gender-${key}`} onPress={() => updateSettings({ gender: key })} style={[s.genderBtn, settings.gender === key && s.genderOn]}><Icon name={icon} size={18} color={settings.gender === key ? colors.goldInk : colors.muted} /></Tap>)}</View></View>
    </Card></View>
    {Platform.OS === 'android' && <View style={s.group}><Section title={t('settings.androidGroup')} /><Card style={s.groupCard}>
      <SettingRow testID="settings-accessibility-status" icon="accessibility-outline" title={t('settings.androidAccessibility')} value={!nativeModuleAvailable ? t('settings.androidModuleMissing') : !isSystemBlockerIncluded ? t('settings.androidBlockerExcluded') : !androidSystemStatus ? t('settings.androidChecking') : !androidSystemStatus.supported ? t('settings.androidUnavailable') : androidSystemStatus.serviceEnabled ? (androidSystemStatus.enabled ? t('settings.androidBlockerOn') : t('settings.androidPermissionOnly')) : t('settings.androidPermissionMissing')} onPress={() => { if (nativeModuleAvailable && isSystemBlockerIncluded) void blocker.openAccessibilitySettings().catch(() => Linking.openSettings()); }} />
      <SettingRow testID="settings-exact-alarm-status" icon="alarm-outline" title={t('settings.androidExactAlarm')} value={!nativeModuleAvailable ? t('settings.androidNativeOnly') : !androidSystemStatus ? t('settings.androidChecking') : !androidSystemStatus.exactSupported ? t('settings.androidExactNotRequired') : androidSystemStatus.exactGranted ? t('settings.androidExactGranted') : t('settings.androidExactDenied')} onPress={() => { if (androidSystemStatus?.exactSupported && !androidSystemStatus.exactGranted) void blocker.openExactAlarmSettings().catch(() => Linking.openSettings()); }} />
      {androidSystemStatus?.exactSupported && !androidSystemStatus.exactGranted && <Button testID="settings-exact-alarm-open-button" title={t('settings.androidExactOpen')} icon="time-outline" variant="secondary" size="sm" onPress={() => void blocker.openExactAlarmSettings().catch(() => Linking.openSettings())} />}
      <SettingRow testID="settings-background-guide-button" icon="battery-charging-outline" title={t('settings.androidPowerGuide')} value={t('settings.androidPowerGuideSub')} onPress={() => setModal({ type: 'blocker-health', title: t('health.title') })} />
    </Card></View>}
    <View style={s.group}><Section title={t('settings.display')} /><Card style={s.groupCard}>
      <View style={s.settingRow}><IconBox name="person-circle-outline" size={40} icon={19} /><View style={{ flex: 1 }}><T size={13} weight="600">{t('settings.homePhoto')}</T><T size={10} muted>{!user.photo_path ? t('settings.homePhotoNeed') : settings.home_photo ? t('settings.homePhotoOn') : t('settings.homePhotoOff')}</T></View><Toggle testID="settings-home-photo-switch" value={!!settings.home_photo && !!user.photo_path} disabled={!user.photo_path} onValueChange={(v) => updateSettings({ home_photo: v })} /></View>
      <SettingRow testID="settings-language-button" icon="language-outline" title={t('settings.language')} value={`${language.native} · ${language.label}`} onPress={() => setModal({ type: 'language' })}><View style={s.langPill}><T size={10} weight="800" color={colors.onActionSoft}>{language.flag}</T></View></SettingRow>
      <View style={s.settingRow}><IconBox name="night" size={40} icon={19} bg={pro ? undefined : colors.goldSoft} color={pro ? undefined : colors.goldText} /><View style={{ flex: 1 }}><T size={13} weight="600">{t('settings.dark')}</T><T size={10} muted>{t('settings.darkSub')}</T></View><Toggle testID="settings-dark-theme-switch" value={pro && !!settings.dark} onValueChange={toggleDark} /></View>
      <MotionSaverRow />
      <BackdropPicker />
      <SettingRow testID="settings-ambient-button" icon="rainy-outline" title={t('settings.ambient')} value={t('settings.ambientValue', { r: Math.round(settings.rain_volume * 100), c: Math.round(settings.cat_volume * 100) })} onPress={() => setModal({ type: 'ambient' })} />
      <SettingRow testID="settings-widget-button" icon="grid-outline" title={t('settings.widget')} value={t('ui5.widget.settingsValue')} onPress={() => setModal({ type: 'widget-preview', title: t('ui5.widget.sheetTitle') })} />
      {Platform.OS === 'android' && <SettingRow testID="settings-lock-verse-button" icon="phone-portrait-outline" title={t('ui10.lv.title')} value={t('ui10.lv.row')} onPress={() => setModal({ type: 'lock-verse', title: t('ui10.lv.title') })} />}
      <SettingRow testID="settings-ads-button" icon="megaphone-outline" title={t('settings.ads')} value={t('settings.adsSub')} onPress={() => setModal({ type: 'info', title: t('ui2.settings.adsTitle'), message: metaEnabled ? t('ui9.ads.meta') : t('ui2.settings.adsMsg') })} />
    </Card></View>
    <View style={s.group}><Section title={t('settings.about')} /><Card style={s.groupCard}>
      <SettingRow testID="settings-guide-button" icon="play-circle-outline" title={t('settings.guide')} onPress={() => setShowIntro(true)} />
      <SettingRow testID="settings-checkin-guide-button" icon="hand-left-outline" title={guideText.replay}
        value={guideText.replayHint} onPress={requestCheckinTutorial} />
      <SettingRow testID="settings-privacy-button" icon="privacy" title={t('settings.privacy')} onPress={() => setModal({ type: 'info', title: t('ui2.settings.privacyTitle'), message: metaEnabled ? `${t('ui2.settings.privacyMsg')}\n\n${t('ui9.privacy.meta')}` : t('ui2.settings.privacyMsg'), actionTitle: t('ui9.privacy.full'), action: () => void Linking.openURL(PRIVACY_POLICY_URL) })} />
      <SettingRow testID="settings-credits-button" icon="information-circle" title={t('ui9.credit.title')} onPress={() => setModal({ type: 'info', title: t('ui9.credit.title'), message: t('ui9.credit.msg') })} />
      <SettingRow testID="settings-version-button" icon="information-circle-outline" title={t('settings.version')} value={t('settings.versionSub')} onPress={openVersion} />
    </Card></View>
    <Button testID="settings-logout-button" title={t('settings.logout')} variant="secondary" icon="log-out-outline" onPress={() => setModal({ type: 'logout' })} />
    <Button testID="settings-delete-account-button" title={t('ui9.account.delete')} variant="secondary" size="sm" icon="trash-outline" onPress={() => setModal({ type: 'delete-account', title: t('ui9.account.deleteTitle') })} />
    <T style={{ textAlign: 'center' }} size={10} muted>{t('settings.footer')}</T>
  </Page>;
}

const PLAN_MONTHS = { monthly: 1, semiannual: 6, annual: 12 } as const;

export function Pro() {
  const { settings, proAccess, proAccessLoaded, billing, refreshProStatus, updateSettings, setModal, go, notify } = useApp(); const s = useStyles(); const { colors } = useTheme(); const { t, lang, locale } = useI18n();
  const tx = billingText(lang);
  const trial = trialInfo(settings); const pro = hasPro(settings);
  const [plan, setPlan] = useState<BillingPlan>('annual');
  const [productsLoading, setProductsLoading] = useState(false);
  const [productsError, setProductsError] = useState('');
  const loadOffers = billing.loadOffers;
  useEffect(() => {
    if (!billing.supported || !proAccess.billing_enabled) return;
    let disposed = false;
    void Promise.resolve().then(() => { if (!disposed) setProductsLoading(true); });
    loadOffers().then(() => { if (!disposed) setProductsError(''); }).catch((error: any) => { if (!disposed) setProductsError(error.message); })
      .finally(() => { if (!disposed) setProductsLoading(false); });
    return () => { disposed = true; };
  }, [billing.supported, loadOffers, proAccess.billing_enabled]);
  const offer = selectBillingOffer(billing.offers, plan, !!proAccess.trial_eligible);
  const pending = ['checkout', 'pending', 'verifying', 'retry'].includes(billing.state);
  const purchase = async () => {
    try { await billing.buy(plan); } catch (error: any) { notify(error.message); }
  };
  const expires = proAccess.expires_at ? new Date(proAccess.expires_at).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const shimmer = useSharedValue(0);
  const loops = useDecorLoops();
  useEffect(() => {
    if (!loops) { cancelAnimation(shimmer); shimmer.value = 0; return; }
    shimmer.value = withRepeat(withTiming(1, { duration: 2600, easing: Easing.inOut(Easing.sin) }), -1, true);
  }, [shimmer, loops]);
  const glow = useAnimatedStyle(() => ({ opacity: 0.35 + shimmer.value * 0.45, transform: [{ translateX: -120 + shimmer.value * 240 }] }));
  // Only working Pro benefits are sold; future concepts remain explicitly marked.
  const features = [
    { icon: 'sunnah', title: t('pro.f.sunnah'), text: t('pro.f.sunnahText'), badge: '', action: () => go('sunnah') },
    { icon: 'night', title: t('pro.f.dark'), text: t('pro.f.darkText'), badge: pro && settings.dark ? t('pro.f.darkOn') : '', action: () => pro ? updateSettings({ dark: !settings.dark }) : notify(t('pro.needTrial')) },
    { icon: 'alarm', title: t('settings.alarm'), text: t('home.alarmHint'), badge: '', action: () => go('alarms') },
    { icon: 'rain', title: t('pro.f.sound'), text: PRO_AMBIENTS.map(a => t(a.labelKey)).join(' · '), badge: '', action: () => setModal({ type: 'ambient', title: t('ui5.ambient.title') }) },
    { icon: 'quran', title: tx.download, text: tx.downloadText, badge: '', action: () => go('quran') },
    { icon: 'rakaat', title: t('pro.f.rakaat'), text: t('pro.f.rakaatText'), badge: '', action: () => setModal({ type: 'rakaat-preview', title: t('rakaat.title') }) },
    { icon: 'palette', title: t('ui8.bd.title'), text: (['fajar', 'madinah', 'gurun', 'senja', 'waktu', 'foto'] as const).map(id => t(`ui8.bd.${id}`)).join(' · '), badge: '', action: () => go('settings') },
  ];
  const monthlyBase = selectBillingOffer(billing.offers, 'monthly', false);
  // The 6-month plan shows only once Play offers it (a base plan "semiannual" in Play Console).
  const planOrder = (['annual', 'semiannual', 'monthly'] as const).filter(value => value !== 'semiannual' || !!selectBillingOffer(billing.offers, value, false));
  const money = (micros: number, currency: string) => new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 }).format(Math.round(micros / 1_000_000));
  const compare = [[t('pro.c.basic'), true, true], [t('pro.c.ambient'), true, true], [t('pro.c.sunnah'), false, true], [t('settings.alarm'), false, true], [t('pro.c.dark'), false, true], [t('ui8.bd.title'), false, true], [tx.download, false, true]];
  return <Page title={t('pro.title')} subtitle={t('pro.subtitle')}>
    <ImageBackground source={IMG.heroBirds} style={s.proHero} imageStyle={{ borderRadius: 28 }} testID="pro-hero"><LinearGradient colors={[colors.transparent, colors.overlay, colors.heroShade]} style={s.proShade} />
      <Animated.View pointerEvents="none" style={[s.shimmer, glow]}><LinearGradient colors={[colors.transparent, colors.goldSoft, colors.transparent]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ flex: 1 }} /></Animated.View>
      <View style={{ padding: 20, gap: 8 }}><Badge text={pro ? trial.active ? t('pro.trialBadge', { n: trial.daysLeft }) : tx.active : t('pro.heroBadge')} gold icon="sparkles" light /><T size={30} weight="800" color={colors.heroInk} style={{ letterSpacing: -1, lineHeight: 36 }}>{t('pro.heroTitle')}</T><T size={12} color={colors.heroMuted}>{t('pro.heroText')}</T></View></ImageBackground>
    <Section title={t('ui9.pro.plans')} />
    <View style={s.planList} accessibilityRole="radiogroup">{planOrder.map(value => {
      const base = selectBillingOffer(billing.offers, value, false);
      const perMonth = base && value !== 'monthly' ? money(base.priceMicros / PLAN_MONTHS[value], base.currency) : null;
      // Real Play prices only: the saving is against paying the monthly plan for the same months.
      const save = base && monthlyBase && value !== 'monthly' && base.currency === monthlyBase.currency && monthlyBase.priceMicros > 0
        ? Math.floor((1 - base.priceMicros / (monthlyBase.priceMicros * PLAN_MONTHS[value])) * 100) : 0;
      const selected = plan === value;
      return <Tap key={value} testID={`pro-plan-${value === 'annual' ? 'yearly' : value}`} onPress={() => setPlan(value)} disabled={pending} accessibilityRole="radio" accessibilityState={{ selected }} style={[s.planItem, selected && s.planOn]}>
        <View style={[s.radio, selected && s.radioOn]}>{selected && <View style={s.radioDot} />}</View>
        <View style={{ flex: 1, gap: 3 }}>
          <View style={s.planHead}><T size={15} weight="800">{t(value === 'annual' ? 'pro.yearly' : value === 'semiannual' ? 'ui9.pro.semi' : 'pro.monthly')}</T>
            {value === 'annual' && <View style={s.bestTag}><T size={9} weight="800" color={colors.goldInk}>{t('pro.best')}</T></View>}
            {proAccess.plan === value && pro && <Badge text={t('common.active')} gold />}</View>
          <T size={11} muted numberOfLines={1}>{perMonth ? t('ui9.pro.perMonth', { p: perMonth }) : value === 'annual' ? tx.annual : value === 'semiannual' ? tx.semiannual : tx.monthly}{save > 0 ? ` · ${t('ui9.pro.save', { n: save })}` : ''}</T>
        </View>
        <View style={{ alignItems: 'flex-end' }}><T size={17} weight="800" numberOfLines={1}>{base?.price || (productsLoading ? '…' : '—')}</T>
          <T size={10} muted>{value === 'annual' ? t('trial.perYear') : value === 'semiannual' ? t('ui9.pro.per6') : t('trial.perMonth')}</T></View>
      </Tap>;
    })}</View>
    {pro && <Card style={s.trialCard} testID="pro-status-active"><IconBox name="sparkles" size={44} icon={20} bg={colors.gold} color={colors.goldInk} /><View style={{ flex: 1, gap: 5 }}><T size={14} weight="800">{trial.active ? tx.trial : tx.active}</T><T size={11} muted>{proAccess.auto_renew ? tx.renews : tx.expires}: {expires}</T>{proAccess.source === 'google_play' && !proAccess.auto_renew && <T size={11} muted>{tx.cancelled}</T>}{trial.active && proAccess.auto_renew && <T testID="trial-reminder-note" size={11} muted>{t('trial.activeNote')}</T>}{proAccess.phase === 'grace' && <T size={11} color={colors.goldText}>{tx.grace}</T>}</View></Card>}
    {!pro && ['SUBSCRIPTION_STATE_ON_HOLD', 'SUBSCRIPTION_STATE_PAUSED'].includes(proAccess.state) && <T size={12} muted>{tx.paymentIssue}</T>}
    {!pro && proAccess.expires_at && <T size={12} muted>{tx.ended}</T>}
    {!billing.supported ? <T size={12} muted>{tx.platform}</T> : !proAccess.billing_enabled ? <T size={12} muted>{tx.setup}</T> : <View style={{ gap: 9 }}>
      <Button testID="pro-purchase-button" title={proAccess.source === 'google_play' && pro ? tx.change : offer?.trialDays === 3 ? tx.freeTrial : tx.subscribe} variant="gold" icon="sparkles" loading={productsLoading || billing.state === 'checkout' || billing.state === 'verifying'} disabled={!proAccessLoaded || !offer || pending || (pro && proAccess.source === 'google_play' && proAccess.plan === plan)} onPress={() => void purchase()} />
      {offer?.trialDays === 3 && !pro && <TrialTimeline price={offer.price} plan={plan} />}
      <T size={11} muted>{pro && proAccess.source === 'google_play' ? tx.changeTerms : tx.terms}</T>
      {(!offer || productsError) && <><T size={11} muted>{productsError || tx.unavailable}</T><Button title={t('common.tryAgain')} variant="secondary" size="sm" onPress={() => { setProductsError(''); void loadOffers().catch((error: any) => setProductsError(error.message)); }} /></>}
    </View>}
    {pending && <T size={12} muted accessibilityLiveRegion="polite">{billing.state === 'checkout' ? tx.checkout : billing.state === 'pending' ? tx.pending : billing.state === 'retry' ? tx.retry : tx.verifying}</T>}
    {!!billing.error && <T size={11} color={colors.error}>{billing.error}</T>}
    {billing.supported && <Button testID="pro-restore-button" title={tx.restore} icon="refresh" variant="secondary" disabled={billing.state === 'checkout' || billing.state === 'verifying'} onPress={() => void billing.restore().then(() => refreshProStatus()).catch((error: any) => notify(error.message))} />}
    {proAccess.source === 'google_play' && <Button testID="pro-manage-button" title={tx.manage} icon="open-outline" variant="secondary" onPress={() => void billing.manage().catch((error: any) => notify(error.message))} />}
    <Section title={t('pro.get')} />
    <Card style={s.perkCard}>{features.map((f, i) => <Tap testID={`pro-feature-${i}`} key={f.title} style={[s.perkRow, i > 0 && s.perkDivider]} onPress={f.action}>
      <View style={s.perkTile}><Art name={f.icon} size={30} /></View>
      <View style={{ flex: 1, gap: 2 }}><T size={14} weight="800">{f.title}</T><T size={11} muted numberOfLines={2}>{f.text}</T></View>
      {f.badge ? <T size={10} weight="700" color={colors.goldText}>{f.badge}</T> : null}
      <Icon name="chevron-forward" size={16} color={colors.muted} />
    </Tap>)}</Card>
    <Section title={t('pro.compare')} /><Card style={[s.perkCard]}><View style={[s.compareRow, { backgroundColor: colors.goldSoft }]}><T size={11} weight="800" style={{ flex: 1 }}>{t('pro.feature')}</T><T size={11} weight="800" style={s.compareCol}>{t('pro.free')}</T><T size={11} weight="800" color={colors.goldText} style={s.compareCol}>Pro</T></View>
      {compare.map(([label, free, pro]) => <View key={String(label)} style={s.compareRow}><T size={12} style={{ flex: 1 }}>{label}</T><View style={s.compareCol}><Icon name={free ? 'checkmark-circle' : 'remove-circle-outline'} size={18} color={free ? colors.success : colors.muted} /></View><View style={s.compareCol}><Icon name={pro ? 'checkmark-circle' : 'remove-circle-outline'} size={18} color={colors.goldText} /></View></View>)}</Card>
    <T muted size={11} style={{ textAlign: 'center' }}>{tx.footer}</T>
  </Page>;
}

const useStyles = makeStyles(c => ({
  profile: { flexDirection: 'row', alignItems: 'center', gap: 13, padding: 16 }, photoCol: { alignItems: 'center', gap: 2 }, avatarWrap: { width: 72, height: 72 }, adhanPreviewControls: { flexDirection: 'row', gap: 8 },
  camBadge: { position: 'absolute', right: -2, bottom: -2, width: 26, height: 26, borderRadius: 13, backgroundColor: c.action, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: c.surface },
  editName: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 28, alignSelf: 'flex-start' }, langPill: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, backgroundColor: c.actionSoft },
  proBanner: { borderRadius: 26, overflow: 'hidden' }, proBg: { minHeight: 150, justifyContent: 'center' }, proShade: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 26 },
  themeBlock: { paddingVertical: 12, gap: 12, borderBottomWidth: 1, borderBottomColor: c.divider },
  themeHead: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  themeRow: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 10 },
  themeItem: { alignItems: 'center', gap: 6, width: '25%' },
  swatchAdd: { position: 'absolute', left: 3, top: 3, width: 48, height: 62, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.tile },
  photoControls: { gap: 8, padding: 12, borderRadius: 16, backgroundColor: c.tile, borderWidth: 1, borderColor: c.tileBorder },
  levelRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  levelChip: { flex: 1, minHeight: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface, borderWidth: 1, borderColor: c.border }, levelChipOn: { backgroundColor: c.gold, borderColor: c.gold },
  changePhoto: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 36, paddingHorizontal: 12, borderRadius: 12, backgroundColor: c.actionSoft },
  swatchRing: { padding: 3, borderRadius: 17, borderWidth: 2, borderColor: c.transparent },
  swatchIcon: { position: 'absolute', width: 28, height: 28, left: 13, top: 20 },
  swatchLock: { position: 'absolute', right: -2, top: -2, width: 18, height: 18, borderRadius: 9, backgroundColor: c.gold, alignItems: 'center', justifyContent: 'center' },
  group: { gap: 10 }, groupCard: { paddingVertical: 4, paddingHorizontal: 14 }, settingRow: { flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 70, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.divider },
  genderBtn: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: c.glass, borderWidth: 1, borderColor: c.border }, genderOn: { backgroundColor: c.gold, borderColor: c.gold },
  proHero: { height: 250, borderRadius: 28, justifyContent: 'flex-end', overflow: 'hidden' }, shimmer: { position: 'absolute', top: 0, bottom: 0, width: 160 },
  bestTag: { backgroundColor: c.gold, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  // Solid cards over the picture backdrop: a see-through tint lets the scene show through and reads as dirty.
  trialCard: { flexDirection: 'row', alignItems: 'center', gap: 12, borderColor: c.gold, backgroundColor: c.paper },
  planList: { gap: 10 },
  planItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderRadius: 20, backgroundColor: c.paper, borderWidth: 1.5, borderColor: c.borderStrong },
  planOn: { borderColor: c.gold, borderWidth: 2 },
  planHead: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: c.borderStrong, alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: c.gold }, radioDot: { width: 11, height: 11, borderRadius: 6, backgroundColor: c.gold },
  perkCard: { padding: 0, gap: 0, overflow: 'hidden', borderWidth: 1, borderColor: c.borderStrong },
  perkRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  perkDivider: { borderTopWidth: 1, borderTopColor: c.divider },
  perkTile: { width: 46, height: 46, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: c.tile, borderWidth: 1, borderColor: c.tileBorder },
  compareRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, minHeight: 46, borderBottomWidth: 1, borderBottomColor: c.divider }, compareCol: { width: 54, alignItems: 'center', textAlign: 'center' },
}));
