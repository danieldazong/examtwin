# Deployment

Placeholder. Each section is completed in the milestone named.

## Dependency updates

Dependabot covers GitHub Actions only (`.github/dependabot.yml`). Do not enable npm updates: Expo
SDK packages are upgraded together with `npx expo install --fix`, never one by one. CI and EAS
builds must use Node 26 (`.nvmrc`).

## Environments (dev, prod)

To be completed in milestone M6 (Backend and auth) and M11 (Staging and beta).

Planned: `examtwin-dev` (free Supabase plan, separate organization) and `examtwin-prod`
(Supabase Pro) per decision D8.

## EAS profiles

To be completed in milestone M8 (Payments) and M11 (Staging and beta).

Planned: a build profile per field app (`pharmacy`), each pointing to the right Supabase project;
EAS Update channels per profile with fingerprint `runtimeVersion` (D10). No EAS project exists yet.

## Store submission

To be completed in milestone M12 (Production readiness and launch).

## Rollback

To be completed in milestone M12 (Production readiness and launch) and M13 (Operations).
