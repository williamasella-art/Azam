import React, { Activity, useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { BlockerHealthSheet, NotificationPrefsSheet, PrayerCalcSheet } from '@/src/components/SetupSheets';
import { InsightShareSheet } from '@/src/components/GrowthCards';
import { CircleSheet } from '@/src/components/PrayerCircle';
import { RakaatSheet } from '@/src/components/RakaatCounter';
import { CheckinDoneSheet } from '@/src/components/CheckinDone';
import { PrayerReminder } from '@/src/components/PrayerReminder';
import { ModalScope, useApp, useNav, useModal } from '@/src/AppContext';
import { fontFor, makeStyles, useTheme } from '@/src/theme';
import { AddAppSheet, AlarmFormSheet, BlockerPermissionSheet, LocationSheet, NotificationSheet } from './FormSheets';
import { AmbientCard } from './AmbientCard';
import { FastingSheet } from './Fasting';
import { AdhanSheet, PrayerDoneSheet } from './AdhanPlayer';
import { DemoOverlay } from './DemoOverlay';
import { AlarmRing } from './AlarmRing';
import { Art, Button, Icon, T, Tap } from './ui';
import { ShareComposer } from './ShareComposer';
import { LevelUpOverlay } from './LevelUp';
import { directionNeedsRestart, LANGUAGES, translate, useI18n } from '@/src/i18n';
import { api } from '@/src/api';
import { formatDateKey } from '@/src/utils/dateKeys';
import { WidgetPrompt, WidgetShowcase } from '@/src/widgets/WidgetShowcase';
import { LockVerseSheet } from '@/src/components/LockVerseSheet';
import { ProWelcomeSheet } from './ProWelcome';
import { PRAYER_TUTORIAL_MODAL } from '@/src/prayer-checkin-tutorial';
import { PrayerCheckinTutorial } from './PrayerCheckinTutorial';
import { CheckinSheet, PrayerOffsetSheet, UzurSheet } from './PrayerStatusSheets';
import { QUIET_SCROLL } from '@/src/scroll';
import { WarmStage } from '@/src/warm-stage';
import { SedekahThanksSheet } from './SedekahThanks';

const STRINGS_ID_MODAL: Record<string, true> = { location: true, notifications: true, 'alarm-form': true, success: true, 'share-verse': true, 'share-progress': true, 'share-badge': true, day: true, ambient: true, adhan: true, 'add-app': true, 'blocker-permission': true, 'widget-preview': true, 'rakaat-preview': true, logout: true, language: true, profile: true };

function AlarmDeleteConfirm() {
  const { removeAlarm, setModal, notify } = useApp(); const modal = useModal();
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const s = useStyles();
  const cancel = () => setModal(modal?.returnToForm ? { type: 'alarm-form', alarm: modal.alarm, title: t('ui3.overlay.editAlarm') } : null);
  const confirm = async () => {
    if (!modal?.alarm?.id || busy) return;
    setBusy(true);
    try { await removeAlarm(modal.alarm.id); setModal(null); notify(t('ui3.overlay.alarmDeleted')); }
    catch (error: any) { notify(error?.message || t('ui3.overlay.alarmDeleteFailed')); setBusy(false); }
  };
  return <View style={s.body} testID="alarm-delete-confirmation">
    <View style={s.verseIcon}><Art name="trash-outline" size={49} /></View>
    <T size={16} weight="700">{t('ui3.overlay.deleteAlarmTitle')}</T>
    <T muted size={13}>{t('ui3.overlay.deleteAlarmBody')}</T>
    <Button testID="alarm-delete-confirm-button" title={t('ui3.overlay.deleteAlarm')} icon="trash-outline" variant="danger" loading={busy} onPress={() => void confirm()} />
    <Button testID="alarm-delete-cancel-button" title={t('common.cancel')} variant="secondary" disabled={busy} onPress={cancel} />
  </View>;
}

/** Play policy: an account can be deleted from inside the app. Server first; local data only after it succeeded. */
function DeleteAccountConfirm() {
  const { deleteAccount, setModal } = useApp();
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const s = useStyles();
  const confirm = async () => {
    if (busy) return;
    setBusy(true); setFailed(false);
    try { await deleteAccount(); }
    catch { setFailed(true); setBusy(false); }
  };
  return <View style={s.body} testID="delete-account-confirmation">
    <View style={s.verseIcon}><Art name="trash-outline" size={49} /></View>
    <T muted size={14}>{t('ui9.account.deleteBody')}</T>
    <T muted size={13}>{t('ui9.account.deletePlay')}</T>
    {failed && <T size={13} weight="700" testID="delete-account-error">{t('ui9.account.deleteFailed')}</T>}
    <Button testID="delete-account-confirm-button" title={t('ui9.account.deleteConfirm')} icon="trash-outline" variant="danger" loading={busy} onPress={() => void confirm()} />
    <Button testID="delete-account-cancel-button" title={t('common.cancel')} variant="secondary" disabled={busy} onPress={() => setModal(null)} />
  </View>;
}

function LanguageSheet() {
  const { settings, updateSettings, setModal, notify } = useApp(); const s = useStyles(); const { colors } = useTheme(); const { t } = useI18n();
  const current = settings?.language || 'id';
  return <View style={s.body} testID="language-sheet"><T muted size={13}>{t('language.hint')}</T>
    {LANGUAGES.map(l => <Tap key={l.key} testID={`language-option-${l.key}`} style={[s.dayRow, current === l.key && { borderColor: colors.gold, backgroundColor: colors.actionSoft }]} onPress={async () => { if (await updateSettings({ language: l.key })) { setModal(null); if (directionNeedsRestart()) notify(translate('lang.restartRtl')); } }}>
      <View style={s.flag}><T size={11} weight="800" color={colors.onBrandSecondary}>{l.flag}</T></View><View style={{ flex: 1 }}><T size={16} weight="700">{l.native}</T><T size={11} muted>{l.label}</T></View><Icon name={current === l.key ? 'radio-button-on' : 'radio-button-off'} color={current === l.key ? colors.gold : colors.borderStrong} />
    </Tap>)}
  </View>;
}
function ProfileSheet() {
  const { user, setUser, setModal, notify } = useApp(); const s = useStyles(); const { t } = useI18n();
  const [name, setName] = useState(user.name); const [saving, setSaving] = useState(false);
  const save = async () => {
    if (user.guest) { setModal({ type: 'link-google', title: t('auth.linkGoogleTitle'), reason: 'profile' }); return; }
    if (!name.trim()) return; setSaving(true);
    try { setUser(await api('/profile', { name: name.trim() }, 'PUT')); setModal(null); } catch (e: any) { notify(e.message); } finally { setSaving(false); }
  };
  return <View style={s.body} testID="profile-sheet"><T muted size={13}>{t('settings.editName')}</T>
    <TextInput testID="profile-name-input" value={name} onChangeText={setName} maxLength={60} style={s.input} placeholder={t('settings.editName')} returnKeyType="done" onSubmitEditing={save} autoFocus />
    <Button testID="profile-save-button" title={t('common.save')} icon="checkmark" loading={saving} disabled={!name.trim()} onPress={save} />
  </View>;
}

/** Google Play review: a code set only on the server unlocks Pro for 30 days (see /api/review-access). */
function ReviewAccessSheet() {
  const { setModal, notify, refreshProStatus } = useApp(); const s = useStyles(); const { t } = useI18n();
  const [code, setCode] = useState(''); const [saving, setSaving] = useState(false);
  const submit = async () => {
    if (!code.trim() || saving) return; setSaving(true);
    try { await api('/review-access', { code: code.trim() }, 'POST', 15000, { fresh: true }); await refreshProStatus(); setModal(null); notify(t('ui9.review.done')); }
    catch (e: any) { notify(e?.message || t('ui9.review.failed')); }
    finally { setSaving(false); }
  };
  return <View style={s.body} testID="review-access-sheet"><T muted size={13}>{t('ui9.review.hint')}</T>
    <TextInput testID="review-access-input" value={code} onChangeText={setCode} maxLength={40} autoCapitalize="characters" autoCorrect={false} style={s.input} placeholder={t('ui9.review.placeholder')} returnKeyType="done" onSubmitEditing={() => void submit()} autoFocus />
    <Button testID="review-access-submit" title={t('ui9.review.submit')} icon="checkmark" loading={saving} disabled={!code.trim()} onPress={() => void submit()} />
  </View>;
}

export function Toast() {
  const { toast, settings } = useApp(); const modal = useModal(); const { screen } = useNav(); const s = useStyles(); const insets = useSafeAreaInsets(); if (!toast) return null;
  const aboveTabs = !modal && settings?.onboarded && ['home', 'qibla', 'quran', 'focus', 'progress'].includes(screen);
  return <View testID="app-toast" accessibilityLiveRegion="polite" style={[s.toast, { bottom: (aboveTabs ? 100 : 24) + insets.bottom }]}><T size={12} style={s.toastText}>{toast}</T></View>;
}
function DaySheet() {
  const { progress, checkin, checking, day, settings, pendingCheckins, checkinSyncState } = useApp(); const modal = useModal(); const s = useStyles(); const { colors } = useTheme(); const { t, locale, prayer } = useI18n();
  const names = (modal.date === day ? progress.data?.today : progress.data?.calendar?.[modal.date]) || [];
  return <View style={s.body}><T size={14} muted>{formatDateKey(modal.date, settings?.timezone || 'Asia/Jakarta', locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</T><T muted size={12}>{t('ui3.overlay.dayHint')}</T>{checkinSyncState === 'error' && <T size={11} color={colors.error}>{t('ui3.overlay.syncPending')}</T>}{['Subuh', 'Zuhur', 'Asar', 'Magrib', 'Isya'].map(name => { const completed = names.includes(name); const pending = pendingCheckins?.find((item: any) => item.date === modal.date && item.prayer === name); return <Tap testID={`day-checkin-${name.toLowerCase()}`} disabled={checking} key={name} style={s.dayRow} onPress={() => checkin(name, modal.date)}><Icon name={completed ? 'checkmark-circle' : 'ellipse-outline'} color={completed ? colors.success : colors.borderStrong} /><View style={{ flex: 1, gap: 2 }}><T size={16} weight="600">{prayer(name)}</T><T size={11} muted>{pending ? (pending.completed ? t('ui3.overlay.waitingSync') : t('ui3.overlay.undoWaitingSync')) : completed ? t('ui3.overlay.done') : t('ui3.overlay.notLogged')}</T></View></Tap>; })}</View>;
}
function LinkGoogleSheet() {
  const { linkGoogle, loading, authError, setModal, go } = useApp(); const modal = useModal(); const s = useStyles(); const { colors } = useTheme(); const { t } = useI18n();
  const link = async () => { const forPro = modal.reason === 'pro'; if (await linkGoogle()) { setModal(null); if (forPro) go('pro'); } };
  return <View style={s.body} testID="link-google-sheet">
    <View style={s.verseIcon}><Icon name="logo-google" size={35} color={colors.brandTertiary} /></View>
    <T muted size={15}>{t('auth.linkGoogleBody')}</T>
    {authError ? <T size={12} color={colors.error}>{authError}</T> : null}
    <Button testID="link-google-confirm-button" title={t('auth.linkGoogleButton')} icon="logo-google" variant="paper" loading={loading} onPress={link} />
    <Button testID="link-google-cancel-button" title={t('common.cancel')} variant="secondary" disabled={loading} onPress={() => setModal(null)} />
  </View>;
}
/** Full-screen overlays that keep their own Android window (the blocker demo, a ringing alarm, level-up, the azan reminder). */
const isDemoType = (type?: string) => type === 'blocker' || type === 'alarm' || type === 'levelup' || type === 'prayer-reminder';
// Sheets with a text field keep the Dialog: its window shrinks for the keyboard, while the app's window is edge to edge.
const DIALOG_SHEETS = new Set(['location', 'alarm-form', 'add-app', 'circle', 'profile']);
/** Every other sheet opens in the app's own window (SheetLayer), like the calm sounds (AmbientLayer). */
export const inWindowSheet = (modal: any) => !!modal && modal.type !== 'ambient' && modal.type !== PRAYER_TUTORIAL_MODAL
  && !isDemoType(modal.type) && !DIALOG_SHEETS.has(modal.type);
// Sheets opened again and again (logging a prayer, its share card, a calendar day) stay mounted after their first open,
// each under its own key. The four share sheets are one editor, so its template and toggles stay as last chosen.
const KEEP_SHEET: Record<string, string> = { checkin: 'checkin', checked: 'checked', success: 'share', 'share-verse': 'share', 'share-progress': 'share', 'share-badge': 'share', day: 'day' };
/**
 * Kept sheets with no effects (nothing runs while they are closed) stay laid out once built, even when closed: just
 * below the screen, see-through to touch and TalkBack. Fabric deletes the native views of a display:none subtree (a
 * hidden <Activity>) and creates them again when it shows: ~60 ms of view creation before the check-in sheet could
 * start to slide. The others stay under a hidden <Activity> while closed, so their effects stop.
 */
const STILL_SLOTS = new Set(['checkin', 'checked']);
/**
 * What the still sheets are first built with: once the launch has settled the shell builds them ahead of time (app/index.tsx),
 * parked and hidden, so even the first tap on a prayer only slides the sheet up. Built on that tap instead, the layer and
 * the sheet's views were created while it should already have been moving. A real open replaces its placeholder, and the
 * check-in sheet starts again from that modal's status. `done` builds the undo button too, the fullest form.
 */
const WARM_SHEETS: Record<string, any> = {
  checkin: { type: 'checkin', title: '', prayer: 'Zuhur', date: '', done: true, current: { status: 'ontime' } },
  checked: { type: 'checked', prayer: 'Zuhur', status: 'ontime', date: '' },
};

function useModalTitle(modal: any) {
  const { t } = useI18n();
  return modal ? (modal.title || (modal.type in STRINGS_ID_MODAL ? t(`modal.${modal.type}` as any) : '')) : '';
}

/** The body of a regular sheet, chosen by the modal it sees (the real one, or a kept sheet's own through ModalScope). */
function SheetBody() {
  const { setModal, logout } = useApp(); const modal = useModal(); const s = useStyles(); const { t } = useI18n();
  if (!modal) return null;
  return <>
    {modal.type === 'location' && <LocationSheet />}{modal.type === 'notifications' && <NotificationSheet />}{modal.type === 'alarm-form' && <AlarmFormSheet />}{modal.type === 'fasting' && <FastingSheet />}{modal.type === 'adhan' && <AdhanSheet />}{modal.type === 'prayer-done' && <PrayerDoneSheet />}{modal.type === 'add-app' && <AddAppSheet />}{modal.type === 'blocker-permission' && <BlockerPermissionSheet />}
    {['success', 'share-verse', 'share-progress', 'share-badge'].includes(modal.type) && <ShareComposer />}{modal.type === 'day' && <DaySheet />}{modal.type === 'widget-preview' && <WidgetShowcase />}{modal.type === 'widget-prompt' && <WidgetPrompt />}{modal.type === 'lock-verse' && <LockVerseSheet />}{modal.type === 'pro-welcome' && <ProWelcomeSheet />}{modal.type === 'rakaat-preview' && <RakaatSheet />}
    {modal.type === 'language' && <LanguageSheet />}{modal.type === 'profile' && <ProfileSheet />}
    {modal.type === 'checkin' && <CheckinSheet />}{modal.type === 'checked' && <CheckinDoneSheet />}{modal.type === 'uzur' && <UzurSheet />}{modal.type === 'prayer-offsets' && <PrayerOffsetSheet />}{modal.type === 'prayer-calc' && <PrayerCalcSheet />}{modal.type === 'notif-prefs' && <NotificationPrefsSheet />}{modal.type === 'blocker-health' && <BlockerHealthSheet />}{modal.type === 'insight-share' && <InsightShareSheet />}{modal.type === 'circle' && <CircleSheet />}{modal.type === 'link-google' && <LinkGoogleSheet />}{modal.type === 'confirm-alarm-delete' && <AlarmDeleteConfirm />}{modal.type === 'delete-account' && <DeleteAccountConfirm />}{modal.type === 'review-access' && <ReviewAccessSheet />}{modal.type === 'sedekah-thanks' && <SedekahThanksSheet />}
    {modal.type === 'info' && <View style={s.body}><View style={s.verseIcon}><Art name="information-circle-outline" size={49} /></View><T muted size={15}>{modal.message}</T>{modal.action && <Button testID="info-action-button" title={modal.actionTitle} icon="open-outline" variant="secondary" onPress={() => { setModal(null); modal.action(); }} />}<Button testID="info-dismiss-button" title={t('common.ok')} onPress={() => setModal(null)} /></View>}
    {modal.type === 'logout' && <View style={s.body}><T muted>{t('ui3.overlay.logoutBody')}</T><Button testID="logout-confirm-button" title={t('ui3.overlay.logoutConfirm')} variant="danger" onPress={logout} /><Button testID="logout-cancel-button" title={t('ui3.overlay.logoutStay')} variant="secondary" onPress={() => setModal(null)} /></View>}
  </>;
}

export function GlobalOverlay() {
  const { setModal } = useApp(); const modal = useModal(); const s = useStyles(); const { colors } = useTheme(); const insets = useSafeAreaInsets();
  const isDemo = isDemoType(modal?.type);
  const modalTitle = useModalTitle(modal);
  if (!modal || modal.type === 'ambient' || inWindowSheet(modal)) return null; // those open in the app's own window
  if (modal.type === PRAYER_TUTORIAL_MODAL) return <PrayerCheckinTutorial key={modal.userId}
    userId={modal.userId} prayers={modal.prayers} anchor={modal.anchor}
    onClose={() => setModal((current: any) => current?.type === PRAYER_TUTORIAL_MODAL && current.userId === modal.userId ? null : current)} />;
  // A ringing alarm closes only on its own screen (the dhikr said, or Snooze), never with Back.
  const ringing = modal.type === 'alarm' && !modal.preview;
  return <Modal key={modal.type} visible transparent={!isDemo} animationType={ringing ? 'fade' : 'slide'} onRequestClose={() => { if (!ringing) setModal(null); }} statusBarTranslucent>
    <GestureHandlerRootView style={{ flex: 1 }}>{modal && (isDemo ? (modal.type === 'levelup' ? <LevelUpOverlay /> : modal.type === 'prayer-reminder' ? <PrayerReminder /> : modal.type === 'alarm' ? <AlarmRing key={`${modal.alarm?.id || 'try'}:${modal.preview ? 1 : 0}`} /> : <DemoOverlay key={modal.type} />) : <KeyboardAvoidingView style={s.modalRoot} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <Tap testID="modal-backdrop" onPress={() => setModal(null)} style={s.backdrop}><View /></Tap>
      <View style={[s.sheet, { paddingBottom: insets.bottom + 20, marginTop: insets.top + 16 }]}><View style={s.handle} /><View style={s.sheetHeader}><T size={20} weight="800" style={{ flex: 1 }}>{modalTitle}</T><Tap testID="modal-close-button" style={s.closeButton} onPress={() => setModal(null)}><Icon name="close" size={22} color={colors.onActionSoft} /></Tap></View>
        <ScrollView scrollEventThrottle={QUIET_SCROLL} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={s.sheetContent}>
          <SheetBody />
        </ScrollView>
      </View><Toast />
    </KeyboardAvoidingView>)}</GestureHandlerRootView>
  </Modal>;
}

/** Slides a sheet up from the bottom on the UI thread; `onHidden` runs once it is fully down. */
function useSheetSlide(open: boolean, onHidden: () => void) {
  const { height } = useWindowDimensions();
  const enter = useSharedValue(0);
  useEffect(() => {
    // Opens with a long, soft deceleration (ease-out quint, no overshoot); closes a little quicker, accelerating away.
    if (open) { enter.value = withTiming(1, { duration: 320, easing: Easing.bezier(0.22, 1, 0.36, 1) }); return; }
    enter.value = withTiming(0, { duration: 200, easing: Easing.bezier(0.4, 0, 1, 1) }, done => { if (done) scheduleOnRN(onHidden); });
  }, [enter, onHidden, open]);
  const dim = useAnimatedStyle(() => ({ opacity: enter.value }));
  // From fully below the screen edge (a sheet is at most 92 % tall): at 60 % a tall sheet's top showed at once, then slid.
  // Fully closed, it is also invisible: a closed sheet kept laid out (STILL_SLOTS) sat only one old screen height down,
  // and showed at the foot once the window grew (a foldable opened, split screen). Not drawn while closed, either.
  const slide = useAnimatedStyle(() => ({ opacity: enter.value > 0 ? 1 : 0, transform: [{ translateY: (1 - enter.value) * height * 0.92 }] }));
  return { dim, slide };
}

/**
 * Regular sheets, Telegram-style: they open inside the app's own window instead of a new Android Dialog. On the phone a
 * <Modal> sheet cost ~0.8 s per open (the Dialog, its new window, and every view created again). Here the sheet only
 * slides up; after the first open the layer stays mounted under a hidden <Activity>, and the often-used sheets
 * (KEEP_SHEET) keep their own views too, so opening one again is just showing it. While the prayer-logged sheet is up,
 * the share card is built in the background so "Bagikan kartu" opens at once.
 */
export function SheetLayer({ warm = [] }: { warm?: readonly string[] }) {
  const { setModal } = useApp(); const modal = useModal(); const s = useStyles(); const { colors } = useTheme(); const insets = useSafeAreaInsets();
  const open = inWindowSheet(modal);
  // `last` is the sheet on screen; it stays while the sheet slides down after closing.
  const [last, setLast] = useState<any>(null);
  if (open && last !== modal) setLast(modal);
  const [shown, setShown] = useState(false);
  if (open && !shown) setShown(true);
  const hide = useCallback(() => setShown(false), []);
  const [kept, setKept] = useState<Record<string, any>>({});
  const slot = open ? KEEP_SHEET[modal.type] : undefined;
  if (slot && kept[slot] !== modal) setKept({ ...kept, [slot]: modal });
  // Built ahead of time (see WARM_SHEETS); a sheet opened before its turn keeps its own modal.
  if (warm.some(key => !kept[key])) setKept(current => warm.reduce((next, key) => next[key] ? next : { ...next, [key]: WARM_SHEETS[key] }, current));
  const sharePrayer = open && modal.type === 'checked' ? modal : null;
  useEffect(() => {
    if (!sharePrayer) return undefined;
    // After the slide-up (so it never competes with it), build the share card hidden, ready for "Bagikan kartu".
    const timer = setTimeout(() => setKept(current => current.share?.type === 'success' && current.share.prayer === sharePrayer.prayer && current.share.status === sharePrayer.status
      ? current : { ...current, share: { type: 'success', prayer: sharePrayer.prayer, status: sharePrayer.status } }), 450);
    return () => clearTimeout(timer);
  }, [sharePrayer]);
  const { dim, slide } = useSheetSlide(open, hide);
  const current = open ? modal : last;
  const currentSlot = current ? KEEP_SHEET[current.type] : undefined;
  const title = useModalTitle(current);
  const scroll = useRef<ScrollView>(null);
  useEffect(() => { scroll.current?.scrollTo({ y: 0, animated: false }); }, [current?.type]);
  const close = () => setModal((now: any) => inWindowSheet(now) ? null : now);
  if (!shown && !Object.keys(kept).length) return null;
  const laidOut = Object.keys(kept).some(key => STILL_SLOTS.has(key));
  return <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
    <Activity mode={shown || laidOut ? 'visible' : 'hidden'}>
      <View testID="sheet-layer" style={s.layerRoot} pointerEvents={open ? 'auto' : 'none'}
        importantForAccessibility={open ? 'auto' : 'no-hide-descendants'} accessibilityElementsHidden={!open}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }, dim]} />
        <Tap testID="modal-backdrop" onPress={close} style={s.backdrop}><View /></Tap>
        <Animated.View style={[s.sheet, { paddingBottom: insets.bottom + 20, marginTop: insets.top + 16 }, slide]}><View style={s.handle} /><View style={s.sheetHeader}><T size={20} weight="800" style={{ flex: 1 }}>{title}</T><Tap testID="modal-close-button" style={s.closeButton} onPress={close}><Icon name="close" size={22} color={colors.onActionSoft} /></Tap></View>
          <ScrollView ref={scroll} scrollEventThrottle={QUIET_SCROLL} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={s.sheetContent}>
            {/* collapsable={false}: the wrapper's style flips between parked and not; a flattened plain View would detach and
                re-attach the whole sheet each time. */}
            {Object.keys(kept).map(key => <View key={key} collapsable={false} style={key === currentSlot ? undefined : s.parked} pointerEvents="box-none">
              <Activity mode={STILL_SLOTS.has(key) || (shown && key === currentSlot) ? 'visible' : 'hidden'}><ModalScope value={kept[key]}><SheetBody /></ModalScope></Activity>
            </View>)}
            {shown && current && !currentSlot && <ModalScope value={current}><SheetBody /></ModalScope>}
          </ScrollView>
        </Animated.View>
        {open && <Toast />}
      </View>
    </Activity>
  </View>;
}

// The calm-sounds sheet in the app's own window (see SheetLayer); it keeps its own layer because its cat and sounds
// stay alive the longest. `warm` builds it hidden ahead of time (app/index.tsx warms it after the tabs).
/** `stage`: while the shell warms the sheet up after launch, it is built a few parts per stage (src/warm-stage.tsx);
 *  built in one go it held the UI thread for a 144 ms frame. Once opened it is always whole. */
export function AmbientLayer({ warm = false, stage = Infinity }: { warm?: boolean; stage?: number }) {
  const { setModal } = useApp(); const modal = useModal(); const s = useStyles(); const { colors } = useTheme(); const insets = useSafeAreaInsets(); const { t } = useI18n();
  const open = modal?.type === 'ambient';
  const [made, setMade] = useState(false);
  const [shown, setShown] = useState(false);
  if ((open || warm) && !made) setMade(true);
  if (open && !shown) setShown(true);
  const hide = useCallback(() => setShown(false), []);
  const { dim, slide } = useSheetSlide(open, hide);
  const close = () => setModal((current: any) => current?.type === 'ambient' ? null : current);
  const [opened, setOpened] = useState(false);
  if (open && !opened) setOpened(true);
  if (!made) return null;
  return <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
    <Activity mode={shown ? 'visible' : 'hidden'}>
      <View testID="ambient-layer" style={s.layerRoot} pointerEvents={open ? 'auto' : 'none'}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }, dim]} />
        <Tap testID="modal-backdrop" onPress={close} style={s.backdrop}><View /></Tap>
        <Animated.View style={[s.sheet, { paddingBottom: insets.bottom + 20, marginTop: insets.top + 16 }, slide]}><View style={s.handle} /><View style={s.sheetHeader}><T size={20} weight="800" style={{ flex: 1 }}>{t('modal.ambient' as any)}</T><Tap testID="modal-close-button" style={s.closeButton} onPress={close}><Icon name="close" size={22} color={colors.onActionSoft} /></Tap></View>
          <ScrollView scrollEventThrottle={QUIET_SCROLL} showsVerticalScrollIndicator={false} contentContainerStyle={s.sheetContent}><WarmStage value={opened ? Infinity : stage}><AmbientCard /></WarmStage></ScrollView>
        </Animated.View>
        {open && <Toast />}
      </View>
    </Activity>
  </View>;
}
const useStyles = makeStyles(c => ({
  layerRoot: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  // A kept sheet that is not on screen sits in a 0×0 box (see `parked` in app/index.tsx).
  parked: { position: 'absolute', width: 0, height: 0, overflow: 'hidden' },
  modalRoot: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: c.overlay }, backdrop: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }, sheet: { width: '100%', maxWidth: 560, maxHeight: '92%', minHeight: '50%', backgroundColor: c.surfaceSecondary, borderTopLeftRadius: 30, borderTopRightRadius: 30, overflow: 'hidden', borderTopWidth: 1, borderColor: c.border }, handle: { width: 34, height: 4, backgroundColor: c.borderStrong, borderRadius: 3, alignSelf: 'center', marginTop: 12 }, sheetHeader: { paddingHorizontal: 22, paddingVertical: 14, flexDirection: 'row', gap: 10, alignItems: 'center' }, closeButton: { width: 44, height: 44, borderRadius: 15, backgroundColor: c.actionSoft, justifyContent: 'center', alignItems: 'center' }, sheetContent: { paddingHorizontal: 22, paddingBottom: 22 }, body: { gap: 18 }, center: { textAlign: 'center' },
  verseIcon: { width: 78, height: 78, borderRadius: 27, backgroundColor: c.tile, borderWidth: 1, borderColor: c.tileBorder, justifyContent: 'center', alignItems: 'center', alignSelf: 'center' }, dayRow: { padding: 16, minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 13, backgroundColor: c.surface, borderRadius: 17, borderWidth: 1, borderColor: c.border }, widgetPhone: { padding: 22, borderRadius: 32, alignItems: 'center', gap: 10, minHeight: 355, overflow: 'hidden' }, widgetCard: { backgroundColor: c.overlay, padding: 18, borderRadius: 22, gap: 10, alignItems: 'center', marginTop: 14 }, optionsRow: { flexDirection: 'row', gap: 10 },
  toast: { position: 'absolute', bottom: 24, left: 24, right: 24, padding: 16, backgroundColor: c.surfaceInverse, borderRadius: 17, alignSelf: 'center', maxWidth: 500, pointerEvents: 'none' }, toastText: { color: c.onSurfaceInverse, textAlign: 'center' },
  flag: { width: 40, height: 40, borderRadius: 13, backgroundColor: c.brandSecondary, alignItems: 'center', justifyContent: 'center' },
  input: { borderWidth: 1, borderColor: c.borderStrong, borderRadius: 15, height: 51, paddingHorizontal: 15, fontFamily: fontFor('500'), fontSize: 14, color: c.onSurface, backgroundColor: c.surface, outlineWidth: 0 },
}));
