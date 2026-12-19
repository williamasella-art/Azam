import React, { useState } from 'react';
import { View } from 'react-native';
import Animated, { Easing, FadeIn, FadeInDown } from 'react-native-reanimated';
import { useApp, type UzurMode, useModal } from '@/src/AppContext';
import { makeStyles, useTheme, type ThemeColors } from '@/src/theme';
import { Art, Button, Icon, IconBox, T, Tap } from '@/src/components/ui';
import { useI18n } from '@/src/i18n';
import { DELAY_REASONS, PRAYER_NAMES, PRAYER_STATUSES, type DelayReason, type PrayerStatus } from '@/src/checkin-offline';
import { REASON_ICON, STATUS_ICON, UZUR_ICON } from '@/src/prayer-status';
import { OFFSET_LIMIT, normalizeOffsets, shiftTime, type PrayerOffsets } from '@/src/prayer-offsets';

// Motion language for these sheets: entrances 260-320 ms ease-out, 60 ms stagger,
// selection settles with a ~5 % overshoot. Exits are left to the sheet itself.
const ENTER = (index: number) => FadeInDown.delay(80 + index * 60).duration(300).easing(Easing.out(Easing.cubic));

export const statusTone = (status: PrayerStatus | 'missed', c: ThemeColors) => ({
  ontime: { fg: c.success, bg: 'rgba(21,128,61,0.12)', bar: c.success },
  late: { fg: c.goldText, bg: c.goldSoft, bar: c.gold },
  qadha: { fg: c.brandDeep, bg: c.brandSecondary, bar: c.brandTertiary },
  missed: { fg: c.error, bg: 'rgba(220,38,38,0.10)', bar: c.error },
}[status]);

function StatusOption({ status, selected, onPress, index }: { status: PrayerStatus; selected: boolean; onPress: () => void; index: number }) {
  const s = useStyles(); const { colors } = useTheme(); const { t } = useI18n();
  const tone = statusTone(status, colors);
  // Selection shows by colour and the radio dot only: no pop or spring.
  // No entrance of its own: the check-in sheet is built ahead of time and kept (SheetLayer), so an entrance played
  // only on its first open, in the same frames as the slide-up, and drew every frame again (80 fps instead of 120).
  return <View>
    <Tap testID={`checkin-status-${status}`} onPress={onPress} accessibilityRole="radio" accessibilityState={{ selected }}
      style={[s.option, selected && { borderColor: tone.fg, backgroundColor: tone.bg }]}>
      <IconBox name={STATUS_ICON[status]} size={44} icon={22} bg={tone.bg} color={tone.fg} />
      <View style={{ flex: 1, gap: 2 }}><T weight="800" size={15}>{t(`status.${status}` as any)}</T><T size={12} muted>{t(`status.${status}Sub` as any)}</T></View>
      <View style={[s.radio, selected && { borderColor: tone.fg }]}>{selected && <Animated.View entering={FadeIn.duration(160)} style={[s.radioDot, { backgroundColor: tone.fg }]} />}</View>
    </Tap>
  </View>;
}

/** Log a prayer with how it went (on time / late / qadha), an optional delay reason, or undo it. */
export function CheckinSheet() {
  const { setModal, checkin, checking } = useApp(); const modal = useModal(); const s = useStyles(); const { colors } = useTheme(); const { t, prayer } = useI18n();
  const [status, setStatus] = useState<PrayerStatus>(modal.current?.status || modal.suggested || 'ontime');
  const [reason, setReason] = useState<DelayReason | null>(modal.current?.reason || null);
  // The sheet stays mounted between opens (SheetLayer): a new open starts from that prayer's own status again.
  const [opened, setOpened] = useState(modal);
  if (opened !== modal) { setOpened(modal); setStatus(modal.current?.status || modal.suggested || 'ontime'); setReason(modal.current?.reason || null); }
  const done = !!modal.done;
  if (modal.upcoming) return <View style={s.body}>
    {/* No entrance either: it would run in the slide's frames (this sheet is kept, see StatusOption). */}
    <View style={s.notice}><Art name="hourglass-outline" size={28} /><T size={13} style={{ flex: 1 }}>{t('checkin.upcoming', { prayer: prayer(modal.prayer), time: modal.time })}</T></View>
    <Button testID="checkin-upcoming-ok" title={t('common.ok')} onPress={() => setModal(null)} />
  </View>;
  const save = async () => {
    const ok = await checkin(modal.prayer, modal.date, { completed: true, status, reason: status === 'ontime' ? null : reason, showSuccess: !done });
    if (ok && done) setModal(null);
  };
  return <View style={s.body}>
    <View style={{ gap: 10 }} accessibilityRole="radiogroup">
      {PRAYER_STATUSES.map((item, index) => <StatusOption key={item} index={index} status={item} selected={status === item} onPress={() => setStatus(item)} />)}
    </View>
    {status !== 'ontime' && <Animated.View entering={FadeInDown.duration(260).easing(Easing.out(Easing.cubic))} style={{ gap: 10 }}>
      <T size={13} weight="700">{t('reason.title')}</T>
      <View style={s.chips}>{DELAY_REASONS.map((item, index) => {
        const active = reason === item;
        return <Animated.View key={item} entering={FadeIn.delay(index * 40).duration(200)}>
          <Tap testID={`checkin-reason-${item}`} onPress={() => setReason(active ? null : item)} style={[s.chip, active && s.chipActive]} accessibilityState={{ selected: active }}>
            <Icon name={REASON_ICON[item]} size={15} color={active ? colors.goldInk : colors.onSurfaceTertiary} />
            <T size={12} weight="700" color={active ? colors.goldInk : colors.onSurfaceSecondary}>{t(`reason.${item}` as any)}</T>
          </Tap>
        </Animated.View>;
      })}</View>
    </Animated.View>}
    <View style={s.notice}><Icon name="flame" size={16} color={colors.goldText} /><T size={12} muted style={{ flex: 1 }}>{t('checkin.note')}</T></View>
    <Button testID="checkin-save-button" title={done ? t('checkin.update') : t('checkin.save')} icon="checkmark" loading={checking} onPress={save} />
    {done && <Button testID="checkin-undo-button" title={t('checkin.undo')} icon="arrow-undo-outline" variant="secondary"
      onPress={async () => { if (await checkin(modal.prayer, modal.date, { completed: false })) setModal(null); }} />}
  </View>;
}

const UZUR_MODES: UzurMode[] = ['haid', 'nifas', 'safar', 'sakit'];

/** Excuse mode: pause the blocker and protect the streak without pretending to have prayed. */
export function UzurSheet() {
  const { settings, uzur, setUzur, setModal, notify } = useApp(); const s = useStyles(); const { colors } = useTheme(); const { t, locale } = useI18n();
  const [busy, setBusy] = useState<UzurMode | 'end' | null>(null);
  // Haid and nifas only apply to women; hide them when the profile says otherwise.
  const modes = UZUR_MODES.filter(mode => settings?.gender !== 'pria' || (mode !== 'haid' && mode !== 'nifas'));
  const choose = async (mode: UzurMode | null) => {
    setBusy(mode || 'end');
    const ok = await setUzur(mode);
    setBusy(null);
    if (ok) { notify(t(mode ? 'uzur.started' : 'uzur.ended')); setModal(null); }
  };
  const since = uzur ? new Date(`${uzur.since}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'long' }) : '';
  return <View style={s.body}>
    {uzur ? <Animated.View entering={ENTER(0)} style={[s.option, { borderColor: colors.brandTertiary, backgroundColor: colors.brandSecondary }]}>
      <IconBox name={UZUR_ICON[uzur.mode]} size={48} icon={24} bg={colors.brandPrimary} color={colors.onBrandPrimary} />
      <View style={{ flex: 1, gap: 2 }}><T weight="800" size={15}>{t('uzur.active', { mode: t(`uzur.${uzur.mode}` as any) })}</T><T size={12} muted>{t('uzur.activeSub', { date: since })}</T></View>
    </Animated.View> : <Animated.View entering={ENTER(0)}><T size={13} muted style={{ lineHeight: 20 }}>{t('uzur.intro')}</T></Animated.View>}
    <View style={{ gap: 10 }}>{modes.map((mode, index) => {
      const active = uzur?.mode === mode;
      return <Animated.View key={mode} entering={ENTER(index + 1)}>
        <Tap testID={`uzur-mode-${mode}`} disabled={!!busy || active} onPress={() => choose(mode)} style={[s.option, active && { borderColor: colors.gold, backgroundColor: colors.actionSoft }]}>
          <IconBox name={UZUR_ICON[mode]} size={44} icon={21} bg={active ? colors.gold : colors.brandSecondary} color={active ? colors.goldInk : colors.brandDeep} />
          <View style={{ flex: 1, gap: 2 }}><T weight="800" size={15}>{t(`uzur.${mode}` as any)}</T><T size={12} muted>{t(`uzur.${mode}Sub` as any)}</T></View>
          {busy === mode ? <Icon name="ellipsis-horizontal" size={18} color={colors.muted} /> : active ? <Icon name="checkmark-circle" size={22} color={colors.gold} /> : <Icon name="chevron-forward" size={18} color={colors.muted} />}
        </Tap>
      </Animated.View>;
    })}</View>
    <Animated.View entering={ENTER(5)} style={s.notice}><Icon name="lock-closed-outline" size={16} color={colors.brandDeep} /><T size={12} muted style={{ flex: 1 }}>{t('uzur.private')}</T></Animated.View>
    {uzur && <Button testID="uzur-end-button" title={t('uzur.end')} icon="sunny-outline" loading={busy === 'end'} onPress={() => choose(null)} />}
  </View>;
}

/** Shift each prayer by whole minutes so Azam matches the local mosque. */
export function PrayerOffsetSheet() {
  const { settings, updateSettings, prayers, setModal, notify } = useApp(); const s = useStyles(); const { colors } = useTheme(); const { t, prayer } = useI18n();
  const [draft, setDraft] = useState<PrayerOffsets>(() => normalizeOffsets(settings?.prayer_offsets));
  const [saving, setSaving] = useState(false);
  const list: any[] = prayers.data?.prayers || [];
  const rawTime = (name: string) => { const item = list.find(p => p.name === name); return item ? (item.original_time || item.time) : '--:--'; };
  const step = (name: string, delta: number) => setDraft(current => {
    const value = Math.max(-OFFSET_LIMIT, Math.min(OFFSET_LIMIT, (current[name as keyof PrayerOffsets] || 0) + delta));
    return { ...current, [name]: value };
  });
  const save = async () => {
    setSaving(true);
    const ok = await updateSettings({ prayer_offsets: normalizeOffsets(draft) });
    setSaving(false);
    if (ok) { notify(t('offset.saved')); setModal(null); }
  };
  return <View style={s.body}>
    <Animated.View entering={ENTER(0)}><T size={13} muted style={{ lineHeight: 20 }}>{t('offset.intro')}</T></Animated.View>
    <View style={{ gap: 8 }}>{PRAYER_NAMES.map((name, index) => {
      const minutes = draft[name] || 0; const raw = rawTime(name);
      return <Animated.View key={name} entering={ENTER(index + 1)} style={s.offsetRow}>
        <View style={{ flex: 1 }}><T weight="800" size={15}>{prayer(name)}</T><T size={11} muted>{raw}{minutes ? `  →  ${shiftTime(raw, minutes)}` : ''}</T></View>
        <Tap testID={`offset-minus-${name}`} onPress={() => step(name, -1)} style={s.stepper} accessibilityLabel={`${prayer(name)} -1`}><Icon name="remove" size={18} color={colors.onActionSoft} /></Tap>
        <T testID={`offset-value-${name}`} weight="800" size={15} style={s.offsetValue} color={minutes ? colors.brandDeep : colors.muted}>{minutes > 0 ? `+${minutes}` : minutes}</T>
        <Tap testID={`offset-plus-${name}`} onPress={() => step(name, 1)} style={s.stepper} accessibilityLabel={`${prayer(name)} +1`}><Icon name="add" size={18} color={colors.onActionSoft} /></Tap>
      </Animated.View>;
    })}</View>
    <Button testID="offset-save-button" title={t('common.save')} icon="checkmark" loading={saving} onPress={save} />
    <Button testID="offset-reset-button" title={t('offset.reset')} icon="refresh" variant="secondary" onPress={() => setDraft({})} />
  </View>;
}

const useStyles = makeStyles(c => ({
  body: { gap: 16 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 20, backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.border },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: c.borderStrong, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 12, borderRadius: 14, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  chipActive: { backgroundColor: c.gold, borderColor: c.gold },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 16, backgroundColor: c.glass },
  offsetRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 18, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  stepper: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: c.actionSoft },
  offsetValue: { minWidth: 34, textAlign: 'center' },
}));
