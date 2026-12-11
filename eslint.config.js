const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const prettierRecommended = require('eslint-plugin-prettier/recommended');

module.exports = defineConfig([
  expoConfig,
  prettierRecommended,
  {
    ignores: ['design/**', 'website/**', 'node_modules/**', '.expo/**', 'dist/**', 'coverage/**'],
  },
]);
