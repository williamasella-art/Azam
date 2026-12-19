import { storage } from './utils/storage';

/**
 * What a dzikir alarm rings with: the phone's own alarm sounds, which the user already knows wake them up.
 * "" is the phone's current alarm sound; otherwise the URI of another alarm sound picked from the phone's
 * list. A recording of the user's own voice, when chosen, replaces it. Where the phone's sounds cannot be
 * reached (web), Azam's own tone plays instead.
 */
export type AlarmTone = string;
export const DEFAULT_ALARM_TONE: AlarmTone = '';
export const FALLBACK_ALARM_SOURCE = require('../assets/audio/dzikir_alarm.mp3');

/** A picked phone sound is a URI; anything else (missing, or an old Azam tone name) means the phone's own sound. */
export function alarmTone(value: unknown): AlarmTone {
  return typeof value === 'string' && value.length <= 1000 && /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : DEFAULT_ALARM_TONE;
}

// Device-only, like custom recordings: the server keeps the alarm, this phone keeps its sound.
const key = (userId: string) => `alarm-tones:${userId}`;

async function readTones(userId: string): Promise<Record<string, string>> {
  const value = await storage.getItem<any>(key(userId), {});
  return value && typeof value === 'object' ? value : {};
}

export async function getAlarmTone(userId: string, alarmId: string): Promise<AlarmTone> {
  return alarmTone((await readTones(userId))[alarmId]);
}

export async function setAlarmTone(userId: string, alarmId: string, tone: AlarmTone) {
  const tones = await readTones(userId);
  tones[alarmId] = alarmTone(tone);
  await storage.setItem(key(userId), tones as any);
}
