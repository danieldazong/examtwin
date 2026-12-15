# src/app

Expo Router routes only, no business logic: each file renders a screen from `src/screens`.

- `_layout.tsx`: start-up (fonts, config, database, services) and the root stack.
- `index.tsx`: first-run routing (picker if no exam is chosen, otherwise the tabs).
- `(tabs)/`: Home, Exams, Practice, Flashcards, Progress.
- `exam-picker.tsx`, `settings.tsx`: the exam picker (S16) and Settings (S14).
- `dev/`: Diagnostics and the component gallery, development builds only.
