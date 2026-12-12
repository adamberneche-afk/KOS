# Test and Live-Verification Plan: Ask My Teacher to Review

> **Status: planned.** Each new function, file and tool this document names as new does not exist yet; it is a proposal until its item is built, and the item's PR removes it from this note.

> **Filed 2026-12-09** with [`REVIEW_REQUESTS_DESIGN.md`](./REVIEW_REQUESTS_DESIGN.md); item 6.1 in [`SPRINTS_2027-01.md`](../SPRINTS_2027-01.md). Made-up students, names and text only.

## How proof is split

| Layer | What it can prove | What it cannot |
| --- | --- | --- |
| CI (`node --test`, `student-data-scan`) | The row is written once, only for the signed-in student, with the screen applied; the strip, the counts and the data map agree | That a real student finds the button, or that the real dashboard renders it |
| The operator's live run | One real submission end to end on a test student | Behavior at class scale |
| A student-facing read | That the wording is clear to a student | |

## Baseline, captured before the build

| Baseline | How |
| --- | --- |
| How many students tell the teacher in person that feedback is wrong, in a week | The teacher's own count |
| The feedback card's current wording | Copied into the PR |

## CI

- One tap writes one row with every field above; a second tap while open writes none and says so.
- A note matching the injection screen is rejected and no row is written.
- A request carrying another student's ConfigID is ignored: the ID comes from the session.
- Seen then Resolved each update once; Resolved with a line stores the line; the student's view shows the status words from the design and the teacher's line.
- The waiting strip fixture lists open requests oldest first and drops a resolved one.
- A request older than the limit appears in the morning check as a count, not a name.
- Weekly counts match the fixture rows; a cell under the minimum is suppressed.
- `student-data-scan` is clean; the data map has the tab; the retention check names it.
- A rating change made in the existing controls after a request is joined by id and the request code never writes a rating.

## Live

On a test student: submit work, get feedback, tap the button with a made-up note, and confirm the row, the strip entry and the status the student sees. Resolve it and confirm the student's card changes. Paste the three screens with the names removed.

## What to paste back

The baseline count, the test student's three screens, and the first week's counts.
