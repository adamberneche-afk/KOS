# Lesson plan sources (8175 / 8177 / 8110)

Markdown copies of the teacher's lesson-plan Google Docs, first copied 2026-10-07.
`tools/cas-ccps/build-lesson-assignments.js` turns them into assignments, and
`build-canvas-cartridge.js` into the Canvas cartridges. The student side of every lesson,
in both courses, is its **prompt file** (`8175/prompts/L<NN>.md`, `8177/prompts/<slug>.md`):
`## Prompt` (the task, its first line "Assignment: …"), and when it has them `## Background`,
`## Key terms`, `## Example`, `## Warm-up` and `## Vocabulary`; an optional `## Persona` (never shown to
the student) replaces the course's feedback voice for that lesson and its parts. A lesson is built only once its
prompt file says `status: approved`. The 8175 prompt files were moved out of each lesson copy's
CANVAS ASSIGNMENT TEXT and Bell Ringer on 2026-10-28, wording unchanged (only the "Title:"
label went); those sections stay in the copies as the Drive docs have them, but the builder
no longer reads them: edit the prompt file. Edit the Drive doc or these files deliberately; do not reformat, and
keep the two in step: in October 2026 the 8177 files were edited in the repo (competency
lines re-matched to the 2025 task list, lessons expanded) and the Drive docs were updated
to match on 2026-10-12. Two 8177 lessons were written in the repo first:
`the-cloud-behind-the-game.md` (its Drive doc was created from it) and
`game-day-takeover.md` (likewise). The 8175 lessons' competency lines were re-matched to
the 2025 task list on 2026-10-12 in the repo, and the Drive docs were updated to match the
same day.

| Folder | Course | Drive folder | Contents |
|---|---|---|---|
| `8175/` | 8175 Sports & Entertainment Marketing | the folder holding its lesson docs (find it from any lesson's title; no ID here) | `L01.md`–`L36.md`, one per "8175 \| Qn \| … \| Lesson NN: …" doc (teacher instructions + Canvas student-view assignment text), `prompts/L01.md`–`L36.md` (the student side, written in the repo 2026-10-28), and `COMPETENCY_TRACKER.md` (written in the repo; no Drive copy) |
| `8177/` | 8177 Sports, Entertainment, and Event Management | the folder holding its lesson docs (find it from any lesson's title; no ID here) | `PACING_GUIDE.md`, `COMPETENCY_TRACKER.md`, and one `<slug>.md` per "Lesson Plan: <Name>" doc |
| `8110/` | 8110 Marketing Exploration (D20) | none yet: written 2026-11-29 from the operator's own Marketing Exploration course (its unit outlines are `drive-curation/curriculum/Unit_*.md`), three kept from the 8110 curriculum package (v3) for gaps (`archive/2026-27-Q2/meta/D20_8110_SCOPE_2026-11.md`) | 26 `<slug>.md` lessons in 8177's format, `PACING_GUIDE.md` in 8177's shape (it sets the lesson order), the prompts **approved by the operator 2026-11-30** with the whole review batch: their tiers and "I can" criteria are in `COMPETENCY_TIERS.json` and `STUDENT_CRITERIA.json` and their parts in `PARTS.json`, as 8175's and 8177's are. DECA (31–33) and WBL (35–38) are rated outside CAS, so no lesson lists them |

Each file starts with an HTML-comment header naming its source Google Doc (by the title on the next line: since 2026-11-15 the repo keeps no Drive IDs, so the doc is found by that title), the exact
doc title, and the copy date (a lesson written in the repo says so instead). The body below the header is the Drive export text as
returned (escape characters such as `\!`, `\#`, `\[` kept as-is).

Not copied: the "WINTER OLYMPICS 2026" slide deck and "LEADERHUB_MANIFEST_IDS" doc in the
8175 folder. The 8177 folder has two identical "Lesson Plan: Employee Handbook & Operations"
docs; only one copy is kept (`8177/employee-handbook-operations.md`).

`VIDEO_LINKS.json` holds the videos a lesson's student task tells students to watch (8175 L06 and
L34 today), keyed by lesson (`8175-L06`), each `{ "title": …, "url": "https://…" }`. The generator
adds a `- Video: <title> (<url>)` line under the task's "Watch" line; new student docs and the Canvas
cartridge make it a link. Docs already made get it from `previewVideoLinkRefresh()` /
`applyVideoLinkRefresh()` (Central Ledger, 53). An empty list is a lesson still waiting on its link,
and a lesson whose task says to watch a video must be listed (`lesson-assignments.test.js`).

Each lesson's **class plan** (`plan` in `55b_LessonAssignmentData.js`, 2026-10-27) is drafted by the
generator from the lesson's own sections, for the teacher's lesson doc and the daily agenda
(`archive/2026-27-Q1/meta/SPRINT_LESSON_DOCS_2026-11.md`): an 8175 lesson's warm-up (its prompt file's), Hook and task (its
Checkout Slip stays in the lesson file but not the plan: nothing collects it, 2026-12-05); an 8177 lesson's timed Instructional Sequence steps ("B. The Bias Bootcamp (15
Minutes)", or "- **Step:** (5 mins)"), split by "Day 1" / "Day 2" headings when it has them. Each
block gets a mode (Chromebooks out, listening, discussion, writing) from its words. Write a step's
minutes in its heading for the plan to use them.

`PARTS.json` (2026-10-27) splits a lesson into **parts**, one work file each, unlocked in order
(`archive/2026-27-Q2/meta/STUDENT_WORK_PLAN_2026-10.md`, Phase 3). The generator makes each part an assignment of its
own in 55b's `LESSON_PARTS` ("<lesson>-P2"): its tiers and criteria from the file, its task from the
prompt's opening plus its own "Part n:" paragraphs and vocabulary (Part 1 also carries the
background, key terms and example). It refuses a part with no primary, a tier that isn't one of the
lesson's competencies, or a lesson competency no part covers. First lesson: 8177 Market Research
(Appendix B, approved 2026-10-27).

A part's `workFile` is the type it is planned as (doc, form, slides, sheet); its optional
`workType` is what the rollout makes now: unset or `"doc"` a doc, `"form"` a copy of the part's
template form (Phase 4a, 2026-11-08; `cas-ccps/README.md`, "Work types"). Marking one: set
`"workType": "form"` on a part whose `workFile` is `form`, take "paste your form's link into this
document" out of its paragraph in the prompt file (the builder refuses it otherwise), set the
template's Script Property, and rebuild. None is marked yet; the first will be 8177 Market
Research's Part 2.

A form part may also carry `formChecks`, the exact checks the Student Dashboard's form reader
runs at Submit before Flow 2 (Phase 4b, 2026-11-08; `cas-ccps/README.md`, "The Form reader at
Submit"): `{"minQuestions": 3, "maxQuestions": 5, "collectsEmail": false, "questionTypes":
["checkboxes", "scale", "short_answer"]}`, every key optional. Unset, a form part needs at least
one question and email collection off. The builder refuses `formChecks` on a doc part, an
unknown key or type, and a count out of range. Recommended for Market Research Part 2 (three
questions; the form must not collect email addresses): `{"minQuestions": 3, "collectsEmail":
false}`, set when the part is marked.

Since Phase 4c (2026-11-09) `workType` may also be `"slides"`, a copy of the part's template deck,
on a part whose `workFile` is `slides`; the builder refuses a Slides part whose task still says to
add the work, or its link, to this document. Such a part may carry `slideChecks` (`cas-ccps/README.md`,
"Work types: a part as a Google Slides deck"): `minSlides`, `maxSlides`, `minImages`,
`maxImagesPerSlide`, `maxLinesPerSlide` (the title not a line), `maxWordsPerLine` (the title
included), whole numbers 1–100; `notesOnEverySlide`, `requireChart`, `titleSlide`, true; and
`minContrast`, a WCAG contrast ratio above 1 (4.5 is AA). Unset, at least one slide with something
on it. None is marked.

Since Phase 4d `workType` may also be `"sheet"`, a copy of the part's template sheet, on a part
whose `workFile` is `sheet` (the same refusal of "this document" in its task). Such a part may
carry `sheetChecks`: `requiredTabs` (tab names), `tab` (the tab the counts look at; unset, every
tab), `minFilledRows` (1–1000), `minFilledCells` (1–10000), `formulasRequired` (1–1000),
`formulasIn` (a column `"D"` or range `"D2:D20"`), `requireChart` (true). Unset, one filled cell.
None is marked.

The other 34 multi-part lessons (5 in 8175, 29 in 8177) were drafted in that pattern and approved
together on 2026-10-28, to be edited as they are taught; each keeps its `why` and its open
`concerns` beside its parts. `PARTS_DRAFTS.json` is where a new split waits for approval, in
`PARTS.json`'s shape with its status, why and concerns; the builder never reads it. A revision of an
approved lesson waits in `<course>/REVIEW/` (its prompt under `prompts/`, its plan, its tiers and
criteria), as 8175's D20 step-ups did until approved 2026-11-30. `node tools/cas-ccps/check-parts-drafts.js [file]`
builds and checks the drafts (or `PARTS.json` itself); `node tools/cas-ccps/render-parts-drafts.js`
writes the teacher's copy of every lesson in parts, `cas-ccps/curriculum/lessons/LESSON_PARTS.md`. Approving a
draft moves its entry, unchanged, into `PARTS.json`.
