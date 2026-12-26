# Revisit

**Study it once. Revisit it right.**

[![CI](https://github.com/Revantdave21/revisit/actions/workflows/ci.yml/badge.svg)](https://github.com/Revantdave21/revisit/actions/workflows/ci.yml)
![React 19](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)
![Vite 8](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)
![Vitest 5](https://img.shields.io/badge/Vitest-5-6E9F18?logo=vitest&logoColor=white)
![MIT License](https://img.shields.io/badge/license-MIT-2F6B4F)

**Live demo:** [revantdave21.github.io/revisit](https://revantdave21.github.io/revisit/) &middot; **Repository:** [github.com/Revantdave21/revisit](https://github.com/Revantdave21/revisit) &middot; **CV pitch:** [docs/CV.md](docs/CV.md) &middot; **Code review:** [docs/REVIEW.md](docs/REVIEW.md)

Revisit is a local-first exam planner that turns a list of topics into short, interleaved active-recall sessions, then reshapes the plan around how each recall actually felt. Add a topic, rate how well you knew it, pick how much energy you have today, and get a study rhythm for today and the next two weeks.

Live demo: [revantdave21.github.io/revisit](https://revantdave21.github.io/revisit/). The GitHub Pages workflow publishes the demo from `main`, and it can also be run locally with the [quick start](#quick-start).

![Revisit Today dashboard showing the next recall session, energy selector and weekly study stats](docs/screenshots/today.png)

## Why Revisit

Reading notes again feels productive, but it is a weak test of whether you can retrieve an idea in an exam hall. Revisit makes retrieval the unit of work:

- **Plan around forgetting, not chapters.** Every topic gets a first learn and spaced revisit passes instead of one cramming block.
- **Let real recall change the plan.** A clean recall needs no repair; a shaky or failed recall lowers confidence and adds a repair revisit.
- **Fit the session to the day.** Light, Medium and Deep energy modes change block length and how many blocks fit into your daily budget.
- **Keep it yours.** There is no account, server, analytics or sync. Your plan lives in your browser and can be backed up as JSON or exported as a calendar file.

## A look inside

| Plan | Recall check-in | Topics |
| --- | --- | --- |
| ![Plan view listing upcoming study sessions by day](docs/screenshots/plan.png) | ![Two-step recall check-in with a 60-second timer](docs/screenshots/recall.png) | ![Topics view grouped by subject with add and edit controls](docs/screenshots/topics.png) |
| **Plan** &mdash; the next 14 days of computed sessions, daily totals and `.ics` export. | **Recall** &mdash; a 60-second retrieval timer, then Nailed it / Shaky / Again check-in. | **Topics** &mdash; subjects, exam dates, difficulty, confidence and a live revisit-rhythm preview. |

Screenshots use the sample plan included in the app; the Today view is shown above.

## Features

- **Today dashboard** &mdash; time-aware greeting, date, next incomplete session hero, today's study list, weekly completion strip, and study stats from completed sessions (sessions done, recall rate, focus time, active days). Upcoming exams show countdowns and revisit progress.
- **Energy modes** &mdash; Light, Medium and Deep set block length to 15, 25 or 35 minutes and scale the daily budget to 70%, 100% or 130%; the choice persists across reloads.
- **Two-step recall check-in** &mdash; a 60-second countdown with start, pause, reset and skip; an optional brain-dump note (never saved); then a rating of Nailed it, Shaky or Again and minutes actually spent.
- **Repairs and confidence** &mdash; Nailed it raises confidence by 1 and needs no repair; Shaky lowers confidence by 1 and schedules a repair 2 days later; Again lowers confidence by 2 and schedules a repair 1 day later (all clamped to 1&ndash;5; repairs are skipped when they would fall after the exam).
- **14-day interleaved plan** &mdash; sessions spread across subjects, at most one session per topic per day, with repairs placed first. The Plan view groups sessions by day and can start today's incomplete session.
- **Topic management** &mdash; add, edit, archive, restore and delete topics; set subject, exam date, difficulty (Easy to Brutal) and confidence (Lost to Solid); filter by subject; preview the revisit rhythm before saving.
- **Recall library** &mdash; completed sessions newest first, with subject and recall filters (All, Nailed it, Shaky, Again), counts, logged sessions, recall rate and focus time.
- **Settings and local backups** &mdash; edit name, exam label, daily minutes (30&ndash;240), start time and study days; view the energy legend; export or import a validated JSON backup (replace after confirmation); load the sample plan or reset everything.
- **Calendar export** &mdash; downloads `revisit-plan.ics` with upcoming, incomplete sessions, floating local wall-clock times, escaped and folded RFC 5545 lines, and a `Revisit — <exam label>` calendar name.
- **Responsive and accessible** &mdash; skip link, labelled navigation, focus-trapped dialogs with Escape and backdrop close, visible focus styles, ARIA state on controls, polite live announcements for toasts and timers, reduced-motion support, and small-phone layouts.
- **Local-first by design** &mdash; no backend, account, analytics or runtime network calls. Fonts are bundled with the app, and backups are files you control.

## How the scheduler works

The scheduling logic lives in [`src/lib/engine.ts`](src/lib/engine.ts) as a pure, deterministic function. It takes topics, sessions, check-ins, `today`, settings and an energy mode, and returns a new session list without reading the clock or using randomness.

### Session blocks

| Energy | Block length | Daily budget multiplier |
| --- | --- | --- |
| Light | 15 minutes | 0.7 |
| Medium | 25 minutes | 1.0 |
| Deep | 35 minutes | 1.3 |

```text
capacity = clamp(round(dailyMinutes * multiplier / blockLength), 1, 8)
```

Blocks start at the configured `startTime` with a 5-minute gap between sessions. At most one block per topic is placed on a given day, and at most eight blocks fit in a day.

### Spaced revisit gaps

After a completed learn, the three revisit passes are anchored to the latest completed learn date:

```text
base = clamp(round(1 + (difficulty - confidence) * 0.6), 1, 4)
gaps = [base, round(base * 2.2), round(base * 4.5)]   // passes 2, 3 and 4
```

**Worked example:** difficulty 5 and confidence 2 give `base = round(1 + 3 * 0.6) = round(2.8) = 3`, so the revisit passes target days **+3, +7 and +14** after the learn date. Difficulty 4 with confidence 2 gives `base = 2` and targets +2, +4 and +9. Difficulty 3 with confidence 3 gives `base = 1` and targets +1, +2 and +5.

### Placement rules

1. Only active (not archived) topics with an exam date on or after `today` are scheduled.
2. Within each subject, candidates are ordered by tier: **repair revisit**, **overdue revisit**, **normal revisit**, then **first learn**. Inside a tier, higher `difficulty * (6 - confidence)` goes first, then deterministic name, id, pass and id tie-breakers.
3. Subjects take turns in alphabetical round-robin order, so one subject cannot fill the day before every other eligible subject has had a pick.
4. A candidate is skipped if it would land after its topic's exam date or outside the horizon. The generator looks from `today` through `today + 14 days` (15 calendar dates).
5. Repairs come from check-ins: Shaky is due 2 days later and Again 1 day later. A preserved repair owns its check-in and is not scheduled twice.
6. Completed sessions and sessions dated before `today` are preserved untouched. Preserved sittings on a day count toward that day's capacity and time slots, regenerated sessions always get unique ids, and no block is placed if it would run past midnight — overflow moves to the next available day.

## Quick start

**Prerequisites:** Node.js 22 or newer and npm.

```bash
git clone https://github.com/Revantdave21/revisit.git
cd revisit
npm install
npm run dev
```

Open the local URL printed by Vite. Other scripts:

| Command | What it does |
| --- | --- |
| `npm test` | Runs the Vitest suite once (`vitest run`). |
| `npm run typecheck` | Type-checks with `tsc -b`. |
| `npm run build` | Type-checks and builds the production bundle into `dist/`. |
| `npm run preview` | Serves the production build locally. |

## Try the sample plan

On the welcome screen, choose **Try a sample plan**, or load it later from **Settings &rarr; Load sample plan**. The sample has five topics across four subjects (Operating Systems, DBMS, DSA and Computer Networks), a 90-minute daily budget starting at 09:00, Monday to Saturday, and the label "End-semester exams". It includes completed history so the Today stats are populated, an overdue revisit, a learn-in-progress topic, and fresh learns scheduled relative to today.

To explore the recall flow, open today's first session, run or skip the 60-second timer, choose a rating, enter the minutes spent and log the recall. Then check the Plan, Topics and Library views, try another energy mode, and export a backup or `.ics` file from Settings and Plan.

## Tech stack

| Layer | Choice |
| --- | --- |
| UI | React 19 function components and hooks, TypeScript 7 |
| Build | Vite 8, `base: './'` for relative GitHub Pages asset paths |
| Styling | Hand-written CSS with custom properties, fluid layouts and reduced-motion rules |
| Icons and type | Lucide React icons; Fraunces and DM Sans via Fontsource |
| Tests | Vitest 5, Testing Library, jsdom |
| CI/CD | GitHub Actions: CI on pushes and pull requests; Pages deploy from `main` |

### Project structure

```text
revisit/
├── src/
│   ├── App.tsx                 # App state, persistence, check-ins, import/export
│   ├── main.tsx                # Entry point and bundled font imports
│   ├── styles.css              # Design tokens, layouts, components, responsive rules
│   ├── types.ts                # Shared domain and UI types
│   ├── lib/
│   │   ├── dates.ts            # Local-date IDs, arithmetic and formatting helpers
│   │   ├── engine.ts           # Pure schedule generator, stats and confidence updates
│   │   ├── ics.ts              # RFC 5545 calendar export
│   │   ├── sampleData.ts       # Empty and sample states
│   │   ├── storage.ts          # localStorage persistence and backup import/export
│   │   ├── validation.ts       # Runtime validation for persisted and imported state
│   │   └── *.test.ts           # Vitest suites for the domain and data layers
│   ├── components/             # Shell, Welcome, Today, Plan, Topics, Library, modals, UI
│   └── test/
│       ├── app.test.tsx        # React Testing Library integration tests for the full app
│       └── setup.ts            # Vitest/jsdom setup
├── docs/
│   ├── ARCHITECTURE.md         # System design, data model and scheduling walkthrough
│   ├── CV.md                   # Resume bullets and interview talking points
│   ├── QA.md                   # Integration test and browser QA report
│   ├── REVIEW.md               # Prioritized code review and docs checklist
│   ├── REVIEW-ARCHITECT.md     # Architecture review of edge cases and data integrity
│   └── screenshots/            # Screenshots used in this README
├── public/                     # Favicon and Open Graph card assets
├── .github/workflows/          # CI and GitHub Pages deploy workflows
├── index.html
├── LICENSE
└── package.json
```

Date arithmetic, scheduling, validation, storage and `.ics` generation are plain TypeScript modules with no React dependency, so the scheduler is practical to test against fixed dates. React components consume those modules and own only view state.

## Testing and CI

The automated suite has **205 tests across 6 Vitest files**:

- **Domain and data (188 tests):** date-ID arithmetic, formatting and week grids; block sizing, revisit gaps, priority tiers, subject round-robin interleaving, study days, exam cut-offs, horizon limits, repairs, preservation, unique session IDs under collisions, midnight-safe placement and capacity accounting, stats and confidence updates; RFC 5545 escaping, folding, floating times, filtering and UIDs; sample-state shape and determinism; and storage persistence plus strict backup validation (malformed JSON, wrong versions, invalid fields, duplicate ids and out-of-range values).
- **Full-app integration (`src/test/app.test.tsx`, 17 tests):** renders the real `App` in jsdom with Testing Library and drives the user flows — welcome, sample plan, start fresh, remount persistence, rolling a stale plan forward on a new day, energy changes, nailed/shaky/again check-ins and repair scheduling, abandoning a check-in, adding/editing/archiving/deleting topics, settings validation, reset confirmations, backup and `.ics` downloads, invalid and valid imports, library filtering and navigation.

Run the suite with `npm test`. `npm run build` also runs `tsc -b` before bundling, and CI runs `npm test` and `npm run build` on Node 22 for every push and pull request.

The app was also exercised in headless Chrome at 1440, 1280, 1024, 768, 390 and 360 px viewports, with end-to-end checks for the recall flows, replanning, persistence, backup import/export, `.ics` export, rolling a stale plan forward to today and responsive overflow. Results and environment notes are in [docs/QA.md](docs/QA.md).

## Privacy and data

- Plan and history are stored under the `revisit:v1` key in `localStorage`; UI preferences (active view and energy mode) use `revisit:ui`. Reset removes both keys.
- No analytics, telemetry, cookies, accounts, backend or third-party API calls are used by the app.
- The brain-dump textarea in the recall modal is ephemeral; only the selected recall rating and minutes spent are saved with the session.
- JSON backups contain the full app state, so treat them like any other personal study record.
- `saveState` keeps the app usable for the current session if storage is unavailable (for example, private-mode quota errors). Until a fix or warning is added, export a backup if persistence matters.
- Calendar export writes local wall-clock times without a UTC offset, so imported events keep the same clock time in your calendar's local zone.
- Because data is local to one browser profile, clearing site data or switching devices requires a backup export/import.

## Deployment

The `Deploy to GitHub Pages` workflow runs on pushes to `main` and by manual dispatch. It uses Node 22, runs `npm ci`, `npm test` and `npm run build`, uploads `dist/`, and deploys with `actions/deploy-pages` to [revantdave21.github.io/revisit](https://revantdave21.github.io/revisit/). For a fork, enable **Settings &rarr; Pages &rarr; Build and deployment &rarr; GitHub Actions** and update the repository links in `README.md`, `index.html` and `vite.config.ts` if your Pages base path differs.

## Known limitations and roadmap

Revisit is a focused portfolio project, not a finished consumer product. Known limits:

- Plans are single-device and local-only: there is no account, sync or multi-device merge.
- The scheduler is a transparent heuristic, not SM-2, FSRS or an adaptive ML model. It does not model per-topic forgetting curves or question difficulty beyond the difficulty/confidence inputs.
- `saveState` swallows storage quota or private-mode errors so the app stays usable in the current tab; if the browser cannot persist, changes are lost on reload, so export a backup when persistence matters. See [docs/REVIEW.md](docs/REVIEW.md).
- The revisit-gap formula gives a lower-confidence topic a slightly longer first gap while priority ordering places it earlier in the day. This is a documented heuristic, not a modelled forgetting curve.
- There is no service worker or installable PWA shell; "local-first" means data and runtime logic stay in the browser, not that the first page load works without a server.
- Open suggestions from the architecture review (for example surfacing persistence failures in the UI, hardening raw engine inputs and sample history time-zone labels) are recorded in [docs/REVIEW-ARCHITECT.md](docs/REVIEW-ARCHITECT.md).

## Credits

Built by **Revant Dave** as a study-planning and front-end engineering project.

- [React](https://react.dev/), [TypeScript](https://www.typescriptlang.org/), [Vite](https://vite.dev/) and [Vitest](https://vitest.dev/)
- [Lucide](https://lucide.dev/) icons
- [Fraunces](https://fonts.google.com/specimen/Fraunces) and [DM Sans](https://fonts.google.com/specimen/DM+Sans), self-hosted via [Fontsource](https://fontsource.org/)

## License

MIT &copy; 2026 Revant Dave. See [LICENSE](LICENSE).
