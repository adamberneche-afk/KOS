# Technical Design: Loud Checks

> **Filed 2026-12-05** from the 11-24 drafts (written outside the repo). The items (A1–A3, B1–B2, C1–C3, D1) are scheduled in [`SPRINTS_2027-01.md`](../SPRINTS_2027-01.md); where the two disagree on dates, order or decisions, the sprint file wins, and where either disagrees with the code, the code wins. Each PR re-verifies its references first. Each PR re-verified its references first.

> **Status (2026-12-20): built.** A1, A2, A3, B1, C1 and D1 on 12-05 (#644–#647, #652, #653); C2 on 12-05 (#654), switched off; C3 on 12-07 in report mode; B2 on 12-13 (`92`). Each row of the sprint file says what was built and where. Names that differ from this design: `shared/sheet-time/sheet-time.js` is `shared/sheet-timestamp/sheet-timestamp.js`, `sheetAgeMinutes_` is `sheetTimestampMs_`, and `kos-personal/29_ReasonCodes.gs` is `33_ReasonCodes.gs`.


Design for the nine work items in *Sprint Plan: Loud Checks* (Nov 30 – Dec 11, 2026). Drafted 2026-11-24. File and line references come from the audits of 2026-11-23 and 2026-11-24 and **must be re-verified when each PR starts**; the repo's rule is that a plan item is measured against the code before it is built. No student data appears here, and none of the checks below logs any.

## Principles that shape every item

- **Unusable means named.** A value KOS cannot use is reported with what it is and where (a sheet and row number, a key name), never coerced to a default and never skipped silently.
- **Counts, not content.** Check output carries counts, tab names and row numbers. It never carries student text, names, emails or IDs.
- **No growth in `00_SharedConfig.js`.** It is over its size budget (about 2,925 lines) and a listed file may not grow. New code goes in `shared/` with a sync script and a test (as `shared/deploy-report/` does) or in a new numbered file. Moving code *out* of 00 is welcome and lowers the budget entry.
- **Report first, then gate.** Each new check runs in report mode, its false positives are fixed, and then it fails CI or blocks a run.
- **Settings, not flags in code.** Anything that changes behavior for a live flow is a `_CONFIG` setting that can be turned back off without a deploy.

## A1 — One safe timestamp reader

**Problem.** `sheetTimestampMs_` (in 00) was written because Studio flows write timestamps as text ("October 20, 2026 at 3:29 AM EDT"), which `new Date()` cannot parse. About 70 call sites use it, but raw `new Date(cell).getTime()` remains in `37_FlowInputBuilder.js` (lines 249, 285, 507, 532, 1993), `kos-personal/12_StudioReturnHarvest.gs:1209`, `kos-personal/13_StudioInputBuilder.gs:290` and `leader-hub/EmailBridge.gs:397`. Two of those turn the failure into `0`, and three turn it into `NaN`, which makes `age > limit` false, so a stuck row reports a zero-minute wait. kos-personal has no safe parser because it is a separate project.

**Design.**

- New `shared/sheet-time/sheet-time.js` as the single source, with a sync script and a test, copied into each project as a generated file (CAS: a new numbered file; kos-personal and leader-hub: one file each).
- `parseSheetTimeMs_(value)` returns a number **or `null`, never `NaN`**. It accepts a `Date`, an ISO string, and the Studio text form, reusing the current logic and zone table.
- `sheetAgeMinutes_(value, nowMs)` returns minutes or `null`.
- 00's `sheetTimestampMs_` becomes a thin wrapper over the shared function (returning `NaN` for `null`) so the 70 existing callers need no change, and its body moves out of 00.
- Every raw site switches to the shared function and handles `null` explicitly. The liveness checks count rows with an unreadable timestamp and print "N row(s) with an unreadable timestamp" as a visible warning, instead of reporting a zero wait.
- New gas-lint check `raw-sheet-date`: flags `new Date(` whose argument is a sheet-cell expression (`row[...]`, `values[i][...]`). It runs in report mode first, with a named exceptions list for script-written cells (such as the ledger's registration time).

**Acceptance.**

- A test feeds each liveness check a Studio-text timestamp, an ISO timestamp, a `Date` and garbage, and the garbage case reports an unreadable row, not 0 minutes.
- No raw `new Date(<cell>)` remains outside the shared file and the exceptions list.
- The shared file is byte-identical across projects (the sync test).

## A2 — Loud configuration

**Problem.** `_resolveConfigValues_` reads `_CONFIG` rows only for keys in `SHARED_CONFIG_KEYS` plus the work-template pattern; any other row is never read and nothing says so. That is why a `ROSTER_CONFIG_ID` row in the tab had no effect. The roster import (`52_CanvasRosterImport.js`, around line 138) reads that one setting from Script Properties directly, bypassing the resolver.

**Design.**

- New `configTabReport_()` in a new CAS file: reads the Ledger's `_CONFIG` tab and returns `{ recognized: n, ignored: [{row, key, suggestion}] }`. It looks at key names only and never records values. `suggestion` is the nearest known key within edit distance 2.
- Entry point `checkConfigTab()` (no trailing underscore, so it appears in the Run dropdown). The nightly rollout logs one line, "\_CONFIG: N row(s) ignored", when N is above zero. Decision D2: warn, never fail.
- Add `ROSTER_CONFIG_ID` to the allowlist and make the roster import read it through the resolver (Script Properties first, then the tab). The one-line allowlist addition either takes a budget-entry update with the reason or is offset by moving code out of 00. Decide at PR time.
- Document the ten-minute cache: an edit to the tab reaches each project within that time.

**Acceptance.** A test with a tab containing a recognized key, a misspelled key and an unknown key reports exactly the latter two, with the misspelling's suggestion, and no value appears in the output.

## A3 — Agenda announcements that cannot vanish

**Problem (verified in the audit).** In `67_AgendaDeck.js`: (1) `_agAnnouncements_` matches the course column only as blank, `all` or one exact code, so "8175, 8177" never matches, and rows with an unparseable date or `to` before `from` are skipped silently. (2) `_agClip_` truncates the first paragraph that overflows and stops, so every later announcement is dropped with no cue. (3) The system's own due lines are placed before the teacher's (`due.concat(announcements)`). The preview tool also hardcodes sample due lines, which misled the audit.

**Design.**

- `_agAnnouncements_` returns `{ lines, invalid }`. The course cell is split on commas, semicolons and spaces, and matches if any token is `all`, blank or the course code. `invalid` counts rows by reason (bad date, `to` before `from`, unknown course token, empty text). The same validator is reused by B2 (axiom R4).
- Order, per decision D1: teacher lines first, then at most two due lines.
- New `_agClipList_(paras, size, width, height)` returns `{ shown, hidden }`. When anything is hidden, the last visible line is "+N more", and at least one teacher line is always shown (truncated with "…" if it must be). `_agClip_` stays for titles and goals.
- Both layouts (`agendaSlideSpec_` single course and `_agSpecMany_`) use it. The two-course layout's "Before you go" line stays last and is not counted in N.
- The speaker notes gain one line, "N announcement(s) not shown", only when N is above zero. The slide itself shows only the "+N more".
- The renderer computes its due lines from the real function, or labels its fixture "SAMPLE", and prints hidden and invalid counts.

**Acceptance.**

- Re-rendering the audit's four-announcement case shows the first two teacher lines in full, then "+2 more".
- A row with course "8175, 8177" appears on both courses' slides.
- A row with `to` before `from` is counted in `invalid` and logged by row number.
- The speaker notes line appears only when something is hidden.

## B1 — `data-axioms`: static checks over repo data

**Design.** A new tool `tools/data-axioms/check.js` with a README and a test, wired into `npm run check` and CI the same way the release check is (exact hook confirmed at PR start). It loads the CAS files through the existing sandbox, as the agenda renderer does, and evaluates these axioms over the defaults and curriculum data.

| ID | Axiom | Status today |
| --- | --- | --- |
| S1 | For each schedule, each block's clock span minus its lunch gap equals its class minutes, and the lunch text's length matches the gap. | Holds (verified by hand across all five schedules). |
| S2 | Every rotation entry has seven weekday names; every name has minutes, times and a label; `until` dates increase and only the last is blank. | To verify. |
| S3 | The default early-release dates are valid, increasing weekdays. | To verify. |
| S4 | Every lesson key's prefix is a configured course code, its ID parses, and its label has a number. | Label numbers hold for all 67 lessons. |
| S5 | For every lesson, schedule and block, the generated itinerary's minutes sum to the block's class minutes. | Held on every case rendered; the property test D1 covers all. |
| S6 | If `PARTS.json` names lesson keys, each exists. | Verify the schema at PR start; drop if it does not apply. |

Output is counts plus the axiom ID and the offending key. Modes: `--report` (always exits 0) and the default (exits non-zero). The first PR ships report mode only; a follow-up flips it after the first run's false positives are fixed.

**Acceptance.** Every axiom has a passing case and a deliberately broken fixture that the check names correctly; the first run over the repo is clean or each finding is explained.

## B2 — `checkDataAxioms()`: runtime checks over live sheets

> **Built 2026-12-13** in `cas-ccps/scripts/92_DataAxioms.js` (R1–R5; R6 not built, as it reads the whole Ledger). Differences from this design: a duplicate start date is a violation but not a hard one; the length warning in R4 was left out (the agenda clips and says what it hid); R5 reports warnings, as 87 does. Test: `tests/cas-ccps/data-axioms-runtime.test.js`.

**Design.** A new CAS file (next free number, confirmed at PR start) with a read-only entry point. It reads `LessonSchedule` (through `lessonScheduleRows_`), the `NoSchoolDays` tab, the resolved `_CONFIG` values, `AgendaAnnouncements` and, last, the workspace tab. It prints per-axiom OK or violation counts with tab and row numbers only. The nightly rollout calls a summary function that logs one line (D5): "Data axioms: N ok, M violation(s) (R1×1, R4×1)". Per D4 nothing blocks for the first two weeks.

| ID | Axiom |
| --- | --- |
| R1 | Lesson start dates parse, strictly increase per course, and fall on school days; each lesson's due day is not before its start. |
| R2 | `NoSchoolDays` and `SCHOOL_DAYS_OFF` dates parse; weekend entries are reported as no-ops. |
| R3 | `SCHEDULE_DAYS` entries are school days with a known schedule name (today `bellScheduleDays_` skips invalid ones silently). `EARLY_RELEASE_DAYS` are school days and not in the days-off lists. |
| R4 | Announcement rows: valid dates, `to` not before `from`, known course tokens, non-empty text, a length warning. Shared with A3. |
| R5 | `_CONFIG` rows ignored (shared with A2). |
| R6 | At most one student workspace per student and assignment, as a count only. Deferred if the read is too slow. |

**Acceptance.** A fixture spreadsheet in the test sandbox with one deliberately broken row per axiom produces exactly the expected counts and row numbers. The operator's live run (pasted counts) shows no unexplained violation, or each is explained.

## C1 — Reason codes for every bounce

**Problem.** `_bounceRegistrarRow` (`11_Registrar_CogRelay.gs`) logs a free-text reason, and the Studio return harvest has its own wording, so the reasons cannot be counted.

**Design.**

- New `kos-personal/29_ReasonCodes.gs` (the next free number; confirm at PR start): a table of codes, each with a short human text and a `retryable` flag, matching the doctrine's rule 17.
- `_bounceRegistrarRow(ledger, sheetRow, row, state, code, detail)` writes `[timestamp] CODE detail` to the error log. The existing callers pass a code.
- `countBounceReasons_(sinceMs)` tallies codes from the error-log column, counts only, for the weekly review.

| Code | Meaning | Retryable |
| --- | --- | --- |
| `E_PARSE` | Output is not valid JSON | yes |
| `E_NOT_OBJECT` | JSON but not an object | yes |
| `E_MISSING_KEY` | Required key absent | yes |
| `E_STALE` | Answer to an old release | no (set aside) |
| `E_NO_ACCESS` | Output says it could not read its source | yes |
| `E_UNGROUNDED` | Shares no distinguishing words (legacy check) | yes |
| `E_EVIDENCE_MISSING` | Too few evidence quotes (C3) | yes |
| `E_EVIDENCE_UNVERIFIED` | A quote is not in the source (C3) | yes |
| `E_CURATOR_REJECT` | The Curator judged Stage 1 invalid | yes |
| `E_RETRY_LIMIT` | Retry limit exceeded, human review | no |

**Acceptance.** Every existing bounce path passes a code (a test greps for the old free-text calls), and the tally of a fixture ledger matches.

## C2 — The rejection reaches the retry

**Problem.** The reason is written to the error log but, as far as the Registrar path shows, is not part of what the model reads on the next attempt. The model repeats the mistake with no information.

**Design.**

- In `_rgMaterialize_` (`24_RegistrarFlows.gs`), when a row is re-released after a retryable bounce, append one labelled section to the SourceText: "PREVIOUS ATTEMPT REJECTED (code): reason", at most 400 characters. This needs no flow change, because SourceText is already everything the model reads after its prompt (Stage 2's cell already carries three labelled sections).
- The section takes its share of the existing character budget; the source is cut at a line boundary by `_rgCutAtLine_` as now.
- Only retryable codes are fed back. A stale release never is.
- Behind a setting, `REGISTRAR_RETRY_FEEDBACK` (off by default). It is switched on after the prompt update in C3, so the prompt change is made once.
- Scope this sprint: the Registrar flows. The Studio input builders and `requeueStagingRows` are a follow-up.

**Acceptance.** With the setting on, a fixture row bounced for a missing key is re-released with the section present and within budget; with it off, the input is byte-identical to today's.

## C3 — Evidence quotes

**Problem.** `_rgCheckGrounded_` fails output only if it shares *none* of the draft's distinguishing words, so one shared word passes. Sources under 500 characters skip the check entirely (an earlier canary was silently routed because of that).

**Design.**

- The Stage 1 output schema gains `evidence`, an array of verbatim quotes from the source text, between 12 and 240 characters each.
- Verification, in one new function `_rgCheckEvidence_(sourceText, parsed)` shared with the Studio return harvest: normalize both sides (Unicode compatibility form, lowercase, curly quotes to straight, markdown markers removed, whitespace collapsed), then require each quote to be a substring of the source *as the model was given it*, taken from the input row, as `_rgInputSourceText_` does today, not from Drive.
- Rule: at least `REGISTRAR_EVIDENCE_MIN` (default 2) quotes, all verified. A source under 80 characters needs one. Failures bounce with `E_EVIDENCE_MISSING` or `E_EVIDENCE_UNVERIFIED`; the reason lists quote positions, never the text.
- Setting `REGISTRAR_EVIDENCE_MODE` = `off`, `report` or `enforce`. In `report` it logs what it *would* reject and bounces nothing. The `evidence` key joins the required keys only in `enforce`, so pre-change outputs are not bounced.
- The prompt has one canonical source (rule 16): change it there, regenerate the deployed constant, and have the operator re-paste into the Studio flow once, together with C2's instruction.
- The legacy word check stays as a second gate; the Curator's judgment stays as a third.

**What this does not prove.** A quote shows the output touched the source, not that its claims are right. That matches the essay's own limit (consistency, not truth), so the README says so.

**Built 2026-12-07 (sprint 7.6), report by default.** `_rgCheckEvidence_` and the mode in `24_RegistrarFlows.gs`, after the word check on each Stage 1 return; the two codes in 33; the week's tally (`REGISTRAR_EVIDENCE_TALLY`, keyed by the week's Monday) in `getRegistrarStatus` and `reportBounceReasons()`. Two changes from the design, measured against the code: the Studio return harvest in kos-personal 12 is not touched (it checks the Curator path from Drive, not Registrar Stage 1, and 12 is over its size budget), and nothing is re-pasted: the prompt's source generates `16_FlowPrompts.gs`, and the push carries it (`kos-personal/prompts/README.md`). `enforce` waits on two weeks of report counts.

**Acceptance.** Fixtures: a fabricated output sharing one word with the source is rejected; a paraphrase-only output is rejected; an output with verified quotes passes; curly-quote and whitespace differences in a quote still verify; a short source needs one quote.

## D1 — Property tests for the pure functions

New `tests/cas-ccps/calendar-properties.test.js` using a small seeded generator (no new dependency; 500 cases per property, the seed printed on failure). Invariants:

- **P1** `schoolDayBefore_(d)` is a school day, is before `d`, and no school day lies strictly between them, over random days-off sets.
- **P2** `lessonDueDay_` is a school day before the next lesson's start and not before the lesson's start, for strictly increasing starts.
- **P3** `bellScheduleFor_` always returns a known schedule; an override beats early release, which beats the rotation.
- **P4** The itinerary fit sums to the block's minutes for every lesson, schedule and block, and never yields a zero or negative block. This is the one most likely to find a real bug.
- **P5** The A1 reader never returns `NaN`, and round-trips generated Studio-format strings.

A failing property is a finding: it is fixed in the same PR when small, or recorded in the handoff with the failing seed.

## Files touched, summary

| Area | New | Changed |
| --- | --- | --- |
| A1 | `shared/sheet-time/`, generated copies, gas-lint check | `37_FlowInputBuilder.js`, kos-personal 12 and 13, `leader-hub/EmailBridge.gs`, 00 (wrapper only, smaller) |
| A2 | CAS config-report file | 00 (one allowlist line), `52_CanvasRosterImport.js` |
| A3 | none | `67_AgendaDeck.js`, `tools/cas-ccps/render-agenda-slide.js` |
| B1 | `tools/data-axioms/` | `package.json`, CI wiring |
| B2 | CAS axioms file | nightly rollout (one log line) |
| C1 | kos-personal reason-code file | `11_Registrar_CogRelay.gs`, the Studio return harvest |
| C2 | none | `24_RegistrarFlows.gs` |
| C3 | none | `24_RegistrarFlows.gs`, kos-personal 12, the prompt's canonical source and generated constant |
| D1 | calendar property tests | none |

## Rollback

A1, A3, B1, B2 and C1 are revertible as single PRs. C2 and C3 are switched off by their settings without a deploy. A2's report is read-only.
