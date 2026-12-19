import { useEffect, useState } from 'react';
import { storage } from '@/src/utils/storage';
import { blocker, isNativeBlocker } from '@/src/blocker';

/**
 * "Volume azan": the adhan's own loudness, 0.1–1, kept on this phone (the same level sounds different on every
 * speaker). Android keeps its copy natively too, so the adhan plays at it while Azam is closed.
 */
const KEY = 'azam-adhan-volume';
export const MIN_ADHAN_VOLUME = 0.1;
const clamp = (level: number) => Math.min(1, Math.max(MIN_ADHAN_VOLUME, Number.isFinite(level) ? level : 1));
/** Squared, as natively: half-way on the slider then sounds about half as loud, not barely quieter. */
export const adhanGain = (level: number) => clamp(level) ** 2;

let current = 1; let loading: Promise<void> | null = null;
const listeners = new Set<(level: number) => void>();
const announce = () => listeners.forEach(fn => fn(current));

function load() {
  loading ??= storage.getItem<number>(KEY, 1).then(saved => {
    current = clamp(Number(saved)); announce();
    if (isNativeBlocker) void blocker.setAdhanVolume(current).catch(() => {});
  }).catch(() => {});
  return loading;
}

export const adhanVolume = () => current;

/** While sliding (`save` false) the level is only heard; on release it is kept. */
export function setAdhanVolume(level: number, save = true) {
  current = clamp(level); loading ??= Promise.resolve(); announce();
  if (isNativeBlocker) void blocker.setAdhanVolume(current).catch(() => {});
  if (save) void storage.setItem(KEY, current).catch(() => {});
}

export function useAdhanVolume() {
  const [level, setLevel] = useState(current);
  // A level loaded before this mounted is already in `current` (the initial state); a later one comes by `announce`.
  useEffect(() => { listeners.add(setLevel); void load(); return () => { listeners.delete(setLevel); }; }, []);
  return level;
}
