# Sprints, December 2026

Laid out 2026-11-28 from a review of four outside proposals (other
discussions, not validated): a bugs-and-patchwork audit (11-23), a UX
sprint pack (v2, 11-25) and its revision (11-26), and a curriculum package
for course 8110. Every claim was checked against the code at `0655661`
(after #581); where a proposal and the code disagree, the code won. The
proposals themselves are not in the repo.

Rules for every item: one PR each, on the session's branch, merged on the
operator's "merge"; `npm run check` green; a file at its size budget takes
new code in a new file (07, 13, 60, kos-personal's `8_WebApp_UI.html`);
FERPA: made-up names only in tests. An item marked **needs** waits for that
decision; the rest can be built as soon as the sprint starts.

## Sprint 1 — privacy and silent failures (Dec 1–5)

| # | Item | From | Scope | Needs |
|---|---|---|---|---|
| 1.1 | **Accented names escape the family-mail redaction** | UX-010a | Done (#583). `_fmsNameParts_` drops non-ASCII letters ("José Peña" → "jos", "pe", "a"; checked); "Inés" and "Noé" leave only short words, never redacted; the redactor's word match and the leak check's capital-word backstop miss Á/Ó/É names. One folding helper (lowercase, strip diacritics) used on both sides at all six sites in 60 (`_fmsNameParts_`, `_fmsNameTokens_`, `_fmsRedact_`, the leak check, `_fmsGrounded_`, `_fmsHasAny_`), in a new file since 60 is at budget; Spanish safety terms stored folded; tests with made-up accented names. | — |
| 1.2 | **kos-personal reads Studio's text dates as nothing** | bugs audit 1 (the sites it named were wrong; these it missed) | Done (#584). `Returned_At` is written by Studio flows and parsed raw at `12_StudioReturnHarvest.gs:725` (harvested rows never pruned), `24_RegistrarFlows.gs:439` and `25_VectorDocs.gs:156`. One parser for the Studio text form ("October 20, 2026 at 3:29 AM EDT"), shared with CAS's `sheetTimestampMs_` through `shared/` or a named second-copy pair; a test. | — |
| 1.3 | **Column numbers where names exist** | bugs audit 3 | Done: #585; milestone 4 counts in the SCR retry since #586 (the operator's answer). | — |
| 1.4 | **The student page's Ledger read, bounded** | bugs audit 2 | Done (#587). Each page view reads five whole tabs, nothing cached. Its four Ledger reads now stop at `LEDGER_COL_COUNT`, and the page logs `[S13] page data: <ms> ms, <n> cards` (counts only), so the next step is measured. | — |

**Operator, this sprint:** open the Student Dashboard once after the push
and read its run-time line (Executions, `[S13] page data`); run
`checkCasServerSignIn()` (parked list).

## Sprint 2 — students and families, small (Dec 8–12)

| # | Item | From | Scope | Needs |
|---|---|---|---|---|
| 2.1 | **Word count on the warm-up answer box** | UX-006 (the revision dropped it wrongly) | Done: the answer box counts words live against the rubric's 30, as the reply box counts against 10; 13's page is three lines shorter. | — |
| 2.2 | **Don't lose unsaved writing** | UX-005 (guard only) | Done (#589); the live check is pending: leaving asks first while a warm-up answer, reply or reflection holds typed, unsaved text. No browser storage. Whether the browser shows the question inside Apps Script's frame can only be seen live: the operator checks it after the push. | Live check |
| 2.3 | **Student domains** | UX-001 | Done: one domain, `ccpsnet.net` (the operator). The "7 digits @ccpsnet" comments were right. The gap was mail: students write from their account, which the sentinel took for staff (unsigned mail was missed) and the RTP's search didn't exclude. The sentinel now treats a student account as a student sender (60b), and the RTP skips one unopened. | — |
| 2.4 | **Last week's parent report** | UX-012 (reduced) | Done: a student's page builds last week's report on request (36b, 36c) and logs its copy under last week. A past week's report now stops at that week's Sunday (29's `windowEnd`). The recipient stays blank by design. | — |

**Operator, this sprint:** `reportWarmUpReadingLevel()` about 12-12 and
the regenerate decision.

## Sprint 3 — needs decisions from Sprints 1–2 (Dec 14–18)

| # | Item | From | Scope | Needs |
|---|---|---|---|---|
| 3.1 | **A family contact log** | UX-013 | Done: a student's page logs each contact (date, how, with whom as free text, a note) to the Ledger's `FamilyContactLog` (83, 83b); RECORD in 57's schedule; only the teacher's own students and contacts. | — |
| 3.2 | **Waiting family threads stay visible** | UX-011 | Done: a thread waiting on the teacher stays listed up to 30 days (the log's limit, with a line saying so), with its age; archiving or a contact logged with that family afterwards closes it (CLOSED BY A LOGGED CONTACT). The week's figures stay on 7 days. | — |
| 3.3 | **SCR retry thresholds, previewed** | UX-009a | Done, in the Ledger (the operator, 11-28): Admin Controls › 🎯 Preview Re-Rating Thresholds shows `previewScrRetryThresholds()`' counts in a dialog, beside `_CONFIG` where the thresholds are set. | — |
| 3.4 | **Student page caching** | bugs audit 2 | Only if 1.4's run time says so. | 1.4's measurement |

## Sprint 4 — kos-personal (January, after the break)

kos-personal is "maintenance" in the plan; these need the operator's go.

| # | Item | From | Scope | Needs |
|---|---|---|---|---|
| 4.1 | **Data quality in the web app** | UX-016 + UX-018 | Done (the operator's go, 11-29): `getDataQuality()` (32) runs the primer's `_primerDataQuality_` once per page load, feeding a "Needs you" item and a banner over Topic focus (32b). Not inside `getVectorState()`. The build_state "telemetry" is out: the code documents it as made up. | — |
| 4.2 | **The Cog Review in the advisor panel** | UX-019 (premise outdated by #574) | Done: the manual review is retired (the operator, 11-29): its start, the 2-hourly auto-start and both buttons deleted; the panel shows the draft, its SMP_REVIEWS status and each advisor's role. | — |
| 4.3 | **Pin to Core asks what to protect; webhook copy** | UX-020 items 2–3 | Done (the operator's go, 11-29): a "fact to protect" box by each pin button, sent to `pinThemeToCore` (kept as text, up to 300 characters); the webhook copied with a `?secret=` placeholder. No two-column layout. | — |
| 4.4 | **A routine-tasks sidebar in the Ledger** | UX-014 | Done: Admin Controls › 🗒 Routine Checks (10b, 10c) runs the operator's list (11-29) in order: morning, weekly, after a push; each only reports or previews, from a fixed list; no approval code reaches it. | — |

## Parked

- **UX-010b, a home-language column.** New student data that can imply
  English-learner status: the operator decides first.
- **UX-004, a personalization cue on warm-ups.** #572's connection
  sentence already shows; as defined the cue would be on for almost every
  student. Rework or drop.
- **UX-021, LeaderHub ↔ CAS.** Waits on `checkCasServerSignIn()`. If it
  fails, the feature is retired by deleting it, not relabeled.
- **D20 and the 8110 package.** On hold. Kept as source material, not in
  the repo. When D20 resumes, after Phase A:
  - The registry CSV and tiers go in nearly as they are (the same 101 IDs
    agree across the package).
  - The rubric standards and questions are templated, not VDOE's: rebuild
    them from VDOE's 8110 record.
  - The lesson plans need the builder's alignment-line and day-heading
    format, or a `lesson8110` parser.
  - Its 24 prompts go back to draft for the teacher's approval.
  - The pacing file and parts drafts are redone in the repo's shapes.
- **For D20's row:**
  - "Marketing Exploration" contains "marketing", so it would resolve to
    8175 unless the course list names 8110 first with its own word.
  - The two-course assumptions are much wider than the package's four:
    00's pacing columns and CTSO map, 31, 51's counts, 55's seed, 13's demo
    data, the generated files, and the builders in `tools/cas-ccps`.

## Not pursued, and why

| Item | Why |
|---|---|
| UX-002, UX-015, UX-017 | Already built (menus, school config, the failed-rows list and requeue). |
| UX-007, a tablet breakpoint | The student page is capped at 700 px, single-column on a tablet already; ARIA is present. |
| UX-008, a morning drawer | The waiting strip, the "done for you" line and the overnight email already do it, and 07 can't reach 34b/34c's project. |
| UX-022, co-advisor badge | LeaderHub is on hold; nothing records a last sync to show. |
| The revision's "14 stale size budgets" chore | An artifact of a snapshot with no git history; gas-lint is clean. |
| `meta_README.patch` | Doesn't apply; describes the unrevised scope. |
| Bugs audit 4–6 | Function sizes were mismeasured (`createSubPlanDoc_` is 35 lines, not 603); `formatDate_` is an allowed pair; the drive-tools copies aren't deployed; the eight deploy markers are two-line wrappers by design; the per-cell writes are capped. |
| Bugs audit 1's named sites | Every column it named is written by Apps Script as a date; only kos-personal's Studio-written columns (1.2) can hold text. |
