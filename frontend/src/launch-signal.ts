import { useSyncExternalStore } from 'react';

/**
 * What the launch curtain (src/components/LaunchCurtain.tsx) waits for before it opens: the backdrop
 * picture decoded, and Home on screen with its content ('home') or another first screen rendered ('screen'). The app then appears complete in one move,
 * instead of a bare background first and the menu and icons a moment later.
 */
// 'opened': the curtain has started to open (the app's own status bar style applies again).
// 'settled': it is gone, so background work (reminders, widgets, offers) may start without slowing the opening.
export type LaunchPart = 'home' | 'backdrop' | 'screen' | 'opened' | 'settled';

const done = new Set<LaunchPart>();
const listeners = new Set<() => void>();

export function markLaunchPart(part: LaunchPart) {
  if (done.has(part)) return;
  done.add(part);
  listeners.forEach(listener => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

/** Resolves once the part is done (or after `maxMs`, so nothing waits forever on a launch that went wrong). */
export function whenLaunchPart(part: LaunchPart, maxMs = 8000) {
  if (done.has(part)) return Promise.resolve();
  return new Promise<void>(resolve => {
    const finish = () => { listeners.delete(listener); clearTimeout(timer); resolve(); };
    const listener = () => { if (done.has(part)) finish(); };
    const timer = setTimeout(finish, maxMs);
    listeners.add(listener);
  });
}

/** Whether the part is done, read once (no subscription): for choices made when something mounts. */
export const isLaunchPartDone = (part: LaunchPart) => done.has(part);

export function useLaunchPart(part: LaunchPart) {
  return useSyncExternalStore(subscribe, () => done.has(part));
}
