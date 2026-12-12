# Technical Design: Ask My Teacher to Review

> **Status: planned.** Each new function, file and tool this document names as new does not exist yet; it is a proposal until its item is built, and the item's PR removes it from this note.

> **Filed 2026-12-09** for item 6.1 in [`SPRINTS_2027-01.md`](../SPRINTS_2027-01.md) (readiness review, build 1), and used by the pilot's audit trail ([`PILOT_AUDIT_TRAIL_DESIGN.md`](./PILOT_AUDIT_TRAIL_DESIGN.md)) and administrator report. **It changes what a student sees, so it is a proposal until the operator says "build".** Re-verify file and line references at pickup.

> **Reviewed 2026-12-12 against the code** (four reviewers, the operator's request). Verdict: **adopt with changes.**
> - The waiting strip is in `07_TeacherDashboard.js` (`_tdWaitingStrip_`), over its size budget, not in `00d`; the hook is one line, the code in a new file.
> - The system-text screen neutralizes, it does not reject: a note is stored as `sheetSafeText_(neutralizeSystemText_(…))`, as turn-in answers are (`71`). The "rejected with the same message" test is wrong.
> - The card's button means an edit to `13_StudentDashboardPage.html` (budget-listed): follow `71b`'s pattern.
> - **A free-text note can disclose harm** and never passes 7.3's tripwire: run the tripwire over notes, or launch without the note field.

A student who thinks the AI's feedback is wrong, or does not understand it, has no way to say so except to tell the teacher in person. The pilot's transparency test asks that a student can ask for a human review. This is the smallest build that gives it and gives the teacher a record.

## Principles that shape the design

- **A human decides.** Nothing about the request changes a score or a rating by itself. The teacher reads the work and the feedback, then acts through the controls that already exist.
- **No new AI call.** The button writes a row and notifies a person.
- **The student's note is student text.** It goes through the same screen as any student free text (`00f_SystemTextScreen`) and is stored under a retention rule, entered in the data map.
- **Nothing in the Doc changes.** The feedback comment (`CAS feedback (AI), …`, built in `37_FlowInputBuilder.js`) stays as it is. The result line already says "Formative feedback: your teacher can review this."
- **Safety is not routed here.** A request that mentions harm is the safety hold's job (7.3), and this design never treats a request as an alert.
- **New code goes in a new file** (`13f` is free per the sprint row); `13_StudentDashboard.js` and `07_TeacherDashboard.js` are over their size budgets and may not grow.

## What the student sees (a proposal)

- On a feedback result, a button: **"Ask my teacher to look at this."** One optional short note (up to 300 characters): "What seems wrong or unclear?"
- After sending: "Sent. Your teacher will look at it." Later, the card shows the status: **Sent**, **Seen**, **Done**. If the teacher added a line, the student sees it.
- One open request per student per attempt; a second tap changes nothing and says so.

## The data

A new Central Ledger tab, `ReviewRequests`:

| Field | Holds |
|---|---|
| RequestedAt | Time |
| ConfigID | The student's workspace ID, as in `EvaluationLog` |
| LessonID, Attempt | Which result |
| ResultRef | The `EvaluationLog` row it is about |
| Note | The student's note, after the screen; may be empty |
| Status | `OPEN`, `SEEN`, `RESOLVED` |
| ResolvedAt, Resolution | When, and one of: feedback stands, feedback corrected, reteach, other |
| TeacherLine | An optional line the teacher chose to show the student |
| Severity | Teacher-set: routine or concern. A concern is a flag for the teacher's own follow-up; it sends nothing |

The tab is entered in `FERPA_DATA_MAP.md` with its purpose, who reads it (the student's teacher and the operator), and its retention tier, which is decided with D-B and recorded as the operational tier until then. The same tab serves as the pilot's incident log.

## What the teacher sees

- The **waiting strip** (in `00d_TeacherDashboardShared.js` and the dashboard page) lists open requests with the student, lesson, attempt and note, oldest first, each linking to the student's Doc.
- The teacher marks one Seen when opened and Resolved with a resolution and, if wanted, a line. A rating change is made in the existing controls and is joined to the request by id (7.1 records it); the request does not make the change.
- A request open longer than a set number of school days appears in the morning check as a count.

## What is measured

Weekly counts by course in `Measures`: opened, resolved, median hours to resolve, and the share of attempts with a request. Cells below the minimum group size are suppressed. These feed the administrator's report and the evaluation plan's safety-and-trust question.

## Acceptance

- The button writes one row; a second tap while one is open writes none.
- A note that trips the screen is rejected with the same message as any other student text, and nothing is written.
- No row exists for a request made by a student about another student's result: the ConfigID is taken from the signed-in student, never from the page.
- Marking Seen and Resolved updates the row once each, and a rating change made afterward is joined by id without being made by this code.
- The waiting strip lists open requests oldest first and drops a resolved one.
- The weekly counts match the rows; a small cell is suppressed.
- `student-data-scan` is clean on fixtures; the tab is in the data map and the retention check names it.

## Not in this design

- Any change to a score, rating, or the AI's feedback.
- Anything that contacts a family, a counselor or another adult.
- The history view of what a student was told (6.2).
