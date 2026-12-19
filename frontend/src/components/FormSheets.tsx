import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Platform, ScrollView, TextInput, View } from 'react-native';
import * as Location from 'expo-location';
import { RecordingPresets, requestRecordingPermissionsAsync, useAudioPlayer, useAudioPlayerStatus, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { useApp, useModal } from '@/src/AppContext';
import { translate, useI18n } from '@/src/i18n';
import { api } from '@/src/api';
import { fontFor, makeStyles, useTheme } from '@/src/theme';
import { openSettings, requestLocation, requestNotifications } from '@/src/permissions';
import { Alarm, AlarmRepeat, dayShort, describeRepeat, localDay, nextFire, openSystemAlarm, showTime, untilText } from '@/src/alarms';
import { alarmTone, setAlarmTone, type AlarmTone } from '@/src/alarm-tones';
import { alarmSoundTitle, phoneAlarmSoundsAvailable, pickAlarmSound, previewAlarmSound, stopAlarmPreview } from '@/modules/azam-blocker/src';
import { cancelPrayerNotifications } from './PrayerNotifications';
import { Art, Button, Card, Icon, T, Tap } from './ui';
import { blocker } from '@/src/blocker';
import { AccessibilityPermissionGuide } from './AccessibilityPermissionGuide';
import { assignCustomAlarmAudio, createCustomAlarmAudio, deleteCustomAlarmAudio, listCustomAlarmAudios, MAX_CUSTOM_ALARM_AUDIOS, type CustomAlarmAudio, getCustomAlarmAudioForAlarm, updateCustomAlarmAudio } from '@/src/custom-alarm-audio';
import { createAlarmAudioSession } from '@/src/alarm-audio-session';
import { QUIET_SCROLL } from '@/src/scroll';

const TONE_PREVIEW_MS = 10000;
export { InstalledAppPicker as AddAppSheet } from './InstalledAppPicker';

export const CITIES = [
  { name: 'Jakarta', lat: -6.2088, lon: 106.8456 }, { name: 'Bandung', lat: -6.9175, lon: 107.6191 },
  { name: 'Surabaya', lat: -7.2575, lon: 112.7521 }, { name: 'Yogyakarta', lat: -7.7956, lon: 110.3695 },
  { name: 'Makassar', lat: -5.1477, lon: 119.4327 }, { name: 'Banda Aceh', lat: 5.5483, lon: 95.3238 },
];
const MY_CITIES = [
  { name: 'Kuala Lumpur', lat: 3.139, lon: 101.6869 }, { name: 'Johor Bahru', lat: 1.4927, lon: 103.7414 },
  { name: 'George Town', lat: 5.4141, lon: 100.3288 }, { name: 'Kota Kinabalu', lat: 5.9804, lon: 116.0735 },
  { name: 'Kuching', lat: 1.5533, lon: 110.3592 }, { name: 'Singapore', lat: 1.3521, lon: 103.8198 },
];
const AR_CITIES = [
  { name: 'Makkah', lat: 21.3891, lon: 39.8579 }, { name: 'Madinah', lat: 24.5247, lon: 39.5692 },
  { name: 'Riyadh', lat: 24.7136, lon: 46.6753 }, { name: 'Dubai', lat: 25.2048, lon: 55.2708 },
  { name: 'Cairo', lat: 30.0444, lon: 31.2357 }, { name: 'Amman', lat: 31.9454, lon: 35.9284 },
];
const GLOBAL_CITIES = [
  { name: 'London', lat: 51.5072, lon: -0.1276 }, { name: 'New York', lat: 40.7128, lon: -74.006 },
  { name: 'Istanbul', lat: 41.0082, lon: 28.9784 }, { name: 'Karachi', lat: 24.8607, lon: 67.0011 },
  { name: 'Dubai', lat: 25.2048, lon: 55.2708 }, { name: 'Jakarta', lat: -6.2088, lon: 106.8456 },
  { name: 'Kuala Lumpur', lat: 3.139, lon: 101.6869 }, { name: 'Toronto', lat: 43.6532, lon: -79.3832 },
];
/** Quick city choices for the app language; GPS works everywhere. */
export function citiesFor(lang: string) {
  return lang === 'id' ? CITIES : lang === 'ms' ? MY_CITIES : lang === 'ar' ? AR_CITIES : GLOBAL_CITIES;
}
export function LocationSheet() {
  const { settings, updateSettings, setModal, notify, day } = useApp(); const s = useStyles(); const { colors } = useTheme(); const { t } = useI18n();
  const [city, setCity] = useState(settings.city); const [latitude, setLatitude] = useState(String(settings.latitude)); const [longitude, setLongitude] = useState(String(settings.longitude));
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [blocked, setBlocked] = useState(false);
  const save = async (lat: number, lon: number, name: string) => {
    const response = await api(`/prayers?latitude=${lat}&longitude=${lon}&day=${day}`);
    if (await updateSettings({ city: name.trim(), latitude: lat, longitude: lon, timezone: response.data.timezone, location_set: true })) { setModal(null); notify(t('ui1.form.locUpdated', { name })); }
  };
  const gps = async () => {
    setBusy(true); setError('');
    try {
      const permission = await requestLocation();
      if (!permission.granted) { setBlocked(!permission.canAskAgain); setError(t('ui1.form.locPermission')); return; }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      let name = t('ui1.form.myLocation');
      if (Platform.OS !== 'web') { try { const places = await Location.reverseGeocodeAsync(position.coords); name = places[0]?.city || places[0]?.subregion || name; } catch { /* Coordinates remain usable without city lookup. */ } }
      setCity(name); setLatitude(String(position.coords.latitude)); setLongitude(String(position.coords.longitude));
      await save(position.coords.latitude, position.coords.longitude, name);
    } catch (e: any) { setError(e.message || t('ui1.form.locUnread')); } finally { setBusy(false); }
  };
  const manual = async () => {
    const lat = Number(latitude.replace(',', '.')); const lon = Number(longitude.replace(',', '.'));
    if (!city.trim() || !latitude.trim() || !longitude.trim() || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) { setError(t('ui1.form.locInvalid')); return; }
    setBusy(true); setError('');
    try { await save(lat, lon, city); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  return <View style={s.body}><Card style={s.info}><Art name="location-outline" size={34} /><T size={12} muted style={{ flex: 1 }}>{t('ui1.form.locInfo')}</T></Card>
    <Button testID="location-gps-button" title={t('ui1.form.useMyLocation')} icon="locate-outline" variant="secondary" loading={busy} onPress={gps} />
    {blocked && <Button testID="location-open-settings-button" title={t('ui1.form.openSettings')} onPress={() => Platform.OS === 'web' ? setError(t('ui1.form.webLocHint')) : openSettings()} variant="secondary" />}
    <T size={14} weight="700">{t('ui1.form.orPickCity')}</T><View style={s.chipRow}><ScrollView scrollEventThrottle={QUIET_SCROLL} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>{CITIES.map(item => <Tap testID={`location-city-${item.name.toLowerCase().replaceAll(' ', '-')}`} key={item.name} onPress={() => { setCity(item.name); setLatitude(String(item.lat)); setLongitude(String(item.lon)); }} style={[s.chip, city === item.name && s.chipActive]}><T size={11} weight="600" color={city === item.name ? colors.goldInk : colors.onSurfaceTertiary}>{item.name}</T></Tap>)}</ScrollView></View>
    <View style={s.field}><T size={12} weight="600">{t('ui1.form.locName')}</T><TextInput testID="location-city-input" style={s.input} value={city} onChangeText={setCity} maxLength={80} placeholder={t('ui1.form.cityPlaceholder')} placeholderTextColor={colors.muted} /></View>
    <View style={s.twoFields}><View style={s.flexField}><T size={12} weight="600">{t('ui1.form.latitude')}</T><TextInput testID="location-latitude-input" style={s.input} value={latitude} onChangeText={setLatitude} keyboardType="numbers-and-punctuation" placeholder="-6.2088" placeholderTextColor={colors.muted} /></View><View style={s.flexField}><T size={12} weight="600">{t('ui1.form.longitude')}</T><TextInput testID="location-longitude-input" style={s.input} value={longitude} onChangeText={setLongitude} keyboardType="numbers-and-punctuation" placeholder="106.8456" placeholderTextColor={colors.muted} /></View></View>
    {error !== '' && <T testID="location-error" size={12} color={colors.error}>{error}</T>}
    <T size={10} muted>{t('ui1.form.method')}</T>
    <Button testID="location-save-button" title={t('ui1.form.saveLocation')} onPress={manual} loading={busy} />
  </View>;
}

export function NotificationSheet() {
  const { settings, updateSettings, notify, setModal, notificationPermission, refreshNotificationPermission } = useApp(); const s = useStyles(); const { colors } = useTheme(); const { t } = useI18n();
  const [busy, setBusy] = useState(false); const [message, setMessage] = useState(''); const [blocked, setBlocked] = useState(false);
  useEffect(() => { void refreshNotificationPermission(); }, [refreshNotificationPermission]);
  const request = async () => {
    setBusy(true);
    try {
      const result: any = await requestNotifications();
      if (result.unsupported) { await refreshNotificationPermission(); setMessage(t('ui1.form.notifUnsupported')); return; }
      if (result.granted) { await updateSettings({ notifications: true }); await refreshNotificationPermission(); setModal(null); notify(t('ui1.form.notifEnabled')); }
      else { await refreshNotificationPermission(); setBlocked(!result.canAskAgain); setMessage(t('ui1.form.notifDenied')); }
    } catch { await refreshNotificationPermission(); setMessage(t('ui1.form.notifUnavailable')); } finally { setBusy(false); }
  };
  return <View style={s.body}><View style={s.centerIcon}><Art name="notifications-outline" size={60} /></View><T size={23} weight="800" style={s.center}>{t('ui1.form.notifHeadline')}</T><T muted style={s.center}>{t('ui1.form.notifIntro')}</T><Card><T size={12} muted>{t('ui1.form.notifStatus', { state: t(notificationPermission === 'granted' ? 'ui1.form.stateGranted' : notificationPermission === 'denied' ? 'ui1.form.stateDenied' : notificationPermission === 'unsupported' ? 'ui1.form.stateUnsupported' : 'ui1.form.stateUndetermined') })}</T><T size={12} muted>{t('ui1.form.notifSchedule')}</T></Card>
    {message !== '' && <T testID="notification-status-message" size={12} color={colors.onBrandSecondary}>{message}</T>}
    <Button testID="notification-enable-button" title={settings.notifications ? t('ui1.form.notifCheck') : t('ui1.form.notifAllow')} onPress={request} loading={busy} />
    {blocked && <Button testID="notification-open-settings-button" title={t('ui1.form.openSettings')} onPress={openSettings} variant="secondary" />}
    {settings.notifications && <Button testID="notification-disable-button" title={t('ui1.form.notifDisable')} variant="secondary" onPress={async () => { await cancelPrayerNotifications(); await updateSettings({ notifications: false }); setModal(null); }} />}
    <Button testID="notification-skip-button" title={t('ui1.form.notifSkip')} variant="secondary" onPress={() => setModal(null)} />
  </View>;
}

export const DZIKIR = ['Alhamdulillah', 'Masya Allah', 'Ya Rahman, Ya Rahim', 'Subhanallah', 'Allahu Akbar', 'La ilaha illallah', 'Astaghfirullahal ‘adzim', 'Bismillahirrahmanirrahim', 'Hasbunallah wa ni‘mal wakil', 'La hawla wa la quwwata illa billah', 'Allahumma shalli ‘ala Muhammad'];
const ITEM_H = 44;
/** Snapping wheel picker: scroll (or tap an item) to choose hours / minutes — no typing required. */
export function Wheel({ items, value, onChange, testID, pad = true }: { items: number[]; value: number; onChange: (v: number) => void; testID: string; pad?: boolean }) {
  const s = useStyles(); const { colors } = useTheme(); const ref = useRef<ScrollView>(null); const index = Math.max(0, items.indexOf(value));
  useEffect(() => { ref.current?.scrollTo({ y: index * ITEM_H, animated: false }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const settle = (y: number) => { const i = Math.min(items.length - 1, Math.max(0, Math.round(y / ITEM_H))); if (items[i] !== value) onChange(items[i]); };
  return <View style={s.wheel} testID={testID}><View pointerEvents="none" style={s.wheelHighlight} />
    <ScrollView ref={ref} showsVerticalScrollIndicator={false} snapToInterval={ITEM_H} decelerationRate="fast" contentContainerStyle={{ paddingVertical: ITEM_H }} scrollEventThrottle={16}
      onScroll={e => settle(e.nativeEvent.contentOffset.y)} onMomentumScrollEnd={e => settle(e.nativeEvent.contentOffset.y)} onScrollEndDrag={e => settle(e.nativeEvent.contentOffset.y)} nestedScrollEnabled>
      {items.map((item, i) => <Tap key={item} testID={`${testID}-${item}`} haptic={false} onPress={() => { onChange(item); ref.current?.scrollTo({ y: i * ITEM_H, animated: true }); }} style={s.wheelItem}><T size={item === value ? 26 : 18} weight={item === value ? '800' : '500'} color={item === value ? colors.onSurface : colors.muted}>{pad ? String(item).padStart(2, '0') : item}</T></Tap>)}
    </ScrollView></View>;
}
export const REPEATS: { key: AlarmRepeat; label: Parameters<typeof translate>[0]; icon: string }[] = [{ key: 'once', label: 'ui1.alarm.once', icon: 'calendar-outline' }, { key: 'daily', label: 'ui1.alarm.every', icon: 'sunny-outline' }, { key: 'weekly', label: 'ui1.alarm.weekly', icon: 'repeat-outline' }];
const upcomingDates = () => Array.from({ length: 30 }, (_, i) => localDay(new Date(Date.now() + i * 86400000)));
/** Create or edit one alarm: date/time, label, repeat pattern, snooze, and the dzikir phrase. */
export function AlarmFormSheet() {
  const { user } = useApp(); const modal = useModal();
  return <AlarmFormContent key={`${user?.user_id || 'signed-out'}:${modal.alarm?.id || 'new'}`} />;
}
function AlarmFormContent() {
  const { user, saveAlarm, setModal, notify, alarms } = useApp(); const modal = useModal(); const s = useStyles(); const { colors } = useTheme(); const { t, locale } = useI18n();
  const editing: Alarm | undefined = modal.alarm;
  const [hour, setHour] = useState(Number((editing?.time || '04:30').split(':')[0])); const [minute, setMinute] = useState(Number((editing?.time || '04:30').split(':')[1]));
  const [label, setLabel] = useState(editing?.label || t('ui1.form.defaultLabel')); const [repeat, setRepeat] = useState<AlarmRepeat>(editing?.repeat || 'once');
  const [date, setDate] = useState(() => editing?.date || localDay(new Date(Date.now() + 86400000))); const [weekdays, setWeekdays] = useState<number[]>(editing?.weekdays?.length ? editing.weekdays : [1, 2, 3, 4, 5]);
  const [snooze, setSnooze] = useState(editing?.snooze_minutes || 5);
  const [phrase, setPhrase] = useState(editing?.phrase || DZIKIR[0]);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [tone, setTone] = useState<AlarmTone>(alarmTone(editing?.tone)); const [phoneSounds] = useState(() => Platform.OS === 'android' && phoneAlarmSoundsAvailable()); const [toneTitle, setToneTitle] = useState(() => phoneSounds ? alarmSoundTitle(alarmTone(editing?.tone)) : ''); const [tonePlaying, setTonePlaying] = useState(false); const [permission, setPermission] = useState<'granted' | 'missing' | 'blocked' | 'web'>(Platform.OS === 'web' ? 'web' : 'granted');
  const [customAudios, setCustomAudios] = useState<CustomAlarmAudio[]>([]); const [selectedCustomAudioId, setSelectedCustomAudioId] = useState<string | null>(null); const [customAudioName, setCustomAudioName] = useState(''); const [loadedCustomAudioKey, setLoadedCustomAudioKey] = useState<string | null>(null);
  const customAlarmId = editing?.id; const customAudioUserId = user?.user_id; const customAudioKey = customAudioUserId ? `${customAudioUserId}:${customAlarmId || 'new'}` : null; const customAudioLoaded = !customAudioKey || loadedCustomAudioKey === customAudioKey;
  const [audioSession] = useState(createAlarmAudioSession);
  useLayoutEffect(() => { audioSession.open(); return () => audioSession.close(); }, [audioSession]);
  const [audioBusy, setAudioBusy] = useState(false);
  const recording = useRef<{ userId: string; audioId: string | null; name: string } | null>(null);
  const selectedCustomAudio = customAudios.find(audio => audio.id === selectedCustomAudioId) || null;
  // Drafts are temporary; only successfully saved audio is copied to documents.
  const recorder = useAudioRecorder({ ...RecordingPresets.LOW_QUALITY, directory: 'cache' }); const recorderState = useAudioRecorderState(recorder, 250);
  // Keep one hook-owned player. Selecting audio must not run recorder cleanup.
  const customPlayer = useAudioPlayer(null); const customPlayerStatus = useAudioPlayerStatus(customPlayer);
  const customAudioUri = customAudioLoaded ? selectedCustomAudio?.uri || null : null;
  useEffect(() => {
    // Only load a real recording: this expo-audio rejects replace(null), which showed "could not load" on an empty form.
    try { customPlayer.pause(); if (customAudioUri) customPlayer.replace(customAudioUri); }
    catch { void Promise.resolve().then(() => { if (audioSession.active) setError(translate('ui1.form.audioLoadFail')); }); }
    // Expo releases both shared objects. Never call them in an unmount cleanup.
  }, [audioSession, customPlayer, customAudioUri]);
  useLayoutEffect(() => () => {
    // The web hook does not stop MediaRecorder on unmount, unlike native Expo.
    if (Platform.OS !== 'web') return;
    void audioSession.run(async () => {
      try {
        if (recorder.isRecording) await recorder.stop();
        audioSession.trackDraft(recorder.uri);
      } catch { /* No UI updates from a closed form. */ }
    }).then(() => audioSession.discardDrafts()).catch(() => {});
  }, [audioSession, recorder]);
  const changeCustomAudioName = (value: string) => {
    if (audioSession.recordingBusy || recording.current || busy) return;
    audioSession.nextPreview();
    setCustomAudioName(value);
    if (selectedCustomAudioId && value.trim() !== selectedCustomAudio?.name) setSelectedCustomAudioId(null);
  };
  useEffect(() => { if (Platform.OS !== 'web') import('expo-notifications').then(n => n.getPermissionsAsync()).then(p => { if (audioSession.active) setPermission(p.granted ? 'granted' : p.canAskAgain ? 'missing' : 'blocked'); }).catch(() => {}); }, [audioSession]);
  useEffect(() => {
    let active = true;
    if (!customAudioKey || !customAudioUserId) return () => { active = false; };
    void Promise.all([listCustomAlarmAudios(customAudioUserId), customAlarmId ? getCustomAlarmAudioForAlarm(customAudioUserId, customAlarmId) : Promise.resolve(null)]).then(([audios, assigned]) => {
      if (!active) return;
      setCustomAudios(audios);
      const assignedId = assigned && audios.some(audio => audio.id === assigned.id) ? assigned.id : null;
      setSelectedCustomAudioId(assignedId);
      setCustomAudioName(assigned?.name || '');
      setLoadedCustomAudioKey(customAudioKey);
    }).catch(() => { if (active) setLoadedCustomAudioKey(customAudioKey); });
    return () => { active = false; };
  }, [customAudioKey, customAlarmId, customAudioUserId]);
  const chosen = phrase; const time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  const draft = { label: label.trim(), time, repeat, date: repeat === 'once' ? date : null, weekdays: repeat === 'weekly' ? weekdays : [], enabled: editing?.enabled ?? true, phrase: chosen.trim(), snooze_minutes: snooze };
  const preview = nextFire(draft);
  const askPermission = async () => {
    try {
      const result: any = await requestNotifications();
      if (!audioSession.active) return;
      setPermission(result.granted ? 'granted' : result.canAskAgain ? 'missing' : 'blocked');
      if (result.granted) notify(t('ui1.form.permGranted'));
    } catch { if (audioSession.active) setError(t('ui1.form.permCheckFail')); }
  };
  // The alarm rings with the phone's own alarm sounds. "Listen" plays the chosen one in the app for a few seconds.
  const toneTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopTonePreview = () => {
    if (toneTimer.current) clearTimeout(toneTimer.current);
    toneTimer.current = null; stopAlarmPreview(); setTonePlaying(false);
  };
  useLayoutEffect(() => () => { if (toneTimer.current) clearTimeout(toneTimer.current); toneTimer.current = null; stopAlarmPreview(); }, []);
  const listenTone = () => {
    if (!audioSession.active || audioSession.recordingBusy || recording.current || busy) return;
    if (tonePlaying) { stopTonePreview(); return; }
    try { customPlayer.pause(); } catch { /* Released with the form. */ }
    if (!previewAlarmSound(tone, 0.7, false, TONE_PREVIEW_MS)) { setError(t('ui1.form.dzikirPlayFail')); return; }
    setTonePlaying(true);
    toneTimer.current = setTimeout(() => { toneTimer.current = null; setTonePlaying(false); }, TONE_PREVIEW_MS);
  };
  const changeTone = async () => {
    if (!audioSession.active || audioSession.recordingBusy || recording.current || busy) return;
    stopTonePreview();
    const picked = await pickAlarmSound(tone, t('ui10.form.toneTitle'));
    if (!audioSession.active || !picked) return;
    setTone(alarmTone(picked.tone)); setToneTitle(picked.title || '');
  };
  const chooseDzikir = (value: string) => {
    if (audioSession.recordingBusy || recording.current || busy) return;
    setPhrase(value);
  };
  const stopRecording = async () => {
    if (!audioSession.active || audioSession.recordingBusy || !recording.current) return;
    audioSession.clearTimer();
    const take = recording.current;
    let stopped = false;
    setAudioBusy(true);
    try {
      await audioSession.run(async () => {
        if (!audioSession.active) return;
        await recorder.stop();
        stopped = true;
        if (!audioSession.active) return;
        const uri = recorder.uri;
        audioSession.trackDraft(uri);
        if (!uri) throw new Error(t('ui1.audio.fileMissing'));
        const saved = take.audioId
          ? await updateCustomAlarmAudio(take.userId, take.audioId, take.name, uri)
          : await createCustomAlarmAudio(take.userId, take.name, uri);
        audioSession.keepSavedUri(saved.uri);
        if (!audioSession.active) return;
        setCustomAudios(current => take.audioId ? current.map(audio => audio.id === saved.id ? saved : audio) : [...current, saved]);
        setSelectedCustomAudioId(saved.id);
        setCustomAudioName(take.audioId ? saved.name : '');
        notify(take.audioId ? t('ui1.form.recUpdated') : t('ui1.form.recSaved', { name: saved.name }));
      });
    } catch (e: any) {
      if (audioSession.active) {
        // A rejected stop may leave the microphone active. Keep its draft and
        // allow another stop attempt instead of deleting a file still in use.
        try { stopped = !recorder.isRecording; } catch { /* Expo will release on close. */ }
        setError(e.message || t('ui1.form.recSaveFail'));
      }
    }
    finally {
      if (stopped || !audioSession.active) { recording.current = null; await audioSession.discardDrafts(); }
      if (audioSession.active) setAudioBusy(false);
    }
  };
  const recordCustomAudio = async () => {
    if (!audioSession.active || audioSession.recordingBusy || !customAudioLoaded || busy) return;
    if (recording.current) { await stopRecording(); return; }
    if (!customAudioName.trim()) { setError(t('ui1.form.recNameFirst')); return; }
    if (!selectedCustomAudioId && customAudios.length >= MAX_CUSTOM_ALARM_AUDIOS) { setError(t('ui1.form.recMax', { n: MAX_CUSTOM_ALARM_AUDIOS })); return; }
    if (!customAudioUserId) { setError(t('ui1.form.noSession')); return; }
    const take = { userId: customAudioUserId, audioId: selectedCustomAudioId, name: customAudioName };
    setAudioBusy(true);
    try {
      await audioSession.run(async () => {
        const result = await requestRecordingPermissionsAsync();
        if (!audioSession.active) return;
        if (!result.granted) { setError(t('ui1.form.micPerm')); return; }
        stopTonePreview();
        customPlayer.pause();
        setError('');
        await recorder.prepareToRecordAsync();
        if (!audioSession.active) return;
        audioSession.trackDraft(recorder.uri);
        recorder.record();
        recording.current = take;
        audioSession.setTimer(() => { void stopRecording(); });
      });
    } catch {
      await audioSession.discardDrafts();
      if (audioSession.active) setError(t('ui1.form.recStartFail'));
    } finally { if (audioSession.active) setAudioBusy(false); }
  };
  const chooseCustomAudio = (audio: CustomAlarmAudio) => {
    if (!audioSession.active || audioSession.recordingBusy || recording.current || busy) return;
    audioSession.nextPreview(); stopTonePreview();
    setSelectedCustomAudioId(audio.id); setCustomAudioName(audio.name);
  };
  const detachRecording = () => {
    if (!audioSession.active || audioSession.recordingBusy || recording.current || busy) return;
    audioSession.nextPreview();
    try {
      customPlayer.pause();
      setSelectedCustomAudioId(null); setCustomAudioName('');
      notify(t('ui1.form.recDetached'));
    } catch { setError(t('ui1.form.detachFail')); }
  };
  const deleteRecording = async () => {
    if (!audioSession.active || audioSession.recordingBusy || recording.current || busy || !customAudioUserId || !selectedCustomAudioId) return;
    const id = selectedCustomAudioId;
    const request = audioSession.nextPreview();
    setAudioBusy(true);
    try {
      customPlayer.pause();
      await audioSession.run(() => deleteCustomAlarmAudio(customAudioUserId, id));
      if (!audioSession.active) return;
      // Repair local selection before a slow/offline refetch can finish.
      setCustomAudios(current => current.filter(audio => audio.id !== id));
      if (audioSession.isCurrent(request)) { setSelectedCustomAudioId(null); setCustomAudioName(''); }
      notify(t('ui1.form.recDeleted'));
      try { await alarms?.refetch?.(); } catch { /* local cache is already repaired */ }
    } catch { if (audioSession.active) setError(t('ui1.form.deleteFail')); }
    finally { if (audioSession.active) setAudioBusy(false); }
  };
  const toggleCustomAudio = async () => {
    if (!audioSession.active || audioSession.recordingBusy || recording.current || busy || !customAudioLoaded || !selectedCustomAudio?.uri) return;
    const request = audioSession.nextPreview();
    try {
      stopTonePreview();
      await Promise.resolve();
      if (!audioSession.isCurrent(request)) return;
      if (customPlayerStatus.playing) { customPlayer.pause(); return; }
      if (customPlayerStatus.didJustFinish) await customPlayer.seekTo(0);
      if (!audioSession.isCurrent(request)) return;
      customPlayer.play();
    } catch { if (audioSession.isCurrent(request)) setError(t('ui1.form.playFail')); }
  };
  const save = async () => {
    if (!audioSession.active || busy) return;
    if (audioSession.recordingBusy || recording.current) { setError(t('ui1.form.stopFirst')); return; }
    if (!draft.label) { setError(t('ui1.form.nameAlarm')); return; }
    if (!chosen.trim()) { setError(t('ui1.form.pickDzikir')); return; }
    if (repeat === 'weekly' && !weekdays.length) { setError(t('ui1.form.pickDay')); return; }
    if (repeat === 'once' && !preview) { setError(t('ui1.form.timePassed')); return; }
    setBusy(true); setError('');
    try {
      const saved = await saveAlarm({ ...draft, enabled: true, custom_audio_uri: selectedCustomAudio?.uri || null, tone }, editing?.id);
      if (user?.user_id && saved?.id) { await assignCustomAlarmAudio(user.user_id, saved.id, selectedCustomAudioId); await setAlarmTone(user.user_id, saved.id, tone); }
      if (!audioSession.active) return;
      setModal(null); notify(editing ? t('ui1.form.alarmUpdated') : preview ? t('ui1.form.alarmSet', { until: untilText(preview) }) : t('ui1.form.alarmSaved'));
    }
    catch (e: any) { if (audioSession.active) setError(e.message); } finally { if (audioSession.active) setBusy(false); }
  };
  const toClock = async () => { try { await openSystemAlarm(draft); } catch { if (audioSession.active) setError(t('ui1.form.clockFail')); } };
  return <View style={s.body}>
    <View style={s.timeRow}><Wheel testID="alarm-hour-wheel" items={Array.from({ length: 24 }, (_, i) => i)} value={hour} onChange={setHour} /><T size={34} weight="800" style={{ marginTop: 8 }}>:</T><Wheel testID="alarm-minute-wheel" items={Array.from({ length: 60 }, (_, i) => i)} value={minute} onChange={setMinute} /></View>
    <T testID="alarm-time-preview" size={13} weight="700" style={s.center}>{preview ? t('ui1.form.rings', { repeat: describeRepeat(draft).toLowerCase(), time: showTime(time), until: untilText(preview) }) : t('ui1.form.passed', { time: showTime(time) })}</T>
    <View style={s.field}><T size={12} weight="600">{t('ui1.form.alarmName')}</T><TextInput testID="alarm-label-input" style={s.input} value={label} onChangeText={setLabel} maxLength={60} placeholder={t('ui1.form.labelPlaceholder')} placeholderTextColor={colors.muted} /></View>
    <T size={12} weight="600">{t('ui1.form.repeat')}</T>
    <View style={s.segment}>{REPEATS.map(r => <Tap key={r.key} testID={`alarm-repeat-${r.key}`} style={[s.segmentItem, repeat === r.key && s.chipActive]} onPress={() => setRepeat(r.key)} accessibilityState={{ selected: repeat === r.key }}><Icon name={r.icon} size={15} color={repeat === r.key ? colors.goldInk : colors.onSurfaceTertiary} /><T size={12} weight="600" color={repeat === r.key ? colors.goldInk : colors.onSurfaceTertiary}>{t(r.label)}</T></Tap>)}</View>
    {repeat === 'once' && <View style={s.field}><T size={12} weight="600">{t('ui1.form.date')}</T><View style={s.dateRow}><ScrollView scrollEventThrottle={QUIET_SCROLL} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>{upcomingDates().map((d, i) => { const on = d === date; const dt = new Date(`${d}T12:00:00`); return <Tap key={d} testID={`alarm-date-${d}`} style={[s.dateChip, on && s.chipActive]} onPress={() => setDate(d)} accessibilityState={{ selected: on }}><T size={10} weight="600" color={on ? colors.goldInk : colors.onSurfaceTertiary}>{i === 0 ? t('ui1.alarm.today') : i === 1 ? t('ui1.alarm.tomorrow') : dayShort(dt.getDay())}</T><T size={16} weight="800" color={on ? colors.goldInk : colors.onSurface}>{dt.getDate()}</T><T size={9} color={on ? colors.goldInk : colors.muted}>{dt.toLocaleDateString(locale, { month: 'short' })}</T></Tap>; })}</ScrollView></View>
      <T testID="alarm-date-preview" size={11} muted>{new Date(`${date}T12:00:00`).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</T></View>}
    {repeat === 'weekly' && <View style={s.field}><T size={12} weight="600">{t('ui1.form.days')}</T><View style={s.weekRow}>{Array.from({ length: 7 }, (_, i) => { const d = dayShort(i); const on = weekdays.includes(i); return <Tap key={d} testID={`alarm-weekday-${i}`} style={[s.dayChip, on && s.chipActive]} onPress={() => setWeekdays(on ? weekdays.filter(x => x !== i) : [...weekdays, i].sort())} accessibilityState={{ selected: on }}><T size={11} weight="700" color={on ? colors.goldInk : colors.onSurfaceTertiary}>{d}</T></Tap>; })}</View></View>}
    <T size={12} weight="600">{t('ui1.form.snooze')}</T><View style={s.wrapChips}>{[5, 10, 15].map(m => <Tap key={m} testID={`alarm-snooze-${m}`} style={[s.chip, snooze === m && s.chipActive]} onPress={() => setSnooze(m)}><T size={12} weight="600" color={snooze === m ? colors.goldInk : colors.onSurfaceTertiary}>{t('ui1.form.minutes', { n: m })}</T></Tap>)}</View>
    <T weight="700">{t('ui1.form.phraseTitle')}</T><T muted size={11}>{t('ui1.form.phraseHint')}</T>
    <View style={s.wrapChips}>{DZIKIR.map((p, i) => <Tap key={p} testID={`alarm-phrase-${i}`} style={[s.chip, chosen === p && s.chipActive]} onPress={() => chooseDzikir(p)}><T size={12} weight="600" color={chosen === p ? colors.goldInk : colors.onSurfaceTertiary}>{p}</T></Tap>)}</View>
    {editing?.phrase && !DZIKIR.includes(editing.phrase) && phrase === editing.phrase && <Card style={s.info}><Art name="information-circle-outline" size={28} /><T style={{ flex: 1 }} size={11} muted>{t('ui1.form.legacyPhrase', { phrase: editing.phrase })}</T></Card>}
    {phoneSounds && <View style={{ gap: 8 }} testID="alarm-tone-picker">
      <T weight="700">{t('ui10.form.toneTitle')}</T><T muted size={11}>{t('ui10.form.toneHint')}</T>
      <Card style={s.toneCard}><View style={s.toneRow}><Icon name="musical-notes-outline" size={20} color={colors.gold} /><View style={{ flex: 1 }}><T testID="alarm-tone-name" size={14} weight="700" numberOfLines={1}>{toneTitle || t('ui10.tone.phone')}</T><T size={11} muted>{tone ? t('ui10.tone.fromPhone') : t('ui10.tone.phoneDefault')}</T></View></View>
        <View style={s.toneRow}><Button testID="alarm-tone-listen" title={tonePlaying ? t('ui10.tone.stop') : t('ui10.tone.listen')} icon={tonePlaying ? 'stop' : 'play'} variant="secondary" size="sm" style={{ flex: 1 }} onPress={listenTone} />
          <Button testID="alarm-tone-change" title={t('ui10.tone.change')} icon="swap-horizontal" variant="secondary" size="sm" style={{ flex: 1 }} onPress={() => void changeTone()} /></View></Card>
    </View>}
    <View style={{ gap: 8 }}>
      <T size={12} weight="700">{t('ui1.form.myAudios', { n: customAudios.length, max: MAX_CUSTOM_ALARM_AUDIOS })}</T>
      {customAudios.length > 0 ? <View style={s.wrapChips}>{customAudios.map(audio => { const selected = selectedCustomAudioId === audio.id; return <Tap key={audio.id} testID={`alarm-custom-audio-${audio.id}`} style={[s.customChip, selected && s.customChipActive]} onPress={() => chooseCustomAudio(audio)} disabled={busy || audioBusy || recorderState.isRecording}><Icon name="mic-outline" size={14} color={selected ? colors.goldInk : colors.onActionSoft} /><T size={12} weight="700" color={selected ? colors.goldInk : colors.onActionSoft}>{audio.name}</T></Tap>; })}</View> : <T size={11} muted>{t('ui1.form.noRecs', { max: MAX_CUSTOM_ALARM_AUDIOS })}</T>}
    </View>
    <Card style={s.info}>
      <Icon name="mic-outline" size={22} color={colors.onBrandSecondary} />
      <View style={{ flex: 1, gap: 8 }}>
        <T size={12} weight="700">{t('ui1.form.recordOwn')}</T>
        <T size={11} muted>{t('ui1.form.recordInfo')}</T>
        {!customAudioLoaded && <T size={11} color={colors.onBrandSecondary}>{t('ui1.form.loadingRec')}</T>}
        <TextInput testID="alarm-custom-audio-name-input" style={[s.input, s.audioNameInput]} value={customAudioName} onChangeText={changeCustomAudioName} editable={!busy && !audioBusy && !recorderState.isRecording} maxLength={60} placeholder={t('ui1.form.audioNamePlaceholder')} placeholderTextColor={colors.muted} />
        {selectedCustomAudio && <View style={{ gap: 4 }}><T size={11} color={colors.onBrandSecondary}>{t('ui1.form.selectedFor', { name: selectedCustomAudio.name })}</T><T size={10} weight="700" color={colors.brandTertiary}>{t('ui1.form.localDevice')}</T></View>}
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <Button testID="alarm-record-dzikir-button" title={recorderState.isRecording ? t('ui1.form.stopRec', { s: Math.floor(recorderState.durationMillis / 1000) }) : selectedCustomAudio && customAudioName.trim() === selectedCustomAudio.name ? t('ui1.form.rerecord') : t('ui1.form.record')} icon={recorderState.isRecording ? 'stop-circle-outline' : 'mic-outline'} size="sm" onPress={() => void recordCustomAudio()} loading={audioBusy} disabled={busy || !customAudioLoaded} />
          {selectedCustomAudio && <Button testID="alarm-custom-audio-preview-button" title={customPlayerStatus.playing ? t('ui1.form.pauseRec') : t('ui1.form.playRec')} icon={customPlayerStatus.playing ? 'pause' : 'play'} variant="secondary" size="sm" disabled={busy || audioBusy || recorderState.isRecording} onPress={() => void toggleCustomAudio()} />}
        </View>
        {selectedCustomAudio && <View style={{ flexDirection: 'row', gap: 16, flexWrap: 'wrap' }}><Tap testID="alarm-detach-custom-audio-button" disabled={busy || audioBusy || recorderState.isRecording} onPress={detachRecording}><T size={11} weight="700" color={colors.onBrandSecondary}>{t('ui1.form.detach')}</T></Tap><Tap testID="alarm-remove-custom-audio-button" disabled={busy || audioBusy || recorderState.isRecording} onPress={() => void deleteRecording()}><T size={11} weight="700" color={colors.error}>{t('ui1.form.removeDevice')}</T></Tap></View>}
      </View>
    </Card>
    {permission !== 'granted' && permission !== 'web' && <Card style={s.info}><Art name="notifications-outline" size={31} /><View style={{ flex: 1, gap: 8 }}><T size={12} muted>{t('ui1.form.permNeed')}</T>{permission === 'missing' ? <Button testID="alarm-permission-button" title={t('ui1.form.notifAllow')} size="sm" onPress={askPermission} /> : <Button testID="alarm-open-settings-button" title={t('ui1.form.openSettings')} size="sm" variant="secondary" onPress={openSettings} />}</View></Card>}
    {permission === 'web' && <T size={11} muted>{t('ui1.form.webNote')}</T>}
    {error !== '' && <T testID="alarm-form-error" color={colors.error} size={12}>{error}</T>}
    <Button testID="alarm-save-button" title={editing ? t('ui1.form.saveChanges') : t('ui1.form.setAlarm')} icon="alarm-outline" onPress={save} loading={busy} disabled={audioBusy || recorderState.isRecording || !customAudioLoaded} />
    {Platform.OS === 'android' && <Button testID="alarm-system-clock-button" title={t('ui1.form.setClock')} icon="phone-portrait-outline" variant="secondary" onPress={toClock} />}
    {editing && <Button testID="alarm-delete-button" title={t('ui1.form.deleteAlarm')} icon="trash-outline" variant="danger" onPress={() => setModal({ type: 'confirm-alarm-delete', alarm: editing, returnToForm: true, title: t('ui1.form.deleteAlarm') })} disabled={busy} />}
  </View>;
}
export const APP_CATEGORIES: { key: string; icon: string }[] = [{ key: 'Sosmed', icon: 'chatbubbles-outline' }, { key: 'Game', icon: 'game-controller-outline' }, { key: 'Video', icon: 'videocam-outline' }, { key: 'Belanja', icon: 'cart-outline' }, { key: 'Lainnya', icon: 'apps-outline' }];
/** Add any app the user wants to pause — typed manually, or picked from installed apps on Android native builds. */
export function BlockerPermissionSheet() {
  const { setModal, notify } = useApp(); const s = useStyles(); const { colors } = useTheme(); const { t } = useI18n();
  const [status, setStatus] = useState<{ supported: boolean; serviceEnabled: boolean } | null>(null);
  useEffect(() => { void blocker.getStatus().then(setStatus).catch(() => setStatus({ supported: true, serviceEnabled: false })); }, []);
  const openSettings = async () => {
    // Close the sheet while Azam is still in front: tearing the modal down after Android has
    // paused the app left a broken view tree that crashed on return (Xiaomi, Dec 2026).
    setModal(null);
    await new Promise(resolve => setTimeout(resolve, 320));
    try { await blocker.openAccessibilitySettings(); }
    catch { notify(t('ui1.form.blkNotice')); }
  };
  return <View style={s.body} testID="blocker-permission-sheet">
    <View style={s.centerIcon}><Art name="shield-checkmark-outline" size={59} /></View>
    <T size={16} weight="700" style={s.center}>{t('ui1.form.blkTitle')}</T>
    <T size={13} muted style={s.center}>{t('ui1.form.blkBody')}</T>
    <AccessibilityPermissionGuide />
    {status && !status.supported ? <T size={12} color={colors.error} style={s.center}>{t('ui1.form.blkUnsupported')}</T> : <Button testID="blocker-open-accessibility-button" title={t('ui1.form.blkOpen')} icon="settings-outline" loading={!status} onPress={openSettings} />}
    <Button testID="blocker-permission-cancel-button" title={t('ui1.form.blkLater')} variant="secondary" onPress={() => setModal(null)} />
  </View>;
}
const useStyles = makeStyles(c => ({
  body: { gap: 18 }, info: { backgroundColor: c.brandSecondary, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 }, toneCard: { gap: 12, backgroundColor: c.surfaceSecondary }, audioNameInput: { fontSize: 13, paddingHorizontal: 12 }, toneRow: { flexDirection: 'row', alignItems: 'center', gap: 10 }, chipRow: { height: 56, flexShrink: 0, marginVertical: -9 }, chips: { gap: 8, alignItems: 'center', paddingHorizontal: 0 }, chip: { height: 36, flexShrink: 0, paddingHorizontal: 15, borderWidth: 1, borderColor: c.border, backgroundColor: c.glass, justifyContent: 'center', alignItems: 'center', borderRadius: 12 }, chipActive: { backgroundColor: c.gold, borderColor: c.gold }, customChip: { minHeight: 38, flexShrink: 0, paddingHorizontal: 13, borderWidth: 1, borderStyle: 'dashed', borderColor: c.actionSoft, backgroundColor: c.actionSoft, justifyContent: 'center', alignItems: 'center', borderRadius: 19, flexDirection: 'row', gap: 6 }, customChipActive: { backgroundColor: c.gold, borderColor: c.gold }, wrapChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  field: { gap: 8 }, input: { borderWidth: 1, borderColor: c.borderStrong, borderRadius: 15, height: 51, paddingHorizontal: 15, fontFamily: fontFor('500'), fontSize: 14, color: c.onSurface, backgroundColor: c.surface, outlineWidth: 0 }, twoFields: { flexDirection: 'row', gap: 12 }, flexField: { flex: 1, gap: 8 }, center: { textAlign: 'center' }, centerIcon: { width: 90, height: 90, borderRadius: 30, backgroundColor: c.tile, borderWidth: 1, borderColor: c.tileBorder, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginVertical: 10 },
  timeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 }, wheel: { width: 96, height: ITEM_H * 3, borderRadius: 20, backgroundColor: c.glass, borderWidth: 1, borderColor: c.border, overflow: 'hidden' }, wheelHighlight: { position: 'absolute', top: ITEM_H, left: 6, right: 6, height: ITEM_H, borderRadius: 14, backgroundColor: c.brandSecondary, borderWidth: 1, borderColor: c.brandTertiary }, wheelItem: { height: ITEM_H, alignItems: 'center', justifyContent: 'center' },
  segment: { flexDirection: 'row', gap: 8 }, segmentItem: { flex: 1, height: 44, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderColor: c.border, backgroundColor: c.glass },
  dateRow: { height: 72, flexShrink: 0 }, dateChip: { width: 62, height: 68, flexShrink: 0, borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: c.border, backgroundColor: c.glass },
  weekRow: { flexDirection: 'row', gap: 6 }, dayChip: { flex: 1, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: c.border, backgroundColor: c.glass },
}));
