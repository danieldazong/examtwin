# src/data

The only layer that touches storage (D11, D20). Repositories over the on-device SQLite database
(expo-sqlite with Drizzle ORM). Supabase and outbox sending come in later milestones.

- `db/`: schema, generated migrations, the device client (`openAppDatabase`) and the
  `AppDatabase` type. Nothing outside `src/data` may import it (lint).
- `repositories/`: content, attempt, user exam and outbox repositories. Each takes the database as
  a parameter, validates every write and read, and returns typed results.
- `services/examSessionService.ts`: the only place that combines the engine with the
  repositories. Atomic attempt plus outbox writes (D23), effectiveNow (D24), access policy
  (`services/accessPolicy.ts`, D25).
- `diagnostics.ts`: developer-only database checks; `deviceDiagnostics.ts` runs them against the
  real database for the Diagnostics screen.
- `ids.ts`: the UUID generator (expo-crypto).

See docs/ARCHITECTURE.md ("Local data layer") and docs/DEPLOYMENT.md ("Local database migrations").
