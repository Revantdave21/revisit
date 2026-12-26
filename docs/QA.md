# QA report — Revisit

**Author:** Tester
**Date:** 26 December 2026
**Target:** `C:\Users\REVANT\revisit` (working tree)
**Scope:** full-app React Testing Library integration tests in `src/test/app.test.tsx`, the shared Vitest setup in `src/test/setup.ts`, a smoke check of the production build in headless Chrome, and this report.

## Summary

| Check | Command | Result |
| --- | --- | --- |
| Full test suite | `npx vitest run` | **Pass** — 6 files, **205 tests**, 0 failed |
| Integration tests | `npx vitest run src/test/app.test.tsx` | **Pass** — 1 file, **17 tests** |
| Production build | `npm run build` (`tsc -b && vite build`) | **Pass** — 2261 modules transformed; JS 331.32 kB (gzip 98.64 kB), CSS 82.81 kB (gzip 16.22 kB) |
| Browser smoke check | `vite preview` on `127.0.0.1:4173` + built-in browser | **Pass** — Welcome, sample plan, Today dashboard and the recall check-in prompt/rating step all rendered and responded to clicks (details below) |

**Production bugs found by this QA pass: none.** Every unexpected observation during test authoring was traced to a wrong test assumption (for example, `Session` has no persisted `isRepair` field — repairs are identified by `id === 'ses_repair_<checkInId>'` and `repairFor`), not to a product defect.

## Test strategy

The domain layers (`dates`, `engine`, `ics`, `sampleData`, `storage`) already had exhaustive unit tests. The gap was confidence that the **assembled app** wires those layers together correctly: user events reach handlers, handlers update state, state is persisted to `localStorage`, and the next render reads it back. That is what `src/test/app.test.tsx` covers.

Design choices that keep the integration suite robust:

- **Real app, no mocking of app internals.** Each test renders the actual `<App />` with the real `localStorage` mock from jsdom, the real scheduler (`generateSchedule`) and the real validators. Only browser APIs jsdom lacks are substituted.
- **Clock-independent dates.** No test hard-codes a calendar date. Expected dates are computed from `todayId()` / `addDays()` so tests pass on any run date (including Sunday, when the default study-day set excludes today — the seeded-plan helper enables all seven study days explicitly).
- **Accessible queries and tolerant matchers.** Tests find controls by role, label and name (`button`, `dialog`, `status`, `alert`, `group "Rate your recall"`, `Import backup file`, `Close …`) rather than CSS classes, and match copy with regexes where punctuation or wording varies. Exact strings are asserted only where the copy is part of the contract (validation messages such as `Give this topic a name.` and `Pick at least one study day.`).
- **Real timers.** The check-in features auto-dismissing toasts and a live session timer. The suite uses real timers throughout and never calls `vi.useFakeTimers()`, so no test can hang on a stopped clock.
- **Download interception.** `URL.createObjectURL`, `URL.revokeObjectURL` and `HTMLAnchorElement.prototype.click` are spied, so `.ics` and backup exports are asserted (filename and MIME type) without touching the filesystem.
- **Confirmation dialogs are explicit.** `window.confirm` is always stubbed with `vi.spyOn(window, 'confirm')` and asserted both declined and accepted where the flow has a destructive or replacing action. `afterEach` calls `vi.restoreAllMocks()` and clears `localStorage`/`sessionStorage`.
- **Fresh state per test.** Because the shared setup clears both storages after every test, tests that exercise the Welcome screen start with the "sample plan already offered" session flag absent, while seeded-plan tests populate `revisit:v1` (and `revisit:ui` where relevant) before rendering.
- **Seeded plans are generated, not hand-written.** `makeSeededState()` builds a valid state with `createEmptyState()` and calls the real `generateSchedule()`, so the fixture cannot drift from the engine's invariants.

### Test infrastructure change

`src/test/setup.ts` already stubbed `Element.prototype.scrollIntoView` / `scrollTo`. jsdom exposes `window.scrollTo` but only logs `Not implemented`; because `App.tsx` scrolls the window on view changes, every navigation test produced noisy stderr. The setup now replaces `window.scrollTo` with a no-op mock when it is not already mocked. No assertions were weakened by this change; it only silences an unimplemented jsdom API.

## Commands

```powershell
cd C:\Users\REVANT\revisit

# Everything (domain unit tests + integration tests)
npx vitest run

# Integration tests only, readable per-test output
npx vitest run src/test/app.test.tsx --reporter=verbose

# Type-check and production build (compiles src/test as well)
npm run build

# Optional manual browser check of the production bundle
npx vite preview --port 4173 --host 127.0.0.1
```

There is no `test:coverage` script and `@vitest/coverage-v8` is not a project dependency, so these results report executed test counts rather than line coverage. Coverage is mapped by user flow below.

## Results

### Full suite — `npx vitest run` (26 Dec 2026)

| Test file | Scope | Tests | Passed | Failed |
| --- | --- | ---: | ---: | ---: |
| `src/lib/dates.test.ts` | Local-date IDs, arithmetic, formatting | 41 | 41 | 0 |
| `src/lib/engine.test.ts` | Scheduling, placement, repairs, IDs, stats, confidence | 99 | 99 | 0 |
| `src/lib/ics.test.ts` | RFC 5545 export | 17 | 17 | 0 |
| `src/lib/sampleData.test.ts` | Empty/sample state factories | 12 | 12 | 0 |
| `src/lib/storage.test.ts` | Persistence, validation, backup import/export | 19 | 19 | 0 |
| `src/test/app.test.tsx` | Full-app integration (new) | 17 | 17 | 0 |
| **Total** | | **205** | **205** | **0** |

### Production build — `npm run build`

- `tsc -b` reports no errors (strict mode, `noUnusedLocals`/`noUnusedParameters`; `tsconfig.app.json` includes `src`, so the test files are type-checked too).
- Vite 8.4.6 production build succeeds: 2261 modules transformed; main JS `dist/assets/index-BuFxYElk.js` 331.32 kB (gzip 98.64 kB); CSS `dist/assets/index-Br_naity.css` 82.81 kB (gzip 16.22 kB); self-hosted Fraunces and DM Sans WOFF2 subsets emitted.

### Integration tests — `src/test/app.test.tsx` (17 tests)

| # | Test | Flow and assertions |
| --- | --- | --- |
| 1 | Welcome hero + **Try a sample plan** | Fresh storage (`revisit:v1` empty, Primary nav absent) shows the Welcome `h1` matching "Study it once… Revisit it right" and both CTAs. Clicking "Try a sample plan" renders the dashboard (`Make it stick.` heading), shows the /sample plan loaded/ toast, and writes a valid plan to `revisit:v1` with at least 3 topics, at least one session and a non-empty profile name. |
| 2 | **Start fresh** + Add-topic dialog + remount | Empty `localStorage` → "Start fresh" shows the empty-state heading "Your plan starts with one topic" with /fresh notebook ready/, and writes a valid empty plan (`topics: []`, `sessions: []`, `version: 1`) to `revisit:v1`. The empty-state **Add your first topic** button opens the Add-topic dialog; **Cancel** closes it without writing topics. After unmount/remount the same empty-state heading and Primary navigation render. |
| 3 | Saved plan rehydration | A seeded `revisit:v1` (real `generateSchedule()` output for topic "TCP handshake") renders its topic heading and sidebar; stored topic ids and a non-empty session list are read back. After unmount/remount the heading and Primary nav render again and the stored session count matches. |
| 4 | Energy mode replan + `revisit:ui` persistence | The "Energy mode" group defaults to `Medium` pressed. Clicking `Deep` flips `aria-pressed` (Medium false, Deep true), writes `energy: 'deep'` to `revisit:ui`, and the persisted plan's incomplete sessions are all replanned to 35-minute blocks (Deep). After unmount/remount the group restores with `Deep` pressed. |
| 5 | Nailed-it recall check-in (happy path) | Clicking today's session opens the check-in dialog with the live timer (`01:00`), the two-step prompt and the brain-dump step. "I'm ready to rate my recall" advances to rating; choosing **Nailed it** reveals the minutes field; entering minutes enables **Log recall**. Logging shows a status toast (`Logged — no repair needed.`), marks the session completed with `recall: 'nailed'` and logs minutes, raises the topic's confidence, adds a completed entry and schedules **no** repair session (`repairFor` / `ses_repair_*` absent). |
| 6 | Shaky recall → repair revisit | Seeded confidence 4. **Shaky** logs `recall: 'shaky'`, decrements topic confidence to 3, and schedules a repair session `ses_repair_<checkInId>` with `repairFor` pointing at the new check-in, due no earlier than `today + 2 days` and no later than the topic's exam date (checked from `todayId()`/`addDays()`). Toast mentions the repair revisit. |
| 7 | Again recall → next-day repair, confidence clamp | Seeded confidence 2. **Again** logs `recall: 'again'`, clamps confidence at 1 (never below 1), and schedules a repair due no earlier than `today + 1 day`, again without passing the exam date. |
| 8 | Not now abandons the check-in | Opening a check-in and pressing **Not now** dismisses the dialog with no check-in saved, no session marked completed, and the topic's confidence unchanged (3). |
| 9 | Topics add → validate → edit → archive → restore | Add-topic modal: saving empty shows the three inline errors (`Give this topic a name.`, `Add a subject, like DSA or Operating Systems.`, `Choose the exam date.`); an exam date in the past shows `Exam date can't be in the past.`; filling name, subject, future date and difficulty/confidence radios saves the topic (persisted, card visible). Editing renames it. Archiving removes it from the active list; the subject filter then shows `No active topics in this subject.`; the archive disclosure (`aria-expanded`) reveals the archived topic and **Restore** returns it to active. |
| 10 | Delete topic needs confirmation, cascades | Deleting a topic is gated by `window.confirm`: declining keeps the topic and its data; accepting removes the topic, its sessions and its check-ins — including a previously logged repair session — from `revisit:v1`. |
| 11 | Settings: study plan, validation, Escape, reset | Settings opens as an accessible dialog (`role="dialog"`, `aria-modal="true"`). Saving name `Asha` and 150 daily minutes persists to `revisit:v1` and re-opening shows them. Turning all seven study days off shows `Pick at least one study day` and disables Save; re-enabling a day clears the error. **Escape** closes the dialog without saving pending edits. **Reset everything** with confirm accepted returns to the Welcome screen and removes both `revisit:v1` and `revisit:ui`. |
| 12 | Reset / Load sample plan declined vs accepted | With confirm declined, both **Reset everything** and **Load sample plan** leave the current plan and dialog intact. With confirm accepted, **Load sample plan** replaces `revisit:v1` with a sample (≥3 topics), shows the toast, and returns to Today. |
| 13 | Downloads: calendar `.ics` and backup JSON | From Plan, **Export .ics** creates a Blob whose type contains `text/calendar` (size > 0) and triggers a download of `revisit-plan.ics` through a `blob:` URL; the toast reads /calendar exported as revisit-plan.ics/. From Settings, **Export backup** creates an `application/json` Blob named `revisit-backup-<todayId()>.json` and shows /backup exported. Keep it somewhere safe/. `URL.createObjectURL` is called twice and `URL.revokeObjectURL` twice. |
| 14 | Backup import: invalid vs valid | Feeding `{ "not": "a revisit backup" }` to the hidden `Import backup file` input shows an inline `role="alert"` error matching `/doesn.t look like a revisit backup/i` without prompting or changing state. A valid backup JSON prompts `Replace your current plan with this backup?`; declining keeps the original topic and profile and leaves the dialog open, while accepting closes the dialog, shows /backup imported — your plan is restored/, replaces topics (`Imported topic`) and settings (name `Mira`, 120 minutes) in `revisit:v1`, and renders the imported topic's Today hero heading. |
| 15 | Library lists completed work and filters | A seeded completed session plus history shows the Library `Recall summary` region with "1 session logged" and "22m focus time"; the list has one row containing topic `Indexing`, subject `DBMS`, recall badge `Nailed it` and `22 min spent`. Filtering recall to **Shaky** shows the no-matches empty note and hides the list; **Clear filters** brings the row back and resets the recall filter to All (`aria-pressed` true, Nailed it false). |
| 16 | Sidebar navigation and active state | The primary nav buttons Today → Plan → Topics → Library each switch the view, mark the active item with `aria-current="page"`, and show view-specific content (including the empty Library heading when nothing is completed). The brand button returns to Today. |
| 17 | Roll-forward on a new day | A plan generated as of yesterday is seeded in `revisit:v1` (its first learn sitting dated yesterday, incomplete). On mount the missed sitting is preserved with its original id and date, fresh incomplete sittings are generated from today with distinct ids (no other dated-before-today records), and Today offers at least one "Start recall" control. |

## Coverage map (by requirement)

| Requirement / risk | Covered by |
| --- | --- |
| Welcome hero copy and both entry points | Integration #1, #2; browser smoke |
| `revisit:v1` persistence and hydration across remount | Integration #1–#4, #5, #9, #11, #14; `storage.test.ts`, `sampleData.test.ts` |
| Recall check-in: prompt, timer, rating, minutes, log | Integration #5–#8; `dates.test.ts` (timer formatting), browser smoke (prompt → rating step) |
| Repair scheduling after shaky/again recall and confidence updates | Integration #6, #7; `engine.test.ts` |
| Topic CRUD, inline validation, archive/restore, cascade delete | Integration #9, #10 |
| Settings validation, study-day rule, Escape/close, reset | Integration #11; browser smoke for opening settings is in the manual checklist below |
| Exports (`.ics`, backup JSON) and import validation | Integration #13, #14; `ics.test.ts`, `storage.test.ts` |
| Library aggregation and filters | Integration #15; browser smoke for the Library tab via nav is in the manual checklist below |
| Keyboard/escape and ARIA on dialogs | Integration #11 (`dialog`, `aria-modal`, Escape), #10 (`aria-expanded`), #16 (`aria-current`) |
| Date edge cases (Sunday, month/year boundaries, leap years, DST-free local dates) | `dates.test.ts`, `engine.test.ts`, `sampleData.test.ts` |
| Scheduling invariants (no past sessions, exam horizon, daily caps, energy levels) | `engine.test.ts` |

## Scheduler and UI fixes regression-checked

The scheduler fixes folded into `src/lib/engine.ts` before this QA pass are covered by the suite and were re-verified on the final tree:

- **Unique session IDs** — collisions between generated and preserved ids are resolved deterministically; covered in `src/lib/engine.test.ts` and exercised indirectly by every seeded integration test.
- **Midnight-safe placement** — sessions are no longer placed before today when generated around day boundaries; covered in `engine.test.ts`.
- **Preserved sessions consume slots** — completed/preserved sessions count against daily caps so replanning does not overfill a day; covered in `engine.test.ts`.
- **Roll-forward on a new day** — on mount, `App.tsx` replans with `today`; a plan saved yesterday is rolled forward instead of showing only past sittings, and a same-day reload leaves the sessions untouched (the effect skips state replacement when sessions are unchanged). Covered by integration test #17; the scheduler-side preservation and replacement rules are covered in `engine.test.ts`.
- **PlanView 14 vs 15 visible days** — the old off-by-one mismatch in the Plan horizon is fixed; the Plan view is rendered by integration test #13 (export) and #16 (navigation) and covered by the unit tests for date ranges.

`Session` deliberately has no persisted `isRepair` field; integration tests identify repairs through `repairFor` and the `ses_repair_<checkInId>` id, matching the engine's candidate-only internal flag.

## Browser smoke check (production bundle)

Performed against `npm run build` output served by `vite preview` at `http://127.0.0.1:4173` in the built-in headless Chrome browser (default desktop viewport):

1. Fresh profile → document title `Revisit — Study it once. Revisit it right.`; Welcome shows the heading `Study it once. Revisit it right.`, the `Try a sample plan` and `Start fresh` buttons, and no dashboard.
2. Clicking **Try a sample plan** → dashboard with `Let's make it stick.`, date line, `Today's rhythm` `0 of 3 done`, `This week` `2 of 5 sessions`, study-overview graphs, and session cards (e.g. `Graphs: shortest paths` · `Learn` · `Pass 1 of 4 · First learn` · `DSA`).
3. Clicking a session card → modal `dialog` opens with `Close recall check-in`, `Not now`, `I'm ready to rate my recall`; activating the ready button reveals the rating step with `Nailed it`, `Shaky` and the guidance copy ("a shaky answer is useful data…"). Browser console output was not inspected in this pass.
4. Browser session closed; preview server terminated.

**Not covered by this browser smoke check:** the 1440/1280/1024/768/390/360 px viewport matrix, submitting a rating in a real browser (the rating flows are covered in jsdom by integration #5–#7), real OS file-picker import/export, and screen-reader announcement testing. Use the manual checklist below for these before a release.

## Bugs and issues

### Production defects

None found. No defect report was sent to the lead because no reproducible production bug was identified.

### Test-only observations / notes for maintainers

- The persisted `Session` type deliberately has no `isRepair` flag; repair sessions are recognized by `repairFor` and the `ses_repair_<checkInId>` id. Tests assert on those fields instead of an internal engine flag.
- `LibraryView` formats focus minutes with `formatMinutes()` (`22 → 22m`, `60 → 1h`, `80 → 1h 20m`); assertions that expect "minutes" prose should use the formatted string.
- The subject-chip empty state differs from the unfiltered empty state: `No active topics in this subject.` vs `No active topics right now. Restore one from the archive below or add a new topic.`
- Toast status messages auto-dismiss after about four seconds and dialogs can contain their own status content; assert toasts only after the modal closes to keep `getByRole('status')` unambiguous.

### Known limitations of this test pass

- jsdom is not a layout engine. Responsive breakpoints in `src/styles.css` (`1240`, `1024`, `760`, `620`, `400`, plus `prefers-reduced-motion`) and visual polish were not asserted by automated tests; they depend on the manual checklist and screenshots.
- The check-in timer is exercised in real time only up to the point where the "ready to rate" button is used; the full one-minute countdown auto-advance is not waited out in tests (it is driven by `setInterval` in `CheckInModal` and is short enough to verify manually).
- Download tests verify Blob MIME type, filename and object-URL lifecycle; they do not parse the downloaded `.ics` or JSON in the integration test (that format logic is covered by `ics.test.ts`/`storage.test.ts`).
- `window.confirm` and object URLs are mocked; native browser confirm dialogs and real OS save dialogs are outside jsdom's reach.
- All dates are local-time `YYYY-MM-DD` ids, so results are timezone-independent. Roll-forward on reopening a new day is covered by integration test #17; a tab left open across midnight when the timer fires is not simulated with fake timers here.
- No line-coverage percentage is reported because no coverage provider is installed in the project.

## Manual browser checklist

Run `npm run build && npx vite preview --port 4173` and open `http://127.0.0.1:4173` in a clean profile.

### First run and persistence
- [ ] Welcome shows "Study it once. Revisit it right." with **Try a sample plan** and **Start fresh**; tab order reaches both buttons and the skip link.
- [ ] **Start fresh** lands on Today with an empty state and an obvious way to add a topic; reload keeps the empty plan (not the Welcome screen).
- [ ] **Try a sample plan** populates topics, history, Today sessions and Plan; reload keeps the identical plan. Clear the `revisit:sampleOffered` session flag to re-test Welcome.
- [ ] Add a topic, reload, and confirm it is still present.

### Recall check-in and repairs
- [ ] Start a session; the modal is announced as a dialog, focus moves inside it, and Tab is contained within it.
- [ ] Timer counts down; try **I'm ready to rate my recall** both before and after the prompt step appears.
- [ ] Rate **Nailed it** → minutes field accepts values → **Log recall** → toast, session marked complete, Today progress and streak update, Library shows the entry.
- [ ] Rate **Shaky** and **Again** for different topics: check the Plan and Topic cards show a *Repair* revisit placed after today (≥2 days for Shaky, next day for Again) and before the exam date; confidence dots/labels drop by one.
- [ ] **Not now**, close (X) and Escape abandon the check-in with the session still open and nothing in Library.
- [ ] Reload mid-check-in and confirm a clean recovery (no stuck overlay).

### Topics
- [ ] Add a topic with every field empty → three inline errors; past exam date → past-date error; future exam date saves.
- [ ] Edit name/subject/exam date/difficulty/confidence and confirm Today/Plan/Topic cards update.
- [ ] Archive a topic → it disappears from active and appears under the archive toggle (`aria-expanded` should flip); Restore brings it back.
- [ ] Filter by subject chips; empty subject shows its own message.
- [ ] Delete a topic → confirm dialog; Cancel keeps it, OK removes its sessions and check-ins.

### Settings, backup, reset
- [ ] Open Settings from sidebar gear and mobile header gear; Escape and backdrop/X close it; focus returns to the opener.
- [ ] Change name and daily minutes, Save, reload → values persist; Today/Plan block sizes reflect the new minutes.
- [ ] Turn off all seven study days → `Pick at least one study day` and Save disabled; re-enable one and save.
- [ ] Change energy mode (Light / Medium / Deep) and confirm blocks and Today sessions replan; reload preserves the choice and the current view.
- [ ] **Export backup** downloads `revisit-backup-YYYY-MM-DD.json`; **Export calendar** in Plan downloads `revisit-plan.ics`. Open the `.ics` in a calendar app and confirm events land on the scheduled dates/times without timezone shifts.
- [ ] Import a malformed file → inline error, no confirmation prompt. Import a good backup, decline → nothing changes; accept → plan/settings replaced and view returns to Today.
- [ ] **Reset everything** → declined keeps data; accepted returns to Welcome and removes Revisit keys from `localStorage` (Application tab).
- [ ] **Load sample plan** declined/accepted behaves the same way and samples the 5-topic plan.

### Library and navigation
- [ ] Sidebar Today/Plan/Topics/Library switch views, show the active marker, and scroll to top; the brand returns to Today.
- [ ] Library summary counts and focus minutes match the completed sessions; topic/subject/recall filters combine and **Clear filters** resets them.
- [ ] Empty Library shows the empty state when nothing is completed.

### Responsive and accessibility
- [ ] At 1440, 1280, 1024, 768, 390 and 360 px widths: no horizontal scrollbar on Welcome, Today, Plan, Topics, Library or any open modal; sidebar swaps to the mobile top bar + bottom navigation at ≤1024 px; bottom nav does not cover content or the safe-area inset.
- [ ] Long topic names, long subjects and many sessions wrap without overflow; check-in rating choices and topic difficulty/confidence controls stack cleanly on 360 px.
- [ ] Full keyboard pass: skip link, nav, view controls, modals (focus trap, Escape, return focus), sliders/radios with arrow keys.
- [ ] Screen reader pass on the check-in dialog, rating group ("Rate your recall"), modals and toasts (`role="status"`).
- [ ] With `prefers-reduced-motion: reduce`, animations are suppressed and nothing becomes unreadable.
- [ ] Zoom to 200% / browser font scaling keeps controls usable.
- [ ] Works offline after first load (no network calls required).
