# Adding a course

The steps that take a new course from the repo to live, in order. Each step
is done by tools and functions that already exist; this page only orders
them and links the detail. 8110 (Marketing Exploration) went through it in
November and December 2026.

Two things shape the steps:
- **A course is one row in `cas-ccps/data/courses/courses.json`.** Every
  tool and `00_SharedConfig.js` read the course list from it.
- **A new course runs on its lesson schedule, not the pacing guide.**
  `PacingGuide_CAS_Context.json` has columns for 8175 and 8177 only. The
  lesson for a day comes from `LessonSchedule` (55) first
  (`resolveUnitForCourseDate_`, 31), so a course whose lessons are dated
  needs no pacing-guide columns.

## In the repo (a Claude Code session, one PR)

1. **The course row.** Add the course to `courses.json`. Its `_note`
   explains each field:
   - `word` is the word that names the course in a class name. The first
     course whose word matches wins, so a word contained in another
     course's word goes first.
   - `format` is `lesson-nn` (`L01.md`…) or `slug` (files named by slug,
     ordered by the course's `PACING_GUIDE.md`).
   - `persona` is the feedback voice.
   - `outsideLessons` lists the competencies rated outside CAS (DECA,
     work-based learning).
   - `expected` holds the registry and rubric counts `checkCourseData()`
     compares. Leave it until step 3 gives the count.
2. **Write the course table:** `node tools/cas-ccps/sync-course-table.js`.
   This rewrites 00's `COURSE_TABLE` block, which feeds `SCHOOL_COURSES`'
   default and 51's expected counts.
3. **The competencies and rubrics.** Use the course's CTE Resource Center
   export:
   `node tools/cas-ccps/import-cartridge-rubrics.js <export>.imscc --course <code>`.
   - It replaces the course's rows in `cas-ccps/data/CompetencyRegistry.csv`
     and `CompetencyRubrics.json`, and prints the count. Put the count in
     `expected`, then run step 2 again.
   - With `--out <file>` it writes only the rubrics, for review first.
4. **The lessons** go in `cas-ccps/curriculum/lessons/<code>/`, with
   `prompts/`, and `PACING_GUIDE.md` for a `slug` course. Each lesson also
   gets entries keyed by lesson in that folder's `COMPETENCY_TIERS.json`,
   `STUDENT_CRITERIA.json`, `PARTS.json` and `VIDEO_LINKS.json`.
   - The lesson files mirror the teacher's Drive docs.
   - A revision waits in `<code>/REVIEW/`.
   - See `meta/AGENT_NOTES.md`, "Lesson drafts" and the notes after it.
5. **Run the generators,** in this order. Each also has a `--check` form.
   - `build-lesson-assignments.js` writes `55b`.
   - `build-unit-rubrics.js` writes `53b` and the unit rubrics, but only for
     pacing units that list the course, so a new course may get none.
   - `build-dashboard-lessons.js`, `build-dashboard-demo-lessons.js` and
     `build-dashboard-review.js` write `13c`, `13b` and `13d`.
   - `build-canvas-cartridge.js` writes `<code>.imscc` and `79b`.
   - `build-sol-alignment.js` writes the SOL record. A course with no SOL
     source shows every competency as "needs source", which is allowed.
   - All are in `tools/cas-ccps/`. The list and outputs:
     [`tools/README.md`](../../tools/README.md), "Generators".
6. **Optional:**
   - SOL correlations in `cas-ccps/data/sol-correlations/`.
   - Links to the other courses' competencies in `data/CompetencyGraph.csv`
     (`competency-graph.js --seed-parallels`; links stay PROPOSED until the
     operator approves them).
7. **Run `npm run check`,** not `check:fast`. The test suite is what runs
   the generators' `--check` (`two-course-golden.test.js`), compares
   `expected` with the data files (`course-year-builder.test.js`), and
   fails a lesson key whose course isn't in the table (the data axioms).

## Live (the operator)

1. **Push** after the PR merges: `node run.js --latest`
   ([`tools/clasp-sync/README.md`](../../tools/clasp-sync/README.md)).
   The course reaches the Central Ledger, the Teacher Dashboard and the
   Student Dashboard.
2. **Upload the three data files to the teacher's Drive folder,** by
   exactly these names:
   - `CompetencyRegistry.csv` and `CompetencyRubrics.json`, from
     `cas-ccps/data/`;
   - `PacingGuide_CAS_Context.json`, from `cas-ccps/curriculum/`.

   First delete the older copies and empty the trash: the importers look in
   the teacher folder first, then search all of Drive, so an old copy can be
   read instead.
3. **In the Central Ledger, run `importCourseData()`.** It runs the three
   importers, then `checkCourseData()`. Success logs
   `[S51] Course data OK: registry, rubrics, <n> pacing unit(s), <m> no-school day(s).`
   A wrong count logs one line naming the course and both counts.
4. **Date the lessons:**
   - In the Central Ledger, run `seedLessonSchedule()` (55).
   - On the Teacher Dashboard's 📅 Lessons panel, use **Course starts** to
     date the course from its first day
     ([`features/lesson-schedule.md`](features/lesson-schedule.md)).
5. **Make sure class names name the course.**
   - The class names in `ClassSchedule` and Canvas must contain the
     course's code or its `word` (`schoolCourseOf_`, 00).
   - If `SCHOOL_COURSES` is set as a Script Property or a `_CONFIG` row,
     that value wins over the table and must list the new course. Check
     both places; with neither set, the table's list is used.
6. **Check the lessons:**
   - `previewUpcomingLessons()`, then `buildUpcomingLessons()`.
   - A slot skipped as `UNKNOWN_COURSE` has a class name with no course in
     it. One skipped as `NO_UNIT` has no dated lesson.
7. **Work templates:** `previewWorkTemplates()`, then
   `makeMissingWorkTemplates()` (68b). These make a `WORK_TEMPLATE_<part>`
   row for each new part that needs one.
8. **Canvas:**
   - Import `<code>.imscc` once, through Settings → Import Course Content
     ([`features/canvas-cartridges.md`](features/canvas-cartridges.md)). A
     course's first import is safe; never re-import a full cartridge after
     that.
   - Then the rosters: `prepareRosterSections()` and `CanvasSectionMap`
     ([`SETUP_GUIDE.md`](SETUP_GUIDE.md), Step 9).
9. **The rollout:** run `previewLessonRollout()` and read what it would do
   for the course. In the Teacher Dashboard's ⚙ Settings, **Nightly lesson
   rollout** (`ROLLOUT_AUTO_APPLY`): `all` takes the new course in at once;
   a list of codes takes it only once its code is turned on
   ([`features/lesson-rollout.md`](features/lesson-rollout.md)).

When a course is added, the PR adds each live step as a row in the
operator's queue (`meta/OPERATOR_QUEUE.json`), so the daily primer tracks
them.
