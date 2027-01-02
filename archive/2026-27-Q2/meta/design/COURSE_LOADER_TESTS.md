# Test and Live-Verification Plan: The Course Loader

> **Status: planned.** Each new function, file and tool this document names as new does not exist yet; it is a proposal until its item is built, and the item's PR removes it from this note.

> **Filed 2026-12-09** with [`COURSE_LOADER_DESIGN.md`](../../archive/2026-27-Q2/meta/design/COURSE_LOADER_DESIGN.md); scheduled in [`SPRINTS_2027-03.md`](../SPRINTS_2027-03.md) (Q6, Q10).

## How proof is split

| Layer | What it can prove | What it cannot |
| --- | --- | --- |
| CI (`node --test`) | The report and loader are right on fixture courses and on the repo's three courses | That the importer in the real Ledger wrote the right rows |
| The operator's live run | `verifyCourseLoaded()` against the real tabs | Anything about a course not yet loaded |

## Baseline, captured before Q6

| Baseline | How |
| --- | --- |
| Competencies per course (8175: 113, 8177: 108, 8110: 101) | From `SOL_ALIGNMENT.md` and the data |
| Competencies correlated and by design per course | The same file |
| Competencies with no lesson yet (8110: 7) | The data |

## Q6

**CI.**

- 8177: the report's counts equal the alignment record's (96 correlated, 12 by design, 0 needing a source) and it exits 0.
- 8175: 101 correlated and 12 by design.
- 8110: 101 competencies and 7 with no lesson, and the SOL numbers equal whatever the data files say, so the test passes both before and after the correlations are imported.
- A fixture with a rubric whose competency is not in the registry exits 1 and names the id.
- `--expect` with the wrong count exits 1; with the right count, 0.
- `--json` is valid and carries the same numbers as the text.
- The output carries no student data (`student-data-scan`).

**Live.** None; the report is read-only on repo files.

## Q10

**CI.**

- A fixture course runs every step in order; stubbed builders record their order.
- A failing builder stops the run and the output names it.
- `--dry-run` leaves the directory byte-identical.
- A second run produces byte-identical files.
- A course with a hard problem is refused with the reason.
- `verifyCourseLoaded` with matching stub tabs: loaded. With one count off: the tab and both counts named.

**Live (the operator).** For the next course, or a re-check of 8110: run the loader, do the printed editor steps, run `verifyCourseLoaded('<course>')`, and paste the verdict.

## What to paste back

The readiness report for each course, the loader's printed editor steps, and the `verifyCourseLoaded` verdict.
