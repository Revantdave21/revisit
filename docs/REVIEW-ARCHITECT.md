# Independent architecture and code review — Revisit

**Reviewer:** Architect
**Review date:** 26 December 2026
**Target:** working tree at `C:\Users\REVANT\revisit` (no commits)
**Scope:** `src/App.tsx`, `src/types.ts`, `src/lib/*`, `src/components/*`, `src/test/*`, `src/styles.css`, `index.html`, `package.json`, `vite.config.ts`, `tsconfig*.json`, `.github/workflows/*`, and the project documentation.
**Status of this report:** current as of the snapshot described below. Several findings raised during this review were fixed by teammates while the review was still running; they are listed as **fixed** with regression-test references and are not described as open defects.

## Snapshot and verification

This report describes the tree as read on 26 December 2026 around 08:15 local time. The last source edits before this report were `src/test/app.test.tsx` (08:09), `src/lib/engine.test.ts` (07:55), `src/lib/engine.ts` (07:50), `src/components/PlanView.tsx` (07:47) and `src/App.tsx` (07:46). Documentation files (`README.md`, `docs/CV.md`, `docs/REVIEW.md`, `docs/QA.md`) were still being edited by other teammates at 08:16, so statements about those files below are a snapshot and may already be stale.

| Check | Command | Result on this tree |
| --- | --- | --- |
| Unit + integration tests | `npx vitest run` | **Pass** — 6 files, **205 tests**, 0 failed: `dates.test.ts` 41, `engine.test.ts` 99, `ics.test.ts` 17, `sampleData.test.ts` 12, `storage.test.ts` 19, `app.test.tsx` 17 |
| Production build | `npm run build` (`tsc -b && vite build`) | **Pass** — 2261 modules; `dist/assets/index-BuFxYElk.js` 331.32 kB (gzip 98.64 kB), `dist/assets/index-Br_naity.css` 82.81 kB (gzip 16.22 kB), plus 12 self-hosted `.woff2` font files |
| Static network scan | search `src/` for `fetch(`, `XMLHttpRequest`, `sendBeacon`, `WebSocket`, `serviceWorker`, `indexedDB` | No application network calls; the only persistence is `localStorage` (`revisit:v1` and `revisit:ui`) |
| Targeted reproductions | temporary Node scripts bundling `engine.ts`, `validation.ts`, `sampleData.ts` with esbuild, plus source tracing for `App.tsx` | Confirmed each finding below; scripts were not committed |

Not performed by this reviewer: a real-browser click-through (covered separately in `docs/QA.md`), automated accessibility scanning, mobile-device testing, and multi-tab / storage-quota testing. Findings that depend on browser behaviour are identified as reasoned from source rather than executed.

**How IDs are used.** `A-1`–`A-11` are this review's own IDs. They are unrelated to the numbering in `docs/REVIEW.md`; `A-1`–`A-3` and `A-5` overlap with that review, while the others do not.

## Summary of findings

| ID | Severity when found | Subject | Current status |
| --- | --- | --- | --- |
| A-1 | High | Duplicate session IDs after a missed past session | **Fixed** — deterministic ID allocator; regression tests added |
| A-2 | Medium | Stored plan not rolled forward on a new day | **Fixed** — auto-rollover effect on `[today, energy]`; mount test added |
| A-3 | Medium | Sessions placed at or after midnight | **Fixed** — midnight guard with spill to later days; regression tests added |
| A-4 | Medium → Low | Preserved sittings not counted for capacity/slots (original fixed); shorter-duration switch can still overlap a longer preserved sitting | **Original fixed; residual case open (Low)** |
| A-5 | Medium | Plan view rendered 14 dates while the generator plans 15 | **Fixed** — view renders `DEFAULT_HORIZON_DAYS + 1` dates |
| A-6 | Low | Engine trusts `startTime`/`dailyMinutes` inputs (`09:99`, `25:99`, `NaN`) | Open |
| A-7 | Low | Sample history writes local wall-clock time with a literal `Z` suffix | Open |
| A-8 | Low | Repair toast claims a repair was added when the engine skipped it | Open |
| A-9 | Low | Backup validation accepts fractional, malformed and unbounded values | Open |
| A-10 | Suggestion | Selector parameters and `Session.started?` are dead API; stale `pass` comment | Open |
| A-11 | Low | Importing an old backup does not roll it forward until the next day change or reload | Open |

No open High or Medium defects remain on this snapshot. The core scheduling invariants (unique IDs, one block per topic per day, capacity, exam cut-off, horizon, no post-midnight placement, preservation of completed/past records) hold for inputs produced by the app's own UI and validators.

**Severity scale used here.** High = corrupted persisted data or invalid schedules in ordinary use. Medium = user-visible scheduling defect in a core flow. Low = edge-case input, misleading feedback, or minor data-quality issue that is recoverable. Suggestion = maintainability or API clarity.

---

## Open findings

### A-4 (residual, Low) — Preserved sitting can overlap a shorter regenerated sitting after an energy switch

**Where:** `src/lib/engine.ts:211-218` (preserved sessions counted per date), `:271-274` (`remainingCapacity = capacity - preservedOnDay`), `:290-296` (`startMinute = dayStartMinute + (preservedOnDay + placedToday) * (duration + SESSION_GAP_MINUTES)`).

**What was fixed.** The original defect was that preserved (completed or past) sittings neither consumed daily capacity nor occupied slots, so a regenerated sitting could start at 09:00 beside a completed 09:00 sitting and the day could exceed its block count. The engine now counts preserved sittings per date, removes their topics from that day's eligibility, subtracts them from capacity, and offsets regenerated starts by `preservedOnDay`. Regression coverage is in `src/lib/engine.test.ts:1421-1572`.

**What remains.** The offset uses the *new* energy level's duration, not the end time of the preserved sittings. A preserved 35-minute block therefore advances the cursor by only `15 + 5 = 20` minutes when the user switches to Light.

Reproduction (executed against the current engine):

1. Today is 2026-03-02, energy `deep`, daily budget 50 min, topics A, B, C (all medium difficulty/confidence, exam 2026-03-20). The plan gives A 09:00–09:35 (`ses_a_learn_1`) and B 09:40–10:15 (`ses_b_learn_1`).
2. Complete A (35 minutes) and switch energy to `light` (15-minute blocks, 2 blocks/day).
3. Replan the same day. A is preserved at start 540, duration 35 (09:00–09:35). B is regenerated at `540 + (1 + 0) * (15 + 5) = 560`, duration 15 (09:20–09:35).

The two sittings overlap from 09:20 to 09:35. Capacity is respected (two sittings for a two-block day) and no data is lost; this only happens on the day an energy drop follows a completed longer sitting, and the plan is clean from the next day onward.

**Suggested fix:** compute each date's occupied cursor from the preserved sittings themselves, for example `dayCursor[date] = max(dayStartMinute, ...preserved.map(s => s.startMinute + s.duration + SESSION_GAP_MINUTES))`, and use `Math.max(dayStartMinute + (preservedOnDay + placedToday) * (duration + 5), dayCursor[date] + placedToday * (duration + 5))` for the start. Add a test that completes a Deep sitting, switches to Light on the same day, and asserts no positive interval intersection between any two sessions on that date.

### A-6 (Low) — The public engine API does not validate time/duration inputs

**Where:** `src/lib/dates.ts:162-167` (`timeStringToMinutes`), `src/lib/engine.ts:40-47` (`getBlockCount`), `:220-222` (duration, capacity, day start).

`timeStringToMinutes` accepts `/^(\d{1,2}):(\d{2})$/` and returns `hours * 60 + minutes` with no hour or minute range check; a non-match silently becomes `0`. `getBlockCount` propagates `NaN` from a non-finite budget.

Reproduction (executed):

- `getBlockCount(NaN, 'medium')` returns `NaN`; the planner then places no sessions and gives no error.
- `settings.startTime = '09:99'` yields day start `639` (10:39) instead of being rejected.
- `settings.startTime = '25:99'` yields day start `1599`; with medium blocks every slot fails the midnight guard, so the plan is empty.

The app's own UI cannot currently produce these values: `SettingsModal` sanitizes the slider and time field (`src/components/SettingsModal.tsx:85-98`) and backup import rejects bad times via `TIME_PATTERN` (`src/lib/validation.ts:15,364-369`). This is therefore a contract weakness for direct library callers and future input surfaces, not a live UI bug.

**Suggested fix:** make `timeStringToMinutes` reject out-of-range hours/minutes (return `null` or throw, or add a validating sibling used by the engine), validate `Number.isFinite(dailyMinutes)` in `getBlockCount`, and return a clear error or safe fallback from `generateSchedule`. Add unit tests for `'24:00'`, `'09:60'`, `'09:99'`, `'25:99'`, `''`, `'noon'` and `NaN`/`Infinity` budgets.

### A-7 (Low) — Sample `completedAt` timestamps label local time as UTC

**Where:** `src/lib/sampleData.ts:17-35` (`completedAtFor`), used by `toCompletedSession` at `:37-51`.

`completedAtFor` builds the completion time from local calendar parts with `new Date(year, month - 1, day, hours, minutes)` and then appends a literal `Z` to the local getters' output instead of converting to UTC.

Reproduction (executed with `TZ=Asia/Kolkata`): a sample sitting ending 10:15 local on 2026-03-02 is written as `2026-03-02T10:15:00.000Z`, which is 15:45 local — 5 hours 30 minutes off the real instant. For negative UTC offsets the date prefix can also be wrong (for example 23:30 local written with `Z` becomes the next day in UTC). The app currently displays only the session `date`, so users do not see a wrong time, but exported backups and any future "completed at" display or sorting would carry incorrect instants. The sample-data tests run in the machine's timezone and do not detect this.

**Suggested fix:** either call `start.toISOString()` (producing the true UTC instant), or keep local wall time but make the comment and tests explicit that sample timestamps are synthetic. `toISOString()` is the least surprising for a field documented as "ISO timestamp". Add a test that sets `process.env.TZ` or constructs the expected value with the same local-to-UTC conversion.

### A-8 (Low) — Repair toast asserts a repair that the engine skipped

**Where:** `src/App.tsx:314-320`; skip condition in `src/lib/engine.ts:190-194`.

After a `shaky` or `again` check-in the app computes `repairDate = today + (1 or 2)` and branches on `repairDate > topic.examDate` to produce either `"Repair revisit added for … if before your exam."` or `"Repair revisit added for …"`. It never checks whether the engine actually scheduled a repair.

Reproduction (executed): today 2026-03-09, topic X with exam 2026-03-10, shaky check-in. `repairDate` is 2026-03-11, `earliest > examDate`, so `generateSchedule` emits no repair candidate (`engine.ts:194`); the returned sessions contain only the completed learn and the regular revisit. The toast still says `"Added for Tue 10 Mar if before your exam."` (`formatShortDate` treats a date within a week as a weekday name), which is misleading when the exam is tomorrow and the repair cannot exist. The `"if before your exam"` hedge is also awkward when the date is known to be after the exam.

**Suggested fix:** create the check-in id in a local variable, replan, then test `next.sessions.some(s => s.repairFor === checkInId)`. Show `"Repair revisit added for <date>."` only when true; otherwise show a specific message such as `"Logged. Your exam is <exam date>, so no repair was scheduled before it."` (also covers horizon skips). Add integration tests for both branches.

### A-9 (Low) — Backup validation accepts fractional, malformed and unbounded fields

**Where:** `src/lib/validation.ts:205-213` (`startMinute`, `duration` are finite but not integers), `:145-148` (`createdAt` is any non-empty string), `:230` (`completedAt` optional string, no timestamp check), `:237-243` (`actualMinutes` any positive finite number), `:296-314` (check-in `topicId` not checked against topics; `minutes` any finite number ≥ 0, no upper bound), `:424-433` (unknown top-level fields silently dropped).

Reproduction (executed): a `version: 1` backup with `startMinute: 540.5`, `duration: 25.5`, `createdAt: "not-a-date"`, `completedAt: "not-a-timestamp"`, `actualMinutes: 9999`, a check-in with `minutes: 99999`, a check-in pointing at a non-existent topic id and dated 2030-01-01, and an extra top-level key was accepted by `parseAppState`. The extra key was stripped, which is benign, but the other values were retained.

Consequences are contained: the UI rounds times, shows fractional durations, counts 9,999 minutes in statistics, and keeps orphan check-ins forever; nothing crashes. It still means a hand-edited or third-party backup can inject nonsensical history that the app calls valid. The normal app flow cannot produce these values (check-in minutes are clamped to 1–180 in `CheckInModal.tsx:94-101,165`).

**Suggested fix:** validate `Number.isInteger` for `startMinute`, `duration`, `actualMinutes` and check-in `minutes`; enforce realistic upper bounds (for example `duration`/`actualMinutes` 1–240, check-in minutes 1–600); parse `createdAt`/`completedAt` with `Date.parse` (or `z.string().datetime()`-equivalent); after collecting topic ids, reject session/check-in `topicId`s not present in `topics`; decide explicitly whether unknown keys are ignored (document it) or rejected. Add one validation test per rule.

### A-11 (Low) — An imported old backup is not rolled forward on import

**Where:** `src/App.tsx:340-348` (`handleImport` sets the imported state verbatim), rollover effect at `:108-116` with dependencies `[today, energy]`.

The auto-rollover effect only runs when `today` or `energy` changes, or on mount. Importing is only reachable while a plan already exists (Settings is opened from the Shell), so `today` and `energy` are unchanged and the effect does not re-run after `setState(imported)`. A backup exported on an earlier day therefore loads with its stale schedule: incomplete sessions dated in the past stay in `state.sessions` and are hidden by `TodayView`/`PlanView`/`buildIcs` date filters, and no new sittings are generated until the next reload, day change, or energy/topic edit. The toast says `"Backup imported — your plan is restored."` without qualification.

This is statically evident from the effect dependencies; no script was needed. It does not corrupt data, and the next reload repairs the plan.

**Suggested fix:** in `handleImport`, run `const next = replan(imported, energy, today)` before `setState` and `saveState`, mirroring `handleSettingsSave`/`handleLoadSample`; add `energy`, `today` to the callback dependencies. Add an integration test that imports a backup generated yesterday and asserts fresh sessions dated today appear immediately.

### A-10 (Suggestion) — Dead selector parameters and `Session.started?`; stale `pass` comment

**Where:** `src/lib/engine.ts:338` (`getStudyStats(sessions, _today?)`), `:379-383` (`getSubjectProgress(topics, sessions, _checkIns)`), `src/types.ts:39-40` (`started?: boolean`), `src/lib/validation.ts:246,264`, `src/types.ts:30` (comment).

- `getStudyStats` ignores `_today`, so `getStudyStats(sessions, '2020-01-01')` and `getStudyStats(sessions, '2030-01-01')` return identical results (executed). `TodayView` and `LibraryView` pass `today` as if stats were scoped; they are all-time stats, which may be intended but is not evident from the call site.
- `getSubjectProgress` ignores `_checkIns`; the function counts sessions only.
- `started` is typed, validated and accepted in a few tests, but nothing in the app or engine ever writes or reads it. The stated intent ("True once the learner opens the recall timer") is not implemented: opening the timer does not mark the session, and closing the modal with "Not now" leaves no trace. The `CheckInModal` timer state is entirely local.
- `types.ts:30` says `1 = first learn, 1..3 = revisit pass, 0 = repair`; the engine actually emits learn pass 1 (`engine.ts:172-180`), revisit passes 2–4 (`:156-160`) and repair pass 0 (`:195-204`).

**Suggested fix:** remove `_today`, `_checkIns` and `started`, or implement the behaviour implied by their names and document it in tests. Correct the `pass` comment to `1 = first learn, 2..4 = revisit passes, 0 = repair visit`. This is API hygiene, not a user-facing defect.

---

## Resolved during this review

These items were open when this review began and were fixed in the current tree. They are kept here with their reproductions so the review record shows what was wrong and how it was closed. The line references are to the fixed source.

### A-1 (was High) — Duplicate session IDs after a missed past session — FIXED

**Original defect:** `generateSchedule` preserved past incomplete sessions but derived planned IDs solely from topic and pass, so a missed `ses_<topic>_learn_1` from yesterday was kept while a fresh `ses_<topic>_learn_1` was emitted for today. The same could happen for revisit and repair candidates whose canonical id collided with preserved history.

**Impact:** duplicate React keys; `handleCheckInSubmit`'s `map` would update every session sharing the id; `.ics` events would share a UID and be treated as the same event by calendar clients; a backup exported from that state would be rejected by the app's own duplicate-id validation (`validation.ts:189-193`), making it unrestorable.

**Fix in current tree:** `createSessionIdAllocator` (`engine.ts:78-107`) seeds a `Set` with all preserved ids, accepts the canonical base id when free, otherwise tries `<base>_<YYYYMMDD>` (today's stamp), then `_2`, `_3`, … deterministically. Preserved records are never rewritten. All three candidate sources allocate through it (`:162`, `:174`, `:196`). Preserved sessions carrying `repairFor` also block duplicate repair scheduling (`:129-132`).

**Verification (executed):** a missed past learn and a fresh today learn now get `ses_t1_learn_1` and `ses_t1_learn_1_20260302`; ids are 2/2 unique, a second replan with the same inputs is byte-for-byte stable, and the resulting state validates. Applying the rollover path five times on one day leaves five sessions with five distinct ids.

**Regression tests:** `src/lib/engine.test.ts:1869-2074` ("generateSchedule — unique session ids"), including `:1918` for the `_2`/`_3` fallback and `:2069` for same-input determinism. Also covered indirectly by the mount rollover integration test at `src/test/app.test.tsx:973-998`.

### A-2 (was Medium) — Saved plan went stale on a new day — FIXED

**Original defect:** a plan was only regenerated after a user edit (topic, energy, settings, check-in). If the app was closed on 2 March and reopened on 10 March, completed and past sessions were still filtered into preservation by the engine, but the engine was never called. `TodayView` showed no actionable sessions and `PlanView` filtered out everything before today, while the stale records stayed in storage.

**Fix in current tree:** the effect at `App.tsx:103-116` runs on mount and whenever `today` or `energy` changes. It replans every non-null state and returns the previous object when the serialized sessions are identical, so a same-day reload does not rewrite state needlessly. Because past incomplete sessions are preserved and their sites regenerated from today, the missed sitting stays in history and fresh sittings appear today. `today` comes from `todayId(now)` and `now` advances every 60 seconds (`App.tsx:95-101`), so a tab left open across midnight also rolls over. The horizon extends with today.

**Verification (executed):** plan generated on 2026-03-02 has learn 03-02 (completed) and revisits 03-05, 03-09, 03-16. Replanning on 03-10 keeps the completed learn and past revisits untouched, keeps the future 03-16 sitting, adds fresh sits for 03-10 and 03-11 with distinct stamped ids, and moves the horizon end from 03-16 to 03-24.

**Regression test:** `src/test/app.test.tsx:973-998` seeds a plan generated yesterday, mounts `<App />`, and asserts the missed sitting is preserved, fresh sittings exist today with distinct ids, no old sitting was rewritten, and a "Start recall" button is rendered. Residual A-11 (import path) remains.

### A-3 (was Medium) — Block start minutes could exceed 23:59 — FIXED

**Original defect:** with a late `startTime` or a day full of preserved sittings, placement computed `startMinute` without checking whether the block would end by midnight. Five 35-minute blocks starting at 23:00 produced starts at 23:00, 23:40, 00:20, 01:00 and 01:40; `formatTime` wrapped those into the next calendar day while the session's `date` stayed unchanged, silently misplacing work.

**Fix in current tree:** the placement loop at `engine.ts:285-296` sets `dayFull = true` and breaks when `startMinute + duration > MINUTES_PER_DAY` (1440). A block ending exactly at 24:00 is allowed; unplaced candidates remain in `remaining` and spill to later days (`:325-327`).

**Verification (executed):** five topics, 23:00 start, Deep energy, all days allowed: one 1380–1415 sitting per day for 2–6 March, no start beyond 1380, all ends ≤ 1440. With a 23:50 start and 35-minute blocks, zero sittings are placed (all spill beyond the horizon).

**Regression tests:** `src/lib/engine.test.ts:2075-2224` ("generateSchedule — midnight-safe block placement"), including the zero-placement case at `:2199`.

### A-4 (original defect, was Medium) — Preserved sittings did not consume capacity or slots — FIXED

**Original defect:** preserved sessions were appended to the output but not considered by the day loop, so a completed sitting and a regenerated sitting could occupy the same 09:00 slot, and a day with preserved sittings could still receive the full daily block count.

**Fix in current tree:** `usedTopicsByDate` and `preservedCountByDate` are precomputed from preserved sessions (`engine.ts:211-218`); the day's eligibility excludes preserved topics (`:236-238`), `remainingCapacity = max(0, capacity - preservedOnDay)` (`:273-274`), and starts are offset past preserved sittings (`:290-292`). Tests at `engine.test.ts:1421-1572` assert capacity is never exceeded and regenerated sittings flow after preserved ones.

**Verification (executed):** completing A frees its topic slot; B moves from 09:00 to 09:30; completing both A and B on a 2-block day leaves no room for C; replan is idempotent. The narrower A-4 residual (longer preserved sitting + energy drop) is listed under open findings.

### A-5 (was Medium) — Plan view omitted the generator's 15th date — FIXED

**Original defect:** `generateSchedule` iterates `offset = 0..horizonDays` inclusive with `DEFAULT_HORIZON_DAYS = 14` — 15 calendar dates, today through today + 14 (`engine.ts:25,117,227`). `PlanView` rendered only `today + 0..13`, so any sitting on today + 14 was computed, persisted and exported to `.ics` but invisible in the plan. The mount rollover test finishes on a sitting dated today + 14, which made the mismatch concrete.

**Fix in current tree:** `PlanView` builds `Array.from({ length: DEFAULT_HORIZON_DAYS + 1 }, …)` (`PlanView.tsx:85-90`), includes all 15 dates in totals (`:116-123`), and labels the page "Two-week outlook" / "Your next two weeks" (`:127-130`). The empty-plan copy also says "two weeks" (`:150`).

**Verification (executed):** a single all-days topic with a 90-minute budget produces a fourth revisit on today + 14, and the Plan view's `dayIds` now includes that date (`dayIds.length === 15`). **Documentation note:** "two-week outlook" is a friendly label for 15 inclusive calendar dates; the README explains the inclusive horizon at `README.md:86`.

---

## Open product question (not a defect)

**Revisit-gap direction versus priority order.** `getRevisitGaps(difficulty, confidence)` (`engine.ts:54-57`) gives a topic with low confidence relative to difficulty a *longer* first gap:

```text
base = clamp(round(1 + (difficulty - confidence) * 0.6), 1, 4)
gaps = [base, round(base * 2.2), round(base * 4.5)]
```

For difficulty 5 / confidence 1, `base = 3` → gaps `[3, 7, 14]`; for difficulty 5 / confidence 5, `base = 1` → gaps `[1, 2, 5]`. Meanwhile `priorityScore = difficulty * (6 - confidence)` (`engine.ts:74-76`) ranks the low-confidence topic earlier within any day it is eligible, and tiers put repairs before overdue revisits before normal revisits before first learns (`:242-248`). The three rules are internally consistent and tested, and the README and code comments describe them, but the pedagogy is debatable: a struggling learner might expect the *shorter* first gap, not a longer one, while the priority score pushes the same topic to the front of the day once it becomes due. This is a product decision to confirm or document more prominently (as `docs/REVIEW.md` finding 5 also notes); it is not a bug, and tests assert the current formula.

---

## Items checked and found sound

- **Determinism and purity of the scheduler.** `generateSchedule` reads no clock and calls no random generator; identical inputs return identical sessions in date/start/id order (`engine.ts:109-116,330-334`). This is what makes the rollover effect's JSON equality short-circuit and the unit tests practical.
- **Tiering, priority and interleaving.** Eligibility is `earliest <= day <= examDate` with one session per topic per day; candidates are tiered repair → overdue revisit → normal revisit → first learn, then ordered by priority `difficulty * (6 - confidence)`, topic name, topic id, pass and candidate id (`engine.ts:236-260`). Subjects are processed in alphabetical round-robin passes (`:262-269,281-323`), so a large subject cannot monopolise a day. Subject names are compared with `localeCompare`, so ordering is locale-sensitive in principle; for ASCII subject names in tests and the sample it is stable.
- **Study days, capacities and energy.** `capacity = clamp(round(dailyMinutes * factor / duration), 1, 8)` with Light 15 min × 0.7, Medium 25 min × 1.0, Deep 35 min × 1.3; a 5-minute gap separates blocks (`engine.ts:14-26,40-47,290-292`). An empty `studyDays` list is treated as all days allowed in the engine (`:230-231`), while the UI and validator refuse zero study days, so the engine default is defensive rather than reachable.
- **Recall transition.** `handleCheckInSubmit` (`App.tsx:264-323`) updates confidence by +1 / −1 / −2 clamped to 1–5, appends a check-in only for `shaky`/`again`, marks the session completed with ISO timestamp and actual minutes, replans, and closes the modal. `nailed` adds no check-in, so no repair is generated. Repair delay is +1 day for `again`, +2 days for `shaky`, clamped to today if the due date has passed and skipped if it falls after the exam or horizon (`engine.ts:185-205`). `CheckInModal` enforces a 1–180 minute input and sends the trimmed value.
- **Unique IDs and preservation.** Preserved records are never rewritten; repair check-ins already represented by a preserved repair session are not scheduled twice (`engine.ts:129-132,185-205`). Topic deletion cascades to sessions and check-ins (`App.tsx:239-255`), and archiving removes a topic from active candidates without deleting history.
- **State persistence boundary.** `loadState` never throws and returns `null` for missing, empty, invalid or schema-mismatched data, which sends the app to the Welcome screen (`storage.ts:17-32, App.tsx:85-86,383-392`). Invalid saved state is ignored rather than partially merged. Writes are guarded against quota/private-mode failures, though silently (noted alongside A-9; also `docs/REVIEW.md` finding 4). UI preferences are stored separately under `revisit:ui` and sanitised on read (`App.tsx:23-59`). Reset clears both keys and resets local UI state (`App.tsx:360-372`).
- **Backup import flow.** Settings reads the chosen file as text, validates via `parseAppStateJson`, and asks for confirmation before replacing state; invalid files show an inline error naming the first issue and leave the current plan untouched (`SettingsModal.tsx:146-165`, `storage.ts:61-70`). The backup download uses a Blob + temporary object URL and revokes it (`ui.tsx:174-185`). The rollover gap on import is A-11.
- **ICS export.** `buildIcs` escapes TEXT for backslash, semicolon, comma and newlines, folds lines to at most 75 UTF-8 octets by code point with continuation lines starting with a space, emits CRLF including a trailing CRLF, filters to incomplete valid sessions on/after today with a known topic, sorts stably by date then start, uses floating local `DTSTART`/`DTEND` so events land at the planned wall-clock time, UTC `DTSTAMP` from the injectable `now`, and stable UIDs `${session.id}@revisit.local` so re-import updates rather than duplicates events (`ics.ts:5-6,13-49,51-77,99-151`). Calendar name comes from `settings.examLabel` (`:129`). Tests cover escaping, folding, Unicode, midnight rollover, floating times, deterministic DTSTAMP and equal-slot ordering (`src/lib/ics.test.ts`, 17 tests). No `VALARM` or `METHOD:REQUEST` is emitted; that is a reasonable scope limit for a downloadable plan.
- **Accessibility implementation.** Skip link and single `<main id="main-content">` in the Shell, labelled `<aside>` and `<nav>`s, `aria-current="page"` on the active item, visible active styles; The Welcome screen uses its own `<main>` with a labelled hero and decorative visuals marked `aria-hidden` (`Welcome.tsx:46-79`). The shared `Modal` (`ui.tsx:349-432`) renders in a portal with `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, initial focus to `[data-autofocus]` or first focusable, Escape and backdrop close, Tab/Shift+Tab cycling inside the panel, body scroll lock, and focus restoration to the opener. Form errors in `TopicModal` use `aria-invalid` plus `role="alert"` messages; the check-in modal announces timer state through a visually hidden `role="status"` region and marks the recall choices as a labelled pressed-button group (`CheckInModal.tsx:239,304-306,345+`). Energy toggles, library recall filters and topic subject filters are labelled groups with `aria-pressed`. The toast is a polite live region with a labelled dismiss button (`ui.tsx:452-483`). Reduced-motion users get animations and transitions disabled at `styles.css:1224`. I did not run an automated accessibility audit or full keyboard walkthrough; the Tester's QA report covers basic browser operation.
- **Responsive structure.** Sidebar navigation is replaced at ≤1024 px by a sticky mobile top bar and a bottom nav with safe-area padding on `.app-content` at ≤760 px; further breakpoints at 1240, 760, 620, 900 and 400 px tune the Today rail, grid layouts, dialogs and type scale (`styles.css:980-1234`). Tables/cards simplify to single-column layouts; no horizontal scroll containers are required by the main views.
- **Testing discipline.** 205 tests pass in ~10 seconds, including 99 scheduler tests, 19 storage/validation tests and 17 full-app tests. Failing fixes were accompanied by regression tests rather than weakened assertions; the old test that codified the duplicate-ID collision was replaced deliberately with uniqueness tests (see `docs/REVIEW.md` lines 73-102 for the pre-fix record). Integration tests use the real `App`, real `generateSchedule` and real validators with jsdom only substituting missing browser APIs (`src/test/setup.ts`).
- **Build and CI configuration.** `tsc -b` runs before Vite in `npm run build`; TypeScript project references cover both source and test/Vite config; Vite uses `base: './'` so the static bundle works under a GitHub Pages project path; fonts are bundled via Fontsource rather than fetched from a CDN; CI and Pages workflows pin Node 22 and run `npm ci`, `npm test`, `npm run build`; the deploy workflow has least-privilege permissions, a `pages` concurrency group and builds before deploying `./dist`.
- **Privacy and security posture.** No backend, accounts, analytics, remote fonts, AI calls or network APIs are present in `src/`. User content is rendered through React text nodes (no `dangerouslySetInnerHTML` in application code). Backup files are parsed with `JSON.parse` and validated into freshly built objects. The main residual content-injection surface is `.ics` text: it is escaped and folded per RFC 5545, and UIDs strip CR/LF (`ics.ts:137`), so calendar apps receive well-formed text. Because everything is local-only, browser storage is the trust boundary: anyone with access to the same browser profile or an exported backup file can read or alter the plan (see `docs/ARCHITECTURE.md` "Privacy and security").
- **Docs cross-check.** README feature/scheduler/quick-start/test sections match source after the recent fixes; `docs/QA.md` records 6 files / 205 tests and a successful browser smoke check; `docs/REVIEW.md` records three fixed findings and four open notes. The independent `docs/ARCHITECTURE.md` companion has been updated against the same snapshot.

## Documentation accuracy and process notes

- **Counts are now consistent in the main onboarding docs.** `README.md:166-169` says 205 tests across 6 files (188 domain/data + 17 integration) and `docs/QA.md` matches; `docs/CV.md` was updated to "200+" and "17 full-app" wording during this review. Earlier drafts (README's 204/16, REVIEW's 172-test snapshot, CV's "170+") are superseded; the QA report explains the progression from 16 integration tests to 17 when the mount-rollover test was added at 08:09.
- **`docs/CV.md` narrative (updated after this note).** An earlier draft paragraph said the author "documented a real edge case (… duplicate a regenerated session ID) and a horizon mismatch … rather than hiding them" without stating that both were fixed. It has since been rewritten at `docs/CV.md:46-53` to say the review found real defects, that they were fixed with regression tests (deterministic ID allocator, shared horizon constant, roll-forward), and that remaining low-severity suggestions are documented in `docs/REVIEW-ARCHITECT.md`. This was a portfolio-narrative issue, not a code defect.
- **Test-count notes in `docs/REVIEW.md`.** That document now carries a note at line 72 explaining its intermediate 204/16 baseline and says README/CV were updated; no conflict remains with this review's 205-test baseline. This report's baseline comes from running the suite after the 17th integration test was added.
- **Concurrent edits.** Teammates were still updating `README.md`, `docs/REVIEW.md`, `docs/CV.md` and `docs/QA.md` during this review. Only source files and test files determine the findings above; a later documentation edit may make the snapshot statements about those files obsolete without invalidating any code finding.

## Test coverage gaps and suggested additions

These are not defects, but the places where the current 205 tests would not catch a regression:

1. **Same-day energy drop after a longer preserved sitting** (A-4 residual) — add a scheduler test asserting pairwise non-overlap for all sessions on a date across every energy switch after partial completion.
2. **Invalid direct engine inputs** (A-6) — tests for malformed `startTime` strings and non-finite `dailyMinutes` currently do not exist; the time helper tests only cover valid strings and a couple of non-matches mapping to 0 (`src/lib/dates.test.ts:285-320`).
3. **Timezone-sensitive sample history** (A-7) — sample tests do not assert the actual UTC instant or run under a non-UTC `TZ` in CI.
4. **Skipped-repair toast** (A-8) and **stale-backup import rollover** (A-11) — no integration tests exercise these branches; `app.test.tsx` covers shaky/again repairs that do succeed and valid backup import with a current-state fixture.
5. **Backup validation edge cases** (A-9) — add fractional, non-timestamp, unbounded, orphan-reference and unknown-key fixtures to `storage.test.ts`.
6. **Midnight crossing while the tab stays open** — A-2 is tested on mount; the 60-second timer path that flips `today` while the tab remains open is only reasoned from source. A fake-timer test at 23:59:30 would cover it.
7. **Cross-layer horizon agreement** — A-5 survived because the engine horizon, `.ics` export and Plan view each had separate tests. A single integration assertion that every future session within `today + 14` is shown in the Plan view (or exported) would catch view/engine drift.
8. **Accessibility and browser coverage** — no automated axe/keyboard-trap tests, no Playwright/Cypress E2E in CI, and no coverage threshold configured. The Tester's browser smoke check is manual and documented in `docs/QA.md`.
9. **Import replan vs. preserving "completed" invariants** — if A-11 is fixed with `replan`, add a regression test that a backup containing an incomplete session dated in the future beyond the horizon is handled as intended (currently the engine preserves all sessions dated before today and regenerates future ones).

## Closing assessment

The architecture is a clean fit for the problem: a small, pure scheduling core with explicit data contracts, a single stateful composition root, and presentational views that derive everything from `AppState`. The fixes landed during this review materially improved data integrity and trust in the plan (unique IDs, midnight safety, preserved capacity, shared horizon, rollover). The remaining open items are low-severity edge cases and API hygiene; none blocks using the app for its intended single-user, single-browser workflow. The highest-value follow-ups are A-4's residual overlap (a small cursor fix), A-8's misleading repair message, and adding the cross-layer tests listed above so the shared horizon and rollover rules stay locked together.
