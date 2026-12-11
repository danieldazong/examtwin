---
name: "ExamTwin"
description: "Clean, trustworthy medical exam prep design system with deep navy, bright yellow accents, and crisp white cards on a light neutral canvas."
---

## Overview

ExamTwin is a focused, trustworthy medical exam preparation companion for pharmacy technician students preparing for the PTCE certification exam. The interface pairs a **Corporate / Modern** structure with warm, encouraging clarity—like a well-organized clinical study guide. Deep navy blue anchors authority and focus, while bright yellow highlights primary study actions and active progress without visual noise.

## Colors

The palette preserves the core brand colors directly: **Deep Navy (`#0B1F4D`)** for primary headers, dark anchor cards, and high-contrast text, and **Bright Yellow (`#FFC627`)** for primary action buttons, active highlights, and progress cues. White cards (`#FFFFFF`) sit on a very light cool-grey canvas (`#F5F6FA`) for effortless reading during long study sessions.

- **Never rely on color alone:** Correct answers always pair `success` green with a checkmark icon (`check_circle`), and wrong answers always pair `error` red with a cross icon (`cancel`).

```yaml
colors:
  primary: "#0B1F4D"
  on-primary: "#FFFFFF"
  primary-container: "#EEF0FF"
  on-primary-container: "#0B1F4D"
  accent: "#FFC627"
  on-accent: "#0B1F4D"
  accent-container: "#FFEFD2"
  on-accent-container: "#251A00"
  surface: "#F5F6FA"
  surface-card: "#FFFFFF"
  on-surface: "#0B1C30"
  on-surface-variant: "#505F76"
  outline: "#E1E2EC"
  outline-strong: "#C5C6D0"
  success: "#15803D"
  on-success: "#FFFFFF"
  success-container: "#E8F7EE"
  on-success-container: "#003916"
  error: "#B91C1C"
  on-error: "#FFFFFF"
  error-container: "#FFEDEA"
  on-error-container: "#690005"
  streak: "#C2410C"
  streak-container: "#FFF3E0"
```

## Typography

**Red Hat Text** delivers bold, geometric sans-serif headings with crisp authority. **Instrument Sans** handles body copy, exam questions, and UI labels with open counters for mobile legibility. **Spline Sans Mono** renders countdown timers, question counts, and readiness percentages with tabular alignment.

```yaml
typography:
  display-lg:
    fontFamily: "Red Hat Text"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 42px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Red Hat Text"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.4px
  headline-lg:
    fontFamily: "Red Hat Text"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 30px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Red Hat Text"
    fontSize: 20px
    fontWeight: 700
    lineHeight: 26px
    letterSpacing: -0.2px
  title-lg:
    fontFamily: "Red Hat Text"
    fontSize: 17px
    fontWeight: 700
    lineHeight: 22px
    letterSpacing: -0.1px
  title-md:
    fontFamily: "Red Hat Text"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Instrument Sans"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 17px
    letterSpacing: 0.1px
  label-lg:
    fontFamily: "Instrument Sans"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  label-md:
    fontFamily: "Instrument Sans"
    fontSize: 13px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Instrument Sans"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 14px
    letterSpacing: 0.2px
  mono-md:
    fontFamily: "Spline Sans Mono"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "Spline Sans Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

Mobile-first **Fluid Grid** on a 4px/8px base rhythm. Screen margins are `16px`, card internal padding is `16px` to `20px`, and vertical section gaps are `16px` so every study card breathes without crowding the 390px viewport.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 20px
  page-margin: 16px
```

## Elevation & Depth

Hierarchy relies on clean tonal separation: crisp white cards (`#FFFFFF`) resting on the light cool-grey canvas (`#F5F6FA`), framed by hairline `1px` `outline` borders (`#E1E2EC`) and ultra-soft navy-tinted ambient shadows (`0 2px 8px rgba(11, 31, 77, 0.05)`). Featured hero cards (such as an active simulation) may use `primary` (`#0B1F4D`) as a solid dark anchor surface with white text and bright yellow CTA. No glassmorphism or heavy drop shadows.

## Shapes

Generous, approachable rounded corners soften clinical density while keeping cards structured and modern.

```yaml
rounded:
  sm: 8px
  DEFAULT: 12px
  md: 16px
  lg: 20px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Motion is crisp, purposeful, and understated. Button presses and tab switches respond immediately (`120ms`), while answer explanations and bottom sheets enter smoothly (`220ms`). Nothing loops or bounces.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone:** Encouraging, clinical-clear, and direct ("23 days to your exam", "Getting close, 71%"). Never patronizing or overly casual.
- **Capitalisation:** Sentence case for cards, descriptions, and buttons; uppercase acronyms preserved (`PTCE`, `FDA`, `DEA`).
- **Button labels:** Action-oriented verb phrases (`Resume Simulation 3`, `Answer Today's Question`, `Switch Exam`).
- **Numbers & units:** Always use tabular figures (`tabular-nums`) for timers (`62 min left`), question counts (`34 of 90 answered`), streaks (`5-day streak`), and readiness scores (`71%`).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
