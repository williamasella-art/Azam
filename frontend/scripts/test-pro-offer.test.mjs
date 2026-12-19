// The Pro offer shows only Play prices and an honest yearly saving.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, 'src/pro-offer.ts');
const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const mod = { exports: {} };
vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename: file })(name => { if (name === 'react') return { useSyncExternalStore: () => null }; if (name === 'react-native') return { Platform: { OS: 'android' } }; throw new Error(name); }, mod, mod.exports);
const { planPricing, giftPricing, GIFT_OFFER_ID } = mod.exports;

const offer = (basePlanId, priceMicros, price, offerId = null, currency = 'IDR') => ({ basePlanId, offerId, price, priceMicros, currency });

test('yearly saving is the real gap to twelve monthly payments, rounded down', () => {
  const p = planPricing([offer('monthly', 16_900_000_000, 'Rp16.900'), offer('annual', 169_000_000_000, 'Rp169.000'), offer('annual', 169_000_000_000, 'Rp169.000', 'trial-annual-3d')], 'id-ID');
  assert.equal(p.savePercent, 16);
  assert.equal(p.annual.price, 'Rp169.000');
  assert.match(p.annual.perMonth, /14\.083/);
  assert.equal(p.monthly.price, 'Rp16.900');
});

test('no saving badge when currencies differ, prices are missing, or yearly is not cheaper', () => {
  assert.equal(planPricing([offer('monthly', 5_000_000, '$5', null, 'USD'), offer('annual', 169_000_000_000, 'Rp169.000')], 'id-ID').savePercent, null);
  assert.equal(planPricing([offer('annual', 169_000_000_000, 'Rp169.000')], 'id-ID').savePercent, null);
  assert.equal(planPricing([offer('monthly', 10_000_000_000, 'Rp10.000'), offer('annual', 130_000_000_000, 'Rp130.000')], 'id-ID').savePercent, null);
  const empty = planPricing([], 'id-ID');
  assert.equal(empty.annual, null); assert.equal(empty.monthly, null);
});

const gift = (introPriceMicros, introPrice, extra = {}) => ({ ...offer('annual', 169_000_000_000, 'Rp169.000', GIFT_OFFER_ID), period: 'P1Y', introPriceMicros, introPrice, introPeriod: 'P1Y', introCycles: 1, ...extra });

test('welcome gift shows the real first-year discount from Play', () => {
  assert.deepEqual(giftPricing([gift(84_500_000_000, 'Rp84.500')]), { intro: 'Rp84.500', regular: 'Rp169.000', percent: 50 });
  assert.equal(giftPricing([gift(118_300_000_000, 'Rp118.300')]).percent, 30);
});

test('no gift step without a real, cheaper, one-year intro offer', () => {
  assert.equal(giftPricing([offer('annual', 169_000_000_000, 'Rp169.000')]), null);
  assert.equal(giftPricing([gift(0, null)]), null);
  assert.equal(giftPricing([gift(169_000_000_000, 'Rp169.000')]), null);
  assert.equal(giftPricing([gift(84_500_000_000, 'Rp84.500', { introCycles: 2 })]), null);
  assert.equal(giftPricing([gift(14_000_000_000, 'Rp14.000', { introPeriod: 'P1M' })]), null);
});

test('the test-build preview walks plans → gift → trial with sample prices and can buy nothing', () => {
  const { sampleOffers, PREVIEW_REASON } = mod.exports;
  const gift = giftPricing(sampleOffers());
  assert.ok(gift, 'the sample gift opens into a discount');
  assert.equal(gift.percent, 50);
  const src = readFileSync(path.join(root, 'src/components/ProOffer.tsx'), 'utf8');
  const dev = readFileSync(path.join(root, 'src/components/DevTools.tsx'), 'utf8');
  // Only in test builds, never with Play's real list mixed in, and every buy button stops at a toast.
  assert.match(src, /const preview = devToolsEnabled && offer\.reason === PREVIEW_REASON;/);
  assert.match(src, /preview \? sampleOffers\(\) : demoOffers\(\) \?\? billing\?\.offers \?\? \[\]/);
  assert.match(src, /if \(preview\) \{ notify\(t\('ui10\.offer\.previewOnly'\)\); return; \}\s+const chosen/);
  assert.match(src, /if \(offer\.open && pro && !preview\) hideProOffer\(\)/);
  assert.match(src, /testID="offer-preview-tag"/, 'the sample prices are labelled as samples');
  assert.match(dev, /if \(!devToolsEnabled\) return null;[\s\S]*showProOffer\('plans', PREVIEW_REASON\)/);
  assert.equal(PREVIEW_REASON, 'preview');
});

test('watching the guide again ends on the Pro offer, only for members without Pro', () => {
  const intro = readFileSync(path.join(root, 'src/screens/Intro.tsx'), 'utf8');
  assert.match(intro, /offerAfter\.current = showIntro && !!user && !hasPro\(settings\)/);
  assert.match(intro, /finishIntro\(prefs\);\s+if \(offer\) showProOffer\('plans', GUIDE_REASON\);/);
  // Leaving the replay early (back on the first scene) does not open it.
  assert.match(intro, /const close = useCallback\(\(\) => setShowIntro\(false\), \[setShowIntro\]\);/);
});

test('six months is offered next to yearly and monthly, at the real Play price and saving', () => {
  const p = planPricing([offer('monthly', 16_900_000_000, 'Rp16.900'), offer('semiannual', 89_000_000_000, 'Rp89.000'), offer('annual', 169_000_000_000, 'Rp169.000')], 'id-ID');
  assert.equal(p.semiannual.price, 'Rp89.000');
  assert.match(p.semiannual.perMonth, /14\.833/);
  assert.equal(p.semiSavePercent, 12, '(6 × 16.900 − 89.000) / 101.400, rounded down');
  assert.equal(p.savePercent, 16, 'yearly stays the best deal');
  const without = planPricing([offer('monthly', 16_900_000_000, 'Rp16.900'), offer('annual', 169_000_000_000, 'Rp169.000')], 'id-ID');
  assert.equal(without.semiannual, null, 'no 6-month row until Play offers the base plan');
  assert.equal(without.semiSavePercent, null);
  assert.ok(mod.exports.sampleOffers().some(o => o.basePlanId === 'semiannual'), 'the test-build preview shows it too');
  const src = readFileSync(path.join(root, 'src/components/ProOffer.tsx'), 'utf8');
  assert.match(src, /\{pricing\.semiannual && <Tap testID="offer-plan-semiannual"/);
  const order = ['offer-plan-annual', 'offer-plan-semiannual', 'offer-plan-monthly'].map(id => src.indexOf(`testID="${id}"`));
  assert.ok(order[0] < order[1] && order[1] < order[2], 'yearly, 6 months, monthly');
  assert.match(src, /plan === 'semiannual' \? t\('ui9\.offer\.billedSemi'\)/);
  assert.match(src, /plan === 'semiannual' && !pricing\.semiannual\) \? 'annual' : plan/, 'never buys a plan Play stopped offering');
});
