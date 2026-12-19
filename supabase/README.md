# supabase

Database migrations, Row Level Security policies, edge functions, SQL tests.

- `config.toml`: settings (no secrets). `templates/`: the sign-in email.
- `migrations/`: the tables and their rules. Never edit a merged file; add a new one.
- `tests/database/`: pgTAP tests. They run only in CI (docs/TESTING.md, decision A11).
