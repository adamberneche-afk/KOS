# CAS — Classroom Agency System

An AI system built to protect student and teacher agency. A district-deployed (`ccpsnet.net` / CCPS), FERPA-scoped, student-facing
Google Apps Script platform for marketing courses: Marketing Explorations
(**8110**) and the Sports/Entertainment/Event Marketing pair (**8175** and
**8177**); a teacher can start their own course from the dashboard
([`docs/BUILD_YOUR_COURSE.md`](./docs/BUILD_YOUR_COURSE.md)). Built on the same
no-external-API-keys, Gemini-native pattern used elsewhere in this repo's
`kos-personal/` system, but otherwise an unrelated codebase.

The curriculum's pedagogical spine is a simulated student-run
**"conglomerate"** business spanning 10 stages (Foundation → Industry/Producer
→ Product → Market Conditions → Price → Rules of the Chain →
Place/Distribution → Promotion → Strategy/Synthesis → Consumer→Producer),
with named divisions (Creative Studio, Apparel & Merch Co., School Store,
Wholesale & Sourcing, Media & PR, Events Division, Esports Division) and
management roles students rotate through. See `curriculum/lesson-cards/`.

An earlier correction about a superseded security PDF is archived (`archive/2026-27-Q2/cas-ccps/README.md`, "CAS — Classroom Agency System").
The real, current compliance reference is `docs/SYSTEM_ARCHITECTURE.html`'s
Security Model section (no API keys ever touch a student-facing surface,
prompt-injection defense via delimiter markers plus an instruction telling
the model to disregard anything inside them; the turn-in validation and
forensic version-history check it also describes were retired with the
Turn-In Form on 2026-10-10 — students turn in on Canvas) together with
`docs/FERPA_DATA_MAP.md` (the actual field-by-field FERPA inventory, Say/Do
Ledger finding #5) — these two are the canonical pair now, not the archived
PDF.

## Where to start

| To | Read |
|---|---|
| Install CAS on a new account | [`docs/SETUP_GUIDE.md`](./docs/SETUP_GUIDE.md), with its generated [reference](./docs/SETUP_GUIDE_REFERENCE.md); the installer package, whose **Set up KOS.cmd** runs steps 1 to 7, is [`tools/installer/`](../tools/installer/README.md) |
| Push the code live | `node tools/clasp-sync/run.js --latest`, or `kos push` in an install ([`tools/clasp-sync/`](../tools/clasp-sync/README.md)); `--notebooks` also writes the NotebookLM notebooks |
| Add a course | [`docs/ADD_A_COURSE.md`](./docs/ADD_A_COURSE.md): the repo steps, then the live ones, in order |
| Build a course as a teacher, with no repo step | [`docs/BUILD_YOUR_COURSE.md`](./docs/BUILD_YOUR_COURSE.md): start it, design lessons with the designer, check, schedule and roll them out |
| Find a script | [`docs/SCRIPT_INDEX.md`](./docs/SCRIPT_INDEX.md) (every file, its projects, its purpose) |
| Understand a feature | [`docs/features/`](./docs/features/), one file each (table below) |
| Check what student data goes where | [`docs/STUDENT_DATA_ACCESS_POLICY.md`](./docs/STUDENT_DATA_ACCESS_POLICY.md), [`docs/FERPA_DATA_MAP.md`](./docs/FERPA_DATA_MAP.md) |
| Know why something is the way it is | [`HISTORY.md`](./HISTORY.md) |
| See what is still open | [`docs/KNOWN_GAPS.md`](./docs/KNOWN_GAPS.md) |

---

## Process history

Reconciliation-decision write-ups, per-round bug fixes, and UI/UX
hardening narration — "what was wrong, how it was confirmed, what
changed" for closed items — now live in `HISTORY.md`, not here (external
product review, Finding 10 / "structural" tier). Read `HISTORY.md` when
you need to know *why* something is the way it is; this file stays
focused on what the system currently does and how to work with it.

---

## Directory map

**Every `archived/` subdirectory named below was removed from the working
tree** (external product review, Finding 3 / "this month" dead-code
cleanup — 123 files, 76,080 lines repo-wide, all genuinely superseded, none
of it deleted without a trace). Nothing is lost: the full pre-deletion tree
is preserved on the `pre-archive-cleanup` branch, and every commit before
this cleanup still has it in history. A file this README cites as
"reissued from" or "compared against" an archived original can still be
retrieved from that branch by path.

| Path | Contents |
|---|---|
| `prompts/` | Where every prompt comes from (`prompts/README.md`): the Family Mail triage prompt's `.md` is here; each Studio flow's is in its design doc, Flow 2's in `15b` (2026-11-21, structure audit 3.12) |
| `docs/` | Base platform docs (architecture, Studio flow reference, UX reference, teacher and student guides; the install guide is `docs/SETUP_GUIDE.md`, the deploy path `tools/clasp-sync/run.js` and `DEPLOYMENT_HANDOFF.md`; the retired walkthrough, the Module 2 deployment guide, the original platform plan and the Module 4/5 `.docx` were archived 2026-11-21) + Module 2 documentation and schemas + `docs/features/` (one file per feature) + `FERPA_DATA_MAP.md` (field-by-field FERPA inventory) + `BLIND_GRADING_CHECK.md` (the teacher marks 20 pieces before the AI, each marking period, and compares; a draft) + `UNAIDED_CHECKPOINT.md` (students do one short task without AI three times before June, compared with what they showed with its feedback; a draft) + `STUDENT_FEEDBACK_QUESTIONS.md` (two questions for students about the AI feedback, on paper with no names) + `LEADERHUB_CONNECTION_SETUP.md` (the D1 leader-hub OAuth integration's setup doc). Superseded docs are in `archive/` (`node tools/archive/search.js`). `docs/notebooklm-sources/` holds Markdown copies of the four user-guide HTML docs (quick-start ×2, teacher reference, UX reference), clean upload sources for the user-guide notebook, generated by `tools/cas-ccps/build-guide-notebook-sources.js` (since 2026-10-23; see that folder's README.md). `docs/compliance/` holds the SOL alignment record, generated by `tools/cas-ccps/build-sol-alignment.js`; `VOCABULARY.md`, generated from `data/Vocabulary.json` by `tools/cas-ccps/build-vocabulary.js`; and the AIS pilot's drafts, none reviewed or sent: the readiness review, the AI-use notice, the confirmation request to the district, the high-stakes statement and the processor register; and `GUARDRAILS_CARD.md`, generated by `tools/cas-ccps/build-guardrails-card.js` (also a draft). |
| `docs/deployment/` | One doc per topic, split out of `DEPLOYMENT_HANDOFF.md` on 2026-11-17 (the handoff is the map: status, steps in order, checks after) — see `docs/deployment/README.md` |
| `scripts/*Page.html` | The dashboards' pages (since 2026-11-21, structure audit 4.5): `07_TeacherDashboardPage.html`, `07_MyContextPage.html`, `13_StudentDashboardPage.html` (and `07b_WaitStripPanel.html`, the waiting strip's script, and `07c_DashboardPackScript.html`, the packed roster's reader, both included in 07's page), Apps Script templates whose only scriptlets are `<?!= name ?>`, filled by the build functions in 07 and 13 through 00's `renderPageTemplate_`. Listed in each project's `html` in `tools/gas-lint/project-map.json`, so clasp-sync ships them |
| `scripts/` | Numbered Apps Script files, base + addenda. `scripts/archived/` held files the source itself marked superseded — removed; see the note above. |
| `data/` | Reference data. The push carries the competencies, rubrics and pacing guide to the Central Ledger (`project-map.json`'s `data` list), which imports them; plus `deployment-urls.json` (the Student Dashboard's stable URL, built into the Canvas cartridges). `data/sol-correlations/` holds the VDOE SOL derivation trail (8110's and 8177's official lists as CSV). `data/courses/courses.json` is the course table (code, class-name word, title, lesson format, persona, the competencies rated outside lessons, expected counts), generated into 00's `COURSE_TABLE`. `CompetencyRegistry.csv` and `CompetencyRubrics.json` hold every course's competencies, 8110's from VDOE's framework (D20; `tools/cas-ccps/import-cartridge-rubrics.js` merges a course in). `data/CompetencyGraph.csv` is the competency graph (D12): typed links between competencies, each approved by the teacher (`tools/cas-ccps/competency-graph.js`). `data/archived/` held superseded versions — removed; see the note above. |
| `curriculum/` | Pacing guide (3 formats) + per-stage lesson card decks + `unit-rubrics/` (one Flow 1 rubric and prompt template per unit and course, generated by `tools/cas-ccps/build-unit-rubrics.js`) + `lessons/` (the teacher's own lessons; `lessons/LESSON_PARTS.md` is the teacher's copy of every lesson in parts, generated, moved from `meta/` 2026-11-21; which the courses run on since 2026-10-07; see below; `lessons/8110/` holds 8110's 26 lessons (approved 2026-11-30), written unit by unit from the operator's own course (`archive/2026-27-Q2/meta/D20_8110_SCOPE_2026-11.md`), D20; 8175's L25, L26 and L33–L35 are its step-ups since 2026-11-30) + `canvas-cartridges/` (one Canvas course package per course, from those lessons, generated by `tools/cas-ccps/build-canvas-cartridge.js`). The pacing guide's `key_vocabulary` and `vocabulary_with_definitions` (JSON and CSV) are set from each unit's lesson card by `tools/cas-ccps/sync-pacing-vocabulary.js`. `curriculum/archived/` held the pre-v2 pacing guide JSON — removed; see the note above. |
| `lesson-designer/` | The lesson designer's kit: a thinking partner a teacher sets up in their own account (a Claude Project, or the `design-cas-lesson` skill in Gemini, built as a zip), which designs a lesson and ends with a block the lessons panel pastes in. `core/DESIGNER.md` is edited; the rest is generated by `tools/lesson-designer/build.js`. See its README. |
| `teacher-rtp/` | A teacher's own thinking partner, a NotebookLM notebook (`rtp-teacher`): their classes and CAS, from their Ledger's CAS signal and Covered So Far Docs; never the operator's state. `RTP_INSTRUCTIONS.md` and `CHAT_SETTINGS.md` are edited here; `tools/notebook-publish` writes its sources after every push. See its README. |

## Student data access policy

Who can see, edit and grade student work, and how each script enforces it:
[`docs/STUDENT_DATA_ACCESS_POLICY.md`](./docs/STUDENT_DATA_ACCESS_POLICY.md).
The field-by-field inventory is [`docs/FERPA_DATA_MAP.md`](./docs/FERPA_DATA_MAP.md).

## What Module 1 (the base system) actually is

The base system is separate Apps Script projects working together; the
authoritative list, with each project's files, is
`tools/gas-lint/project-map.json` (`node tools/clasp-sync/run.js --help`
lists them too). `studio-steps` was archived on 2026-11-17 and
`family-sentinel` is optional:

| Project | Bound to | Scripts |
|---|---|---|
| Central Ledger | Central Ledger spreadsheet | `00`, `00k` (the pause switch per flow, `FLOW_<n>_PAUSED`; also in both dashboards), `00r` (the run record: what each check, report and preview logged, kept in the month's "KOS run results" Doc in My Drive, a line naming a student left out and counted; also in the Teacher Dashboard), `00j` (the emblem as a PNG, for the agenda deck), `69c` (drafts per student over the whole lesson, the DraftsPerStudent tab), `93c` (what the guardrails did, one GuardrailCounts row a day, counts only), `93d` (the guardrails report an administrator can be shown: one Doc, counts only, rewritten each Monday), `41g` (ends the warm-up jobs nothing will finish: not delivered by the end of its lesson day is EXPIRED, never sent; an answer never scored is EVAL_ERROR), `41h` (one-off, read only: the warm-ups sent after their lesson day and scored 0 with no answer, `reportLateWarmUpZeros()`), `41e` (why warm-up returns were set aside: each reason with its count over 14 days, `reportWarmUpSetAsides()`), `41f` (where each Flow 3 warm-up's time went against its 6:15 deadline: sent, answered, which fallback gave the anchor, `reportWarmUpTiming()`), `39e` and `39f` (the consistency and bias test: three lessons' cold answers as written and in three voices through Flow 2 daily, the Flow2Consistency tab, `reportFlow2Consistency()`), `39g` (7.2's hold: while the newest version with 20 comparisons is under the threshold, new feedback waits for the teacher; `reviewHeldFeedback()`, `releaseHeldFeedback()`), `39h` (the held rows read and released, shared with the Teacher Dashboard), `93` and `93b` (9.3: Admin Controls › 🛡 Guardrails, a read-only view of each guardrail's settings, live values, defaults and last logged change; 93b is the list, and the code that enforces each carries a `GUARDRAIL:` marker), `89` (6.2's check: whether a Doc keeps edited, resolved and deleted comments, `checkCommentHistory()` on a scratch Doc), `88d` (`reviewScriptProperties()`: the Ledger's Script Properties counted by use, and `deleteUnusedScriptProperties()` for the ones nothing uses, since the editor shows only 50), `88`, `88b` and `88c` (the configuration change log: ConfigChangeLog and ConfigSnapshot, keys and fingerprints only, checked with 34c's setup checks; the dashboards and the Unified Manual publish their own settings' fingerprints to the ConfigFingerprints tab with each deploy report), `00f` (the system-text screen: a pasted feedback stamp or prompt delimiter, look-alike spellings included, never reaches a model), `00g` (a hand-edited tab's columns read by header name: `hdrMap_`), `63` (the assignment doc's header: stamped by `02`, the result set by `37`), `02` (intake: each student's doc, for the roster import and the rollout), `03` (queue bridge), `04` (shared helpers; the turn-in gate was retired 2026-10-10), `06` (turnstile), `10` (admin recovery), `10b` (Admin Controls › 🗒 Routine Checks: the morning, weekly and after-a-push checks in a sidebar, `10c`), `22`/`22b`/`23`/`24`/`25`/`26`/`27` (Module 2 Full), `29`/`30`/`30b` (Module 4/5), `30c` (rows that hold a competency ID: kept as text, one rating row per student and competency; also in the Teacher Dashboard), `31`/`32`/`33` (Module 2 import/bridge utilities), `34` (queue watchdog), `34b` (CAS attention signal: the counts-only `KOS_CAS_SIGNAL` doc the KOS Claude Project reads, rewritten by the watchdog every 10 minutes), `34c` (the overnight check: the signal's LAST NIGHT section and the daily email), `35` (flow preflight/canary), `35c` (⚙️ Admin Controls › 🏁 Finish Setup: the setup guide's Ledger steps in one run, from the teacher's address to the triggers and the flows' tabs), `35d` (the steps after an update, run by themselves: Finish Setup's in a teacher's install, `35e`'s in the operator's own copy after each push, with one email that says how it went), `35b` (`afterPush()`: one verdict, PASS or ATTENTION, from the read-only checks after a push; `35e` runs it, and the 6:15 notice says while it needs attention), `36` (weekly parent report — see `docs/FERPA_DATA_MAP.md`'s "Disclosure to parents" section), `15b`, `37`–`42` (flow plumbing; `37b` reads Flow 2's result and writes its evidence, `37c` checks the quotes it credits to the student against their work, `37d` writes the copy of the work Flow 2 reads, and `40b` takes names and numbers out of a student's words before any AI step gets them), `43` (deploy marker), `50` (student data access), `51` (course year builder), `51b` and `51c` (start a course from its CTE export: the Courses tab, `previewStartCourses()` and `startCourses()`; 51b's parsing rules are also run by `tools/cas-ccps/import-cartridge-rubrics.js`), `55e` (a course's settings: the Courses tab's LIVE rows over the course table; also in the Teacher Dashboard), `55f` and `55g` (the LessonMap tab: every lesson, draft and Canvas-only assignment with its stages filled or blank and the next step, then the competencies no lesson lists; 55f builds it, also in the Teacher Dashboard, and 55g writes the tab, nightly from 58 and `refreshLessonMap()`), `00h` (writes a shared setting: a started course's SCHOOL_COURSES), `52` (Canvas roster import; ⚙️ Admin Controls › Enroll a Student in an Earlier Lesson for one late joiner, and Unenroll or Re-Enroll a Student in a Course: the Unenrolled tab), `52c` (who is unenrolled, read by the rollout, the warm-ups and the part unlocks; also in the Teacher Dashboard, which loads 68), `52d` (the Canvas ID bridge: each student's SIS User ID and Canvas ID against their account, from the gradebook exports, `refreshCanvasIdBridge()`; also in the Teacher Dashboard, for the Canvas check), `52e` (which Canvas assignment is each lesson's, kept by Canvas ID in the CanvasAssignments tab; title matching only proposes; the rollout records, the weekly cartridge reads), `53`/`53b` (assignment seeder and its unit data), `54` (StudentAssignments and archiving an assignment), `55`/`55b` (LessonSchedule, WarmUpPlan, the generated lesson data), `55c` (the one way code reads lessons, the built-in ones with the Lessons tab's LIVE rows over them; also in both dashboards), `57` (the retention schedule and its read-only check), `58` (the nightly lesson rollout), `98` (a teacher's install only: the nightly check of the [central library](../tools/kos-library/README.md) for a newer release and newer wording of the prompts, which `40` then uses), `96`, `96b`, `96c` and `00s` (student writing that may mean someone is in danger: the switch and the `WritingAlerts` tab, the word check, the two emails and second pass, and the word list; **switched off**, `STUDENT_WRITING_CHECK`), `91` and `91f` (6.1's `TalkRequests` tab, for the morning check's count and the retention schedule; `91f` counts it by week and course into the TalkMeasures tab with 69's weekly report), `64` (the Ledger cycle: one every-minute trigger running the frequent jobs in turn, `installLedgerCycle()`), `71` and `71b` (turn-in codes: the verdict Flow 6's harvest applies, and the tabs the retention schedule counts), `72` (Flow 6, the turn-in check: the input and return tabs, the harvest and the retry, a Ledger cycle job), `79`, `79b` and `79c` (the weekly Canvas cartridge, built Fridays by 58's nightly run for each course with **Canvas cartridge on Fridays** on in the Teacher Dashboard's ⚙ Settings: 79b the generated assignments, 79c the assignment rules the repo's cartridge builder also runs, for a lesson from the Lessons tab), `81` (the Teacher Dashboard's fragile three: the competencies the class has met least), `82` (its "done for you" line: what the checkers did without the teacher that week), `41c` (reading level: each student's writing grade for Flow 3's and Flow 2's prompts, each warm-up's grade logged), `41d` (puts back through the harvest the warm-up returns that failed only on a QueueID Studio wrote with extra characters), `92` (`checkDataAxioms()`: the live calendar and schedule data checked for what can't be true, by tab and row: a lesson starting on a day without school, two lessons of a course on one day, a date that can't be read, an announcement the agenda can't use; read-only, and the nightly rollout logs its one line; `checkTextCells()`: how many cells of each Ledger tab hold a formula, where the code writes only text and numbers), `87` (`checkConfigTab()`: each `_CONFIG` row no code reads, named with the key it likely meant; 34c counts them), `87b` (each school setting that can't be read as typed, with what KOS does instead: in the setup checklist, the overnight email and `checkConfigTab()`, and a strip on the Teacher Dashboard, which loads it too), `86` and `86b` (the two scheduled notices on school days, one email each to the teacher: 6:15, today's agenda and warm-ups made if the night missed them, or all clear, and the overnight count; 3:45, Flow 2 today, warm-ups answered, the Ledger's trigger time, open problems. Nothing about the system is urgent: the loud channel, the only alert sent at any hour, is a student's safety, 60's) — see `tools/gas-lint/project-map.json` for the authoritative per-file binding list |
| Unified Manual | Assignment System Manual Doc | `00`, `16` (unified admin+teacher setup wizard — `detectRole_()` picks admin vs. teacher automatically; its addenda were folded in 2026-11-20), `19` (required by `16`'s `writeConfigTab_()`), `20` (setup checkpoint), `43b` (sets up its own 6-hour deploy report; also in both dashboards and the Family Sentinel), `44` (deploy marker) |
| Master Student Template | Master Student Template Doc | `00`, `01` (container script — the doc's 📊 Feedback menu), `45` (deploy marker) |
| Rubric Response Sheet (cloned per teacher) | cloned sheet | `00`, `05` (teacher rubric intake), `19`, `46` (deploy marker) |
| Teacher Dashboard | standalone web app | `00`, `00f` (the system-text screen), `00k` (the pause per flow), `00g` (columns by header name), `00h` (writes a shared setting), `52c` (who is unenrolled: 07's label, and 68), `52f` (practice accounts, `PRACTICE_ACCOUNTS`: out of class numbers and family reports; also in the Central Ledger), `52d` (the Canvas ID bridge, for the Canvas check), `00i` (the CAS brand theme, shared with the Student Dashboard), `00j` (the emblem as a PNG, for the agenda deck), `07` (includes the Student Context tab, the teacher-identity gate, and — since D1 — a `doPost()` JSON API for leader-hub: `getPacingGuide`/`getCompetencyRegistry`/`getRoster`, OAuth-token-verified, see `docs/LEADERHUB_CONNECTION_SETUP.md` and `docs/FERPA_DATA_MAP.md`), `29` (student context data read by that tab), `22`/`26`/`27` (lesson-context logging + alignment log + synchronous lesson frame generation, called by Script 07's `submitLessonContext()`), `32` (competency rubric lookup, called by Script 27's frame generation — dual-placed here and in Central Ledger since Script 27 runs in both), `23`/`31` (Module 2 warm-up-readiness summary + pacing-guide lookup, called by Script 07's `getDashboardData()`), `36` (weekly parent reports — the dashboard's panel to read and copy them; KOS never sends one, the teacher does (D1, 2026-10-23); it may only call functions present in both this project and Central Ledger, since Script 30 isn't in this project — see `36_WeeklyParentReport.js`'s own header), `36b` and `36c` (last week's report on a student's page, for a week whose report wasn't copied in time), `83` and `83b` (the family contact log on a student's page, the Ledger's `FamilyContactLog` tab), `90` and `90b` (6.2's feedback history on a student's page: every AI feedback comment they were given this year, read live from their files through the Drive API, no copy kept), `63` (the comment link), `91`, `39h`, `39i` and `39j` (held feedback: a held result's row says "Feedback held for you", and its panel shows the words in a box the teacher can change and releases them to the next harvest), `96`, `96d` and `96e` (student writing that may mean someone is in danger: the count at the top of the page, the writing on Read now, and More ▾ › Send a test alert; **switched off**), `91d` and `91e` (6.1's Talk to list: students who signed up to talk about AI feedback face to face, oldest first, each marked Talked with a fixed outcome; the Ledger's `TalkRequests` tab), `94`, `94b` and `94c` (Change result: the teacher corrects an AI result, logged in the Ledger's `ResultCorrections` tab; `94` is also in the Student Dashboard), `95` and `95b` (🎓 Competency ratings: the work behind each suggested rating, the teacher's decision, and changing one or taking it back), `85` and `85b` (a student's home language and a machine-translated copy of this week's report, behind ⚙ Settings' Home language switch, off by default), `84` and `84b` (the class map: each student against each competency with evidence this year, from More ▾), `98b` (the strip that says an update to KOS is ready), `97` and `97b` (More ▾ › Class schedule: the teacher's periods, days and courses, picked from lists into the Ledger's `ClassSchedule` tab), `57b` and `57c` (📇 Student records, from More ▾ and a student's page: how many records and files are held on one student, and where; read-only), `55b` (the generated lesson data, since 2026-10-21, so the lesson editor starts from what students get), `55c` (how code reads it), `55d` (the lesson builder's rules, shared with the repo's builders), `65` (lesson drafts: the 📅 Lessons editor's server side), `65b` (a draft built in the Ledger and made live in its `Lessons` tab), `65e`, `51b` and `52e` (a new lesson's drafts from the teacher's Canvas course export: one per assignment, its title and task; 51b reads the pages, 52e leaves out what is already a lesson), `55f` and `55h` (the 📅 Lessons panel's "Lesson map" per course: built when opened, with the Canvas column from the LessonMap tab's nightly write; a lesson it can't pair gets a button per Canvas candidate, which writes the teacher's CanvasAssignments row, 52e), `51c` and `51d` (the 📅 Lessons panel's "Start a course": a course's code, word, title and CTE export, previewed, then started with 51c's own steps and recorded as a LIVE Courses row), `65d` (the lesson editor's "Paste from your designer": a designer's lesson block fills the form, a part left as a question stays blank with its question shown, and the course's competencies download as a file for the designer), `55e` (a course's settings, for a new lesson in a course started in the Ledger), `71` (turn-in codes' core: the codes, the grant, the overrides; not its student functions, which are in `71b`), `73`, `74` and `74b` (the 🎟 Turn-in codes panel's server half, and the Canvas check: a submissions ZIP dropped on its tab, checked against the codes CAS issued, D17 stage 3), `80`, `80b` and `80c` (✏ Warm-up points: each student's points by term; `80c` is its page, since Apps Script names a file without its extension), `80d` and `80e` (one student's warm-ups, and the teacher's change to a score, logged in the Ledger's `WarmUpScoreChanges` tab) and `48` (deploy marker). Its header keeps the year menu, ↻ Refresh, Student Context, 🎟 Turn-in codes and (with warm-ups on) + Log today's lesson; the rest is under **More ▾** (since 2026-11-08, an accessible menu button in `07`: ✉ Parent Reports, 🎓 Competency ratings, 📅 Lessons, ✏ Warm-up points, 🗺 Class map, 🕘 Class schedule, 📇 Student records, 🔔 Send a test alert, ⚙ Settings, 👁 View as a student, ❓ Terms), among them ⚙ Settings (each feature on or off per course, the marking period end dates, and the activity and delay days that change a day's bell schedule, `SCHEDULE_DAYS`; replaced 💬 Feedback on 2026-10-27) and ❓ Terms (`CAS_TEACHER_TERMS` in `00`) |
| Student Dashboard | standalone web app | `00`, `00b` (the owner guard), `00f` (the system-text screen), `00k` (the pause per flow), `00i` (the CAS brand theme), `13`, `13g` (the page's data: read, cards, enrich, shape), `13b` (the demo mode's lessons, generated from `55b`), `55c` (how code reads `13c`), `13c` (each lesson's teaching order, number, title and "I can" milestones, generated from `55b` and `STUDENT_CRITERIA.json`), `13d` (the Competencies tab's Review panel: each lesson's recap per competency, key terms and videos, generated), `13e` (the line under today's warm-up: what it was built from, and the reading level), `63` (the assignment doc's header: "waiting for feedback" on submit), `71` and `71b` (turn-in codes: the feedback question, its screen and the code on the card; `71b` holds the student functions and the card), `96`, `96b` and `00s` (the word check on what a student submits, for signs that someone is in danger; **switched off**), `91`, `91b` and `91c` (6.1: "Talk to my teacher about this feedback" on work that came back Revise twice, a fixed reason, one open at a time, 3 per marking period; no typed text), `75` (the Form reader at Submit, Phase 4b: a form part's structure, never its responses; the only file in this project that calls `FormApp`, so it has the forms scope), `80` (the student's own warm-up points by term, on the Warm-ups tab, which shows no per-warm-up score), `49` (deploy marker) |
| Studio Steps (**archived 2026-11-17**, clean-up C1: `archive/2026-27-Q2/cas-ccps/archived/studio-steps/`, no longer a project or pushed) | standalone (not bound to a spreadsheet/doc) | **Blocked on this account** — needs a standard Cloud project; all five flows were ported to `37_FlowInputBuilder.js`/`41_WarmUpFlowBridge.js` instead. 9 `.gs` files in that archive — the custom Workspace Studio step code behind Flows 1-5 (rubric extraction, student evaluation, warm-up generation, warm-up scoring, bridging); see [`archive/2026-27-Q2/cas-ccps/archived/studio-steps/README.md`](../archive/2026-27-Q2/cas-ccps/archived/studio-steps/README.md) for the full file-to-flow map. |
| Family Sentinel | the teacher's private Family Mail Sentinel sheet | `00`, `00h` (writes a shared setting), `60c` (labelled mail onto the agenda: announcements, and bell days to approve), `00s` (accent folding and the safety words, shared with 96b's check), `60b` (what a safety match means for a message, who counts as a student sender, the contacts the teacher logged), `60f` (a message as text: its body in any format, what in it is new to the teacher, the names in forwarded headers), `60d` (the safety alert: each message once, by email to the teacher, email only since 2026-12-19; `familyAlertStatus()`; its last result copied to the Ledger), `60e` (that copy's tab, read by the overnight email; in the Central Ledger too), `60` (Family Mail Sentinel: labels student and parent mail, queues it for a Gemini flow redacted, and writes the name-free `KOS_FAMILY_SIGNAL` doc the KOS Claude Project reads), `61` (its generated prompt), `62` (deploy marker). The only cas-ccps project with a Gmail scope. Live since 2026-10-12. See [`docs/FAMILY_MAIL_SENTINEL.md`](./docs/FAMILY_MAIL_SENTINEL.md). |

Plus: `15b` (Flow 2's prompt spec, not a deployed script).

## Family Mail Sentinel (scripts 60-62)

Student and parent mail is the most urgent mail the teacher gets and the one
kind Claude must not read. `60_FamilyMailSentinel.js` labels it `KOS/Family`
(the KOS Claude Project's mail search excludes that label), has a Gemini flow
triage it with names redacted, and writes `KOS_FAMILY_SIGNAL`: one line per
thread waiting on the teacher, with course, period, category, a one-line ask
and hours waiting, and no names. A safety message is flagged before Gemini
runs, is never summarized, and is emailed to the teacher (no
details). Setup and the data boundary:
[`docs/FAMILY_MAIL_SENTINEL.md`](./docs/FAMILY_MAIL_SENTINEL.md).

## Features

One file per feature in [`docs/features/`](./docs/features/), moved there from
this README on 2026-11-21 (each kept word for word). The design log behind them
is [`HISTORY.md`](./HISTORY.md).

| Feature | File |
|---|---|
| CAS attention signal (script 34b) | [`attention-signal.md`](./docs/features/attention-signal.md) |
| Flow plumbing added after the first deployment (scripts 37-40) | [`flow-plumbing.md`](./docs/features/flow-plumbing.md) |
| Course year builder (script 51) | [`course-year-builder.md`](./docs/features/course-year-builder.md) |
| Nightly lesson rollout (script 58) | [`lesson-rollout.md`](./docs/features/lesson-rollout.md) |
| The teacher's lesson doc (script 66) | [`lesson-doc.md`](./docs/features/lesson-doc.md) |
| The daily agenda deck (script 67) | [`agenda-deck.md`](./docs/features/agenda-deck.md) |
| The Covered So Far docs (script 76) | [`covered-so-far.md`](./docs/features/covered-so-far.md) |
| Lessons in parts (script 68); a form, slides or sheet part's blank template, made and its `_CONFIG` row added (68b: `previewWorkTemplates()`, `makeMissingWorkTemplates()`) | [`lesson-parts.md`](./docs/features/lesson-parts.md) |
| Turn-in codes (script 71) | [`turn-in-codes.md`](./docs/features/turn-in-codes.md) |
| Canvas roster import (script 52) | [`canvas-roster-import.md`](./docs/features/canvas-roster-import.md) |
| The teacher's lessons, the LessonSchedule tab and lesson pacing (`56`) | [`lesson-schedule.md`](./docs/features/lesson-schedule.md) |
| Canvas course cartridges | [`canvas-cartridges.md`](./docs/features/canvas-cartridges.md) |
| Where settings come from (Script Properties, the `_CONFIG` tab) | [`settings.md`](./docs/features/settings.md) |

## Version control (clasp)

Connected: every project is live on the `ccpsnet.net` account, and the
operator pushes `main` to them with `node tools/clasp-sync/run.js --latest`
(which also moves each web app's listed deployments to the new version).
See [`meta/CLASP_AND_APPS_SCRIPT.md`](../meta/CLASP_AND_APPS_SCRIPT.md) for
the full rationale. The short version: `cas-ccps/scripts/` doesn't fit
clasp's one-folder-one-project model, since it's several of the projects above
sharing overlapping files (`00_SharedConfig.js` alone is pasted into all
of them; what only one project uses is in its own `00c_CentralLedgerShared.js`,
`00d_TeacherDashboardShared.js` or `00e_StudentDashboardShared.js` since
2026-11-21). `studio-steps`, once a project in its own folder, was archived
2026-11-17 to `archive/2026-27-Q2/cas-ccps/archived/studio-steps/` (blocked on this account;
the flows were ported to `37_FlowInputBuilder.js` and
`41_WarmUpFlowBridge.js`).
[`tools/clasp-sync/`](../tools/clasp-sync/README.md) reconciles the
several-projects-in-one-folder problem — a script reads
`tools/gas-lint/project-map.json` and generates a throwaway per-project
push folder for each under
`cas-ccps/.clasp-build/` (gitignored, regenerated on demand), so
`cas-ccps/scripts/` itself never has to be reorganized or duplicated in
git. `cas-ccps/clasp/manifests/` holds each project's real
`appsscript.json`, and `cas-ccps/clasp/templates/` holds `.clasp.json`
placeholders; the deploying machine keeps the real script IDs in the
gitignored `cas-ccps/clasp/local/` (or `clasp-registry`, for `run.js`). For
`rubric-response-sheet` (cloned per teacher),
target the *master template* — there's no single live script ID once
teachers have their own copies.

**Setting up a new install:**
[`docs/SETUP_GUIDE.md`](./docs/SETUP_GUIDE.md) is the one install path, the
steps in order, each with the check that says it worked: the installer
package (`tools/installer/`; **Set up KOS.cmd** runs the first seven), `run.js --bind` to make and bind
the projects, the settings `run.js` builds in (`INSTALL_VALUES`), and ⚙️ Admin
Controls › 🏁 Finish Setup in the Ledger;
[`docs/SETUP_GUIDE_REFERENCE.md`](./docs/SETUP_GUIDE_REFERENCE.md) is
generated from the code by `tools/setup-guide/build.js` (projects,
manifests, Script Properties, triggers, Studio Flows; CI fails when it is
stale). `showSetupStatus()` (35) ends with a SETUP CHECKLIST that follows
the guide's step numbers (`tests/cas-ccps/setup-status.test.js`).

## Module status

| Module | Purpose | Status |
|---|---|---|
| **M1** — base intake/grading | See above | Live. Both confirmed bugs (Turn-In Form field mismatch, `16`'s `onOpen()` `ReferenceError`) fixed — see HISTORY.md's resolution 2; the Turn-In Form itself was retired on 2026-10-10. `CompetencyRegistry.csv` is now in hand (HISTORY.md's resolution 7). |
| **M2 Lightweight** — Lesson Intelligence | Teacher logs lesson context → `LessonContext` / `AlignmentLog` / `CompetencyRegistry` / `ReportRegistry`; generates term-end alignment reports | Production ready. `22`, `22b`, `26` now in hand (HISTORY.md's resolution 9) — all Lightweight scripts present. |
| **M2 Full (Warm-Ups)** — personalized AI warm-up generation & grading | Nightly cron builds per-student warm-ups (Studio Flow 3) as docs, or with `WARMUP_TEXT_BOX` on as rows the Student Dashboard shows (`WarmUpTextBox`), grades them (Studio Flow 4), tracks a per-student "shadow matrix" | `23`, `24`, `25` in hand (HISTORY.md's resolution 9); `31`/`32`/`33` (pacing/rubric/artifact utilities) in hand (HISTORY.md's resolution 10). `27_LessonFrameGenerator` — the last remaining Full script — is now in hand too, see HISTORY.md's "27_LessonFrameGenerator — the one Full script closed". |
| **M3** — Student Profile | Extension of Script 23, no new scripts | Designed, per the original platform plan (`archive/2026-27-Q2/cas-ccps/docs/PLATFORM_DOCUMENTATION.html`) — unaffected by this reconciliation pass |
| **M4** — Student Context Aggregator | Weekly per-student living Google Doc, Script 29 | **Production ready** — numbering confirmed correct twice now, see HISTORY.md's resolutions 3 and 10. Since 2026-11-19 a week reads as the cards do (00's `contextWeekLines_`): "Week of Nov 12 – 19, 2026", "Your assignments" as a list in student words (Passed ✓, Revise, Turned in) with the day checked and no time, a lesson's parts nested under it, then the warm-ups and what the student said when submitting; the dashboards show the nesting. Earlier weeks keep their layout |
| **M5** — SCR Suggestion & Remediation Engine | Scripts 30/30b/30c; reads CompetencyEvidence, suggests SCR ratings, teacher confirm/override, retry-via-secondary-evidence path | Mixed confidence — the archived `docs/CAS_Module5_Documentation_v1.1.docx` has the file-by-file table. Flow 2's writer was once a custom Studio step (archived with `studio-steps/` on 2026-11-17: a Workspace Add-on needs a standard Cloud project the district has disabled). Flow 2's writer now runs in Apps Script instead, via `37_FlowInputBuilder.js` reusing `37b`'s parse/write functions. |

## Known gaps

The open items carried forward (the M5 addendum, the retry thresholds, the
SOL correlations' importer, Ledger retention):
[`docs/KNOWN_GAPS.md`](./docs/KNOWN_GAPS.md).

## Naming note

Every script, its projects, whether it is generated and its one-line purpose:
[`docs/SCRIPT_INDEX.md`](./docs/SCRIPT_INDEX.md), generated from each file's
`PURPOSE:` line and `tools/gas-lint/project-map.json` by
`tools/cas-ccps/build-script-index.js` (a test fails when it is stale).

- The number orders the files and nothing else; a letter (`34b`) is a later
  file beside its neighbour. Files are not renumbered: comments cite
  them by number throughout ("(37)"), and a rename touches every project's push.
- Every script's header has a `PURPOSE:` line, one sentence first.
- A generated file says `GENERATED by tools/...` in its header, is never
  edited by hand, and a new one is named `*Data.js` (`79b_CanvasCartridgeData.js`).
  The five named before the rule (13b, 13c, 13d, 39c, 61) keep their names.
- `15b_...Revised.js` is a prompt spec, loaded into the Central Ledger for
  its `FLOW_2_SYSTEM_PROMPT` constant.

## License

[Polyform Noncommercial 1.0.0](LICENSE), the same license as
`kos-personal/`: free for personal, educational and research use;
commercial use needs a separate license (contact Adam.berneche@gmail.com).
KOS's Fidelity Clause and Blank Slate Protocol don't apply here.
