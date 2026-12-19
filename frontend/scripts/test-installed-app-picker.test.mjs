// Tests do not query a real phone, grant permissions, or send settings to a server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { loadI18n } from './i18n-for-tests.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function loadTs(relative, mocks = {}) {
  const file = path.join(root, relative);
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } }).outputText;
  const module = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename: file })(name => {
    if (name in mocks) return mocks[name];
    if (/(^|\/)i18n$/.test(name)) return loadI18n();
    throw new Error(`Unexpected dependency: ${name}`);
  }, module, module.exports);
  return module.exports;
}
const helpers = loadTs('src/blocker-apps.ts');
const installed = (label = 'WhatsApp', packageName = 'com.whatsapp') => ({ label, packageName });
const empty = () => ({ custom_apps: [], blocked_apps: [], blocked_packages: [] });

test('normalization keeps installed labels/packages, excludes Azam, deduplicates and sorts', () => {
  const apps = helpers.normalizeInstalledBlockerApps([
    { label: ' Zeta ', packageName: ' com.zeta ', icon: 'base64' }, installed('Alpha', 'com.alpha'),
    installed('Duplicate', 'com.zeta'), installed('Azam', 'com.azam'), installed('', 'com.empty'),
    installed('No package', ''), null, { label: 42, packageName: 'com.bad' },
  ], 'com.azam');
  assert.deepEqual(apps.map(app => app.label), ['Alpha', 'Zeta']);
  assert.equal(apps[1].packageName, 'com.zeta');
  assert.equal(apps[1].icon, 'base64');
  assert.throws(() => helpers.normalizeInstalledBlockerApps({}, 'com.azam'));
});

test('installed selection saves the actual package with no manual name/category fields', () => {
  const settings = empty();
  const patch = helpers.selectInstalledBlockerApp(settings, installed());
  assert.deepEqual(patch, { custom_apps: [{ name: 'WhatsApp', category: 'Lainnya', package: 'com.whatsapp' }],
    blocked_apps: ['WhatsApp'], blocked_packages: ['com.whatsapp'] });
  assert.deepEqual(settings, empty()); // no mutation of caller settings
  assert.throws(() => helpers.selectInstalledBlockerApp(settings, installed('Fake', '')), /tidak valid/);
});

test('built-in apps select their existing tile instead of creating duplicate custom apps', () => {
  for (const [name, packages] of Object.entries(helpers.BLOCKED_PACKAGE_MAP)) {
    for (const pkg of packages) {
      const patch = helpers.selectInstalledBlockerApp(empty(), installed(`${name} localized`, pkg));
      assert.deepEqual(patch.custom_apps, []);
      assert.deepEqual(patch.blocked_apps, [name]);
      assert.deepEqual(patch.blocked_packages, [pkg]);
    }
  }
});

test('a different package with a reserved display label never selects the wrong built-in app', () => {
  for (const name of ['Instagram', 'Game']) {
    const patch = helpers.selectInstalledBlockerApp(empty(), installed(name, 'com.other'));
    assert.deepEqual(patch.blocked_apps, [`${name} (aplikasi lain)`]);
    assert.deepEqual(patch.blocked_packages, ['com.other']);
    assert.equal(helpers.BLOCKED_PACKAGE_MAP[patch.blocked_apps[0]], undefined);
  }
});

test('repeated selection is idempotent and existing custom package/category names are retained', () => {
  const first = helpers.selectInstalledBlockerApp(empty(), installed(), 'Game');
  assert.deepEqual(helpers.selectInstalledBlockerApp(first, installed('Localized WhatsApp'), 'Lainnya'), first);
  assert.equal(helpers.isInstalledBlockerAppSelected(first, installed()), true);
  assert.equal(helpers.isInstalledBlockerAppSelected(empty(), installed()), false);
});

test('legacy manual app without a package can be repaired by picking the installed app', () => {
  const settings = { ...empty(), custom_apps: [{ name: 'whatsapp', category: 'Sosmed', package: '' }], blocked_apps: ['whatsapp'] };
  const patch = helpers.selectInstalledBlockerApp(settings, installed());
  assert.equal(patch.custom_apps.length, 1);
  assert.deepEqual(patch.custom_apps[0], { name: 'whatsapp', category: 'Sosmed', package: 'com.whatsapp' });
  assert.deepEqual(patch.blocked_apps, ['whatsapp']);
});

test('same display name with a different package does not overwrite another app', () => {
  const first = helpers.selectInstalledBlockerApp(empty(), installed());
  assert.throws(() => helpers.selectInstalledBlockerApp(first, installed('WhatsApp', 'com.other')), /nama ini/);
  assert.equal(first.custom_apps[0].package, 'com.whatsapp');
});

test('selection validates backend limits, including known variants used by native config', () => {
  const full = { ...empty(), blocked_apps: Array.from({ length: 30 }, (_, i) => `App ${i}`) };
  assert.throws(() => helpers.selectInstalledBlockerApp(full, installed()), /Maksimal 30/);
  const packages = { ...empty(), blocked_packages: Array.from({ length: 29 }, (_, i) => `com.app${i}`) };
  assert.throws(() => helpers.selectInstalledBlockerApp(packages, installed('TikTok', 'com.zhiliaoapp.musically')), /Maksimal 30/);
  const custom = { ...empty(), custom_apps: Array.from({ length: 60 }, (_, i) => ({ name: `App ${i}`, category: 'Lainnya', package: `com.app${i}` })) };
  assert.throws(() => helpers.selectInstalledBlockerApp(custom, installed()), /sudah penuh/);
});

test('deselecting a custom tile removes its native package and reselecting restores it', () => {
  const first = helpers.selectInstalledBlockerApp(empty(), installed());
  const off = { ...first, ...helpers.toggleBlockerAppSelection(first, 'WhatsApp') };
  assert.deepEqual(off.blocked_apps, []);
  assert.deepEqual(off.blocked_packages, []);
  assert.equal(helpers.isInstalledBlockerAppSelected(off, installed()), false);
  const on = helpers.toggleBlockerAppSelection(off, 'WhatsApp');
  assert.deepEqual(on.blocked_packages, ['com.whatsapp']);
  assert.equal(off.custom_apps.length, 1); // library metadata remains
});

test('four tiles and three gutters fit compact, medium and large phone grids', () => {
  for (const width of [220, 244, 280, 320, 360, 480]) {
    const tile = helpers.blockerAppTileWidth(width);
    assert.ok(tile >= 44);
    assert.equal(tile * 4 + 10 * 3, width);
  }
  assert.equal(helpers.blockerAppTileWidth(0), undefined);
});

test('the blocker screen and pickers share one cached loader; Azam\'s own list is used before launcher-kit', async () => {
  let nativeCalls = 0, kitCalls = 0;
  const bridge = loadTs('src/blocker.ts', {
    'expo-constants': { expoConfig: { android: { package: 'com.azam' } } },
    'react-native': { Platform: { OS: 'android' } },
    '../modules/azam-blocker/src': { getInstalledApps: async () => { nativeCalls++; await new Promise(done => setTimeout(done, 5)); return [{ ...installed(), icon: 'file:///cache/app-icons/com.whatsapp-1.png' }, installed('Azam', 'com.azam')]; } },
    './blocker-apps': helpers, './prayer-method': loadTs('src/prayer-method.ts'), './prayer-offsets': loadTs('src/prayer-offsets.ts'), './ayat-cards': loadTs('src/ayat-cards.ts'),
    'react-native-launcher-kit': { InstalledApps: { getSortedApps: async () => { kitCalls++; return []; } } },
  });
  assert.equal(bridge.cachedInstalledApps(), null);
  const [a, b] = await Promise.all([bridge.loadInstalledApps(), bridge.loadInstalledApps()]);
  assert.equal(nativeCalls, 1); // calls in flight are shared
  assert.equal(a, b);
  assert.deepEqual(a.map(app => app.packageName), ['com.whatsapp']);
  assert.match(a[0].icon, /^file:/);
  assert.deepEqual([...bridge.cachedInstalledPackages()], ['com.whatsapp']);
  assert.deepEqual([...await bridge.loadInstalledPackages()], ['com.whatsapp']);
  assert.equal(kitCalls, 0);
});

test('without Azam\'s native list the launcher-kit fallback is used', async () => {
  let kitCalls = 0;
  const bridge = loadTs('src/blocker.ts', {
    'expo-constants': { expoConfig: { android: { package: 'com.azam' } } },
    'react-native': { Platform: { OS: 'android' } },
    '../modules/azam-blocker/src': { getInstalledApps: async () => null },
    './blocker-apps': helpers, './prayer-method': loadTs('src/prayer-method.ts'), './prayer-offsets': loadTs('src/prayer-offsets.ts'), './ayat-cards': loadTs('src/ayat-cards.ts'),
    'react-native-launcher-kit': { InstalledApps: { getSortedApps: async options => {
      kitCalls++; assert.deepEqual(options, { includeVersion: false, includeAccentColor: false });
      return [installed()];
    } } },
  });
  assert.equal((await bridge.loadInstalledApps()).length, 1);
  assert.equal(kitCalls, 1);
});

test('missing native module and malformed native responses do not crash the page', async () => {
  for (const platform of ['web', 'android']) {
    const bridge = loadTs('src/blocker.ts', {
      'expo-constants': {}, 'react-native': { Platform: { OS: platform } },
      '../modules/azam-blocker/src': { getInstalledApps: async () => null },
      './blocker-apps': helpers, './prayer-method': loadTs('src/prayer-method.ts'), './prayer-offsets': loadTs('src/prayer-offsets.ts'), './ayat-cards': loadTs('src/ayat-cards.ts'),
    });
    assert.equal(await bridge.loadInstalledApps(), null);
    assert.equal(await bridge.loadInstalledPackages(), null);
  }
});

function find(tree, id) {
  if (!tree || typeof tree !== 'object') return;
  if (tree.props?.testID === id) return tree;
  for (const child of [tree.props?.children].flat(Infinity)) {
    const result = find(child, id); if (result) return result;
  }
}
function rows(tree, out = []) {
  if (!tree || typeof tree !== 'object') return out;
  if (tree.props?.app && tree.props?.onToggle) out.push(tree);
  for (const child of [tree.props?.children].flat(Infinity)) rows(child, out);
  return out;
}
const rowOf = (tree, pkg) => rows(tree).find(row => row.props.app.packageName === pkg);
function pickerHarness({ platform = 'android', apps = [installed()], settings = empty(), update = async () => true, modal = {} } = {}) {
  const slots = [], requests = [], patches = [], modals = [], notices = [];
  let effects = [];
  let cursor = 0;
  const element = (type, props) => ({ type, props });
  const react = {
    useState: initial => {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
      return [slots[index], next => { slots[index] = typeof next === 'function' ? next(slots[index]) : next; }];
    },
    useRef: initial => {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { current: initial };
      return slots[index];
    },
    useCallback: fn => fn,
    useMemo: fn => fn(),
    memo: fn => fn,
    useEffect: (fn, deps) => {
      const index = cursor++;
      const prev = slots[index];
      if (!prev || !deps || deps.some((dep, i) => dep !== prev.deps[i])) { slots[index] = { deps: deps || [] }; effects.push(fn); }
    },
  };
  globalThis.requestAnimationFrame = fn => setTimeout(fn, 0); globalThis.cancelAnimationFrame = clearTimeout;
  const { InstalledAppPicker } = loadTs('src/components/InstalledAppPicker.tsx', {
    react,
    'react/jsx-runtime': { jsx: element, jsxs: element, Fragment: 'Fragment' },
    'react-native': { View: 'View', TextInput: 'TextInput', Platform: { OS: platform } },
    'expo-image': { Image: 'Image' },
    '@/src/i18n': loadI18n(),
    '@/src/AppContext': { useModal: () => modal, useApp: () => ({ settings, modal, updateSettings: async patch => { patches.push(patch); return update(patch); },
      setModal: value => modals.push(value), notify: message => notices.push(message) }) },
    '@/src/blocker': { cachedInstalledApps: () => null, loadInstalledApps: async () => { requests.push(true); return typeof apps === 'function' ? apps() : apps; } },
    '@/src/blocker-apps': helpers,
    '@/src/time-limit': loadTs('src/time-limit.ts', { './blocker-apps': helpers }),
    '@/src/theme': { useTheme: () => ({ colors: {} }), makeStyles: fn => () => fn({}), fontFor: () => 'font' },
    './ui': { Icon: 'Icon', T: 'T', Tap: 'Tap', Button: 'Button', Status: 'Status' },
  });
  const render = () => {
    cursor = 0; const tree = InstalledAppPicker();
    const pending = effects; effects = []; pending.forEach(fn => fn());
    return tree;
  };
  render();
  return { render, requests, patches, modals, notices };
}
const settle = () => new Promise(resolve => setTimeout(resolve, 10));
const phone = [installed('Instagram', 'com.instagram.android'), installed('TikTok', 'com.ss.android.ugc.trill'), installed('WhatsApp', 'com.whatsapp'), installed('Kalkulator', 'com.calc')];

test('a first blocker selection starts with the recommended apps ticked; saving with enable switches the blocker on', async () => {
  const h = pickerHarness({ apps: phone, modal: { enable: true } });
  await settle(); h.render(); await settle();
  const tree = h.render();
  assert.equal(h.requests.length, 1);
  assert.equal(rowOf(tree, 'com.instagram.android').props.on, true);
  assert.equal(rowOf(tree, 'com.ss.android.ugc.trill').props.on, true);
  assert.equal(rowOf(tree, 'com.whatsapp').props.on, false);
  rowOf(tree, 'com.whatsapp').props.onToggle('com.whatsapp');
  rowOf(h.render(), 'com.ss.android.ugc.trill').props.onToggle('com.ss.android.ugc.trill');
  await find(h.render(), 'installed-app-save').props.onPress(); await settle();
  assert.equal(h.patches.length, 1);
  assert.equal(h.patches[0].blocker_enabled, true);
  assert.deepEqual(h.patches[0].blocked_packages.sort(), ['com.instagram.android', 'com.whatsapp']);
  assert.deepEqual(h.modals, [null]);
  assert.equal(h.notices.length, 1);
});

test('an existing selection is shown as it is, not replaced by the recommended apps', async () => {
  const settings = helpers.selectInstalledBlockerApp(empty(), installed());
  const h = pickerHarness({ apps: phone, settings }); await settle();
  const tree = h.render();
  assert.equal(rowOf(tree, 'com.whatsapp').props.on, true);
  assert.equal(rowOf(tree, 'com.instagram.android').props.on, false);
  await find(tree, 'installed-app-save').props.onPress(); await settle();
  assert.equal(h.patches[0].blocker_enabled, undefined);
});

test('the time-limit picker saves packages to time_limit_packages', async () => {
  const h = pickerHarness({ apps: phone, modal: { target: 'time' } }); await settle();
  const tree = h.render();
  assert.equal(rowOf(tree, 'com.instagram.android').props.on, true); // default named apps
  rowOf(tree, 'com.calc').props.onToggle('com.calc');
  await find(h.render(), 'installed-app-save').props.onPress(); await settle();
  assert.deepEqual(h.patches[0].time_limit_packages.sort(), ['com.calc', 'com.instagram.android', 'com.ss.android.ugc.trill']);
});

test('failed saves keep the picker open; repeated taps during save are ignored; nothing ticked is refused', async () => {
  let resolve;
  const h = pickerHarness({ apps: phone, update: () => new Promise(done => { resolve = done; }) }); await settle();
  const save = find(h.render(), 'installed-app-save');
  save.props.onPress(); save.props.onPress();
  assert.equal(h.patches.length, 1);
  resolve(false); await settle();
  assert.equal(h.modals.length, 0);
  assert.ok(find(h.render(), 'add-app-error'));
  const empty = pickerHarness({ apps: [installed()] }); await settle();
  await find(empty.render(), 'installed-app-save').props.onPress();
  assert.equal(empty.patches.length, 0);
  assert.ok(find(empty.render(), 'add-app-error'));
});

test('long lists render in chunks and every app becomes reachable; search narrows by name', async () => {
  const apps = Array.from({ length: 105 }, (_, i) => installed(`App ${i}`, `com.app${i}`));
  const h = pickerHarness({ apps }); await settle();
  for (let i = 0; i < 6; i++) { h.render(); await settle(); }
  assert.ok(rowOf(h.render(), 'com.app104'));
  find(h.render(), 'installed-app-search').props.onChangeText('app 7');
  const names = rows(h.render()).map(row => row.props.app.label);
  assert.ok(names.includes('App 7') && names.every(name => name.includes('App 7')));
});

test('unavailable Android module or empty list offers retry', async () => {
  for (const apps of [null, []]) {
    const h = pickerHarness({ apps }); await settle();
    const retry = find(h.render(), 'add-app-retry-button');
    assert.ok(retry);
    retry.props.onPress(); h.render(); await settle();
    assert.equal(h.requests.length, 2);
  }
});

test('web and iOS never read Android apps', async () => {
  for (const platform of ['web', 'ios']) {
    const h = pickerHarness({ platform }); await settle();
    assert.ok(find(h.render(), 'installed-apps-unavailable'));
  }
});

test('Focus: Add sits after Game; the blocker switch opens the picker with enable; tiles use real app icons', () => {
  const source = readFileSync(path.join(root, 'src/screens/Focus.tsx'), 'utf8');
  const grid = source.slice(source.indexOf('<View testID="blocked-app-grid"'), source.indexOf('<Button testID="blocker-demo-button"'));
  assert.ok(grid.indexOf('APPS.map') < grid.indexOf('testID="add-app-button"'));
  assert.ok(grid.indexOf('testID="add-app-button"') < grid.indexOf('customApps.map'));
  assert.match(grid, /AppIcon uri=/);
  assert.match(source, /type: 'add-app', enable: true/);
  assert.match(source, /blockerAppTileWidth\(appGridWidth\)/);
  assert.doesNotMatch(source, /AppState\.addEventListener\('change', state => \{ if \(state === 'active'\) void refreshInstalledApps/);
  const sheets = readFileSync(path.join(root, 'src/components/FormSheets.tsx'), 'utf8');
  assert.match(sheets, /InstalledAppPicker as AddAppSheet/);
});

test('multi-select patch sets every installed app as ticked and keeps apps that are not on this phone', () => {
  const apps = [installed('Instagram', 'com.instagram.android'), installed('TikTok', 'com.ss.android.ugc.trill'), installed('WhatsApp', 'com.whatsapp')];
  const settings = { custom_apps: [{ name: 'Old', category: 'Lainnya', package: 'com.old' }], blocked_apps: ['TikTok', 'Old', 'Game'], blocked_packages: ['com.ss.android.ugc.trill', 'com.old'] };
  const patch = helpers.blockerSelectionPatch(settings, apps, new Set(['com.instagram.android', 'com.whatsapp']));
  assert.deepEqual(patch.blocked_apps.sort(), ['Game', 'Instagram', 'Old', 'WhatsApp']);
  assert.deepEqual(patch.blocked_packages.sort(), ['com.instagram.android', 'com.old', 'com.whatsapp']);
  assert.ok(patch.custom_apps.some(app => app.package === 'com.whatsapp'));
  assert.ok(helpers.RECOMMENDED_PACKAGES.includes('com.instagram.android'));
  const none = helpers.blockerSelectionPatch(settings, apps, new Set());
  assert.deepEqual(none.blocked_apps.sort(), ['Game', 'Old']);
});
