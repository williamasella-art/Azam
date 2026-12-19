import { useSyncExternalStore } from 'react';

/**
 * One shared second-ticker for the few labels that really change every second (the prayer
 * countdown). The rest of the tree reads the minute clock below, so it does not re-render every
 * second; a tap then never waits behind a full-screen render.
 */
let second = Math.floor(Date.now() / 1000);
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function tick() {
  const next = Math.floor(Date.now() / 1000);
  if (next === second) return;
  second = next;
  listeners.forEach(listener => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!timer) { tick(); timer = setInterval(tick, 250); }
  return () => {
    listeners.delete(listener);
    if (!listeners.size && timer) { clearInterval(timer); timer = null; }
  };
}

const snapshot = () => second;
const still = () => () => {};

/** Current time, re-rendering the caller once per second while `live` (a label off screen passes false and stands still). */
export function useSecondClock(live = true) {
  return useSyncExternalStore(live ? subscribe : still, snapshot, snapshot) * 1000;
}

/** True when both dates fall in the same wall-clock minute (UTC minutes; offsets are whole minutes). */
export const sameMinute = (a: Date, b: Date) => Math.floor(a.getTime() / 60000) === Math.floor(b.getTime() / 60000);

/**
 * The minute clock. It used to live in the app context, so every minute re-rendered every screen at once
 * (one ~350 ms block on the JS thread at hh:mm:00). Now each caller subscribes for itself, and
 * useMinuteValue re-renders it only when the value it reads changes (the day, the next prayer).
 */
let minute = Math.floor(Date.now() / 60000);
let minuteNow = new Date();
const minuteListeners = new Set<() => void>();
let minuteTimer: ReturnType<typeof setInterval> | null = null;

function tickMinute() {
  const next = Math.floor(Date.now() / 60000);
  if (next === minute) return;
  minute = next; minuteNow = new Date();
  minuteListeners.forEach(listener => listener());
}

function subscribeMinute(listener: () => void) {
  minuteListeners.add(listener);
  if (!minuteTimer) { tickMinute(); minuteTimer = setInterval(tickMinute, 1000); }
  return () => {
    minuteListeners.delete(listener);
    if (!minuteListeners.size && minuteTimer) { clearInterval(minuteTimer); minuteTimer = null; }
  };
}

const minuteSnapshot = () => minuteNow;

/** The time, moved on once a minute (the same Date all minute long): re-renders the caller every minute. */
export function useMinuteNow(): Date {
  return useSyncExternalStore(subscribeMinute, minuteSnapshot, minuteSnapshot);
}

/** A value read from the minute clock: the caller re-renders only when it changes, so keep it a plain value. */
export function useMinuteValue<T extends string | number | boolean | null>(read: (now: Date) => T): T {
  const value = () => read(minuteNow);
  return useSyncExternalStore(subscribeMinute, value, value);
}

// Building an Intl formatter is slow on Hermes/Android; the minute label reuses one per zone.
const minuteFormats = new Map<string | undefined, Intl.DateTimeFormat>();
/** "HH:MM" (24 h) in `timeZone` (the phone's own zone when undefined). */
export function zonedMinute(timeZone: string | undefined, at: Date) {
  let format = minuteFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false });
    minuteFormats.set(timeZone, format);
  }
  return format.format(at);
}
