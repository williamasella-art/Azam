// Account deletion inside the app (Google Play requirement): server first, then this phone, then sign out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => readFileSync(path.join(root, relative), 'utf8');

test('deleteAccount asks the server first and only then clears this phone', () => {
  const context = read('src/AppContext.tsx');
  const start = context.indexOf('const deleteAccount = async () => {');
  assert.ok(start > 0);
  const body = context.slice(start, context.indexOf('\n  };', start));
  const order = ["api('/account', undefined, 'DELETE'", 'deleteAllCustomAlarmAudio(departingUser)',
    'clearOfflineMutations(departingUser)', 'alarms-cache:', 'await logout();'].map(part => body.indexOf(part));
  assert.ok(order.every(index => index > 0), 'every step is there');
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'server, recordings, queue, cache, sign out');
  assert.doesNotMatch(body.slice(0, order[0]), /catch/, 'a failed server delete is not swallowed');
  assert.match(context, /value=\{\{[^}]*deleteAccount,/);
});

test('Settings and the dialog are wired, with the Play subscription warning', () => {
  const settings = read('src/screens/Settings.tsx');
  assert.match(settings, /testID="settings-delete-account-button"[^\n]*type: 'delete-account'/);
  assert.match(settings, /actionTitle: t\('ui9\.privacy\.full'\), action: \(\) => void Linking\.openURL\(PRIVACY_POLICY_URL\)/);
  const overlay = read('src/components/GlobalOverlay.tsx');
  assert.match(overlay, /modal\.type === 'delete-account' && <DeleteAccountConfirm \/>/);
  for (const key of ['ui9.account.deleteBody', 'ui9.account.deletePlay', 'ui9.account.deleteConfirm', 'ui9.account.deleteFailed']) {
    assert.ok(overlay.includes(`t('${key}')`), key);
  }
  const strings = read('src/i18n-ui6.ts');
  for (const key of ['ui9.account.delete', 'ui9.account.deleteTitle', 'ui9.account.deleteBody', 'ui9.account.deletePlay',
    'ui9.account.deleteConfirm', 'ui9.account.deleteFailed', 'ui9.privacy.full']) {
    assert.equal(strings.split(`"${key}":`).length - 1, 4, `${key} in id, en, ms and ar`);
  }
});

test('the public pages the app and the Play listing point to', () => {
  const legal = read('src/legal.ts');
  assert.match(legal, /PRIVACY_POLICY_URL = 'https:\/\/williamasella-art\.github\.io\/Azam\/privacy\/'/);
  assert.match(legal, /ACCOUNT_DELETION_URL = 'https:\/\/williamasella-art\.github\.io\/Azam\/hapus-akun\/'/);
});
