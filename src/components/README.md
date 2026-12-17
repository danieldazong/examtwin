# src/components

Shared, token-driven UI components (PROMPT 009). Every component reads colours, type, spacing and
radii from `useTheme()` (never raw values), takes all visible text from props or `src/strings`,
has an accessibility role and label, scales with the system font size (capped at 2x) and has a
touch target of at least 44 points. See every component in every state in the developer gallery
(`/dev/components`, development builds only).

| Component                                                                      | Use it for                                                                                                                                            |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Text`                                                                         | All text. Pick a `variant` from the type scale and a `color` token                                                                                    |
| `Icon`                                                                         | Icons by semantic name (`flag`, `timer`, `check`, ...). Decorative unless given a `label`                                                             |
| `Screen`                                                                       | The root of a screen: safe area, canvas background, optional scrolling                                                                                |
| `Card`                                                                         | Grouped content: `elevated` (white) or `hero` (navy). Pressable cards need a label                                                                    |
| `Button`                                                                       | Actions: `primary` (yellow, one per screen), `secondary` (navy), `outline`, `text`, `destructive` (red, D39); `disabled` and `loading`                |
| `IconButton`                                                                   | Icon-only actions such as close and back. `label` is required (type-checked)                                                                          |
| `Badge`                                                                        | Short statuses: `neutral`, `success`, `warning` (streak), `error`, `accent`                                                                           |
| `ProgressBar`                                                                  | Linear progress (questions answered, domain scores). Needs a spoken `label`. Yellow (`accent`) only with a visible `valueLabel` (D28); otherwise navy |
| `ProgressRing`                                                                 | Circular score and readiness rings (react-native-svg). Needs a spoken `label`. Yellow (`accent`) only with visible centre text (D28)                  |
| `Divider`                                                                      | Hairline separator (decorative)                                                                                                                       |
| `ListRow`                                                                      | A row with optional icon, subtitle, trailing value and chevron; a button when `onPress` is set                                                        |
| `OptionButton`                                                                 | An A/B/C/D answer: `default`, `selected`, `correct`, `incorrect`, `disabled`. Results always show an icon                                             |
| `LoadingState`, `EmptyState`, `ErrorState`, `OfflineState`, `DownloadingState` | Whole-area states. Default text comes from `src/strings/components.ts`                                                                                |

Rules: no hex colours or `rgba()` here (a test fails), no storage imports (lint, D20), and no exam
or field specific values.
