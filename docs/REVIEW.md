# Code review — Revisit

**Initial review:** 26 December 2026, working tree in `C:\Users\REVANT\revisit` (no commits were
present).
**Final verification:** 26 December 2026, after the fixes described below.
**Scope:** `src/App.tsx`, `src/lib/*`, `src/components/*`, `src/styles.css`, `src/test/*`, tests,
workflows, `index.html`, `vite.config.ts`, `package.json` and the project documentation.
**Outcome:** No blocking defects were found initially. Four non-blocking defects and three
suggestions were raised. Three defects (findings 1&ndash;3) were **fixed after the review and
verified**; finding 4 (silent persistence failures) remains open and documented. Suggestions
5&ndash;7 remain non-blocking notes.

## Post-review status

| # | Initial severity | Subject | Current status |
| --- | --- | --- | --- |
| 1 | Non-blocking (medium) | Duplicate session IDs after a preserved past session | **Fixed** &mdash; deterministic id allocator; regression tests added |
| 2 | Non-blocking (medium) | Block start minutes beyond 23:59 | **Fixed** &mdash; midnight-safe placement with spill to later days; regression tests added |
| 3 | Non-blocking (medium) | Plan view omitted the generator's 15th date | **Fixed** &mdash; Plan view now renders `DEFAULT_HORIZON_DAYS + 1` (15 dates) and headings say "two weeks"; app also rolls forward on a new day |
| 4 | Non-blocking (low) | Silent local-storage failures | **Open** &mdash; `saveState` still swallows errors; documented in README limitations |
| 5 | Suggestion | Revisit-gap direction vs. priority ordering | **Open note** &mdash; intentional heuristic; confirm/comment as product pedagogy |
| 6 | Suggestion | Unused selector parameters | **Open note** &mdash; no user-facing defect today |
| 7 | Suggestion | Repository / declaration-file hygiene | **Open note** &mdash; still uncommitted with no remote at final check |

What changed after the original review:

- **Finding 1 &mdash; unique session ids.** `src/lib/engine.ts:78-107` adds
  `createSessionIdAllocator(today, preserved)`, initialized from `preserved` at `:123-125`.
  Preserved records keep their ids; any planned candidate whose canonical base id is already used
  gets a deterministic `_YYYYMMDD` stamp, then `_2`, `_3`, and so on until free. Learn, revisit
  and repair candidates all allocate through it (`src/lib/engine.ts:162`, `:174`, `:196`). The old
  test that codified the collision was replaced with uniqueness tests (see finding 1 for details).
- **Finding 2 &mdash; midnight-safe placement.** `src/lib/engine.ts:285-296` stops placing blocks
  once the next block would finish after midnight (a block ending exactly at 24:00 is allowed);
  the unplaced candidates stay in `remaining` and spill to later days (`src/lib/engine.ts:325-327`).
  Preserved sessions on a day now also occupy that day's topic slots and reduce its remaining
  capacity (`src/lib/engine.ts:211-218`, `:271-274`), so regenerated blocks start after preserved
  ones instead of overlapping.
- **Finding 3 &mdash; shared horizon.** The engine horizon is still inclusive (`today` through
  `today + DEFAULT_HORIZON_DAYS`, 15 calendar dates). `src/components/PlanView.tsx:85-90` now
  renders all `DEFAULT_HORIZON_DAYS + 1` dates rather than a hard-coded 14, includes them in its
  totals (`:116-123`), and its headings/copy say "two weeks" (`:127-129`, `:150`). `src/App.tsx:103-116`
  also replans when the local calendar day changes (including on remount), so a stale past plan is
  rolled forward without a manual edit.
- **Finding 4** was not changed: `src/lib/storage.ts:34-43` still catches every write error, and
  `src/App.tsx:118-121` still calls it without feedback. It remains listed as a limitation in
  `README.md:195`.

Line references below use the post-fix files unless a passage is explicitly marked **pre-fix**.
The original finding text is kept so the review record is readable; the "Resolution" notes carry
the current state.

## Verification performed

| Check | Result |
| --- | --- |
| `npm test` (`vitest run`) | **Pass** &mdash; 6 files, 205 tests passed (0 failed), 11.21 s |
| Integration suite (`src/test/app.test.tsx`) | **Pass** &mdash; 17 full-app tests included in the 205 |
| `npm run build` (`tsc -b && vite build`) | **Pass** &mdash; Vite 8.4.6, built in 774 ms; 2261 modules; JS 331.32 kB (gzip 98.64 kB), CSS 82.81 kB (gzip 16.22 kB) |
| Static scan of `src` for network APIs | No `fetch`, `XMLHttpRequest`, `sendBeacon` or `WebSocket` calls found; only `localStorage` access |
| Storage keys | `revisit:v1` (`src/lib/storage.ts:4`) and `revisit:ui` (`src/App.tsx:23`); reset removes both (`src/App.tsx:360-371`) |
| License | `LICENSE` is standard MIT text, `Copyright (c) 2026 Revant Dave` |
| Screenshot links | `docs/screenshots/today.png`, `plan.png`, `recall.png`, `topics.png` (and the other listed screenshots) exist |

The suite now consists of **188 domain/data tests** across five files (dates 41, engine 99, ICS 17,
sample data 12, storage 19) plus **17 integration tests** in `src/test/app.test.tsx` (6 files,
**205 total**). `docs/QA.md:12-13`, `:70`, `README.md:166-169` and `docs/CV.md:15`, `:29`, `:83`
state the same 205-total / 17-integration-test / "200+" baseline, and `docs/CV.md:46-53` now
describes the review findings as fixed with regression tests rather than implying they remain
open. The original review baseline was 5 files / 172 tests; the intermediate 204 / 16 baseline
was taken before a 17th integration test was added at 08:09.

## Resolved after review

### 1. Duplicate session IDs after a missed past session &mdash; FIXED

**Original issue (pre-fix).** `src/lib/engine.ts` preserved completed sessions and every session
dated before `today`, while regenerated learn/revisit candidates reused canonical IDs
(`ses_<topicId>_learn_1`, `ses_<topicId>_revisit_<pass>`). Preserving a missed past session and
then replanning could therefore emit the same ID twice. The app's own import validation rejects
duplicate session ids (`src/lib/validation.ts:190`), so such a schedule would not re-import from
a backup. A `.find(id)` for a reissued ID could also resolve to the older missed session. The
pre-fix test at `src/lib/engine.test.ts` encoded that duplicate output.

**Resolution (verified).** `createSessionIdAllocator` (`src/lib/engine.ts:78-107`) seeds a used-id
set from all preserved sessions and hands out unique IDs to regenerated candidates:

```text
baseId free?  -> baseId
else          -> baseId_YYYYMMDD
else          -> baseId_YYYYMMDD_2, _3, ...
```

The day stamp is derived from `today`, so replanning the same inputs is deterministic. Preserved
records are never modified. All three generation sites use the allocator: revisit
(`src/lib/engine.ts:162`), first learn (`:174`) and repair (`:196`). The preserved-past-session
test now expects the original record plus `ses_t1_learn_1_20260302`
(`src/lib/engine.test.ts:1869-1905`), and further tests cover collisions and confirm that
collision-plus-midnight scenarios still pass the app's own validation
(`src/lib/engine.test.ts:2007`, `:2069`). The duplicate-id validation rule at
`src/lib/validation.ts:190` is retained as a safety net for imports.

### 2. Block start minutes could exceed 1439 &mdash; FIXED

**Original issue (pre-fix).** Block starts were computed as
`dayStartMinute + placedToday * (duration + 5)` with up to eight blocks per day. A late start
(such as 23:00) with a large daily budget could produce `startMinute` values of 1440 or more,
which `formatTime` wrapped modulo 1440 in the UI and which failed backup validation
(`src/lib/validation.ts:206-207`, valid range 0&ndash;1439).

**Resolution (verified).** Before placing each candidate, the scheduler now computes the slot
using preserved sessions plus already placed blocks and tests `startMinute + duration > 1440`
(`src/lib/engine.ts:285-296`). If true, the day is marked full and no further blocks are placed
that day; the next user of that loop consumes only placed ids, leaving unplaced candidates in
`remaining` for the next day (`src/lib/engine.ts:325-327`). A block ending exactly at midnight is
accepted, since the check is strict `>`. Preserved sessions now count toward both topic slots
and capacity (`:211-218`, `:271-274`), so they cannot be overlapped by regenerated sessions.
Regression tests in `src/lib/engine.test.ts:2075-2225` cover ending exactly at midnight, spilling
to following days, overdue revisits and repairs, overflow that cannot spill within the horizon,
and the case where even the first slot would cross midnight. Capacity/slot accounting for
preserved sessions is covered at `src/lib/engine.test.ts:1421-1571`. The validation range remains
0&ndash;1439 as a defensive constraint on imported data.

### 3. Plan view omitted the generator's 15th calendar date &mdash; FIXED

**Original issue (pre-fix).** The generator's horizon was inclusive:
`horizonEnd = addDays(today, horizonDays)` and `offset <= horizonDays` with
`DEFAULT_HORIZON_DAYS = 14`, which is 15 dates (`today` through `today + 14`). `PlanView` built
only 14 dates (`today` through `today + 13`) and filtered sessions to that range before computing
its totals, while headings said "Your next 14 days". A session on `today + 14` was therefore
hidden from the view and totals but present in state and the `.ics` export.

**Resolution (verified).** The engine retains the inclusive 15-date horizon
(`src/lib/engine.ts:25`, `:115-117`, `:227-228`), which regression tests pin down at
`src/lib/engine.test.ts:1838-1867`. `PlanView` now builds `DEFAULT_HORIZON_DAYS + 1` days
(`src/components/PlanView.tsx:85-90`), uses that full range for grouping and totals
(`:92-123`), and says "Your next two weeks" / "the next two weeks" (`:127-129`, `:150`, `:154`).
`App.tsx:103-116` additionally rolls the plan forward whenever the local day changes, including
on remount, calling `replan(previous, energy, today)` and only replacing state when the generated
sessions actually differ. The `.ics` export (`src/lib/ics.ts:110-116`) filters by incomplete and
`date >= today`, so it now agrees with what the Plan view shows within the horizon.

## Open finding

### 4. Persistence failures are swallowed without user feedback &mdash; non-blocking (low), OPEN

**Where:** `saveState` catches every storage error and returns `void` (`src/lib/storage.ts:34-43`);
`App.tsx` calls it from an effect without checking a result (`src/App.tsx:118-121`) and from
import/save handlers (`src/App.tsx:160`, `:343`, `:354`).

**Why it matters:** In private browsing, when storage is full, or when a browser blocks site data,
the UI continues to accept topics and check-ins while nothing is retained after reload. The app
remains usable for the current session, but the user is not warned. This is documented honestly in
the README's data/privacy and limitations sections (`README.md:181`, `:195`) rather than resolved.

**Suggested fix:** Return a boolean from `saveState`, show a one-time persistent warning banner or
toast when it returns `false`, and keep the current "export a backup" guidance. A single boolean
is enough; do not retry writes in a tight loop. Add an integration test that mocks `setItem` to
throw and asserts the warning is shown.

## Suggestions and notes

### 5. Revisit-gap direction deserves an explicit product decision &mdash; suggestion

**Where:** `getRevisitGaps` (`src/lib/engine.ts:49-57`) computes
`base = clamp(round(1 + (difficulty - confidence) * 0.6), 1, 4)`, so a harder or less-confident
topic gets a *longer* first gap (difficulty 5, confidence 2 gives 3 days; difficulty 3,
confidence 3 gives 1 day). Meanwhile `priorityScoreOf` (`src/lib/engine.ts:74-76`) ranks higher
`difficulty * (6 - confidence)` first within a tier, and tier order is repair, overdue revisit,
normal revisit, then first learn (`:241-260`). `src/lib/engine.test.ts:128` codifies that lower
confidence relative to difficulty lengthens the first gap.

**Assessment:** The code and comments are internally consistent and this is documented as a
heuristic in `README.md:196`; it is not a bug. In many spaced-repetition systems, difficult or
low-confidence material is reviewed sooner, so a maintainer should still confirm whether the
longer gap is intentional pedagogy (for example, to give learners time to consolidate) or whether
the sign was meant to produce shorter gaps. The topic form previews the computed rhythm
(`src/components/TopicModal.tsx:253-261`), so users see whatever is chosen.

**Suggested fix:** Record the intended learning rationale in `docs/ARCHITECTURE.md` or a code
comment next to the formula. If shorter gaps are wanted for weak topics, invert the sign to
`1 + (confidence - difficulty) * 0.6`, update the preview and tests together, and re-check that
priority ordering tells the same story.

### 6. Ignored parameters imply scoping that does not exist &mdash; suggestion

**Where:** `getStudyStats(sessions, _today?)` (`src/lib/engine.ts:338`) ignores `_today`, and
`getSubjectProgress(topics, sessions, _checkIns)` (`src/lib/engine.ts:379-383`) ignores
`_checkIns`.

**Assessment:** Underscore prefixes signal unused arguments, but callers may still assume `today`
scopes the stats or that check-ins influence progress. Today's "Study stats" labels are all-time
(sessions done, recall rate, focus time, active days), so the current UI is not misleading; the
risk is future callers.

**Suggested fix:** Drop the unused parameters and update call sites/tests, or add explicit JSDoc
stating the parameters are reserved and the current calculations are all-time.

### 7. Repository hygiene &mdash; suggestion

**Where:** At final verification the working tree still had no commits and no configured remote
(`git status` shows every file untracked), and `src/components/env.d.ts` remains a 38-byte ambient
reference (`/// <reference types="vite/client" />`) inside `components/` rather than `src/`.

**Assessment:** Fine for a local milestone workspace, but the README, CV and badges point at
GitHub. Before publishing, initialize the first commit on `main`, push to
`github.com/Revantdave21/revisit`, enable and confirm the Pages workflow, then verify the badge
and demo links resolve. Moving or removing `env.d.ts` is optional; the build succeeds as is.

## Items checked and found sound

- **Scheduler determinism and purity.** `generateSchedule` takes `today` as input and reads no
  clock, storage, network or random source. Candidate ordering uses explicit tiers and
  tie-breakers; subjects take alphabetical round-robin turns.
- **Midnight-safe placement and capacity accounting (fixed during review).** Preserved sessions
  count toward daily capacity and slots; block starts stay within the local day; overflow spills
  forward within the horizon.
- **Unique session IDs (fixed during review).** The allocator resolves collisions deterministically
  across learn, revisit and repair candidates without mutating preserved history.
- **Horizon agreement (fixed during review).** Plan view and generator share
  `DEFAULT_HORIZON_DAYS`; the app rolls forward when the calendar day changes.
- **Confidence copy and behaviour.** `CheckInModal.tsx:382` previously said "Your confidence ticks
  up" while the handler left confidence unchanged for Nailed it. That was also fixed: `App.tsx`
  now applies `updateConfidenceAfterRecall` to every rating, including Nailed it; `engine.ts:450-454`
  implements +1 / &minus;1 / &minus;2 clamped to 1&ndash;5, and repairs are created only for
  Shaky (+2 days) and Again (+1 day). Integration tests cover nailed, shaky and again flows
  (`src/test/app.test.tsx:238`, `:299`, `:353`).
- **Date handling.** Dates are stored as local `YYYY-MM-DD` IDs and computed with explicit local
  date parts rather than UTC serialization (`src/lib/dates.ts:1-69`); `formatTime` wraps for
  display only (`:152-159`) and is no longer fed out-of-range generated slots.
- **Backup validation.** `parseAppStateJson` (`src/lib/validation.ts:437`) checks version, shape,
  date formats, ranges (including session ids and start minutes), enums, duplicate IDs and
  duplicate study days. `parseImportedState` turns the first issue into a readable error
  (`src/lib/storage.ts:65`), and the Settings modal surfaces it (`src/components/SettingsModal.tsx:155`).
- **ICS export.** Upcoming incomplete sessions only, floating local wall-clock times, CRLF lines,
  75-octet folding, text escaping, one UID per session and an `X-WR-CALNAME` headed by `Revisit`
  (`src/lib/ics.ts:96-137`).
- **Accessibility.** Portal dialogs with `role="dialog"`, `aria-modal`, labelled titles, focus
  trap/restore, Escape and backdrop close, body scroll lock; skip link, `aria-current` navigation,
  `aria-pressed` toggles, progressbar/meter semantics, polite toast status and reduced-motion
  rules.
- **Privacy.** No runtime network calls or analytics in `src`; only `localStorage` and generated
  file downloads. Fonts are self-hosted through Fontsource.
- **Integration coverage.** `src/test/app.test.tsx` drives the real `App` in jsdom: welcome and
  sample plan, fresh empty plan, remount persistence, energy changes, all three recall ratings and
  repair scheduling, cancelling a check-in, topic add/edit/archive/delete, settings validation,
  reset confirmations, backup/`.ics` downloads, import validation, library filtering, navigation
  and rolling a plan saved yesterday forward on mount.
- **Licensing and credits.** MIT license matches README; third-party packages are attributed in
  the README credits.

## Documentation accuracy checklist

Status checked against the final verification run (205 tests across 6 files; build pass).

| Claim | Where | Status |
| --- | --- | --- |
| Title "Revisit" and tagline "Study it once. Revisit it right." | `README.md:1-3` | Accurate; matches `index.html` title. |
| CI badge URL points to `Revantdave21/revisit` workflow | `README.md:5` | Correct URL; workflow exists at `.github/workflows/ci.yml`. Badge renders only after the repo is pushed and the workflow runs. |
| Stack badges: React 19, TypeScript 7, Vite 8, Vitest 5 | `README.md:6-9`, `package.json` | Accurate for the declared dependency ranges (`react ^19.3.1`, `typescript ^7.1.2`, `vite ^8.4.6`, `vitest ^5.1.2`). |
| Live demo link and qualification | `README.md:12`, `:16`; `docs/CV.md:7` | URL matches `index.html` metadata and the workflow; deployment was not independently verified from this workspace. README states Pages must be enabled. |
| Screenshots `today.png`, `plan.png`, `recall.png`, `topics.png` | `README.md:18`, `:31-36` | Files exist under `docs/screenshots/`; real app captures of the sample plan. |
| Energy durations 15/25/35 and multipliers 0.7/1.0/1.3 | `README.md:41`, `:58-64` | Matches `src/lib/engine.ts:14-17`. |
| Capacity formula, five-minute gap and eight-block cap | `README.md:64-68` | Matches `getBlockCount` and constants at `src/lib/engine.ts:19-23`, `:38-46`. |
| Revisit gap formula and worked examples | `README.md:74-79`, `docs/CV.md` | Matches `getRevisitGaps` (`src/lib/engine.ts:54-57`); examples verified: (5,2)&rarr;[3,7,14], (4,2)&rarr;[2,4,9], (3,3)&rarr;[1,2,5]. |
| Priority tiers, score, round-robin and tie-breakers | `README.md:83-87` | Matches `src/lib/engine.ts:74-76`, `:241-268`. |
| Horizon wording "today through `today + 14 days` (15 calendar dates)" | `README.md:86` | Matches `src/lib/engine.ts:25`, `:115-117`, `:227-228`; Plan view now renders all 15 dates (`PlanView.tsx:85-90`). |
| "14-day plan" vs "15 dates" / "two weeks" headings | `README.md:44`, `:86`; `PlanView.tsx:127-130` | Both describe the same inclusive range (`today` through `today + 14`); the Plan heading is paraphrased as "two weeks" and is not contradictory once the inclusive horizon is known. |
| Repair delays: Again +1 day, Shaky +2 days | `README.md:43` | Matches `REPAIR_DELAYS` (`src/lib/engine.ts:26`) and repair creation. |
| Nailed it raises confidence by 1 and adds no repair | `README.md:43` | Matches `src/App.tsx:275-289`, `:290-303` and `src/lib/engine.ts:450-454`. |
| Preserved sessions count toward capacity and slots; overflow spills forward; unique IDs | `README.md:88`, `:168` | Matches `src/lib/engine.ts:84-107`, `:211-218`, `:271-327`; regression tests pass. |
| localStorage keys `revisit:v1`, `revisit:ui`; reset clears both | `README.md:177` | Matches `src/lib/storage.ts:4`, `src/App.tsx:23`, `:360-371`. |
| No analytics/network/backend | `README.md:50`, `:178`; `docs/CV.md` | Static scan found no network APIs in `src`; dependencies are bundled client packages. |
| Import validation and confirmation | `README.md:47` | Matches `SettingsModal.tsx:151-158` and `src/lib/validation.ts`. |
| Sample plan: 5 topics, 4 subjects, 90 min, 09:00, Mon&ndash;Sat | `README.md:112` | Matches `src/lib/sampleData.ts:63-66`, `:79-118`. |
| Scripts `dev`, `test`, `build`, `preview`, `typecheck` | `README.md:103-108` | Match `package.json` scripts. |
| "205 tests across 6 Vitest files" and the 188 + 17 split | `README.md:166-169` | Accurate against the final run: 6 files, 205 tests; `src/test/app.test.tsx` has 17 tests and the five domain/data files have 188. |
| "200+ automated Vitest tests", "17 full-app React Testing Library integration tests" and "200+ tests" | `docs/CV.md:15`, `:29`, `:83` | Accurate: current run is 205 total, 188 domain/data + 17 full-app integration tests. The earlier "170+" wording was updated in all three places, the first resume bullet names the 17 integration tests, and the narrative at `docs/CV.md:46-53` now presents the review findings as fixed with regression tests. |
| CI/deploy workflows use Node 22, `npm ci`, `npm test`, `npm run build`, deploy `dist/` | `README.md:171`, `:187`; `docs/CV.md:32` | Matches `.github/workflows/ci.yml` and `deploy.yml`. |
| No fabricated metrics | `docs/CV.md` | No invented users, adoption numbers, benchmark claims or AI/backend claims; the 200+ / 17 figures match the observed final suite (205 total). |
| Known limitations match open items | `README.md:189-198` | Lists local-only single-device storage, heuristic scheduler, silent `saveState` failures, revisit-gap direction, no PWA shell and a pointer to the open suggestions in `docs/REVIEW-ARCHITECT.md`. Fixed items (duplicate IDs, midnight overflow, horizon mismatch, stale-plan rollover, preserved-session capacity) are no longer listed as limitations. |
| License "MIT &copy; 2026 Revant Dave" | `README.md:208-210`, `LICENSE` | File is MIT and copyright line matches. |
| Credits: Fraunces and DM Sans via Fontsource, Lucide | `README.md:202-206` | Matches `src/main.tsx` imports and `package.json` dependencies. |
