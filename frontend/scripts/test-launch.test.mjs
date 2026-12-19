// The launch: Android's splash is held until LaunchCurtain draws an identical copy, which opens
// onto the finished first screen. These guard the pieces that keep it seamless and fast.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => readFileSync(path.join(root, relative), 'utf8');

test('the curtain copies the native launch screen (colour and icon width from app.json)', () => {
  const plugins = JSON.parse(read('app.json')).expo.plugins;
  const splash = plugins.find(plugin => Array.isArray(plugin) && plugin[0] === 'expo-splash-screen')[1];
  const curtain = read('src/components/LaunchCurtain.tsx');
  assert.match(curtain, new RegExp(`LAUNCH_BG = '${splash.backgroundColor}'`, 'i'));
  assert.match(curtain, new RegExp(`const ICON = ${splash.imageWidth};`));
  // Whole icon inside Android's 192 dp launch-icon circle (a 200 dp square lost its sides on HyperOS).
  assert.ok(splash.imageWidth * 0.6098 <= 96, `icon ${splash.imageWidth} dp fits the launch-icon mask`);
  // No light rim once the window opens: the band's hole overlaps the icon's edge instead of meeting it.
  assert.match(curtain, /const SEAM = 1;/);
  assert.match(curtain, /borderRadius: ICON_RADIUS \+ band \+ SEAM, borderWidth: band \+ SEAM/);
});

test('the native splash is held until the curtain hides it, with a fail-safe', () => {
  const layout = read('app/_layout.tsx');
  assert.match(layout, /SplashScreen\.preventAutoHideAsync\(\)/);
  assert.match(layout, /setTimeout\(\(\) => SplashScreen\.hide\(\), \d+\)/);
  assert.match(read('src/components/LaunchCurtain.tsx'), /SplashScreen\.hide\(\)/);
  assert.match(read('app/_layout.tsx'), /<LaunchCurtain \/>/);
  assert.match(read('app/index.tsx'), /markLaunchPart\('screen'\)/);
});

test('Home tells the curtain it is ready only from its real content, once laid out', () => {
  const home = read('src/screens/Home.tsx');
  const mark = home.indexOf("onLayout={() => markLaunchPart('home')}");
  const skeleton = home.indexOf('return <HomeSkeleton />');
  assert.ok(mark > 0 && skeleton > 0 && mark > skeleton, 'marked in the main return, after the skeleton branch');
});

test('background work waits for the curtain: watchers and the server refresh', () => {
  const index = read('app/index.tsx');
  assert.match(index, /return useLaunchPart\('settled'\) \? children : null;/);
  assert.match(index, /<BackgroundWork>\{<><PrayerNotifications \/>/);
  assert.match(read('src/AppContext.tsx'), /if \(openedFromCache\) await whenLaunchPart\('settled'\);/);
});

test('startup opens on the stored account and settings before asking the server', () => {
  const context = read('src/AppContext.tsx');
  const cached = context.indexOf("readCachedResponse<any>('/settings')");
  const server = context.indexOf("api('/auth/me'");
  assert.ok(cached > 0 && server > cached, 'cached settings are read before /auth/me');
  assert.match(context, /placeholderData: storedPrayers\?\.path === prayersPath/);
});

test('Home skips its entrance animations when it opens under the curtain', () => {
  const home = read('src/screens/Home.tsx');
  assert.match(home, /const \[underCurtain\] = useState\(\(\) => !isLaunchPartDone\('opened'\)\);/);
  assert.match(home, /<LayoutAnimationConfig skipEntering=\{underCurtain\}>/);
});

test('Android launch screen stays up until the first screen is ready, then hands over to the curtain', () => {
  const curtain = read('src/components/LaunchCurtain.tsx');
  const ready = curtain.indexOf('if (started.current || !size || !iconShown || !(ready || timedOut)) return;');
  const hide = curtain.indexOf('SplashScreen.hide();');
  assert.ok(ready > 0 && hide > ready, 'hide() only in the opening effect, after the readiness check');
  assert.equal(curtain.split('SplashScreen.hide()').length, 2, 'called in one place');
});
