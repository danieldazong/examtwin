# src/data

The only layer that touches storage (D11, D20). Repositories over the on-device SQLite database
(expo-sqlite with Drizzle ORM). Supabase and the sync outbox logic come in later milestones.

- `db/`: schema, generated migrations, the device client (`openAppDatabase`) and the
  `AppDatabase` type. Nothing outside `src/data` may import it (lint).
- `repositories/`: content, attempt and user exam repositories. Each takes the database as a
  parameter, validates every write and read, and returns typed results.
- `ids.ts`: the UUID generator (expo-crypto).

See docs/ARCHITECTURE.md ("Local data layer") and docs/DEPLOYMENT.md ("Local database migrations").
