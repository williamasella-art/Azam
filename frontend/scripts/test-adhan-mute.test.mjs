import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const service = read('modules/azam-blocker/android/src/main/java/com/azam/blocker/AzamAdhanPlaybackService.kt');

test('the adhan notification pops up and carries a "Matikan suara azan" button that stops playback', () => {
  assert.match(service, /CHANNEL_ID = "azam-adhan-now"/);
  assert.match(service, /NotificationManager\.IMPORTANCE_HIGH/);
  assert.match(service, /deleteNotificationChannel\(OLD_CHANNEL_ID\)/);
  assert.match(service, /PendingIntent\.getService\(this, STOP_REQUEST, Intent\(this, AzamAdhanPlaybackService::class\.java\)\.setAction\(ACTION_STOP\)/);
  assert.match(service, /OverlayText\.get\(this, "adhanMute", "Matikan suara azan"\)/);
  assert.match(service, /\.addAction\(/);
  assert.match(service, /setContentIntent/);
  // The same builder serves the real adhan and the Settings test.
  assert.equal((service.match(/buildNotification\(/g) || []).length, 3);
});

test('the app can read and stop the scheduled adhan', () => {
  const mod = read('modules/azam-blocker/android/src/main/java/com/azam/blocker/AzamBlockerModule.kt');
  assert.match(mod, /AsyncFunction\("getAdhanStatus"\)/);
  assert.match(mod, /AsyncFunction\("stopAdhan"\)/);
  const index = read('modules/azam-blocker/src/index.ts');
  assert.match(index, /async getAdhanStatus\(\)/);
  assert.match(index, /async stopAdhan\(\)/);
});

test('while the app is open, the native adhan gets the prayer-time sheet with a mute button', () => {
  const player = read('src/components/AdhanPlayer.tsx');
  assert.match(player, /if \(nativeAdhanPlays\(settings, prayer\.name\)\) \{[\s\S]*?setModal\(\{ type: 'adhan', prayer: prayer\.name, time: prayer\.time, native: true \}\)/);
  assert.match(player, /AppState\.addEventListener\('change'/);
  assert.match(player, /void nativeBlocker\.stopAdhan\(\)/);
  assert.match(player, /title=\{t\('ui4\.adhan\.mute'\)\}/);
});

test('notification copy is sent in all four languages', () => {
  const ui4 = read('src/i18n-ui4.ts');
  for (const key of ['ui4.adhan.mute', 'ui4.adhan.notifTitle', 'ui4.adhan.notifText', 'ui4.adhan.previewTitle']) {
    assert.equal((ui4.match(new RegExp(`"${key.replaceAll('.', '\\.')}":`, 'g')) || []).length, 4, key);
  }
  assert.match(read('src/blocker.ts'), /texts\.adhanMute = translate\('ui4\.adhan\.mute'\)/);
});

const popups = read('modules/azam-blocker/android/src/main/java/com/azam/blocker/PrayerPopups.kt');

test('the pre-adhan reminder and the playing adhan show as cards in the middle of the screen', () => {
  assert.match(popups, /TYPE_ACCESSIBILITY_OVERLAY/);
  assert.match(popups, /FrameLayout\.LayoutParams\(width, -2, Gravity\.CENTER\)/);
  // Before the adhan: "{minutes} menit lagi azan {prayer}", and the notification it replaces is removed.
  assert.match(popups, /OverlayText\.get\(service, "beforeTitle"/);
  assert.match(popups, /"prayer-before:\$\{entry\.date\}:\$\{entry\.prayer\}"/);
  // While the adhan sounds: the mute button stops it.
  assert.match(popups, /OverlayText\.get\(service, "adhanMute", "Matikan suara azan"\)[\s\S]*?AzamAdhanPlaybackService\.stop\(service\)/);
  // Only on an unlocked screen, and not inside Azam (its own sheet has the button).
  assert.match(popups, /isKeyguardLocked/);
  assert.match(popups, /service\.foregroundPackage\(\) != service\.packageName/);
  const a11y = read('modules/azam-blocker/android/src/main/java/com/azam/blocker/AzamAccessibilityService.kt');
  assert.match(a11y, /popups\?\.onConfigChanged\(config\)/);
  assert.match(a11y, /lastForegroundPackage = foregroundPackage\n\s*popups\?\.refresh\(\)/);
  assert.match(service, /AzamAccessibilityService\.instance\?\.onAdhanSoundChanged\(\)/);
});

test('the card follows the prayer notifications and the pre-adhan notification has a fixed id', () => {
  const blocker = read('src/blocker.ts');
  assert.match(blocker, /\.\.\.soonReminder\(settings\)/);
  assert.match(blocker, /if \(!settings\?\.notifications\) return \{ soonMinutes: 0, soonPrayers: \[\] \}/);
  const notifications = read('src/components/PrayerNotifications.tsx');
  assert.match(notifications, /const id = `prayer-\$\{item\.kind\}:\$\{item\.date\}:\$\{item\.prayer\}`;/);
  // Reminders left behind by older runs are cancelled too (they fired twice, at an old city's times).
  assert.match(notifications, /getAllScheduledNotificationsAsync\(\)[\s\S]*?type === 'prayer'\) ids\.add\(item\.identifier\)/);
  const store = read('modules/azam-blocker/android/src/main/java/com/azam/blocker/BlockerStore.kt');
  assert.match(store, /soonMinutes = json\.optLong\("soonMinutes", 0L\)/);
  assert.match(store, /soonPrayers = json\.optStringSet\("soonPrayers"\)/);
});

test('notifications carry the Azam mark, not a generic alarm clock', () => {
  const dzikir = read('modules/azam-blocker/android/src/main/java/com/azam/blocker/AzamDzikirAlarmService.kt');
  for (const source of [service, dzikir]) {
    assert.doesNotMatch(source, /ic_lock_idle_alarm/);
    assert.match(source, /NotificationBranding\.apply\(this, /);
  }
  assert.match(read('modules/azam-blocker/android/src/main/java/com/azam/blocker/NotificationBranding.kt'), /setSmallIcon\(R\.drawable\.azam_notification\)[\s\S]*setLargeIcon/);
  // The expo-notifications icon is a white silhouette on transparency (Android draws only the alpha).
  assert.match(read('app.json'), /"icon": "\.\/assets\/images\/notification-icon\.png"/);
  assert.match(read('app.config.ts'), /\['expo-notifications', \{ icon: '\.\/assets\/images\/notification-icon\.png'/);
  const png = readFileSync(new URL('../assets/images/notification-icon.png', import.meta.url));
  assert.equal(png[25], 6, 'RGBA');
});
