# Test and Live-Verification Plan: Talk to My Teacher About Feedback

> **Status: CI built 2026-12-12** with item 6.1 ([`REVIEW_REQUESTS_DESIGN.md`](../../archive/2026-27-Q2/meta/design/REVIEW_REQUESTS_DESIGN.md), [`SPRINTS_2027-01.md`](../../archive/2026-27-Q2/meta/SPRINTS_2027-01.md)); pushed 12-12 and checked live 12-19 (queue row `talk-request-check`). Made-up students, names and text only.

## How proof is split

| Layer | What it can prove | What it cannot |
| --- | --- | --- |
| CI (`tests/cas-ccps/talk-requests.test.js`, `student-data-scan`) | Eligibility, one row per request, only for the signed-in student, the caps, the teacher's list and Talked, the morning count, no text box | That a real student finds the button, or that the real dashboards render it |
| The operator's live run | One request end to end on a test student: the card, the list, Talked, the card after | Behavior at class scale |
| A student-facing read | That the wording is clear to a student | |

## Baseline, captured before the push

| Baseline | How |
| --- | --- |
| How many students tell the teacher in person that feedback is wrong, in a week | The teacher's own count |

## CI (built)

- Not offered on a first Revise; offered on the second; the request writes one row with every field.
- A second request while one is open is refused, naming the open lesson; a second tap on the same work writes nothing.
- Another student's file is refused: the row is the signed-in student's own.
- The teacher's list holds only their own students; Talked writes once and a second mark says so.
- The fourth request in a marking period is refused; a new marking period resets it.
- The morning check counts open requests, no names.
- The student card has no text input.

## Live (after the push)

1. As a test student with work returned Revise twice, sign up with a reason. The card says you're on the list.
2. On the Teacher Dashboard, the Talk to list shows the request. Mark it Talked with an outcome.
3. The student's card says you talked. The next morning check has no open count.
