'use no memo';
import React from 'react';
import { FlexWidget, ImageWidget, OverlapWidget, TextWidget, type ColorProp } from 'react-native-android-widget';
import { themes } from '@/src/theme';
import { translate } from '@/src/i18n';
import { ICON3D } from '@/src/assets';
import type { WidgetData } from './widgetData';
import { coverSize, prayerWidgetModel, skyFor, type PrayerWidgetModel, type PrayerWidgetSize } from './prayerWidgetModel';

// Home-screen widgets are drawn natively outside React (no hooks), with the static "Langit" hero tokens:
// the same scene per prayer, the same navy shade and the same gold accent as the Home "next prayer" card.
const c = themes.light;
const tone = (hex: string, alpha = 1) => (alpha >= 1 ? hex : `${hex}${Math.round(alpha * 255).toString(16).padStart(2, '0')}`) as ColorProp;
const BOLD = 'PlusJakartaSans-Bold';
const HEAVY = 'PlusJakartaSans-ExtraBold';
const MEDIUM = 'PlusJakartaSans-Medium';
const FALLBACK = { wide: { width: 320, height: 170 }, square: { width: 170, height: 170 } };

type Props = { data: WidgetData | null; size: PrayerWidgetSize; width?: number; height?: number; now?: Date };

/** Next prayer, its time and the minutes left, on the prayer's own scene. 4×2 adds the day's five times. */
export function PrayerWidget({ data, size, width, height, now }: Props) {
  const w = width && width > 40 ? width : FALLBACK[size].width;
  const h = height && height > 40 ? height : FALLBACK[size].height;
  const model = prayerWidgetModel(data, now);
  const sky = skyFor(model?.sky);
  const cover = coverSize(sky.ratio, w, h);
  return <OverlapWidget clickAction="OPEN_APP" style={{ width: 'match_parent', height: 'match_parent', borderRadius: 24, overflow: 'hidden', backgroundColor: tone(c.heroShade) }}>
    <ImageWidget image={sky.image as any} imageWidth={cover.width} imageHeight={cover.height} resizeMode="cover" style={{ width: 'match_parent', height: 'match_parent' }} />
    <FlexWidget style={{ width: 'match_parent', height: 'match_parent', backgroundGradient: { from: tone(c.heroShade, size === 'wide' ? 0.12 : 0.25), to: tone(c.heroShade, 0.92), orientation: 'TOP_BOTTOM' } }} />
    {!model ? <Empty lang={data?.lang} /> : size === 'wide' ? <Wide model={model} h={h} /> : <Square model={model} w={w} h={h} />}
  </OverlapWidget>;
}

/** Sizes are dp; the tiers keep every line whole on short launchers (110 dp) and add parts as room grows. */
function Wide({ model, h }: { model: PrayerWidgetModel; h: number }) {
  const strip = h >= 148;
  const roomy = h >= 176;
  const footer = !!model.footer && (strip ? roomy : h >= 124);
  return <FlexWidget style={{ width: 'match_parent', height: 'match_parent', padding: strip && !roomy ? 12 : 14, flexDirection: 'column', justifyContent: 'flex-end' }}>
    <FlexWidget style={{ width: 'match_parent', flex: 1, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'flex-start' }}>
      {model.city ? <City text={model.city} /> : null}
    </FlexWidget>
    <Eyebrow text={model.eyebrow} size={10} />
    <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', alignItems: 'flex-end', marginTop: 2 }}>
      <FlexWidget style={{ flex: 1, flexDirection: 'column' }}>
        <TextWidget text={model.name} maxLines={1} truncate="END" style={{ fontSize: 16, fontFamily: BOLD, color: tone(c.heroInk) }} />
        <TextWidget text={model.time} maxLines={1} style={{ fontSize: strip && !roomy ? 32 : 34, fontFamily: HEAVY, color: tone(c.heroInk) }} />
      </FlexWidget>
      <FlexWidget style={{ marginBottom: 6, marginLeft: 8 }}><Countdown text={model.left} /></FlexWidget>
    </FlexWidget>
    {footer ? <Footer text={model.footer} /> : null}
    {strip ? <Times model={model} /> : null}
  </FlexWidget>;
}

function Square({ model, w, h }: { model: PrayerWidgetModel; w: number; h: number }) {
  const tight = h < 130;
  return <FlexWidget style={{ width: 'match_parent', height: 'match_parent', padding: 12, flexDirection: 'column', justifyContent: 'flex-end' }}>
    {tight ? null : <Eyebrow text={model.eyebrow} size={9} />}
    <TextWidget text={model.name} maxLines={1} truncate="END" style={{ fontSize: 15, fontFamily: BOLD, color: tone(c.heroInk), marginTop: tight ? 0 : 2 }} />
    <TextWidget text={model.time} maxLines={1} style={{ fontSize: tight || w < 130 ? 26 : 30, fontFamily: HEAVY, color: tone(c.heroInk) }} />
    <FlexWidget style={{ marginTop: 4 }}><Countdown text={model.left} small /></FlexWidget>
    {model.footer && h >= 160 ? <Footer text={model.footer} /> : null}
  </FlexWidget>;
}

function Eyebrow({ text, size }: { text: string; size: number }) {
  return <TextWidget text={text} maxLines={1} truncate="END" style={{ fontSize: size, fontFamily: HEAVY, color: tone(c.heroMuted), letterSpacing: 1 }} />;
}

/** The Home card's countdown chip: 3D hourglass + time left, on frosted glass. */
function Countdown({ text, small }: { text: string; small?: boolean }) {
  const icon = small ? 13 : 16;
  return <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', flexGap: small ? 4 : 6, backgroundColor: tone(c.heroInk, 0.16), borderRadius: small ? 10 : 12, paddingHorizontal: small ? 8 : 10, paddingVertical: small ? 4 : 6 }}>
    <ImageWidget image={ICON3D.hourglass} imageWidth={icon} imageHeight={icon} />
    <TextWidget text={text} maxLines={1} truncate="END" style={{ fontSize: small ? 11 : 12, fontFamily: BOLD, color: tone(c.heroInk) }} />
  </FlexWidget>;
}

function City({ text }: { text: string }) {
  return <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', flexGap: 4, backgroundColor: tone(c.heroShade, 0.5), borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3 }}>
    <ImageWidget image={ICON3D.pin} imageWidth={12} imageHeight={12} />
    <TextWidget text={text} maxLines={1} truncate="END" style={{ fontSize: 10, fontFamily: BOLD, color: tone(c.heroInk) }} />
  </FlexWidget>;
}

function Footer({ text }: { text: string }) {
  return <TextWidget text={text} maxLines={1} truncate="END" style={{ fontSize: 10, fontFamily: MEDIUM, color: tone(c.heroMuted), marginTop: 2 }} />;
}

/** The day's five times; the next one is gold, those already passed are dimmed. */
function Times({ model }: { model: PrayerWidgetModel }) {
  return <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', marginTop: 8, flexGap: 4 }}>
    {model.row.map(p => <FlexWidget key={p.key} style={{ width: 0, flex: 1, flexDirection: 'column', alignItems: 'center', paddingVertical: 4, borderRadius: 10,
      backgroundColor: p.next ? tone(c.gold) : tone(c.heroInk, 0.1) }}>
      <TextWidget text={p.label} maxLines={1} truncate="END" style={{ fontSize: 9, fontFamily: BOLD, color: p.next ? tone(c.goldInk) : tone(c.heroMuted, p.past ? 0.6 : 1) }} />
      <TextWidget text={p.time} maxLines={1} style={{ fontSize: 12, fontFamily: HEAVY, color: p.next ? tone(c.goldInk) : tone(c.heroInk, p.past ? 0.6 : 1) }} />
    </FlexWidget>)}
  </FlexWidget>;
}

function Empty({ lang }: { lang?: WidgetData['lang'] }) {
  return <FlexWidget style={{ width: 'match_parent', height: 'match_parent', padding: 14, justifyContent: 'flex-end' }}>
    <TextWidget text={translate('ui3.widget.openToLoadSchedule', undefined, lang)} maxLines={3} style={{ fontSize: 12, fontFamily: BOLD, color: tone(c.heroInk) }} />
  </FlexWidget>;
}
