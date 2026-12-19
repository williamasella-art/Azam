import React from 'react';
import { View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { useApp, useNav } from '@/src/AppContext';
import { AMBIENTS, PRO_AMBIENTS, useAmbient } from '@/src/ambient';
import { useRecitation, useRecitationTime } from '@/src/recitation';
import { audioClock } from '@/src/quran-qari';
import { useI18n } from '@/src/i18n';
import { makeStyles, useTheme } from '@/src/theme';
import { Art, Icon, T, Tap } from './ui';

const ALL_AMBIENTS = [...AMBIENTS, ...PRO_AMBIENTS];

/** The progress line and the clock re-render each second while murottal plays; the rest of the card does not. */
function Progress({ duration }: { duration: number }) {
  const time = useRecitationTime(); const s = useStyles();
  const progress = duration > 0 ? Math.min(1, Math.max(0, time / duration)) : 0;
  return <View style={s.track}><View style={[s.fill, { width: `${progress * 100}%` }]} /></View>;
}
function Clock({ duration }: { duration: number }) {
  const time = useRecitationTime();
  return <T size={10} muted numberOfLines={1}>{audioClock(time)} / {duration > 0 ? audioClock(duration) : '–:––'}</T>;
}

/**
 * One small floating card while murottal or the calm sounds play, so they keep going as the user moves around and
 * can be controlled from anywhere. It sits at the foot of the screen, just above the tab bar: away from the phone's
 * clock and battery, and part of the layout, so the page makes room for it instead of hiding under it.
 *
 * Murottal takes two short rows: the surah and reciter, then Previous / Play / Next in the middle with a labelled
 * "Calm sounds" button on the left (so the feature is found, and gold while sounds play) and the time on the right.
 * Calm sounds alone take one row. The reader has its own controls for the surah it shows.
 */
export function NowPlayingBar() {
  const { read, setModal } = useApp(); const { screen, surah } = useNav(); const { active, stop: stopAmbient } = useAmbient(); const recitation = useRecitation();
  const s = useStyles(); const { colors } = useTheme(); const { t } = useI18n();
  const track = recitation.track; const sounds: string[] = active;
  // In the reader its own toolbar controls this surah and the calm sounds; only another surah's murottal shows.
  const inReader = screen === 'reader';
  const showTrack = !!track && !(inReader && track.surah === surah); const showSounds = sounds.length > 0 && !inReader;
  if (!showTrack && !showSounds) return null;
  const { playing, duration } = recitation.status;
  const names = ALL_AMBIENTS.filter(item => sounds.includes(item.key)).map(item => t(item.labelKey)).join(', ');
  const soundArt = sounds.includes('rain') || !sounds.includes('cat') ? 'rain' : 'cat';
  const soundsOn = sounds.length > 0;
  const openSounds = () => setModal({ type: 'ambient' });
  return <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(160)} style={s.wrap} testID="now-playing-bar">
    <View style={s.card}>
      {track && showTrack ? <>
        <View style={s.head}>
          <Tap testID="now-playing-murottal-open" onPress={() => read(track.surah)} style={s.info} accessibilityLabel={t('ui10.now.open', { name: track.name })}>
            <View style={s.art}><Art name="quran" size={22} /></View>
            <View style={{ flex: 1 }}>
              <T size={13} weight="800" numberOfLines={1}>{track.name}</T>
              <T size={10} muted numberOfLines={1}>{t('ui10.now.murottal')} · {track.qari}</T>
            </View>
          </Tap>
          <Tap testID="now-playing-murottal-stop" onPress={recitation.stop} style={s.close} accessibilityLabel={t('ui10.now.stopMurottal')}>
            <Icon name="close" size={14} color={colors.onActionSoft} />
          </Tap>
        </View>
        <Progress duration={duration} />
        {/* Three equal columns keep Previous / Play / Next exactly in the middle. */}
        <View style={s.controls}>
          <View style={s.sideStart}>
            <Tap testID="now-playing-murottal-sounds" onPress={openSounds} style={[s.soundsPill, soundsOn && s.soundsPillOn]} accessibilityLabel={t('ui10.now.tune')} accessibilityState={{ selected: soundsOn }}>
              <Art name={soundArt} size={18} />
              <T size={10} weight="800" numberOfLines={1} color={soundsOn ? colors.goldInk : colors.onActionSoft} style={s.soundsText}>{soundsOn ? names : t('ui10.now.ambient')}</T>
            </Tap>
          </View>
          <View style={s.center}>
            <Tap testID="now-playing-murottal-prev" onPress={() => recitation.skip(-1)} disabled={!recitation.hasPrevious} style={[s.step, !recitation.hasPrevious && s.stepOff]} accessibilityLabel={t('ui10.now.prev')}>
              <Icon name="play-skip-back" size={18} color={colors.onSurface} />
            </Tap>
            <Tap testID="now-playing-murottal-toggle" onPress={() => (playing ? recitation.pause() : recitation.play(track))} style={s.play} accessibilityLabel={t(playing ? 'ui10.now.pause' : 'ui10.now.play')}>
              <LinearGradient colors={[colors.action, colors.actionDeep]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.playFill}>
                <Icon name={playing ? 'pause' : 'play'} size={20} color={colors.onAction} />
              </LinearGradient>
            </Tap>
            <Tap testID="now-playing-murottal-next" onPress={() => recitation.skip(1)} disabled={!recitation.hasNext} style={[s.step, !recitation.hasNext && s.stepOff]} accessibilityLabel={t('ui10.now.next')}>
              <Icon name="play-skip-forward" size={18} color={colors.onSurface} />
            </Tap>
          </View>
          <View style={s.sideEnd}>
            <Clock duration={duration} />
          </View>
        </View>
      </> : <View style={s.head}>
        <Tap testID="now-playing-ambient-open" onPress={openSounds} style={s.info} accessibilityLabel={t('ui10.now.tune')}>
          <View style={s.art}><Art name={soundArt} size={22} /></View>
          <View style={{ flex: 1 }}>
            <T size={13} weight="800" numberOfLines={1}>{t('ui10.now.ambient')}</T>
            <T size={10} muted numberOfLines={1}>{names}</T>
          </View>
        </Tap>
        <Tap testID="now-playing-ambient-stop" onPress={stopAmbient} style={s.close} accessibilityLabel={t('ui10.now.stopAmbient')}>
          <Icon name="close" size={14} color={colors.onActionSoft} />
        </Tap>
      </View>}
    </View>
  </Animated.View>;
}

const useStyles = makeStyles(c => ({
  wrap: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 2 },
  card: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 6, borderRadius: 20, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, gap: 6,
    shadowColor: c.black, shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 6 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  info: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 36 },
  art: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: c.tile },
  close: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.actionSoft },
  track: { height: 3, borderRadius: 2, backgroundColor: c.divider, overflow: 'hidden' },
  fill: { height: 3, borderRadius: 2, backgroundColor: c.action },
  controls: { flexDirection: 'row', alignItems: 'center' },
  sideStart: { flex: 1, alignItems: 'flex-start' }, sideEnd: { flex: 1, alignItems: 'flex-end' },
  center: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  soundsPill: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 30, paddingStart: 6, paddingEnd: 10, borderRadius: 15, backgroundColor: c.actionSoft, maxWidth: '100%' },
  soundsPillOn: { backgroundColor: c.gold },
  soundsText: { flexShrink: 1 },
  step: { width: 34, height: 40, alignItems: 'center', justifyContent: 'center' }, stepOff: { opacity: 0.3 },
  play: { width: 42, height: 42, borderRadius: 21, overflow: 'hidden' },
  playFill: { flex: 1, alignItems: 'center', justifyContent: 'center' },
}));
