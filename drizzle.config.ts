import { defineConfig } from 'drizzle-kit';

/**
 * drizzle-kit settings for the on-device database (expo-sqlite). Generate a migration with
 * `npm run db:generate` after changing src/data/db/schema.ts (see docs/DEPLOYMENT.md).
 */
export default defineConfig({
  dialect: 'sqlite',
  driver: 'expo',
  schema: './src/data/db/schema.ts',
  out: './src/data/db/migrations',
});
