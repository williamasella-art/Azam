import { useSyncExternalStore } from 'react';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import 'react-native-reanimated'; // installs the phone's reduce-motion flag read below
import { isPowerSaveMode, watchPowerSave } from '../modules/azam-blocker/src';
import { storage } from '@/src/utils/storage';

const GB = 1024 ** 3;

/**
 * Low-end ("HP kentang") detection. Phones under 3 GB RAM or older than Android 9 get still
 * decorations; everything else keeps the moving sky, birds, cat, flame and tile icons.
 * Decided once at start-up so no screen re-renders when it is read.
 */
export const LOW_END = Platform.OS === 'android'
  && ((Device.totalMemory ?? 8 * GB) < 3 * GB || (Device.platformApiLevel ?? 99) < 28);

/**
 * The phone's own "Remove animations" switch (Accessibility / Developer options), read once at start-up like
 * Telegram's power saving: someone who turned motion off, or a phone set to save power that way, gets still decorations.
 */
export const SYSTEM_STILL = !!(globalThis as { _REANIMATED_IS_REDUCED_MOTION?: boolean })._REANIMATED_IS_REDUCED_MOTION;

/**
 * "Hemat animasi": decorative loops (the cat, birds, stars, badges, shimmer) stop when any of these is true:
 * a low-end phone, the phone's "Remove animations", the phone's Battery Saver (followed live), or the user's own
 * switch in Settings. Screens read it with useDecorLoops(), so it applies at once, without a restart.
 */
export type MotionSaver = { lowEnd: boolean; system: boolean; battery: boolean; user: boolean };
const SAVER_KEY = 'azam-motion-saver';
let saver: MotionSaver = { lowEnd: LOW_END, system: SYSTEM_STILL, battery: isPowerSaveMode(), user: false };
const listeners = new Set<() => void>();
const loopsOn = (value: MotionSaver) => !value.lowEnd && !value.system && !value.battery && !value.user;
let loops = loopsOn(saver);
function update(patch: Partial<MotionSaver>) {
  saver = { ...saver, ...patch };
  loops = loopsOn(saver);
  listeners.forEach(listener => listener());
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
watchPowerSave(on => { if (on !== saver.battery) update({ battery: on }); });
void storage.getItem(SAVER_KEY, false).then(value => { if (!!value !== saver.user) update({ user: !!value }); });

/** The decorative loops' start-up value (low-end, "Remove animations", Battery Saver at launch); screens use useDecorLoops(). */
export const DECOR_LOOPS = loops;
export const decorLoops = () => loops;
export function useDecorLoops(): boolean { return useSyncExternalStore(subscribe, decorLoops, decorLoops); }
export function useMotionSaver(): MotionSaver { return useSyncExternalStore(subscribe, () => saver, () => saver); }
export function setUserMotionSaver(on: boolean) {
  update({ user: on });
  void storage.setItem(SAVER_KEY, on);
}
