import React, { useEffect, useRef, useState } from 'react';
import { Image, TextInput, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApp } from '../AppContext';
import { cacheOfflineResponse } from '../api';
import { STORY_ART } from '../assets';
import { useI18n } from '../i18n';
import { donateSedekah, fetchSedekah, formatRupiah, newDonationId, readSedekahReminder, SEDEKAH_AMOUNTS, SEDEKAH_PATH,
  sedekahOpen, setSedekahReminder, validSedekahAmount } from '../sedekah';
import { fontFor, makeStyles, useTheme } from '../theme';
import { Art, Button, Card, Icon, Page, Status, T, Tap, Toggle } from '../components/ui';
import { SoonBadge } from '../components/SedekahCard';

type Choice = number | 'other';

export function SedekahScreen() {
  const { user, settings, notify, notificationPermission, go, setModal } = useApp();
  const { t, locale } = useI18n(); const s = useStyles(); const { colors } = useTheme();
  const queryClient = useQueryClient();
  const userId: string | undefined = user?.user_id;
  const query = useQuery({ queryKey: ['sedekah', userId], queryFn: fetchSedekah, enabled: !!userId });
  const data = query.data;
  // Giving opens only when the server says so (real payments, or a test backend). Until then: "Segera".
  const open = sedekahOpen(data);
  const [choice, setChoice] = useState<Choice>(SEDEKAH_AMOUNTS[1]);
  const [custom, setCustom] = useState('');
  const [busy, setBusy] = useState(false);
  // One id per attempt: a retry after a lost connection can never be counted twice.
  const attempt = useRef<string | null>(null);
  const amount = choice === 'other' ? Number(custom || 0) : choice;
  const valid = validSedekahAmount(amount);
  const [reminder, setReminder] = useState<boolean | null>(null);
  const notifAllowed = !!settings?.notifications && notificationPermission === 'granted';
  const loadFailed = !data && !!query.error;

  useEffect(() => {
    if (!userId) return;
    let live = true;
    void readSedekahReminder(userId).then(value => { if (live) setReminder(value); });
    return () => { live = false; };
  }, [userId]);
  useEffect(() => { if (loadFailed) notify(t('sedekah.loadFailed')); }, [loadFailed, notify, t]);

  const fridayLong = (friday: string) => new Date(`${friday}T12:00:00`).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' });
  const dayOf = (iso: string) => new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
  const pick = (next: Choice) => { setChoice(next); attempt.current = null; };
  const typeAmount = (text: string) => { setCustom(text.replace(/\D/g, '').replace(/^0+/, '').slice(0, 8)); attempt.current = null; };

  const give = async () => {
    if (!open || !valid || busy) return;
    setBusy(true);
    attempt.current = attempt.current || newDonationId();
    try {
      const { donation, ...next } = await donateSedekah(amount, attempt.current);
      attempt.current = null;
      queryClient.setQueryData(['sedekah', userId], next);
      void cacheOfflineResponse(SEDEKAH_PATH, next);
      // A short prayer for the giver, in a sheet that stays until closed (a toast was gone in a moment).
      setModal({ type: 'sedekah-thanks', title: t('sedekah.thanksTitle'), amount: formatRupiah(donation.amount), date: fridayLong(donation.friday), test: donation.test });
    } catch (e: any) {
      const status = Number(e?.status || 0);
      // Without an answer the attempt keeps its id, so trying again cannot give twice.
      if (status) attempt.current = null;
      if (status === 503) { notify(t('sedekah.soonToast')); void query.refetch(); } else notify(e?.message || t('sedekah.loadFailed'));
    } finally { setBusy(false); }
  };
  const toggleReminder = async (next: boolean) => {
    if (!userId) return;
    setReminder(next);
    await setSedekahReminder(userId, next);
    notify(t(next ? 'sedekah.reminderOn' : 'sedekah.reminderOff'));
  };

  const week = data?.week; const mine = data?.mine || []; const last = data?.last_given;
  return <Page title={t('sedekah.title')} subtitle={t('sedekah.subtitle')} testID="sedekah-screen">
    <Card style={s.hero} testID="sedekah-hero">
      {/* A picture, not only text: the two story characters carrying a food box, standing up from the tile's bottom edge. */}
      <View style={s.heroArtBox}><Image source={STORY_ART.sedekahGive} style={s.heroArt} resizeMode="contain" accessibilityIgnoresInvertColors testID="sedekah-hero-art" /></View>
      <View style={s.heroText}>
        <View style={s.titleRow}><T size={16} weight="800" style={[s.flexShrink, s.center]}>{t('sedekah.heroTitle')}</T>{!open && <SoonBadge />}</View>
        <T size={13} muted style={s.center}>{t('sedekah.heroText')}</T>
      </View>
      {!open && <View style={s.note} testID="sedekah-soon-note"><Icon name="time-outline" size={16} color={colors.onSurfaceSecondary} />
        <T size={12} color={colors.onSurfaceSecondary} style={s.flex}>{t('sedekah.soonNote')}</T></View>}
    </Card>

    <Card style={s.give} testID="sedekah-give-card">
      {/* The week's pool total is not shown (people should not watch how much others gave); only when it is given out. */}
      <View style={s.giveHead}><T size={15} weight="800">{t('sedekah.amountTitle')}</T>
        {!!week && <T size={12} muted testID="sedekah-give-date">{t('sedekah.givenOn', { date: fridayLong(week.friday) })}</T>}</View>
      {loadFailed && <Status error={{ message: t('sedekah.loadFailed') }} retry={() => query.refetch()} />}
      <View style={s.chips}>
        {SEDEKAH_AMOUNTS.map(value => <Tap key={value} testID={`sedekah-amount-${value}`} onPress={() => pick(value)} haptic={false}
          style={[s.chip, choice === value && s.chipOn]} accessibilityState={{ selected: choice === value }} accessibilityLabel={formatRupiah(value)}>
          <T size={13} weight="700" color={choice === value ? colors.goldInk : colors.onSurface}>{t('sedekah.thousand', { n: value / 1000 })}</T></Tap>)}
        <Tap testID="sedekah-amount-other" onPress={() => pick('other')} haptic={false} style={[s.chip, choice === 'other' && s.chipOn]} accessibilityState={{ selected: choice === 'other' }}>
          <T size={13} weight="700" color={choice === 'other' ? colors.goldInk : colors.onSurface}>{t('sedekah.other')}</T></Tap>
      </View>
      {choice === 'other' && <>
        <View style={s.inputRow}><T size={15} weight="700">Rp</T>
          <TextInput testID="sedekah-custom-input" value={custom} onChangeText={typeAmount} keyboardType="number-pad" maxLength={8}
            placeholder={t('sedekah.customPlaceholder')} placeholderTextColor={colors.muted} style={s.input} /></View>
        <T size={11} color={custom && !valid ? colors.warning : colors.onSurfaceTertiary}>{t('sedekah.customHint')}</T>
      </>}
      <Button testID="sedekah-give-button" title={open ? t('sedekah.give', { amount: formatRupiah(amount) }) : t('sedekah.soonButton')}
        icon={open ? 'heart' : 'time-outline'} disabled={!open || !valid} loading={busy || (!data && query.isLoading)} onPress={give} />
      {!!data?.test_mode && <T size={11} weight="700" color={colors.warning} testID="sedekah-test-note" style={s.center}>{t('sedekah.testNote')}</T>}
    </Card>

    <Card style={s.reminder} testID="sedekah-reminder-card">
      <View style={s.row}>
        <View style={s.rowIcon}><Art name="bell" size={30} /></View>
        <View style={s.flex}><T size={14} weight="700">{t('sedekah.reminder')}</T><T size={12} muted>{t('sedekah.reminderSub')}</T></View>
        <Toggle testID="sedekah-reminder-switch" value={!!reminder} disabled={reminder === null} onValueChange={toggleReminder} accessibilityLabel={t('sedekah.reminder')} />
      </View>
      {!!reminder && !notifAllowed && <Tap testID="sedekah-notif-hint" onPress={() => go('settings')} style={s.hint} haptic={false}>
        <Icon name="notifications-off-outline" size={16} color={colors.warning} /><T size={12} color={colors.warning} style={s.flex}>{t('sedekah.needNotif')}</T></Tap>}
    </Card>

    <Card style={s.history} testID="sedekah-history">
      <View style={s.row}><View style={s.rowIcon}><Art name="heart" size={30} /></View>
        <View style={s.flex}><T size={15} weight="800">{t('sedekah.mine')}</T>{!mine.length && <T size={12} muted>{t('sedekah.mineEmpty')}</T>}</View></View>
      {mine.map(item => <View key={item.id} style={s.item} testID={`sedekah-donation-${item.id}`}>
        <T size={14} weight="700" style={s.flex}>{formatRupiah(item.amount)}</T>
        {item.test && <View style={s.testTag}><T size={9} weight="800" color={colors.onActionSoft}>{t('sedekah.testTag')}</T></View>}
        <T size={12} muted>{dayOf(item.created_at)}</T>
      </View>)}
      <View style={s.divider} />
      <View style={s.row}><View style={s.rowIcon}><Art name="gift" size={30} /></View>
        <View style={s.flex}><T size={14} weight="800">{t('sedekah.lastGiven')}</T>
          <T size={12} muted testID="sedekah-last-given">{last ? t('sedekah.lastGivenText', { date: fridayLong(last.friday) }) : t('sedekah.lastGivenNone')}</T></View></View>
    </Card>
  </Page>;
}

const useStyles = makeStyles(c => ({
  flex: { flex: 1 }, flexShrink: { flexShrink: 1 }, center: { textAlign: 'center' },
  hero: { gap: 14, borderColor: c.gold },
  heroArtBox: { height: 168, borderRadius: 20, alignItems: 'center', justifyContent: 'flex-end', overflow: 'hidden', backgroundColor: c.tile, borderWidth: 1, borderColor: c.tileBorder },
  heroArt: { width: '100%', height: 156 },
  heroText: { gap: 4, alignItems: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, flexWrap: 'wrap' },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 12, borderRadius: 16, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border },
  give: { gap: 14 },
  giveHead: { gap: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minWidth: 64, height: 42, paddingHorizontal: 14, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderStrong },
  chipOn: { backgroundColor: c.gold, borderColor: c.gold },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 52, paddingHorizontal: 15, borderRadius: 15, backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderStrong },
  input: { flex: 1, height: 50, fontFamily: fontFor('600'), fontSize: 16, color: c.onSurface, outlineWidth: 0 },
  reminder: { gap: 12, padding: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  rowIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.tile, borderWidth: 1, borderColor: c.tileBorder },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 14, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border },
  history: { gap: 10 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 36 },
  testTag: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 7, backgroundColor: c.actionSoft },
  divider: { height: 1, backgroundColor: c.divider, marginVertical: 4 },
}));
