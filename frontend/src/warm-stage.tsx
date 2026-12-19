import React, { createContext, useContext, useState } from 'react';

/**
 * Main tabs are built ahead of time after launch (the warm-up in app/index.tsx). Built in one go, the Blocker tab held
 * the phone's UI thread for one 86 ms frame to create its views (108 texts, 72 views) and one 125 ms frame to lay them
 * out and draw them (release build, Xiaomi 11T). A finger landing then, or a scroll still gliding, stopped that long.
 * While a tab warms up, the shell counts this stage up every few frames and the tab builds a few parts per stage, so
 * each frame gets a small share. Infinity (the default, and always for the tab on screen) builds everything at once.
 */
export const WarmStage = createContext(Infinity);

/** How many of `total` parts to build: all of them, or while warming up `per` more each stage since the list appeared. */
export function warmCount(stage: number, start: number, total: number, per: number) {
  return Number.isFinite(stage) && Number.isFinite(start) ? Math.min(total, Math.max(1, stage - start + 1) * per) : total;
}

export function useWarmCount(total: number, per: number) {
  const stage = useContext(WarmStage);
  const [start] = useState(stage);
  return warmCount(stage, start, total, per);
}

/** True while this screen is being built ahead of time (see-through, nobody looking at it yet). */
export function useWarming() {
  return Number.isFinite(useContext(WarmStage));
}

/**
 * Whether this kept tab is the one on screen. A tab hidden under <Activity> has its effects stopped anyway, but
 * Al-Qur'an stays laid out and running while away (app/index.tsx), so it reads this to act only while shown.
 */
export const TabOnScreen = createContext(true);

export function useTabOnScreen() {
  return useContext(TabOnScreen);
}

/** A list (cells of a grid, tiles of a card) that warms up `per` items per stage once it appears. */
export function Staged({ per, children }: { per: number; children: React.ReactNode }) {
  const items = React.Children.toArray(children);
  const count = useWarmCount(items.length, per);
  return <>{count < items.length ? items.slice(0, count) : items}</>;
}
