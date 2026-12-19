import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createAudioPlayer, useAudioPlayerStatus, type AudioPlayer } from 'expo-audio';
import { useApp, useNav, useModal } from '@/src/AppContext';
import { useAdhanPreviewState } from '@/src/components/AdhanPlayer';
import { setMurottalAudio } from '@/src/audio-mode';
import { neighbourTrack } from '@/src/quran-qari';
import { SURAHS } from '@/src/quran-surahs';
import { onAppClosed } from '@/modules/azam-blocker/src';

/** One surah's full recitation by one reciter. */
export type RecitationTrack = { surah: number; name: string; qariId: string; qari: string; url: string };
/** What changes rarely. The position, which changes every second, comes from useRecitationTime(). */
export type RecitationStatus = { playing: boolean; duration: number; error: string | null };
export type RecitationApi = {
  /** The loaded recitation, or null when nothing is loaded. */
  track: RecitationTrack | null;
  status: RecitationStatus;
  /** Plays `track`, loading it first when another surah or reciter is loaded. */
  play: (track: RecitationTrack) => void;
  pause: () => void;
  /** Loads `track` paused (a new reciter for the loaded surah). */
  load: (track: RecitationTrack) => void;
  seekTo: (seconds: number) => void;
  /** The position right now, in seconds (read on demand, so it never re-renders anything). */
  position: () => number;
  /** Plays the surah before (-1) or after (+1) the loaded one, by the same reciter. False when there is none. */
  skip: (step: 1 | -1) => boolean;
  hasPrevious: boolean;
  hasNext: boolean;
  /** Stops and unloads: the "now playing" bar goes away. */
  stop: () => void;
};

const IDLE: RecitationStatus = { playing: false, duration: 0, error: null };
const noop = () => {};
const Context = createContext<RecitationApi>({ track: null, status: IDLE, play: noop, pause: noop, load: noop, seekTo: noop, position: () => 0, skip: () => false, hasPrevious: false, hasNext: false, stop: noop });
/**
 * The position in whole seconds, apart from everything else: only the clocks and progress bars that show it
 * re-render as murottal plays, not the reader with its verses or the rest of the bar.
 */
const Clock = createContext(0);

function safely(action: () => void) { try { action(); } catch { /* the player was released */ } }
const nameOf = (surah: number) => SURAHS.find(item => item.nomor === surah)?.namaLatin;
const lockScreenInfo = (track: RecitationTrack) => ({ title: track.name, artist: track.qari, albumTitle: 'Azam · Murottal' });
const LOCK_SCREEN_CONTROLS = { showSeekBackward: true, showSeekForward: true };
/** A surah ends once: a second "finished" report this soon after moving on is the same ending. */
const ADVANCE_GAP_MS = 2000;
/** The clocks show whole seconds, so the player reports once a second (expo-audio's default is twice). */
const STATUS_INTERVAL_MS = 1000;

/**
 * Murottal lives here, not in the reader. It keeps playing while the user moves around the app and after they leave
 * it (Home, another app, the screen off), with controls on the lock screen and in the notification shade. When a
 * surah ends the next one follows, by the same reciter. It stops when turned off, when the user signs out, or when
 * Azam is swiped away in Recents.
 */
export function RecitationProvider({ children }: { children: React.ReactNode }) {
  const { user, read } = useApp(); const modal = useModal(); const { screen, surah } = useNav(); const adhan = useAdhanPreviewState();
  const [player] = useState<AudioPlayer>(() => createAudioPlayer(null, { updateInterval: STATUS_INTERVAL_MS }));
  const native = useAudioPlayerStatus(player);
  const [track, setTrack] = useState<RecitationTrack | null>(null);
  const trackRef = useRef<RecitationTrack | null>(null);
  const onLockScreen = useRef(false);
  useEffect(() => () => { safely(() => player.clearLockScreenControls()); safely(() => player.pause()); safely(() => player.remove()); }, [player]);
  const use = useCallback((next: RecitationTrack | null) => { trackRef.current = next; setTrack(next); }, []);
  const load = useCallback((next: RecitationTrack) => {
    safely(() => player.pause());
    safely(() => player.replace(next.url));
    if (onLockScreen.current) safely(() => player.updateLockScreenMetadata(lockScreenInfo(next)));
    use(next);
  }, [player, use]);
  const play = useCallback((next: RecitationTrack) => {
    if (trackRef.current?.url !== next.url) load(next);
    else if (trackRef.current !== next) use(next);
    // The audio mode first, so the player takes audio focus and keeps playing outside the app.
    void setMurottalAudio(true).then(() => {
      if (trackRef.current?.url !== next.url) return; // another surah was picked meanwhile
      safely(() => player.setActiveForLockScreen(true, lockScreenInfo(next), LOCK_SCREEN_CONTROLS));
      onLockScreen.current = true;
      safely(() => player.play());
    });
  }, [player, load, use]);
  const pause = useCallback(() => safely(() => player.pause()), [player]);
  const seekTo = useCallback((seconds: number) => { safely(() => { void player.seekTo(seconds); }); }, [player]);
  const position = useCallback(() => { try { return player.currentTime || 0; } catch { return 0; } }, [player]);
  const stop = useCallback(() => {
    safely(() => player.pause());
    if (onLockScreen.current) safely(() => player.clearLockScreenControls());
    onLockScreen.current = false;
    void setMurottalAudio(false);
    use(null);
  }, [player, use]);
  const skip = useCallback((step: 1 | -1) => {
    const current = trackRef.current; const next = current && neighbourTrack(current, step, nameOf);
    if (!next) return false;
    play(next);
    return true;
  }, [play]);
  // When a surah ends, the next one follows by the same reciter (An-Nas, the last, just ends). The reader turns
  // to it too if it was showing the surah that ended. This listens to the player itself, not to React renders,
  // so it also moves on while Azam is in the background.
  const view = useRef({ screen, surah, read });
  useEffect(() => { view.current = { screen, surah, read }; });
  const advance = useRef(noop); const advancedAt = useRef(0);
  useEffect(() => {
    advance.current = () => {
      const current = trackRef.current; const now = Date.now();
      if (!current || now - advancedAt.current < ADVANCE_GAP_MS) return;
      const next = neighbourTrack(current, 1, nameOf);
      if (!next) return;
      advancedAt.current = now;
      play(next);
      if (view.current.screen === 'reader' && view.current.surah === current.surah) view.current.read(next.surah);
    };
  });
  useEffect(() => {
    const subscription = player.addListener('playbackStatusUpdate', status => { if (status.didJustFinish) advance.current(); });
    return () => subscription.remove();
  }, [player]);
  // Swiping Azam away in Recents ends murottal for good (Back or Home only leave it playing).
  useEffect(() => { const subscription = onAppClosed(stop); return () => subscription?.remove(); }, [stop]);
  // The adhan comes first: murottal pauses when it starts (the bar keeps it, ready to resume).
  const adhanTime = adhan === 'playing' || modal?.type === 'adhan';
  useEffect(() => { if (adhanTime) safely(() => player.pause()); }, [adhanTime, player]);
  // Signing out ends the session's audio too.
  useEffect(() => { if (!user && trackRef.current) stop(); }, [user, stop]);
  const status = useMemo<RecitationStatus>(() => track ? { playing: !!native.playing, duration: native.duration || 0, error: native.error ?? null } : IDLE,
    [track, native.playing, native.duration, native.error]);
  const seconds = track ? Math.floor(native.currentTime || 0) : 0;
  const hasPrevious = !!track && !!neighbourTrack(track, -1, nameOf); const hasNext = !!track && !!neighbourTrack(track, 1, nameOf);
  const value = useMemo(() => ({ track, status, play, pause, load, seekTo, position, skip, hasPrevious, hasNext, stop }), [track, status, play, pause, load, seekTo, position, skip, hasPrevious, hasNext, stop]);
  return <Context.Provider value={value}><Clock.Provider value={seconds}>{children}</Clock.Provider></Context.Provider>;
}
export const useRecitation = () => useContext(Context);
/** The loaded murottal's position in whole seconds (0 when nothing is loaded). Re-renders once a second while it plays. */
export const useRecitationTime = () => useContext(Clock);
