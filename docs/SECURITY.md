# Security

Baseline from decision D7 plus the added requirements in 13.1. See also CLAUDE.md (security rules).

## Secrets

- Only public keys reach the app, as `EXPO_PUBLIC_` variables: Supabase anon key, RevenueCat public
  SDK keys, PostHog key, Sentry DSN. Treat everything in the app bundle as public.
- The Supabase service role key lives only in edge function secrets. Webhook secrets and
  RevenueCat secret keys are server-side only.
- `.env` files, keys and certificates are git-ignored (`.env`, `.env.*` except `.env.example`,
  `*.keystore`, `*.jks`, `*.p8`, `*.p12`, `*.mobileprovision`, `google-services*.json`,
  `GoogleService-Info.plist`). Check `git status` before every commit.
- No secrets in code, commits, logs or chat.

## Database and access

- Row Level Security on every table, denying by default.
- Users read and write only their own rows. The app can read `entitlements` but never write it (D2).
- Book challenge answers never leave the server; checking happens in an edge function with rate
  limits (5 wrong answers per hour per account, one redemption per account).
- Premium content is delivered only after a server-side access check, by short-lived signed URL
  from a private bucket, and deleted from the phone when access ends (D1).
- SQL tests verify the RLS rules (see TESTING.md).

## Input and webhooks

- Edge functions validate all input with zod. Configs and question files are zod-validated (D6).
- Webhooks verify a shared secret before acting.

## Privacy

- No personal data or question text in analytics or crash reports. Sentry scrubs emails.
- Collect only email, name and study data. No ads, no selling of data, no cross-app tracking.
- Resolved error reports are kept 12 months. Analytics contain no personal data.
- Account deletion: one server function deletes all user rows and the auth user, reachable from the
  app and the website, completed within 30 days of the request.

## Development content (D18, D33)

- The AI-drafted development questions must never reach a release build. Two locks:
  - Bundle time: they are bundled only when `EXPO_PUBLIC_DEV_CONTENT=1` is set when Metro bundles
    (alias `@dev-content`; otherwise a stub that exports `null`). `.env.example` keeps the line
    commented out with a warning. Never set it in EAS build profiles or CI.
  - Run time: loading refuses unless the build is a development build (`__DEV__`) and the bundle
    holds the content; the service does not exist outside development builds.
- Only `src/data/devContent.ts` may import `@dev-content` (ESLint, tested).
- The bundle proof (docs/TESTING.md) shows the content is absent without the variable.
- Still to come in M11 (release hardening): run the bundle proof against the real EAS production
  build artifact, check the EAS profiles and CI environment never set `EXPO_PUBLIC_DEV_CONTENT`,
  and confirm Settings > Developer is absent in the release build on a device.
- Access: the Exams list, the Intro and the paywall placeholder only ask the access policy
  (`canAccessSimulation`, `canStartForm`); the app writes no entitlements and the default policy
  denies everything but the config's free simulations (D25, D34). The paywall placeholder holds no
  purchase code.

## Subscription lifecycle

Grace periods, refunds and revocations arrive through the RevenueCat webhook. When access ends,
premium content is removed from the phone.

## Dependencies

- Add packages with `npx expo install`, with a stated reason (D12).
- Run `npm audit --omit=dev` regularly. Never use `npm audit fix --force` without owner approval.

## Status

M0: no backend, no secrets and no user data exist yet. Threat modelling is scheduled for M10.
