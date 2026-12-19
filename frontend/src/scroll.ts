/**
 * scrollEventThrottle for scroll views that have no onScroll listener.
 *
 * With the default throttle of 0, Android sends a scroll event on every scroll step: about 240 events
 * a second at 120 Hz. Reanimated 4 handles every event on the UI thread: it builds the event payload,
 * flushes its operations and schedules an animation frame. On the Progress page this cost about 1 ms
 * per step (Home, throttled, cost 0.3 ms), enough to drop frames.
 *
 * Nothing reads these events, so one event a second is enough. Fabric still updates the scroll
 * position on every step for measuring.
 */
export const QUIET_SCROLL = 1000;
