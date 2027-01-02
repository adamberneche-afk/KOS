# Test and Live-Verification Plan: The Safety Hold

> **Status: planned.** Each new function, file and tool this document names as new does not exist yet; it is a proposal until its item is built, and the item's PR removes it from this note.

> **Filed 2026-12-09** with [`SAFETY_HOLD_DESIGN.md`](./SAFETY_HOLD_DESIGN.md); item 7.3 in [`SPRINTS_2027-01.md`](../../archive/2026-27-Q2/meta/SPRINTS_2027-01.md). **Every fixture uses a neutral placeholder term such as `SAFETY_TEST_TERM`, never a real phrase, and made-up students.**

## How proof is split

| Layer | What it can prove | What it cannot |
| --- | --- | --- |
| CI (`node --test`, `student-data-scan`) | A match or a flag holds the feedback, creates an alert and a row, and nothing carries text; a failure holds; release and discard work once | That the alert reaches a person, in time, at any hour |
| The operator's live test | The test alert arrives where and how the division wants | That a real concern would be handled well |
| The division | The procedure, the term list and the student-facing line | |

A passing test is not evidence that anyone would be reached. The operator confirms arrival by saying so, with the mail settings in use.

## Baseline, captured before the build

| Baseline | How |
| --- | --- |
| The division's written procedure: who, how fast, after hours | From the 5.2 meeting |
| The approved term list owner and the approved student-facing line | The same |
| The alert channel's result on the daily acknowledged test (Q7) | A week of acknowledgments |

## CI

- A submission with the test term: a hold row, an alert payload with a count and the lesson and **no text**, and no AI job.
- A submission without it: unchanged behavior (the existing Flow 2 tests pass).
- A harvested Flow 2 result with the flag: feedback not posted, hold row, alert. Without it: posted.
- A forced throw in the tripwire or the flag read: the feedback is held and the failure is counted.
- Release posts once and a second release does nothing; discard posts nothing; both record reviewer role and time.
- A hold older than the limit sends one escalation, once.
- The student's view for a held attempt equals the neutral line and nothing else.
- No row, log line or alert contains the test term or any submitted text (`student-data-scan` and a direct assertion).
- Turning the setting off logs in `ConfigChangeLog` and shows in the morning check.
- The data map has the tab and the retention check names it.

## Live (the operator, with the division's procedure in hand)

1. Run the alert fixture. Confirm the test alert email arrives, where the teacher will see it at once, and who else received it.
2. With a test student and the test term, submit; confirm the hold, the alert, the neutral line the student sees and the strip entry.
3. Release it as the teacher and confirm the feedback posts once.
4. Leave one hold open past the escalation time and confirm the second alert.

## What to paste back

The fixture alert's arrival (yes or no, and the time), the strip entry with names removed, and the week's counts of holds and releases. Counts and ids only.
