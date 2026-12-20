// Meta ad events: only StartTrial / Subscribe after server verification, each purchase once,
// never for restores. Mocked storage and SDK; nothing is sent anywhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => readFileSync(path.join(root, relative), 'utf8');
function loadTs(relative, mocks = {}) {
  const code = ts.transpileModule(read(relative), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  } }).outputText;
  const module = { exports: {} };
  const requireMock = name => { if (name in mocks) return mocks[name]; throw new Error(`Unexpected dependency: ${name}`); };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename: relative })(requireMock, module, module.exports);
  return module.exports;
}

function fakeStorage() {
  const data = new Map();
  return {
    data,
    async getItem(key, fallback) { return data.has(key) ? JSON.parse(data.get(key)) : fallback; },
    async setItem(key, value) { data.set(key, JSON.stringify(value)); return true; },
    async removeItem(key) { data.delete(key); return true; },
  };
}
function load({ enabled = true, os = 'android' } = {}) {
  const storage = fakeStorage(); const sent = [];
  const meta = loadTs('src/meta-events.ts', {
    'expo-constants': { expoConfig: { extra: { metaEnabled: enabled } } },
    'react-native': { Platform: { OS: os } },
    './utils/storage': { storage },
    'react-native-fbsdk-next': { AppEventsLogger: { logEvent: (name, value, params) => sent.push({ name, value, params }) } },
  });
  return { meta, storage, sent };
}

const NOW = Date.UTC(2026, 11, 21, 10, 0);
const HOUR = 3600_000;
const annual = { plan: 'annual', priceMicros: 99_000_000_000, currency: 'IDR', at: NOW - 60_000 };
const ent = (phase, over = {}) => ({ active: true, source: 'google_play', phase, plan: 'annual', ...over });
const { meta } = load();
const empty = () => ({ trials: {}, paid: [] });

test('a trial started from this phone is a StartTrial, once', () => {
  const first = meta.conversionEvents(ent('trial'), 'tok-1', annual, empty(), NOW);
  assert.deepEqual(first.events.map(e => [e.name, e.currency, e.plan]), [['StartTrial', 'IDR', 'annual']]);
  assert.equal(first.usedCheckout, true);
  const again = meta.conversionEvents(ent('trial'), 'tok-1', annual, first.ledger, NOW);
  assert.deepEqual(again.events, []);
});

test('the trial turning paid later is a Subscribe at the real yearly price, without a new checkout', () => {
  const trial = meta.conversionEvents(ent('trial'), 'tok-1', annual, empty(), NOW);
  const paid = meta.conversionEvents(ent('paid'), 'tok-1', null, trial.ledger, NOW + 3 * 24 * HOUR);
  assert.deepEqual(paid.events.map(e => [e.name, e.value, e.currency]), [['Subscribe', 99000, 'IDR']]);
  assert.deepEqual(meta.conversionEvents(ent('paid'), 'tok-1', null, paid.ledger, NOW + 40 * 24 * HOUR).events, [],
    'a renewal or a later reopen is not counted again');
});

test('buying straight away is one Subscribe', () => {
  const monthly = { plan: 'monthly', priceMicros: 14_900_000_000, currency: 'IDR', at: NOW - 5000 };
  const result = meta.conversionEvents(ent('paid', { plan: 'monthly' }), 'tok-2', monthly, empty(), NOW);
  assert.deepEqual(result.events.map(e => [e.name, e.value, e.plan]), [['Subscribe', 14900, 'monthly']]);
});

test('restores, reinstalls and purchases from another phone are not conversions', () => {
  assert.deepEqual(meta.conversionEvents(ent('paid'), 'tok-3', null, empty(), NOW).events, []);
  assert.deepEqual(meta.conversionEvents(ent('trial'), 'tok-3', null, empty(), NOW).events, []);
  const stale = { ...annual, at: NOW - 4 * 24 * HOUR };
  assert.deepEqual(meta.conversionEvents(ent('paid'), 'tok-3', stale, empty(), NOW).events, []);
});

test('no money, no event: grace period, inactive, legacy trial', () => {
  assert.deepEqual(meta.conversionEvents(ent('grace'), 'tok-4', annual, empty(), NOW).events, []);
  assert.deepEqual(meta.conversionEvents(ent('paid', { active: false }), 'tok-4', annual, empty(), NOW).events, []);
  assert.deepEqual(meta.conversionEvents(ent('trial', { source: 'legacy_trial' }), 'tok-4', annual, empty(), NOW).events, []);
  assert.deepEqual(meta.conversionEvents(null, 'tok-4', annual, empty(), NOW).events, []);
});

test('the ledger never stores the purchase token and stays small', () => {
  let ledger = empty();
  for (let i = 0; i < 30; i++) ledger = meta.conversionEvents(ent('paid'), `token-${i}`, { ...annual, at: NOW }, ledger, NOW).ledger;
  assert.equal(ledger.paid.length, 20);
  assert.ok(!JSON.stringify(ledger).includes('token-'));
  assert.notEqual(meta.tokenKey('abc'), meta.tokenKey('acb'));
});

test('end to end: sends once with only the subscription details, and forgets a cancelled checkout', async () => {
  const { meta: live, storage, sent } = load();
  live.rememberCheckout({ plan: 'annual', priceMicros: 99_000_000_000, currency: 'IDR' });
  await new Promise(resolve => setTimeout(resolve, 0));
  await live.reportConversion(ent('paid'), 'purchase-token-xyz');
  await live.reportConversion(ent('paid'), 'purchase-token-xyz');
  assert.deepEqual(sent, [{ name: 'Subscribe', value: 99000, params: { fb_currency: 'IDR', fb_content_type: 'subscription', fb_content_id: 'annual' } }]);
  assert.equal(storage.data.has('meta-checkout'), false, 'the checkout is used up');
  assert.ok(![...storage.data.values()].some(value => value.includes('purchase-token-xyz')));
  live.rememberCheckout({ plan: 'monthly', priceMicros: 14_900_000_000, currency: 'IDR' });
  await new Promise(resolve => setTimeout(resolve, 0));
  live.forgetCheckout();
  await new Promise(resolve => setTimeout(resolve, 0));
  await live.reportConversion(ent('paid', { plan: 'monthly' }), 'restored-token');
  assert.equal(sent.length, 1);
});

test('off without a Meta App ID, and off on iOS and web', async () => {
  for (const options of [{ enabled: false }, { os: 'ios' }, { os: 'web' }]) {
    const { meta: off, storage, sent } = load(options);
    off.rememberCheckout({ plan: 'annual', priceMicros: 99_000_000_000, currency: 'IDR' });
    await off.reportConversion(ent('paid'), 'tok');
    assert.equal(off.metaEnabled, false);
    assert.deepEqual(sent, []); assert.equal(storage.data.size, 0);
  }
});

test('billing reports only after server verification and forgets cancelled checkouts', () => {
  const billing = read('src/billing.ts');
  assert.match(billing, /await accept\(entitlement, userId\);\r?\n\s+void reportConversion\(entitlement, purchase\.purchaseToken\);/);
  assert.ok(billing.indexOf('rememberCheckout(') < billing.indexOf('playBilling.purchase('));
  assert.match(billing, /result\.code === 1\) \{ forgetCheckout\(\);/);
  assert.match(billing, /event\.code === 1\) \{ forgetCheckout\(\);/);
});

test('the Meta SDK is configured only when the build has an App ID and client token', () => {
  const config = read('app.config.ts');
  assert.match(config, /const metaEnabled = \/\^\\d\+\$\/\.test\(metaAppId\) && !!metaClientToken;/);
  assert.match(config, /const metaPlugin = metaEnabled \?/);
  assert.match(config, /metaEnabled,\r?\n/);
  assert.doesNotMatch(config, /scheme: `fb/, 'no Facebook login parts');
});

test('the yearly plan carries the only gold label on the offer', () => {
  const offer = read('src/components/ProOffer.tsx');
  assert.equal((offer.match(/style=\{st\.saveTag\}/g) || []).length, 1);
  assert.match(offer, /testID="offer-best-tag"[^\n]*t\('pro\.best'\)/);
  assert.match(offer, /useState<'annual' \| 'semiannual' \| 'monthly'>\('annual'\)/);
});

test('the native Meta SDK is linked on Android only with the keys, and never on iOS', () => {
  const linking = env => {
    const saved = { id: process.env.META_APP_ID, token: process.env.META_CLIENT_TOKEN };
    delete process.env.META_APP_ID; delete process.env.META_CLIENT_TOKEN;
    Object.assign(process.env, env);
    try {
      const module = { exports: {} };
      vm.runInThisContext(`(function(module,process){${read('react-native.config.js')}\n})`)(module, process);
      return module.exports.dependencies['react-native-fbsdk-next'].platforms;
    } finally {
      for (const [key, value] of [['META_APP_ID', saved.id], ['META_CLIENT_TOKEN', saved.token]]) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
  };
  assert.deepEqual(linking({}), { ios: null, android: null });
  assert.deepEqual(linking({ META_APP_ID: '1234567890' }), { ios: null, android: null }, 'a token is needed too');
  assert.deepEqual(linking({ META_APP_ID: 'my-app', META_CLIENT_TOKEN: 'x' }), { ios: null, android: null });
  assert.deepEqual(linking({ META_APP_ID: ' 1234567890 ', META_CLIENT_TOKEN: 'x' }), { ios: null });
  const same = /const metaEnabled = \/\^\\d\+\$\/\.test\(metaAppId\) && !!/;
  assert.match(read('react-native.config.js'), same, 'same rule as app.config.ts');
  assert.deepEqual(JSON.parse(read('package.json')).expo.autolinking.ios.exclude, ['react-native-fbsdk-next']);
});

test('Settings tells users about Meta only in builds that send to Meta, in every language', () => {
  const settings = read('src/screens/Settings.tsx');
  assert.match(settings, /message: metaEnabled \? t\('ui9\.ads\.meta'\) : t\('ui2\.settings\.adsMsg'\)/);
  assert.match(settings, /metaEnabled \? `\$\{t\('ui2\.settings\.privacyMsg'\)\}\\n\\n\$\{t\('ui9\.privacy\.meta'\)\}`/);
  const strings = read('src/i18n-ui6.ts');
  for (const key of ['ui9.privacy.meta', 'ui9.ads.meta']) {
    assert.equal(strings.split(`"${key}":`).length - 1, 4, `${key} in id, en, ms and ar`);
  }
  const privacy = [...strings.matchAll(/"ui9\.privacy\.meta": ("(?:[^"\\]|\\.)*")/g)].map(match => JSON.parse(match[1]));
  for (const text of privacy) assert.match(text, /Meta SDK/);
  assert.match(privacy[0], /tidak pernah dikirim/, 'says what is never sent');
});
