import { translate } from './i18n';

export const BLOCKED_PACKAGE_MAP: Record<string, string[]> = {
  Instagram: ['com.instagram.android'],
  TikTok: ['com.zhiliaoapp.musically', 'com.ss.android.ugc.trill'],
  YouTube: ['com.google.android.youtube'],
  X: ['com.twitter.android'],
  Facebook: ['com.facebook.katana'],
  Chrome: ['com.android.chrome'],
};

export type InstalledBlockerApp = { label: string; packageName: string; icon?: string };

/** Picked for a new blocker or time limit, when installed: social, short-video and browser apps. */
export const RECOMMENDED_PACKAGES: readonly string[] = [
  ...Object.values(BLOCKED_PACKAGE_MAP).flat(), 'com.ss.android.ugc.aweme', 'com.instagram.barcelona', 'com.snapchat.android',
  'com.pinterest', 'com.reddit.frontpage', 'video.like', 'com.smile.gifmaker', 'com.kwai.video',
];

/** The whole blocker selection from the multi-select picker: every installed app is set as [selected] says; apps
 * not on this phone keep their state. Throws (translated) past the limits. */
export function blockerSelectionPatch(settings: AppSettings, apps: InstalledBlockerApp[], selected: Set<string>, category = 'Lainnya') {
  const installed = new Set(apps.map(app => app.packageName));
  const customPackage = (name: string) => (settings.custom_apps || []).find(item => item.name === name)?.package;
  const onPhone = (name: string) => (BLOCKED_PACKAGE_MAP[name] || [customPackage(name)]).some(pkg => !!pkg && installed.has(pkg));
  let next: AppSettings = {
    custom_apps: [...(settings.custom_apps || [])],
    blocked_apps: (settings.blocked_apps || []).filter(name => !onPhone(name)),
    blocked_packages: (settings.blocked_packages || []).filter(pkg => !installed.has(pkg)),
  };
  for (const app of apps) if (selected.has(app.packageName)) next = { ...next, ...selectInstalledBlockerApp(next, app, category) };
  return { custom_apps: next.custom_apps || [], blocked_apps: next.blocked_apps || [], blocked_packages: next.blocked_packages || [] };
}
type CustomApp = { name: string; category: string; package?: string };
type AppSettings = { blocked_apps?: string[]; blocked_packages?: string[]; custom_apps?: CustomApp[] };

/** Keep four tiles within the measured grid, including all three gutters. */
export function blockerAppTileWidth(width: number) {
  return width > 30 ? (width - 30) / 4 : undefined;
}

export function normalizeInstalledBlockerApps(value: unknown, ownPackage: string): InstalledBlockerApp[] {
  if (!Array.isArray(value)) throw new Error(translate('ui1.apps.listUnreadable'));
  const packages = new Set<string>();
  return value.flatMap(app => {
    const label = typeof app?.label === 'string' ? app.label.trim() : '';
    const packageName = typeof app?.packageName === 'string' ? app.packageName.trim() : '';
    if (!label || !packageName || packageName === ownPackage || packages.has(packageName)) return [];
    packages.add(packageName);
    return [{ label, packageName, icon: typeof app.icon === 'string' ? app.icon : undefined }];
  }).sort((a, b) => a.label.localeCompare(b.label));
}

function builtInName(packageName: string) {
  return Object.keys(BLOCKED_PACKAGE_MAP).find(name => BLOCKED_PACKAGE_MAP[name].includes(packageName));
}

export function isInstalledBlockerAppSelected(settings: AppSettings, app: InstalledBlockerApp) {
  const names = settings.blocked_apps || [];
  const custom = (settings.custom_apps || []).find(item => item.package === app.packageName);
  const known = builtInName(app.packageName);
  return (settings.blocked_packages || []).includes(app.packageName)
    || (!!known && names.includes(known)) || (!!custom && names.includes(custom.name));
}

export function toggleBlockerAppSelection(settings: AppSettings, name: string) {
  const selected = (settings.blocked_apps || []).includes(name);
  const packages = [...(BLOCKED_PACKAGE_MAP[name] || []), ...(settings.custom_apps || [])
    .filter(item => item.name === name && item.package).map(item => item.package!)];
  return {
    blocked_apps: selected ? (settings.blocked_apps || []).filter(item => item !== name) : [...(settings.blocked_apps || []), name],
    blocked_packages: selected ? (settings.blocked_packages || []).filter(pkg => !packages.includes(pkg))
      : [...new Set([...(settings.blocked_packages || []), ...packages])],
  };
}

/** Only accepts a real installed package; existing settings and legacy labels are preserved. */
export function selectInstalledBlockerApp(settings: AppSettings, app: InstalledBlockerApp, category = 'Lainnya') {
  const label = app.label.trim();
  const packageName = app.packageName.trim();
  if (!label || !packageName || packageName.length > 120) throw new Error(translate('ui1.apps.invalid'));
  const customApps = [...(settings.custom_apps || [])];
  const known = builtInName(packageName);
  const existingIndex = customApps.findIndex(item => item.package === packageName
    || (!item.package && item.name.toLowerCase() === label.toLowerCase()));
  const reservedLabel = label === 'Game' || Object.hasOwn(BLOCKED_PACKAGE_MAP, label);
  const name = known || (existingIndex >= 0 ? customApps[existingIndex].name
    : reservedLabel ? translate('ui1.apps.otherApp', { label }) : label.slice(0, 60));
  if (!known) {
    if (customApps.some((item, index) => index !== existingIndex && item.name.toLowerCase() === name.toLowerCase())) {
      throw new Error(translate('ui1.apps.duplicate'));
    }
    if (existingIndex >= 0) customApps[existingIndex] = { ...customApps[existingIndex], package: packageName };
    else customApps.push({ name, package: packageName, category: category === 'Game' ? 'Game' : 'Lainnya' });
  }
  const blockedApps = [...new Set([...(settings.blocked_apps || []), name])];
  const blockedPackages = [...new Set([...(settings.blocked_packages || []), packageName])];
  const effectivePackages = new Set([...blockedPackages,
    ...blockedApps.flatMap(item => BLOCKED_PACKAGE_MAP[item] || []),
    ...customApps.filter(item => blockedApps.includes(item.name)).map(item => item.package).filter(Boolean)]);
  if (blockedApps.length > 30 || effectivePackages.size > 30) throw new Error(translate('ui1.apps.max'));
  if (customApps.length > 60) throw new Error(translate('ui1.apps.full'));
  return { custom_apps: customApps, blocked_apps: blockedApps, blocked_packages: blockedPackages };
}
