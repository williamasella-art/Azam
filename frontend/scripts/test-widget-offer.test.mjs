// The widget offer: once after the first real use of a focus feature, once more a week after "later", then never.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(path.join(root, 'src/widgets/widgetOffer.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const mod = { exports: {} };
vm.runInThisContext(`(function(module,exports){${compiled}\n})`)(mod, mod.exports);
const { widgetOfferDue, parseWidgetOffers, formatWidgetOffers } = mod.exports;
const DAY = 24 * 60 * 60 * 1000; const now = Date.UTC(2026, 11, 18);

test('the first offer waits for the first real use of the blocker or time limit', () => {
  assert.equal(widgetOfferDue({ done: false, offers: 0, lastAt: 0 }, false, now), false);
  assert.equal(widgetOfferDue({ done: false, offers: 0, lastAt: 0 }, true, now), true);
});

test('after "later", the widget is offered once more only 7 days later', () => {
  const state = { done: false, offers: 1, lastAt: now };
  assert.equal(widgetOfferDue(state, true, now + 6 * DAY), false);
  assert.equal(widgetOfferDue(state, false, now + 7 * DAY), true, 'the second offer no longer needs the feature on');
});

test('never a third offer, and never after a widget was asked for', () => {
  assert.equal(widgetOfferDue({ done: false, offers: 2, lastAt: now }, true, now + 60 * DAY), false);
  assert.equal(widgetOfferDue({ done: true, offers: 1, lastAt: now }, true, now + 60 * DAY), false);
});

test('the count is stored as "count|time" and bad values read safely', () => {
  assert.deepEqual(parseWidgetOffers(formatWidgetOffers(1, now)), { offers: 1, lastAt: now });
  assert.equal(parseWidgetOffers(''), null);
  assert.deepEqual(parseWidgetOffers('x|y'), { offers: 0, lastAt: 0 });
});

test('the watcher uses the rule, ends offers when a widget exists, and the last offer says so', () => {
  const ui = readFileSync(path.join(root, 'src/widgets/WidgetShowcase.tsx'), 'utf8');
  assert.match(ui, /if \(!active \|\| !widgetOfferDue\(state, used, now\)\) return;/);
  assert.match(ui, /if \(\(await placedPrayerWidgets\(\)\) > 0\) \{ await storage\.setItem\(WIDGET_OFFER_DONE_KEY, true\); return; \}/);
  assert.match(ui, /last: offers >= WIDGET_MAX_OFFERS/);
  assert.match(ui, /testID="widget-prompt-last"/);
  assert.match(ui, /if \(result === 'requested'\) void storage\.setItem\(WIDGET_OFFER_DONE_KEY, true\)/);
});
