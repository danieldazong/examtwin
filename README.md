# ExamTwin

ExamTwin is a medical exam prep mobile app. Users practise under real exam conditions (timer,
fixed question counts, review before submit) and get explained, sourced answers with a breakdown by
domain and subtopic. One engine runs many exams; each field gets its own app.

The first app is **ExamTwin Pharmacy** (PTCE), bundle ID `com.examtwin.pharmacy`. Status: milestone
M0 (project skeleton only, no features yet). See [docs/DEVELOPMENT_STATUS.md](docs/DEVELOPMENT_STATUS.md).

## Prerequisites

- Node.js 26 (current LTS; see `.nvmrc`) and npm
- Git
- Expo Go on your phone (iOS or Android), on the same Wi-Fi as your computer

## Install

```bash
npm install
```

Copy `.env.example` to `.env` when you start using backend features. Not needed yet.

## Run

```bash
npx expo start            # scan the QR code with Expo Go
npx expo start --tunnel   # if the phone cannot reach your computer (different network, firewall)
```

The `--tunnel` option may ask to install `@expo/ngrok` the first time. You should see a screen with
the word "ExamTwin" in the centre.

### Development content (local development only)

To try the Exams tab with the 90 AI-drafted development questions (Simulation 1):

```powershell
$env:EXPO_PUBLIC_DEV_CONTENT = '1'   # bash: export EXPO_PUBLIC_DEV_CONTENT=1
npx expo start -c                    # -c clears the Metro cache, needed after changing it
```

Then in the app: Home > gear > Settings > Developer > "Load development content". "Remove
development content" deletes it again, with any attempts on it. Without the variable the content
is not in the bundle at all and loading says so. Never set it for preview or production builds
(decision D33, docs/SECURITY.md).

## Test and check

```bash
npm test           # Jest
npm run check      # typecheck, lint, format:check and test
npm run format     # auto-format with Prettier
```

See [docs/TESTING.md](docs/TESTING.md).

## Folder map

| Folder            | Purpose                                            |
| ----------------- | -------------------------------------------------- |
| `src/app`         | Expo Router screens and navigation (routes only)   |
| `src/engine`      | Pure TypeScript exam engine (no UI, no database)   |
| `src/data`        | Repositories over SQLite and Supabase, sync outbox |
| `src/store`       | Zustand stores (screen and session state only)     |
| `src/components`  | Reusable UI components following the design system |
| `src/config`      | Loads and validates field and exam configs         |
| `src/lib`         | Small shared utilities                             |
| `src/strings`     | All user-facing text                               |
| `exams/ptce`      | PTCE config and free starter questions             |
| `fields/pharmacy` | Pharmacy app config                                |
| `supabase`        | Migrations, RLS, edge functions, SQL tests         |
| `website`         | Separate Astro website                             |
| `scripts`         | Question bank tooling                              |
| `design`          | Approved UI designs (read-only reference)          |
| `docs`            | PRD and project documentation                      |

## Branching and CI

- Each prompt is done on its own branch named `prompt-XXX-short-title`, created from an up-to-date
  `main`. Never commit directly to `main`.
- Every push runs GitHub Actions (`.github/workflows/ci.yml`), five jobs: `npm run check`, a gitleaks
  secret scan, the database tests, the Edge Function tests and a dependency audit (fails on high or
  critical, except the two advisories accepted in D80 until 2027-03-31). On pushes and pull requests gitleaks scans
  the new commits; a weekly run (from `main`) and manual runs scan the full history.
- Merge to `main` only after all five CI jobs pass on that commit (the reviewer sees a screenshot of the
  run) and the owner approves. Merge with a fast-forward or a merge
  commit; never rebase or rewrite pushed history.
- See the results in the repository's **Actions** tab on GitHub.

## Documentation

Start with [docs/README.md](docs/README.md). Working rules are in [CLAUDE.md](CLAUDE.md).
