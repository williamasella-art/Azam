import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { blocker, getInstalledApps, isNativeBlockerModuleAvailable, type BlockerConfig, type BlockerScheduleEntry, type NativeDzikirAlarm } from '../modules/azam-blocker/src';
import { resolvePrayerCalc } from './prayer-method';
import { getLanguage, translate } from './i18n';
import { AYAT_CARDS, ayatRef, ayatText } from './ayat-cards';
import { normalizeOffsets } from './prayer-offsets';
import { BLOCKED_PACKAGE_MAP, normalizeInstalledBlockerApps, type InstalledBlockerApp } from './blocker-apps';
export { BLOCKED_PACKAGE_MAP } from './blocker-apps';

export const isNativeBlocker = Platform.OS === 'android';
export const isSystemBlockerIncluded = Constants.expoConfig?.extra?.systemBlockerIncluded !== false;
export const BLOCKER_SCHEDULE_DAYS = 14;

export function packageCandidates(label: string) {
  return BLOCKED_PACKAGE_MAP[label] || [];
}

// One lookup for every picker and the blocker screen. Azam's own native list draws each icon once per app version
// and reuses it; the last answer is kept so screens show apps at once and refresh quietly. Calls in flight are shared.
let lastInstalledApps: InstalledBlockerApp[] | null = null;
let pendingInstalledApps: Promise<InstalledBlockerApp[] | null> | null = null;
export const cachedInstalledApps = () => lastInstalledApps;

async function readInstalledApps(): Promise<InstalledBlockerApp[] | null> {
  const own = Constants.expoConfig?.android?.package || 'com.emergent.qurandaily.fst79v';
  try {
    const native = await getInstalledApps();
    if (native) return normalizeInstalledBlockerApps(native, own);
    const kit = require('react-native-launcher-kit') as any; // eslint-disable-line @typescript-eslint/no-require-imports
    return normalizeInstalledBlockerApps(await kit.InstalledApps.getSortedApps({ includeVersion: false, includeAccentColor: false }), own);
  } catch {
    return null;
  }
}

export async function loadInstalledApps(): Promise<InstalledBlockerApp[] | null> {
  if (!isNativeBlocker) return null;
  pendingInstalledApps ??= readInstalledApps().then(apps => {
    if (apps) lastInstalledApps = apps;
    return apps ?? lastInstalledApps;
  }).finally(() => { pendingInstalledApps = null; });
  return pendingInstalledApps;
}

export const cachedInstalledPackages = () => lastInstalledApps ? new Set(lastInstalledApps.map(app => app.packageName)) : null;
export async function loadInstalledPackages(): Promise<Set<string> | null> {
  const apps = await loadInstalledApps();
  return apps ? new Set(apps.map(app => app.packageName)) : null;
}

export function checkinId(date: string, prayer: string) {
  return `${date}:${prayer}`;
}

export async function consumeNativeCheckinToken(date: string, prayer: string, token: string) {
  if (!isNativeBlockerModuleAvailable()) return false;
  return blocker.consumeCheckinToken(checkinId(date, prayer), token);
}

export function blockedPackagesForSettings(settings: any): string[] {
  const names = Array.isArray(settings?.blocked_apps) ? settings.blocked_apps : [];
  const known = names.flatMap((name: string) => packageCandidates(name));
  const custom = (Array.isArray(settings?.custom_apps) ? settings.custom_apps : [])
    .filter((app: any) => names.includes(app.name) && typeof app.package === 'string')
    .map((app: any) => app.package);
  const stored = Array.isArray(settings?.blocked_packages) ? settings.blocked_packages : [];
  return [...new Set([...stored, ...known, ...custom].map(value => String(value).trim()).filter(Boolean))].slice(0, 30);
}

export function scheduleEntries(date: string, payload: any): BlockerScheduleEntry[] {
  const prayers = Array.isArray(payload?.prayers) ? payload.prayers : [];
  return prayers.flatMap((prayer: any) => {
    const name = typeof prayer?.name === 'string' ? prayer.name : '';
    const time = typeof prayer?.time === 'string' ? prayer.time.slice(0, 5) : '';
    return name && /^\d{2}:\d{2}$/.test(time) ? [{ id: checkinId(date, name), date, prayer: name, time }] : [];
  });
}

function zonedNow(now: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(now);
  const value = (type: string) => parts.find(part => part.type === type)?.value || '';
  return {
    date: `${value('year')}-${value('month')}-${value('day')}`,
    time: `${value('hour')}:${value('minute')}`,
  };
}

export function blockerReadiness(settings: any, schedule: BlockerScheduleEntry[]) {
  const blockedPackages = blockedPackagesForSettings(settings);
  const blockedPrayers = Array.isArray(settings?.blocked_prayers) ? settings.blocked_prayers : [];
  const selectedSchedule = schedule.filter(entry => blockedPrayers.includes(entry.prayer));
  return {
    ready: blockedPackages.length > 0 && blockedPrayers.length > 0 && selectedSchedule.length > 0,
    blockedPackageCount: blockedPackages.length,
    blockedPrayerCount: blockedPrayers.length,
    scheduleCount: selectedSchedule.length,
  };
}

export function nextBlockerEntry(
  settings: any,
  schedule: BlockerScheduleEntry[],
  now = new Date(),
  completedCheckins: string[] = [],
) {
  const timezone = settings?.timezone || 'Asia/Jakarta';
  const current = zonedNow(now, timezone);
  const blockedPrayers = Array.isArray(settings?.blocked_prayers) ? settings.blocked_prayers : [];
  const completed = new Set(completedCheckins);
  return schedule
    .filter(entry => blockedPrayers.includes(entry.prayer) && !completed.has(entry.id))
    .filter(entry => entry.date > current.date || (entry.date === current.date && entry.time >= current.time))
    .sort((a, b) => `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`))[0] || null;
}

const OVERLAY_KEYS = ['eyebrow', 'title', 'desc', 'waiting', 'adhanPlaying', 'adhanDone', 'hold', 'helper', 'note', 'pause', 'pauseConfirm', 'pauseNone', 'inCall'] as const;
/** The native pause screen has no i18n of its own: send its copy in the user's language. */
export function overlayTexts(): Record<string, string> {
  const texts: Record<string, string> = {};
  for (const key of OVERLAY_KEYS) texts[key] = translate(`overlay.${key}` as any);
  for (const name of ['Subuh', 'Zuhur', 'Asar', 'Magrib', 'Isya']) texts[`prayer.${name}`] = translate(`prayer.${name}` as any);
  texts.soonEyebrow = translate('ui4.ov.soonEyebrow');
  texts.soonTitle = translate('ui4.ov.soonTitle');
  texts.soonReady = translate('ui4.rem.ready');
  texts.rakaat = translate('ui4.ov.rakaat');
  // The adhan notification (title keeps {p} for the prayer name, filled in natively).
  texts.adhanNotifTitle = translate('ui4.adhan.notifTitle');
  texts.adhanNotifText = translate('ui4.adhan.notifText');
  texts.adhanMute = translate('ui4.adhan.mute');
  texts.adhanPreviewTitle = translate('ui4.adhan.previewTitle');
  // The cards in the middle of the screen (before the adhan, and while it plays).
  texts.beforeTitle = translate('ui4.notif.beforeTitle');
  texts.popupOpen = translate('ui4.popup.open');
  texts.popupClose = translate('ui7.adhan.close');
  return texts;
}

/** Android brand family for the battery guide. */
export function brandFamily(manufacturer?: string): 'xiaomi' | 'oppo' | 'vivo' | 'samsung' | 'huawei' | 'transsion' | 'other' {
  const m = (manufacturer || '').toLowerCase();
  if (/xiaomi|redmi|poco/.test(m)) return 'xiaomi';
  if (/oppo|realme|oneplus/.test(m)) return 'oppo';
  if (/vivo|iqoo/.test(m)) return 'vivo';
  if (/samsung/.test(m)) return 'samsung';
  if (/huawei|honor/.test(m)) return 'huawei';
  if (/infinix|tecno|itel|transsion/.test(m)) return 'transsion';
  return 'other';
}

/** Pre-adhan verse cards for the native pause screen, in the user's language. */
export function nativeAyatCards() {
  const lang = getLanguage();
  return AYAT_CARDS.map(card => ({ ar: card.arabic, tr: lang === 'ar' ? '' : ayatText(card, lang), ref: ayatRef(card, lang) }));
}

export function backendUrl() {
  return String(Constants.expoConfig?.extra?.backendUrl || process.env.EXPO_PUBLIC_BACKEND_URL || '').replace(/\/$/, '');
}

const ALL_PRAYERS = ['Subuh', 'Zuhur', 'Asar', 'Magrib', 'Isya'];

/** Prayers whose full adhan Android plays at the exact time, also with the app closed: while "Suara azan" is on,
 * the prayers chosen for reminders (all five by default) plus the blocker's prayers while it is on. */
export function adhanPrayersFor(settings: any, blockerOn = !!settings?.blocker_enabled): string[] {
  if (!settings || settings.adhan_sound === false) return [];
  const notified = Array.isArray(settings.notif_prayers) ? settings.notif_prayers : ALL_PRAYERS;
  const blocked = blockerOn && Array.isArray(settings?.blocked_prayers) ? settings.blocked_prayers : [];
  return ALL_PRAYERS.filter(name => notified.includes(name) || blocked.includes(name));
}

/** The pre-adhan reminder follows the prayer notifications: same prayers, same minutes (5 by default). On Android it
 * shows as a card in the middle of the screen when it can, in place of the notification. */
export function soonReminder(settings: any): { soonMinutes: number; soonPrayers: string[] } {
  if (!settings?.notifications) return { soonMinutes: 0, soonPrayers: [] };
  const minutes = Number(settings.notif_before ?? 5);
  return {
    soonMinutes: Number.isFinite(minutes) && minutes > 0 ? minutes : 0,
    soonPrayers: Array.isArray(settings.notif_prayers) ? settings.notif_prayers : ALL_PRAYERS,
  };
}

/** Android plays this prayer's adhan itself (a background alarm), so the app must not play it a second time. */
export const nativeAdhanPlays = (settings: any, prayer: string) => isNativeBlockerModuleAvailable() && adhanPrayersFor(settings).includes(prayer);

export async function configureNativeBlocker(settings: any, schedule: BlockerScheduleEntry[], completedCheckins: string[]) {
  if (!isNativeBlocker) return;
  const includeSystemBlocker = isSystemBlockerIncluded;
  const readiness = blockerReadiness(settings, schedule);
  const calc = resolvePrayerCalc(settings);
  const enabled = includeSystemBlocker && !!settings?.blocker_enabled && readiness.ready;
  const config: BlockerConfig = {
    // Never leave the native service enabled with incomplete inputs. This is
    // also enforced in the Kotlin store so a stale JS state cannot activate it.
    enabled,
    adhanSound: settings?.adhan_sound !== false,
    adhanPrayers: adhanPrayersFor(settings, enabled),
    ...soonReminder(settings),
    backendUrl: backendUrl(),
    timezone: settings?.timezone || 'Asia/Jakarta',
    latitude: Number.isFinite(Number(settings?.latitude)) ? Number(settings.latitude) : null,
    longitude: Number.isFinite(Number(settings?.longitude)) ? Number(settings.longitude) : null,
    blockedPackages: includeSystemBlocker ? blockedPackagesForSettings(settings) : [],
    blockedPrayers: includeSystemBlocker && Array.isArray(settings?.blocked_prayers) ? settings.blocked_prayers : [],
    reminderMinutes: Number.isFinite(Number(settings?.reminder_minutes)) ? Number(settings.reminder_minutes) : 5,
    calcMethod: calc.methodId,
    asrSchool: calc.school,
    prayerOffsets: normalizeOffsets(settings?.prayer_offsets),
    // A pause of 5 minutes, 3 times a day, during a prayer window. No other way around the pause screen.
    emergencySkipsPerDay: 3,
    emergencyMinutes: 5,
    overlayText: overlayTexts(),
    ayatCards: nativeAyatCards(),
    schedule,
    completedCheckins,
  };
  await blocker.configure(config);
}

export async function configureNativeDzikirAlarms(alarms: NativeDzikirAlarm[], proExpiresAt: number | null = null, userId = '', proProof = '') {
  if (!isNativeBlockerModuleAvailable()) return false;
  return blocker.configureDzikirAlarms(alarms, proExpiresAt, userId, proProof);
}

export async function scheduleNativeDzikirSnooze(alarmId: string, label: string, phrase: string, audioUri: string, seconds: number, tone = '') {
  if (!isNativeBlockerModuleAvailable()) return false;
  return blocker.scheduleDzikirSnooze(alarmId, label, phrase, audioUri, seconds, tone);
}

export async function stopNativeDzikirAlarm() {
  if (!isNativeBlockerModuleAvailable()) return false;
  return blocker.stopDzikirAlarm();
}

export async function getNativeAlarmTimingStatus() {
  if (!isNativeBlockerModuleAvailable()) return { supported: false, exactGranted: false, usingExact: false };
  return blocker.getAlarmTimingStatus();
}

export async function openNativeExactAlarmSettings() {
  if (!isNativeBlockerModuleAvailable()) return false;
  await blocker.openExactAlarmSettings();
  return true;
}

export async function openNativeFullScreenAlarmSettings() {
  if (!isNativeBlockerModuleAvailable()) return false;
  await blocker.openFullScreenAlarmSettings();
  return true;
}

export { blocker, isNativeBlockerModuleAvailable };
