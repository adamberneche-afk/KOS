# Technical Design: The Pilot's Audit Trail

> **Status: planned.** Each new function, file and tool this document names as new does not exist yet; it is a proposal until its item is built, and the item's PR removes it from this note.

> **Filed 2026-12-09** for [`SPRINTS_2027-02.md`](../SPRINTS_2027-02.md) (items 9.4, 10.1 and 12.3), from the VDOE pilot audit's finding that CAS logs setting changes and evaluation counts but not who read student data or what the AI did with it. Re-verify file and line references at pickup.

> **Reviewed 2026-12-12 against the code** (four reviewers, the operator's request). Verdicts: **9.4 adopt, 12.3 adopt, 10.1 deferred.**
> - **10.1 (a read log):** it logs one actor, the teacher, so its product is a record of a colleague's behaviour for an administrator: it automates watching the human, not the machine. It also needs 7.1's pseudonym (not built), a write on every dashboard read, and a locked read-modify-write for its coalescing, where the cycle already hit LockService limits. Defer until a second person can read student data or the division requires it; 9.4's Workspace logs may cover it.

The statute asks for audit logging and for teachers and administrators to monitor use. CAS already has most of the pieces; this design finds what is missing without making a second copy of student data.

## Principles that shape every item

- **Log events and decisions, not content.** A row says who looked at what kind of thing and when, or what the AI did and what the teacher did next. It never holds student text, feedback text, names or emails.
- **Pseudonyms, not addresses.** Student references use the keyed hash planned in 7.1, held by the teacher, so a log cannot be read back to a student without that key.
- **Never in the way.** Logging runs inside a guard that catches its own failures. A dashboard that cannot write its log still loads, and the failure is counted where the operator will see it.
- **Join, do not copy.** Teacher decisions already live in other records (review requests, 6.1; held feedback, 7.3; rating changes, 7.1). The trail points at them by id.
- **Every new store is in the data map and the retention schedule in the same PR.** The tier is decided with D-B.
- **No growth in files at their size budget.** New code goes in new files, called from one line where an entry point exists.

## 9.4: Workspace's own audit logs, documented

**Problem.** Part of the statute's audit test may already be met by the district's Workspace audit logs (Drive, Docs and Sheets events), which sit outside the repo.

**Design.** No code. A one-page document, kept beside the processor register, that records: which events the district records for Drive, Docs and Sheets in the Edition it has; who can read and export them; for how long they are kept; and the monthly export the district's IT agrees to provide. The runbook (6.5) names the monthly step. The access log below fills what the district's logs cannot see, which is the Teacher Dashboard's own reads.

**Acceptance.** The document names each event type with its source, the person who can export it, and the retention; a line in the runbook schedules the monthly export; the open question for IT is written down if it is not answered.

## 10.1: An access log

**Problem.** Nothing records who opened a student's page in the Teacher Dashboard. The server functions behind it are in `07_TeacherDashboard.js` and `00d_TeacherDashboardShared.js`; the student side is `13_StudentDashboard.js` and its shared file.

**Design.**

- A new Ledger tab, `AccessLog`, written by a new file's `logAccess_(role, view, studentPseudonym, count)`: when, the actor's role (teacher, administrator, operator), the view name (for example "student page", "queue"), the student's pseudonym or none for a class-level view, and how many records the view returned. No content.
- One call from each teacher-facing server entry that returns student-level data, placed in the shared entry guard where one exists, otherwise a one-line call at the top of each function. The call is wrapped so that a failure never reaches the dashboard.
- Repeated loads of the same view for the same student by the same actor within ten minutes are one row with a count, so a teacher refreshing the page does not fill the log.
- Reports are counts by role, view and week (no pseudonyms), for the administrator's view (14.2) and the state page.
- It is **report-only for two weeks**: written and counted, with nothing depending on it, so the volume and the failure rate are known before anyone relies on it.
- Retention follows D-B; until then it is entered at the operational tier and nothing is deleted automatically.

**Acceptance.**

- A teacher-facing call that returns student-level data writes one row; a class-level call writes one row with no pseudonym.
- The row has no field that can hold text, name or email, and `student-data-scan` is clean on a fixture log.
- A forced failure in `logAccess_` leaves the dashboard's response unchanged and increments a failure count.
- Ten loads inside ten minutes make one row with a count of ten.
- Every teacher-facing server function that returns student data either logs or is on a named list of exceptions with a reason, and a test fails on one that is neither.

## 12.3: The AI-interaction record, extended

**Problem.** `EvaluationLog` already holds one row per Flow 2 result: when, the student's workspace ID and Doc, the attempt, the result, the wait, the suggested score, and, since Nov 16, the code version, the prompt version and hash, the run check and the model's reported name. Flows 3, 4 and 6 and the teacher's response to a result are not recorded the same way. The first job is to find the difference.

**Design.**

- **Step one is an inventory, not a build.** A table, one row per flow (1, 2, 3, 4, 6): what is recorded per AI response today (flow, lesson, model, prompt version, result, timing) and what is not. It is written from the code and filed in the data map's section for the flow.
- Where a flow records less than Flow 2 does, it gains the same fields, by the same pattern, in a new file: flow, lesson id, model as reported, prompt version and hash, result, timing. No student text.
- **Teacher disposition is joined, not duplicated.** For each AI response the record points at what the teacher did, where that exists: a review request (6.1), a held feedback (7.3), a rating change (7.1). A response with none is "no teacher action".
- A weekly count by flow of responses, held, reviewed and changed, with small cells suppressed, feeds the administrator's view and the evaluation plan.

**Acceptance.**

- The inventory is in the data map and lists every flow.
- For each flow added, one result writes one row with the fields above and none of the text.
- A response with a review request shows the request's id; one without shows "no teacher action".
- Weekly counts match the rows; a cell under the minimum size is suppressed.
- `student-data-scan` is clean on fixtures.

## Not in this design

- A new copy of feedback text. The history view (6.2) reads the Doc live, and this stays true.
- Changing what the district's Workspace logs.
- Anything a student sees.
