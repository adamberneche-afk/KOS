# Technical Design: Resilience, Polish and Discovery

> **Filed 2026-12-05** from the 11-24 drafts (written outside the repo). The items (O1, R, S, P, H, U and X) are scheduled in [`SPRINTS_2027-01.md`](../SPRINTS_2027-01.md); where the two disagree on dates, order or decisions, the sprint file wins, and where either disagrees with the code, the code wins. Each PR re-verifies its references first. Each PR re-verified its references first.

> **Status (2026-12-20): mostly built.** O1, R2, S2, S3, H1, H2, U4, P1 and part of P3 in early December (#643, #648, #649, #651, #655, #657–#661); U1, U2 and U5 (8.8); X1–X4 (7.7); S4 (8.9); R1 started (6.5). Left: R4, the live contract suite (6.6, the operator's run, queue row `contract-suite-run`; `tools/contract-suite/` is not built), R3, and U3 and P2, which the sprint file defers. Each row of the sprint file says what was built and where.


Design for the items in *Sprint Plan: Resilience, Polish and Discovery* (Dec 14, 2026 – Jan 8, 2027). Drafted 2026-11-24. File and line references come from the session's audits and from reading the code this afternoon; each PR re-verifies its own references first. Two points were corrected while drafting and are reflected here: the 11-11 dead-signal incident is already fixed (R2 is now a small residual item), and `clasp run` cannot be used in this repo (R4 runs from the Apps Script editor). No student data appears here, and no check below logs any.

## Principles (carried from Sprint 1)

- **Unusable means named.** Counts, tab names and row numbers only.
- **Measure before building.** An item marked *measure first* closes with its measurement if the problem is not there.
- **Characterization before refactor.** A refactor starts by capturing the current output as a test; the refactor lands only if that test still passes.
- **Listed files may not grow.** `00_SharedConfig.js` (about 2,925 lines) is over its budget. New code goes in `shared/` or a new numbered file, and moving code out of 00 is welcome.

## O1 — Calendar reconciliation (operator-led, this week)

For each school day from Nov 30 to the end of term, set three columns side by side: what the primer says (bell schedule, early release, no school, announcements), what the Ledger's `NoSchoolDays` tab and `_CONFIG` (`SCHEDULE_DAYS`, `SCHOOL_DAYS_OFF`, `EARLY_RELEASE_DAYS`) say, and whether they match. The code's defaults treat a date as a school day unless the sheet says otherwise (the sandbox calendar returned "school day" for Nov 25–27), so a missing break row is the failure to look for. Output is a table in the handoff; any mismatch is corrected in the sheet and the date re-checked.

## R1 — Second-operator runbook

**Inventory by code, not memory.** The repo has 45 `ScriptApp.newTrigger` call sites (19 of them in `kos-personal/1_Config_And_Deploy.gs`). A small tool, `tools/runbook-triggers/`, lists each trigger's project, handler function and schedule. That table is the runbook's backbone, and a check in the style of `doc-currency` fails when the runbook's table drifts from the code.

**Contents.** For each job: when it runs, what it writes, how to tell it ran (a log line, a Script Property, an email), what breaks first if it stops, and how to restart it. Known jobs to cover first: the four nightly stages at 3:00–3:30, the 5 a.m. overnight email and retention archiving, the 10-minute CAS signal writer, the nightly lesson rollout, the family-mail sentinel, the deploy-version report triggers, and kos-personal's daily primer and weekly review.

**Boundaries.** The runbook holds no credentials, IDs, student data or personal names (decision D4: it is written for "a competent colleague with Drive access"). It points to *where* secrets live (Script Properties) without printing them. It also covers the two-week-absence drill: what happens to students and to the nightly work in each of days 1, 3, 7 and 14.

**Done when** a person who has never run KOS can, from the runbook alone, tell whether last night's jobs ran and name the first thing to check if they didn't; the trigger table matches the code.

## R2 — Signal-writer heartbeat (residual gap)

The 11-11 incident is fixed (PRs #550–#557). The remaining gap is that `overnightHealth_` (`34c_OvernightHealth.js`) checks four nightly stages through `ON_STAGES` with a 26-hour limit, and the 10-minute signal writer (`34b`) is not among them. Add the writer's last-write time to the same check with a short limit (starting at 60 minutes, a setting). Use the same pattern as the existing check, which reads the stored time and tests `isNaN` before comparing, so an unreadable value is reported rather than treated as fresh. The check cannot catch every trigger stopping at once, because the email comes from the same project; the reader's STALE marking remains the backstop. **Done when** a fixture with an old last-write produces a problem line and a fresh one does not.

## R3 — Platform-retirement memo

A short memo, not code. It lists every place KOS depends on Gemini Gems (the README gives the education retirement date as 2027-06-01) and on Apps Script running for student accounts (the district disables it, which is why the student dashboard exists). For each dependency: what breaks, how soon, and what the options are (keep and wait, replace the Gem with an API call from Apps Script, move the step off the student account). Each option gets a rough cost in days and a risk. It ends with the decision the operator must make and by when (decision D3: memo by Jan 8, decision by Feb 1). The dependency list comes from searching the code for Studio flow names and `Session.getActiveUser` use, so it can be re-run.

## R4 — Live contract suite

**Why.** The Node sandbox (`tests/harness/gas-sandbox.js`, about 1,800 lines) is a fake of Apps Script. Anything it gets wrong, every test inherits.

**Design.**

- `tools/contract-suite/ContractSuite.gs`: one file the operator pastes into a *scratch* Apps Script project (never the production Ledger). About ten functions each print one line, `probe-name | actual`.
- Probes: `Utilities.formatDate` for a date in each script time zone; `new Date()` on the Studio text timestamp ("Month D, YYYY at h:mm AM TZ"); `new Date("2026-11-19")` (date-only strings parse as UTC); Script Property value and total size limits; `LockService` wait and timeout behavior; `getDataRange` on a sheet with trailing blank rows and a sheet with one row; `Session.getActiveUser()` from the editor; `String.prototype.normalize` support (S2 depends on it); `CacheService` value size limit (S1 depends on it).
- The operator runs it from the editor and pastes the output; it is committed as `tools/contract-suite/live-results.json`.
- A Node test runs the same probes in the sandbox and compares with `live-results.json`. **Any difference fails the test** until the sandbox is fixed or the difference is explained in a comment.
- `clasp run` is not used; the deploy tool's own notes say it needs a GCP project.

**Done when** the committed results exist, the comparison test is green, and every sandbox disagreement found has a fix or a recorded reason.

## R5 — Tooling without `.git`

`tools/lib/repo.js` already centralizes this: `trackedFiles()` runs `git ls-files` and throws when git is missing or the folder is not a checkout, and "each caller decides what to do then". From an unzipped copy that produced false size-budget errors, false release-check errors, and one failing and seven skipped tests.

**Design.** Add `hasGit()` and an error class `NotAGitCheckout` to `repo.js`. Gating checks (the size-budget staleness check, the release check, the student-data scan) catch it and print one line, `SKIPPED: not a git checkout (run in a clone, or git init && git add -A)`, then exit 0, and `npm run check` ends with a count of skipped checks so a skip is never silent. Tests that need git skip with that reason. CI always has git, so a skip there is itself an error (a test asserts the check refuses to skip when `CI=true`). **Done when** running the checks from a fresh unzip prints skips with that reason and no false failures, and CI behavior is unchanged.

## S1 — Student dashboard read cost (measure first)

**Evidence.** `getStudentDashboardData` (`13_StudentDashboard.js`, around line 564) opens the ledger and calls `getDataRange().getValues()` on both the ledger and the staging tabs on every student page view. Other parts of the page (unit names, the wait strip) are cached; these two reads are not.

**Measurement (live, editor-run).** `measureStudentDashboardCost()` prints the ledger and staging row counts, milliseconds for each read, and milliseconds for the whole call, counts and times only. Run it at a typical time and again during a class period. Record the result in the PR.

**If a change is needed, the options are:**

- *A short-lived snapshot in `CacheService`.* Values are limited to 100 KB per key, so a snapshot of a large ledger needs chunking. A cached snapshot also shows a student stale data after their own submission, so a ledger write must bump a version stamp that is part of the cache key.
- *Read only the student's rows.* Find the student's rows (a `TextFinder` on the account column, or a small per-student index), then read just those ranges. Less to go stale, more code.

The read layer is first extracted from the 337-line function behind a characterization test, so S1 and the decomposition in P3 are one change. **Done when** either the measurement shows no problem and the item closes, or the chosen option cuts the measured time and the characterization test passes.

## S2 — Injection screen normalization

**Evidence.** The screen is a pattern list (`SYSTEM_TEXT_PATTERNS`) used by `findSystemText_` and `neutralizeSystemText_` in `00_SharedConfig.js`. The patterns tolerate whitespace and case. In what I read there was no Unicode normalization, but I did not try a bypass.

**Design.**

- Tests first: markers written with fullwidth brackets, zero-width characters inside the marker, soft hyphens, bidi controls, mixed case, extra whitespace, and a marker split across a newline. Record which pass the current screen.
- If any pass, add `_sysTextNormalize_()`: Unicode compatibility form (which folds fullwidth brackets), then remove zero-width characters (U+200B–U+200F, U+2060, U+FEFF), soft hyphens and bidi controls (U+202A–U+202E, U+2066–U+2069). Detection runs on the normalized copy; the text sent to the model is the normalized copy; **stored student text is never modified.**
- The machinery moves from 00 into a new file (a net shrink of 00), and every existing caller keeps its function names.
- Depends on R4's probe confirming `normalize` behaves in Apps Script.

**Done when** every bypass test is rejected or neutralized, and a test confirms ordinary student text (accents, curly quotes, emoji) passes through unchanged apart from normalization.

## S3 — Owner guard

**Evidence.** `requireScriptOwner_()` (`00b_ScriptOwnerGuard.js`) throws only when the active-user and effective-user emails are both present and differ. A blank active user passes, which is right for a time-driven trigger and wrong for a visitor of a web app.

**Design.** Two guards: `requireScriptOwner_()` unchanged (trigger-safe) and a new `requireScriptOwnerInteractive_()` that also refuses a blank active user. A web-app-callable function (gas-lint already knows which, through its public-function check) must use the interactive guard or be on `webapp-public-allow.json` with a reason. Tests: trigger context (blank, allowed), visitor context (different email, refused), blank in a web context (refused). **Done when** the new gas-lint rule is clean and every web-callable admin function uses the interactive guard.

## S4 — LeaderHub scopes

List the manifest's scopes (full Drive, Docs, Sheets, send-mail) next to the Apps Script services LeaderHub calls and what each call needs. Narrowing full Drive to per-file access is possible only if the app touches files it created or the user picked; if it opens existing files by ID, it is not. The deliverable is a table and either a narrowed manifest or a recorded "cannot narrow, because". Decision D5 keeps LeaderHub owner-only.

## P1 — One column-access style

**Design.** A helper `hdrMap_(headerRow, spec)` returns a name-to-index map for the columns a function needs and throws a named error (`<tab> is missing "<header>"`) if one is absent; no silent fallback to a position. Migration order, by risk: `scrRetryRoles_` (positions 15–17 of the teacher matrix, in 00; the helper lives in a new file so 00 shrinks), then `52_CanvasRosterImport.js` (35 positional literals), then `4_Vector_Router.gs` (20). Each is its own PR, behind a characterization test using the sandbox's fake sheets. Where a header is renamed in the live sheet, the named error shows it on the next run instead of shifting data.

## P2 — Consolidating the liveness checks and canaries

- The age-and-oldest loop in `checkFlow2Liveness`, the Studio return liveness check and `checkStudioInputBuilder` becomes one helper built on Sprint 1's `sheetAgeMinutes_`, returning `{oldestMin, unreadable}`. CAS and kos-personal are separate projects, so the helper is the synced `shared/` copy from A1.
- `runStudioReturnCanary` and `runStudioInputCanary` are in the same kos-personal project and each defines an identical inner `step()`. One shared `_canaryStep_` replaces both, in place, with no sync needed.

## P3 — Decomposing the largest functions

Order: `getStudentDashboardData` (with S1), `createSubPlanDoc_` (603 lines, LeaderHub), `requeueStagingRows` (318), then `_ldocLinks_` and `harvestFlowInputResults` as time allows. Technique for each: capture current output for about six fixture states as the characterization test; split into *read*, *decide* and *shape* (or *build* and *render*) functions without changing behavior; keep the old name as a thin caller; shrink the size-budget entry. `createSubPlanDoc_` writes a document, so its test needs the sandbox's `DocumentApp` fake; confirm it is rich enough at PR start. If it is not, test the pure "build the document model" half and keep the render half as is.

## P4 — Duplicated helpers

- **Deploy-version markers.** Measured: the eight CAS marker files are 45–49 lines each and differ from the shared source, while LeaderHub's and kos-personal's larger copies contain it. So the CAS files are short per-project stubs, and are probably intentional. Check that they differ only in constants; if so, close this part.
- `formatDate_` is the same function in `07_TeacherDashboard.js` and `13_StudentDashboard.js` (separate projects), and `buildDocTitle` is in two LeaderHub drive-tool files (standalone scripts). Move each to one `shared/` source with a sync script and test only if it is touched again; otherwise leave it.

## P5 — Per-cell writes (measure first)

Profile `processInferenceQueue` and `onTeacherConfirmSubmit` with timing around each write. My loop detector counted 15 and 13 single-cell `setValue` calls but was crude, and many may be small. Convert to one `setValues` call only where the profile shows a meaningful cost, and keep the write order if a later step depends on it.

## H1 — Hygiene

Pin each `uses:` line in `.github/workflows/` by commit SHA with a comment naming the version, and keep Dependabot to propose updates. Add a note to the export instructions that `cas-ccps/.clasp-build/` is gitignored build output and should not go into shared zips (it was 11 MB in the review copy). The operator confirms the deploy-drift token is fine-grained and limited to `repository_dispatch`; only they can see it. If the repo is made public, check the curriculum files (Canvas cartridges, lesson cards, SOL correlations) for copyright and district-policy issues, separate from the code license.

## H2 — CAS README

The CAS README is over its own 250-line budget and several table cells are essay-length. Rewrite it as a map: what each folder is, where to start for each task, and links. Move the policy table into `docs/`. When P3 shrinks a size-budget entry, lower that entry in the same PR.

## U1 — Two-course agenda layout

In `_agSpecMany_` the layout drops the mode subtitle and shows two learning targets, with the second cut mid-phrase (the audit's render showed "… minimum…"). Design: show the subtitle when the row height allows (a fit test, not a flag); show all three targets; replace the clipper's hard cut with a sentence-aware cut that ends at the last full sentence or clause that fits and adds "…" only if something was cut. Sprint 1's A3 owns the announcements side of the same file, so U1 starts after A3 merges. **Done when** the audit's two-course case re-renders with no mid-phrase cut. **Built 12-07** (8.8): the clause-aware `_agClip_`, three targets (their "I can" cores when the whole ones don't fit), the mode under a row by a fit test.

## U2 — Agenda legibility

The single-course layout sets the bell schedule at 10 pt and lets announcements shrink to 9 pt; the two-course layout goes down to 8.5 pt, on a 720×405 pt slide. Raise the floors (candidate: 12 pt bell schedule, 10 pt announcements) and let the new `{shown, hidden}` rule from A3 absorb the lost space with "+N more". The operator checks one real slide from the back of the room before the floors are fixed; the numbers above are a starting point, not a finding. **Built 12-07** at those candidates (`AG_MIN_PT`, `AG_BELL_PT`); the bell schedule steps down to 10 pt before the announcements would lose a line, and a due line past the floor moves to "+1 more" and the speaker notes.

## U3 — Shortened-day cue (Could; decision D6)

When the plan was fitted to a shorter period (the early-release render cut a 30-minute task to 10), show a one-line note: "Shortened day: 30 min today, 50 usual." It reads the same period-minutes data the fit already uses. Not started unless D6 changes.

## U4 — Late-joiner helper

**What exists.** `enrollCanvasRoster_(opts)` (`52_CanvasRosterImport.js`) takes `assignmentConfigId` and `apply`, and reads `ROSTER_CONFIG_ID` from Script Properties only if none is passed. It enrolls every roster student who lacks a workspace for that assignment and requires the assignment to be LIVE.

**Design.**

- Add `opts.onlyAccounts` (a list of lowercase accounts). Only those students are planned or enrolled; everyone else is left alone even if they also lack a workspace. A student already holding a workspace is skipped, as now.
- A Ledger menu entry, "Enroll a student in an earlier lesson", asks for the lesson (by key such as `8175-L11`) and the student's account, runs the preview and shows the counts and the single account, then asks for confirmation and applies. No Script Property is read or written.
- **To verify at PR start:** how a lesson key maps to its Config ID (the TeacherMatrix row for that lesson) and whether the lesson is still LIVE. If it is not, the menu says so and stops; it does not change LIVE status.
- Counts only in all messages. Sprint 1's A2 already makes `ROSTER_CONFIG_ID` readable from the `_CONFIG` tab, so the two changes do not overlap.

**Done when** a student who joined after the lesson was scheduled receives that lesson's workspace in one flow, a student who has it is skipped, and nobody else is enrolled.

## U5 — Lesson title casing

All 36 8175 titles are ALL CAPS and the other 31 lessons are not. Find the generator for `55b_LessonAssignmentData.js` (the data file is 12,351 lines and almost certainly generated from `cas-ccps/curriculum/`); fix the titles at the source with an acronym exception list (CHHS, USP and similar), so display code never title-cases. Done when the 8175 titles read like 8177's and no acronym is mangled. **Built 12-07** (the operator chose Title Case): the `## LESSON NN:` headings in `curriculum/lessons/8175/`, with TikTok, USP, CHHS, SWOT, BHM, AI and PowerPoint kept; the Drive doc names (each file's `title:` line) unchanged. The display converters stay for Ledger rows made before, now in the same Title Case.

## X1–X4 — Discovery days

> **Done 2026-12-13** (7.7): the four audits are `meta/AUDIT_STUDENT_ACCOUNTS_`, `AUDIT_SUBMISSION_CHECK_` (the check is 74, the turn-in code's Check Canvas), `AUDIT_CURRICULUM_PLANNING_` and `AUDIT_DASHBOARD_UX_2026-12.md` (the earlier UX audit is archived, `UX_AUDIT_2026-10-22.md`). `pacingWhatIf_(rows, removedDays, isDay)` is in 56, not on 00's helpers alone: it also needs 56's `lessonPacing_`.

Each is one day. The procedure is the same as the earlier audits: locate the code and docs, read the main paths, run the relevant tests and tools, render or exercise anything that can be exercised offline, and write an audit with *verified*, *defects*, *needs the operator* and *suggested order*. X2 begins by finding where the submission check lives. X3 includes one small pure function, `pacingWhatIf_(removedDays)`, returning which lessons would shift if given school days were lost, built on `schoolDayBefore_` and `lessonDueDay_`; it is the one idea from the essay review that earned a place, and it is exercised by Sprint 1's property tests. X4 begins by locating the repo's existing UX audit in `meta/`.

## Carry-ins F1–F4

Started only when their conditions in the plan are met. F1 and F2 reuse Sprint 1's evidence-quote and feedback code and add to it; F3 adds one line to the primer from `checkDataAxioms()`'s summary; F4 flips Sprint 1's report-only checks to gating in a one-line PR each.
