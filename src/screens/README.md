# src/screens

Screen components. Route files in `src/app` stay thin and render these.

- Screens get everything (clock, configs, repositories, services) from `useServices()`; they never
  import `src/data/db` (D20) or read the device clock (D29).
- All text comes from `src/strings`; all colours and sizes from the theme.
- `useCurrentExam()` reads the current exam again whenever a screen comes into focus.
- `simulationCatalog.ts` reads what the device holds for an exam's simulations, and
  `simulationRows.ts` (pure) gives each simulation one state (D34). Access always comes from the
  injected access policy; screens never decide it.
