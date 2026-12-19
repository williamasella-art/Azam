// Bundled pictures must never come from expo-image's disk cache (see src/image-cache.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, 'src/image-cache.ts');
const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const module = { exports: {} };
vm.runInThisContext(`(function(module,exports){${code}\n})`, { filename: file })(module, module.exports);
const { imageCache } = module.exports;

test('a bundled picture (require number) is cached in memory only', () => {
  assert.equal(imageCache(42), 'memory');
});

test('a file or web address keeps the disk cache', () => {
  assert.equal(imageCache({ uri: 'file:///data/user/0/app/files/backdrop.jpg' }), 'memory-disk');
  assert.equal(imageCache('https://example.com/a.png'), 'memory-disk');
});

test('the backdrop and the prayer card use the helper for every picture', () => {
  for (const relative of ['src/components/Backdrop.tsx', 'src/components/PrayerHeroBackground.tsx']) {
    const source = readFileSync(path.join(root, relative), 'utf8');
    const images = source.match(/<Image\b[\s\S]*?\/>/g) || [];
    assert.ok(images.length > 0, relative);
    for (const image of images) assert.match(image, /cachePolicy=\{imageCache\(/, `${relative}: ${image.slice(0, 80)}`);
  }
});
