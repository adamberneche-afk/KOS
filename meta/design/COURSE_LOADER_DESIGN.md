# Technical Design: The Course Loader

> **Status: rejected 2026-12-12; superseded by [`cas-ccps/docs/ADD_A_COURSE.md`](../../cas-ccps/docs/ADD_A_COURSE.md) (2026-12-13).** Each new function, file and tool this document names does not exist, and will not be built.

> **Filed 2026-12-09** for [`SPRINTS_2027-03.md`](../SPRINTS_2027-03.md) (items Q6 and Q10). It serves the pilot's handover kit (item 19.2 in [`SPRINTS_2027-02.md`](../SPRINTS_2027-02.md)). Re-verify file references at pickup.

> **Reviewed 2026-12-12 against the code** (four reviewers, the operator's request). Verdict: **rejected as designed (a second copy).** The load is `importCourseData()` (`51_CourseYearBuilder.js`), which ends in `checkCourseData()`, already comparing the live tabs with the expected counts from `courses.json` (synced by `tools/cas-ccps/sync-course-table.js`, tested in `course-year-builder.test.js`). The SOL, by-design and no-lesson counts are generated into `SOL_ALIGNMENT.md` by `build-sol-alignment.js`; registry and graph consistency is `competency-graph.js`. `verifyCourseLoaded` and `--expect` would copy them ("Copies drift"). **Replacement:** a short "add a course" runbook (`courses.json`, the sync, the builders, `importCourseData`), and at most a `--course` filter on the existing tools.

Three courses are loaded by hand today, from the VDOE frameworks: 8175, 8177 and 8110. The steps are in many files (`cas-ccps/data/` holds `CompetencyRegistry.csv`, `CompetencyGraph.csv`, `CompetencyRubrics.json`, `courses/` and `sol-correlations/`; the importer is `importCompetencyRubrics()` and `validateRubricImport()` in `32_CompetencyRubricImporter.js`; the builders are in `tools/cas-ccps/`). A second teacher or another division loading a course would repeat the hand work and could not tell what was missing until something broke.

## Principles that shape both items

- **Say what is missing before anything is written.** The report is read-only and runs first.
- **Counts, not content.** Reports carry counts, competency ids and file names. No student data enters course data and none appears in output.
- **The editor does the writing.** The importer runs in Apps Script, so the Node side prepares and checks, and ends by printing the editor steps. It does not call Apps Script.
- **A claim is made only with its proof.** The report states SOL alignment only for competencies tied to a source in `sol-correlations/`; the rest are "needs a source", as the alignment record already does.
- **No growth in budgeted files.** New code goes in new files under `tools/cas-ccps/`.

## Q6: A course readiness report

**Problem.** After 8110 was loaded there was no way to see, in one place, how complete it was: competencies, rubrics, SOL correlations, lessons.

**Design.**

- `tools/cas-ccps/course-check.js <course>` reads the course's data and prints:
  - competencies in the registry and in the graph, and any in one but not the other;
  - competencies with no rubric in `CompetencyRubrics.json`, and rubrics whose competency is unknown;
  - competencies with a source in `sol-correlations/`, with none ("needs a source"), and by design (as the alignment record defines it);
  - competencies with no lesson yet, and lessons whose competency is unknown;
  - `--expect <n>`: the count the framework says there should be, so a short import is caught.
- It exits 1 on a hard problem (an unknown id, a rubric with no competency, a count that disagrees with `--expect`) and 0 with warnings listed for gaps that are allowed (a competency with no lesson yet).
- `--json` prints the same as data, for the state page and the loader.

**Acceptance.**

- On the repo's 8177 data, the counts match `SOL_ALIGNMENT.md` (96 of 108 correlated, 12 by design), and the report exits 0.
- On the 8110 data, it reports the 101 competencies, the 7 with no lesson yet, and the SOL state as the files say.
- A fixture with an unknown competency id in a rubric exits 1 with the id named.
- `--expect` with the wrong number exits 1.

## Q10: The loader

**Problem.** The load is a sequence only the operator knows.

**Design.**

- `tools/cas-ccps/load-course.js <course>` runs, in order and stopping at the first failure: the readiness report (Q6), the builders that make the course's files (`build-unit-rubrics`, `build-sol-alignment`, `build-lesson-assignments`, as the course needs), then the report again.
- It ends by printing the editor steps with the function names: `importCompetencyRubrics()` then `validateRubricImport()` in the project that holds the registry, and the course's setup steps; it does not run them.
- An editor function, `verifyCourseLoaded('<course>')`, compares the live tab counts to the course data's counts and prints one verdict, so the operator can prove the editor step matched the files.
- A dry-run flag prints every file the loader would write and writes none.
- It refuses to run for a course whose readiness report has a hard problem, and says why.

**Acceptance.**

- A fixture course loads end to end in the sandbox, with each builder step run once, in order.
- A failing step stops the run and names the step.
- `--dry-run` writes nothing (a test lists the directory before and after).
- `verifyCourseLoaded` with matching stub tabs says loaded; with one count off, names the tab and the two counts.
- Running the loader twice gives byte-identical files.

## Not in this design

- Calling the importer from Node.
- Creating a course framework from scratch; the VDOE framework is the input.
- Anything that stores or shows student data.
