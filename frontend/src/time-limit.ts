import { BLOCKED_PACKAGE_MAP } from './blocker-apps';

/** Daily social-media time (Pro): settings helpers shared by the card, the app picker and the native sync. */
export const MINUTES = [15, 30, 45, 60, 90, 120] as const;
const KNOWN_APPS = ['Instagram', 'TikTok', 'YouTube', 'Facebook', 'X'];
const DEFAULT_TIME_APPS = ['Instagram', 'TikTok', 'YouTube', 'Facebook'];
export const MAX_TIME_PACKAGES = 30;

/** "steps": breaks of 5, 10, 15, 30, 45 then 60 min with 5 min of use between them; "day": locked until tomorrow. */
export const timeLimitMode = (settings: any): 'steps' | 'day' => settings?.time_limit_mode === 'day' ? 'day' : 'steps';
export const timeLimitMinutes = (settings: any) => (MINUTES as readonly number[]).includes(Number(settings?.time_limit_minutes)) ? Number(settings.time_limit_minutes) : 30;

/** The older choice by name (five known apps). */
export function timeLimitApps(settings: any): string[] {
  const chosen = Array.isArray(settings?.time_limit_apps) ? settings.time_limit_apps.filter((name: unknown) => KNOWN_APPS.includes(String(name))) : DEFAULT_TIME_APPS;
  return chosen.length ? chosen : DEFAULT_TIME_APPS;
}

/** Every package of the named apps (TikTok has regional builds). */
export const timeLimitPackages = (apps: string[]) => [...new Set(apps.flatMap(name => [...(BLOCKED_PACKAGE_MAP[name] || []), ...(name === 'TikTok' ? ['com.ss.android.ugc.aweme'] : [])]))];

/** The apps that share the daily minutes: any installed apps picked by the user, else the named defaults. */
export function timeLimitPackageList(settings: any): string[] {
  const picked = Array.isArray(settings?.time_limit_packages)
    ? settings.time_limit_packages.filter((pkg: unknown): pkg is string => typeof pkg === 'string' && pkg.length > 0 && pkg.length <= 120) : [];
  return picked.length ? [...new Set<string>(picked)].slice(0, MAX_TIME_PACKAGES) : timeLimitPackages(timeLimitApps(settings));
}
