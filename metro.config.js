// Metro configuration (Expo).
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Lets Metro resolve the generated .sql migration files (Drizzle docs: Expo SQLite).
config.resolver.sourceExts.push('sql');

/**
 * D33: "@dev-content" is resolved at bundle time. Only when EXPO_PUBLIC_DEV_CONTENT is exactly "1"
 * does it point to the development content; every other build gets the stub (null), so the
 * development questions are not in the bundle at all. Changing the variable needs a cleared Metro
 * cache ("npx expo start -c"). Must never be set for preview or production builds (checked in M11).
 */
const DEV_CONTENT_ENABLED = process.env.EXPO_PUBLIC_DEV_CONTENT === '1';
const DEV_CONTENT_FILE = path.resolve(
  __dirname,
  DEV_CONTENT_ENABLED ? 'exams/dev-content.ts' : 'exams/dev-content.stub.ts',
);

const upstreamResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === '@dev-content') return { type: 'sourceFile', filePath: DEV_CONTENT_FILE };
  return (upstreamResolveRequest ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
