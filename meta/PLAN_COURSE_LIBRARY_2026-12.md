# Teachers build their own courses: lessons in the Ledger, a shared library

Proposed 2026-12-19, from the operator's answers that day. It is the plan for
packaging steps 4 and 5 (the archived `PLAN_2026-11.md`, "Packaging CAS for
more teachers"; what is left is in [`PLAN_2027-01.md`](./PLAN_2027-01.md),
"More teachers") and replaces the repo-only path in
[`cas-ccps/docs/ADD_A_COURSE.md`](../cas-ccps/docs/ADD_A_COURSE.md) for any
teacher but the operator. Each phase is its own PR. **Status (2026-12-20):**
phases 1–5, 5b and 7 are built (#805–#822), C1 and C3 are decided, and the
installer that step 4 uses is built (#823–#829); phase 6 waits on C2. The
pilot teacher teaches 8110 (D10, the operator, 12-20).

## What the operator decided (2026-12-19)

1. **Packaging is back on.**
2. **Step 4's sandbox install is run by a pilot teacher**, the one whose course
   is not yet in CAS. They need tools to build their own curriculum, and a
   guide for both. (12-20: the pilot teaches 8110, D10; the tools stay for
   any teacher who builds their own.)
3. **Teachers design their own lessons**, with a thinking partner that helps
   them gather the materials, documents and data a lesson needs and tie it
   into their CAS install.
4. **Lessons live in each install's Central Ledger.** A course library is
   kept as well, for teachers who choose to share.
5. **Access to the library depends on sharing:** a teacher who builds
   curriculum and shares it gets the library, as spokes do with the
   Mothership hub.
6. **The thinking partner comes in two forms:** a Claude Project, and Gemini
   skills (Gems are being phased out).

## Where it stood (measured 2026-12-19, before phase 1)

- **Lessons are code today.** The builder (`build-lesson-assignments.js`, 860
  lines of Node) turns the lesson files into `55b_LessonAssignmentData.js`
  (93 lessons, about 13 KB each, 3 MB in all). Other generators make 13b,
  13c, 13d, 53b and 79b from 55b. 14 Ledger files read `LESSON_ASSIGNMENTS`
  directly. The Student Dashboard reads `DASH_LESSON_INFO` (13c).
- **The teacher-side authoring half exists.** The Teacher Dashboard's 📅 Lessons
  panel already edits a lesson and starts a new one (`65_LessonDrafts.js`),
  checked with the builder's rules. What the teacher writes becomes a
  `LessonDrafts` row. But only a Claude Code session can turn a draft into a
  lesson, and it reads only the operator's Ledger.
- **A new course's competencies** come from its CTE Resource Center export,
  through a Node importer (`import-cartridge-rubrics.js`). The Ledger then
  loads them from Drive files (`importCourseData()`, 51).
- **The repo is public (D11).** Anything in it can be read by anyone, so
  shared lessons kept in this repo couldn't be withheld from teachers who
  haven't shared. See decision C1.
- **The old rubric review form** (`08_TeacherConfirmationStep.js`, the
  Assignment Review & Confirm form) is not how lessons are authored. The
  lessons panel and the thinking partner are. Retire it once phase 3 is
  live, after checking that the operator's own install no longer uses it.
  (12-20: the operator chose to retire it; a code PR.)

## The design

**One lesson record, two sources.** A lesson is a 55b record wherever it
lives. One accessor answers "which lessons does this install teach": the
library's lessons built into the code (55b), overlaid by the install's own
`Lessons` tab, which wins for the same key. The tab holds one row per lesson:
key, course, status and the built record as JSON, which fits in a cell.
An install with no rows runs exactly as today.

**The builder runs in Apps Script too.** Its rules move into one file that
the Ledger runs and the Node tools load, so there is one copy, not two (the
second-copy rule). A teacher's accepted draft is built in their own Ledger
and goes live on their next rollout, with no repo step and no push.

**A course starts in the Ledger.** "Start a course" takes the course's CTE
Resource Center export from the teacher's Drive (the Ledger already unzips:
74) and writes the CompetencyRegistry and CompetencyRubrics rows. The course
then needs one `courses.json` row's worth of settings, kept in the Ledger.

**The thinking partner works from the course outward.** The kit holds:
- the lesson format and the builder's rules, as a checklist;
- the course's competencies, exported from the teacher's Ledger;
- how to gather materials: the teacher's Drive docs, VDOE's framework, and
  sources the teacher names.

Its output is a lesson in a block the lessons panel pastes in ("Paste from
your designer"), checked there with the same rules. The kit is generated
from the repo's own files (as `tools/rtp-harness/` does for the RTP) into two
targets: Claude Project instructions and knowledge files, and Gemini skills.
It carries no operator data. Each teacher sets it up in their own account.

**Sharing and the library.** "Share this lesson" exports a lesson's record:
lesson text only, scanned for student data before it leaves. An accepted
contribution joins the library. A teacher whose contribution was accepted
gets library access; the import adds a library lesson to their `Lessons`
tab, where they can adapt it.

## Decisions needed (queue rows)

| # | Decision | Options | Leaning |
|---|---|---|---|
| C1 | **Where the library lives, given the repo is public** (`library-home`) | (a) a shared Drive folder; (b) a private GitHub repo; (c) this repo | **Decided 2026-12-20 (the operator): this repo, until the operator confirms that any teacher has the rights to the lessons they create (C2).** Until then the repo holds the operator's own courses, and each teacher's lessons stay in their own install's Ledger, unshared. Where the library moves once teachers' lessons can be shared is decided with C2 |
| C2 | **Who may share what** (`curriculum-license`) | Who owns lessons a teacher writes for their district (often the district); the license shared lessons carry; whether sharing stays inside the district for now | **The gate (12-20):** the operator gets confirmation that a teacher has the rights to the lessons they create. Then the license and the library's home are decided; phase 6 waits on it |
| C3 | **How a Gemini skill is packaged** (`designer-gemini-format`) | The operator's own RTP skills (L21) are the working example | **Decided 2026-12-20 (the operator):** one skill, `design-cas-lesson`; the teacher attaches the course's competencies file in the chat; the kit's builder writes the skill's zip into the repo (#817) |

## Phases (one PR each, in order)

1. **One lesson accessor.** **Built 2026-12-19 (#805):** `55c_Lessons.js`; 18 files
   read lessons only through it (`lesson-accessor.test.js` fails any other read),
   and it returns the generated data itself for every lesson, course and part.
2. **The `Lessons` tab overlay.** **Built 2026-12-19 (#806):** 55c reads the tab
   once a run (cached 10 minutes); a LIVE row replaces or adds a lesson, with its
   parts and card; the Student Dashboard's cards follow it; a bad row is skipped
   and named by the data axioms' R7. Nothing writes the tab until phase 3.
3. **The builder in Apps Script.** **Built 2026-12-19 (#807):** the tier,
   milestone and definition-of-done rules are one file, `55d_LessonRules.js`,
   which both Node builders run (every generator's `--check` unchanged). With
   `LESSON_DRAFTS_BUILD=LEDGER` on the Teacher Dashboard (65b), a submitted
   draft is built at once and PROPOSED; accepting it writes a LIVE `Lessons`
   row and the draft is MERGED. All 28 lessons without parts rebuild
   byte-for-byte from the CompetencyRubrics tab, which now keeps each task's
   `definition` (re-run `importCompetencyRubrics` once). Not built here: a
   task left to a brief, and a lesson with parts; both go through the repo
   import (`LESSON_IMPORT_PROCEDURE.md`). Since #822 the Ledger build is the
   default and `LESSON_DRAFTS_BUILD=REPO` opts out.
4. **Start a course in the Ledger:** from the CTE export, plus the course's
   settings. Canvas: the weekly cartridges (79) include the install's lessons.
   **Started 2026-12-20 in two PRs. 4a (#809):** a row of the Ledger's
   `Courses` tab names the course (code, word, title; optionally the title
   documents use, subject and persona) and its export in Drive;
   `previewStartCourses()` reads it and writes nothing, `startCourses()`
   writes its CompetencyRubrics and CompetencyRegistry rows, adds it to
   SCHOOL_COURSES and marks the row LIVE (51c). The export's parsing rules
   are one file, `51b_CourseExport.js`, which the repo importer runs too. A
   LIVE row is the course's settings for the warm-up prompts, a new lesson
   and the course-data check (55e). Not covered: a started course's pacing
   guide and warm-up plan, and the competencies rated outside lessons (DECA,
   WBL), which stay with the course table. **4b (#810):** a LIVE
   `Lessons` row goes in the weekly Canvas cartridge (79), its assignment
   written in the Ledger by the rules the repo builder runs
   (`79c_CanvasAssignment.js`; the builder's `--check` unchanged, and every
   lesson rebuilt from the tab equals 79b), so a course started in the
   Ledger gets its cartridges too.
5. **The designer kit,** both targets, and the lessons panel's paste-in.
   **The Claude half (#811):** `cas-ccps/lesson-designer/`, its
   instructions generated from `core/DESIGNER.md` with the block format (65d)
   and the checker's rules (55d) filled from the code; the lesson editor's
   "Paste from your designer" fills the form from a block and downloads the
   course's competencies for the designer (65d). **The Gemini half (#817):**
   the same core built as one skill, `gemini-skill/design-cas-lesson.zip`,
   the competencies file attached in the chat (C3).
5b. **A lesson can start anywhere** (the operator, 12-20: "a lesson can start
   in any place and gets mapped out… If the data is blank, we can probably
   tell where we need to go to get it"). Every lesson goes through the same
   stages (text, competencies with tiers, in CAS, scheduled, on Canvas),
   whether it starts in the designer, in a teacher's own doc, in their Canvas
   course or in CAS. Three PRs, after Canvas pairs were kept by ID (#812):
   - **The lesson map.** **Built (#813):** the Ledger's `LessonMap` tab
     (55f), rewritten by the nightly rollout and `refreshLessonMap()`: a row
     per lesson, open draft and Canvas-only assignment, each stage filled or
     blank and the next step for the first blank; then each competency no
     lesson lists. It writes only its own tab. Not yet: the map as a file
     for the designer.
   - **Start from what you have.** **Built (#814):** the designer's
     second way to start: it takes a teacher's existing lesson (a doc, slide
     text, a Canvas description), fills the block from it, and leaves each
     part the material doesn't support as `Label: ? question`; pasted, that
     field stays blank and its question shows beside the form (65d).
   - **Start from a Canvas course export.** **Built (#815):** in a new
     lesson's "Paste from your designer" box, the teacher drops their Canvas
     course export (assignments only); a preview lists the drafts, then one
     NEW draft per assignment is written with its title and its description
     as the student task, the rest left for the designer (65e, reading pages
     with 51b's reader and pairing titles with 52e, both now also in the
     Teacher Dashboard). A quiz or discussion, an assignment already a
     lesson or open draft, and one holding an email address are left out
     and said.
6. **The library:** share, review, access and import. Waits on C2: the
   library is this repo (C1, decided 12-20) until the operator confirms a
   teacher has the rights to the lessons they create.
7. **The teacher guide,** "Build your course in CAS": setup (the existing
   `SETUP_GUIDE.md`), start a course, design lessons with the designer, check
   them, roll them out, share. **Written (#818):**
   `cas-ccps/docs/BUILD_YOUR_COURSE.md`, nine steps from starting the course
   to a test student, each naming its button or function; sharing is listed
   as not covered yet (C2).
   **Everything from the dashboard** (the operator, 12-20): a teacher opens
   no Ledger tab or script editor. Starting a course is the Lessons panel's
   form (#819), and each course's lesson map is a button in the same panel
   (#820), where a lesson unsure between Canvas assignments is paired with
   a button (#821). The last install steps a teacher's features needed are
   gone too (#822): the Friday Canvas cartridge and the nightly rollout
   are ⚙ Settings switches, and accepted lessons are built in the install
   with nothing to set. Then step 4: the pilot teacher installs and
   builds their first unit from the guides alone, with a test student
   account.

Phases 1–3 are worth having even if the library waits. 1 and 2 change nothing
a teacher sees; 3 lets the operator's own drafts go live without a repo step.
The pilot needs 1–5 and 7; 6 can follow.

## Not in scope

Student data in any shared lesson or kit (never: counts only); a hosted
service outside Google (the same boundary as today); a second writer on this
repo.
