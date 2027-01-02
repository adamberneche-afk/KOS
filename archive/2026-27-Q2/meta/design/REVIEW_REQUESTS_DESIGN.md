# Technical Design: Talk to My Teacher About Feedback

> **Status: built 2026-12-12** (item 6.1 in [`SPRINTS_2027-01.md`](../../archive/2026-27-Q2/meta/SPRINTS_2027-01.md)), in `cas-ccps/scripts/91_TalkRequests.js` (shared), `91b`/`91c` (Student Dashboard) and `91d`/`91e` (Teacher Dashboard). Pushed 12-12 (#734); the live check was done 12-19 (queue row `talk-request-check`).

> **Filed 2026-12-09** as "Ask my teacher to review": a button and an optional typed note, a teacher's typed line back, statuses Sent / Seen / Done. **Reviewed 2026-12-12** against the code (four reviewers): adopt with changes, the largest being that a free-text note can disclose harm and never passes 7.3's tripwire.

> **The operator's decisions, 2026-12-12**, which replaced that design:
> 1. *Enough friction that students don't abuse it.* It is offered only on work that came back Revise at least twice; one open request per student; 3 per marking period.
> 2. *It should end in a face-to-face talk, not another typed message.* The student signs up for a talk; neither side types anything. The reason is one of three fixed choices; the teacher's outcome is one of three fixed choices. No note, no teacher line, no Seen step.

A student who thinks the AI's feedback is wrong, or does not understand it, can sign up to talk with the teacher about that piece of work. The teacher gets a short list of who to talk to and marks each talk done. The pilot's transparency test asks that a student can ask for a human review; this gives it, and gives the teacher a record.

## Principles

- **A human decides, in person.** Nothing about the request changes a score or a rating. The teacher talks with the student and acts through the controls that already exist.
- **No typed text, either way.** The reason and the outcome are fixed choices, so there is no student text to screen and no harm disclosure that misses 7.3's tripwire. Safety is not routed here.
- **No new AI call.** A tap writes a row.
- **Nothing in the Doc changes.** The feedback comment stays as it is.
- **New code in new files.** `13`, `13_StudentDashboardPage.html` and `07` are budget-listed: each gets one changed line.

## Who may ask, and how often

Checked on the server (`91b`'s `_talkRequest_`), under a lock, against the signed-in student's own Ledger row (`findOwnLedgerRow_`, 13), never the page:

| Rule | Value | Refusal shown |
|---|---|---|
| The work's latest result is Revise, and it has come back Revise at least twice | `TALK_MIN_REVISES` = 2 (counted in `EvaluationLog`) | "Not yet" |
| Not already talked about at this attempt | | "You talked about this one" |
| One open request at a time | | "You're on the list for <lesson>" |
| A cap per marking period (`currentTerm_()`) | `TALK_PER_TERM` = 3 | "You've used your 3 talks this marking period" |
| A reason from the fixed list | `TALK_REASONS` | |

A second tap on the same work returns "already on the list" and writes nothing.

## What the student sees

On a work card that qualifies: **"Talk to my teacher about this feedback."** Opening it shows three choices (I don't understand it · I think it's wrong · Something else) and a button. After sending: "You're on the list. Your teacher will find you to talk." Once the teacher marks it, the card says they talked. The card never shows a text box (tested).

## The data

A new Central Ledger tab, `TalkRequests` (`91`'s `TALK_HEADERS`): RequestId, RequestedAt, Term, StudentEmail, StudentConfigID, StudentFileID, Attempt (the check count when asked), Reason, Status (`OPEN`, `TALKED`), TalkedAt, Outcome (the feedback stands · the feedback was wrong · reteach), Concern (a yes/no flag for the teacher's own follow-up; it sends nothing), TeacherEmail. It is in `FERPA_DATA_MAP.md` and in 57's retention schedule as working data until D-B decides its tier. The same tab serves as the pilot's incident log: an outcome of "the feedback was wrong" is the incident.

## What the teacher sees

- A **Talk to** list at the top of the Teacher Dashboard (`91e`, loaded by `getTalkList()`), oldest first: the student, period, lesson, attempt, reason, how many days waiting, how many talks they've used this marking period, and a link to the work. Only the teacher's own students.
- Each row: an outcome choice (it starts on "Choose…", so none is recorded that wasn't picked), a Concern box, and **Talked** (`markTalked()`), which writes the four cells once; marking an already-marked request changes nothing and says so.
- The morning check (86) counts open requests and the oldest's age, no names.

## Acceptance (`tests/cas-ccps/talk-requests.test.js`)

- Not offered until the second Revise; offered after it; a request writes one row with every field.
- One open request at a time; a second tap on the same work writes nothing.
- The file and ConfigID are checked against the signed-in student's own row.
- The teacher's list shows only their own students; Talked writes once.
- The fourth request in a marking period is refused.
- The morning count; the card has no text box; the pages are wired.

## What is measured

`91f`'s `talkMeasures_()`, run by 69's weekly report (`reportEvaluationHealth()`), rewrites a `TalkMeasures` tab in the Ledger: per week and course, requests (by the week asked), still open, Flow 2's Revise count and requests per Revise, talks (by the week talked), median days from asking to talking, the three reasons and the three outcomes, and concerns. Counts only. The report's log gets one line. The administrator's view (6.3) is where small cells get suppressed; the teacher's own tab keeps them.

## Not in this design

- Any change to a score, rating, or the AI's feedback.
- Anything that contacts a family, a counselor or another adult.
- The history view of what a student was told (6.2, `90`).
