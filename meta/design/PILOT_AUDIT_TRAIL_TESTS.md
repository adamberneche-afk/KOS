# Test and Live-Verification Plan: The Pilot's Audit Trail

> **Status: planned.** Each new function, file and tool this document names as new does not exist yet; it is a proposal until its item is built, and the item's PR removes it from this note.

> **Filed 2026-12-09** with [`PILOT_AUDIT_TRAIL_DESIGN.md`](./PILOT_AUDIT_TRAIL_DESIGN.md); scheduled in [`SPRINTS_2027-02.md`](../SPRINTS_2027-02.md) (9.4, 10.1, 12.3).

## How proof is split

| Layer | What it can prove | What it cannot |
| --- | --- | --- |
| CI (`node --test`, `student-data-scan`, gas-lint) | Rows have the right fields and none that hold text; logging never breaks a view; every student-data function logs or is excused | That the real dashboards behave the same under real load |
| The operator's live runs | The log fills, at a sane volume, with the failure count at zero | Anything about the district's own logs |
| The district's IT | What Workspace records and exports | |

## Baseline, captured before 10.1

| Baseline | How |
| --- | --- |
| Teacher-facing server functions that return student-level data | Counted from the code at pickup and listed in the test |
| Flows and what each records per AI response | The 12.3 inventory |
| Dashboard load time for a typical view | The operator notes it once, so a slowdown is noticed |

## 10.1

**CI.**

- One student-level call writes one row; a class-level call writes one row with no pseudonym.
- A fixture log has no column that can hold text; `student-data-scan` is clean on it.
- A forced throw inside `logAccess_` leaves the response byte-identical and increments the failure count.
- Ten loads of one view by one actor in ten minutes make one row with a count of ten; the eleventh after the window makes a second row.
- The coverage test: every function on the baseline list logs or is on the exceptions list with a reason; an entry without a reason fails.
- Weekly counts by role, view and week match the rows; no pseudonym appears in the report.

**Live.** Run the two-week report-only period. Paste the weekly counts and the failure count. The operator confirms the dashboard is not slower than the baseline.

## 12.3

**CI.**

- For each flow added, one fixture result writes one row with the listed fields and no text.
- A response with a review request carries its id; one without says "no teacher action".
- A weekly count below the minimum group size is suppressed.

**Live.** Paste the inventory table and, after a week, the weekly counts by flow.

## 9.4 (document only)

Done when the document names each Workspace event type, who can export it and for how long, and the monthly export is on the runbook. Evidence is the district's written answer.

## What to paste back

The inventory table, the weekly access counts, the failure count, and the district's answer on exports. Counts and names of functions only.
