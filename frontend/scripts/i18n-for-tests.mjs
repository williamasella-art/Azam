// Loads the real src/i18n.ts (and its string modules) for node tests, pinned to Indonesian.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function loadModule(file, mocks) {
  const source = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  } }).outputText;
  const module = { exports: {} };
  const scope = vm.createContext({ console, Intl, Date, Math, JSON, Object, Array, String, Number, Promise });
  vm.runInContext(`(function(require,module,exports){${code}\n})`, scope, { filename: file })(name => {
    if (name in mocks) return mocks[name];
    throw new Error(`Unexpected dependency in ${file}: ${name}`);
  }, module, module.exports);
  return module.exports;
}

let cached;
export function loadI18n(lang = 'id') {
  if (!cached) {
    const strings = Object.fromEntries(['i18n-more', 'i18n-ui1', 'i18n-ui2', 'i18n-ui3', 'i18n-ui4', 'i18n-ui5', 'i18n-ui6', 'i18n-sedekah']
      .map(name => [`./${name}`, loadModule(`${name}.ts`, {})]));
    cached = loadModule('i18n.ts', {
      ...strings,
      react: { useSyncExternalStore: (_subscribe, get) => get(), useMemo: factory => factory() },
      'react-native': {
        Platform: { OS: 'android' }, DevSettings: { reload() {} },
        I18nManager: { isRTL: false, allowRTL() {}, forceRTL() {}, swapLeftAndRightInRTL() {} },
      },
    });
  }
  cached.setLanguage(lang);
  return cached;
}
