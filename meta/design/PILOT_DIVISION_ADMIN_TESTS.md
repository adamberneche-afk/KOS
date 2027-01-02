# Test and Live-Verification Plan: The Division Administrator's View

> **Status: planned.** Each new function, file and tool this document names as new does not exist yet; it is a proposal until its item is built, and the item's PR removes it from this note.

> **Filed 2026-12-09** with [`PILOT_DIVISION_ADMIN_DESIGN.md`](./PILOT_DIVISION_ADMIN_DESIGN.md); scheduled in [`SPRINTS_2027-02.md`](../SPRINTS_2027-02.md) (11.4, 14.2, 19.2).

## How proof is split

| Layer | What it can prove | What it cannot |
| --- | --- | --- |
| CI (`node --test`, `student-data-scan`) | The report is built from the records, carries no student data, suppresses small cells and is view-only | That the administrator can use it |
| The exercise with the administrator | That a person who is not the operator can read it and act | Whether they would on a real bad day |

## Baseline, captured before 14.2

| Baseline | How |
| --- | --- |
| What 6.3's weekly view shows today | Open it once and list the columns |
| Who the named administrator is and what they can already open | The meeting in 5.2 |
| Minutes for the operator to answer "how is CAS doing?" for the division | Time it once |

## 14.2

**CI.**

- Fixtures for each of the seven sections build, and each section is present.
- No cell in any fixture report matches an email, a Drive ID or a pseudonym; `student-data-scan` is clean.
- A group of fewer than the minimum shows "fewer than N".
- Two builds on the same fixture are identical.
- The build's sharing step requests view-only access and no more; a test fails on edit access.

**Exercise.** The operator plants one ATTENTION line (for example a paused flow) and asks the administrator, using only the report and the runbook, what is wrong and what to do. Record what they got right and what they missed.

## 11.4

The first meeting is the test: the agenda is followed, and the output is a decision row or a note that there was none. Record how long it took.

## What to paste back

The report from the first live month with the section headings and counts, the exercise's result, and the minutes the meeting took.
