import { Platform } from 'react-native';
import { setAudioModeAsync } from 'expo-audio';

/**
 * The app's one audio mode (expo-audio has a single, app-wide one).
 *
 * While murottal is on, sound keeps playing outside the app, with lock-screen controls, and takes audio focus
 * like any media player: other apps' music pauses and a phone call pauses it. Otherwise sound stops when the
 * app goes to the background, as before, and taps and calm sounds mix with other apps' music without pausing it.
 * Swiping Azam away in Recents stops murottal (see onAppClosed), which brings the second mode back.
 */
export function audioModeFor(murottal: boolean) {
  return murottal
    ? { playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' as const }
    : { playsInSilentMode: true, shouldPlayInBackground: false, interruptionMode: 'mixWithOthers' as const };
}

let murottalOn = false;

export function applyAudioMode(): Promise<void> {
  if (Platform.OS === 'web') return Promise.resolve();
  return setAudioModeAsync(audioModeFor(murottalOn)).catch(() => {});
}

/** Murottal starts (true) or is turned off (false). Resolves once the mode is applied, so Play can follow it. */
export function setMurottalAudio(on: boolean): Promise<void> {
  if (murottalOn === on) return Promise.resolve();
  murottalOn = on;
  return applyAudioMode();
}
