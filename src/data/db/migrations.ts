import bundled from './migrations/migrations';

/** The shape drizzle-kit generates for Expo (driver: 'expo') in migrations/migrations.js. */
export interface BundledMigrations {
  readonly journal: {
    entries: { idx: number; when: number; tag: string; breakpoints: boolean }[];
  };
  readonly migrations: Record<string, string>;
}

/** The generated migrations, with each .sql file inlined as a string at build time. */
export const bundledMigrations: BundledMigrations = bundled;
