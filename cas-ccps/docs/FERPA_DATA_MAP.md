# FERPA Data Map

**What this document is:** a complete inventory of every sheet/tab in cas-ccps
that holds student-identifiable information — what fields it holds, why it's
collected, who/what can access it, and (where decided) how long it's kept.

**Why it exists:** cas-ccps's own README states the system is FERPA-scoped,
but until this document, no single place inventoried what student data
actually lives where. This closes that gap (Say/Do Ledger cas-ccps finding
#5). It is a companion to, not a replacement for, the general compliance
statement in `docs/SYSTEM_ARCHITECTURE.html`'s Security Model section —
the two are now the canonical compliance-reference pair. (This document
used to describe itself as a companion to `docs/KOS_Guide_IT__Admin_Security.pdf`
instead — that PDF was later investigated and confirmed to describe an
entirely different, abandoned pre-v8 architecture never carried into the
live system, and has been archived; see `README.md`'s note on this.)

## Retention schedule (adopted 2026-10-13, pending district confirmation)

The operator adopted this schedule on 2026-10-13. **The district records
officer still has to confirm it against the Library of Virginia's General
Schedule GS-21 (public school divisions)**; every period is a Script
Property, so a confirmed period is set without a code change. The schedule
lives in `scripts/57_RetentionSchedule.js`, and `checkRetentionSchedule()`
reports, per record, how many rows are past their period and how many of
those are archived (counts only; it changes nothing; a missing date
column is named). `previewRetentionDisposition()` is the dry run of a
disposition: per record, the rows it would remove (past, and archived
where the tab has an archive marker) and the Docs that go with them, and
the rows it can't decide yet. It deletes nothing. It saves what it found
(per record: the cutoff and the counts, no row content) as the pending
disposition and logs the code that approves it. `applyRetentionDisposition()`
(2026-10-28) is the disposition itself, run only once the operator has
set `RETENTION_DISPOSITION_APPROVE` to that code (below).

Periods are counted in whole school years after the year ends, with the
same August start the dashboards use (`_retentionCutoff_()` in
`00_SharedConfig.js`). On 2026-10-13, a 5-year record from 2020-21 or
earlier is past; a 1-year record from 2024-25 or earlier is past.

| Tier | Period | Records | Script Property |
|---|---|---|---|
| Record: what a grade, a rating decision or a disclosure rests on, and the student's own work | 5 years | `Ledger`, `StudentAssignments`, `StudentDocRegistry`, `EvaluationLog`, `ReflectionLog`, `PartUnlocks`, `FormSnapshots` (and the snapshot doc each row names), `TurnInCodes`, `TurnInChecks`, `TurnInOverrides`, `TurnInCanvasRuns`, `FamilyContactLog`, `StudentHomeLanguage`, `ResultCorrections`, `WarmUpScoreChanges` | `LEDGER_RETENTION_YEARS` |
| | 5 years | `CompetencyEvidence` | `COMPETENCY_EVIDENCE_RETENTION_YEARS` |
| | 5 years | `SCRDecisionLog` | `SCR_RETENTION_YEARS` |
| | 5 years | `ParentReportLog` | `PARENT_REPORT_RETENTION_YEARS` |
| Working data: queues, Flow inputs and profiles | 1 year | `WarmUpQueue` | `WARMUP_QUEUE_RETENTION_YEARS` (was 5 years) |
| | 1 year | `StudentProfiles`, `WarmUpRegistry`, `WarmUpTextBox`, `WarmUpResponses`, `SCRSuggestions`, `FlowInput`, `Flow3Input`, `Flow4Input`, `Flow5Input`, `ReviewQueue`, `STAGING_PIPELINE`, `TalkRequests` (until D-B decides its tier) | `WORKING_DATA_RETENTION_YEARS` |
| Student Docs | with their row | A student's workspace Doc follows its `Ledger` row; a warm-up Doc follows its `WarmUpQueue` row. Feedback posted as comments (`FEEDBACK_AS_COMMENT`) is part of the Doc and goes with it; the Teacher Dashboard's feedback history (`90_FeedbackHistory.js`) reads those comments live for the student's own teacher and keeps no copy | — |

Kept on their own rules, outside the schedule: `WritingAlerts` (96: kept until
the division names a period; nothing deletes a row), `StudioConfig` and `Flow2Drift`
(39b, 2026-11-16: what Studio runs and the daily probe's results on fixed
fixture text; no student data, kept as the system's own record), `WarmUpGoals` (80: each teacher's warm-up
goal per term, one row per change; no student data, kept as the record of
what each grade was measured against), `WarmUpFlowReturn` (harvested
rows deleted after 14 days by `41`), `TurnInCheckInput` and
`TurnInCheckReturn` (Flow 6, `72`: an input row's copy of the answer is
removed once its check is done, and finished rows of both are deleted after
14 days), the Family Mail Sentinel tabs (below),
Flow 2's reading copies (37d: trashed when the check ends, below),
the CAS attention signal (overwritten every run), the `Measures`,
`FlowMeasures` and `TalkMeasures` tabs (counts only, eight weeks, rewritten every run), and the
Canvas gradebook exports (deleted after enrolling).

**No rule yet** (found 2026-12-24): the `WarmUpReadingLevel` log and the
monthly run results Docs, both described below. Each is kept until someone
deletes it. A period for them belongs in the records officer's answer.

**Disposition.** Past its period, a row in a tab with an archive marker
(`Ledger`, `CompetencyEvidence`, `SCRDecisionLog`, `ParentReportLog`,
`WarmUpQueue`) is archived automatically by the health checks, as below.
Nothing is deleted automatically. Deletion is a separate step the operator
approves after reviewing what is past its period:
1. Run `previewRetentionDisposition()` and read its report.
2. Set the Script Property `RETENTION_DISPOSITION_APPROVE` to the code the
   report gives.
3. Run `applyRetentionDisposition()`. It removes only the rows the report
   named, and refuses the whole run if:
   - the code doesn't match;
   - the approval is more than 7 days old;
   - a period changed;
   - the list of approved rows was changed.

   The report names each row by a fingerprint (a SHA-256 of its cells, no
   content), kept in the Ledger's `DispositionPending` tab, and the code
   covers that list (since 2026-10-31, KOS Audit Docket IV: an approval
   used to be a count per record, so rows that became removable between
   two runs could go under it). A run holds the script lock while it reads
   and removes rows. A row that became removable after the report, or
   changed since, is left for the next report and counted in the run's
   log line.

A removed row's Doc (a Ledger row's workspace Doc, a `StudentDocRegistry`
Doc, a warm-up Doc) goes to the Drive trash first, where it is recoverable
for 30 days. A row whose Doc can't be trashed is kept. A run removes at most
1,500 rows: run it again until it says done, which clears the approval and
the `DispositionPending` list. Each
run writes a `DispositionLog` row per record: the time, the approval code,
the record, its cutoff, rows removed, Docs trashed, and rows kept. Counts
only; it holds no student data.

The history below is how each archive pass came to exist; where it says
"default 5 years, unconfirmed", the table above is now the schedule.

**Retention policy — partially defined: `SCRDecisionLog`, `Ledger`,
`CompetencyEvidence`, `ParentReportLog`, and `WarmUpQueue`.** No other tab has an
archive pass: its rows past their period are removed only by the approved
disposition above. `SCRDecisionLog` — the one tab with an
actual VDOE/Perkins legal retention obligation — was the first exception,
built as Say/Do Ledger cas-ccps Extension 3: a configurable
`SCR_RETENTION_YEARS` Script Property (default 5 years, **still unconfirmed
against a primary source** — direct confirmation with VDOE/central-office
records staff remains outstanding) drives an automated archival routine
(`_archiveExpiredScrDecisions_()` in `30_SCRSuggestionEngine.js`) that flips
a row's `archive_status` column to "ARCHIVED — pending disposition review"
once it's older than the configured window — run automatically once a day
at or after 5 a.m. by the overnight check (`overnightArchiveDaily_()` in
`34c_OvernightHealth.js`, since 2026-11-20; before then by the retired 6 a.m.
`autoHealthAlert()`), or when an admin runs `runSystemHealthCheck()` on
demand. This never deletes anything: a
row is removed only when a person approves it, through
`applyRetentionDisposition()` above. A new
admin-triggered "📤 Export SCRDecisionLog for Audit" menu item
(`exportScrDecisionLogForAudit()`) shares an audit export directly with
specific central-office accounts, restricted to the admin's own school domain.

**`Ledger`** (external product review, Finding 6, "this quarter" scaling
fix) got the same treatment, extended: a configurable
`LEDGER_RETENTION_YEARS` Script Property (default 5 years, **also
unconfirmed against any real district/legal retention schedule for
assignment records specifically** — no primary source has been checked for
this any more than one had been checked for SCR ratings when that default
first shipped) drives `_archiveExpiredLedgerRows_()`
(`10_AdminRecoveryPanel.js`), run on the same daily/on-demand triggers as
the SCRDecisionLog archival above. It reuses the Ledger's own pre-existing
`Status` column value "ARCHIVED" — the same value the manual, admin-triggered
"📦 Archive a Completed School Year" menu item (`archiveCompletedTerm()`) already
writes, and the same value `13_StudentDashboard.js` already excludes from
a student's own dashboard — rather than adding a second, parallel
archive-flag column. Only rows already in a terminal status
(`COMPLIANT`/`ACTIVE`/`COMPLETE`) are eligible; an `ERROR`-prefixed row is
left alone for admin review, same as `archiveCompletedTerm()`'s own rule.
Never deletes anything, same as SCRDecisionLog's archival. A new
`♻️ Reactivate an Archived School Year` menu item (`reactivateArchivedTerm()`) is
the genuinely missing half this extension had lacked until now: it sets a
school year's `ARCHIVED` rows back to `ACTIVE` (both menu items take a
whole school year, like `2627`, never a single marking period) (the original
`COMPLIANT`/`ACTIVE`/`COMPLETE` distinction is not recoverable through the
round trip — every reactivated row becomes `ACTIVE`).

**`CompetencyEvidence`** (KOS/CAS roadmap synthesis 2.2, "explicit
archive/hibernate state") got the same retention treatment as the two tabs
above, closing the one gap this document used to flag as having no
mechanism at all: a configurable `COMPETENCY_EVIDENCE_RETENTION_YEARS`
Script Property (default 5 years, **also unconfirmed against any real
district/legal retention schedule** — same open question as the two
defaults above) drives `_archiveExpiredCompetencyEvidence_()`
(`30_SCRSuggestionEngine.js`), run on the same daily/on-demand triggers as
the other two. It adds a new `archive_status` column (self-healing on a
tab created before this extension existed) rather than reusing `Ledger`'s
`Status`-column pattern, since CompetencyEvidence has no existing status
lifecycle of its own to overload — same reasoning `SCRDecisionLog`'s own
dedicated `archive_status` column already established. `aggregateEvidence_()`
excludes archived rows from SCR suggestion computation, the same way
archived Ledger/SCRDecisionLog rows are already excluded from their own
live reads. Never deletes anything.

Deliberately plain `"ARCHIVED"`, not SCRDecisionLog's `"ARCHIVED — pending
disposition review"` — that wording is a legal-hold state for the actual
retained SCR decision record, intentionally not meant to be casually
reversed. CompetencyEvidence is upstream working evidence, not the
retained decision itself, so it gets a real way back: a new
`♻️ Reactivate Competency Evidence` menu item
(`reactivateCompetencyEvidence()`) clears `archive_status` back to blank
for a given student's rows, for a reopened case (an appeal, a corrected
record). SCRDecisionLog deliberately has no equivalent reactivate action —
its archived state is a disposition hold, not a hibernate state.

The Teacher Dashboard's class map (`84_ClassMap.js`, since 2026-11-29) is a
view of CompetencyEvidence, not a new record: each of the teacher's own
students against each competency with evidence this school year, computed
on request, shown to the authorized teacher only (`_isAuthorizedTeacher_()`),
never stored. Archived rows are left out, as everywhere.

For the working-data tabs with no archive marker, the schedule above sets
the period and `checkRetentionSchedule()` reports what is past it. Nothing
marks those rows: once past their period they are in
`previewRetentionDisposition()`'s report, and `applyRetentionDisposition()`
removes them when you approve it.

---

## Student-identifiable tabs

**Finding one student's records** (2026-12-27): the Teacher Dashboard's
📇 Student records (`57b_StudentRecords.js`) counts the student's rows in every
tab below, with dates and a link to each of their files, and searches the
spreadsheet's other tabs for their account. The teacher only, for an account
with their work on the Ledger. Nothing is written or copied. It says for every
student alike that it doesn't count `WritingAlerts`, so its page can't show
whether there is one, and names what else is outside it: email, the Family Mail
Sentinel's sheet, Canvas and downloads, LeaderHub. A new tab here fails
`student-records.test.js` until it is counted or named as holding no student.

### Ledger
*Central spreadsheet, all teachers*

| | |
|---|---|
| **Fields** | Timestamp, GoogleID (student's district **email**, not a Google account ID — see note below), ConfigID, FileID, StudentName, Block, ClassName, TeacherName, TeacherEmail, Subject, CourseName, Period, Status, SubmissionTS, Notes, LastEval, AdminFileURL, StudentFileURL, AcademicYear; then four turn-in score columns (suggested score, final score, decided by, decided at) from a review that is retired: nothing writes them now, and older values stay; then the latest evaluation's CheckCount, LastResult, FirstPassedAt and LastSuggestedScore (`LEDGER` in `00`) |
| **Why collected** | The system-of-record for every assignment: who submitted what, when, to which teacher, with what evaluation outcome. Every other tab in cas-ccps traces back to a Ledger row. |
| **Written by** | Scripts 02 (intake, from the form or from 52's Canvas roster import, both through `intakeStudent_()`; `SCHEDULED` for a doc made ahead), 03 (status as evaluations close), 13 (SubmissionTS on Submit), 37 (the evaluation result columns), 94b (the teacher's change to an AI result: LastResult and FirstPassedAt; when work marked Done goes back to Revise, also Status, and SubmissionTS back to the check's time), 52 (Period, when a period is relabeled), 58 (`SCHEDULED` to `ACTIVE` at release), 10 (manual `archiveCompletedTerm()` and automatic `_archiveExpiredLedgerRows_()` — both only ever set `Status` to `ARCHIVED`, never any other field). The turn-in gate (04) that also wrote it was retired on 2026-10-10. |
| **Read by** | Scripts 03, 07 (Teacher Dashboard), 10 (Admin Recovery Panel), 13 (Student Dashboard), 23, 24, 29, 30, 33, 36, 37, 52, 58 |
| **Visible to** | The student's own teacher (Teacher Dashboard, gated by `_isAuthorizedTeacher_()`); the student themselves (Student Dashboard, own row only); admin (Admin Recovery Panel) |
| **Retention** | `LEDGER_RETENTION_YEARS` (Script Property, default 5, unconfirmed — see above) via `_archiveExpiredLedgerRows_()`, run automatically on every daily health check and every on-demand admin health check. A `COMPLIANT`/`ACTIVE`/`COMPLETE` row past the window gets `Status` set to `ARCHIVED`; `ERROR`-prefixed rows are left for admin review. Actual deletion is never automatic. |

> **Naming note:** the column labeled `GoogleID` throughout this codebase (here and in every tab below) is populated with the student's district **email address**, not a separate Google account identifier. There is no non-PII stable student ID anywhere in cas-ccps today — a fact that matters for the Bonus-2 fix below.

### StudentAssignments
*Central Ledger tab*

| | |
|---|---|
| **Fields** | StudentConfigID (the student's workspace ID, the Ledger's ConfigID), GoogleID (district email), AssignmentConfigID (the TeacherMatrix assignment, e.g. `CAS-S1-U1-8175`), RecordedAt. No names. |
| **Why collected** | The Ledger's ConfigID is the student's own workspace ID, so nothing recorded which assignment a workspace belongs to. Without it the roster import re-enrolled students on every re-run and Flow 2's input builder could not find a real student's rubric. |
| **Written by** | `intakeStudent_()` (02), one row per workspace; `repairRosterDuplicates()` (52) for workspaces made before the tab existed. |
| **Read by** | 37 (`buildFlowInputRows`, the TeacherMatrix lookup) and 52 (who is already enrolled). |
| **Visible to** | Whoever can open the Central Ledger: the same people as the Ledger. |
| **Retention** | Kept with the Ledger. A row whose Ledger row is archived is harmless and isn't read for anything else. |

### Measures
*Central Ledger tab (2026-11-01)*

| | |
|---|---|
| **Fields** | Per course and week: counts of Flow 2 results by kind and of submissions never returned, the failure rate, Submit-to-feedback minutes (median, slowest tenth), drafts per student per lesson (mean, most), warm-ups delivered and answered. No names, emails, file IDs, ConfigIDs or student text. |
| **Why collected** | Whether Flow 2 is reliable enough to split more lessons into parts (D8), and how long students wait. |
| **Written by** | `evaluationHealth_()` (69), rewritten whole by `reportEvaluationHealth()` and once a day by the overnight email (34c). |
| **Read by** | The operator. |
| **Visible to** | Whoever can open the Central Ledger. |
| **Retention** | Holds only the last eight weeks; each run replaces it. Aggregates, not student records. |

### FlowMeasures
*Central Ledger tab (2026-11-08)*

| | |
|---|---|
| **Fields** | Per CAS Studio flow (1, 2, 3, 4, 6) and week: counts of jobs sent, Studio runs, retries, returned, applied, set aside, never returned and waiting; the failure rate; minutes from sent to returned (median, slowest tenth); Flow 3's warm-ups sent as the teacher's own question; Flow 6's ADDRESSES, NOT_YET, CHECK_FAILED and codes by check and by grant (labelled engagement). `—` where a flow doesn't record a number. No names, emails, file IDs, ConfigIDs, queue or check IDs, or student text. |
| **Why collected** | Whether each flow is reliable, and whether Studio's daily run quota covers parts' extra runs (D8). |
| **Written by** | `flowMeasures_()` (69b), rewritten whole by `reportEvaluationHealth()` and once a day by the overnight email (34c). |
| **Read by** | The operator. |
| **Visible to** | Whoever can open the Central Ledger. |
| **Retention** | Holds only the last eight weeks; each run replaces it. Aggregates, not student records, so not in the retention schedule (57). |

### EvaluationLog
*Central Ledger tab (2026-10-23)*

| | |
|---|---|
| **Fields** | EvaluatedAt, ConfigID (the student's workspace ID), StudentFileID (their workspace Doc), Attempt, Result (`PASSED`, `NEEDS_REVISION`, or an `ERROR_` harvest failure), SubmittedAt, WaitMinutes, SuggestedScore; since 2026-11-16 what made the result: CodeVersion (the deploy commit), PromptVersion and PromptHash (hashes, never the prompt), RunCheck, ModelReported (the model's own name for itself), ModelConfigured (the model the operator's `StudioConfig` record names). No names, no emails, no student writing, no feedback text. |
| **Why collected** | The Ledger keeps only the latest result and a count, so each check's wait and a student's sequence of attempts were lost. Waiting on feedback is friction that teaches nothing; this is how it's measured. |
| **Written by** | `harvestFlowInputResults()` (37), one row per Flow 2 result, appended only. |
| **Read by** | `evaluationHealth_()` (69, since 2026-11-01), for counts, rates and minutes per course and week in the `Measures` tab and one line of the overnight email; and `flowMeasures_()` (69b, since 2026-11-08), for Flow 2's minutes from sent to harvested in `FlowMeasures`. No identifier leaves it. |
| **Visible to** | Whoever can open the Central Ledger: the same people as the Ledger. |
| **Retention** | `LEDGER_RETENTION_YEARS`, with the Ledger (counted in `checkRetentionSchedule()`). No archive marker; deletion is the operator-approved disposition, as for every record. |

### ReflectionLog
*Central Ledger tab (2026-10-24)*

| | |
|---|---|
| **Fields** | SubmittedAt, GoogleID (district email), ConfigID (the student's workspace ID), StudentFileID (their workspace Doc), Kind, FrameID and CompetencyID (which question), Question (as asked), **Answer: the student's own words**, one row per answer. No names. |
| **Why collected** | The process reflection on Submit (`REFLECTION_ON_SUBMIT`, `archive/2026-27-Q2/meta/STUDENT_WORK_PLAN_2026-10.md`): how a student worked and what they weighed, kept together so it can build their context across assignments (operator's decision, 2026-10-24). This is the first student writing kept in the Ledger outside WarmUpQueue: the work itself still stays only in the student's Doc. |
| **Written by** | `submitMyWork()` (13), before the work is queued, written as plain text (never a formula). |
| **Read by** | 13 (which questions the student has already answered), 37 (`buildFlowInputRows`: the submission's answers go into that FlowInput row's `PromptText` for Flow 2, and back to the student as a comment on their Doc) and, since 2026-11-01, 29 (the weekly run copies each week's questions and answers into the student's Student Context doc, under "What you said when you submitted"). |
| **Visible to** | Whoever can open the Central Ledger: the same people as the Ledger. Studio's Flow 2 sees one submission's answers in its prompt. The student sees their own answers as a comment on their Doc; the teacher, who can comment on the Doc, sees that comment too. Since 2026-11-01 they are also in the student's Student Context doc: the student (view-only, their own doc) and the teacher (the Teacher Dashboard's student page) read them there. |
| **Retention** | With the student's work (the operator, 2026-10-24): `LEDGER_RETENTION_YEARS`, as their workspace Doc follows its Ledger row (counted in `checkRetentionSchedule()`). The comment on the Doc goes with the Doc. |
| **Portfolio** | The student's own writing, so it belongs to the portfolio they take at graduation (`archive/2026-27-Q1/meta/CAS_DESIGN_THREADS_2026-10-16.md`, Thread B): a copy given to the student through an export they choose, not removed from the school's records. The question each answer responds to goes with it, so the export reads on its own. Not an evaluative record: no score or flag is kept with it. |

### TurnInChecks, TurnInCodes and TurnInOverrides (S71)
*Central Ledger tabs (2026-11-07), written only with `TURN_IN_CODE_COURSES` on (off by default; Finish Setup turns it on)*

| | |
|---|---|
| **Fields** | `TurnInChecks`: CheckID, SubmittedAt, GoogleID (district email), StudentConfigID, StudentFileID, AssignmentID, Course, Kind (NOT_YET or PASSED), Milestone and Question (as asked), **Answer: the student's own words** (system text neutralized, stored as plain text), Status (`PENDING_CHECK`, `ADDRESSES`, `NOT_YET`, `CHECK_FAILED`), Reason (the check's one line, or the system's note on a failed check), DecidedAt. `TurnInCodes`: Code, GoogleID, AssignmentID, StudentConfigID, Course, Lesson, IssuedAt, How (`CHECK` or `GRANT`), GrantReason (the teacher's). `TurnInOverrides`: AssignmentKey (an assignment ConfigID such as `CAS-8177-L05`, not a student's), OpenedBy (the script owner's address), OpenedAt, Reason, Until, ClosedAt, ClosedReason: no student data. No names. |
| **Why collected** | The turn-in code (`archive/2026-27-Q2/meta/TURN_IN_CODE_PLAN_2026-11.md`, D17): completion credit in Canvas for answering one question about the feedback. The code is bound to one student and one assignment here, never by anything in the student's doc. The answer is kept apart from `ReflectionLog`, whose rows choose the next reflection questions and feed Flow 2 and the Student Context doc. |
| **Written by** | `submitTurnInAnswer()` (an answer that passes the screen), `applyTurnInVerdict_()` (the verdict, from Flow 6's harvest in `72`) and `markTurnInCheckFailed_()` (no verdict after the retries), `grantTurnInCode()` (the teacher, from the editor), and `openTurnInForAssignment()` / `closeTurnInForAssignment()` (the teacher, from the editor: one assignment opened for every student on it past its marking period). Since stage 3 (2026-11-08) the same grant, open and close also from the Teacher Dashboard's 🎟 Turn-in codes panel (`73`, teacher only), each with a required reason. |
| **Read by** | The Student Dashboard (13/71): each student sees only their own question, state and code. Flow 6 (`72`, stage 2): Apps Script copies one answer (names and numbers taken out, 40b), its question and milestone into a `TurnInCheckInput` row's `PromptText`; Studio's Gemini step reads that one cell and returns a verdict and one sentence to `TurnInCheckReturn`. The CAS attention signal and the overnight email count failed checks (counts only). The Teacher Dashboard's Turn-in codes panel (`73`, teacher only): the teacher's own students' failed and not-yet answers (with the answer text, the question, the milestone and the check's reason), their codes, and the open overrides. The Canvas check (`74`) reads `TurnInCodes` to match a pasted code to its owner. |
| **Visible to** | Whoever can open the Central Ledger: the same people as the Ledger. |
| **Retention** | `LEDGER_RETENTION_YEARS`, with the Ledger (counted in `checkRetentionSchedule()`). The answers are the student's own writing, like `ReflectionLog`. Code and answer counts are never evidence of learning (the plan's standing rules). |

### Canvas submissions ZIP, the Canvas check's outputs, and TurnInCanvasRuns (S74)
*Teacher's own Drive folder; Central Ledger tab (2026-11-08), D17 stage 3*

| | |
|---|---|
| **Fields** | The **submissions ZIP** is Canvas's own download: one file per submission, named `<sortable name>_[LATE_]<SIS ID>_text.html`, each holding the assignment title, the student's name and their typed text. The teacher drops it on the Teacher Dashboard's Check Canvas tab (`74b`), which sends it to `74_TurnInCanvasCheck.js` for the run; it is read in memory and never saved in Drive. `74` reads the SIS ID from the file name and the turn-in code from the text; **the name in the file name and the heading's name are never matched on, logged, shown or stored**, and no student text is kept. The **report** (a Google Sheet) lists each submission's student as the Teacher Dashboard shows them (the Ledger's name and period; an unmatched file by its SIS ID), its result and a note. The **upload CSV**, made only when the teacher drops a gradebook export too, copies the export's identity columns (Student, ID, SIS User ID, SIS Login ID, Section) and one assignment column: full points for a valid code, blank otherwise. `TurnInCanvasRuns`: RunAt, RunBy (the teacher), AssignmentID, CanvasColumn (the gradebook column's header), Files and one count per result, Stopped: no student data. |
| **Why collected** | Completion credit in Canvas for a valid turn-in code (`archive/2026-27-Q2/meta/TURN_IN_CODE_PLAN_2026-11.md`, D17). The run row records what an uploaded grade rests on. |
| **Written by** | Canvas's Download Submissions saves the ZIP to the teacher's computer; the teacher drops it (and, optionally, the export) on the panel. `74` writes the report and the upload CSV into the teacher's folder (`TEACHER_FOLDER_ID`, else My Drive) and one `TurnInCanvasRuns` row. |
| **Visible to** | The ZIP: the teacher, on their own computer. The report and the upload CSV: the teacher, in their own Drive. `TurnInCanvasRuns`: whoever can open the Central Ledger. Nothing goes to Canvas until the teacher uploads the CSV. |
| **Retention** | The ZIP holds students' work and names: the panel asks the teacher to delete it after the run from the computer's Downloads folder, where Canvas's Download Submissions saves it. The report and the upload CSV are the teacher's files. `TurnInCanvasRuns`: `LEDGER_RETENTION_YEARS` (counted in `checkRetentionSchedule()`). |

### Canvas gradebook exports and CanvasSectionMap (S52)
*Teacher's own Drive folder; Central Ledger tab*

| | |
|---|---|
| **Fields** | The exports are Canvas's own gradebook CSVs and hold names, logins and grades. `52_CanvasRosterImport.js` reads only Student, SIS Login ID and Section, ignores every grade column, and writes nothing from them but the Ledger row `intakeStudent_()` writes for any enrolled student. `CanvasSectionMap` holds Canvas section names and class periods: no student data. |
| **Why collected** | Enrolling a class roster: the way a student gets a Ledger row. |
| **Written by** | The teacher uploads the exports; S52 adds section names to `CanvasSectionMap`. |
| **Visible to** | The exports: the teacher, in their own Drive. They are read by `52_CanvasRosterImport.js` in the Central Ledger project, which runs as the teacher (from the `TEACHER_FOLDER_ID` folder if set, otherwise any matching CSV the teacher owns). Since 2026-10-22 the execution log counts invalid accounts and failures by section and prints no SIS login or name. |
| **Retention** | The exports are the teacher's files; delete them after enrolling, or after the Canvas check (S74, above), which reads the same exports' identity columns and Points Possible row. Nothing else is kept. |

### PeriodOverride (S52)
*Central Ledger tab*

| | |
|---|---|
| **Fields** | student_account (district email), period (a class period label, e.g. `3-Odd`). No names, no grades. |
| **Why collected** | A period whose groups share one Canvas section (period 3's odd-day and even-day groups) can't be read from the export; this tab says which group a student is in, so enrollment, the nightly rollout and relabel put them in the right period. |
| **Written by** | `seedPeriodOverrides()` (52), from the Ledger's own Period column; the teacher, for a student who joins later. |
| **Read by** | 52 (`enrollCanvasRoster_`, which the rollout in 58 also runs, and `applyPeriodRelabel()`). |
| **Visible to** | Whoever can open the Central Ledger: the same people as the Ledger. The execution log shows counts per period, never accounts. |
| **Retention** | No date column, so not in the retention schedule (57). It holds the same fact as the Ledger's Period column and is good for one school year: clear it when the year ends (`meta/RUNBOOK.md`, "The end of the school year"). |

### Unenrolled (S52c)
*Central Ledger tab*

| | |
|---|---|
| **Fields** | StudentAccount (district email), Course (a course code, e.g. `8175`), UnenrolledAt, By (the teacher's address). No names, no grades. |
| **Why collected** | A student who leaves a course keeps their records; this tab says the nightly rollout, enrollment, part unlocks and the warm-ups should leave them out of that course. |
| **Written by** | The teacher, from ⚙️ Admin Controls › Unenroll a Student from a Course (52); Re-Enroll deletes the row. |
| **Read by** | 52c (`unenrolledSet_`), for 52, 58, 68, 24 and the Teacher Dashboard's Unenrolled label (07). |
| **Visible to** | Whoever can open the Central Ledger: the same people as the Ledger. The execution log and RolloutLog show counts, never accounts. |
| **Retention** | Good for one school year, like PeriodOverride: clear it when the year ends (`meta/RUNBOOK.md`, "The end of the school year"). Not in the retention schedule (57). |

### CanvasIdBridge (S52d)
*Central Ledger tab*

| | |
|---|---|
| **Fields** | Account (district email), SisUserId and CanvasId (Canvas's numbers for that student, from the gradebook export), UpdatedAt. No names, no grades. |
| **Why collected** | Canvas names a submission's file by the SIS User ID, which is not the student ID in the school account; this tab lets the Canvas check (74) match a file to its student with the submissions ZIP alone. |
| **Written by** | The nightly rollout (58) and `refreshCanvasIdBridge()` (52), from the newest gradebook export of each course; a gradebook export dropped on the Teacher Dashboard's Check Canvas tab (74). |
| **Read by** | 52d (`canvasIdBridgeIndex_`), for the Canvas check (74). |
| **Visible to** | Whoever can open the Central Ledger: the same people as the Ledger. The execution log shows counts, never accounts or IDs. |
| **Retention** | Good for one school year, like Unenrolled: clear it when the year ends (`meta/RUNBOOK.md`, "The end of the school year"). Not in the retention schedule (57). |

### StudentProfiles
*Teacher-scoped, one row per student per teacher*

| | |
|---|---|
| **Fields** | Student email, student name, "GoogleID" (= email), teacher email, period, competencies addressed, competency gaps, evaluation signals (extracted strengths/gaps + a plain-language note), warm-up scores, extra-credit count, average engagement score, last-updated, shadow matrix (per-unit confidence/archetype model), current unit |
| **Why collected** | Powers warm-up personalization (Flow 3) and the Teacher Dashboard's warm-up-readiness panel — the system's one real "gets smarter about this student over time" mechanism. |
| **Written by** | `updateAllStudentProfiles()` (Script 23), nightly 3am |
| **Read by** | `getStudentProfileSnapshot_()` and `buildShadowMatrixSummary_()` (Script 23), Script 25, Script 33 |
| **Visible to** | The student's own teacher (Teacher Dashboard warm-up-readiness panel and per-student shadow-profile view); Studio Flow 3 (via a redacted snapshot — see Bonus 2 below) |
| **Retention** | Working data, 1 school year after the year ends (`WORKING_DATA_RETENTION_YEARS`; see the retention schedule above), dated by last-updated. Reported by `checkRetentionSchedule()`; no archive marker. |

### LessonContext / AlignmentLog
*Teacher-authored, or drafted from the pacing guide by `buildUpcomingLessons()` (51); class-level — no student PII*

Lesson plans and competency-coverage logs. Included here only to confirm they
were checked and contain no student-identifiable fields — teacher email is
the only person-identifying column in either tab.

### Lesson Frame Document (S27)
*Teacher-authored, class-level — no student PII, but a new Drive artifact*

The `LessonContext`/`AlignmentLog` entry above only vouches for the two
spreadsheet tabs — Script 27 (`27_LessonFrameGenerator.js`) creates a
separate artifact from the same data: a Google Doc compiled synchronously
during `onLessonContextSubmit_()`, containing the lesson's learning
objective, activity description, prior-lesson connection (when provided),
and competency-alignment text (pulled from `CompetencyRubrics`). Same
person-identifying surface as its source rows — teacher email only, in the
title and `ReportRegistry` row, no student data anywhere in the doc's
content.

| | |
|---|---|
| **Fields** | The Doc's body text (objective/activity/prior-connection/competency-alignment prose, plus a fixed warm-up placeholder — never real student content); `ReportRegistry` gains a row (`docId`, `docUrl`, `teacherEmail`, `generatedAt`, `reportType: "LESSON_FRAME"`) via the same `registerReport_()` used by Script 26's alignment reports |
| **Written by** | Script 27, called from Script 22 immediately after successful alignment logging (not for the lessons Script 51 drafts, which pass `noFrame`: script 66's lesson doc replaced it) |
| **Read by** | The teacher, via the Teacher Dashboard's `window.open()` hook (`07_TeacherDashboard.js`) once `frameDocUrl` is non-null |
| **Visible to** | The doc lives in `cfg.teacherFolderId` (or Drive root if unset) — same Drive-sharing surface as every other generated report doc in this repo (25/26/29/36); no broader sharing is set by Script 27 itself |
| **Retention** | Indefinite — not yet defined (same as every other Drive-doc artifact in this map) |

### WarmUpQueue
*Per-lesson, per-student — the primary Studio Flow exposure surface*

| | |
|---|---|
| **Fields** | Queue ID, lesson ID, student email, student name, "GoogleID" (= email), lesson date, **lesson-context snapshot** and **student-profile snapshot** (both full JSON payloads sent to Studio Flows 3/5), status, generated doc ID/URL, word count, grammar/engagement/total scores, extra credit, Flow 4 feedback, response text, archetype, bridge output; after them `archive_status`, `delivered_at` and `answered_at` (2026-10-23: when it was delivered, and when the student last answered: the text box's save time or the doc's last edit) |
| **Why collected** | The working table for warm-up generation, scoring, and feedback. Studio Flows 3, 4 and 5 no longer touch it: `41_WarmUpFlowBridge.js` copies what each needs into `Flow3Input`/`Flow4Input`/`Flow5Input`, and applies their answers from `WarmUpFlowReturn` back here. |
| **Written by** | Script 24 (build), Script 25 (scoring, `answered_at`), Script 41 (the harvest of Flows 3/4/5: doc creation or the text-box warm-up, archetype, bridge output, scores, `delivered_at`), Script 34 (`archive_status`), Script 80d (the teacher's change to a score: total and status) |
| **Read by** | Script 23 (nightly), Script 25, Script 41, Script 34c (counts only), Script 80d (the teacher's own students' warm-ups, one student at a time) |
| **Visible to** | Apps Script in the Central Ledger project (24, 25, 41, 34). Studio Flows 3 and 4 see only the input row 41 writes for them ("Flow3Input, Flow4Input and WarmUpFlowReturn" below): neither the row nor the prompt Gemini gets names the student (see "Flow 3 and the student's name"). Since 2026-11-01 Flow 5 is retired (merged into Flow 3): Flow 3's PromptText carries a returning student's last warm-up answer, which Flow 5's input used to, for the lead-in it now writes; the answer is passed through `neutralizeSystemText_` first, as it was for Flow 5. `Flow5Input` gets no new rows and keeps its old ones until retention ages them out. The custom steps that once did this pre/post-processing (`archive/2026-27-Q2/cas-ccps/archived/studio-steps/`) are **blocked on this account and superseded** by 41. The student sees their own warm-up, in its doc or on the Student Dashboard. |
| **Retention** | `WARMUP_QUEUE_RETENTION_YEARS` (Script Property, default 1 school year since 2026-10-13 — see the retention schedule above) via `_archiveExpiredWarmUpQueueRows_()` (`34_QueueWatchdog.js`, which already owns this tab's health monitoring), run automatically on every daily health check and every on-demand admin health check, anchored on `lesson_date`. A row past the window gets `archive_status` set to `"ARCHIVED"`; actual deletion is never automatic. Reversible via the `♻️ Reactivate WarmUpQueue Rows` menu item (`reactivateWarmUpQueueArchival()`), same operational-data treatment as CompetencyEvidence above — this was the one major operational tab with no retention mechanism at all until a third-party review found the gap. |

> This is the tab the Bonus-2 fix below actually touches — see "Flow 3 name exposure" section.

### WarmUpRegistry
Per-warm-up record (student email/name, teacher, doc ID/URL, generated-at,
scores, term, and the course's name since 2026-12-27). Its total is what
counts: 80's tally reads it, by student and course, for the teacher's
Warm-up points panel, the student's own points and the term report. 80d shows
a teacher each of a student's warm-ups with its score, and writes the total
when the teacher changes one.

### WarmUpTextBox
One row per warm-up answered on the Student Dashboard (`WARMUP_TEXT_BOX`),
keyed by WarmUpQueue's queue_id: the generated warm-up text, the student's
answer and their extra-credit reply, with when each was saved. No name or
email (the queue row holds those). Written by Flow 3's harvest (41, the
warm-up) and the Student Dashboard (13, the answer and reply, only for the
signed-in student's own row); read by the nightly scoring (25), which copies
the answer into WarmUpQueue's `response_text` as it does for a doc warm-up.
The Student Dashboard shows a student only their own last and current
warm-up, and (since 2026-10-27, its ✏️ Warm-ups tab) their own past ones,
read-only. Retention: working data, 1 year, on `lesson_date`.

### WarmUpReadingLevel
One row per delivered warm-up, written by `41c_WarmUpReadingLevel.js`: when,
WarmUpQueue's queue ID, the course, the warm-up's reading grade, **the grade
level the student writes at** (the median of their own recent answers), what
that was measured from, and how far apart the two are. Numbers only: no name,
email or text. The queue ID leads back to the student through WarmUpQueue, so
it is a student record all the same. The same writing grade goes into Flow 3's
prompt, so the warm-up is written at a level the student can read, and (since
2026-12-26, held between 3 and 12) into Flow 2's, so their feedback is too. It
is kept for up to 6 hours in the script's cache. Read by 41c's report (counts per
course) and by the Student Dashboard (13e), which tells a student their
warm-up was written to their level. Retention: none set yet (see the
retention schedule).

### Flow3Input, Flow4Input and WarmUpFlowReturn
The warm-up flows' working tabs (`41_WarmUpFlowBridge.js`). A `Flow3Input` row
is one warm-up to write: the lesson, a queue ID that leads back to the student
in `WarmUpQueue`, competencies not yet shown, evaluation signals, average engagement score, extra-credit
count and the finished prompt, which also carries the writing grade above and
the student's last warm-up answer. Its `FirstName`, `StudentName` and
`StudentGoogleID` columns are always blank. Rows written before that change
(2026-12-24) hold the student's **name and email** there, and the first name in
the saved prompt, until `applyWarmUpInputNameScrub()`
(`50_StudentDataAccess.js`) takes them out. A `Flow4Input` row is one answer to
score: the question, the student's answer, its word-count score, extra credit,
the doc's ID and the prompt, which holds the question and answer as the name
filter leaves them. `WarmUpFlowReturn` holds Gemini's raw output by
queue ID. Retention: the two input tabs 1 school year with the working data
(`Flow5Input`, retired, the same); the return tab's harvested rows 14 days.

### STAGING_PIPELINE
On the Admin spreadsheet: where each submission is on its way to Flow 2
(`03_QueueBridge.js`): a time, the ReviewQueue row, the student's file ID,
ConfigID, the teacher's email and a status. No student name, email or text.
Retention: working data, 1 school year.

### WarmUpResponses
Raw student-written warm-up response text, keyed by student email + lesson
unit. Legacy: its Google Form was retired (D16), so nothing writes it; Script
29 reads its old rows and the retention schedule (57) counts them.

### StudentDocRegistry
Student email/name + their Student Context doc's (Script 29, the weekly
per-student doc) ID/URL/creation and update timestamps. Not the assignment
workspace docs, which the Ledger records. The doc itself is shared with the
student via `addViewer(email)` — standard per-student Drive sharing, not a
broad-access grant. Since 2026-10-27 the Student Dashboard's 🗂️ My Context
tab (13's `getMyContext`) and the Teacher Dashboard's student page read the
doc's text by week; the student sees only their own, from the session's
identity.

### CompetencyEvidence
Evidence ID, student email, competency ID, milestone text, MET/NOT MET/PARTIAL
outcome, ConfigID, evaluated-at timestamp, student file ID, archive status
(added by roadmap 2.2 — see the retention note above). Written by two
code paths that share this exact 9-column schema (confirmed the reader below
resolves columns by header name, not position, so both writers must keep
matching headers in matching order): `archive/2026-27-Q2/cas-ccps/archived/studio-steps/CommitStudentEvaluationStep.gs`
and `37b_Flow2Evidence.js`'s `writeCompetencyEvidenceFromFlow2_()`, which
`harvestFlowInputResults()` calls; see immediately below.

**Corrected — who actually writes this tab.** The first does not run on this
account: a custom Studio step needs a standard Cloud project. The live writer is
`37_FlowInputBuilder.js`'s `harvestFlowInputResults()`, which calls that same
`writeCompetencyEvidenceFromFlow2_()` from Apps Script on a time trigger — so
the schema and header seeding described below are unchanged, and the tab is
created by the harvest if missing rather than by the Studio step. Read by Script 30's evidence aggregation and Script 30b, and (since 2026-10-27) by the Student Dashboard's 🎓 Competencies tab (13's `getMyCompetencies`): the signed-in student's own non-archived rows only, as the assignment name, date, milestone text and outcome.
**Retention:** `COMPETENCY_EVIDENCE_RETENTION_YEARS` (Script Property,
default 5 — see the retention note above) via
`_archiveExpiredCompetencyEvidence_()`, run automatically on every daily
health check and every on-demand admin health check. A row past the window
gets `archive_status` set to `"ARCHIVED"`, excluded from SCR suggestion
aggregation; actual deletion is never automatic. Reversible via the
`♻️ Reactivate Competency Evidence` menu item
(`reactivateCompetencyEvidence()`), unlike SCRDecisionLog's archival below.

### ReviewQueue
On the Admin spreadsheet. One row per Submit for Feedback (the Student
Dashboard's button, or the doc menu's item): timestamp,
**student email**, student file ID, ConfigID, status, result ref. The fifth
column (`StudentText`) is always empty. Until 2026-10-03 the Student
Dashboard (`13_StudentDashboard.js`) copied the student's whole response
into it, up to 100,000 characters, though nothing ever read it; it now
receives only that there is writing to evaluate, and a doc made before the
fix that still sends its text has it checked for being non-empty and
dropped. Docs older than the `01` change append to ReviewQueue directly
from their own menu, text included, so `bridgeQueue()` (`03`) empties the
column on every run. `previewReviewQueueTextScrub()` / `applyReviewQueueTextScrub()`
(`50_StudentDataAccess.js`) empty the column in older rows, and the health
check flags any row that still holds text (check (h) in
`_ferpaHealthChecks_()`).

### FlowInput
Added by `37_FlowInputBuilder.js` as part of Flow 2's native-Studio
redesign (Google Workspace Studio custom steps are blocked entirely for
this district — no standard GCP project available on this account — and
native Studio's "Get sheet contents" step cannot target a per-teacher
spreadsheet dynamically, only through a fixed picker). One row per
in-flight student evaluation: StagingRowRef, student file ID, ConfigID,
teacher email, **student email**, student doc URL, and the full rubric
(unit name, tier, persona, four milestones + competency IDs, definition
of done) resolved from Ledger → MatrixRegistry → TeacherMatrix ahead of
time — the same 3-hop lookup `archive/2026-27-Q2/cas-ccps/archived/studio-steps/ReadInstructorConfigStep.gs`
already implements, reimplemented here in Apps Script since Studio can't
run it natively for a dynamic-spreadsheet target. Studio Flow 2 reads
this tab (fixed picker — safe, since FlowInput itself always lives on
this one Central Ledger spreadsheet), writes the raw Gemini evaluation
text back into `GeminiFullOutput`, and `harvestFlowInputResults()` takes
it from there (while a result is held, the teacher can change its words from
the Teacher Dashboard, which writes the same cell and nowhere else) — same PII class as Ledger (student email, no raw response
text; the response text itself stays in the student's own Doc, and a copy of
it in the reading copy, below, never in here). `StudentDocURL` names the
reading copy while the check runs and the student's Doc once it has ended;
`WorkDocID` is always the student's Doc, where the feedback goes. Since 2026-10-24 a row's `PromptText`
also carries that submission's process reflection, when one was asked
(the answers, already kept in `ReflectionLog`). Since 2026-10-28, for a
later part of a lesson in parts, it also carries the student's own work on
the earlier parts (read from their Docs, at most 6,000 characters a part,
the same reader the student text already goes to); that block is replaced
with "(removed after the check)" as soon as the row is harvested or fails,
so the work is held here only while its check runs (a row Flow 2 never
answers keeps it until the retention below). Both go in with names and
numbers taken out (**the name filter**, below). Since 2026-12-26 it also carries
the grade level the student writes at (one whole number, from
`WarmUpReadingLevel`'s measure), so the feedback is written at that level;
the prompt tells the AI never to mention it. Retention: working data, 1 school year
after the year ends (`WORKING_DATA_RETENTION_YEARS`; see the retention
schedule above), reported by `checkRetentionSchedule()`.

`harvestFlowInputResults()` checks a result twice before a student gets it.
`_fiCheckPlausibility_` (a backstop against a model returning well-formed
output without reading its input) uses the row's own rubric fields and none of
the student's words. **The quote check** (`37c_QuoteCheck.js`, 2026-12-27)
does read them: when the feedback quotes the student, it opens the student's
Doc, looks for each quote in memory (a quote with a name tag in it, in the
pieces around the tag), and keeps nothing it read. The response
is still never written to this tab or the log. When a quote isn't there twice
running, the row waits for the teacher with that quote, which is the AI's own
text, on the first line of its `GeminiFullOutput` cell. While the AI is asked
again, the first answer is kept in the same row's `FirstAnswer` cell (the AI's
feedback on that student's work, the same class as `GeminiFullOutput` and the
same retention); it moves back if the second can't be used. Feedback the teacher
releases is copied there until it is delivered, and the cell is emptied then. `QUOTE_CHECK_COUNTS`
holds how many a day, for the last 10 days, and nothing else. `QUOTE_CHECK` =
`off` stops the reading.

**The reading copy** (`37d_ReadingCopy.js`, 2026-12-28) is the Doc Flow 2
reads. As a row is set `READY`, the student's response is copied from their Doc
into a new Doc with a fixed title and no page header, both of which name the
student in their own Doc. Names and numbers are taken out of the text on the
way, a list or table keeps its lines, and pictures are counted, not copied. The
new Doc belongs to the system account, is shared with nobody, and is moved to
Drive's trash when the row ends (delivered, held for the teacher or given up
on), with an overnight pass for any left behind; Drive empties its trash after
30 days. The student's own Doc is never changed by this. If a copy can't be
made, nothing is sent.

### SCRSuggestions
Student email, competency ID, suggested rating (2, 3 or 4), MET/NOT MET/PARTIAL
counts, status, confirmed rating, confirmed-at, confirmed-by (the teacher who
accepted/overrode the suggestion). The working table — superseded by
SCRDecisionLog once a teacher actually confirms a rating. One row per student
and competency: `applyCompetencyIdRepair()` (37b, run by hand) removes extra
ones, and one with a decision only when SCRDecisionLog holds that decision.

### SCRDecisionLog
| | |
|---|---|
| **Fields** | Decision ID, student email, competency ID, suggested rating, final rating, decision type, decided-at, decided-by, evidence snapshot, archive status. Decision types: CONFIRMED, OVERRIDDEN, RETRY_IMPROVED (the SCR retry, D15: a later, better rating), CHANGED (the teacher's new rating in place of one they gave, with the earlier rating and a reason from a fixed list in the snapshot) and WITHDRAWN (they took their rating back; the final rating is blank). Each is a new row; the earlier decision row stays (`95_CompetencyRatings.js`) |
| **Why collected** | **The actual legally-retained record** — this is the one tab in cas-ccps whose retention obligation is named in a code comment already (the Library of Virginia's General Schedule GS-21 for public school divisions / 8VAC20-120-120; earlier versions of this map called GS-21 VDOE's), append-only — rows are never deleted by any code path, though a row can now be marked archived (see Retention below). |
| **Read by** | `exportToWorkbookGrid_()` (Script 30), via the admin-facing `exportScrDecisionLogForAudit()` menu item. The export is a pivoted grid — one tab per class, one row per student, one column per competency holding that student's latest final rating (blank when it was taken back; a practice account is left out) — **not** a dump of this tab's own columns; `decision_type`, `decided_by`, `suggested_rating` and `evidence_snapshot` do not appear in it. It now also carries a **Student Doc** column joined from `StudentDocRegistry`, so an auditor reading a rating can reach the work behind it. That link implies no new sharing: the doc is already shared with its own student via `addViewer()`, and the workbook is private from the moment it is made (`30`), opened only to the named people the export shares it with. |
| **Visible to** | Admin (via export, now shared directly with specific central-office accounts on the same domain — see Extension 3 note above). Since 2026-10-27, the student's own latest final rating per competency (not the suggested rating, decision type or evidence snapshot) on the Student Dashboard's 🎓 Competencies tab and counter, and the teacher's own students' counts on the Teacher Dashboard (`readLatestScrRatings_`, 00). In 🎓 Competency ratings the teacher sees the ratings they gave, with links to their own students' work behind each; work from another teacher's class is said to be that, with no name or link |
| **Retention** | `SCR_RETENTION_YEARS` (Script Property, default 5 — see the Extension 3 note above) via `_archiveExpiredScrDecisions_()`, run automatically on every daily health check and every on-demand admin health check. A row past the window gets `archive_status` set to "ARCHIVED — pending disposition review"; actual deletion is never automatic. Deliberately has no reactivate action, unlike Ledger and CompetencyEvidence below — this status is a disposition hold on the legally-retained record itself, not a hibernate state meant to be casually reversed. |

### FamilyContactLog
| | |
|---|---|
| **Fields** | Contact ID, logged-at, contact date, student email, how (phone call, email, in person, video call, text message, letter or note home, other), with whom (free text the teacher types, e.g. "mother"), the note, teacher email |
| **Why collected** | **The teacher's record of contacts with a student's family**, logged from the student's page on the Teacher Dashboard (`83_FamilyContactLog.js`, since 2026-11-28). An education record. Who was contacted is free text, never taken from a roster; no address or phone number is asked for or kept. Typed text is made safe for the sheet (`sheetSafeText_`). |
| **Read by** | `83_FamilyContactLog.js`: the student's page lists the teacher's own contacts with that family, newest first, up to 50. The Family Mail Sentinel (`60b`'s `_fmsContactsLogged_`, by the Ledger's ID): only the student's account, hashed as the mail log's family key, and the logged-at time, so a logged contact closes a waiting thread; it keeps nothing. |
| **Visible to** | The authorized teacher only, via `_isAuthorizedTeacher_()`, and only for their own students this school year; each teacher sees only the contacts they logged |
| **Retention** | `LEDGER_RETENTION_YEARS` (RECORD tier, 5 years) in 57's schedule, by `LoggedAt`; disposition only through the approved path |

### TalkRequests
| | |
|---|---|
| **Fields** | Request ID, requested-at, marking period, student email, the work's ConfigID and file ID, attempt (the check count when asked), reason (one of three fixed choices: "I don't understand it", "I think it's wrong", "Something else"), status (OPEN or TALKED), talked-at, outcome (one of three fixed choices: the feedback stands, the feedback was wrong, reteach), concern (a yes/no flag for the teacher's own follow-up), teacher email. No typed text from student or teacher. |
| **Why collected** | **A student's sign-up to talk with the teacher face to face about AI feedback** (`91_TalkRequests.js`, 91b, 91d). Offered only on work that came back Revise at least twice; one open request per student, 3 per marking period. The talk itself happens in person and is not recorded here; the row records that it was asked for and that it happened. |
| **Read by** | 91b: the student's own requests, for the card on their work. 91d: the Teacher Dashboard's "Talk to" list, the teacher's own students' open requests. 86's morning check: a count of open requests and the oldest's age, no names. 91f, through 69's weekly report: counts by week and course in the `TalkMeasures` tab (requests, talks, days to talk, reasons, outcomes), no identifier. |
| **Visible to** | The student, their own requests only (by session identity); the authorized teacher, via `_isAuthorizedTeacher_()`, only requests for their own students |
| **Retention** | Working data in 57's schedule, by `RequestedAt`, until D-B decides its tier |

### WritingAlerts
| | |
|---|---|
| **Status** | Built and **switched off** (`STUDENT_WRITING_CHECK`, blank by default). While it is off nothing is checked and no student row is written; the tab exists only once a test alert is sent, and that row has no student in it. |
| **Fields** | Alert ID, found-at, student email, kind of writing (assignment, reflection, turn-in answer, warm-up), the work's ConfigID or the warm-up's queue ID, file ID, a copy of the answer, a one-way code of the sentences that matched, teacher email, status (OPEN or CLOSED), first and second email times, opened-at, closed-at, outcome (one of three fixed choices: handed to a counselor or administrator, acted on it, not a concern). The words that matched are not recorded. The answer is copied only when it was typed into CAS, because one that was refused or replaced is kept nowhere else; writing in a file has a link and no copy. No typed text from the teacher. |
| **Why collected** | **So a teacher sees at once when a student's own writing may mean someone is in danger** (`96_WritingAlerts.js`, 96b, 96c, 96d). A word list (`00s`) reads what the student submits; no AI is involved and nothing leaves Google. A match emails the teacher a count and the dashboard's link, never a name or a word of the writing. A person decides what it means and what to do. |
| **Read by** | 96b: the student's earlier alerts, so the same words aren't alerted twice. 96c: which emails are due, and a count for the 6:15 email. 96d: the teacher's list. No other file may read it (a test holds this): never a parent report, an AI prompt, the class list or a count by student. |
| **Visible to** | The authorized teacher, via `_isAuthorizedTeacher_()`, only for alerts addressed to them; and anyone who can open the Central Ledger. Never the student. The backup person, if one is named, gets an email without a name and can't open the teacher's dashboard. |
| **Retention** | Until the division names a period. Nothing is deleted before then. How an alert is handled in a records request is the division's decision; 📇 Student records says so for every student and never counts these rows. |

### ResultCorrections
| | |
|---|---|
| **Fields** | Corrected-at, teacher email, student email, the work's file ID and ConfigID, attempt (the check count), the AI's result, the result before and after, the outcomes changed (evidence IDs with the outcome before and after; for work marked Done, its status before and after too), reason (one of four fixed choices, or put back), stands (YES or NO). No typed text. |
| **Why collected** | **The teacher's changes to AI results they disagree with** (`94b_ResultCorrectionTeacher.js`): what the AI said, what the teacher decided and why, so a change is on record and can be put back. The change itself is made in the `Ledger` row (`LastResult`, `FirstPassedAt`; for work marked Done also `Status` and `SubmissionTS`), in `CompetencyEvidence` (`outcome`, and `SET_ASIDE` in `archive_status` for a row that no longer counts) and in the student's undecided `SCRSuggestions` rows. |
| **Read by** | 94b: the work being changed. 07 and 13g: whether a result was changed, for the teacher's row and the student's card. |
| **Visible to** | The authorized teacher, via `_isAuthorizedTeacher_()`, only for their own students this school year; the student sees that their teacher changed the result, not the reason |
| **Retention** | `LEDGER_RETENTION_YEARS` (RECORD tier, 5 years) in 57's schedule, by `CorrectedAt` |

### WarmUpScoreChanges
| | |
|---|---|
| **Fields** | Changed-at, teacher email, student email, the warm-up's queue ID and lesson date, the points the AI gave and the status they had, the points before and after, reason (one of five fixed choices, or put back), stands (YES or NO). No typed text, no answer. |
| **Why collected** | **The teacher's changes to warm-up scores** (`80d_WarmUpScores.js`): what the AI gave, what the teacher decided and why, so a change to part of a grade is on record and can be put back. The change itself is made in `WarmUpRegistry` (`total_score`) and `WarmUpQueue` (`total_score`, `status`). |
| **Read by** | 80d: the student whose warm-ups are open |
| **Visible to** | The authorized teacher, via `_isAuthorizedTeacher_()`, only for their own warm-ups of this school year; the card of a student's last warm-up says their teacher set the score, never the reason |
| **Retention** | `LEDGER_RETENTION_YEARS` (RECORD tier, 5 years) in 57's schedule, by `ChangedAt` |

### WarmUpGoals
| | |
|---|---|
| **Fields** | Teacher email, term, goal (points), set-at |
| **Why collected** | **The warm-up goal a teacher sets for a term** in the Teacher Dashboard's Warm-up points panel (`80b`'s `setWarmUpGoal`, since 2026-12-07). Points earned count up to it as one formative grade; extra credit adds on top. One row per change, the latest winning |
| **Read by** | `80`'s `readWarmUpGoals_`: the teacher's panel, the student's own grade and goal on the Student Dashboard, and the term report (`25`) |
| **Visible to** | The authorized teacher sets and sees their own goals; a student sees only the goal of the teacher whose warm-ups they answered |
| **Retention** | Kept: no student data; the record of what each term's grade was measured against |

### StudentHomeLanguage
| | |
|---|---|
| **Fields** | Student email, language (a Google Translate code from a fixed list), set-at, teacher email |
| **Why collected** | **The language a student's family speaks at home**, set by the student's teacher on the student's page (`85_HomeLanguage.js`, since 2026-11-30), so a machine-translated copy of the weekly report can be offered. Only while the `HOME_LANGUAGE` switch is on for one of the student's courses (off by default). It can imply English-learner status, so it is treated as sensitive: never sent to Claude, the RTP or a Studio flow. |
| **Read by** | `85_HomeLanguage.js` only: the field on the student's page, and the target language of a translation the teacher asks for. The translation sends the English report's text to Google Translate (`LanguageApp`), a Google service; the language code is the only part of this tab that leaves the sheet. The English report (36) never reads it. |
| **Visible to** | The authorized teacher only, via `_isAuthorizedTeacher_()`, and only for their own students this school year |
| **Retention** | `LEDGER_RETENTION_YEARS` (RECORD tier, 5 years) in 57's schedule, by `SetAt`; disposition only through the approved path |

### ParentReportLog
| | |
|---|---|
| **Fields** | Report ID, student email, student name, week start, week end, recipient address (blank since 2026-10-23; kept for older rows), generated-at, copied-at, copied-by (teacher email), confirmed item count, pending item count, archive status, report subject and report text (since 2026-10-28: what the teacher copied) |
| **Why collected** | **The record of which reports a teacher took out of KOS.** Since D1 (2026-10-23) KOS writes the reports and never sends one: the teacher copies a report and emails it from their own school account. Written by `36_WeeklyParentReport.js`: `runWeeklyParentReportPrep()` creates a row with no copied-at; `recordParentReportCopied()` fills in copied-at and copied-by when the teacher presses Copy report, and since 2026-10-28 the subject and text that were copied, so the student's page can show past weeks' reports as sent (the operator's choice; the text is a student record and goes with its row under the retention schedule). Who it went to, and whether it went at all, is in the teacher's Sent mail, not here. |
| **Read by** | `36_WeeklyParentReport.js` and the Teacher Dashboard's Parent Reports panel ("Copied" next to a report) and one student's page (Past reports). `60_FamilyMailSentinel.js` reads the recipient addresses on rows from before 2026-10-23 |
| **Visible to** | The authorized teacher only, via `_isAuthorizedTeacher_()` — the same gate as every other Teacher Dashboard surface |
| **Retention** | `PARENT_REPORT_RETENTION_YEARS` (Script Property, default 5 — the same unconfirmed default as the three tabs above, and see the note below on why it matters more here) via `_archiveExpiredParentReports_()`, run on every daily and on-demand health check. Uses SCRDecisionLog's `"ARCHIVED — pending disposition review"` marker rather than the reversible `"ARCHIVED"`, and has no reactivate action: a record of what was disclosed to whom is closer to the legally-retained record than to a hibernate state. |

**Why there is no recipient address.** Until 2026-10-23 the app sent the
report and stored the address it went to, so a report reaching the wrong
family would leave a record. Since D1 the teacher sends it from their own
account: the address lives in their Sent mail, which already records where
each report went, and cas-ccps holds no parent contact details for it. The
column stays so older rows keep their meaning.

**The retention default is more pressing here than elsewhere.** The five-year
default is inherited from the three tabs above and is equally unconfirmed
against a district or state schedule. But this is the tab that exists
specifically to answer "what did we tell whom," which is the question a
records request asks — so the gap between a placeholder default and a real
retention decision matters more for this tab than for any other.

### Family Mail Sentinel tabs (FamilyMailInput, FamilyMailReturn, FamilyMailLog, FamilyContacts, Nicknames)
| | |
|---|---|
| **Where** | The teacher's private *Family Mail Sentinel* spreadsheet, not the Central Ledger (`cas-ccps:family-sentinel`, `60_FamilyMailSentinel.js`) |
| **Fields** | `FamilyMailLog` also records `Alerted_At`, when the safety alert email went out for that message. `FamilyMailInput`: the Gemini prompt with one student or parent email, names, addresses, phone numbers and long numbers redacted; when a message forwards another, or its history is new to the teacher, that text too, with the people its headers name redacted (`60f`). `FamilyMailReturn`: Gemini's JSON answer. `FamilyMailLog`: Gmail message and thread IDs, received time, source (student/parent/staff/canvas/external/unlisted), a hashed family key, course, period, status, category, urgency, safety and sensitive flags, a one-line ask checked to name nobody, a due date, whether it needs a reply (`Needs_Reply`, 2026-10-20). `FamilyContacts`: parent address → student email, entered by the teacher. | `Nicknames` (since 2026-11-01): a student's account and the names they go by that the roster doesn't hold, typed by the teacher, so the redactor can hide them; never sent anywhere.
| **Why collected** | So the KOS Claude Project can say how urgent student and parent mail is without reading it: the log feeds the name-free `KOS_FAMILY_SIGNAL` doc. |
| **Mail not recognized as family mail** | Read in memory for crisis words (`00s`, `60b`). A match gets a `FamilyMailLog` row with source `unlisted`: IDs, a time and a hash of the sender's address. No text is kept and none goes to Gemini |
| **Earlier messages in a thread** | Read in memory, only when a reply in a thread already logged quotes safety words, to tell whether they are new. Nothing from them is kept |
| **Read by** | `60_FamilyMailSentinel.js` and the Workspace Flow (which reads `FamilyMailInput` and writes `FamilyMailReturn`). The roster comes from the Central Ledger's `Ledger` tab and parent addresses from `ParentReportLog`, both read-only. |
| **Visible to** | The teacher who owns the sheet. |
| **Retention** | `FamilyMailInput` and `FamilyMailReturn` rows are deleted once harvested, and any input row after 48 hours unanswered. `FamilyMailLog` rows after 30 days (fixture rows kept). The mail itself stays in Gmail as before. |

**What leaves the sheet.** Only the `KOS_FAMILY_SIGNAL` doc, which the KOS
Claude Project reads: course, period, source, category, the ask, hours
waiting and a repeat-contact count. Sensitive categories (accommodation,
health, discipline, family situation, safety) show only "sensitive" and the
wait. No name, address or message text. The Project's own mail search
excludes the `KOS/Family` label, `student.ccpsnet.net` and Canvas, and skips
a student account's mail (seven digits at `ccpsnet.net`), so Claude does not
open these messages. Two gaps remain (`docs/FAMILY_MAIL_SENTINEL.md`): mail
about a student from staff, or from an address the Sentinel doesn't recognize
as a family's, which the Project is told to count and not read; and mail that
arrives between two 15-minute scans, before it is labeled. The operator's RTP
notebook (NotebookLM, `kos-personal/rtp/notebook/`), once set up, takes the
same signal doc as a source; it has no mail access.

**The safety alert stays inside Google.** For a safety message, the
sentinel emails the teacher's own address through Gmail: fixed wording and a
count, "A family message needs you now. Open Gmail, label KOS/Family/Now.",
with no student, sender, course or message detail. The Central Ledger's scheduled notices (`86`, `86b`) are email to the
teacher's own address, inside Google: a date and counts ("40 warm-ups had no
answer from Studio"), never a student, course name or file.

### CAS attention signal (KOS_CAS_SIGNAL doc)
| | |
|---|---|
| **Where** | A Google Doc in the teacher's Drive, rewritten in place by `34b_CasAttentionSignal.js` (Central Ledger project) at the end of every queue-watchdog run. Its ID is in `CAS_SIGNAL_DOC_ID`. |
| **Fields** | Counts only: submissions waiting on feedback, submissions that failed or timed out, SCR suggestions awaiting confirm (and how many students), students newly retry-eligible, students rated below satisfactory on the SCR, a 4 or 5 (and the change since yesterday), plus admin counts (Ledger cycle jobs failing, by function name; watchdog mode, timed-out and unknown-status queue rows, rows with no timestamp, Submit for Feedback failures per error code, the nightly rollout's remaining problems, docs left and stale-export note (counts and reason text only), and courses in shadow, failing FERPA checks). One line is not a count: when the last family safety alert was sent, whether that email went, and when the new family mail was last read (`60e`; the operator's decision, 2026-12-28). No name, email, file ID, config ID, competency, rating per student or student text. |
| **Why collected** | So the KOS Claude Project can tell the teacher what in CAS needs attention without reading any CAS sheet (SMP-018: RTP never reads CAS sheets). |
| **Read by** | The teacher; the KOS Claude Project through its Google Drive connector; and, where a teacher sets one up, that teacher's own RTP notebook (NotebookLM, `cas-ccps/teacher-rtp/`), which takes this Doc as a source beside the lesson lists "Covered So Far" (no student data). |
| **Retention** | Overwritten every run; it holds only the latest counts. To tell "since yesterday" apart, the Central Ledger's `CAS_SIGNAL_STATE` Script Property keeps yesterday's count and 12-character SHA-256 prefixes of the retry-eligible student and competency pairs, never the emails. |

A count is a fact about a group, and a small one (1 student) can point at a
person the teacher already knows; that is the point of the signal, and it
goes only to the teacher's own Claude Project. Adding any field beyond counts
is the teacher's decision.

**The overnight email (34c).** `34c_OvernightHealth.js` writes the doc's
LAST NIGHT section (Ledger cycle jobs still failing, stage run stamps,
warm-up counts for today and tomorrow, Studio jobs with no return, failed
warm-up returns, anchor fallbacks, the safety alert's last send, and, at most every 6 hours since
2026-10-23, the setup checks of 38, 40, 41 and 57, which report counts and
header names only) and emails the same
lines once a day to `ADMIN_NOTIFY_EMAIL`, or `TEACHER_EMAIL` if that is
unset. The email carries the same counts plus the deployment (project,
version marker, teacher account, time zone); no student name, email, queue
ID, file ID or student text. With more than one deployment, each one's admin
address decides who sees its counts.

### Run results Docs ("KOS run results — yyyy-MM")
| | |
|---|---|
| **Where** | One Google Doc a month, in the *KOS run results* folder of the teacher's My Drive (`00r_RunRecord.js`; the recorder is `shared/run-record/`). |
| **Fields** | What each check, report and preview function printed when it ran: the function's name, the time and up to 200 lines of output, which are counts, tab names, row numbers and status words. The Central Ledger and Teacher Dashboard projects write to it, and so do kos-personal and LeaderHub. The Unified Manual, the Student Dashboard, the student doc's script and the Family Mail Sentinel do not. |
| **What is left out** | Before an entry is saved, a line with an email address, a Drive file ID, a student ConfigID, a 7-digit number or a name from the Ledger's list of students is dropped, and the entry says how many lines were. A name counts in capitals, without its accents, as half of a hyphenated name, or as short as two letters; in lowercase it counts when first and last stand together or the student typed it that way. If the list of names can't be read, nothing is saved. **This is a match, not a guarantee: a nickname, a misspelling or a lone first name in lowercase can get through.** The functions are written to print counts, so the match is the second guard, not the first. |
| **Why collected** | So the numbers a check printed can be compared later without copying them out of the editor's log. |
| **Read by** | The teacher; NotebookLM, where the teacher adds the Doc to a notebook; and Claude Code through its Google Drive connector (outside Google, on the operator's own account). |
| **Retention** | None set yet: each month's Doc stays until someone deletes it. |

### GuardrailScreen and GuardrailCounts (00f, 93c)
| | |
|---|---|
| **Where** | Two Central Ledger tabs. `GuardrailScreen`: one row each time the system-text screen (`00f`, in the Ledger and both dashboards) finds system text in a student's words. `GuardrailCounts`: one row a day, written by `93c` from the queue watchdog's first run after midnight. |
| **Fields** | `GuardrailScreen`: the time only. `GuardrailCounts`: the date, the term and counts: screen finds, warm-ups refused, feedback set aside by the quote check (`37c`), Flow 2 results held and superseded, the re-grade agreement and whether the hold is on, the paused flows. No student name, address, file, text or token. |
| **Why collected** | So the teacher and a division reviewer can see what the guardrails did, in the Guardrails view (93) and the guardrails report (93d, below). |
| **Read by** | The teacher. |
| **Retention** | `GuardrailScreen` rows are deleted 30 days after they are counted. `GuardrailCounts` keeps a row per day, counts only. |

### The guardrails report (93d, "CAS guardrails report" doc)
| | |
|---|---|
| **Where** | A Google Doc in the teacher folder, rewritten in place each Monday by `93d_GuardrailsReport.js` (Central Ledger project). Its ID is in `GUARDRAILS_REPORT_DOC_ID`. |
| **Fields** | Counts by week and for the school year, from `GuardrailCounts`; the re-grade agreement and the hold's threshold; the names of paused AI steps; fixed text. No student, class, course, address, file or student text, and not who changed a setting. |
| **Why collected** | So an administrator can see what the checks around the AI did without opening the Ledger, which holds student data. |
| **Read by** | The teacher, and whoever the teacher shares it with, as Viewer. CAS never changes who can open it. |
| **Retention** | Overwritten each week; it holds only the current report. |

### Lessons (55c)
Teacher-authored lesson definitions only, no student data: each row is one
of the install's own lessons (its 55b-shaped record, parts and card as JSON,
who changed it and when), read by the Ledger and both dashboards in place of
or beside the built-in lessons. 65b writes it when a teacher accepts a draft
built in the Ledger, after the lesson editor's checks, which refuse a field
holding an email address; `updated_by` is the teacher's account.

### Courses (55e)
Course settings only, no student data: each LIVE row is a course the install
started itself (title, the title documents use, subject, checker persona;
51c writes it from the course's CTE export), read in place of the built-in
course table. Out of the retention schedule, like the other teacher-level
tabs.

### LessonMap (55g) and CanvasAssignments (52e)
Lesson definitions, competency IDs, and Canvas assignment titles and IDs; no
student data. `LessonMap` is rewritten each night from the lessons and the
newest Canvas gradebook export, read for its assignment columns only.
`CanvasAssignments` keeps one row per lesson: its key, course, Canvas ID and
title, who paired it (AUTO or TEACHER) and when. Out of the retention
schedule.

### SafetyAlertRecord (60e)
One row, written by the Family Mail Sentinel: the last safety alert's time,
whether it was a test, the email result, when the Sentinel last reported and
when it last read all the new mail.
No student, sender, thread or message detail exists in the record; a web or
email address in an error is taken out before it is written. The overnight
email and the CAS signal say what it holds. The row is
overwritten in place, so nothing accumulates.

### RubricQueue
Teacher-authored rubric text only — no student PII. Included for completeness
since it's a central, shared tab.

### NoSchoolDays
District calendar dates only (seeded from the CCPS 2026-27 calendar by
`checkCourseData()`, 51; edited by hand). No student PII. Included for
completeness since it's a central tab.

### LessonDrafts (S65)
Lesson edits the teacher drafts on the Teacher Dashboard (2026-10-21):
lesson fields, a reason, the import's proposal and the review note, plus the
submitting account (the teacher's own). Teacher-level; a field holding an
email address is refused when saved, and the import runs the student-data
scan before anything reaches the repo. Out of the retention schedule, like
the other teacher-level tabs.

### LessonDocs (S66) and the lesson docs
One row per lesson's teacher doc (2026-10-27): lesson key, doc ID and URL,
when made and when its status was refreshed. The doc, in the teacher's
*Lesson Plans* folder and shared with no one, holds curriculum and, under
Class status, counts per period (docs made, shared, not started,
submitted, waiting, to revise, passed) and, per goal, how many checked
files haven't shown it yet: no student name, account or file. Teacher-level; out of the
retention schedule, like the other teacher-level tabs.

### AgendaDecks (S67) and the agenda decks
One row per course per day: course, date, deck ID and URL, when made, the
day's slide ID. The deck (one per school year since 2026-11-19, a slide a
day with every course that meets), in the teacher's *Agendas* folder and shared with no one
until the teacher projects or shares it, holds curriculum and school
information only (the lesson, its goals, the itinerary, the periods
meeting, the bell schedule, due dates, the teacher's announcements and
speaker notes): no student data. The `AgendaAnnouncements` tab holds the
teacher's announcements (dates, course, text). One that came by email (`60c`)
is that email's subject line, up to 140 characters, shown on the slide with no
review: the teacher chooses which mail is labeled for it, so mail whose
subject names a student must not be. `ScheduleProposals` keeps the subject of
an email that changes a day's bell, for the teacher to approve.

### Student work forms (S02, Phase 4a)
A part marked `workType: "form"` (2026-11-08) gets each student a copy of
its template form instead of a doc: student work, like the student doc,
and kept in Google. Made by `intakeStudent_()` (02) with `DriveApp.makeCopy`
into the same admin folder as the student's docs, owned by the system
account, shared only with the student (editor, once the part is open) and
the assigning teacher (editor: a form has no comment access). The student
can't share a doc, deck or sheet on; a form is the exception, since a survey
is sent to the people who answer it (access policy, "No sharing on"). The Ledger
row records it like a doc (`FileID`, and the form's link in
`AdminFileURL`); no new tab or column. The form's **responses**, if the
student shares it, are answers from other people: intake never reads a
form (no FormApp call), and Phase 4b's reader (below) reads questions and
settings, never responses. Retention: as the student docs, with the Ledger
row.

### Form snapshot docs and FormSnapshots (S02, S13/S75, Phase 4b)
The Form reader at Submit (2026-11-08; `75_FormReader.js`, in the Student
Dashboard, which runs as the system account) reads a form part's
**structure**: title, description, questions, help text, choices, scale
labels, required flags and three settings (email collection, one response
per person, quiz). It **never reads responses** (no `getResponses`, no
response sheet, no summary); a test holds every FormApp call to a list of
structure getters. What it reads is the student's own work, like a doc's
text: it is checked against the part's `formChecks` and, on a pass,
written as plain text into the form's **snapshot doc**, a Google Doc made
at intake (02) in the student's admin folder beside the form, owned by the
system account, shared only with the student (commenter, once the part is
open) and the assigning teacher (commenter). Flow 2 reads that doc as it
reads a student doc, and its feedback goes there. The snapshot is
rewritten on each Submit; nothing of the form's content is stored
anywhere else (no Sheet, no log, no Ledger cell). A failed check's reasons
go back to the student's page only and are not stored.
**FormSnapshots** (Central Ledger tab) links each form copy to its
snapshot doc: `MadeAt`, `StudentConfigID`, `FormFileID`, `SnapshotDocID`,
`PartConfigID`, `FormChecks` (the part's checks as JSON),
`LastWrittenAt`. IDs and the checks only: no name, email or student text.
Retention: a record in the schedule (57), kept as long as the Ledger
(`LEDGER_RETENTION_YEARS`, read by `MadeAt`), the same as the form and the
student's other work files; a disposition of a row trashes its snapshot
doc with it.

### Student work decks and their snapshot docs (S02, S13/S77, Phase 4c)
A part marked `workType: "slides"` (built 2026-11-09; `PARTS.json` marks one)
gets each student a copy of its template deck, made, owned, kept and
retained exactly as a form copy (above), except that the assigning teacher
is a **commenter** on it (as on a doc), not an editor. Intake never opens
it (Drive only). The Slides reader at Submit (`77_SlidesReader.js`, Student
Dashboard, the system account) reads the student's own deck: each slide's
title, text and speaker notes, how many images, linked charts and videos
it has, and, only for a part with a `minContrast` check, the text and
background colors. It never reads the deck's name (the copy is named after
the student) or an image's content, and writes nothing to the deck; a test
holds every SlidesApp call to a list of getters. On a pass it writes a
plain-text account into the deck's snapshot doc, made and shared at intake
as a form's is, and listed in the same **FormSnapshots** tab (since Phase
4c its `FormFileID` column holds a form or deck copy's ID, `FormChecks` the
part's checks for its type; still IDs and checks only). A deck's text is
the student's own work, like a doc's; a deck can hold pictures of other
people, which are counted, never copied or described. Retention: as the
form copies and their snapshot docs.

### Student work sheets and their snapshot docs (S02, S13/S78, Phase 4d)
A part marked `workType: "sheet"` (built 2026-11-09; `PARTS.json` marks one) gets
each student a copy of its template sheet, made, owned, shared (the teacher
a commenter) and retained as a deck copy (above). The Sheet reader at
Submit (`78_SheetReader.js`, Student Dashboard, the system account) opens
only the student's own copy, by the `FileID` on their own Ledger row, and
reads its tab names, the shown values and formulas of each tab's filled
range (at most 1000 rows by 52 columns), and its charts' types, titles and
ranges; never the file's name, never a write. On a pass it writes a
plain-text table (at most 50 filled rows by 12 columns a tab) into the
sheet's snapshot doc, listed in **FormSnapshots** like a form's or deck's.
A sheet is the student's own work; a task that asks for names of real
businesses or people (a CRM, say) puts them in the snapshot as typed, as a
doc would. Nothing from the sheet is stored anywhere else. Retention: as the
form and deck copies.

### PartUnlocks (S68)
One row per part opened for a student (2026-10-27): when, the student's
workspace ConfigID (as StudentAssignments holds it), the part's ConfigID,
and whether their check opened it or the teacher did. No name, email or
file. A record in the retention schedule (57, 2026-10-28): kept as long as
the Ledger (`LEDGER_RETENTION_YEARS`), like StudentAssignments, read by its
`UnlockedAt` date. It has no archive marker, so past its period it is
counted for the operator's disposition review, never archived or deleted
automatically.

### Unit rubrics and Canvas course cartridges
`curriculum/unit-rubrics/*.md` and `curriculum/canvas-cartridges/*.imscc` are
generated in the repo from the pacing guide, the lesson cards and
CompetencyRubrics.json: curriculum only, no student or teacher data (checked:
neither cartridge holds an email address or a name). Once a cartridge is
imported, Canvas holds whatever students submit to its assignments (a link to
their CAS document), under Canvas's own controls, outside cas-ccps.

---

### Tabs that hold no student
Listed so a reader comparing the spreadsheet with this map finds each one.
Errors: `SubmitFailures` (a time and an error code), `Flow2Duplicates` (three
times and a status). Counts by course or lesson: `DraftsPerStudent`,
`LessonReport`. Tests on made-up text: `Flow2Consistency`, `ZeroShotResults`.
Settings: `_CONFIG`, `SettingsLog`, `ConfigChangeLog`, `ConfigSnapshot`,
`ConfigFingerprints` (names, times, the teacher's address; 88 keeps a
fingerprint of a value, never the value). Curriculum and calendar:
`ClassSchedule`, `LessonSchedule`, `WarmUpPlan`, `DraftUnits`, `FlowPrompts`,
`FlowBuildSpec`. KOS's own prompts and release number: `KosLibrary`, in a
teacher's install, copied nightly from a sheet the school can view
(`98_KosLibrary.js`; it reads that sheet and sends nothing). A newer wording of
a prompt there is used from that night on; it can't change which fields of a
student's work a prompt is given (`flowPromptFixed_()`, 40).

## Trust surfaces and access boundaries

- **One model route** (since 2026-12-13, SPRINTS_2027-02 9.1): student text reaches a model only through the Studio flows, inside the district's Workspace. No CAS file calls a model API: the direct-Gemini path was removed, and gas-lint's `outbound-host` check fails any `UrlFetchApp` call to a host not listed in `tools/gas-lint/outbound-hosts-allow.json` with why it carries no student text (today: the deploy report to GitHub, Google's token check, the operator's Chat alerts, and Apps Script web apps of the school's own; the safety alert is email, through Gmail, since 2026-12-19).
- **Teacher Dashboard** — gated by `_isAuthorizedTeacher_(cfg)`; a teacher only ever sees their own students' rows (Ledger's `TeacherEmail` column, StudentProfiles' `SP_TEACHER_EMAIL`).
- **Every public function of a shared web app** (since 2026-10-31) — both dashboards run as the teacher with domain access and serve students a page, so a student can call any public function of the project through `google.script.run`, including ones shared in from other files. Until 2026-10-31, 36's `recordParentReportCopied` let a student overwrite a classmate's `ParentReportLog` row this way (KOS Audit Docket IV, High). Each such function now calls `_isAuthorizedTeacher_()`, or `requireScriptOwner_()` (`00b`: only the script's own account or a trigger), or acts only on the caller's own identity and is listed with the reason in `tools/gas-lint/webapp-public-allow.json`; gas-lint's `web-app-public-function` check fails anything else.
- **Student Dashboard** — a student only ever sees their own row. Its record tabs (2026-10-27: Competencies, Warm-ups, My Context) read the student's own CompetencyEvidence, SCRDecisionLog final ratings, WarmUpQueue and WarmUpTextBox rows and Student Context doc, by the session's identity, never a parameter. SCRSuggestions (the AI's suggested ratings) stay teacher-only. Since 2026-11-01 the Competencies tab also says, for a rating of 3 or 4, what more work would unlock a re-rating, computed from the student's own evidence and the assignments' milestones; it never shows the rating a re-rating would give (an unreviewed value), and nothing new is stored.
- **Admin Recovery Panel** — full read access to Ledger, StudentProfiles, and (via export) SCRDecisionLog. This is the one surface with the broadest reach into student data, and the one place a health-check gap (see below) mattered most.
- **Studio Flows 1 to 4 and 6** — the native Sheets/Docs/Ask-Gemini connector steps in every flow are still outside this repo's own access-control code; the pre/post-processing around them is this repo's own code and carries no additional access gating beyond what each step's own input mapping already scopes it to. That code used to be the custom steps in `archive/2026-27-Q2/cas-ccps/archived/studio-steps/` (one per flow — see the table above); those are blocked on this account and it now runs in Apps Script (`37_FlowInputBuilder.js`, `41_WarmUpFlowBridge.js`), which moves it inside this repo's own Script-Property and trigger boundary rather than Studio's. The data it touches is unchanged. What each flow's Gemini step is given: Flow 1, a rubric; Flow 2, its row's prompt and a copy of the student's response in a Doc that names nobody (the reading copy, under FlowInput above); Flow 4, a warm-up question and its answer; Flow 6, one turn-in answer and its question. Student words go through the name filter first ("Names and the AI steps" below). Flow 2's row holds more than Gemini is given: the student's email and the IDs of their files. Flow 5 is retired.
- **leader-hub JSON API** (`07_TeacherDashboard.js`'s `doPost()`, D1/Addendum 24) — a separate, machine-to-machine trust surface, not a browser session: gated by a Google ID token verified server-side against `oauth2.googleapis.com/tokeninfo`, checked against this deployment's own `TEACHER_EMAIL` (same identity boundary as `_isAuthorizedTeacher_()`, re-implemented for an HTTP caller instead of `Session.getActiveUser()`). Two of its three actions (`getPacingGuide`, `getCompetencyRegistry`) carry no student PII. The third, **`getRoster`** (Addendum 26), does — name, email, and a free-text period field, per-teacher-scoped the same way as everything else in this table. Once returned, this data is out of cas-ccps's control; leader-hub's own handling of it is documented in `leader-hub/docs/cas-ccps-integration.md`, not here.

- **Weekly parent report** (`36_WeeklyParentReport.js`, reached from the Teacher Dashboard's Parent Reports panel) — **the only surface in cas-ccps whose output is meant to leave the school's Workspace domain.** KOS writes the report and never sends it: the teacher copies it and emails the family from their own account (D1, 2026-10-23). Gated by `_isAuthorizedTeacher_()` like every other dashboard surface, and by the rules in the section below. Each copy is recorded in `ParentReportLog` (time and teacher, no recipient).

## Disclosure to parents — a deliberate exception to the Walled Garden

Everything else in this document describes a system whose data does not leave
the organization's domain. That posture is enforced in code, not just
described: `exportScrDecisionLogForAudit()` rejects any recipient not on the
caller's own domain and says so to the user in those terms,
`exportToWorkbookGrid_()` makes its workbook private at creation, so only the
people the export names can open it, and health check (b) audits the result.

The weekly parent report is an exception to that, and it is the first one.
It is written down here because a boundary this system enforces everywhere
else should not be crossed as a side effect of an implementation choice.

**Why it is permitted.** FERPA gives a parent a right of access to their own
child's education record. A disclosure to the parent of that student is not
a third-party disclosure; withholding it is the harder position to defend.

**What keeps the exception narrow.** Four constraints, the first three
enforced in code:

1. **KOS never sends.** There is no mail call in `36`. The weekly trigger
   (`runWeeklyParentReportPrep()`) prepares rows; the panel shows the text
   to copy. The teacher sends it, from their own account, to the
   guardians the school has on file: choosing them (one or both, a student
   18 or older, a family that opted out) is the teacher's job, since KOS
   has no guardian list.
2. **Every number is the teacher's; the stage words are the AI check's.** A
   score or a competency rating prints only when the teacher decided it: the
   report reads Ledger `TURN_IN_FINAL_SCORE` (a retired review's older marks)
   and `SCRDecisionLog`, and never `TURN_IN_SUGGESTED_SCORE` or
   `SCRSuggestions`. **Where each assignment stands is different.** "Passed:
   met the standard" and "Revising: feedback given, not passing yet" come from
   the AI's latest check, which the teacher may not have looked at; the
   teacher can change it first (`94b_ResultCorrectionTeacher.js`), and work
   the teacher marked done says "confirmed by the teacher". The report's last
   lines say that parts were suggested by CAS, an AI system, and that the
   teacher reviewed and sent it.
3. **One student at a time.** There is no "copy all" action. Each report is
   one child's record, and a bulk control would make the most consequential
   action the easiest one to take by accident.
4. **Every copy is logged.** See `ParentReportLog` above: when, and by which
   teacher. The recipient is in the teacher's Sent mail.

**What this does NOT extend to.** Nothing else in this document becomes
sendable off-domain. The SCR audit export's domain check stays, and its
workbooks stay private. This exception covers one report, sent by the teacher
to that student's family: their work this week, what is still open with its due
dates, where each piece stands, and any score or rating the teacher decided.

**Known limitation, surfaced rather than hidden.** Report assembly reuses
`getWeeklyAssignments_()`, which filters on `_studentIdPattern_()`
(`^\d{7}@ccpsnet\.net$`) and skips anything else. In the aggregator that is
a skipped row; here it is a family that would never hear from the school. The
dashboard panel therefore displays the count of excluded students rather than
inheriting the silent drop, but the underlying accounts still need fixing —
the system cannot do that for itself.

## Names and the AI steps

CAS writes no student's name, email or number into anything an AI step reads.
**The name filter** (`40b_NameFilter.js`, 2026-12-28) also takes out the ones a
student types: before Flow 2, 3, 4 or 6 gets a student's words, their name,
their classmates' and teacher's names, email addresses, phone numbers and
student numbers are replaced with a tag that says so ("[name removed]"). The
division's list of approved AI tools is why: it allows none of these in one.

- **It reads** the Ledger's names, in memory, for one run. It stores and logs
  nothing, and the student's own document and answers are never changed.
- **When the names can't be read,** nothing is sent, and the row is tried again.
- **It is a filter, not a guarantee.** The draft notice for students
  (`compliance/AI_USE_NOTICE.md`) asks them to leave private details out.
- **`AI_NAME_FILTER` = `off`** (a `_CONFIG` row) turns it and the reading copy
  off. Admin Controls › 🛡 Guardrails shows which it is.
- **Family email** has its own redaction (`60`), under the Family Mail Sentinel
  tabs above.

## Flow 3 and the student's name

Flow 3 is never told who the student is (since 2026-12-24). `41` writes no
name, email or student number into the `Flow3Input` row or its prompt, and
`getStudentProfileSnapshot_()` (`23_StudentProfileManager.js`), which the
warm-up is built from, holds no name.

- **What links a row to its student** is the queue ID, a random key whose
  student is in `WarmUpQueue`. The Flow isn't given that tab's rows, and the
  key goes back with the answer so that `41` can deliver it.
- **Their last warm-up answer** goes into the next prompt through the name
  filter (above).
- **What was there before:** a first name in the prompt, which no instruction in
  it used; the full name and email in the row; and a Script Property that
  could put the full name in the prompt (`FERPA_FLOW3_FULL_NAME_OVERRIDE`,
  deleted; nothing reads it).
- **Older rows** keep those until `previewWarmUpInputNameScrub()` /
  `applyWarmUpInputNameScrub()` (`50_StudentDataAccess.js`) takes them out. The
  columns stay, blank, because Studio's steps are bound to the tab's columns.
- **The first name in a warm-up doc's title** is written by `41` after Gemini
  has answered.

## Health checks (Bonus 1 — added; items 3-8 added later)

`10_AdminRecoveryPanel.js`'s `_ferpaHealthChecks_()` (shared by the
overnight check's daily email and KOS_CAS_SIGNAL, where each failing check
is named with no identifiers, `34c_OvernightHealth.js` since 2026-11-20, and
`runSystemHealthCheck()`'s on-demand dialog) now checks eight things (its checks (a) to (h)) — one per retention
policy above, two safety-property checks, and ReviewQueue's
empty text column:

1. **`GEMINI_API_KEY` is not set** — it was read only by a commented-out
   direct-Gemini call in `25_WarmUpWriter.js` (removed 2026-09-29) that would
   have bypassed the Studio Flow boundary. Nothing reads it now.
2. **No file matching `exportToWorkbookGrid_()`'s "SCR Export — " naming
   pattern has link sharing turned on** (anything but private to named
   people) — a spot-check against sharing being changed by hand after export.
3. **No `SCRDecisionLog` rows are past the `SCR_RETENTION_YEARS` window
   without being archived** — both callers already run
   `_archiveExpiredScrDecisions_()` immediately before this check, so a
   nonzero result here means automated archival itself failed to run, not
   just that it hasn't happened yet (Say/Do Ledger cas-ccps Extension 3).
4. **No `Ledger` rows are past the `LEDGER_RETENTION_YEARS` window without
   being marked `ARCHIVED`** — same shape as check 3, via
   `_countLedgerRowsPastRetentionUnarchived_()`, with
   `_archiveExpiredLedgerRows_()` run immediately before it (external
   product review, Finding 6).
5. **No `CompetencyEvidence` rows are past the
   `COMPETENCY_EVIDENCE_RETENTION_YEARS` window without being marked
   `ARCHIVED`** — same shape again, via
   `_countCompetencyEvidencePastRetentionUnarchived_()`, with
   `_archiveExpiredCompetencyEvidence_()` run immediately before it
   (roadmap 2.2). This closed the last FERPA-scoped tab with no retention
   mechanism at all — until `ParentReportLog` was added, which is why item 6
   exists.
6. **No `ParentReportLog` rows are past the `PARENT_REPORT_RETENTION_YEARS`
   window without being archived** — same counter-after-archiver shape as
   3-5, via `_countParentReportsPastRetentionUnarchived_()`, with
   `_archiveExpiredParentReports_()` run immediately before it. This is the
   disclosure log (see "Disclosure to parents" above), so of the five
   retention checks it is the one whose window a records request is most
   likely to ask about.
7. **No `WarmUpQueue` rows are past the `WARMUP_QUEUE_RETENTION_YEARS`
   window without being archived** — same counter-after-archiver shape as
   3-6, via `_countWarmUpQueueRowsPastRetentionUnarchived_()`, with
   `_archiveExpiredWarmUpQueueRows_()` (`34_QueueWatchdog.js`) run
   immediately before it (third-party review).
8. **No `ReviewQueue` row holds a copy of a student's response** — via
   `_countReviewQueueRowsWithText_()`; the fix is
   `applyReviewQueueTextScrub()` (see the ReviewQueue section above).

## Newly-discovered gap (fixed alongside this document)

`exportToWorkbookGrid_()` (`scripts/30_SCRSuggestionEngine.js`) creates a
standalone spreadsheet of student names + competency ratings on every export
and, until this fix, applied no sharing restriction at creation — the one
real "could leave the org via ordinary Drive sharing" vector found anywhere
in cas-ccps. It is now private from the moment it's created. (It was first
limited to the school's domain, which students' accounts are on too, so that
was tightened to private.)
