import { useSyncExternalStore } from 'react';

/**
 * A two-step guide after "Read the Qur'an" in the calm sounds sheet:
 * "pick" = tap a surah (e.g. Al-Fatihah) in the list; "sound" = the reader spotlights the rain button.
 */
export type QuranGuideStep = 'pick' | 'sound' | null;

let step: QuranGuideStep = null;
const listeners = new Set<() => void>();

export function setQuranGuide(next: QuranGuideStep) {
  if (step === next) return;
  step = next;
  listeners.forEach(listener => listener());
}

export function getQuranGuide(): QuranGuideStep {
  return step;
}

// Whether a surah is open in the reader: skipping step 1 keeps step 2 waiting for the next surah opened, and leaving
// the list without opening one ends it.
let readerOpen = false;
export function markReaderOpen(open: boolean) { readerOpen = open; }
export function isReaderOpen() { return readerOpen; }

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export function useQuranGuide(): QuranGuideStep {
  return useSyncExternalStore(subscribe, getQuranGuide, getQuranGuide);
}
