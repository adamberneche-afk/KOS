# Test and Live-Verification Plan: Resilience, Polish and Discovery

> **Filed 2026-12-05** from the 11-24 drafts (written outside the repo). The items (O1, R, S, P, H, U and X) are scheduled in [`SPRINTS_2027-01.md`](../SPRINTS_2027-01.md); where the two disagree on dates, order or decisions, the sprint file wins, and where either disagrees with the code, the code wins. Each PR re-verifies its references first. Each PR re-verified its references first.

> **Status (2026-12-20): mostly built.** O1, R2, S2, S3, H1, H2, U4, P1 and part of P3 in early December (#643, #648, #649, #651, #655, #657–#661); U1, U2 and U5 (8.8); X1–X4 (7.7); S4 (8.9); R1 started (6.5). Left: R4, the live contract suite (6.6, the operator's run, queue row `contract-suite-run`; `tools/contract-suite/` is not built), R3, and U3 and P2, which the sprint file defers. Each row of the sprint file says what was built and where.


Companion to *Sprint Plan: Resilience, Polish and Discovery* and *Technical Design: Resilience, Polish and Discovery* (Dec 14, 2026 – Jan 8, 2027). Drafted 2026-11-24. It says how each change is proven: what CI proves, what only the operator can prove live, and what to paste back. Nothing here assumes a live run happened; every live step is the operator's. Every pasted result is counts, tab names and row numbers only, never student data.

## How proof is split

| Layer | Proves | Cannot prove |
| --- | --- | --- |
| CI (Node sandbox, `node --test`, gas-lint, the repo's checks) | The logic against the repo's fake of Apps Script; that a check fires on a deliberately broken fixture; that a refactor preserves behavior | That real Apps Script, real sheets, real Studio flows or real Slides behave the same |
| The contract suite (R4) | Where the sandbox's assumptions match Google's | Anything outside the ten probes |
| The operator's live runs | Behavior in the real Ledger, dashboards and nightly jobs | Days not yet run |
| Discovery audits (X1–X4) | What the code and docs say, and what renders offline | Live behavior |

The repo's own rule applies: tests passing is not evidence that something works live, and "a run happened" is something the operator confirms by pasting its log.

## Baseline, captured on Mon Dec 14

Sprint 1 ends Dec 11, so the baseline is its end state. Record these in the handoff before the first PR merges.

| Baseline | How |
| --- | --- |
| Tests passing, by suite (2,939 before Sprint 1, plus Sprint 1's new tests) | `npm test`, in a git checkout |
| gas-lint errors and warnings (0 and 1 before Sprint 1) | `node tools/gas-lint/check.js` |
| Size-budget entries and the line counts of `00_SharedConfig.js`, `13_StudentDashboard.js`, `07_TeacherDashboardPage.html`, `createSubPlanDoc_`'s file | The size-budget file |
| Student dashboard read cost | S1's live measurement, once it exists; before that, the ledger and staging row counts |
| Overnight email problem lines on a normal night | One night's email, counts only |

## Tests by item

A case marked **broken fixture** is a deliberately wrong input the check must name correctly. A **characterization test** captures current output first and must still pass after a refactor.

| Item | Where | Required cases |
| --- | --- | --- |
| R1 | `tests/tools/runbook-triggers.test.js` | The generated trigger table matches a fixture project; a **broken fixture** with a trigger missing from the runbook fails the currency check |
| R2 | `tests/cas-ccps/overnight-health.test.js` | An old signal-writer last-write produces the problem line; a fresh one does not; an unreadable stored time is reported, not treated as fresh |
| R3 | none (a memo) | Review: every dependency has a way to re-find it (a search the reader can re-run) |
| R4 | `tests/tools/contract-suite.test.js` | The sandbox's answer to each probe equals `live-results.json`; a deliberately changed result fails the test |
| R5 | `tests/tools/no-git.test.js` | With git absent or the folder not a checkout: gating checks print `SKIPPED` and exit 0; `npm run check` reports the skip count; with `CI=true` a skip is an error; with git present nothing changes |
| S1 | `tests/cas-ccps/student-dashboard-characterization.test.js` | About six fixture states (new student, mid-lesson, submitted, overdue, returned, empty ledger) produce identical output before and after; after any change, a ledger write is visible to the student on the next load |
| S2 | `tests/cas-ccps/system-text.test.js` | Fullwidth brackets, zero-width characters inside a marker, soft hyphens, bidi controls, mixed case, extra whitespace, and a marker split across a newline are each rejected or neutralized; ordinary text with accents, curly quotes and emoji passes unchanged; stored text is never modified |
| S3 | `tests/cas-ccps/owner-guard.test.js` | Trigger context (blank active user) allowed by the trigger-safe guard; visitor with a different email refused by both; blank active user refused by the interactive guard; the gas-lint rule flags a web-callable function using the trigger-safe guard and not one on the allowlist |
| S4 | none (a table) | Review: each scope has the call that needs it, or is narrowed |
| P1 | `tests/cas-ccps/hdrmap.test.js` plus one characterization test per migrated file | A missing header throws the named error; a reordered header row still maps correctly; each migrated function's output is unchanged on its fixture |
| P2 | the existing liveness and canary tests, extended | One helper reports `{oldestMin, unreadable}`; the two canaries still produce their current output through the shared `_canaryStep_` |
| P3 | one characterization test per function | Outputs identical before and after; for `createSubPlanDoc_`, the document model is identical (and the rendered output too if the sandbox's `DocumentApp` fake allows it) |
| P4 | the existing sync-copy tests | The marker stubs differ only in constants; nothing else |
| P5 | none unless a change is made | After a change, the write order and the final sheet state equal the original's |
| H1 | a repo check | No `uses:` line in `.github/workflows/` lacks a commit SHA |
| H2 | `tools/doc-currency` | The README stays within its line budget and every link resolves |
| U1 | `tests/cas-ccps/agenda-layout.test.js` | The audit's two-course case shows three targets; the clipper never ends mid-sentence unless it must and then adds "…"; subtitles appear only when rows fit |
| U2 | the same file | Minimum sizes are at the new floors; overflow becomes "+N more" |
| U3 | the same file (only if built) | The cue appears only when the fitted minutes differ from the regular ones |
| U4 | `tests/cas-ccps/roster-late-joiner.test.js` | `onlyAccounts` enrolls exactly the listed accounts and nobody else; an existing workspace is skipped; a non-LIVE assignment is refused with a message and nothing changes; messages carry counts only |
| U5 | `tests/cas-ccps/lesson-titles.test.js` | No 8175 title is all-caps; acronyms on the exception list keep their case |
| X1–X4 | none | Review: each audit has *verified*, *defects*, *needs the operator* and *suggested order*; each claim cites a file or a run |

## "Accurate before it gates" and "characterization before refactor"

Three things in this sprint can fail a build or a run: the gas-lint rule from S3, the no-SHA check from H1, and the trigger-table currency check from R1. Each ships in **report mode first**, over the repo, with its findings classified as defects, false positives or exceptions, and flips to gating in its own PR.

Every refactor (S1, P1, P2, P3) follows the same order: (1) a PR that adds only the characterization test and passes on the current code; (2) the refactor PR, which may not change that test; (3) if behavior is meant to change, a separate PR that changes the test and the code together, with the reason stated.

## Live-verification runbook (the operator's steps)

Paste counts, tab names and row numbers only.

| When | Item | Run | Paste | Passes if |
| --- | --- | --- | --- | --- |
| This week | O1 | Compare the primer's schedule and announcement lines with `NoSchoolDays` and `_CONFIG` | The reconciliation table (date, primer, sheet, match) | Every mismatch is corrected in the sheet |
| Dec 14–18 | U4 | The new menu entry on one real late-joining student and one lesson: preview, then apply | The preview counts and the apply result | One workspace is created for that student; nobody else changes; running it again skips |
| Dec 14–18 | U1, U2 | Today's agenda for one real two-course day with at least three announcements | A look at the slide from the back of the room, plus the hidden and invalid counts | No mid-phrase cut; "+N more" only when something is hidden; the text is readable at distance |
| Dec 14–18 | S2, S3 | After merge, the guard and screen tests need no live step | none | CI is green |
| Dec 14–18 | H1 | Open the deploy-drift token's settings | Yes or no: fine-grained and limited to dispatch | Yes |
| Dec 21 – Jan 1 | S1 | `measureStudentDashboardCost()` at a quiet time and during a class period | Row counts and milliseconds | The result is recorded; the item closes or the chosen change is made and re-measured |
| Dec 21 – Jan 1 | R2 | Look at the next overnight email | Whether the signal heartbeat line appears, and its state | A fresh signal produces no problem line; stop the signal's trigger for one cycle on a test copy and confirm the line appears |
| Jan 4–8 | R4 | Paste `ContractSuite.gs` into a scratch project and run it from the editor | The ten output lines | They are committed as `live-results.json`; the comparison test is green or each difference is explained |
| Jan 4–8 | R1 | A tabletop drill: a colleague, or the operator pretending to be unfamiliar, follows only the runbook to find whether last night's jobs ran | What they could and could not find | They can name the first thing to check; gaps are fixed in the runbook |
| Jan 4–8 | X1–X4 | Read the audits | Which findings to schedule | Each finding has a place in the next sprint or a reason it does not |

A failed live step is handled by "Stop conditions" below, not by a workaround at the keyboard.

## Measures of success (counts only)

Read at close-out on Jan 8 and again a week later.

| Measure | Expected movement | From |
| --- | --- | --- |
| Student dashboard read cost | Recorded; lower if a change was made | S1 |
| Injection bypass tests passing | All | S2 |
| Web-callable admin functions using the interactive guard | All of them | S3 |
| Positional column literals in the three migrated files | Zero | P1 |
| Lines in `00_SharedConfig.js`; size-budget entries that shrank | Not larger; at least the P3 entries smaller | The size-budget file |
| Functions over 300 lines | Fewer than the baseline of 3 | The function-length survey |
| Checks that skip without `.git` | Visible in a count, none silent | R5 |
| Sandbox/live disagreements found and fixed | Listed | R4 |
| Agenda: slides with a mid-phrase cut or a hidden announcement without a cue | Zero | U1 |
| Late-joiner enrollments done through the helper instead of an editor wrapper | All | U4 |
| Calendar mismatches found at O1 and corrected | Listed, then zero | O1 |
| Tests passing | Baseline plus new tests, none removed | `npm test` |

The measure most likely to move the wrong way is the 300-line count: a decomposition that splits a function but leaves the pieces over the limit is not progress. The characterization tests protect behavior, not size, so the count is read separately.

## Stop conditions and rollback

| If | Then |
| --- | --- |
| A characterization test fails after a refactor | Do not merge. Revert to the pre-refactor commit; find whether the test or the code is wrong before retrying. |
| The student dashboard slows or returns stale data after S1 | Revert the caching change (it is its own PR); keep the extracted read layer and its test. |
| The interactive guard refuses a legitimate admin call | Put the function on the allowlist with a reason, or fix the call path; do not weaken the guard. |
| The late-joiner helper enrolls anyone unintended | Stop using it; the existing editor route stays available; add the failing case as a test before fixing. |
| The contract suite shows the sandbox is wrong in a way that invalidates tests | Fix the sandbox first, rerun the suite, and list the tests that changed behavior. |
| A new CI check starts failing on code it was never meant to cover | Flip it back to report mode in a one-line PR and fix the false positive. |

## Close-out checklist (Fri Jan 8)

- [ ] Every item is closed with its "done when" met, or closed with a recorded measurement showing no change was needed, or re-dated with a reason.
- [ ] CI is green and the test count is the baseline plus the new tests, none removed.
- [ ] No size-budget entry grew; the entries for the decomposed functions shrank.
- [ ] The reconciliation table (O1), the runbook (R1), the memo (R3) and the four audits (X1–X4) are in the repo.
- [ ] The live steps above happened and their pasted results are in the handoff.
- [ ] Carry-ins F1–F4 are started or re-dated with their conditions stated.
- [ ] HISTORY.md, the handoff and the plan's status column are updated.

## Assumptions to verify when each PR starts

These came from reading and one offline render, not from live runs. Each is checked first and the result goes in the PR.

- File and line references, and the function-length counts.
- That the sandbox's `DocumentApp` fake can render `createSubPlanDoc_`'s output (P3); otherwise only its document model is tested.
- How a lesson key maps to a Config ID, and whether past lessons stay LIVE (U4).
- The generator for the lesson data file, if there is one (U5).
- Where the submission check lives (X2) and the name of the existing UX audit (X4).
- That `String.prototype.normalize` and `CacheService`'s 100 KB limit behave as assumed (R4 probes them).
- The current time and size of the nightly rollout, so the new checks do not push it past a limit.
