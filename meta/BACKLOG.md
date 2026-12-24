# KOS backlog: ideas for future sprints

**Status:** started 2026-10-17. Nothing here is committed work.
[`PLAN_2026-11.md`](./PLAN_2026-11.md) is the plan of record and wins
whenever the two disagree. [`HANDOFF_2026-12-21.md`](./HANDOFF_2026-12-21.md)
holds the operator's current queue. This file holds what comes after them.

**Status marks brought up to date 2026-12-20** (the docs audit); a full
review is the operator's at the next sprint boundary.

**Reviewed 2026-11-01** (the first sprint-boundary review, due 10-30, with
the dead-ends audit's backlog fixes):
- Done items are struck, citing their PRs.
- Dropped items are in "Dropped".
- Three items are promoted into the plan's window: the Sentinel redaction
  rework, the Windows CI job, and list answers in warm-ups.

## How to use this file

- **Adding an item costs one line and commits no work.** Give the idea, the
  date, where it came from, and a link if a longer doc exists. Link to that
  doc rather than copying it here.
- **Review at each sprint boundary.** The first is 2026-10-30. Promote each
  item into the plan, drop it with a reason in the "Dropped" section at the
  bottom, or leave it.
- **Write planned function names without parentheses.** `doc-currency`
  reports any function name followed by `()` that does not exist in the
  code.
- **No student data.** Keep out names, emails, file IDs and ConfigIDs, the
  same rule as in the handoffs.
- leader-hub's own ranked backlog was in
  [`LEADERHUB_WIP.md`](../archive/2025-26/leader-hub/LEADERHUB_WIP.md)
  (archived; BACKLOG section). LeaderHub is on hold. Put only items that
  cross systems here.

## cas-ccps

### Warm-up scoring and Flow 3 output (2026-10-20)

- **Word count penalises list answers.** A warm-up that asks students to
  "list as many ways as you can" gets 0 of 6 for word count from a correct
  list (`WORD_COUNT_THRESHOLDS`, 25). Either seed list prompts differently
  or score lists by item count. A grading rule, so the teacher decides.
  **Decided and built 2026-11-01: option B, seed list prompts
  differently.** The six list anchors that asked for no reason now end
  "Then pick one and explain why in a sentence or two"; Flow 3 keeps that
  part (Mode A) and adds it to any list it writes (Mode B). The scoring is
  unchanged. `warmup-list-anchors.test.js` pins both.
- ~~**Flow 3 output quality.**~~ **Done (#238)**; what remains is watching
  the overnight email's fallback line. About 1 in 5 of Studio's warm-ups is turned
  down by the shape gate (over 900 characters; the prompt's own wording,
  "adaptation constraints", "teacher's anchor prompt"). Tighten the Flow 3
  prompt (40) and watch the nightly fallback count. With D6 (decided and
  built 10-24, #287: baseline warm-ups on competencies 1–22). **Built
  2026-10-21 (#238):** prompt tightened, the echoed prompt named, a
  question required, Flow 3's own plausibility check; the Central Ledger
  removed from Flow 3's Gemini sources. Watch: the fallback line in each
  overnight email (11 on 10-21) and any "is Flow 3's own prompt" reason.
- ~~**After the walk-through, if it matters** (2026-10-24): Escape and focus
  handling in the Teacher Dashboard's modals; a "who hasn't submitted"
  roster filter; walk-through finding 20~~: all done 2026-10-28. Escape,
  focus return and Tab trapping were already in every panel (`_openPanel`,
  2026-10-22); the roster's **📭 n haven't submitted yet** filter and the
  warm-up save that locks only its write (13) were built.
- ~~**The bridge paragraph (Flow 5): keep, enrich, merge or drop**~~ **Decided
  2026-11-01: merged into Flow 3** (Flow 3 writes the lead-in; Flow 5 retired;
  turn it off in Studio). (2026-10-21,
  from the operator's questions). Flow 5 writes 2–3 sentences above a new
  warm-up linking the student's last answer to the lesson. Today it adds
  little: only students with an earlier answer get one (3 answered on
  10-19), and lesson-seeded warm-ups leave its prior-lesson connection
  blank, so it can only echo the last answer. Options: give it the
  `StudentProfiles` digest Flow 3 already gets (competencies covered,
  evaluation strengths and gaps), not the portfolio, since assignment
  writing stays in the student's doc (`cas-ccps/docs/FERPA_DATA_MAP.md`);
  have Flow 3 write the lead-in and retire Flow 5; write a one-line prior
  connection per lesson; or drop it. **Watch until then:** read a few
  bridges on the Student Dashboard's Warm-ups card each week (no student
  text in notes). Decide in the Oct 26 dashboard walk-through; a portfolio
  read goes with D5 in November.

### Offered, small, ready to build

- ~~**Retention disposition.**~~ **Done** (dry run 10-21; the deletion step 10-28, #327;
  approval by fingerprint, #346). A dry-run report of records past their cutoff,
  then deletion only after the operator approves it. The schedule is
  confirmed (2026-10-17), so this is ready when wanted. 2026-10-13, after #174.
  **Dry run built 2026-10-21** (`previewRetentionDisposition`, 57); **the
  deletion step built 2026-10-28** (`applyRetentionDisposition`, gated on
  the report's approval code). Done; run it once records pass their
  period.
- ~~**Retention check: report a missing date column.**~~ Built 2026-10-21:
  `checkRetentionSchedule` names the header it looked for.

- ~~**The Teacher Dashboard sprint's leftovers**~~ (2026-10-27,
  `SPRINT_DASHBOARD_2026-11.md`): built 2026-10-28. A link straight to one
  week of a Student Context doc (a bookmark per week), and past weeks'
  parent reports on the student's page (the copied text, kept in
  `ParentReportLog`).
- ~~**kos-personal staging rows no count shows**~~ **Done 2026-11-01**
  (`getQueueMetrics` counts PARTITIONED/CONSOLIDATED as processed and
  DUPLICATE on its own; `logQueueMetrics` logs every status; both archives
  move DUPLICATE rows). (2026-10-29, from the
  first `logQueueMetrics()` run: 23 rows, none in any count). Count every
  status and treat `DUPLICATE`, `PARTITIONED` and `CONSOLIDATED` as
  terminal there, and have the nightly archive move `DUPLICATE` rows too.
- ~~**The classify backfill's "ALREADY_QUEUED" label**~~ **Done
  2026-11-01** (same content is checked first). For a copy of a
  classified session that has old part rows (`-edd1075a`, 2026-10-26):
  check "same content" before "has parts" (kos-personal 20), so it reads
  `DUPLICATE_HASH`. Cosmetic: nothing is stalled.

- **Assignments that aren't a document.** Some of the week's assignments
  are on paper or don't fit a doc, so CAS has no record of them; L07 is the
  last doc assignment of the week of Oct 19. Come back to these if time
  allows (operator, 2026-10-19). Phase 4 (Forms, Slides, Sheets) covers the
  digital ones; paper still has no record. Needs a design conversation.

### Design threads (suggestions; what is built is marked)

- **Lesson editing and writing from the Teacher Dashboard** (2026-10-21,
  the operator's ask). Rollout status (#243), editing (#245) and new
  lessons (#246) built 2026-10-21, with the evening import Routine; see
  [`LESSON_AUTHORING_PLAN_2026-10.md`](../archive/2026-27-Q1/meta/LESSON_AUTHORING_PLAN_2026-10.md).
  ~~Open: phase 3 (a draft-it-for-me button on the dashboard).~~ Superseded
  by the lesson designer (#811, #817; `PLAN_COURSE_LIBRARY_2026-12.md`).

- **New courses from the VDOE framework, requested by teachers** (2026-10-22,
  the operator's ask), built for teachers who adopt the platform later: a
  shared course library (VDOE's text) and each teacher's class (their
  adaptation) kept apart. A teacher submits a course code and its VDOE
  framework; an agent session imports it into the library through a PR.
  **Superseded 2026-12** by [`PLAN_COURSE_LIBRARY_2026-12.md`](./PLAN_COURSE_LIBRARY_2026-12.md)
  (a teacher starts a course from the dashboard; the library stays in the
  repo until lesson rights are confirmed, C1).
  First, the library and a class list. The four hardcoded 8175/8177 rules
  are gone: packaging step 1 (#363) put the courses in configuration
  (`SCHOOL_COURSES`). See
  [`COURSE_BUILDER_PLAN_2026-10.md`](../archive/2026-27-Q2/meta/COURSE_BUILDER_PLAN_2026-10.md);
  A public library and a private option; using the public library files
  the lessons a teacher builds with CAS in it. C1 to C10 decided 2026-10-22
  (C8: check the division's policy on teacher-created materials before
  Phase E). After Oct 30; relates to "Second teachers
  and adoption" below.

- **Thread A: cross-course mastery map, remediation and anchors** (D12,
  building since 2026-11-29). Built before it: each student's Competencies
  tab, the fragile three (`81`), the per-course completion line, the
  warm-up connection sentence. The class map (`84`): per course, each
  student against each competency with evidence this year. Next: the
  competency graph (prerequisite, parallel and extends links, the
  teacher approving each), which remediation targeting and anchor notes
  rest on.
  [`CAS_DESIGN_THREADS_2026-10-16.md`](../archive/2026-27-Q1/meta/CAS_DESIGN_THREADS_2026-10-16.md) §1.
- **Thread B: the exported student portfolio** (D12, held 2026-11-29). A
  copy the student chooses to take, not a transfer: the work they pick
  (each piece with a note on why), the teacher's confirmed ratings, their
  Submit reflections (ReflectionLog), and a short profile written or
  approved by them, as plain files (Markdown, JSON, a manifest) they can
  load into their own tools. The school keeps its records; the export is
  opt-in and revocable. What remains, in order: (1) the operator asks the
  district and the records officer about exporting student work and
  records, minors and third-party AI tools, and consent; (2) a
  hand-built export for one or two volunteer students, to see whether it
  is useful; (3) only then "add to my portfolio" on the Student
  Dashboard, the student-triggered export with a spring reminder, and
  credentials. Already in place: confirmed ratings (SCRDecisionLog),
  ReflectionLog, the Competencies tab, the weekly Student Context doc.
  Same doc, §2.
- **Thread C, what's left.** The nightly rollout is built (2026-10-17,
  `58_LessonRollout.js`, shadow first), and the per-lesson `release` hold
  (2026-10-28, `HOLD` in `LessonSchedule`, 📅 Lessons' Hold button). Still
  open: student-requested doc creation, after a few weeks of the rollout
  running live. (Persistent per-course docs: see "Dropped".) Same doc, §5.
- **PRD research-pivot requirements past Phase 0.** Measurement, pedagogy
  and student experience. P1-02's checks block is `reportEvaluationHealth`
  (#357); the rest is parked (D16). [`PRD_CAS_RESEARCH_PIVOT.md`](./PRD_CAS_RESEARCH_PIVOT.md).

- **Shorter competency goals in the lessons.** A goal's median is 28 words
  (the longest 49). They are lesson data (`PARTS.json`,
  `STUDENT_CRITERIA.json`), approved lesson by lesson, so a rewrite is a
  curriculum decision. 2026-11-17, from the student-questions audit
  (archived 2026-12-20; `node tools/archive/search.js AUDIT_STUDENT_QUESTIONS`).

### Waiting on another piece of work

- **Parent reports (`36_WeeklyParentReport.js`) in use.** Since 2026-10-23
  KOS writes them and the teacher copies each into an email from their own
  account (D1); the report meets the audit's fix-first 13 apart from the
  guardian list, which is the teacher's. Waits until the student and
  teacher dashboards are tightened (decided 2026-10-18; `PLAN_2026-10.md`,
  D1) and the code is pushed; then one report read in full before the
  first is sent. **2026-11-01:** both conditions are met (pushed through
  #337 on 10-29). **Kept off** (`PARENT_REPORT_PREP`, the operator, 11-19;
  the 11-22 dead-ends audit, 4.4).

- ~~**Family Mail Sentinel redaction rework.**~~ **Built 2026-11-01**: the
  teacher's `Nicknames` tab in place of automatic prefixes; names found in
  straight or curly quotes and before a possessive; two-letter names, less
  common two-letter words; the safety tripwire reads through quotes; tests
  for each. (The patch itself was never in the repo; its new phrases weren't
  recoverable, so `FMS_SAFETY_TERMS` is unchanged.) Keep the patch's new phrases
  (restrict "kms"), its quote-safe possessive handling and its two-letter
  names. Replace the automatic nickname prefixes with a nickname list the
  teacher keeps, and add tests for curly quotes and roster-name
  collisions. 2026-10-13, from the review in the 10-17 handoff.

## Second teachers and adoption

**Promoted 2026-10-29** into [`PLAN_2026-11.md`](./PLAN_2026-11.md),
"Packaging CAS for more teachers" (D9 to D11, steps 1 to 5). The two
concept sets below, from outside the repo and not filed, are its inputs.

- **Second-user build (`SU_*`, reviewed 2026-10-13).** The order of work is
  sound, but some of its premises are wrong:
  - Parent reports would send from the admin's mailbox (moot since
    2026-10-23: each teacher sends their own).
  - Consolidating the dashboards breaks every other teacher's `/exec` URL.
  - The installer can't set properties or triggers in other projects
    without the Apps Script API.
  - Course numbers are hardcoded into `31`. (Mostly settled by #363: the
    courses are configuration. 31's per-course pacing columns remain until
    the course builder.)
  - cas-ccps and leader-hub have no license files.
- **KOS Lite (`LT_*`, reviewed 2026-10-17).** Signed pull-only releases,
  `kos verify` and `kos apply`, and reuse of `run.js`. Before any of it
  is built:
  - Settle per-adopter config. ~~The Unified Manual manifest hardcodes the
    operator's Central Ledger library ID~~ (no project uses a library since
    2026-12-24). ~~The code
    hardcodes the domain patterns and the course numbers~~ (configuration
    since #363). Deploy versions report to the operator's repo.
  - Decide which files a release may contain. A zip of the repo would
    publish staff addresses and the meta docs.
  - ~~Decide whether the repo goes private.~~ Decided 2026-11-30: it stays
    public (D11, `PLAN_2026-11.md`; the root README says why).
  - Validate scriptIds and deployment IDs with strict patterns before they
    reach cmd.exe.
  - Correct the docs' factual errors: markers are full 40-character SHAs;
    the cas-ccps registry path is `<registry>\cas-ccps\<project>`; clasp
    3.x uses `create-script` and `show-authorized-user`.
- ~~**Marker-level verify.**~~ Built 2026-10-29: `node run.js --verify`
  (read only) compares each deployment's marker with the last push.
- ~~**Windows CI job for `run.js`.**~~ **Built 2026-11-01**:
  `.github/workflows/run-js-windows.yml` runs `clasp-run.test.js` on
  `windows-latest` when `run.js`, its test or `project-map.json` changes.

## kos-personal

- ~~**The Registrar's Studio flows (2026-10-20).**~~ **Apps Script half
  done 2026-11-01 (#355, D14)**, with both prompts served from the
  `FlowPrompts` tab as this item asked. The operator builds the two flows
  in Studio after the push (the 11-01 handoff, item 5).
- **Ingestion hardening, steps C and A.** These come after the §4
  diagnosis. [`KOS_INGESTION_HARDENING_PLAN.md`](../archive/2026-27-Q1/meta/KOS_INGESTION_HARDENING_PLAN.md).

## leader-hub

- **D1 link to CAS.** Blocked until there is a Google Cloud OAuth client.
  [`../cas-ccps/docs/LEADERHUB_CONNECTION_SETUP.md`](../cas-ccps/docs/LEADERHUB_CONNECTION_SETUP.md).
- **New features.** CAS is live, so the freeze can lift, but nothing is
  planned for leader-hub in November (`PLAN_2026-11.md`); fixes only. Use
  `LEADERHUB_WIP.md` for these.
- The D1 link above is parked until `checkCasServerSignIn()` passes (D16,
  audit #17).

## Repo and tooling

- ~~**A deploy marker that tracks the push.**~~ Built 2026-10-28: `run.js`
  stamps each build with its zip's commit (kept when the code is
  unchanged, so no new version), and the drift check accepts any commit
  that contains the project's latest change (`tools/deploy-drift/README.md`,
  "run.js stamps the push").
- ~~**Retire `run.ps1`.**~~ Removed 2026-10-29, after `run.js` pushed live
  on 10-28; the manifest test checks `run.js` against `project-map.json`
  only.
- ~~**Fix `SANDBOX_CI_SETUP.md`.**~~ Done 2026-10-23: its Step 2 now says
  `clasp show-authorized-user` (clasp 3.x removed `clasp login --status`),
  as `DEPLOYMENT_RUNBOOK.md` Part 0 already did.
- **Regenerate the 2026-10-13 product guides** (outside the repo) with an
  "as of" line per system. The errors to fix are listed in the 10-17
  handoff.

- **A Canvas LTI tool** (2026-12-02, this session). A launch and Deep Linking would replace the weekly cartridge; grade passback would send only teacher-confirmed scores. Needs the Canvas admin's yes on an LTI 1.3 developer key, a small HTTPS relay (Apps Script cannot be the tool alone: framing, cookies, headers) and the district's approval of a new processor. First ask the admin: would they approve it, would they allow grade passback, is there a test environment.
- **A small RTP capture client** (2026-12-02). A browser extension that posts a finished AI session to RTP's webhook would remove the paste step. Needs the webhook's access setting decided (it is owner-only today) and a re-check of `meta/ecosystem/Ecosystem.json`'s rule that every new connection is added there first.
- **RTP in its own repo** (2026-12-02). The five ties are in `meta/ecosystem/ECOSYSTEM.md`: the deploy report's URL and scope lists, the sheet timestamp copy, 51 test files, the shared governance documents, and the attention-summary interface. Do it after D24's disclosure is answered.
- **Rename `kos-personal/` to `rtp/`** (2026-12-02). Optional; touches clasp, tests, tools and URLs.
- **An AI-literacy module for educators** (2026-12-02). The AIS pilot requires professional development; see `SPRINTS_2027-01.md`, 8.7.

## Dropped

Each entry: the item, the date, and why.

- **A Chrome extension for CAS students**, 2026-12-02 (the operator, on the analysis): it needs district allow-listing and a privacy review, adds a data surface the FERPA map and the student-data scan do not cover, would add load to the web app's concurrent-execution cap, and undercuts "no new vendor". The gains (a pasted turn-in code, a notification) have cheaper routes inside Workspace.
- **The authenticity collector (D4)**, 2026-11-29 (the operator): Drive's
  revision history merges a sitting into one revision, so typing and
  pasting can't be told apart (the 10-18 and 11-01 probes); what's left
  (sittings, spans, a second editor) wouldn't be read often enough to earn
  its build. The attempt trajectory (check counts, milestone outcomes) and
  the Submit reflection (ReflectionLog) cover the process signal.
  [`CAS_COGNITIVE_EXHAUST_2026-10-16.md`](../archive/2026-27-Q1/meta/CAS_COGNITIVE_EXHAUST_2026-10-16.md).
- **Persistent per-course docs** (Thread C), moved here 2026-11-01: set
  aside when lessons in parts were designed, since each part has its own
  doc.
- **The Teacher Dashboard remembering parent addresses**, 2026-10-22:
  nothing is stored in the browser, and since 10-23 each teacher sends
  parent reports from their own account (D1).
- **Marker-level verify, the second entry**, 2026-11-01: a duplicate of the
  one built on 10-29 (`node run.js --verify`).
- **Flow 5, the bridge paragraph**, 2026-11-01: merged into Flow 3 (#359).
- **Process hardening Phase 4, the Curator/Auditor split** (the dead-ends
  audit's #26), 2026-11-01 (D16): no plan scheduled it, and the Curator's
  Auditor pass runs as one Flow without trouble (`PROCESS_HARDENING_SPRINT.md`,
  Phase 4).
