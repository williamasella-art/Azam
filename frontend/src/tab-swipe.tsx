import React, { createContext, useContext, useMemo } from 'react';
import { Gesture, GestureDetector, type GestureType } from 'react-native-gesture-handler';

type TabSwipeContextValue = {
  parentGesture: GestureType;
  enabled: boolean;
  markNestedGesture: () => void;
};

let parentTouchStartedAt = 0;
let nestedControlStartedAt = 0;

export function resetNestedTabSwipe() {
  parentTouchStartedAt = Date.now();
}

export function markNestedTabSwipe() {
  nestedControlStartedAt = Date.now();
}

export function wasNestedTabSwipeStarted() {
  // The nested native view may report its touch a frame before its parent.
  return nestedControlStartedAt >= parentTouchStartedAt - 32;
}

const TabSwipeContext = createContext<TabSwipeContextValue | null>(null);

export function TabSwipeProvider({ value, children }: React.PropsWithChildren<{ value: TabSwipeContextValue }>) {
  return <TabSwipeContext.Provider value={value}>{children}</TabSwipeContext.Provider>;
}

/** Keeps horizontal controls interactive while allowing the parent to handle swipes elsewhere. */
export function TabSwipeNativeControl({ children }: { children: React.ReactElement }) {
  const context = useContext(TabSwipeContext);
  // Switched off (a sheet open, a screen pushed on top) by `enabled`, never by dropping the wrapper: returning the bare
  // child changed the element at that spot, so React threw away the whole list and built it again on every sheet open
  // and close (Progres' badge carousel and Al-Qur'an's chips: 167 native views, a 41 ms frame as the sheet started up).
  const gesture = useMemo(() => context && Gesture.Native()
    .enabled(context.enabled)
    .simultaneousWithExternalGesture(context.parentGesture)
    .runOnJS(true)
    .onBegin(context.markNestedGesture), [context]);

  return gesture ? <GestureDetector gesture={gesture}>{children}</GestureDetector> : children;
}
