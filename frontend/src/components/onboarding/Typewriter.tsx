import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Text } from 'react-native';
import { T } from '@/src/components/ui';

export const STORY = { ink: '#EAF3FB', muted: 'rgba(214,231,247,0.62)', gold: '#F5C86A', red: '#FF6B78', green: '#4ADE80', goldInk: '#3A2A08' };
const TONE = [STORY.ink, STORY.gold, STORY.red];

/** "*gold*" and "!red!" mark the words that light up. */
export function parseMarks(text: string) {
  return text.split(/(\*[^*]+\*|![^!]+!)/).filter(Boolean).map(part =>
    part.startsWith('*') && part.endsWith('*') ? { text: part.slice(1, -1), tone: 1 }
      : part.startsWith('!') && part.endsWith('!') && part.length > 1 ? { text: part.slice(1, -1), tone: 2 } : { text: part, tone: 0 });
}

/**
 * Types a caption out letter by letter. The rest of the line is laid out but transparent, so the
 * paragraph never jumps. Remount (key) per line; `full` shows it all at once.
 */
export function Typewriter({ text, full, onDone, size = 22, testID }: { text: string; full?: boolean; onDone?: () => void; size?: number; testID?: string }) {
  const parts = useMemo(() => parseMarks(text), [text]);
  const total = parts.reduce((sum, part) => sum + part.text.length, 0);
  const [typed, setTyped] = useState(0);
  const shown = full ? total : typed;
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; });
  useEffect(() => {
    if (shown >= total) { if (total > 0) done.current?.(); return; }
    const timer = setTimeout(() => setTyped(value => Math.min(total, value + (total > 48 ? 2 : 1))), 28);
    return () => clearTimeout(timer);
  }, [shown, total]);
  const starts = parts.map((_, i) => parts.slice(0, i).reduce((sum, part) => sum + part.text.length, 0));
  return <T testID={testID} size={size} weight="800" color={STORY.ink} style={{ textAlign: 'center', letterSpacing: -0.4 }} accessibilityLabel={parts.map(p => p.text).join('')}>
    {parts.map((part, i) => {
      const left = shown - starts[i];
      const visible = part.text.slice(0, Math.max(0, left));
      const hidden = part.text.slice(Math.max(0, left));
      return <Text key={i}><Text style={{ color: TONE[part.tone] }}>{visible}</Text><Text style={{ color: 'transparent' }}>{hidden}</Text></Text>;
    })}
  </T>;
}
