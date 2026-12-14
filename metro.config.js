// Lets Metro resolve the generated .sql migration files (Drizzle docs: Expo SQLite).
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.resolver.sourceExts.push('sql');

module.exports = config;
