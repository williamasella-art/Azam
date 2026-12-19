import { Platform } from 'react-native';
import { requireNativeModule } from 'expo-modules-core';

export type BlockerScheduleEntry = {
  id: string;
  date: string;
  prayer: string;
  time: string;
};

export type BlockerStatus = {
  supported: boolean; enabled: boolean; serviceEnabled: boolean;
  serviceRunning?: boolean; batteryUnrestricted?: boolean; manufacturer?: string;
  emergencyLeft?: number; emergencyAllowance?: number;
};

export type BlockerConfig = {
  enabled: boolean;
  adhanSound: boolean;
  backendUrl: string;
  timezone: string;
  latitude?: number | null;
  longitude?: number | null;
  blockedPackages: string[];
  blockedPrayers: string[];
  reminderMinutes: number;
  schedule: BlockerScheduleEntry[];
  completedCheckins: string[];
  calcMethod?: number | null;
  asrSchool?: number;
  prayerOffsets?: Record<string, number>;
  /** Prayers whose adhan plays at the exact time, with or without the blocker. */
  adhanPrayers?: string[];
  /** Minutes before the adhan for the reminder card in the middle of the screen (0: none), and its prayers. */
  soonMinutes?: number;
  soonPrayers?: string[];
  /** Daily emergency-skip allowance (0 = Strict Mode) and its length in minutes. */
  emergencySkipsPerDay?: number;
  emergencyMinutes?: number;
  /** Overlay copy in the user's language; keys: eyebrow, title, desc, waiting, adhanPlaying, adhanDone, hold, helper, note, emergency, emergencyConfirm, emergencyNone, strict, prayer.<Name>. */
  overlayText?: Record<string, string>;
  ayatCards?: { ar: string; tr: string; ref: string }[];
};

export type NativeDzikirAlarm = {
  id: string;
  label: string;
  time: string;
  repeat: 'once' | 'daily' | 'weekly';
  date?: string | null;
  weekdays: number[];
  phrase: string;
  snoozeMinutes: number;
  audioUri?: string;
  tone?: string;
};

type NativeBlocker = {
  validateProEntitlement(proof: string, userId: string): Promise<{ active: boolean; expiresAt: number }>;
  configure(config: BlockerConfig): Promise<void>;
  getStatus(): Promise<BlockerStatus>;
  openBatterySettings?(): boolean;
  openAccessibilitySettings(): Promise<void>;
  completeCheckin(checkinId: string, completed: boolean, returnToTarget: boolean): Promise<void>;
  consumeCheckinToken(checkinId: string, token: string): Promise<boolean>;
  clearConfig(): Promise<void>;
  /** Plays the adhan once; 'Subuh' plays the Subuh adhan. */
  previewAdhan(prayer?: string): Promise<void>;
  stopAdhanPreview(): Promise<void>;
  pauseAdhanPreview(): Promise<void>;
  resumeAdhanPreview(): Promise<void>;
  getAdhanPreviewStatus(): Promise<{ active: boolean; playing: boolean; paused: boolean }>;
  /** The scheduled adhan (not the Settings test): whether it is playing now, and for which prayer. */
  getAdhanStatus(): Promise<{ active: boolean; entryId: string | null; prayer: string | null }>;
  /** Stops the scheduled adhan (the notification's "Matikan suara azan" does the same). */
  stopAdhan(): Promise<void>;
  /** The adhan's own loudness, 0.1–1, kept on the phone; an adhan already sounding changes at once. */
  setAdhanVolume(level: number): Promise<void>;
  getAdhanVolume(): Promise<number>;
  speakDzikir(text: string): Promise<void>;
  stopDzikir(): Promise<void>;
  getDzikirSpeechStatus(): Promise<{ active: boolean; speaking: boolean }>;
  getAlarmTimingStatus(): Promise<{ supported: boolean; exactGranted: boolean; usingExact: boolean; lockScreen?: boolean }>;
  openExactAlarmSettings(): Promise<void>;
  openFullScreenAlarmSettings?(): Promise<void>;
  configureDzikirAlarms(payload: string): Promise<void>;
  scheduleDzikirSnooze(alarmId: string, label: string, phrase: string, audioUri: string, seconds: number, tone?: string): Promise<void>;
  ringDzikirAlarm?(alarmId: string, label: string, phrase: string, audioUri: string, tone: string, snoozeSeconds: number): Promise<boolean>;
  ringingDzikirAlarm?(): string;
  duckDzikirAlarm?(value: boolean): void;
  setAlarmWindow?(active: boolean): boolean;
  alarmSoundTitle?(tone: string): string;
  pickAlarmSound?(current: string, title: string): Promise<{ tone: string; title: string } | null>;
  previewAlarmSound?(tone: string, volume: number, loop: boolean, maxMillis: number): void;
  setAlarmPreviewVolume?(volume: number): void;
  stopAlarmPreview?(): void;
  configureLockVerse?(json: string): Promise<boolean>;
  previewLockVerse?(json: string): Promise<string | null>;
  lockVerseStatus?(): LockVerseStatus;
  openLockScreenSettings?(carousel: boolean): string | null;
  speechAvailable?(): boolean;
  startSpeech?(language: string, hint: string): void;
  stopSpeech?(): void;
  cancelSpeech?(): void;
  stopDzikirAlarm(): Promise<void>;
  clearDzikirAlarms(): Promise<void>;
  configureReels?(payload: string): Promise<void>;
  getReelsStatus?(): Promise<ReelsStatus>;
  getInstalledApps?(): Promise<{ label: string; packageName: string; icon: string }[]>;
  startHeading?(latitude: number | null, longitude: number | null): boolean;
  stopHeading?(): void;
  hasProximity?(): boolean;
  startProximity?(): boolean;
  stopProximity?(): void;
  hasFrontCamera?(): boolean;
  startCameraLight?(): boolean;
  stopCameraLight?(): void;
  isPowerSaveMode?(): boolean;
  startPowerSaveWatch?(): boolean;
  stopPowerSaveWatch?(): void;
  addListener?(event: 'onHeading' | 'onProximity' | 'onCameraLight' | 'onSpeech' | 'onAppClosed' | 'onPowerSave', listener: (value: any) => void): { remove: () => void };
};

let cachedNative: NativeBlocker | null | undefined;
function nativeModule() {
  if (Platform.OS === 'web') return null;
  if (cachedNative !== undefined) return cachedNative;
  try {
    cachedNative = requireNativeModule<NativeBlocker>('AzamBlocker');
  } catch {
    // Expo Go and web do not contain the local native module.
    cachedNative = null;
  }
  return cachedNative;
}

export const blocker = {
  async validateProEntitlement(proof: string, userId: string) {
    const native = nativeModule();
    if (!native || typeof native.validateProEntitlement !== 'function') return { active: false, expiresAt: 0 };
    return native.validateProEntitlement(proof, userId);
  },
  async configure(config: BlockerConfig) {
    await nativeModule()?.configure(config);
  },
  async getStatus(): Promise<BlockerStatus> {
    const native = nativeModule();
    if (!native) return { supported: false, enabled: false, serviceEnabled: false };
    return native.getStatus();
  },
  openBatterySettings() {
    const native = nativeModule();
    return typeof native?.openBatterySettings === 'function' ? native.openBatterySettings() === true : false;
  },
  async openAccessibilitySettings() {
    await nativeModule()?.openAccessibilitySettings();
  },
  async completeCheckin(checkinId: string, completed: boolean, returnToTarget = false) {
    await nativeModule()?.completeCheckin(checkinId, completed, returnToTarget);
  },
  async consumeCheckinToken(checkinId: string, token: string) {
    return (await nativeModule()?.consumeCheckinToken(checkinId, token)) === true;
  },
  async clearConfig() {
    await nativeModule()?.clearConfig();
  },
  async previewAdhan(prayer?: string) {
    await nativeModule()?.previewAdhan(prayer);
  },
  async stopAdhanPreview() {
    await nativeModule()?.stopAdhanPreview();
  },
  async pauseAdhanPreview() {
    await nativeModule()?.pauseAdhanPreview();
  },
  async resumeAdhanPreview() {
    await nativeModule()?.resumeAdhanPreview();
  },
  async getAdhanPreviewStatus() {
    return (await nativeModule()?.getAdhanPreviewStatus()) || { active: false, playing: false, paused: false };
  },
  async getAdhanStatus(): Promise<{ active: boolean; entryId: string | null; prayer: string | null }> {
    return (await nativeModule()?.getAdhanStatus()) || { active: false, entryId: null, prayer: null };
  },
  async stopAdhan() {
    await nativeModule()?.stopAdhan();
  },
  async setAdhanVolume(level: number) {
    await nativeModule()?.setAdhanVolume(level);
  },
  async getAdhanVolume() {
    const level = await nativeModule()?.getAdhanVolume();
    return typeof level === 'number' ? level : 1;
  },
  async speakDzikir(text: string) {
    const native = nativeModule();
    if (!native) return false;
    await native.speakDzikir(text);
    return true;
  },
  async stopDzikir() {
    const native = nativeModule();
    if (!native) return false;
    await native.stopDzikir();
    return true;
  },
  async getDzikirSpeechStatus() {
    const native = nativeModule();
    if (!native || typeof native.getDzikirSpeechStatus !== 'function') return { active: false, speaking: false };
    return native.getDzikirSpeechStatus();
  },
  async getAlarmTimingStatus() {
    const native = nativeModule();
    if (!native || typeof native.getAlarmTimingStatus !== 'function') return { supported: false, exactGranted: false, usingExact: false };
    return native.getAlarmTimingStatus();
  },
  async openExactAlarmSettings() {
    await nativeModule()?.openExactAlarmSettings();
  },
  async openFullScreenAlarmSettings() {
    await nativeModule()?.openFullScreenAlarmSettings?.();
  },
  async configureDzikirAlarms(alarms: NativeDzikirAlarm[], proExpiresAt: number | null = null, userId = '', proProof = '') {
    const native = nativeModule();
    if (!native || typeof native.configureDzikirAlarms !== 'function') return false;
    const verified = !alarms.length || (await this.validateProEntitlement(proProof, userId)).active;
    await native.configureDzikirAlarms(JSON.stringify({ enabled: verified && alarms.length > 0, proExpiresAt: proExpiresAt || 0, userId, proProof, alarms: verified ? alarms : [] }));
    return verified;
  },
  async scheduleDzikirSnooze(alarmId: string, label: string, phrase: string, audioUri: string, seconds: number, tone = '') {
    const native = nativeModule();
    if (!native || typeof native.scheduleDzikirSnooze !== 'function') return false;
    await native.scheduleDzikirSnooze(alarmId, label, phrase, audioUri || '', seconds, tone || '');
    return true;
  },
  async stopDzikirAlarm() {
    const native = nativeModule();
    if (!native || typeof native.stopDzikirAlarm !== 'function') return false;
    await native.stopDzikirAlarm();
    return true;
  },
  async clearDzikirAlarms() {
    const native = nativeModule();
    if (!native || typeof native.clearDzikirAlarms !== 'function') return false;
    await native.clearDzikirAlarms();
    return true;
  },
};

export type ReelsStatus = { enabled: boolean; limit: number; day: string; count: number; minutes: number; nextAt: number;
  timeEnabled?: boolean; timeMinutes?: number; usedMinutes?: number; timeUp?: boolean;
  /** While locked: when the break ends (ms), which break of today it is, and the next one's minutes. */
  timeMode?: 'steps' | 'day'; timeLockUntil?: number; timeStep?: number; timeNextBreak?: number };

/** Reels counter in the accessibility service. Locking needs a valid Pro proof, checked on the device. */
export const reels = {
  async configure(payload: { enabled: boolean; limit: number; userId: string; proProof: string; texts: Record<string, string>;
    time?: { enabled: boolean; minutes: number; packages: string[]; mode: 'steps' | 'day' } }) {
    const native = nativeModule();
    if (!native || typeof native.configureReels !== 'function') return false;
    await native.configureReels(JSON.stringify(payload));
    return true;
  },
  async status(): Promise<ReelsStatus | null> {
    const native = nativeModule();
    if (!native || typeof native.getReelsStatus !== 'function') return null;
    return native.getReelsStatus();
  },
};

export const isNativeBlockerModuleAvailable = () => !!nativeModule();

/** Launcher apps with a small cached icon (file:// URI) each; null when the native module is missing. */
export async function getInstalledApps(): Promise<{ label: string; packageName: string; icon: string }[] | null> {
  const native = nativeModule();
  if (!native || typeof native.getInstalledApps !== 'function') return null;
  return native.getInstalledApps();
}

/**
 * Called when the user swipes Azam away in Recents (Back only sends it behind). Audio that keeps playing outside
 * the app stops here. Returns null where the native module is missing (web, Expo Go).
 */
export function onAppClosed(listener: () => void): { remove: () => void } | null {
  const native = nativeModule();
  if (!native || typeof native.addListener !== 'function') return null;
  return native.addListener('onAppClosed', () => listener());
}

/** Whether the phone's Battery Saver is on (Android); false where it cannot be read. */
export function isPowerSaveMode(): boolean {
  try { return !!nativeModule()?.isPowerSaveMode?.(); } catch { return false; }
}

/** Calls `listener` whenever Battery Saver turns on or off. Returns null where the native module is missing. */
export function watchPowerSave(listener: (on: boolean) => void): { remove: () => void } | null {
  const native = nativeModule();
  if (!native || typeof native.startPowerSaveWatch !== 'function' || typeof native.addListener !== 'function') return null;
  const subscription = native.addListener('onPowerSave', value => listener(!!value?.on));
  try { native.startPowerSaveWatch(); } catch { subscription.remove(); return null; }
  return { remove: () => { subscription.remove(); try { native.stopPowerSaveWatch?.(); } catch { /* module gone */ } } };
}

/**
 * Native true-north compass heading (~30 events/s, Android rotation-vector sensor).
 * Returns null when the native sensor is not available, so callers can fall back.
 */
export function watchNativeHeading(
  latitude: number | null, longitude: number | null,
  listener: (heading: number, accuracy: number) => void,
): { remove: () => void } | null {
  const native = nativeModule();
  if (!native || typeof native.startHeading !== 'function' || typeof native.addListener !== 'function') return null;
  const subscription = native.addListener('onHeading', value => listener(value.heading, value.accuracy));
  let started = false;
  try { started = native.startHeading(latitude, longitude) === true; } catch { started = false; }
  if (!started) { subscription.remove(); return null; }
  return { remove: () => { subscription.remove(); try { native.stopHeading?.(); } catch { /* already stopped */ } } };
}

/**
 * Proximity sensor by the front camera ("near" when the head or chest is close), for the
 * rak'ah counter. Returns null when the phone has none, so callers fall back to light or taps.
 */
export function watchNativeProximity(listener: (near: boolean, distance: number) => void): { remove: () => void } | null {
  const native = nativeModule();
  if (!native || typeof native.startProximity !== 'function' || typeof native.addListener !== 'function') return null;
  const subscription = native.addListener('onProximity', value => listener(!!value.near, Number(value.distance)));
  let started = false;
  try { started = native.startProximity() === true; } catch { started = false; }
  if (!started) { subscription.remove(); return null; }
  return { remove: () => { subscription.remove(); try { native.stopProximity?.(); } catch { /* already stopped */ } } };
}

/**
 * Light level from the front camera (an estimate in lux, about five a second), for the rak'ah
 * counter on phones whose light sensor reads nothing. Needs the CAMERA permission. Returns null
 * when it cannot start; `onError` runs when the camera stops by itself (taken by another app).
 * Only an average brightness per frame is read: no picture is kept, saved or sent.
 */
export function watchCameraLight(listener: (lux: number) => void, onError?: () => void): { remove: () => void } | null {
  const native = nativeModule();
  if (!native || typeof native.startCameraLight !== 'function' || typeof native.addListener !== 'function') return null;
  const subscription = native.addListener('onCameraLight', value => {
    if (value?.error) onError?.();
    else listener(Number(value?.lux));
  });
  let started = false;
  try { started = native.startCameraLight() === true; } catch { started = false; }
  if (!started) { subscription.remove(); return null; }
  return { remove: () => { subscription.remove(); try { native.stopCameraLight?.(); } catch { /* already stopped */ } } };
}

/** True when the phone has a front camera the light meter can use. */
/** What the speech service reports while the alarm's microphone button is held. */
export type SpeechEvent =
  | { type: 'ready' | 'speech' | 'end' }
  | { type: 'level'; level: number }
  | { type: 'partial' | 'final'; texts: string[] }
  | { type: 'error'; code: string };

export function speechAvailable(): boolean {
  const native = nativeModule();
  try { return typeof native?.speechAvailable === 'function' && native.speechAvailable() === true; } catch { return false; }
}

/** Listens once (until silence or stopSpeech). Returns null when the phone cannot listen. */
export function listenSpeech(language: string, hint: string, listener: (event: SpeechEvent) => void): { stop: () => void; cancel: () => void } | null {
  const native = nativeModule();
  if (!native || typeof native.startSpeech !== 'function' || typeof native.addListener !== 'function') return null;
  const subscription = native.addListener('onSpeech', value => listener(value as SpeechEvent));
  try { native.startSpeech(language, hint); } catch { subscription.remove(); return null; }
  return {
    stop: () => { try { native.stopSpeech?.(); } catch { /* already stopped */ } },
    cancel: () => { subscription.remove(); try { native.cancelSpeech?.(); } catch { /* already stopped */ } },
  };
}

/** Rings the alarm through the native service (no-op when it already rings). */
export async function ringDzikirAlarm(alarmId: string, label: string, phrase: string, audioUri: string, tone: string, snoozeSeconds: number) {
  const native = nativeModule();
  if (!native || typeof native.ringDzikirAlarm !== 'function') return false;
  try { return (await native.ringDzikirAlarm(alarmId, label, phrase, audioUri || '', tone || '', snoozeSeconds)) === true; } catch { return false; }
}

export function ringingDzikirAlarm(): string {
  const native = nativeModule();
  try { return typeof native?.ringingDzikirAlarm === 'function' ? native.ringingDzikirAlarm() || '' : ''; } catch { return ''; }
}

export function duckDzikirAlarm(value: boolean) {
  try { nativeModule()?.duckDzikirAlarm?.(value); } catch { /* not ringing */ }
}

/** Lets the ringing alarm screen show over the lock screen and keeps the screen on. */
/** Phone alarm sounds (Android): "" is the phone's own alarm sound, otherwise a sound URI the user picked. */
/** "Ayat di layar kunci": the native renderer exists (Android build with this module). */
export function lockVerseAvailable(): boolean {
  return typeof nativeModule()?.configureLockVerse === 'function';
}

/** Saves the settings; when on, draws today's verse as the lock-screen wallpaper. Returns false when the phone refused. */
export async function configureLockVerse(json: string): Promise<boolean> {
  try { return !!(await nativeModule()?.configureLockVerse?.(json)); } catch { return false; }
}

/** A file URI of the picture as it will look, or null. */
export async function previewLockVerse(json: string): Promise<string | null> {
  try { return (await nativeModule()?.previewLockVerse?.(json)) || null; } catch { return null; }
}

/**
 * What the phone did with it. `carousel`: the phone's own lock-screen pictures (Xiaomi Carousel Wallpaper) are on
 * and cover the verse each time the screen locks. `replaced`: the lock wallpaper is no longer Azam's picture.
 */
export type LockVerseStatus = {
  enabled: boolean; notify: boolean; appliedDay: string | null; notifiedDay: string | null; days: number; carousel: boolean; replaced: boolean;
};

export function lockVerseStatus(): LockVerseStatus | null {
  try { return nativeModule()?.lockVerseStatus?.() ?? null; } catch { return null; }
}

/** Opens Carousel Wallpaper settings (or the lock screen settings) so the user can turn off what covers the verse. */
export function openLockScreenSettings(carousel: boolean): string | null {
  try { return nativeModule()?.openLockScreenSettings?.(carousel) ?? null; } catch { return null; }
}

export function phoneAlarmSoundsAvailable(): boolean {
  return typeof nativeModule()?.pickAlarmSound === 'function';
}

export function alarmSoundTitle(tone: string): string {
  try { return nativeModule()?.alarmSoundTitle?.(tone) || ''; } catch { return ''; }
}

export async function pickAlarmSound(current: string, title: string) {
  try { return (await nativeModule()?.pickAlarmSound?.(current, title)) || null; } catch { return null; }
}

export function previewAlarmSound(tone: string, volume: number, loop: boolean, maxMillis = 0): boolean {
  const native = nativeModule();
  if (typeof native?.previewAlarmSound !== 'function') return false;
  try { native.previewAlarmSound(tone, volume, loop, maxMillis); return true; } catch { return false; }
}

export function setAlarmPreviewVolume(volume: number) {
  try { nativeModule()?.setAlarmPreviewVolume?.(volume); } catch { /* nothing playing */ }
}

export function stopAlarmPreview() {
  try { nativeModule()?.stopAlarmPreview?.(); } catch { /* nothing playing */ }
}

export function setAlarmWindow(active: boolean) {
  try { return nativeModule()?.setAlarmWindow?.(active) === true; } catch { return false; }
}

export function hasFrontCamera(): boolean {
  const native = nativeModule();
  try { return typeof native?.hasFrontCamera === 'function' && native.hasFrontCamera() === true; } catch { return false; }
}

/** True when the phone has a proximity sensor apps can read. */
export function hasNativeProximity(): boolean {
  const native = nativeModule();
  try { return typeof native?.hasProximity === 'function' && native.hasProximity() === true; } catch { return false; }
}
