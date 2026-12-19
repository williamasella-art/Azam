import React, { useState } from 'react';
import { Share, TextInput, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Animated, { Easing, FadeInDown, LinearTransition, ZoomIn } from 'react-native-reanimated';
import { useApp } from '@/src/AppContext';
import { api } from '@/src/api';
import { fontFor, makeStyles, useTheme } from '@/src/theme';
import { Art, Button, Card, Icon, T, Tap } from './ui';
import { useI18n } from '@/src/i18n';
import { playSfx } from '@/src/sfx';

type Member = { id: string; name: string; done: number; me: boolean; nudged: boolean };
type Circle = { id: string; name: string; code: string; owner: boolean; members: Member[]; full: boolean };
type CirclesPayload = { circles: Circle[]; max_members: number; max_circles: number };
const easeOut = Easing.out(Easing.cubic);
const LAYOUT = LinearTransition.duration(260).easing(easeOut);

export function useCircles() {
  const { user } = useApp();
  return useQuery<CirclesPayload>({
    queryKey: ['circles', user?.user_id],
    queryFn: () => api('/circles'),
    enabled: !!user && !user.guest,
    staleTime: 30_000,
    refetchInterval: 90_000,
  });
}

/** Five dots: one per prayer logged today. Order and colour never rank people. */
function Dots({ done, size = 8 }: { done: number; size?: number }) {
  const { colors } = useTheme();
  return <View style={{ flexDirection: 'row', gap: 3 }} accessibilityLabel={`${done}/5`}>
    {Array.from({ length: 5 }, (_, i) => <View key={i} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: i < done ? colors.success : colors.border }} />)}
  </View>;
}

function Avatar({ name, done }: { name: string; done: number }) {
  const s = useStyles(); const { colors } = useTheme();
  return <View style={[s.avatar, { borderColor: done >= 5 ? colors.success : colors.border }]}><T weight="800" size={14} color={colors.brandDeep}>{name.slice(0, 1).toUpperCase()}</T></View>;
}

/** Compact card for the Progress screen. */
export function CircleCard() {
  const { user, setModal } = useApp(); const s = useStyles(); const { colors } = useTheme(); const { t } = useI18n();
  const circles = useCircles();
  if (!user) return null;
  const first = circles.data?.circles?.[0];
  const open = () => setModal({ type: 'circle', title: t('circle.title') });
  return <Animated.View entering={FadeInDown.duration(320).easing(easeOut)}>
    <Tap testID="circle-card" onPress={open} style={s.card}>
      <View style={s.cardHead}>
        <View style={s.iconWrap}><Art name="people" size={25} /></View>
        <View style={{ flex: 1 }}><T weight="800" size={15}>{first ? first.name : t('circle.title')}</T>
          <T size={11} muted>{first ? t('circle.todaySummary', { n: first.members.filter(m => m.done >= 5).length, total: first.members.length }) : user.guest ? t('circle.guest') : t('circle.pitch')}</T></View>
        <Icon name="chevron-forward" size={18} color={colors.muted} />
      </View>
      {first && <View style={s.avatarRow}>{first.members.map(m => <View key={m.id} style={{ alignItems: 'center', gap: 4 }}><Avatar name={m.name} done={m.done} /><Dots done={m.done} size={5} /></View>)}</View>}
    </Tap>
  </Animated.View>;
}

export function CircleSheet() {
  const { user, notify } = useApp(); const s = useStyles(); const { colors } = useTheme(); const { t } = useI18n();
  const circles = useCircles(); const client = useQueryClient();
  const [name, setName] = useState(''); const [code, setCode] = useState(''); const [busy, setBusy] = useState('');
  const refresh = () => client.invalidateQueries({ queryKey: ['circles', user?.user_id] });
  const run = async (key: string, fn: () => Promise<unknown>, done?: string) => {
    setBusy(key);
    try { await fn(); if (done) notify(done); playSfx('success'); await refresh(); } catch (error: any) { notify(error?.message || t('common.tryAgain')); } finally { setBusy(''); }
  };
  if (user?.guest) return <View style={s.body}><T size={13} muted style={{ lineHeight: 20 }}>{t('circle.guest')}</T></View>;
  const list = circles.data?.circles || [];
  const canAdd = list.length < (circles.data?.max_circles || 3);
  return <View style={s.body}>
    <Animated.View entering={FadeInDown.duration(300).easing(easeOut)}><T size={13} muted style={{ lineHeight: 20 }}>{t('circle.intro')}</T></Animated.View>
    {list.map((circle, ci) => <Animated.View key={circle.id} layout={LAYOUT} entering={FadeInDown.delay(60 * (ci + 1)).duration(300).easing(easeOut)}>
      <Card style={{ gap: 12 }} testID={`circle-${circle.id}`}>
        <View style={s.cardHead}><T weight="800" size={16} style={{ flex: 1 }}>{circle.name}</T><T size={11} muted>{circle.members.length}/{circles.data?.max_members || 5}</T></View>
        {circle.members.map((m, mi) => <Animated.View key={m.id} layout={LAYOUT} entering={FadeInDown.delay(40 * mi).duration(260).easing(easeOut)} style={s.member}>
          <Avatar name={m.name} done={m.done} />
          <View style={{ flex: 1, gap: 4 }}><T weight="700" size={14}>{m.me ? t('circle.you', { name: m.name }) : m.name}</T><Dots done={m.done} /></View>
          {m.done >= 5 ? <Animated.View entering={ZoomIn.duration(240)}><Icon name="checkmark-circle" size={22} color={colors.success} /></Animated.View>
            : m.me ? null : m.nudged ? <T size={11} muted>{t('circle.nudged')}</T>
            : <Tap testID={`circle-nudge-${m.id}`} disabled={!!busy} onPress={() => void run(`nudge-${m.id}`, () => api(`/circles/${circle.id}/nudge`, { member_id: m.id }), t('circle.nudgeSent', { name: m.name }))} style={s.nudge}>
              <Icon name="hand-left-outline" size={14} color={colors.onActionSoft} /><T size={11} weight="800" color={colors.onActionSoft}>{t('circle.nudge')}</T></Tap>}
        </Animated.View>)}
        <View style={s.codeRow}>
          <View style={{ flex: 1 }}><T size={10} muted weight="800" style={{ letterSpacing: 0.8 }}>{t('circle.code')}</T><T testID={`circle-code-${circle.id}`} size={22} weight="800" style={{ letterSpacing: 4 }}>{circle.code}</T></View>
          {!circle.full && <Button size="sm" icon="share-social" title={t('circle.invite')} onPress={() => void Share.share({ message: t('circle.inviteMessage', { name: circle.name, code: circle.code }) }).catch(() => {})} />}
        </View>
        <Tap testID={`circle-leave-${circle.id}`} onPress={() => void run(`leave-${circle.id}`, () => api(`/circles/${circle.id}/leave`, {}), t('circle.left'))} style={{ alignSelf: 'flex-start', minHeight: 36, justifyContent: 'center' }}>
          <T size={11} weight="700" color={colors.error}>{t('circle.leave')}</T></Tap>
      </Card>
    </Animated.View>)}
    {canAdd && <Animated.View layout={LAYOUT} entering={FadeInDown.delay(120).duration(300).easing(easeOut)} style={{ gap: 10 }}>
      <T weight="800" size={15}>{list.length ? t('circle.another') : t('circle.start')}</T>
      <View style={s.formRow}><TextInput testID="circle-name-input" value={name} onChangeText={setName} maxLength={40} placeholder={t('circle.namePlaceholder')} placeholderTextColor={colors.muted} style={[s.input, { flex: 1 }]} />
        <Button testID="circle-create-button" title={t('circle.create')} size="sm" loading={busy === 'create'} disabled={!name.trim() || !!busy} onPress={() => void run('create', () => api('/circles', { name: name.trim() }), t('circle.created')).then(() => setName(''))} /></View>
      <View style={s.formRow}><TextInput testID="circle-code-input" value={code} onChangeText={v => setCode(v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))} autoCapitalize="characters" placeholder={t('circle.codePlaceholder')} placeholderTextColor={colors.muted} style={[s.input, { flex: 1, letterSpacing: 3 }]} />
        <Button testID="circle-join-button" title={t('circle.join')} size="sm" variant="secondary" loading={busy === 'join'} disabled={code.length !== 6 || !!busy} onPress={() => void run('join', () => api('/circles/join', { code }), t('circle.joined')).then(() => setCode(''))} /></View>
    </Animated.View>}
    <T size={11} muted style={{ lineHeight: 16 }}>{t('circle.privacy')}</T>
  </View>;
}

const useStyles = makeStyles(c => ({
  body: { gap: 14 },
  card: { gap: 12, padding: 14, borderRadius: 22, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconWrap: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.tile, borderWidth: 1, borderColor: c.tileBorder },
  avatarRow: { flexDirection: 'row', gap: 14, flexWrap: 'wrap' },
  avatar: { width: 40, height: 40, borderRadius: 20, borderWidth: 2, alignItems: 'center', justifyContent: 'center', backgroundColor: c.brandSecondary },
  member: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  nudge: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36, paddingHorizontal: 10, borderRadius: 12, backgroundColor: c.actionSoft },
  codeRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 16, backgroundColor: c.glass },
  formRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { borderWidth: 1, borderColor: c.borderStrong, borderRadius: 15, height: 48, paddingHorizontal: 14, fontFamily: fontFor('500'), fontSize: 14, color: c.onSurface, backgroundColor: c.surface, outlineWidth: 0 },
}));
