import { useMinuteValue, zonedMinute } from '@/src/clock';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState, useMemo } from 'react';
import { AppState, Platform } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { whenLaunchPart } from './launch-signal';
import { api, cacheOfflineResponse, dayInZone, onUnauthorized, readCachedResponse, setOfflineUser, setToken, TOKEN_KEY } from './api';
import { signInWithGoogle, signOutGoogle } from './auth/firebase';
import { applyLocalCheckin, applyPendingCheckins, cacheProgress, cacheProgressSummary, enqueueCheckin, loadCachedProgress, loadCachedProgressSummary, readPendingCheckins, syncPendingCheckins, type PendingCheckin, type PrayerName, type DelayReason, type PrayerStatus } from './checkin-offline';
import { applyPendingAlarmMutations, applyPendingSettingsMutation, clearOfflineMutations, enqueueOfflineMutation, readOfflineMutations, syncOfflineMutations } from './offline-mutations';
import { storage } from './utils/storage';
import { setColorScheme } from './theme';
import { loadBackdropChoice, setBackdropAllowed, setBackdropGender } from './backdrop-pref';
import { deviceLanguage, getLanguage, setLanguage, translate, useI18n } from './i18n';
import { playSfx, setSfxEnabled } from './sfx';
import { cancelPrayerFollowup, cancelPrayerNotifications } from './components/PrayerNotifications';
import { getNotificationPermission, type NotificationPermissionStatus } from './permissions';
import { BLOCKER_SCHEDULE_DAYS, blocker as nativeBlocker, checkinId, configureNativeBlocker, isNativeBlocker, scheduleEntries } from './blocker';
import { hasPro } from './pro';
import { clearProAccess, useProAccess } from './pro-access';
import { clearPendingPurchases, useBilling } from './billing';
import { cancelAlarmNotifications, deviceTimezone } from './alarms';
import { cancelSunnahNotifications } from './sunnah-notifications';
import { cancelSedekahReminder } from './sedekah';
import { deleteAllCustomAlarmAudio, getCustomAlarmAudioForAlarm, removeCustomAlarmAudio } from './custom-alarm-audio';
import { DEFAULT_ALARM_TONE, getAlarmTone } from './alarm-tones';
import { PRAYER_TUTORIAL_MODAL } from './prayer-checkin-tutorial';
import { calcQuery, resolvePrayerCalc } from './prayer-method';
import { applyPrayerOffsets, normalizeOffsets, offsetsKey } from './prayer-offsets';
import { localizeEvent } from './islamic-calendar';

export type UzurMode = 'haid' | 'nifas' | 'safar' | 'sakit';

export type ScreenName = 'home' | 'quran' | 'focus' | 'progress' | 'settings' | 'qibla' | 'achievements' | 'pro' | 'reader' | 'hajj' | 'alarms' | 'sunnah' | 'sedekah';
export const MAIN_SCREENS: ScreenName[] = ['home', 'qibla', 'focus', 'quran', 'progress'];
export const INTRO_KEY = 'azam-intro-done';
export const INTRO_PREFS_KEY = 'azam-intro-prefs';
/** On a new account: notifications allowed in the guide also switch the prayer reminders (and their adhan) on. */
async function reminderDefaults(): Promise<{ notifications?: true }> {
  return (await getNotificationPermission().catch(() => 'denied')) === 'granted' ? { notifications: true } : {};
}
export const USER_CACHE_KEY = 'azam-user-cache';
const Context = createContext<any>(null);

const samePending = (a: PendingCheckin[], b: PendingCheckin[]) => a === b || (a.length === b.length && JSON.stringify(a) === JSON.stringify(b));

/** The API path for one day's prayer times under these settings (also its offline cache key). */
const prayersPathFor = (s: any, day: string) => `/prayers?latitude=${s.latitude}&longitude=${s.longitude}&day=${day}${calcQuery(resolvePrayerCalc(s))}`;

type NavState = { screen: ScreenName; routeStack: ScreenName[]; surah: number; readerVerse: number | null };
type NavActions = { go: (next: ScreenName) => void; goBack: () => void; read: (number: number, verse?: number) => void; resetNav: () => void };
const NavStateContext = createContext<NavState>({ screen: 'home', routeStack: [], surah: 1, readerVerse: null });
const NavActionsContext = createContext<NavActions | null>(null);

/**
 * Where the app is (screen, back stack, the surah open in the reader) has its own provider. A tab switch then
 * re-renders only what reads it through useNav(): the app context every screen reads stays the same object, so the
 * kept tabs do not all re-render on every switch (it kept the JS thread busy ~250 ms after each tap).
 */
function NavProvider({ children }: { children: React.ReactNode }) {
  // Screen and back stack move together, so `go`/`goBack` never need the current screen in a closure
  // and keep one identity for the whole session.
  const [nav, setNav] = useState<{ screen: ScreenName; stack: ScreenName[] }>({ screen: 'home', stack: [] });
  const [reading, setReading] = useState<{ surah: number; verse: number | null }>({ surah: 1, verse: null });
  const actions = useMemo<NavActions>(() => {
    const go = (next: ScreenName) => setNav(current => next === current.screen ? current
      : { screen: next, stack: MAIN_SCREENS.includes(next) ? [] : [...current.stack, current.screen] });
    return {
      go,
      goBack: () => setNav(current => ({ screen: current.stack[current.stack.length - 1] || 'home', stack: current.stack.slice(0, -1) })),
      read: (number, verse) => { setReading({ surah: number, verse: verse ?? null }); go('reader'); },
      resetNav: () => setNav({ screen: 'home', stack: [] }),
    };
  }, []);
  const state = useMemo(() => ({ screen: nav.screen, routeStack: nav.stack, surah: reading.surah, readerVerse: reading.verse }), [nav, reading]);
  return <NavActionsContext.Provider value={actions}><NavStateContext.Provider value={state}>{children}</NavStateContext.Provider></NavActionsContext.Provider>;
}
/** The screen on show, the back stack and the surah open in the reader. Re-renders the caller on every navigation. */
export const useNav = () => useContext(NavStateContext);
/** The screen a component is rendered in (set by app/index.tsx): fixed for its life, unlike useNav().screen. */
export const ScreenKey = createContext<ScreenName | null>(null);

const ModalStateContext = createContext<any>(null);
const ModalSetContext = createContext<React.Dispatch<React.SetStateAction<any>>>(() => {});

/**
 * The open sheet or overlay has its own provider too: opening one re-renders only what reads it (useModal), not every
 * screen through the app context. That kept the JS thread busy ~350 ms per sheet, and its commits landed in the middle
 * of the sheet's slide (18–26 ms frames).
 */
function ModalProvider({ children }: { children: React.ReactNode }) {
  const [modal, setModal] = useState<any>(null);
  return <ModalSetContext.Provider value={setModal}><ModalStateContext.Provider value={modal}>{children}</ModalStateContext.Provider></ModalSetContext.Provider>;
}
/** The open sheet or overlay (inside a kept sheet, that sheet's own: see ModalScope). Re-renders the caller when it changes. */
export const useModal = () => useContext(ModalStateContext);

export function AppProvider({ children }: { children: React.ReactNode }) {
  return <NavProvider><ModalProvider><AppCore>{children}</AppCore></ModalProvider></NavProvider>;
}

function AppCore({ children }: { children: React.ReactNode }) {
  const { go, goBack, read, resetNav } = useContext(NavActionsContext)!;
  const { lang } = useI18n();
  const [user, setUser] = useState<any>(null);
  const proAccess = useProAccess(user);
  const billingState = useBilling(user, proAccess.accept);
  // useBilling returns a new object (and `manage` arrow) on every render; keep one per real change.
  const billing = useMemo(() => billingState, [billingState.supported, billingState.offers, billingState.state, billingState.error, // eslint-disable-line react-hooks/exhaustive-deps
    billingState.loadOffers, billingState.buy, billingState.restore]);
  const [loading, setLoading] = useState(true);
  // Today's times as last stored (the seven-day window below keeps them), shown until the server answers,
  // so Home opens with its content instead of a skeleton.
  const [storedPrayers, setStoredPrayers] = useState<{ path: string; data: any } | null>(null);
  const [introDone, setIntroDone] = useState<boolean | null>(null);
  const [showIntro, setShowIntro] = useState(false);
  const [authError, setAuthError] = useState('');
  const [settings, setSettings] = useState<any>(null);
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermissionStatus>('undetermined');
  const settingsRef = useRef<any>(null);
  const [toast, setToast] = useState('');
  const setModal = useContext(ModalSetContext);
  const [checkinTutorialRequest, setCheckinTutorialRequest] = useState<{ userId: string } | null>(null);
  const queryClient = useQueryClient();
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const snoozeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const readingProgressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [blockerSchedule, setBlockerSchedule] = useState<any[]>([]);
  const [blockerScheduleLoading, setBlockerScheduleLoading] = useState(false);
  const [blockerScheduleLoaded, setBlockerScheduleLoaded] = useState(false);
  const [pendingCheckins, setPendingCheckinsState] = useState<PendingCheckin[]>([]);
  // The queue is re-read from storage every 15 s; a fresh but identical array must not re-render the app.
  const setPendingCheckins = useCallback((next: PendingCheckin[]) => setPendingCheckinsState(current => samePending(current, next) ? current : next), []);
  const [checkinSyncState, setCheckinSyncState] = useState<'idle' | 'syncing' | 'pending' | 'error'>('idle');
  const notify = useCallback((text: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(text); toastTimer.current = setTimeout(() => setToast(''), 4200);
  }, []);
  const refreshNotificationPermission = useCallback(async () => {
    const status = await getNotificationPermission();
    setNotificationPermission(status);
    return status;
  }, []);
  const syncOffline = useCallback(async (userId: string) => {
    const queued = await readPendingCheckins(userId);
    // A retry after a failed sync stays 'error' until it actually succeeds: flipping error → syncing → error every 15 s
    // re-rendered the whole app twice per retry (~500 ms of JS each time) while offline with check-ins queued.
    if (queued.length) setCheckinSyncState(current => current === 'error' ? current : 'syncing');
    try {
      const [checkins, mutations] = await Promise.all([syncPendingCheckins(userId), syncOfflineMutations(userId)]);
      const remaining = await readPendingCheckins(userId);
      setPendingCheckins(remaining);
      setCheckinSyncState(checkins.error ? 'error' : remaining.length ? 'pending' : 'idle');
      if (checkins.synced) await queryClient.invalidateQueries({ queryKey: ['progress', userId] });
      if (mutations.synced) {
        await queryClient.invalidateQueries({ queryKey: ['alarms', userId] });
        await queryClient.invalidateQueries({ queryKey: ['sunnah-status', userId] });
      }
      return { checkins, mutations };
    } catch (error) {
      const remaining = await readPendingCheckins(userId);
      setPendingCheckins(remaining);
      setCheckinSyncState(remaining.length ? 'error' : 'idle');
      throw error;
    }
  }, [queryClient, setPendingCheckins]);
  const persistSettings = useCallback(async (userId: string, value: any) => {
    settingsRef.current = value;
    setSettings(value);
    setLanguage(value.language);
    await cacheOfflineResponse('/settings', value);
    await enqueueOfflineMutation(userId, { type: 'settings', key: 'settings', method: 'PUT', path: '/settings', body: value });
    // The local state is authoritative until the network becomes available.
    void syncOffline(userId).catch(() => {});
    return value;
  }, [syncOffline]);
  const applySettings = useCallback(async (userId: string | undefined, fetched: any) => {
    // A settings change still waiting in the offline queue wins over the (older) server copy.
    const value = userId ? applyPendingSettingsMutation(fetched, await readOfflineMutations(userId).catch(() => [])) : fetched;
    settingsRef.current = value; setSettings(value);
    // Before onboarding the stored language is only the server default: keep the phone's language.
    setLanguage(value.onboarded ? value.language : getLanguage());
    return value;
  }, []);
  const loadSettings = useCallback(async (userId?: string) => {
    if (userId) setOfflineUser(userId);
    await applySettings(userId, await api('/settings', undefined, 'GET', 5000));
  }, [applySettings]);
  const accept = useCallback(async (result: any) => {
    setToken(result.session_token);
    setOfflineUser(result.user?.user_id);
    await storage.secureSet(TOKEN_KEY, result.session_token);
    await storage.setItem(USER_CACHE_KEY, result.user as any);
    await loadSettings(result.user?.user_id);
    // Apply preferences captured during the pre-login guide (gender, reminder, location).
    const prefs = await storage.getItem<any>(INTRO_PREFS_KEY, null);
    const seenIntro = !!(await storage.getItem(INTRO_KEY, false));
    if ((prefs || seenIntro) && !settingsRef.current?.onboarded && result.user?.user_id) {
      await persistSettings(result.user.user_id, { ...settingsRef.current, ...(prefs || {}), ...(await reminderDefaults()), language: prefs?.language || getLanguage(), onboarded: true });
    }
    setCheckinTutorialRequest(null);
    setModal((current: any) => current?.type === PRAYER_TUTORIAL_MODAL ? null : current);
    setUser(result.user); resetNav();
  }, [loadSettings, persistSettings, resetNav, setModal]);
  const finishIntro = useCallback(async (prefs: any) => {
    await storage.setItem(INTRO_PREFS_KEY, prefs); await storage.setItem(INTRO_KEY, true);
    setIntroDone(true); setShowIntro(false);
    if (settingsRef.current && user?.user_id) {
      await persistSettings(user.user_id, { ...settingsRef.current, ...prefs, ...(settingsRef.current.onboarded ? {} : await reminderDefaults()), onboarded: true });
    }
  }, [persistSettings, user]);
  useEffect(() => {
    onUnauthorized(() => {
      void nativeBlocker.clearConfig().catch(() => {});
      void storage.getItem<any>(USER_CACHE_KEY, null).then(async cached => {
        if (cached?.user_id) {
          await clearProAccess(cached.user_id); await clearPendingPurchases(cached.user_id);
          await cancelAlarmNotifications(cached.user_id).catch(() => {});
          await cancelSunnahNotifications(cached.user_id).catch(() => {});
          await cancelSedekahReminder(cached.user_id).catch(() => {});
          await cancelPrayerNotifications().catch(() => {});
        }
      });
      setOfflineUser(null); void storage.removeItem(USER_CACHE_KEY);
      setCheckinTutorialRequest(null);
      setModal((current: any) => current?.type === PRAYER_TUTORIAL_MODAL ? null : current);
      setUser(null); setSettings(null); setNotificationPermission('undetermined'); setBlockerSchedule([]); setPendingCheckins([]); setCheckinSyncState('idle'); settingsRef.current = null; queryClient.clear();
    });
    (async () => {
      setIntroDone(!!(await storage.getItem(INTRO_KEY, false)));
      // Set once the app is open on the last known account: the server check below then only refreshes it.
      let openedFromCache = false;
      try {
        const stored = await storage.secureGet(TOKEN_KEY, '');
        if (stored) {
          setToken(stored);
          const cachedUser = await storage.getItem<any>(USER_CACHE_KEY, null);
          if (cachedUser?.user_id) {
            setOfflineUser(cachedUser.user_id);
            // Open at once on the stored account and settings instead of waiting for two server
            // round trips (up to 5 s each on a slow network) behind the launch screen.
            const cachedSettings = await readCachedResponse<any>('/settings');
            if (cachedSettings) {
              const value = await applySettings(cachedUser.user_id, cachedSettings);
              // Today's prayer times too, so Home's very first render already has them.
              const todayPath = prayersPathFor(value, dayInZone(value.timezone));
              const todayStored = await readCachedResponse<any>(todayPath);
              if (todayStored?.data) setStoredPrayers({ path: todayPath, data: todayStored.data });
              setUser(cachedUser); setLoading(false);
              openedFromCache = true;
            }
          }
          try {
            // Opened from the cache: check with the server only once the opening is over, so the
            // refresh (and the re-render it brings) never competes with the launch animation.
            if (openedFromCache) await whenLaunchPart('settled');
            const me = await api('/auth/me', undefined, 'GET', 5000);
            setOfflineUser(me.user_id);
            await storage.setItem(USER_CACHE_KEY, me as any);
            await loadSettings(me.user_id);
            setUser(me);
          } catch (error: any) {
            const status = Number(error?.status || 0);
            if (!cachedUser?.user_id || (status && status < 500)) throw error;
            if (openedFromCache) return;
            // The token is still available locally; use the last known account
            // and settings when the API cannot be reached.
            setOfflineUser(cachedUser.user_id);
            await loadSettings(cachedUser.user_id);
            setUser(cachedUser);
          }
        }
      } catch (e: any) {
        // The server refused the stored session: leave the account opened from the cache too
        // (a 401 has already signed out through onUnauthorized).
        if (openedFromCache) { setUser(null); setSettings(null); settingsRef.current = null; }
        setAuthError(e.message);
      } finally { setLoading(false); }
    })();
    return () => { if (toastTimer.current) clearTimeout(toastTimer.current); if (snoozeTimer.current) clearTimeout(snoozeTimer.current); if (readingProgressTimer.current) clearTimeout(readingProgressTimer.current); };
  }, [applySettings, loadSettings, queryClient, setModal, setPendingCheckins]);
  useEffect(() => {
    // Preserve the preference, but a lapsed entitlement must not keep Pro active.
    setColorScheme(settings?.dark && hasPro({ pro_entitlement: proAccess.entitlement }) ? 'dark' : 'light');
    setBackdropAllowed(hasPro({ pro_entitlement: proAccess.entitlement }));
  }, [settings?.dark, proAccess.entitlement]);
  useEffect(() => { void loadBackdropChoice(); }, []);
  useEffect(() => { setBackdropGender(settings?.gender); }, [settings?.gender]);
  useEffect(() => {
    if (!user?.user_id) return;
    const timer = setTimeout(() => { void refreshNotificationPermission(); }, 0);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void refreshNotificationPermission();
    });
    return () => { clearTimeout(timer); subscription.remove(); };
  }, [user?.user_id, refreshNotificationPermission]);
  const guest = async () => {
    setLoading(true); setAuthError('');
    try { await accept(await api('/auth/guest', {})); } catch (e: any) { setAuthError(e.message); } finally { setLoading(false); }
  };
  const google = async () => {
    setLoading(true); setAuthError('');
    try {
      const result = await signInWithGoogle();
      await accept(await api('/auth/firebase', { id_token: result.idToken }));
    } catch (e: any) { setAuthError(e.message); } finally {
      // Firebase is only the identity proof; Azam's own session is persisted locally.
      try { await signOutGoogle(); } catch { /* Local session remains authoritative. */ }
      setLoading(false);
    }
  };
  const linkGoogle = async () => {
    setLoading(true); setAuthError('');
    try {
      const result = await signInWithGoogle();
      await accept(await api('/auth/firebase/link', { id_token: result.idToken }));
      return true;
    } catch (e: any) { setAuthError(e.message); return false; } finally {
      try { await signOutGoogle(); } catch { /* Local session remains authoritative. */ }
      setLoading(false);
    }
  };
  const updateSettings = async (patch: any) => {
    try {
      if (!user?.user_id || !settingsRef.current) throw new Error(translate('ui3.app.noSession'));
      // Subscription grants and legacy trial dates are never a settings mutation.
      const { pro_preview: _grant, pro_trial_started: _trial, pro_entitlement: _proof, ...safePatch } = patch;
      void _grant; void _trial; void _proof;
      await persistSettings(user.user_id, { ...settingsRef.current, ...safePatch });
      return true;
    } catch (e: any) { notify(e.message); return false; }
  };
  const updateReadingProgress = useCallback((nextSurah: number, nextVerse: number) => {
    if (!user?.user_id || !settingsRef.current) return;
    if (settingsRef.current.last_surah === nextSurah && settingsRef.current.last_verse === nextVerse) return;
    const next = { ...settingsRef.current, last_surah: nextSurah, last_verse: nextVerse };
    settingsRef.current = next;
    setSettings(next);
    void cacheOfflineResponse('/settings', next);
    if (readingProgressTimer.current) clearTimeout(readingProgressTimer.current);
    readingProgressTimer.current = setTimeout(() => {
      const latest = settingsRef.current || next;
      void enqueueOfflineMutation(user.user_id, { type: 'settings', key: 'settings', method: 'PUT', path: '/settings', body: latest })
        .then(() => syncOffline(user.user_id))
        .catch(() => {});
    }, 1000);
  }, [syncOffline, user]);
  const logout = async () => {
    const departingUser = user?.user_id;
    // Capture the authorized logout request before invalidating local ownership.
    const remoteLogout = api('/auth/logout', {}).catch(() => {});
    setToken(''); setUser(null); setSettings(null); settingsRef.current = null; setModal(null); setCheckinTutorialRequest(null);
    if (departingUser) { await clearProAccess(departingUser); await clearPendingPurchases(departingUser); }
    if (snoozeTimer.current) clearTimeout(snoozeTimer.current);
    if (departingUser) { try { await cancelAlarmNotifications(departingUser); } catch { /* Local cleanup continues even if notification APIs fail. */ } }
    if (departingUser) await cancelSunnahNotifications(departingUser).catch(() => {});
    if (departingUser) await cancelSedekahReminder(departingUser).catch(() => {});
    await cancelPrayerNotifications().catch(() => {});
    await remoteLogout;
    try { await signOutGoogle(); } catch { /* Local cleanup always runs. */ }
    try { await nativeBlocker.clearConfig(); } catch { /* Native cleanup is best effort. */ }
    await storage.secureRemove(TOKEN_KEY); await storage.removeItem(USER_CACHE_KEY); setOfflineUser(null);
    setToken(''); setUser(null); setSettings(null); setNotificationPermission('undetermined'); setBlockerSchedule([]); setPendingCheckins([]); setCheckinSyncState('idle'); settingsRef.current = null;
    setModal(null); resetNav(); setColorScheme('light'); setBackdropAllowed(false); setLanguage(deviceLanguage()); queryClient.clear();
  };
  /**
   * Deletes the Azam account on the server (everything tied to it) and then everything of it on this phone.
   * Throws when the server could not delete it, so the dialog can say so and nothing local is lost yet.
   */
  const deleteAccount = async () => {
    const departingUser = user?.user_id;
    if (!departingUser) return;
    await api('/account', undefined, 'DELETE', 30000, { fresh: true });
    await deleteAllCustomAlarmAudio(departingUser).catch(() => {});
    await clearOfflineMutations(departingUser).catch(() => {});
    await storage.removeItem(`alarms-cache:${departingUser}`).catch(() => false);
    await logout();
  };
  // The day from the minute clock (src/clock.ts): this provider re-renders when the date changes, not every minute.
  const day = useMinuteValue(now => dayInZone(settings?.timezone, now));
  const [month, setMonth] = useState(day.slice(0, 7));
  // Follow the calendar across a month boundary unless the user is browsing another month.
  const [monthDay, setMonthDay] = useState(day);
  if (monthDay !== day) {
    setMonthDay(day);
    if (month === monthDay.slice(0, 7) && month !== day.slice(0, 7)) setMonth(day.slice(0, 7));
  }
  const progress = useQuery({
    queryKey: ['progress', user?.user_id, month, day],
    queryFn: async () => {
      let value: any;
      try {
        value = (await api(`/progress?month=${month}`, undefined, 'GET', 5000)).data;
      } catch (error) {
        // A previously fetched snapshot lets the home screen keep showing today's
        // local state while the server is unavailable.
        value = await loadCachedProgress(user.user_id, month);
        if (!value) throw error;
      }
      if (!Array.isArray(value.completed_dates)) {
        const summary = await loadCachedProgressSummary(user.user_id);
        if (summary) {
          value = {
            ...value,
            completed_dates: summary.completedDates,
            streak: summary.streak,
            best: summary.best,
            total: summary.total,
            complete_days: summary.completeDays,
            levels: summary.levels,
          };
        }
      }
      const pending = await readPendingCheckins(user.user_id);
      setPendingCheckins(pending);
      const withPending = applyPendingCheckins(value, pending, day) || value;
      await cacheProgress(user.user_id, month, withPending);
      await cacheProgressSummary(user.user_id, withPending);
      return withPending;
    },
    enabled: !!user,
  });
  // Uzur (haid, nifas, safar, sakit): the server is the source of truth; the override keeps
  // the switch instant while the request and the progress refetch are in flight.
  const [uzurOverride, setUzurOverride] = useState<{ mode: UzurMode; since: string } | null | undefined>(undefined);
  const uzur: { mode: UzurMode; since: string } | null = uzurOverride !== undefined ? uzurOverride : (progress.data?.uzur ?? null);
  const uzurActive = !!uzur;
  const setUzur = async (mode: UzurMode | null) => {
    setUzurOverride(mode ? { mode, since: day } : null);
    try {
      await api('/uzur', { mode }, 'PUT', 8000);
      await queryClient.invalidateQueries({ queryKey: ['progress', user?.user_id] });
      setUzurOverride(undefined);
      return true;
    } catch (error: any) {
      setUzurOverride(undefined);
      notify(error?.status === 404 ? translate('ui3.app.uzurNeedsUpdate') : error?.message || translate('ui3.app.uzurSaveFailed'));
      return false;
    }
  };
  useEffect(() => { setSfxEnabled(settings?.ui_sounds !== false); }, [settings?.ui_sounds]);
  const prayerCalc = resolvePrayerCalc(settings);
  const calcKey = `${prayerCalc.methodId}:${prayerCalc.school}`;
  const calcSuffix = calcQuery(prayerCalc);
  const prayerOffsets = normalizeOffsets(settings?.prayer_offsets);
  const prayerOffsetsKey = offsetsKey(prayerOffsets);
  // Corrections are applied with `select`, so the cached raw times stay untouched.
  const selectPrayers = useCallback((data: any) => applyPrayerOffsets(data, JSON.parse(prayerOffsetsKey)), [prayerOffsetsKey]);
  const prayersPath = settings ? prayersPathFor(settings, day) : '';
  // Stored times for a day or place the startup did not read (after midnight, a new location).
  useEffect(() => {
    if (!prayersPath || storedPrayers?.path === prayersPath) return;
    let live = true;
    void readCachedResponse<any>(prayersPath).then(response => { if (live && response?.data) setStoredPrayers({ path: prayersPath, data: response.data }); });
    return () => { live = false; };
  }, [prayersPath, storedPrayers?.path]);
  const prayers = useQuery({ queryKey: ['prayers', settings?.latitude, settings?.longitude, day, calcKey], queryFn: () => api(prayersPath, undefined, 'GET', 5000).then(r => r.data), enabled: !!settings, select: selectPrayers,
    placeholderData: storedPrayers?.path === prayersPath ? storedPrayers.data : undefined });
  useEffect(() => {
    if (!user?.user_id) return;
    let disposed = false;
    const run = () => { if (!disposed) void syncOffline(user.user_id).catch(() => {}); };
    run();
    const interval = setInterval(run, 15000);
    const appStateSubscription = AppState.addEventListener('change', state => { if (state === 'active') run(); });
    let removeOnlineListener = () => {};
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.addEventListener('online', run);
      removeOnlineListener = () => window.removeEventListener('online', run);
    }
    return () => {
      disposed = true;
      clearInterval(interval);
      appStateSubscription.remove();
      removeOnlineListener();
    };
  }, [user?.user_id, syncOffline]);
  useEffect(() => {
    if (!user?.user_id) return;
    void readPendingCheckins(user.user_id).then(items => {
      setPendingCheckins(items);
      setCheckinSyncState(items.length ? 'pending' : 'idle');
    });
  }, [user?.user_id, setPendingCheckins]);
  const nextDate = new Date(`${day}T12:00:00Z`); nextDate.setUTCDate(nextDate.getUTCDate() + 1);
  const tomorrow = nextDate.toISOString().slice(0, 10);
  const tomorrowPrayers = useQuery({ queryKey: ['prayers', settings?.latitude, settings?.longitude, tomorrow, calcKey], queryFn: () => api(`/prayers?latitude=${settings.latitude}&longitude=${settings.longitude}&day=${tomorrow}${calcSuffix}`, undefined, 'GET', 5000).then(r => r.data), enabled: !!settings, select: selectPrayers });
  // Prime the API cache with one bounded rolling seven-day window. The cache
  // key is stable per user so changing location cannot create a new permanent
  // cache entry on every refresh.
  const prayerLatitude = settings?.latitude;
  const prayerLongitude = settings?.longitude;
  useEffect(() => {
    let disposed = false;
    if (!user?.user_id || prayerLatitude === undefined || prayerLongitude === undefined) {
      void Promise.resolve().then(() => {
        if (disposed) return;
        setBlockerSchedule([]);
        setBlockerScheduleLoading(false);
        setBlockerScheduleLoaded(false);
      });
      return () => { disposed = true; };
    }
    const scheduleCacheKey = `blocker-schedule-cache:${user.user_id}`;
    const legacyScheduleCacheKey = `blocker-schedule-cache:${user.user_id}:${prayerLatitude}:${prayerLongitude}`;
    const loadSchedule = async () => {
      setBlockerScheduleLoading(true);
      setBlockerScheduleLoaded(false);
      const dates = Array.from({ length: BLOCKER_SCHEDULE_DAYS }, (_, offset) => {
        const date = new Date(`${day}T12:00:00Z`);
        date.setUTCDate(date.getUTCDate() + offset);
        return date.toISOString().slice(0, 10);
      });
      const results = await Promise.all(dates.map(async date => {
        if (disposed) return [];
        const response = await api(`/prayers?latitude=${prayerLatitude}&longitude=${prayerLongitude}&day=${date}${calcSuffix}`, undefined, 'GET', 5000).catch(() => null);
        return response ? scheduleEntries(date, applyPrayerOffsets(response.data, JSON.parse(prayerOffsetsKey))) : [];
      }));
      const incoming = results.flat();
      const cachedValue = await storage.getItem<any>(scheduleCacheKey, null);
      const cachedPayload = cachedValue && !Array.isArray(cachedValue) ? cachedValue : null;
      const cached = cachedPayload && cachedPayload.latitude === prayerLatitude && cachedPayload.longitude === prayerLongitude
        && (cachedPayload.offsets || '{}') === prayerOffsetsKey && (cachedPayload.calc || '20:0') === calcKey
        ? cachedPayload.entries
        : Array.isArray(cachedValue) ? cachedValue : await storage.getItem<any>(legacyScheduleCacheKey, []);
      const merged = [...(Array.isArray(cached) ? cached : []), ...incoming].reduce((map, entry) => map.set(entry.id, entry), new Map<string, any>());
      const dateSet = new Set(dates);
      const next = [...merged.values()].filter(entry => dateSet.has(entry?.date));
      if (!disposed) {
        setBlockerSchedule(next);
        void storage.setItem(scheduleCacheKey, { version: 1, latitude: prayerLatitude, longitude: prayerLongitude, offsets: prayerOffsetsKey, calc: calcKey, entries: next } as any).catch(() => {});
        void storage.removeItem(legacyScheduleCacheKey).catch(() => {});
        setBlockerScheduleLoading(false);
        setBlockerScheduleLoaded(true);
      }
    };
    void loadSchedule().catch(() => {
      if (!disposed) {
        setBlockerScheduleLoading(false);
        setBlockerScheduleLoaded(true);
      }
    });
    return () => { disposed = true; };
  }, [day, prayerLatitude, prayerLongitude, prayerOffsetsKey, calcKey, calcSuffix, user?.user_id]);
  useEffect(() => {
    if (!isNativeBlocker || !user || !settings) return;
    // Keep the persisted native scheduler running while the initial cache/API
    // load is still pending. An empty React state is not a request to disable it.
    if (settings.blocker_enabled && !blockerScheduleLoaded && blockerSchedule.length === 0) return;
    // Without progress the check-in list would be empty and re-lock prayers already logged.
    if (!progress.data) return;
    const calendar = { ...(progress.data?.recent || {}), ...(progress.data?.calendar || {}) };
    const completedCheckins = Object.entries(calendar).flatMap(([date, names]) =>
      (Array.isArray(names) ? names : []).map(name => checkinId(date, String(name))),
    );
    if (day && Array.isArray(progress.data?.today)) {
      completedCheckins.push(...progress.data.today.map((name: string) => checkinId(day, name)));
    }
    // Uzur mode pauses the blocker without touching the user's own on/off choice.
    const blockerSettings = uzurActive ? { ...settings, blocker_enabled: false } : settings;
    void configureNativeBlocker(blockerSettings, blockerSchedule, completedCheckins).catch(() => {});
  }, [user, settings, day, progress.data, blockerSchedule, blockerScheduleLoaded, uzurActive]);
  const events = useQuery({ queryKey: ['islamic-events', day], select: useCallback((data: any[]) => { void lang; return data.map(localizeEvent); }, [lang]), queryFn: () => api(`/islamic-events?start=${day}&days=400`).then(r => r.data), enabled: !!user, staleTime: 86400000 });
  const daily = useQuery({ queryKey: ['daily', day, lang], queryFn: () => api(`/quran/daily?day=${day}&lang=${lang}`).then(r => r.data), enabled: !!user, staleTime: 3600000 });
  // Alarms live on the server (synced across devices) with a local copy so they still load and ring offline.
  const enrichAlarmAudio = async (list: any[], serverSynced = false) => Promise.all(list.map(async alarm => {
    const [audio, tone] = await Promise.all([getCustomAlarmAudioForAlarm(user.user_id, String(alarm.id)).catch(() => null), getAlarmTone(user.user_id, String(alarm.id)).catch(() => DEFAULT_ALARM_TONE)]);
    return { ...alarm, timezone: alarm.timezone || 'Asia/Jakarta', server_synced: serverSynced || alarm.server_synced === true, custom_audio_uri: audio?.uri || null, tone };
  }));
  const alarms = useQuery({ queryKey: ['alarms', user?.user_id], enabled: !!user, queryFn: async () => {
    const key = `alarms-cache:${user.user_id}`;
    try {
      const [server, queued, local] = await Promise.all([api('/alarms'), readOfflineMutations(user.user_id).catch(() => []), storage.getItem<any>(key, null)]);
      const merged = applyPendingAlarmMutations(server.data as any[], queued, (local as any[] | null) || []);
      const list = await enrichAlarmAudio(merged, true); await storage.setItem(key, list as any); return list;
    }
    catch (e) { const cached = (await storage.getItem<any>(key, null)) as any[] | null; if (cached) return enrichAlarmAudio(cached); throw e; }
  } });
  const alarmPayload = (input: any) => ({
    label: input.label,
    time: input.time,
    repeat: input.repeat,
    date: input.date ?? null,
    weekdays: Array.isArray(input.weekdays) ? input.weekdays : [],
    enabled: !!input.enabled,
    phrase: input.phrase,
    snooze_minutes: input.snooze_minutes,
    timezone: input.timezone || deviceTimezone(),
  });
  const saveAlarm = async (input: any, id?: string) => {
    if (!user?.user_id) throw new Error(translate('ui3.app.noSession'));
    const current = (Array.isArray(alarms.data) ? alarms.data : []) as any[];
    const localId = id || `alarm_offline_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const existing = current.find(alarm => alarm.id === localId);
    const payload = alarmPayload(input);
    const value = {
      ...payload,
      id: localId,
      custom_audio_uri: input.custom_audio_uri !== undefined ? input.custom_audio_uri : (existing?.custom_audio_uri || null),
      tone: input.tone !== undefined ? input.tone : existing?.tone,
      timezone: payload.timezone,
      server_synced: existing?.server_synced === true,
      created_at: existing?.created_at || input.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const next = existing ? current.map(alarm => alarm.id === localId ? value : alarm) : [...current, value];
    queryClient.setQueryData(['alarms', user.user_id], next);
    await storage.setItem(`alarms-cache:${user.user_id}`, next as any);
    // A local alarm keeps its client_id while it is queued. Only a server-acknowledged
    // record may use PUT; edits made before the first sync must remain one POST.
    const method = existing?.server_synced === true ? 'PUT' : 'POST';
    await enqueueOfflineMutation(user.user_id, {
      type: 'alarm', key: localId, method,
      path: method === 'POST' ? '/alarms' : `/alarms/${localId}`,
      body: method === 'POST' ? { ...payload, client_id: localId } : payload,
    });
    void syncOffline(user.user_id).catch(() => {});
    return value;
  };
  const removeAlarm = async (id: string) => {
    if (!user?.user_id) throw new Error(translate('ui3.app.noSession'));
    const current = (Array.isArray(alarms.data) ? alarms.data : []) as any[];
    const next = current.filter(alarm => alarm.id !== id);
    queryClient.setQueryData(['alarms', user.user_id], next);
    await storage.setItem(`alarms-cache:${user.user_id}`, next as any);
    await removeCustomAlarmAudio(user.user_id, id);
    await enqueueOfflineMutation(user.user_id, { type: 'alarm', key: id, method: 'DELETE', path: `/alarms/${id}` });
    void syncOffline(user.user_id).catch(() => {});
  };
  // Celebrate newly unlocked levels once, per account.
  useEffect(() => {
    const levels = progress.data?.levels; if (!user || !levels) return;
    const key = `levels-seen:${user.user_id}`; const unlocked = levels.filter((l: any) => l.unlocked).map((l: any) => l.name);
    (async () => {
      const seen = (await storage.getItem<any>(key, null)) as string[] | null;
      if (seen === null) { await storage.setItem(key, unlocked); return; }
      const fresh = unlocked.filter((name: string) => !seen.includes(name));
      if (fresh.length) { await storage.setItem(key, unlocked); setModal({ type: 'levelup', level: fresh[fresh.length - 1] }); }
    })();
  }, [user, progress.data, setModal]);
  // Push registration + smart sunnah nudge — runs once per app open when signed in.
  useEffect(() => {
    if (!user || !settings?.onboarded || Platform.OS === 'web') return;
    (async () => {
      try {
        const Notifications = await import('expo-notifications');
        if ((await Notifications.getPermissionsAsync()).granted) {
          const tokenResp = await Notifications.getDevicePushTokenAsync();
          await api('/register-push', { user_id: user.user_id, platform: Platform.OS, device_token: String(tokenResp.data) }, 'POST');
        }
      } catch { /* push registration is non-blocking */ }
      try { await api('/sunnah/nudge-check', {}, 'POST'); } catch { /* nudge is non-blocking */ }
    })();
  }, [user, settings?.onboarded]);
  const [checking, setChecking] = useState(false);
  const checkin = async (name: string, date = day, options?: { completed?: boolean; showSuccess?: boolean; returnToTarget?: boolean; status?: PrayerStatus; reason?: DelayReason | null }) => {
    if (checking) return false;
    setChecking(true);
    // `calendar` holds only the month on screen; `recent` the last seven days (yesterday, on the 1st of a month).
    const dayList = date === day ? progress.data?.today : progress.data?.calendar?.[date] ?? progress.data?.recent?.[date];
    const alreadyCompleted = dayList?.includes(name) ?? false;
    const completed = options?.completed ?? !alreadyCompleted;
    try {
      if (!user?.user_id) throw new Error(translate('ui3.app.noSession'));
      const basePrayers = dayList || [];
      const detail = completed ? { status: options?.status || 'ontime' as PrayerStatus, reason: options?.status && options.status !== 'ontime' ? options.reason ?? null : null } : {};
      await enqueueCheckin(user.user_id, { date, prayer: name as PrayerName, completed, basePrayers: basePrayers as PrayerName[], ...detail });
      const nextProgress = applyLocalCheckin(progress.data, date, name as PrayerName, completed, day, basePrayers as PrayerName[], detail);
      queryClient.setQueryData(['progress', user.user_id, month, day], nextProgress);
      await cacheProgress(user.user_id, month, nextProgress);
      await cacheProgressSummary(user.user_id, nextProgress);
      setPendingCheckins(await readPendingCheckins(user.user_id));
      setCheckinSyncState('pending');
      if (isNativeBlocker) await nativeBlocker.completeCheckin(checkinId(date, name), completed, options?.returnToTarget === true).catch(() => {});
      // Do not await the network here: tapping remains instant while offline.
      void syncOffline(user.user_id).catch(() => {});
      if (completed) {
        void cancelPrayerFollowup(date, name);
        playSfx('success');
        // A short confirmation; the share card opens from it only when asked (CheckinDone.tsx).
        if (options?.showSuccess !== false) setModal({ type: 'checked', title: translate('ui4.done.title'), prayer: name, date, status: detail.status });
      } else notify(translate('checkin.undone'));
      return true;
    } catch (e: any) { notify(e.message); return false; } finally { setChecking(false); }
  };
  const requestCheckinTutorial = useCallback(() => {
    if (!user?.user_id) return;
    setCheckinTutorialRequest({ userId: user.user_id });
    go('home');
  }, [go, user]);
  const snooze = () => {
    if (snoozeTimer.current) clearTimeout(snoozeTimer.current);
    setModal(null);
    notify(translate('ui3.app.demoReminder'));
    snoozeTimer.current = setTimeout(() => setModal({ type: 'blocker' }), 5 * 60 * 1000);
  };
  // Memoized: a fresh settings object would re-run every effect that depends on it (widgets, schedulers, listeners).
  // Whether Pro is active right now changes only when it lapses, so the minute clock re-renders this only then.
  const proActiveNow = useMinuteValue(now => hasPro({ pro_entitlement: proAccess.entitlement }, now.getTime()));
  const visibleSettings = useMemo(() => settings ? { ...settings, pro_entitlement: proAccess.entitlement, pro_preview: proActiveNow } : null,
    [settings, proAccess.entitlement, proActiveNow]);
  return <Context.Provider value={{ user, setUser, loading, authError, guest, google, linkGoogle, logout, deleteAccount, settings: visibleSettings,
    proAccess: proAccess.entitlement, proAccessLoaded: proAccess.loaded, refreshProStatus: proAccess.refresh, billing,
    updateSettings, updateReadingProgress, syncOffline, pendingCheckins, checkinSyncState, notificationPermission, refreshNotificationPermission, go, goBack, read, introDone, showIntro, setShowIntro, finishIntro,
    toast, notify, setModal, checkinTutorialRequest, setCheckinTutorialRequest, requestCheckinTutorial,
    day, month, setMonth, events, progress, prayers, tomorrowPrayers, daily, checkin, checking, snooze, uzur, setUzur, prayerOffsets, prayerCalc, alarms, saveAlarm, removeAlarm,
    blockerSchedule, blockerScheduleLoading, blockerScheduleLoaded }}>{children}{!isNativeBlocker && <BlockerDemo />}</Context.Provider>;
}
export const useApp = () => useContext(Context);

/** "HH:MM" in the user's zone, re-rendering the caller once a minute (the app context does not carry the clock). */
export function useLocalMinute() {
  const { settings } = useApp();
  const zone: string = settings?.timezone || 'Asia/Jakarta';
  return useMinuteValue(now => zonedMinute(zone, now));
}

/**
 * Without the native blocker (web, iOS): the in-app break screen shows once when a blocked prayer is near.
 * Its own component, so the minute it watches re-renders only this.
 */
function BlockerDemo() {
  const { user, settings, prayers, day, proAccess, uzur, setModal } = useApp();
  const localMinute = useLocalMinute();
  const lastBlocker = useRef('');
  useEffect(() => {
    if (!user || !settings?.onboarded || !settings?.blocker_enabled || !settings.blocked_apps.length || uzur) return;
    const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
    const nowMin = toMin(localMinute); const lead = settings.reminder_minutes ?? 10;
    const prayer = prayers.data?.prayers.find((p: any) => { const diff = toMin(p.time) - nowMin; return diff >= 0 && diff <= lead && settings.blocked_prayers.includes(p.name); });
    const key = prayer ? `${user.user_id}:${day}:${prayer.name}` : '';
    if (key && lastBlocker.current !== key) {
      lastBlocker.current = key;
      (async () => {
        const shown = await storage.getItem('last-blocker-demo', '');
        if (shown !== key) { await storage.setItem('last-blocker-demo', key); setModal({ type: 'blocker', prayer: prayer.name, pro: hasPro({ pro_entitlement: proAccess }) }); }
      })();
    }
  }, [user, settings, prayers.data, day, localMinute, proAccess, uzur, setModal]);
  return null;
}

/**
 * Children see `value` as the open modal. A sheet kept mounted after closing (hidden under <Activity>) keeps reading its
 * own last modal this way, so it never re-renders against another sheet's modal or against none.
 */
export function ModalScope({ value, children }: { value: any; children: React.ReactNode }) {
  return <ModalStateContext.Provider value={value}>{children}</ModalStateContext.Provider>;
}
