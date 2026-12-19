// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    // scripts/cmd-guard is the hosting platform's command guard (plain CommonJS with vendored code), not app code.
    ignores: ['dist/*', 'scripts/cmd-guard/**'],
  },
]);
