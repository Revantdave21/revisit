# Revisit — CV and interview pitch

**Project:** Revisit — a local-first spaced-recall exam planner
**Role:** Solo designer and developer
**Stack:** React 19, TypeScript 7, Vite 8, Vitest 5, Testing Library, GitHub Actions
**Code:** [github.com/Revantdave21/revisit](https://github.com/Revantdave21/revisit) &middot;
**Demo (GitHub Pages):** [revantdave21.github.io/revisit](https://revantdave21.github.io/revisit/)

## One-liner (25 words)

Front-end engineer who builds accessible, local-first web apps with React and TypeScript, turning spaced-recall scheduling into a polished, tested, solo-built exam study planner for students.

## Resume bullets

- **Built Revisit**, a local-first exam planner in React 19 and TypeScript 7, designing a pure, deterministic scheduling engine that turns topic difficulty, confidence and exam dates into spaced-recall sessions, repair revisits and a 14-day study plan. Covered the domain, data and UI layers with 200+ automated Vitest tests, including 17 full-app React Testing Library integration tests.
- **Designed timezone-safe scheduling** around local `YYYY-MM-DD` date IDs and pure date arithmetic, combining spaced revisit gaps, priority tiers, alphabetical subject round-robin, study-day limits and exam cut-offs so identical inputs always produce the same plan.
- **Shipped the full recall loop:** a 60-second timer, an optional ephemeral brain-dump, Nailed it / Shaky / Again check-ins with confidence updates, next-day or two-day repair scheduling, a filterable recall library and study stats drawn from completed sessions.
- **Implemented data ownership and portability:** schema-validated `localStorage` persistence, strict JSON backup export/import that rejects malformed or inconsistent files, and RFC 5545 `.ics` export with floating local times, escaped text and UTF-8-safe line folding.
- **Engineered an accessible, responsive interface** with a skip link, focus-trapped dialogs, ARIA states, live announcements and reduced-motion support; added GitHub Actions CI and a GitHub Pages deployment workflow, and documented known edge cases in a prioritized code review.

## Skills demonstrated

| Area | Evidence in Revisit |
| --- | --- |
| Front-end architecture | React 19 function components and hooks; typed props; presentational components separated from state and persistence in `App.tsx`. |
| TypeScript | Strict domain types for topics, sessions, energy modes, recalls and settings; runtime validation for untrusted JSON. |
| Algorithms and date logic | Spaced-revisit formulas, priority tiers, round-robin interleaving, horizon and exam cut-offs; local-date arithmetic that avoids UTC conversion drift. |
| State and persistence | Versioned `localStorage` state, UI preference persistence, backup export/import, reset, sample data, corrupt-store recovery. |
| Testing | 200+ Vitest tests, including 17 full-app React Testing Library integration tests covering dates, scheduler edge cases, `.ics` output, sample data, storage, validation and UI flows; jsdom configured. |
| Accessibility | Semantic landmarks, labelled navigation, skip link, dialog focus trap and restore, Escape/backdrop close, keyboard-friendly controls, ARIA state, live regions, reduced motion. |
| Product and UX | Energy-aware planning, recall timer, repair feedback, week strip, stats, filters, empty states, responsive layouts, clear error copy. |
| Tooling and delivery | Vite 8 build with relative asset base, npm scripts, GitHub Actions CI on Node 22, GitHub Pages deploy workflow, issue-driven code review. |

## Interview talking points

### 1. Why the scheduler is a heuristic, not a black box

I wanted every scheduled session to be explainable from a few inputs: topic difficulty, confidence,
exam date, the latest completed learn date and the learner's daily budget. The base revisit gap is
`clamp(round(1 + (difficulty - confidence) * 0.6), 1, 4)`, and the three revisit passes are
`base`, `round(base * 2.2)` and `round(base * 4.5)` days after the learn. Within a day, repairs
get tier 0, overdue revisits tier 1, normal revisits tier 2 and first learns tier 3; within a tier,
higher `difficulty * (6 - confidence)` goes first, and subjects take turns in alphabetical
round-robin order so one subject cannot dominate the day.

That gives a planner that is easy to reason about, test and explain to a student. It also has
deliberate limits: it is not SM-2 or FSRS, and a topic's confidence is a single 1&ndash;5 value
rather than a fitted forgetting curve. An architecture review found real defects in the first
cut, including duplicate session IDs when a missed past session was preserved alongside a
regenerated one, a Plan view that rendered 14 dates while the generator planned 15, midnight-unsafe
placement and stale plans on a new day. I fixed them with regression tests, a deterministic ID
allocator, a shared horizon constant and automatic roll-forward, and documented the remaining
low-severity suggestions in `docs/REVIEW-ARCHITECT.md` rather than hiding them.

### 2. Keeping the domain pure and deterministic

Dates are stored as local `YYYY-MM-DD` strings and computed with explicit year, month and day
parts rather than UTC timestamps. That avoids a classic bug where a late-evening local date shifts
to the next day after `toISOString()`, and it makes tests reproducible: `generateSchedule` takes
`today` as an argument and never reads the clock or calls `Math.random()`. The same input always
produces the same output, so the tests can assert exact session IDs, dates and times.

The domain layer (`src/lib`) has no React dependency. Storage, validation, `.ics` generation,
sample data and the scheduler can be tested directly, while `App.tsx` coordinates state. The
trade-off is more explicit wiring in `App.tsx`, but the payoff is that scheduler edge cases and
invalid backups can be tested without rendering the UI.

### 3. Accessibility and local-first persistence as product constraints

Accessibility was part of the component design, not a final checklist: dialogs render in a portal
with `role="dialog"`, `aria-modal`, a focus trap, focus restore, Escape and backdrop close and body
scroll lock; navigation has current-page state; the timer and toasts announce status politely; and
reduced-motion rules remove nonessential animation. The UI stays usable down to narrow phone
widths with a bottom navigation bar on small screens.

Local-first persistence meant treating browser storage as best-effort: plans are saved under
`revisit:v1` and UI preferences under `revisit:ui`; `loadState` returns `null` for missing,
corrupt or outdated data instead of crashing; imports pass strict validation and sanitisation;
and the app makes no network requests. The cost is no sync across devices, so the product pairs
local storage with JSON backup export/import and `.ics` export for taking the plan elsewhere.

## LinkedIn blurb

I built **Revisit**, a local-first exam planner that turns a topic list into short, interleaved
active-recall sessions and reshapes the plan after every recall check-in. It uses React 19,
TypeScript, Vite and Vitest, with a deterministic scheduling engine, 200+ tests, accessible
dialogs and navigation, JSON backup and `.ics` export, and no backend or analytics. It was a
great exercise in keeping domain logic pure, making dates timezone-safe and treating
accessibility and data ownership as product features rather than afterthoughts.

Code: [github.com/Revantdave21/revisit](https://github.com/Revantdave21/revisit) &middot; Demo:
[revantdave21.github.io/revisit](https://revantdave21.github.io/revisit/)
