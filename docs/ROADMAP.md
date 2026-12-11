# Roadmap

Milestones for the first release (Pharmacy app, PTCE). Work proceeds one numbered prompt at a time;
never start the next milestone early. Current status is in DEVELOPMENT_STATUS.md.

| #   | Milestone                                   | Scope                                                               |
| --- | ------------------------------------------- | ------------------------------------------------------------------- |
| M0  | Foundations                                 | Repo, tooling, CI, docs                                             |
| M1  | Domain and exam engine                      | Config schemas, exam builder, timer, scoring                        |
| M2  | Local data layer                            | Drizzle, repositories, outbox                                       |
| M3  | Design system and app shell                 | Components from `design/`, navigation, tabs                         |
| M4  | Exam experience                             | Picker, intro, question, review grid, results, answer review        |
| M5  | Study features                              | Practice, subtopics, flashcards, daily question, progress           |
| M6  | Backend and auth                            | Supabase, RLS, sync                                                 |
| M7  | Content pipeline and gated premium delivery | Scripts, bank export, signed-URL delivery                           |
| M8  | Payments                                    | Stores, RevenueCat, paywall                                         |
| M9  | Website                                     | Legal, support, delete account, redeem                              |
| M10 | Hardening                                   | Threat model, security, E2E, accessibility, performance, monitoring |
| M11 | Staging and beta                            |                                                                     |
| M12 | Production readiness and launch             |                                                                     |
| M13 | Operations                                  |                                                                     |

Note: M0 lists CI, but CI workflows are not part of PROMPT 001 and come in a later M0 prompt.

Deferred to v1.1: Random Exam generator, study reminders, "Notify me", web app, tablet layouts.
