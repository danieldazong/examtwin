// Inlines the generated .sql migration files as strings, so they are bundled into the app and
// available to Jest (Drizzle docs: Expo SQLite).
module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    plugins: [['inline-import', { extensions: ['.sql'] }]],
  };
};
