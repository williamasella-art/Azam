// Local-only tests for Subuh Mode alarms.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function loadTs(relative, mocks = {}) {
  const file = path.join(root, relative);
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  } }).outputText;
  const module = { exports: {} };
  const requireMock = name => {
    if (name in mocks) return mocks[name];
    throw new Error(`Unexpected dependency: ${name}`);
  };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename: file })(requireMock, module, module.exports);
  return module.exports;
}

const { subuhModeAlarms, isSubuhModeAlarm } = loadTs('src/subuh-mode.ts');

const schedule = [
  { date: '2026-12-13', prayer: 'Subuh', time: '04:01' },
  { date: '2026-12-14', prayer: 'Subuh', time: '04:02' },
  { date: '2026-12-14', prayer: 'Zuhur', time: '11:50' },
  { date: '2026-12-15', prayer: 'Subuh', time: '04:02' },
];

test('off by default', () => {
  assert.deepEqual(subuhModeAlarms(schedule, {}, 'Subuh', '2026-12-14'), []);
});

test('follows each day Subuh time plus offset, skips past days', () => {
  const alarms = subuhModeAlarms(schedule, { subuh_mode: true, subuh_offset: 20, timezone: 'Asia/Jakarta' }, 'Subuh', '2026-12-14');
  assert.deepEqual(alarms.map(a => [a.date, a.time]), [['2026-12-14', '04:22'], ['2026-12-15', '04:22']]);
  assert.ok(alarms.every(a => isSubuhModeAlarm(a.id) && a.repeat === 'once' && a.enabled));
});

test('invalid offset falls back to 10 minutes', () => {
  const [alarm] = subuhModeAlarms(schedule, { subuh_mode: true, subuh_offset: 45 }, 'Subuh', '2026-12-15');
  assert.equal(alarm.time, '04:12');
});
