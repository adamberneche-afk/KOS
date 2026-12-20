# Test and Live-Verification Plan: Loud Checks

> **Filed 2026-12-05** from the 11-24 drafts (written outside the repo). The items (A1–A3, B1–B2, C1–C3, D1) are scheduled in [`SPRINTS_2027-01.md`](../SPRINTS_2027-01.md); where the two disagree on dates, order or decisions, the sprint file wins, and where either disagrees with the code, the code wins. Each PR re-verifies its references first. Each PR re-verified its references first.

> **Status (2026-12-20): built.** A1, A2, A3, B1, C1 and D1 on 12-05 (#644–#647, #652, #653); C2 on 12-05 (#654), switched off; C3 on 12-07 in report mode; B2 on 12-13 (`92`). Each row of the sprint file says what was built and where. Names that differ from this design: `shared/sheet-time/sheet-time.js` is `shared/sheet-timestamp/sheet-timestamp.js`, `sheetAgeMinutes_` is `sheetTimestampMs_`, and `kos-personal/29_ReasonCodes.gs` is `33_ReasonCodes.gs`. Some test files named below were built under other names; `tests/README.md` lists them.


Companion to *Sprint Plan: Loud Checks* and *Technical Design: Loud Checks* (Nov 30 – Dec 11, 2026). Drafted 2026-11-24. This document says how each change is proven: what CI proves, what only the operator can prove live, and what to paste back. Nothing here assumes a live run happened; every live step below is the operator's. No student data appears here, and every pasted result is counts, tab names and row numbers only.

## How proof is split

| Layer | What it can prove | What it cannot |
| --- | --- | --- |
| CI (the Node sandbox, `node --test`, gas-lint, `data-axioms`) | The logic is right against the repo's fake of Apps Script; the checks fire on deliberately broken fixtures; copies stay identical. | That real Apps Script, real sheets, real Gemini Studio flows and real Slides behave the same. |
| The operator's live runs | Behavior in the real Ledger, the real Studio flows and the real nightly job. | Anything about days not yet run. |
| Weekly counts (C1 and the check summaries) | Trends over a week or more. | Causes. |

The repo's own agreement applies: the tests passing is not evidence that a flow works live, and "a run happened" is something the operator confirms by pasting its log.

## Baseline, captured before any change

On Mon Nov 30, before the first PR merges, record these in the handoff so later numbers mean something. All are counts.

| Baseline | How |
| --- | --- |
| Tests passing, by suite (2,939 today: CAS 1,643, kos-personal 490, tools 531, LeaderHub 275) | `npm test`, run in a git checkout (the checks need `.git`) |
| gas-lint errors and warnings (0 and 1 today) | `node tools/gas-lint/check.js` |
| Raw `new Date(<cell>)` sites | One repo-wide search, recorded as a number |
| `_CONFIG` rows ignored | The first run of `checkConfigTab()`, once A2 merges; before that, the operator pastes key names |
| Bounces in the last seven days, by free-text reason | A one-time manual tally from the error-log column, because codes do not exist yet |
| Announcement rows that would be invalid | The first run of A3's validator |

## Tests by item

Each row lists the new test file or fixture and the cases that must exist. A case marked **broken fixture** is a deliberately wrong input that the check must name correctly.

| Item | Where | Required cases |
| --- | --- | --- |
| A1 | `tests/shared/sheet-time.test.js`; liveness-check tests in the CAS and kos-personal suites | Studio text with and without seconds, "at 4 AM EDT", `Date`, ISO, empty, garbage (returns `null`, never `NaN`); each liveness check with an unreadable timestamp reports the warning and not 0 minutes; byte-identical generated copies; gas-lint `raw-sheet-date` fires on a **broken fixture** and not on the exceptions list |
| A2 | `tests/cas-ccps/config-report.test.js` | Recognized, misspelled and unknown keys; the suggestion; no value ever appears in output; `ROSTER_CONFIG_ID` resolves from Script Properties first, then the tab |
| A3 | `tests/cas-ccps/agenda-announcements.test.js` | Course list "8175, 8177" matches both; blank and `all` match; `to` before `from`, bad date, unknown token and empty text are each counted by reason; teacher lines precede due lines; `{shown, hidden}` with "+N more"; at least one teacher line always shown; speaker-notes line only when something is hidden; both layouts |
| B1 | `tests/tools/data-axioms.test.js` | S1–S6, each with a passing case and a **broken fixture** that the check names by axiom ID and key; `--report` exits 0, default exits non-zero |
| B2 | `tests/cas-ccps/data-axioms-runtime.test.js` | A fixture spreadsheet with one broken row per axiom R1–R5 yields exactly the expected counts and row numbers; read-only (a spy on writes sees none); the summary line format |
| C1 | `tests/kos-personal/reason-codes.test.js` | Every bounce path passes a code (a search for the old free-text signature finds none); the tally of a fixture ledger; retryable flags match rule 17 |
| C2 | `tests/kos-personal/registrar-feedback.test.js` | Setting off: input byte-identical to today's. Setting on: section present after a retryable bounce, absent after a stale one, at most 400 characters, source still cut at a line boundary within the budget |
| C3 | `tests/kos-personal/registrar-evidence.test.js` | Fabricated output sharing one word is rejected; paraphrase-only rejected; verified quotes pass; curly quotes, case and whitespace differences still verify; a short source needs one quote; `report` mode bounces nothing but logs the would-reject count; the `evidence` key is required only in `enforce` |
| D1 | `tests/cas-ccps/calendar-properties.test.js` | P1–P5, 500 seeded cases each; the seed prints on failure |

**Fixtures for short sources.** An earlier canary was silently routed because its scratch source was under the groundedness threshold. Every canary and fixture source is checked against the new thresholds as part of C3, so no fixture passes only because it is too short to be checked.

## "Accurate before it gates"

Three new checks can fail something: `raw-sheet-date` (gas-lint), `data-axioms` (CI), and `checkDataAxioms()` (the nightly rollout). Each follows the same steps, and each step is a PR or a recorded run.

1. Ship it in **report mode**. It never fails CI or blocks a run.
2. Run it over the whole repo, or over the live sheets for B2. Record the number of findings.
3. Classify each finding as a real defect, a false positive or a known exception. Fix the false positives in the check; fix real defects or list them in the handoff; put known exceptions in a named exceptions file with a reason.
4. Only then flip to gating, in its own PR, so the flip is one revertible change.

For B2 the gate is narrower: after two weeks of clean report-only runs the operator decides (D4) whether the hard axioms (a due day before its start, a lesson on a no-school day) block the nightly rollout.

## Live-verification runbook (the operator's steps)

Each step says what to run, what to paste, and what passing looks like. Paste counts and tab or row numbers only.

| When | Item | Run | Paste | Passes if |
| --- | --- | --- | --- | --- |
| Mon Nov 30 | Baseline | `npm test`, gas-lint, the raw-date search | The numbers in the baseline table | They match the table above, or the difference is explained |
| Mon Nov 30 | A2 | List the key names (not values) of the Ledger's `_CONFIG` tab | The key names | Once A2 merges, `checkConfigTab()` reports exactly the rows you expect to be ignored |
| Tue–Wed Dec 1–2 | A1 | The existing liveness checks (Flow 2 liveness, the Studio input and return canaries) | The log | No check reports a zero wait for a row you know is old; an unreadable timestamp, if any, is named |
| Tue–Wed Dec 1–2 | A3 | Today's agenda for one real school day with at least three announcements, including one with a course list | The slide's hidden and invalid counts from the log, plus a look at the slide | Teacher lines come first; "+N more" appears only if something is hidden; the course-list row shows on both courses |
| Fri Dec 4 | C1 and C2 | `runRegistrarFlowCanary()` with `REGISTRAR_RETRY_FEEDBACK` off, then on | The canary log both times | Off: unchanged from before. On: a deliberately bounced row is re-released with the "PREVIOUS ATTEMPT" section |
| Mon–Tue Dec 7–8 | C3 | Re-paste the regenerated prompt into the Studio flow; run `runStudioReturnCanary()` and the Registrar canary with `REGISTRAR_EVIDENCE_MODE` = `report` | The canary logs and the would-reject count | The flow still returns well-formed output; the would-reject count is understood |
| Mon–Tue Dec 7–8 | C3 | After one clean day, set the mode to `enforce` and run `runRegistrarMicrobatch()` once | The log and the weekly tally by code | Rows still complete; bounces carry `E_EVIDENCE_*` codes |
| Wed–Thu Dec 9–10 | B2 | `checkDataAxioms()` | The per-axiom counts and row numbers | Every violation is real or explained |
| Fri Dec 11 | Close-out | `checkFidelitySamples()` for the new evidence-checked returns; read the weekly bounce tally | The tally by code | See the measures below |

If a live step fails, the response is the one in "Stop conditions" below, not a workaround at the keyboard.

## Measures of success (counts only)

These are read at the close-out and again a week later. None needs student data.

| Measure | Expected movement | Where it comes from |
| --- | --- | --- |
| Silent drops in the paths this sprint covers | Zero: every one is reported by name | `checkConfigTab()`, A3's invalid count, B2 |
| Unreadable-timestamp rows | Visible, not hidden in a zero | A1 liveness warnings |
| Announcements shown versus hidden per day | Hidden count visible; "+N more" appears on the slide | A3 log line |
| Bounces by reason code, per week | Countable for the first time | C1 tally |
| Bounce rate after evidence enforcement | May rise; compared with the pre-change weekly count | C1 tally; the evidence setting's `report` week |
| Fidelity: share of sampled returns the operator judges faithful | Same or better than before | The existing weekly fidelity sample |
| CI: tests passing | 2,939 plus the new tests, none removed | `npm test` |
| Time added to the nightly rollout by B2 | Under about 30 seconds; recorded | The rollout's own log timing (a threshold to confirm against today's run time) |

The bounce rate is the one to watch. An evidence rule that rejects too much is a finding about the rule, not a failure of the sprint, and `REGISTRAR_EVIDENCE_MIN` and `REGISTRAR_EVIDENCE_MODE` exist so it can be eased without a deploy.

## Stop conditions and rollback

| If | Then |
| --- | --- |
| A liveness check starts reporting stuck rows that are not stuck | Revert A1's call-site PR; keep the shared reader. Investigate the timestamp format before retrying. |
| The Registrar's completion rate falls noticeably after evidence enforcement | Set `REGISTRAR_EVIDENCE_MODE` to `report`; read the would-reject counts; adjust the minimum or the prompt wording. |
| The Studio flow's output stops parsing after the prompt change | Re-paste the previous prompt (kept in the PR description); set the mode to `off`; run the canary. |
| `checkDataAxioms()` makes the nightly rollout slow or fails it | Remove its call from the rollout (one line); keep the menu entry. |
| A new CI check starts failing on code it was never meant to cover | Flip it back to report mode in a one-line PR and fix the false positive. |

## Close-out checklist (Fri Dec 11)

- [ ] Every item's acceptance criteria are met and its tests are in CI.
- [ ] CI is green, and the test count is the baseline plus the new tests.
- [ ] `raw-sheet-date` and `data-axioms` ran in report mode, their findings were classified, and each is gating or has a reason it is not yet.
- [ ] The live runs in the runbook happened, and their pasted results are in the handoff.
- [ ] The baseline and close-out measures are in the handoff as a table, one row per measure.
- [ ] HISTORY.md has one entry per retired or changed behavior; the plan's status column is updated; the handoff names what moved to the next sprint.
- [ ] The size-budget file is correct, and 00\_SharedConfig.js is the same size or smaller.

## Assumptions to verify when each PR starts

These came from reading, not from running. Each is checked first, and the result goes in the PR.

- The line references in the design document, and the list of raw date sites (the audit's heuristics were rough).
- That S2, S3 and S6 hold today, and that `PARTS.json` names lesson keys at all.
- The next free file numbers in the CAS and kos-personal projects.
- Exactly where CI runs the release check, so `data-axioms` is wired the same way.
- That the Registrar's retry re-materializes the input row, so C2's section reaches the model, and that Studio flows have no other path that bypasses it.
- That the Curator's judgment cannot be bypassed by a Stage 1 row that already carries `evidence`.
- The nightly rollout's current run time, for the B2 threshold.
