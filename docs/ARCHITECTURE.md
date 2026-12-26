# Revisit — Architecture

> **Study it once. Revisit it right.**  
> A local-first exam planner that turns a list of topics into short, interleaved, spaced study sessions and uses active-recall check-ins to decide what needs repairing.

This document describes the system as implemented in this repository. It is written for a developer joining the project or reviewing it as a portfolio piece: what the product optimises for, how data moves through the app, exactly how the scheduler behaves, where the boundaries and failure modes are, and what is intentionally out of scope. Companion documents: [`README.md`](../README.md) for setup and user-facing usage, and [`docs/REVIEW-ARCHITECT.md`](REVIEW-ARCHITECT.md) for the architecture review and known defects found while verifying this description.

Verified baseline at the time of writing: `npm test` passes **6 test files / 205 tests**, and `npm run build` succeeds (`tsc -b && vite build`). The defects fixed during the review (A-1, A-2, A-3, the original A-4, and A-5) are reflected as fixed throughout this document; the remaining findings are listed in section 13.2 and detailed in [`docs/REVIEW-ARCHITECT.md`](REVIEW-ARCHITECT.md).

---

## 1. Product thesis and constraints

Revisit is built on three learning-science ideas, kept deliberately small and explainable:

1. **Spaced revisits** — after a first learn, each topic gets three revisit passes at growing intervals derived from the topic's difficulty and the learner's confidence.
2. **Interleaving** — daily sittings mix subjects on purpose, rather than finishing one subject before starting another. The scheduler round-robins eligible subjects.
3. **Active recall** — a session ends with a short retrieval check-in: *Nailed it*, *Shaky*, or *Again*. Unstable recalls lower confidence and create a repair session; the plan is then regenerated around the new history.

The product and engineering constraints shape nearly every decision:

| Constraint | Consequence in the code |
| --- | --- |
| **Local-first, single-user** | All data lives in browser `localStorage`; backup/restore is a JSON file; calendar export is a downloaded `.ics` file. |
| **Zero backend, zero AI, zero API keys** | No server, database, account system, analytics, or network calls at runtime. The entire app is static assets. |
| **Transparent, deterministic scheduling** | `src/lib/engine.ts` is a pure function of its inputs. It reads no clock and uses no randomness, so the same state produces the same plan. |
| **No heavy dependencies** | React 19 + TypeScript + Vite, self-hosted Fontsource fonts, Lucide icons, and plain CSS. No state-management, date, calendar, or CSS framework. |
| **Portfolio-scoped** | A focused single-page app with meaningful unit tests, documented limitations, and an architecture that is easy to explain. |

### Technology stack

| Layer | Choice | Location |
| --- | --- | --- |
| UI | React 19 function components and hooks | `src/App.tsx`, `src/components/*.tsx` |
| Language | TypeScript (strict, project references) | `tsconfig*.json`, `src/**/*.ts(x)` |
| Build/dev server | Vite 8 with `@vitejs/plugin-react` | `vite.config.ts`, `package.json` |
| Tests | Vitest 5 + jsdom + Testing Library | `src/lib/*.test.ts`, `src/test/setup.ts` |
| Styling | Hand-written CSS with custom properties | `src/styles.css` |
| Icons / fonts | `lucide-react`; `@fontsource-variable/fraunces`, `@fontsource-variable/dm-sans` | `package.json`, `src/main.tsx` |
| CI/CD | GitHub Actions + GitHub Pages | `.github/workflows/ci.yml`, `.github/workflows/deploy.yml` |

Scripts in `package.json`: `dev` (Vite), `build` (`tsc -b && vite build`), `preview`, `test` (`vitest run`), `test:watch`, and `typecheck` (`tsc -b`).

---

## 2. System overview and data flow

Revisit is a client-only single-page application. There is no remote runtime component: the browser owns state, scheduling, persistence, validation, calendar generation, and the UI.

```mermaid
flowchart LR
  Student(["Student"])

  subgraph Browser["Browser — local-first SPA"]
    UI["React views &amp; modals<br/>src/components/*.tsx"]
    App["App shell &amp; orchestration<br/>src/App.tsx"]
    Engine["Pure scheduler &amp; selectors<br/>src/lib/engine.ts"]
    Domain["Domain helpers<br/>dates.ts · validation.ts · ics.ts · sampleData.ts"]
    Store[("localStorage<br/>revisit:v1 = plan<br/>revisit:ui = view + energy")]
  end

  Files["Local files<br/>backup .json · calendar .ics"]

  Student -->|"adds topics, starts recall, changes settings"| UI
  UI -->|"callbacks with typed payloads"| App
  App -->|"topics, sessions, checkIns, today, energy, settings"| Engine
  Engine -->|"new Session[]"| App
  App -->|"setState + saveState"| Store
  Store -->|"loadState + validation on boot"| App
  App -->|"buildIcs / serialize / validate import"| Domain
  App -->|"downloadFile"| Files
  Files -->|"import backup via SettingsModal"| UI
```

**Key architectural choices**

- **`App.tsx` is the composition root and the only stateful container.** It holds `AppState | null`, UI preferences (`energy` and current `view`), the current time, open modal identifiers, and the toast. Child views are mostly presentational and receive state plus callbacks.
- **The scheduler is pure and synchronous.** `generateSchedule(input)` returns a complete new `Session[]`; it does not mutate its inputs or touch storage, timers, or React. `App.tsx` wraps it in a small `replan(state, energy, today)` helper (`src/App.tsx:61-77`).
- **Persistence is split** between the validated domain model (`revisit:v1`) and small UI preferences (`revisit:ui`). Both are localStorage keys; neither leaves the origin unless the user downloads a backup.
- **Imported backups are validated before they enter React state**, while calendar export and sample data are generated locally.
- **No routing library.** The active view is a `View` union (`today | plan | topics | library`) stored in UI preferences; `Shell` provides sidebar navigation on desktop and a bottom navigation bar on mobile.

### Runtime lifecycle

1. On boot, `App` initialises state lazily with `loadState()` (`src/App.tsx:86`) and UI preferences with `loadUiPrefs()` (`src/App.tsx:87`).
2. If no valid saved state exists, `Welcome` is rendered with two entry points: load the deterministic sample plan or start a fresh notebook (`createEmptyState` + `replan`).
3. When a plan exists, `App` renders `Shell` plus one of four views and any open modal. A 60-second interval updates `now`, which drives the local `today` date id, greetings, next-exam countdown, and past-due labels (`src/App.tsx:88-101`).
4. Every state change is persisted by a `useEffect`; several handlers also call `saveState` immediately. UI preferences are persisted separately. Line numbers in this document refer to the snapshot reviewed in `docs/REVIEW-ARCHITECT.md` unless a symbol name is given.
5. Scheduling actions call `replan(...)`: energy change, topic create/edit, archive, restore, delete, recall check-in, settings save, fresh start/sample load. A dedicated `[today, energy]` effect also rolls a stored plan forward when the app is reopened on a later day or crosses midnight; it replaces state only when the regenerated session list differs from the stored one, so same-day reloads are no-ops and fire no toast. Import installs the validated backup schedule as-is.

> **Date rollover (formerly finding A-2):** reopening on a later day or leaving the tab open across midnight now rolls the plan forward automatically through the same pure `replan` path, preserving completed and past sessions. See [`docs/REVIEW-ARCHITECT.md`](REVIEW-ARCHITECT.md) for the post-review status of all findings.

---

## 3. Repository map

```text
revisit/
├─ index.html                     # Vite entry, metadata, Open Graph / canonical URLs
├─ package.json                   # scripts, runtime and dev dependencies
├─ vite.config.ts                 # React plugin, relative base './', Vitest jsdom config
├─ .github/workflows/
│  ├─ ci.yml                      # push/PR checks on Node 22
│  └─ deploy.yml                  # build + GitHub Pages deployment
├─ public/
│  ├─ favicon.svg                 # app favicon
│  └─ og-card.png / og-card.svg   # social preview card
├─ docs/
│  ├─ ARCHITECTURE.md             # this document
│  ├─ REVIEW-ARCHITECT.md         # architecture/code review findings + post-review status
│  ├─ REVIEW.md                   # separate code review in this repository
│  ├─ QA.md                       # integration test and browser QA report
│  ├─ CV.md                       # portfolio project summary
│  └─ screenshots/                # UI captures
└─ src/
   ├─ main.tsx                    # React root, font imports, styles import
   ├─ App.tsx                     # app state, actions, replan wrapper, modal wiring
   ├─ types.ts                    # domain and input types
   ├─ styles.css                  # design tokens, layout, components, responsive rules
   ├─ components/
   │  ├─ Shell.tsx                # navigation shell + next-exam countdown
   │  ├─ Welcome.tsx              # first-run screen
   │  ├─ TodayView.tsx            # today's sittings, week strip, exams, recall CTA
   │  ├─ PlanView.tsx             # upcoming-day agenda, totals, ICS export
   │  ├─ TopicsView.tsx           # active/archived topics, filters, actions
   │  ├─ LibraryView.tsx          # completed-session history and recall stats
   │  ├─ TopicModal.tsx           # create/edit topic form + revisit preview
   │  ├─ CheckInModal.tsx         # 60-second recall timer and rating flow
   │  ├─ SettingsModal.tsx        # settings, backup export/import, reset/sample
   │  ├─ ui.tsx                   # shared primitives, Modal, labels, formatting
   │  └─ env.d.ts                 # Vite client types
   ├─ lib/
   │  ├─ dates.ts                 # local-calendar date/time helpers
   │  ├─ engine.ts                # scheduler and derived selectors
   │  ├─ validation.ts            # AppState runtime validation
   │  ├─ storage.ts               # localStorage + backup serialization/import
   │  ├─ ics.ts                   # RFC 5545 calendar export
   │  ├─ sampleData.ts            # deterministic demo plan
   │  ├─ dates.test.ts            # 41 tests
   │  ├─ engine.test.ts           # 99 tests
   │  ├─ ics.test.ts              # 17 tests
   │  ├─ sampleData.test.ts       # 12 tests
   │  └─ storage.test.ts          # 19 tests
   └─ test/
      ├─ app.test.tsx             # 17 full-app Testing Library integration tests
      └─ setup.ts                 # jest-dom, cleanup, browser stubs
```

There is **no backend directory, server entry point, service worker, or API client**. `vite.config.ts` sets `base: './'` so the built site can be served from a GitHub Pages project subpath.

---

## 4. Data model

All domain types are defined in `src/types.ts`. `AppState` is the single serialisable document stored under `revisit:v1` and exported as a backup.

```ts
type Energy = 'light' | 'medium' | 'deep';
type Confidence = 1 | 2 | 3 | 4 | 5;
type Difficulty = 1 | 2 | 3 | 4 | 5;
type Recall = 'again' | 'shaky' | 'nailed';
type SessionKind = 'learn' | 'revisit';
type View = 'today' | 'plan' | 'topics' | 'library';
```

### 4.1 `AppState` (version 1)

| Field | Type | Notes |
| --- | --- | --- |
| `version` | `1` | Literal schema version; validation rejects anything else. |
| `topics` | `Topic[]` | Study topics, active or archived. |
| `sessions` | `Session[]` | Both scheduled (incomplete) and historical (completed) sittings. |
| `checkIns` | `CheckIn[]` | Records of *Shaky* and *Again* recalls only. |
| `settings` | `Settings` | Name, exam label, daily budget, start time, study days. |

### 4.2 `Topic`

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | `string` | Unique within `topics`. Created by `TopicModal` as `topic_${Date.now()}_${5-char base36 suffix}`; sample topics use human-readable ids such as `topic_os_deadlock`. |
| `name` | `string` | Non-empty display name. |
| `subject` | `string` | Non-empty subject label. Drives interleaving and progress grouping; not a fixed enum. |
| `examDate` | `string` | Local calendar date, `YYYY-MM-DD`. Real calendar dates are enforced by validation. |
| `difficulty` | `1..5` | Integer self-rating. Higher values widen revisit gaps and raise priority. |
| `confidence` | `1..5` | Integer self-rating. Higher values shrink gaps and lower priority. |
| `createdAt` | `string` | ISO timestamp; validation requires a non-empty string. |
| `archived` | `boolean?` | Archived topics are left out of new scheduling, progress buckets, and the active topics view. |

### 4.3 `Session`

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | `string` | Unique within `sessions`. Canonical formats: `ses_${topicId}_learn_1`, `ses_${topicId}_revisit_${pass}` (pass 2–4), `ses_repair_${checkInId}`. |
| `topicId` | `string` | Owning topic. Validation permits an orphan `topicId`; UI and scheduling helpers ignore sessions whose topic is unknown. |
| `date` | `string` | Local `YYYY-MM-DD` planned/completed day. |
| `startMinute` | `number` | Minutes from local midnight, `0..1439`. |
| `duration` | `number` | Planned length in minutes, `1..240` (engine produces 15, 25, or 35). |
| `kind` | `'learn' \| 'revisit'` | First exposure vs. later retrieval. Repairs are `revisit` sessions distinguished by `repairFor`. |
| `pass` | `number` | **Pass semantics:** `1` = first learn; `2`, `3`, `4` = regular revisit passes; `0` = repair sitting created from a check-in. Validator accepts integers `0..4`. |
| `completed` | `boolean` | Whether the learner finished and checked in. |
| `completedAt` | `string?` | ISO timestamp written by the UI on completion. |
| `recall` | `'again' \| 'shaky' \| 'nailed'?` | Result chosen at check-in. Stored on the session for all three ratings. |
| `actualMinutes` | `number?` | Self-reported minutes from the check-in; used by stats when present. |
| `repairFor` | `string?` | Present on repair sessions; equals the `CheckIn.id` that triggered the repair. |
| `started` | `boolean?` | Validated and typed, but not currently written by the UI. |

> Creating a repair session does **not** change `kind`; it is a `revisit` with `pass: 0` and `repairFor: checkInId`. `getSubjectProgress` counts every revisit-kind session, repairs included, in its `planned` total.

### 4.4 `CheckIn`

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | `string` | Unique within `checkIns`; UI format `chk_${Date.now()}_${5-char suffix}`. |
| `topicId` | `string` | Topic being recalled. Orphans are tolerated by validation and ignored by scheduling. |
| `date` | `string` | Local day of the check-in (`today` at submission time). |
| `recall` | `'again' \| 'shaky'` | *Nailed it* is stored only on `Session.recall` and creates no `CheckIn` and no repair. |
| `minutes` | `number` | Finite, `>= 0`; UI restricts to whole minutes `1..180`. |

### 4.5 `Settings`

| Field | Type | Validation / UI bounds |
| --- | --- | --- |
| `name` | `string` | Display name; `SettingsModal` trims and falls back to `'there'`. |
| `examLabel` | `string` | Used in the export header and copy; fallback `'Exam season'`. |
| `dailyMinutes` | `number` | Validator: integer `30..240`. Settings UI snaps to 15-minute steps in that range. |
| `startTime` | `string` | Validator: `HH:MM` 24-hour (`00:00`–`23:59`). Settings UI falls back to `09:00` if malformed. |
| `studyDays` | `number[]` | Validator: non-empty, unique integers `0..6` (JS day numbers, Sunday = 0). Empty is rejected; the engine itself would treat an empty list as every day. |

### 4.6 Derived helper inputs

`GenerateScheduleInput` (`src/types.ts:71-79`) is the scheduler contract: `topics`, `sessions`, `checkIns`, `today`, optional `horizonDays`, optional `energy`, and the three scheduling fields of `settings` (`dailyMinutes`, `startTime`, `studyDays`). `horizonDays` defaults to `DEFAULT_HORIZON_DAYS` (`14`) when omitted; `PlanView` imports the same constant.

---

## 5. Scheduling algorithm (`src/lib/engine.ts`)

The scheduler is a **priority-aware round-robin heuristic**, not SM-2 or FSRS. It is intentionally small enough to reason about and test exhaustively.

### 5.1 Energy, block duration, and daily capacity

Configured in `src/lib/engine.ts:14-26`:

| Energy | Block duration | Budget multiplier |
| --- | --- | --- |
| `light` | 15 min | 0.7 |
| `medium` | 25 min | 1.0 |
| `deep` | 35 min | 1.3 |

```text
capacity = clamp(round(dailyMinutes * energyFactor / blockDuration), 1, 8)
```

- `getBlockDuration(energy)` returns the block length (`engine.ts:35-37`).
- `getBlockCount(dailyMinutes, energy)` computes capacity and clamps it to **1..8 blocks per day** (`MIN_BLOCKS_PER_DAY = 1`, `MAX_BLOCKS_PER_DAY = 8`; `engine.ts:19-20, 40-47`).
- Each generated session on a day lasts `blockDuration` minutes.
- Sessions are laid out contiguously from `startTime` with a **5-minute gap** (`SESSION_GAP_MINUTES = 5`). The slot index is the number of sittings already on that date (preserved plus newly placed), so regenerated sittings never collide with completed ones:
  `startMinute = timeStringToMinutes(startTime) + slotIndex * (blockDuration + 5)`. The index assumes equal block lengths, so one low-severity edge case remains open (**A-4 residual**): completing a longer sitting (e.g. Deep, 35 min) and switching to a shorter energy (Light, 15 min) on the same day lets the first regenerated slot start before the preserved sitting ends.
- **Midnight guard (formerly finding A-3):** a block is placed only when `startMinute + blockDuration <= 1440` (`MINUTES_PER_DAY`). Once the next slot would cross midnight, placement stops for that day and any unfilled candidates spill forward to the next eligible day instead of producing an invalid `startMinute`.

### 5.2 Spaced revisit gaps

`getRevisitGaps(difficulty, confidence)` (`engine.ts:54-57`):

```text
base = clamp(round(1 + (difficulty - confidence) * 0.6), 1, 4)
gaps = [base, round(base * 2.2), round(base * 4.5)]
```

The three numbers are day offsets for revisit passes **2, 3, and 4** relative to the completed learn date. Examples:

| Difficulty | Confidence | Raw `1 + (D - C) * 0.6` | `base` after round + clamp | Gaps (pass 2, 3, 4) |
| --- | --- | --- | --- | --- |
| 5 | 1 | 3.4 | 3 | 3, 7, 14 |
| 5 | 2 | 2.8 | 3 | 3, 7, 14 |
| 4 | 2 | 2.2 | 2 | 2, 4, 9 |
| 2 | 4 | -0.2 | 1 | 1, 2, 5 |
| 5 | 5 | 1.0 | 1 | 1, 2, 5 |

The formula is authoritative; the table is only a sanity check. Differences in difficulty/confidence do not always change the rounded base, and `base` is clamped before the `2.2x` and `4.5x` multipliers are applied.

### 5.3 Active topics and preservation

Given `today` and optional `horizonDays = 14`:

- **Horizon:** the loop visits `today + offset` for `offset = 0..horizonDays` **inclusive** (`earliest > horizonEnd` cutoffs use `horizonEnd = addDays(today, horizonDays)`). With the default `DEFAULT_HORIZON_DAYS = 14`, the horizon is **15 calendar dates**: `today` through `today + 14`.
- **Active topics:** `!topic.archived && topic.examDate >= today` (`engine.ts:134`). Archived topics and topics whose exam is already before `today` get no new sessions.
- **Preserved sessions:** a session is preserved verbatim if `session.completed || session.date < today` (`engine.ts:121`). This keeps all completed history (including a future-dated completed session) and all past-dated sessions, completed or not. Incomplete sessions dated today or later are discarded and regenerated.
- **Preserved repairs:** the `repairFor` ids of preserved sessions are collected in `preservedRepairIds` (`engine.ts:129-132`), so a check-in that already owns a preserved repair is not scheduled again.
- **Per-day topic locking:** `usedTopicsByDate` is seeded with the topics of preserved sessions on each preserved date. On a generated day, a topic that already has a preserved session is ineligible for a second session, and each newly placed session marks its topic used for that day.
- **Unique ids:** every generated candidate id is allocated by `createSessionIdAllocator(today, preserved)`, seeded with the ids of all preserved sessions. A candidate keeps its canonical id (e.g. `ses_${topic.id}_learn_1`) when it is free; on collision the allocator appends `_${YYYYMMDD}` for the run's `today`, then `_2`, `_3`, … until unique. This closes the former **A-1** duplicate-id defect while staying deterministic for a given `today`.

### 5.4 Candidate generation

Three kinds of candidates are built before any day is filled.

#### First learn candidate

For an active topic with **no completed learn session**, the engine emits a learn candidate with canonical id `ses_${topic.id}_learn_1` (allocator-deduplicated), with `earliest = today`, if `today <= topic.examDate` and `today <= horizonEnd` (`engine.ts:172-182`). Incomplete learn sessions do not count as completed progress, so a missed learn is offered again.

#### Regular revisit candidates

For an active topic with at least one completed learn session (`engine.ts:146-171`):

1. **Anchor date** = the latest date among completed `kind === 'learn'` sessions (`anchorDate`, `engine.ts:147-150`). A learn completed today becomes the anchor immediately.
2. `completedRegular` = count of completed sessions with `kind === 'revisit'` and **no** `repairFor` (`engine.ts:152-154`). Repairs do not advance the regular pass counter.
3. For `i = completedRegular .. 2` (three passes total):
   - `pass = i + 2` (so passes 2, 3, 4).
   - `target = addDays(anchorDate, gaps[i])`.
   - `earliest = max(target, today)` — missed revisits become eligible immediately rather than being skipped.
   - If `earliest > topic.examDate` or `earliest > horizonEnd`, stop generating further passes for the topic (`break`).
   - Otherwise emit a candidate whose canonical id is `ses_${topic.id}_revisit_${pass}` (allocator-deduplicated), with priority derived from the topic.

#### Repair candidates

From every `checkIn` (`engine.ts:186-205`):

- Skip unless the topic is active and `preservedRepairIds` does **not** already contain `checkIn.id`.
- Delay by recall: `again` → **1 day**, `shaky` → **2 days** (`REPAIR_DELAYS`).
- `due = addDays(checkIn.date, delay)`; `earliest = max(due, today)`.
- If `earliest > topic.examDate` or `earliest > horizonEnd`, skip.
- Emit a repair candidate with canonical id `ses_repair_${checkIn.id}` (allocator-deduplicated), `kind: 'revisit'`, `pass: 0`, `repairFor: checkIn.id`, `isRepair: true`.

### 5.5 Priority and tie-breaking

Every candidate gets `priorityScore = topic.difficulty * (6 - topic.confidence)` (`engine.ts:74-76`). Harder topics and lower-confidence topics score higher, ranging from `1 * (6 - 5) = 1` to `5 * (6 - 1) = 25`.

Within a subject queue, candidates are ordered by `compareCandidates` (`engine.ts:250-260`):

| Order | Key | Direction |
| --- | --- | --- |
| 1 | Tier: repair (`0`), overdue revisit (`1`), normal revisit (`2`), first learn (`3`) | Lower tier value first |
| 2 | `priorityScore` | Higher first |
| 3 | `topic.name` | `localeCompare` ascending |
| 4 | `topic.id` | `localeCompare` ascending |
| 5 | `pass` | Lower first |
| 6 | Candidate `id` | `localeCompare` ascending |

Tier definitions (`engine.ts:242-248`):

- **Repair** — any candidate with `isRepair: true` (tier 0, highest priority).
- **Overdue revisit** — a regular revisit whose `target < day` (tier 1).
- **Normal revisit** — a regular revisit whose target is `day` or later (tier 2).
- **First learn** — tier 3.

Because Tier 0–3 are compared only *inside* a subject's queue, an overdue revisit in one subject can still be placed after a fresh learn from another subject earlier in round-robin order (see the worked example).

### 5.6 Day loop, round-robin interleaving, and capacity

For each date `day` from `today` through `horizonEnd` (`engine.ts:227-328`):

1. **Study-day filter:** skip the day if `studyDays` contains valid day numbers and the day's weekday is not in the set. If the set is empty (not normally reachable through validated settings), every day is allowed.
2. **Eligible candidates:** `remaining` candidates satisfying `earliest <= day <= topic.examDate` and whose topic is not already used on `day` (`engine.ts:236-238`). If none, the day is left empty.
3. **Build subject queues:** group eligible candidates by `topic.subject`; sort subject keys alphabetically with `localeCompare`; sort each queue with `compareCandidates` (`engine.ts:262-269`).
4. **Round-robin placement:** count preserved sittings already on `day` as `preservedOnDay` (`preservedCountByDate`). The day has `remainingCapacity = max(0, capacity - preservedOnDay)` free blocks starting at slot index `preservedOnDay`. Repeatedly cycle through the sorted subjects; on each subject visit, pick the first candidate in that subject's queue that is not already placed and whose topic has not been used today. The first pick of each cycle therefore gives every eligible subject one slot before any subject can receive a second, capacity permitting.
5. **Emit session:** on each pick, create an incomplete session with `startMinute = dayStartMinute + (preservedOnDay + placedToday) * (duration + SESSION_GAP_MINUTES)`, duration `getBlockDuration(energy)`, pass, kind, and optional `repairFor`. If `startMinute + duration > 1440`, stop placing for `day` (unfilled candidates remain eligible for later days). Otherwise mark the candidate placed and its topic used, increment `placedToday`, and keep cycling until `placedToday === remainingCapacity` or a full cycle adds nothing.
6. **Consume candidates:** after the day, remove placed candidates from `remaining` (`engine.ts:325-327`). Unplaced candidates stay eligible for later days.

Because a topic is added to `usedTopics` when placed, **at most one session per topic per day** is generated, even with spare capacity. Empty capacity is left unfilled when no eligible candidates remain.

Boundary rules enforced by this loop:

- **Preserved sessions consume capacity and time slots (formerly A-4).** `preservedCountByDate` counts preserved sittings per date. A day's remaining capacity is `max(0, capacity - preservedOnDay)`, and new sittings start at slot index `preservedOnDay`, so completed work earlier today is never overlapped or over-budgeted. When preserved sittings already meet or exceed the daily capacity, no new sittings are placed that day.
- **No block crosses midnight (formerly A-3).** With a late `startTime` and a full budget, any candidate slot with `startMinute + duration > 1440` stops placement for that day; the remaining candidates are reconsidered on later days within the horizon.

### 5.7 Output, invariants, and determinism

The engine returns `[...preserved, ...planned]` sorted by `date` ascending, then `startMinute` ascending, then `id.localeCompare` (`engine.ts:330-334`).

- **No clock/randomness:** `generateSchedule` takes `today` explicitly and does not call `Date.now()`, `Math.random()`, or any I/O. Repeated calls with equal inputs return deep-equal output.
- **Immutability:** preserved sessions are returned by reference; newly generated sessions are new objects with only the base fields (plus `repairFor` for repairs, and no `started` field).
- **Unique ids (formerly A-1):** the allocator guarantees every generated id differs from every preserved id and from every other generated id, even when a preserved incomplete past session already uses the canonical id. Engine output therefore satisfies the persistence validator's duplicate-id rule; regression tests cover id collisions, midnight overflow, spill-forward and preserved-session capacity.

### 5.8 Worked example

Reproduced directly against `generateSchedule`. Inputs:

- `today = 2026-03-02` (Monday), `energy = medium`, default horizon `14`.
- `settings = { dailyMinutes: 50, startTime: '09:00', studyDays: [1, 2, 3, 4, 5, 6] }` (Monday–Saturday).
- With medium energy: block duration **25**, factor **1.0**, capacity `round(50 * 1 / 25) = 2`, 5-minute gap, so daily slots are **09:00** and **09:30**.

| Topic id | Name | Subject | Exam | Diff. | Conf. | Existing sessions |
| --- | --- | --- | --- | --- | --- | --- |
| `topic_os_deadlock` | Deadlock & scheduling | Operating Systems | 2026-03-11 | 5 | 2 | Completed learn `2026-02-26` (recall `shaky`) |
| `topic_dbms_norm` | Normalization | DBMS | 2026-03-14 | 4 | 2 | Completed learn `2026-03-01` (recall `nailed`) |
| `topic_dsa_graphs` | Graphs | DSA | 2026-03-18 | 5 | 1 | None |

`checkIns = []`.

Computed gaps:

- OS `(5, 2)`: `base = round(1 + 3*0.6) = 3` → `[3, 7, 14]`.
- DBMS `(4, 2)`: `base = round(1 + 2*0.6) = 2` → `[2, 4, 9]`.
- DSA `(5, 1)`: `base = round(1 + 4*0.6) = 3` → `[3, 7, 14]`.

Candidates before day placement:

| Topic | Candidate | Earliest | Target | Cutoff result |
| --- | --- | --- | --- | --- |
| OS | revisit pass 2 | 2026-03-02 (`max(Mar 1, today)`) | 2026-03-01 | Eligible |
| OS | revisit pass 3 | 2026-03-05 | 2026-03-05 | Eligible |
| OS | revisit pass 4 | 2026-03-12 | 2026-03-12 | Cut off: after exam 2026-03-11 (`break`) |
| DBMS | revisit pass 2 | 2026-03-03 | 2026-03-03 | Eligible |
| DBMS | revisit pass 3 | 2026-03-05 | 2026-03-05 | Eligible |
| DBMS | revisit pass 4 | 2026-03-10 | 2026-03-10 | Eligible |
| DSA | learn 1 | 2026-03-02 | — | Eligible; no revisit candidates until a learn is completed |

Engine output:

| Date | Start | Session id | Kind | Pass | Status |
| --- | --- | --- | --- | --- | --- |
| 2026-02-26 | 09:00 | `ses_topic_os_deadlock_learn_1` | learn | 1 | completed (preserved) |
| 2026-03-01 | 09:00 | `ses_topic_dbms_norm_learn_1` | learn | 1 | completed (preserved) |
| 2026-03-02 | 09:00 | `ses_topic_dsa_graphs_learn_1` | learn | 1 | planned |
| 2026-03-02 | 09:30 | `ses_topic_os_deadlock_revisit_2` | revisit | 2 | planned |
| 2026-03-03 | 09:00 | `ses_topic_dbms_norm_revisit_2` | revisit | 2 | planned |
| 2026-03-05 | 09:00 | `ses_topic_dbms_norm_revisit_3` | revisit | 3 | planned |
| 2026-03-05 | 09:30 | `ses_topic_os_deadlock_revisit_3` | revisit | 3 | planned |
| 2026-03-10 | 09:00 | `ses_topic_dbms_norm_revisit_4` | revisit | 4 | planned |

Why the placement looks like this:

- **OS pass 2** targets 2026-03-01, which is before `today`, so `earliest` is clamped to 2026-03-02. On 03-02 it is an *overdue revisit* (tier 1, score `5 * (6 - 2) = 20`).
- **DSA learn** is the only candidate for DSA (tier 3, score `5 * (6 - 1) = 25`). Eligible subjects on 03-02 are `DSA` and `Operating Systems`; round-robin visits them in alphabetical order, so DSA gets 09:00 and OS gets 09:30. The candidate tier would decide order within one subject, not between subjects.
- **DBMS pass 2** is not eligible until 03-03, so it lands alone at 09:00 that day.
- On 03-05 both DBMS and OS are eligible; alphabetical subject order (`DBMS`, `Operating Systems`) gives DBMS 09:00 and OS 09:30.
- **OS pass 4** would target 03-12, after OS's exam on 03-11, so it is not generated.
- 03-04, 03-06, and 03-07 through 03-09 remain empty because no unplaced candidate is eligible (and Sundays are excluded by `studyDays`). Capacity is not filled artificially.
- 03-15 and 03-16 fall inside the inclusive horizon but have nothing eligible; the example's latest planned session is 03-10.

### 5.9 Derived selectors

| Function | Contract |
| --- | --- |
| `getStudyStats(sessions, _today?)` (`engine.ts:338-364`) | Considers **completed sessions only**. `sessionsCompleted` = their count; `totalMinutes` = sum of `actualMinutes ?? duration`; counts `nailed`, `shaky`, `again` from `Session.recall`; `recallRate = null` when no recalls exist, otherwise `round(100 * nailed / (nailed + shaky + again))`; `activeDays` = distinct completed session dates. `_today` is accepted for API symmetry and unused. |
| `getSubjectProgress(topics, sessions, _checkIns)` (`engine.ts:379-427`) | Ignores archived topics and sessions for unknown topics. `planned` counts every `kind === 'revisit'` session for active topics (including repairs); `completed` counts the completed subset; `avgConfidence` is rounded to one decimal; result sorted by subject. `_checkIns` is unused. |
| `getNextExam(topics, today)` (`engine.ts:433-444`) | Among non-archived topics with `examDate >= today`, earliest `examDate`; ties break by lower `confidence`, then name, then id. Returns the original `Topic` object or `null`. |
| `updateConfidenceAfterRecall(topic, recall)` (`engine.ts:450-454`) | Immutable update: `nailed` `+1`, `shaky` `-1`, `again` `-2`, clamped to `1..5`. |

---

## 6. Active-recall check-in and replan transition

The check-in flow is the feedback loop that makes the plan responsive rather than static.

```mermaid
sequenceDiagram
  actor L as Learner
  participant T as TodayView / PlanView
  participant M as CheckInModal
  participant A as App.tsx
  participant E as engine.ts
  participant S as localStorage

  L->>T: "Start recall" on a session
  T->>A: onStartRecall(sessionId)
  A->>M: open with sessionId
  L->>M: 60s timer → Nailed it / Shaky / Again + minutes 1..180
  M->>A: onComplete({ sessionId, recall, minutes })
  A->>A: update topic confidence (+1 / -1 / -2, clamp 1..5)
  alt Shaky or Again
    A->>A: append CheckIn { id, topicId, date: today, recall, minutes }
  else Nailed it
    A->>A: no CheckIn appended
  end
  A->>A: mark session completed with completedAt, recall, actualMinutes
  A->>E: generateSchedule(updated state, energy, today)
  E-->>A: preserved history + regenerated plan
  A->>S: persist new state
  A-->>L: close modal + toast
```

Details (`src/components/CheckInModal.tsx`, `src/App.tsx:264-323`):

- **Modal flow:** a 60-second countdown (`TOTAL_SECONDS = 60`) with pause/reset, a private scratchpad textarea (never saved), then three recall choices. `Nailed it` means clean retrieval; `Shaky` and `Again` are the two unstable outcomes. Minutes must be an integer `1..180`.
- **Confidence update:** every outcome, including `Nailed it`, updates the topic via `updateConfidenceAfterRecall` (`App.tsx:275-277`). So a clean recall raises confidence by 1 (up to 5), which can lengthen future revisit gaps when the next plan is generated.
- **Check-in persistence:** only `shaky` and `again` append a `CheckIn` (`App.tsx:279-291`). `nailed` leaves `checkIns` unchanged and therefore produces no repair.
- **Completion:** the session object is copied with `completed: true`, `completedAt: new Date().toISOString()`, `recall`, and `actualMinutes` (`App.tsx:293-303`).
- **Replan:** `replan(...)` runs on the combined state. The just-completed session is now preserved history (it is completed and, for a same-day check-in, also dated today). It acts as the anchor for revisits if it was a learn, counts toward `completedRegular` if it was a regular revisit, or satisfies `preservedRepairIds` if it was a repair.
- **Repair scheduling:**
  - `Again` → repair candidate due `today + 1`, earliest `max(due, today)`.
  - `Shaky` → repair candidate due `today + 2`, earliest `max(due, today)`.
  - A repair is skipped if it falls after the topic's exam date or the scheduling horizon. Because the engine includes today's date in the horizon, a due date inside the next `horizonDays` days is visible; the horizon ends at `today + 14` inclusive.
- **Toast:** `Nailed it` shows a "no repair needed" message. For `Again`/`Shaky`, the UI predicts a repair date using the same +1/+2 delay and appends "if before your exam" when that date is past `examDate` (`App.tsx:314-320`). The toast does not verify that the engine actually placed a repair: with `examDate` set to the repair date itself, for example, the engine skips the repair because it falls after the exam, yet the toast still says one was added "if before your exam"; a shorter custom horizon has the same issue. See finding **A-8** in the review.
- **Missing topic/session safety:** `handleCheckInSubmit` returns without changes if the session or its topic cannot be found (`App.tsx:267-270`). `CheckInModal` is only opened from an existing session.

---

## 7. Persistence, validation, backup, and migration

### 7.1 Local storage

`src/lib/storage.ts` is a thin, defensive wrapper around `window.localStorage`:

| Key | Value | Owner |
| --- | --- | --- |
| `revisit:v1` | Pretty-printed JSON `AppState` (`JSON.stringify(state, null, 2)`) | `loadState` / `saveState` / `clearState` |
| `revisit:ui` | JSON `{ energy, view }` preferences, validated defensively in `loadUiPrefs` | `App.tsx` |

- `getStorage()` catches access errors (private mode, blocked storage, SSR/no `window`) and returns `null`.
- **`loadState()` (`storage.ts:21-32`)** never throws. Missing, blank, unreadable, malformed, or schema-invalid data returns `null`, which sends the UI to the Welcome screen. There is no recovery prompt or error report on load.
- **`saveState()` (`storage.ts:35-43`)** writes the serialized state immediately without running validation, and swallows storage failures. There is no debounce, quota handling, or user-facing "could not save" message.
- **Persistence effect:** `useEffect(() => { if (state) saveState(state); }, [state])` at `src/App.tsx:118-121`; welcome/import/reset/sample handlers write or clear immediately as well.
- **Clear:** `clearState()` removes `revisit:v1`; reset also removes `revisit:ui` and resets in-memory state.

`saveState` writes without validating and swallows failures; this is a hardening opportunity noted alongside **A-9**, since a future engine defect could in principle save state that load validation later rejects. The former duplicate-id defect (**A-1**) that reached this path is fixed, and the current engine output is covered by regression tests ensuring it passes validation.

### 7.2 Validation (`src/lib/validation.ts`)

`parseAppState(value)` returns `{ ok: true, state } | { ok: false, errors: string[] }`. `parseAppStateJson(raw)` adds JSON parsing and friendly messages for empty or malformed files (`validation.ts:436-451`).

Validation rules in practice:

| Area | Rules |
| --- | --- |
| Root | Must be a JSON object; `version` must be exactly `1`; `topics`, `sessions`, `checkIns` arrays and `settings` object must exist. |
| Dates | `isValidDateString` accepts `YYYY-MM-DD` and verifies a real calendar day, including leap-year rules. |
| Times in settings | `isValidTimeString` requires `HH:MM` with hours `00..23` and minutes `00..59`. |
| Unique ids | Duplicate `Topic.id`, `Session.id`, or `CheckIn.id` within its own array is an error. Sessions check duplicates at `validation.ts:186-193` (error text at line 190), check-ins at `validation.ts:287-294`, and topics in `parseTopics`. |
| Topic fields | Non-empty `id`, `name`, `subject`; valid `examDate`; integer `difficulty` and `confidence` in `1..5`; `createdAt` must be a non-empty string (not parsed as a date); optional `archived` boolean. |
| Session fields | Non-empty `id`, `topicId`; valid `date`; finite `startMinute` in `0..1439`; finite `duration` in `1..240`; `kind` `learn`/`revisit`; integer `pass` in `0..4`; boolean `completed`; optional string `completedAt`; optional `recall` in `again`/`shaky`/`nailed`; optional positive finite `actualMinutes`; optional string `repairFor`; optional boolean `started`. |
| Check-in fields | Non-empty `id`, `topicId`; valid `date`; `recall` in `again`/`shaky`; finite `minutes >= 0`. |
| Settings | `name` and `examLabel` strings; `dailyMinutes` integer `30..240`; valid `startTime`; `studyDays` non-empty unique integers `0..6`. |
| Unknown fields | Stripped; parser constructs fresh objects containing only known fields. |
| Referential integrity | **Deliberately limited:** `session.topicId` / `checkIn.topicId` may reference a missing topic; this is documented by the test "allows orphan session and check-in topicIds (UI ignores them)" (`storage.test.ts:371-381`). Duplicate `repairFor` ownership is not validated. |
| Error messages | Include the failing path, e.g. `topics[0].examDate`, and the first error is surfaced on import. |

Notable validation boundaries (also listed as finding **A-9** in the review):

- `startMinute` and `duration` are only required to be finite numbers in range, not integers (`validation.ts:205-213`).
- `createdAt` / `completedAt` are only checked to be non-empty strings, not parsed or range-checked (`validation.ts:145-148`, `:230`).
- `actualMinutes` has no upper bound (`validation.ts:237-243`), and check-in `minutes` accepts any finite non-negative value with no upper bound (`validation.ts:311-314`).
- `duration` up to 240 minutes and `startMinute` up to 1439 can describe a session that ends after midnight; the validator only checks the start.
- Orphan `topicId` values in sessions/check-ins are accepted (`validation.ts:195-198`, `:296-299`), as the orphan-tolerance test documents.
- `saveState()` does not call this validator.

### 7.3 Backup export, import, and schema evolution

- **Export backup:** `SettingsModal.handleExport` calls `serializeState(state)` (`JSON.stringify(state, null, 2)`) and downloads it as `revisit-backup-${today}.json` with MIME `application/json` (`SettingsModal.tsx`, `handleExport`).
- **Import backup:** hidden file input (`accept=".json,application/json"`) → `FileReader.readAsText` → `parseImportedState(raw)` (`storage.ts:61-70`) → `window.confirm('Replace your current plan with this backup?')` → `onImport(imported)` → `setState(imported); saveState(imported)` (`SettingsModal.tsx`, `App.tsx:340-348`). Errors are shown inline in the modal, prefixed with `"That file doesn't look like a Revisit backup."` and the first validation issue.
- Import is **replace, not merge**, and it installs the validated session array without immediately replanning. This keeps a backup faithful to what was exported; the next user action that replans will regenerate incomplete today/future sessions. However, the automatic rollover effect only depends on `[today, energy]` (`App.tsx:108-116`), so importing an old backup while the app stays open does **not** roll it forward until the next day change, reload, or a later replanning action (open finding **A-11**).
- **Migration policy:** `AppState.version` is literal `1`. Validation rejects any other version, and there is no migration layer or version-upgrade function. `loadState` treats a future/legacy schema as invalid and returns `null`; a backup exported with another version is rejected with a validation error. For any future schema change, add an explicit migration function *before* tightening validation, or users' existing `revisit:v1` data will silently disappear from the UI. The manual JSON backup is currently the only escape hatch.

---

## 8. Calendar export (`src/lib/ics.ts`)

`buildIcs(sessions, topics, settings, today = todayId(), now = new Date())` produces an RFC 5545–style `text/calendar` string. It is pure with respect to its arguments; `App.tsx` calls it with today's date and downloads `revisit-plan.ics` with MIME `text/calendar;charset=utf-8` (`src/App.tsx:374-379`).

### Selection and ordering

- Included: non-null sessions where `!session.completed`, `isValidDateString(session.date)`, `session.date >= today`, and the session's `topicId` exists in `topics` (`ics.ts:109-118`).
- Sorted by `date` ascending, then `startMinute` ascending; the sort is stable, so equal slots retain input order (`ics.ts:119-120`).
- Excluded: completed sessions, past sessions, malformed dates, and sessions with unknown topics.

### Event format

For each included session, a VEVENT is emitted with (`ics.ts:132-147`):

| Property | Value / behaviour |
| --- | --- |
| `UID` | `${session.id with CR/LF removed}@revisit.local` |
| `DTSTAMP` | `now` formatted as UTC `YYYYMMDDTHHMMSSZ` |
| `DTSTART` | Local **floating** date-time `YYYYMMDDTHHMMSS` (no `Z`, no offset) computed from `session.date` + `session.startMinute` using local `Date` arithmetic |
| `DTEND` | Local floating date-time computed from start + `session.duration`; midnight rollover is handled by `Date` arithmetic |
| `SUMMARY` | `Learn: <topic.name>`, `Revisit: <topic.name>`, or `Repair revisit: <topic.name>` depending on session kind/`repairFor`, escaped as ICS TEXT (`buildSummary`, `ics.ts:79-83`) |
| `DESCRIPTION` | Four lines — `Subject: ...`, `Pass: <pass> (Learn\|Revisit)`, `Duration: <n> minutes`, and an active-recall prompt — joined by newlines and ICS-escaped (`buildDescription`, `ics.ts:85-93`) |

Calendar-level lines are `BEGIN:VCALENDAR`, `VERSION:2.0`, `PRODID:-//Revisit//Study Planner//EN`, `CALSCALE:GREGORIAN`, `METHOD:PUBLISH`, `X-WR-CALNAME:Revisit — <examLabel>`, and `END:VCALENDAR` (`ics.ts:122-130, 149`).

### Escaping, folding, and line endings

- **TEXT escaping** (`escapeIcsText`, `ics.ts:13-19`): backslash → `\\`, CRLF/CR/LF → `\n`, semicolon → `\;`, comma → `\,`. Applied to SUMMARY, DESCRIPTION, and calendar name.
- **75-octet folding** (`foldIcsLine`, `ics.ts:26-49`): lines whose UTF-8 byte length is `<= 75` are left unchanged. Longer lines are split so each physical line is at most 75 octets excluding CRLF; the first part carries up to 75 octets and each continuation begins with a single space (so its payload is up to 74 octets). Iteration is by Unicode code point (`for...of`), and octets are measured with `TextEncoder`, so multibyte UTF-8 characters are never split.
- **Line endings:** all content lines are joined with **CRLF and a trailing CRLF** (`ics.ts:150`).
- **No `VTIMEZONE`:** DTSTART/DTEND are floating local times, so the event appears at the planned wall-clock time in whatever timezone the importing calendar uses. This matches a local-first planner with no timezone setting, but it means an exported plan does not preserve absolute instants across timezone changes.
- **No alarms** (`VALARM`) and no update/sequence handling are emitted.

`src/lib/ics.test.ts` covers escaping, folding, UTF-8 boundary safety, CRLF output, selection, sorting, floating local times across midnight, and DTSTAMP formatting (17 tests).

---

## 9. UI architecture and component map

`src/App.tsx` renders either `Welcome` (when `state === null`) or `Shell` with the active view. Modals are rendered conditionally at the App level; `Toast` is mounted both for the welcome screen and the shell, keyed by toast id so repeated messages restart their timer (`App.tsx:383-477`).

```mermaid
flowchart TD
  App["App.tsx"]
  App -->|"no saved state"| Welcome["Welcome"]
  App -->|"plan exists"| Shell["Shell"]
  Shell --> Today["TodayView"]
  Shell --> Plan["PlanView"]
  Shell --> Topics["TopicsView"]
  Shell --> Library["LibraryView"]
  App --> TopicModal["TopicModal"]
  App --> CheckInModal["CheckInModal"]
  App --> SettingsModal["SettingsModal"]
  App --> Toast["Toast"]
  TopicModal --> Modal["Modal + primitives"]
  CheckInModal --> Modal
  SettingsModal --> Modal
  Today --> UI["ui.tsx helpers"]
  Plan --> UI
  Topics --> UI
  Library --> UI
  Shell --> UI
  Welcome --> UI
```

| Component | File | Responsibilities and notable behaviour |
| --- | --- | --- |
| `App` | `src/App.tsx` | Owns `AppState | null`, `energy`, `view`, `now`, modal state, and toast. Defines all action handlers. `replan` wraps `generateSchedule`. `nextExam` memo calls `getNextExam` for the shell. Opens the check-in modal by session id. Handles import/export/sample/reset. |
| `Shell` | `src/components/Shell.tsx` | Desktop sidebar with Today/Plan/Topics/Library navigation, brand mark, settings button, and next-exam countdown (`diffDays(today, examDate)`). Mobile header and bottom navigation (`bottom-nav` at line 141). Footer states the local-first data promise. |
| `Welcome` | `src/components/Welcome.tsx` | First-run screen with three value propositions (spaced revisits, interleaved by subject, 100% local), "Try sample" and "Start fresh" actions. Hard-codes `todayId()` for display. |
| `TodayView` | `src/components/TodayView.tsx` | Today's sittings sorted by time (ignoring sessions with unknown topics), next incomplete today, next upcoming after today, study stats, upcoming exams (top 4 by date/name), week strip from `getWeekDays(today, 1)`, subject rhythm summary, energy selector, and recall CTA. Sessions are flagged past-due when incomplete and `startMinute + duration < nowMinutes` (line 539-541). Empty-plan state offers sample/fresh actions. |
| `PlanView` | `src/components/PlanView.tsx` | Agenda of upcoming days; builds **`DEFAULT_HORIZON_DAYS + 1` = 15 day ids** (`today..today+14`) under the heading "Your next two weeks", matching the generator's inclusive horizon. Filters sessions with known topics in that window, groups by day, shows focus totals, and offers ICS export, add-topic, settings, and start-recall actions. This closes the former **A-5** mismatch. |
| `TopicsView` | `src/components/TopicsView.tsx` | Active and archived topic lists, subject filter, grouping by subject, exam countdown, next revisit, revisit progress, confidence meter, and edit/archive/restore/delete buttons. Delete asks `window.confirm` and delegates cascade removal to `App`. |
| `LibraryView` | `src/components/LibraryView.tsx` | History of completed sessions with subject and recall filters, per-entry date/time/label, and aggregate `getStudyStats` summary. |
| `TopicModal` | `src/components/TopicModal.tsx` | Create/edit form for name, subject, exam date (`YYYY-MM-DD`; new topics may not be in the past), difficulty, confidence. Shows live `getRevisitGaps` preview. Generates `topic_${Date.now()}_${suffix}` ids and ISO `createdAt`. Uses shared `Modal`. |
| `CheckInModal` | `src/components/CheckInModal.tsx` | 60-second recall timer with pause/reset, private unsaved scratchpad, three recall choices, minutes input validated `1..180`, and accessible `role="status"` / `aria-live` announcements. Returns `{ sessionId, recall, minutes }`. |
| `SettingsModal` | `src/components/SettingsModal.tsx` | Local form state initialised from settings. `sanitizeSettings` clamps/snaps daily minutes to 15-minute steps in `30..240`, validates `HH:MM` fallback `09:00`, trims name/labels with fallbacks, and cleans study days. Blocks saving when no study days are selected. Also owns backup export/import, load-sample confirmation, and reset confirmation. |
| `ui.tsx` | `src/components/ui.tsx` | Shared primitives and formatting helpers: `BrandMark`, `Toast`, `Modal`, `ModalCloseButton`, `ProgressBar`, `Meter`, `SubjectPill`, `buildSubjectColors`, label maps (`DIFFICULTY_LABELS`, `CONFIDENCE_LABELS`, `RECALL_LABELS`, `ENERGY_*`), `kindTone`, `passLabel`, `passMeta`, `revisitProgress`, `sessionTimeRange`, `examCountdown`, `pluralize`, `downloadFile`, `cx`. |

### 9.1 State and data-flow conventions

- **Single source of truth:** all persistent state is in `AppState`; views derive display data with `useMemo` and never mutate state objects.
- **Immutable updates:** handlers use spreads / `map` / filter to construct new arrays and objects; `generateSchedule` returns preserved session references but new generated objects.
- **Callbacks up, data down:** views receive `state` plus narrow callbacks such as `onSave`, `onArchiveTopic`, `onStartRecall(sessionId)`, and `onImport(importedState)`.
- **View-local UI state:** filters in `TopicsView` / `LibraryView`, form drafts in modals, and the check-in timer/scratchpad stay local and are intentionally not persisted.
- **Energy:** stored under `revisit:ui` with `view`; changing energy triggers `replan` using the new energy and persists both state and UI prefs (`App.tsx:180-186`).
- **Time:** `now` ticks every 60 seconds; `today` is derived as a local date id from `now`. Views that display relative time consume `today`/`now` as props rather than calling the clock in render helpers, which keeps rendering predictable.

### 9.2 Styling and responsive layout

`src/styles.css` is organised in a deliberate cascade: design tokens (`:root` custom properties for ink/paper/terracotta/sage palettes, typography, radii, shadows) → reset/base → primitives (buttons, cards, chips, pills, form controls) → shell/layout → view-specific sections → modals → responsive adjustments → motion. Fonts are self-hosted through Fontsource variable packages imported in `src/main.tsx`, so the app does not depend on a remote font CDN.

Responsive rules use max-width media queries at breakpoints including **1240px, 1024px, 900px, 760px, 620px, and 400px** (`src/styles.css:980-1222`). In broad strokes:

- Wide desktop: persistent sidebar shell with a multi-column Today dashboard.
- Medium widths: tighter grids and stacked secondary panels.
- 760px and below: mobile header and bottom navigation replace the desktop sidebar; content becomes a single column with full-width controls and touch-friendly spacing.
- Very narrow widths (400px): further condensed padding, typography, and control layouts.
- `prefers-reduced-motion: reduce` disables or shrinks transitions/animations (`src/styles.css:1222+`).

### 9.3 Accessibility

- **Semantics:** landmarks (`header`, `main`, `nav`, `footer`), labelled sections via `aria-labelledby`, real `<button>` elements for actions, and visible text labels for form fields.
- **Modal dialog (`ui.tsx:349-432`):** rendered through a portal to `document.body`; has `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, and `tabIndex={-1}`. On mount it locks body scroll, saves the previously focused element, and focuses `[data-autofocus]`, else the first focusable element, else the panel. A capture-phase `keydown` listener closes on `Escape` (with `preventDefault`/`stopPropagation`), traps `Tab`/`Shift+Tab` within the panel (wrapping first ↔ last, or keeping focus on the panel when empty), and restores body overflow, removes the listener, and returns focus to the previous element if it is still connected. The backdrop closes on mouse-down. `onClose` is read through a ref so the mount-only effect does not go stale.
- **Close buttons:** `ModalCloseButton` supplies an accessible name and icon is `aria-hidden`.
- **Live regions:** check-in timer/status and repair hints use `aria-live` / `role="status"`; toast messages are announced via the shared `Toast` component.
- **Reduced motion & focus styling:** `prefers-reduced-motion` support in CSS; `:focus-visible` outlines for controls, including range inputs and day chips.
- **Limits:** there is no automated accessibility test or screen-reader audit in the suite, and colour contrast has not been verified by tooling in this review.

---

## 10. Testing strategy and verified baseline

### 10.1 Approach

- **Vitest** runs in a **jsdom** environment, configured through `vite.config.ts` (`test.environment = 'jsdom'`, setup file `src/test/setup.ts`, CSS disabled).
- `src/test/setup.ts` installs `@testing-library/jest-dom`, runs `cleanup()` and clears `localStorage`/`sessionStorage` after each test, and stubs `window.matchMedia`, `Element.prototype.scrollIntoView`, and `Element.prototype.scrollTo` for jsdom.
- Most tests live in the **pure domain layer** (`dates`, `engine`, `ics`, `sampleData`, `storage`), which is where correctness matters most for a deterministic scheduler and local persistence.
- **`src/test/app.test.tsx`** adds 17 full-app integration tests using React Testing Library and `@testing-library/user-event`, rendering the real `<App />` against jsdom's `localStorage`: welcome and sample/fresh flows, remount persistence, rolling a stale plan forward on a new day, energy replanning, every recall outcome and repair, topic add/edit/archive/delete, settings validation and reset, backup and `.ics` downloads, invalid and valid imports, library filtering and navigation.

### 10.2 Baseline run

Run on 2026-12-26 in Windows PowerShell with Node v26.13.0 (CI uses Node 22):

| Command | Result |
| --- | --- |
| `npm test` | **6 test files passed, 205 tests passed** (Vitest 5.1.2, ~8–10 s) |
| `npm run build` | **Passed**: `tsc -b && vite build`; Vite 8.4.6 built in ~0.6 s — JS 331.32 kB (gzip 98.64 kB), CSS 82.81 kB (gzip 16.22 kB) |

Per-file test counts:

| Test file | Tests | Focus |
| --- | ---: | --- |
| `src/lib/dates.test.ts` | 41 | Local date ids, add/diff days, weekday, next study day, week days, formatting, month grid, time parsing |
| `src/lib/engine.test.ts` | 99 | Durations/factors/blocks, gaps, preservation, learn/revisit/repair candidates, cutoffs, tiers, priority, round-robin interleaving, capacity, unique ids, midnight-safe placement, preserved-session capacity/slots, determinism, stats/selectors, confidence update |
| `src/lib/ics.test.ts` | 17 | Escaping, folding in octets, CRLF, floating local times, selection/sorting, UIDs, DTSTAMP |
| `src/lib/sampleData.test.ts` | 12 | Sample state shape, deterministic history, active/scheduled sessions, settings, fresh state |
| `src/lib/storage.test.ts` | 19 | Serialize/parse, localStorage load/save/clear, corrupt data, import errors, schema validation, orphan tolerance |
| `src/test/app.test.tsx` | 17 | Full-app integration flows (see 10.1) |
| **Total** | **205** | |

Build output at baseline:

```text
dist/index.html                                               2.03 kB │ gzip:  0.64 kB
dist/assets/index-BuFxYElk.js                               331.32 kB │ gzip: 98.64 kB
dist/assets/index-Br_naity.css                               82.81 kB │ gzip: 16.22 kB
dist/assets/*.woff2                          self-hosted Fraunces / DM Sans font subsets
```

The exact bundle hashes/sizes depend on the current source; they are recorded here as the verified baseline for this document.

### 10.3 What the tests establish — and what they do not

Established by the suite:

- Formula and boundary behaviour of dates and gaps, including leap years and inclusive horizon boundaries.
- Preservation of completed and past sessions, repair deduplication for preserved repairs, exam/horizon cutoffs, tier ordering, priority scores, round-robin interleaving, capacity limits, one session per topic per day, unique session ids under collisions, midnight-safe placement with spill-forward, preserved-session capacity/slot accounting, and deterministic output.
- Full-app interaction flows in jsdom through `App` (welcome/sample/fresh, persistence, roll-forward, energy replan, all recall outcomes and repairs, topics, settings, backup/`.ics` downloads, import validation, library, navigation).
- One important negative result: importing an old backup is *not* rolled forward immediately (A-11); no test covers that branch yet.
- Strict validation of imported/saved `AppState`, duplicate-id rejection, friendly error messages, orphan tolerance, and defensive storage reads.
- ICS escaping, 75-octet folding without splitting multi-byte characters, CRLF line endings, floating local times, midnight rollover, and filtering/sorting.

Not established by the current suite:

- `app.test.tsx` mounts the whole `App`, not individual views/modals in isolation; modal focus trapping, Escape handling and screen-reader announcements are still verified only by reading code and the manual/headless browser QA checklist in [`docs/QA.md`](QA.md).
- No committed browser-level end-to-end suite (Playwright/Cypress) across Chrome/Firefox/Safari, no visual regression tests, no calendar-client import test, and no automated accessibility audit (axe). A separate headless-Chrome QA pass covered responsive overflow at 1440/1280/1024/768/390/360 px, interactive flows and the stale-plan roll-forward; see [`docs/QA.md`](QA.md).
- Validation accepts a few shapes that the engine/UI never emit (e.g., fractional `startMinute` or `duration`, arbitrary timestamp strings, unbounded minutes, orphan check-in topic ids), as noted in review finding **A-9**.

---

## 11. CI/CD and GitHub Pages

### 11.1 CI (`ci.yml`)

- Triggers: pushes to `main` and pull requests.
- Runner: `ubuntu-latest`, Node **22** with npm cache.
- Steps: `actions/checkout@v4` → `actions/setup-node@v4` → `npm ci` → `npm test` → `npm run build`.
- This provides an independent type-check/build gate because `build` runs `tsc -b` before Vite.

### 11.2 Deployment (`deploy.yml`)

- Triggers: pushes to `main` and manual `workflow_dispatch`.
- Permissions: `contents: read`, `pages: write`, `id-token: write`; a `pages` concurrency group cancels in-progress deployments.
- **Build job:** checkout, Node 22, `npm ci`, `npm test`, `npm run build`, `actions/configure-pages@v5` (`enablement: true`), then `actions/upload-pages-artifact@v3` with `path: ./dist`.
- **Deploy job:** runs in the `github-pages` environment and calls `actions/deploy-pages@v4`.
- `vite.config.ts` sets `base: './'`, so the built HTML references relative asset URLs suitable for the repository subpath. `index.html` hard-codes the public canonical/Open Graph URLs for the project site and uses local asset references.
- There is no server-side runtime, database migration step, or environment-secret requirement; deployment is static file publication.

---

## 12. Privacy, security, and data ownership

- **No backend or telemetry:** the app makes no runtime API calls, sets no analytics, uses no accounts, AI services, or API keys. The only network activity is fetching the static assets needed to load the site.
- **Data locality:** topics, schedule, recall history, and UI preferences are stored only in this browser profile for this origin under `revisit:v1` and `revisit:ui`. Clearing site data or using another browser/device means starting fresh unless a backup is imported.
- **Backup files are plaintext:** `revisit-backup-YYYY-MM-DD.json` contains topic names, subjects, exam dates, sessions, and check-ins. `revisit-plan.ics` contains topic names, subjects, pass labels, and session times. Neither is encrypted; treat them like any other personal study record.
- **Input handling:** React renders text through its normal escaping path, so topic names/subjects are treated as text rather than HTML. Imported JSON is `JSON.parse`d only — never evaluated — and rebuilt field-by-field by `parseAppState`; unknown keys are dropped. Validation errors are shown as text in the settings modal.
- **Destructive actions** (reset, load sample, import replace, topic delete) require `window.confirm` before mutating state; topic deletion cascades in `App.handleDeleteTopic`.
- **Storage trust boundary:** like any localStorage app, any script running on the same origin or anyone with access to the browser profile can read or modify the data. There is no encryption, authentication, CSP-hardening layer, or backup versioning in the app; browser origin isolation and the device's user account are the security boundary. The app does not currently set an explicit Content Security Policy in `index.html`.
- **Supply chain:** runtime dependencies are limited to React, Lucide icons, and two Fontsource packages. CI installs with `npm ci` from the lockfile. No dependency-vulnerability audit was run as part of this review.

---

## 13. Limitations and future work

### 13.1 Deliberate product scope

- **Single-device, single-user:** no sync, multi-device merge, user accounts, or server backup.
- **Heuristic scheduler, not a memory model:** it does not implement SM-2, FSRS, or adaptive ML; gaps depend only on self-rated difficulty/confidence and one completed learn anchor per topic.
- **Fixed cadence:** exactly three regular revisit passes after a learn; repairs arise only from `shaky`/`again` check-ins and each check-in creates at most one repair.
- **Rigid slot generation:** all generated sessions start from `startTime`, use equal block durations for the chosen energy, and are separated by a fixed 5-minute gap; users cannot drag or manually reschedule slots.
- **Calendar export is one-way:** `.ics` export only; no calendar import/two-way sync. Floating local times do not preserve absolute instants across timezones.
- **Local-only data:** clearing browser storage loses the plan with no automatic version history; backups are manual JSON downloads. The UI's "local-first" claim means data does not require a server, not that the app is an installable PWA; there is no service worker/offline app shell.
- **No i18n or configurable timezone:** copy and date formatting are English, dates use the browser's local timezone, and `studyDays` labels are Monday-first in settings.

### 13.2 Review findings and current status

See [`docs/REVIEW-ARCHITECT.md`](REVIEW-ARCHITECT.md) for the full evidence, reproductions and suggested fixes. **A-1, A-2, A-3, A-4 (original) and A-5 were fixed during the review** (unique ids: `createSessionIdAllocator`; roll-forward: `[today, energy]` effect in `App.tsx`; midnight overflow: `startMinute + duration <= 1440` guard; preserved capacity: `preservedCountByDate`; horizon: shared `DEFAULT_HORIZON_DAYS`). **No High or Medium defect remains open on this snapshot.** The open items are six Low findings (**A-4 residual**, **A-6**, **A-7**, **A-8**, **A-9**, **A-11**) and one Suggestion (**A-10**). In particular, A-4's original capacity/slot defect is fixed, but a narrower residual overlap remains when a preserved sitting is longer than the new energy's block duration; A-6 through A-9 and A-10 are hardening items rather than user-blocking defects.

| Id | Severity when found | Summary | Status |
| --- | --- | --- | --- |
| A-1 | High | Replanning after a missed past incomplete session could emit duplicate session ids (preserved incomplete + regenerated canonical id), producing state that fails validation on next load/import. | **Fixed** — deterministic id allocator; regression tests added |
| A-2 | Medium | The stored plan was not rolled forward on load or date rollover; `replan` ran only on explicit actions, so reopening later left a stale horizon and invisible past-due sessions. | **Fixed** — `App.tsx` rolls stored plans forward when `today` or energy changes |
| A-3 | Medium | A late `startTime` with a full daily budget could generate `startMinute > 1439`; such a plan was rejected by the app's own validator on reload/import, and UI formatting wrapped the time. | **Fixed** — midnight guard stops placement and spills candidates to later days |
| A-4 | Medium → Low | Preserved completed sessions on `today` did not consume generated capacity or time slots when replanning; newly generated sittings could overlap them and push the day over its block count. The original defect is fixed, but a narrower overlap remains when a longer preserved sitting is followed by shorter regenerated blocks. | **Original fixed; residual case open (Low)** — preserved sittings consume daily capacity and slot indices |
| A-5 | Medium | `PlanView` rendered 14 dates (`today..today+13`) while the engine's default horizon includes 15 (`today..today+14`); a day-14 session could be planned/exported but not shown in Plan. | **Fixed** — `PlanView` renders `DEFAULT_HORIZON_DAYS + 1` = 15 dates |
| A-6 | Low | The engine trusts raw `startTime`/`dailyMinutes`; direct callers can pass invalid values (`09:99`, `25:99`, `NaN`) that produce nonsense or no sessions. Normal UI paths are protected by the settings clamp and validator. | Open |
| A-7 | Low | Sample history timestamps are built with local wall-clock getters then labelled `.000Z`, misrepresenting the instant outside UTC. | Open |
| A-8 | Low | The repair toast claims a repair was added based only on `examDate`, without checking whether the engine actually placed one; when the due date is after the exam the wording is contradictory. | Open |
| A-9 | Low | Backup validation accepts fractional `startMinute`/`duration`, malformed or arbitrary timestamps, unbounded `actualMinutes`/check-in minutes, and orphan `topicId` values. (`saveState` also writes without validating or reporting failure, noted alongside this item.) | Open |
| A-10 | Suggestion | Contract hygiene: unused `Session.started?` field, ignored selector parameters (`_today`, `_checkIns`), and stale `pass` comment in `types.ts`. | Open |
| A-4 residual | Low | The slot index counts sittings rather than tracking preserved end times, so after completing a longer (Deep, 35 min) sitting and switching to a shorter (Light, 15 min) energy on the same day, the first regenerated sitting can overlap the preserved one. | Open — suggested cursor fix in review |
| A-11 | Low | An imported old backup is installed as-is without rolling its plan forward to today; it rolls forward on the next day change, reload, or energy change, but not on import itself. | Open |

### 13.3 Remaining next steps

Implemented during the review: **A-1, A-2, A-3, the original A-4, and A-5** (unique ids, roll-forward on date change, midnight guard, preserved-session capacity/slots, shared 15-date horizon with `PlanView`) and **17 React Testing Library integration tests** covering the check-in → repair → replan loop, settings/import/export, topic archive/delete, downloads, library filters, navigation and rolling a stale plan forward on mount.

Still open:

1. **Engine/persistence boundary protection** for direct-call inputs (A-6) and tighter validation/save feedback (A-9), ideally with a pre-save invariant check and a clear user-visible failure if a generated plan could not be saved.
2. **Slot cursor for mixed-duration days (A-4 residual):** track the latest preserved end minute per date and start each regenerated slot at `max(dayStartMinute + (preservedOnDay + placedToday) * (duration + 5), latestPreservedEndMinute + SESSION_GAP_MINUTES + placedToday * (duration + 5))` so an energy drop cannot overlap a preserved longer sitting; add a Deep → Light same-day regression test.
3. **Roll imported old backups forward on import (A-11)** or surface a prompt, instead of waiting for the next mount or energy change.
4. **Sample-history timestamps** that represent the intended local instant instead of local getters labelled `.000Z` (A-7), and repair-toast wording that reflects whether a repair was actually placed (A-8).
5. **Contract hygiene:** remove or use the unused `Session.started` field and ignored selector parameters (A-10).
6. **Automated modal accessibility checks** for focus trap/Escape/Tab trapping, plus a committed cross-browser end-to-end suite; today those paths are covered by the jsdom integration flows and the manual/headless QA checklist in [`docs/QA.md`](QA.md).
7. **Explicit schema migrations** before any future `AppState` shape changes, plus storage-quota messaging if plans ever grow beyond localStorage limits.
8. **Optional product extensions:** configurable session-gap and start-time windows, manual session editing, PWA/offline caching, calendar subscription feed, and richer learning analytics — all outside the current portfolio scope.

---

## 14. Quick verification commands

```bash
npm ci          # clean install from lockfile
npm test        # Vitest: 6 files, 205 tests (188 domain/data + 17 integration)
npm run build   # tsc -b && vite build → dist/
npm run preview # serve the production build locally
```

For a walkthrough of the review evidence and suggested patches, continue to [`docs/REVIEW-ARCHITECT.md`](REVIEW-ARCHITECT.md).
