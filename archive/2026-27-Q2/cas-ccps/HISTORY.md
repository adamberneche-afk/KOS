# `cas-ccps/HISTORY.md`: 2026-27, 2nd quarter (archived)

The entries of `cas-ccps/HISTORY.md` from this school quarter, moved word for
word out of the live log when a plan of record was replaced, oldest first; an
undated entry stands where it stood. Links inside are relative to the
live file's folder. The live log: [`cas-ccps/HISTORY.md`](../../../cas-ccps/HISTORY.md).

## Retention disposition approves rows by fingerprint, 2026-10-31

KOS Audit Docket IV (Medium): `applyRetentionDisposition` (57) checked an
approval as a count per record, a run removes at most 1,500 rows, and the
approval lasted until a run finished, so rows that became removable between
runs could be deleted (and their Docs trashed) under an approval that never
named them; it also took no lock while deleting by row numbers read
earlier. Now `previewRetentionDisposition` writes a SHA-256 fingerprint of
each removable row to the Ledger's `DispositionPending` tab and the approval
code covers that list; a run holds the script lock, refuses the whole run
if the list was edited, removes only rows whose fingerprint is on it, and
leaves (and counts) any other. Done clears the list. Nothing is past its
cutoff this school year, so no disposition has run yet.

## The duplicate repair opens each duplicate first, 2026-10-31

KOS Audit Docket III item 18 (re-filed in Docket IV): `repairRosterDuplicates`
(52) kept each student's earliest workspace per assignment and trashed the
later docs without opening them, so a student who had worked in a later copy
lost that work. A tested fix written on 2026-10-21 never landed. Now every
duplicate is checked first: its Ledger row (a submit or a check) and the doc
itself (writing below the response line, or any text in a doc without it;
a doc that can't be opened counts as work). The kept workspace is one with
work, then the recorded one, then the earliest; only empty duplicates are
archived and trashed, and any other one with work gets a Notes line for the
teacher. The 21 docs trashed on 2026-10-07 were already restored (#227).

## Flow 2 restarts an unanswered row, 2026-11-14

- **Found (11-13):** Studio's Flow 2 stopped answering for a day. Each
  submission's FlowInput row sat `READY` with no output and held its key,
  so the lane timed submissions out one after another, and an Admin
  Recovery Panel re-queue built nothing new and timed out again. Clearing
  `ReadyStatus` by hand restarted a row (the builder sets a blank row
  `READY`).
- **Now:** the builder (37) does that itself: a `READY` row unanswered 12
  minutes after it was last set `READY` is cleared, and set `READY` on the
  next run, at most twice; then it is `ERROR_NO_ANSWER`, which blocks only
  its own submission. A re-queue or resubmission whose row still waits
  restarts it at once. New columns `ReArms` and `ArmedAt`, appended. A late
  answer completes its staging row even after `ERROR_TIMEOUT`; a restarted
  row answered twice is applied once. The teacher's timeout email no longer
  asks for a hand edit of the FlowInput tab.
- **Tests:** `flow-input-builder.test.js` ("re-arm"),
  `evaluation-next-steps.test.js`.

## Parallel lanes in the staging turnstile, 2026-11-14

- **Found (11-13):** with Studio's Flow 2 not answering, the turnstile (06)
  held one row per teacher in flight, so 14 submissions timed out one after
  another, about 12.5 minutes apart; on a normal day a class submitting
  together also waits in single file.
- **Now:** up to `FLOW2_PARALLEL_LANES` rows per teacher are `IN_PROCESS`
  at once (a shared setting: Script Property or the Ledger's `_CONFIG`;
  default 3, at most 10 because Studio drops runs when many rows change at
  once; 1 is the old behavior). Oldest first; each row still times out on
  its own after 12 minutes; the single-lane fallback for a tab without
  `TeacherEmail` is unchanged. No reader assumed one row per teacher: the
  builder (37) works per row, and 07, 10, 13, 34, 34b and 34c count or show
  rows per doc.
- **Tests:** `staging-turnstile.test.js`.

## An email when Flow 2 stops answering, 2026-11-14

- **Found (11-13):** Studio's Flow 2 stopped answering for a day; the only
  sign was one timeout email per submission, to teachers.
- **Now:** each lane timeout backprop (03) closes adds one to a streak, and
  any Flow 2 answer the harvest (37) sees (fixture and canary aside) sets
  it back to 0. At two in a row `ADMIN_NOTIFY_EMAIL` gets one email, "Flow
  2 isn't answering — Studio may be down" (counts and times only, what to
  check); a latch in the Script Property `FLOW2_ALERT_STATE` holds further
  mail until Flow 2 answers again. The CAS attention signal (34b) shows the
  streak under ADMIN.
- **Tests:** `flow2-not-answering.test.js`, `cas-attention-signal.test.js`.

## Student Dashboard: this marking period, in assigned order, 2026-11-14

- **Found:** the page covered the whole school year (a term selector,
  "Whole school year" by default) and sorted every class by status, so done
  work and parts piled up across the year and lessons that build on each
  other were out of order.
- **Now (F16, approved 2026-11-14):** only the current marking period
  (`currentTerm_()`); a row with no marking period, or a closed-term
  assignment the teacher reopened (`TurnInOverrides`) or whose code the
  teacher granted, still shows. Within each class, the order the lessons
  were assigned: teaching order from `13c` (generated from `55b` and
  `STUDENT_CRITERIA.json`, so the 2 MB `55b` stays out of the project),
  then a teacher's own tasks by Timestamp. Do next is unchanged in purpose.
  A closed-term card leaves the page where it used to show "Ask your
  teacher" (`TERM_CLOSED`); the turn-in rule itself is unchanged.
- **Tests:** `student-dashboard-navigation.test.js`; `turn-in-code.test.js`
  and `term-marking-periods.test.js` updated for the closed-term cards.

## Student Dashboard: names on every card, a header menu, 2026-11-14

- **Found:** a part's card and Do next line said "Part 2 of 3: Step 2"
  without the class; 8175's names were all capitals; each card repeated the
  block's period and subject; the competency strip and the header's five
  controls came before the work.
- **Now (F16 items 6 and 7):** every card has the name in sentence case
  (display only), a lesson number chip, the part under it and one line on
  the task; Do next names the assignment, part and class. My Info and the
  terms panel are in a More ▾ menu; the competency counts follow the cards.
- **Tests:** `student-dashboard-navigation.test.js`; the Do next and part
  card assertions in `dashboard-plain-words.test.js` and
  `lesson-parts-dashboards.test.js`.

## Student Dashboard: one card per lesson, with its milestones, 2026-11-14

- **Found:** a lesson in parts showed every open part as its own card plus
  a line per locked part, and no card said what the lesson measures or how
  far the student had got.
- **Now (F16 items 4 and 5):** one card per lesson on the part to work on
  now, a part stepper, the next locked part's line, and the other parts on
  an "All parts" button. Each card lists up to three measured milestones in
  the student's "I can" words with Shown, Partly shown, Not shown yet or Not
  checked yet, from `CompetencyEvidence` (read once per load). Focus and
  scroll position survive a re-render.
- **Tests:** `student-dashboard-navigation.test.js`; the parts assertions
  in `lesson-parts-dashboards.test.js` and `student-dashboard-demo.test.js`.

## Student Dashboard: sort and filters, 2026-11-14

- **Now (F16 item 3):** a Sort menu (Assigned order by default, Needs
  attention first, Recently checked, Not yet shown first) and filter chips
  (Needs action, In progress, Not started, Done) above the classes; Do next
  is unchanged.
- **Not as proposed:** the choice is kept in page memory, not the
  browser's session storage, because of the 2026-10-22 rule that no
  cas-ccps page stores anything in the browser. A reload starts at
  Assigned order. The operator decides whether to make an exception.
- **Tests:** `student-dashboard-navigation.test.js`.

## Student Dashboard: the Competencies tab at a glance, 2026-11-14

- **Found:** the tab listed every competency and its evidence, but not what
  it means in the student's words, where it is practiced, or progress.
- **Now (F17, approved 2026-11-14):** the rating as number and words, the
  latest evidence beside it, the student's "I can" words per lesson, where
  it is practiced (a jump to this term's card), sorts by area, rating or
  recent evidence, per-area "shown this marking period / this year", and
  Recently shown and Next to practice lists. `13c` now holds every
  competency a lesson names (about 90 KB). Q26 (the 13 competencies no
  lesson measures) is on hold: shown like any other unrated one.
- **Tests:** `student-dashboard-competencies.test.js`.

## Student Dashboard: a Review panel per competency, 2026-11-14

- **Now (F17, SDV-N8):** a Review button on each competency shows, for each
  lesson that practices it, the plan's own one-line recap of it there, the
  key terms and any linked video, from a small generated file (`13d`, with
  `--check`); and the course's Covered So Far doc when the operator sets its
  ID on the Student Dashboard project too. No practice question.
- **Tests:** `student-dashboard-competencies.test.js`.

## Every minute on the way to feedback, 2026-11-14

- **Found:** the Ledger cycle ran every minute, but the harvest and part
  unlocks ran every 5 and the backprop and Flow 6 every 2, so the schedule
  alone could add about 9 minutes to a check Studio answered in one; and
  nothing recorded how long each job took, so whether Studio or the
  schedule held feedback up couldn't be told.
- **Now (the operator's "Build 1-4", item 1):** those four run every
  minute. Each job's run time (last, usual, today's runs and total, times
  put off by the budget) and the cycle's own (today's trigger time against
  the 6 hours Google allows a Workspace account a day) are kept in
  `LEDGER_CYCLE_TIMING` and shown by `showSetupStatus()` and
  `reportEvaluationHealth()`, with the schedule's share of the wait.
  `LEDGER_CYCLE_EVERY` slows a job again without a push.
- **Tests:** `ledger-cycle.test.js`, `setup-status.test.js`,
  `evaluation-health.test.js`.

## Student Dashboard: news while the page is open, 2026-11-14

- **Found:** the page had no way to learn that feedback had arrived; the
  student pressed Refresh, or the turn-in card said to.
- **Now (the operator's "Build 1-4", item 2):** while a card waits, the
  page polls a light `getMyWaitingStatus` (the caller's own cards only;
  the Ledger plus a shared, 15-second cached queue snapshot), 20 to 40
  seconds apart, only while visible, backing off on errors, capped at 60 a
  visit, stopping when nothing waits. A finished card is loaded and
  re-rendered alone, with a polite banner, a title change until the page is
  used, and a scroll unless the student is typing. The turn-in code is
  large with Copy. No Canvas link: none is configured.
- **Tests:** `student-dashboard-news.test.js`, `student-dashboard-demo.test.js`,
  `turn-in-code.test.js`.

## Student Dashboard: where the work is, and Try again, 2026-11-14

- **Found:** a waiting card said only "Waiting for feedback"; a timed-out
  one said "Taking longer than usual… your teacher knows", with nothing for
  the student to do but wait for the teacher's re-queue.
- **Now (the operator's "Build 1-4", item 3):** a stage line from the times
  the Ledger and staging rows already hold, "usually about N min" only from
  FlowMeasures' measured median, Check again (a status check) after 8
  minutes, and on a timeout "Check stopped ⚠" with Try again: the admin's
  re-queue for the student's own row, once per 10 minutes, server-enforced,
  no new queue or staging row.
- **Tests:** `student-dashboard-stages.test.js`, `dashboard-plain-words.test.js`.

## Teacher Dashboard: who is waiting, and is the checker answering, 2026-11-14

- **Found:** on 11-13 Flow 2 stopped answering for a day; the teacher saw
  timeout emails one by one, and nothing on the dashboard said students
  were waiting or that the checker had gone quiet.
- **Now (the operator's "Build 1-4", item 4):** a strip with "n students
  waiting over 10 minutes" (listed, with Give a code into the existing
  grant) and a light per checker, Flow 2 and Flow 6, red when it has work
  but no verdict for 10 minutes. Read from the sheets the Ledger's own
  alerts use; owner-guarded; once a minute while the page is in view.
- **Tests:** `teacher-dashboard-waiting-strip.test.js`.

## Student Dashboard: a Canvas button, 2026-11-15

- **Asked:** a button on the Student Dashboard that opens Canvas in a new
  tab, so a student can paste the turn-in code without hunting for the tab.
- **Now:** "Canvas ↗" beside Refresh in the header, and "Open Canvas ↗"
  beside Copy on a ready turn-in code. Both open the district's Canvas in a
  new tab; `CANVAS_URL` (a Script Property on the Student Dashboard project)
  changes it without a push, and anything but a plain https URL falls back.
- **Tests:** `student-dashboard-canvas-button.test.js`.

## Student guide: the turn-in code, 2026-11-15

- **Asked:** the student guide and the UX reference still taught the old
  turn-in ("turn in on Canvas" with the document's link, "the link to your
  last part") after the turn-in code went live for every lesson on
  2026-11-09 (D17).
- **Now:** `docs/STUDENT_QUICK_START.html` section 06 is the five-step path
  (open, write, submit, answer the one question, paste the code), what the
  code means (engagement, not quality; earnable on a Revise card; one per
  student and assignment, stable; revising after it is for learning and the
  final grade; the Canvas instructions say code or link), what a good answer
  does (names the part, says where, says why), and the stage line, Check
  again, Try again, the page's own check for news and the Canvas buttons.
  `USER_EXPERIENCE_REFERENCE.html`'s summary and Turning In pipeline name
  the code. Notebook copies regenerated.
- **Still says the old way:** the passed-check comment (37's
  `_fiCommentNextSteps_`) and 03's backup next-steps block tell the student
  to paste the document's link as a Website URL. The guide points to the
  Canvas instructions instead; changing the comment is a code change of its
  own.
- **Tests:** `student-guide-turn-in.test.js`.

## The lesson's name, not the course's, 2026-11-15

- **Asked:** note on `LEDGER.COURSE_NAME` that roster-import rows hold the
  Canvas course name there, and check what else prints that column as the
  lesson's name to a student or family.
- **Found:** the parent report (36) already names an item by its lesson
  (StudentAssignments, then the lesson data's title) and falls back to the
  column; now pinned by a test. Three student-facing places still read the
  column as the lesson: a locked part's line on the Student Dashboard (blank
  title), the Competencies tab's evidence (every piece read as the course),
  and the snapshot doc `refreshFormSnapshots()` makes for a form, deck or
  sheet copy (named after the course).
- **Now:** all three take the lesson's name from the TeacherMatrix through
  StudentAssignments (13's `_dashUnitNames_`, 02's `fetchAssignment_`), with
  the column as the fallback. The column itself is unchanged: 60 and 29
  read it as the course. A comment on `LEDGER.COURSE_NAME` says all this.
- **Left:** two teacher-facing reads (03's timeout and failure emails name
  the "lesson" from the column) and the doc menu's status line (01, through
  13's `handleStudentDocRequest_`; the menu doesn't run for student accounts).
- **Tests:** `lesson-parts-dashboards.test.js`, `student-dashboard-record.test.js`,
  `student-data-access-intake.test.js`, `weekly-parent-report.test.js`.

## Drive links out of the docs, 2026-11-15

- **Asked:** `archive/summer-2026/drive-curation/DELETION_MANIFEST.md` held 62 Drive and Docs
  links, against the rule that the repo keeps no Drive file IDs or links.
- **Now:** every Markdown doc is clean. The manifest, the Gemini handoff list
  and the unit cross-reference list keep their names, reasons and
  decisions; the lesson files' first line names the source doc by the title
  under it instead of its ID (69 files; `curriculum/lessons/README.md` and
  `docs/LESSON_IMPORT_PROCEDURE.md` say so, and the procedure no longer
  asks for the ID); LeaderHub's setup docs show placeholders. Code and data
  that use an ID or link (`data/deployment-urls.json` and the cartridges
  built from it, LeaderHub's lesson-plan table and blackout-dates link, two
  `.xlsx` catalogs, one test fixture) are unchanged and listed in the PR
  for the operator's L1 decision. Git history still holds the old links.
- **Check:** doc-currency Check 6 (`drive-id-in-doc`) fails on a Drive link
  or ID, or a web app link, in any Markdown doc.
- **Tests:** `doc-currency-check.test.js`.

## Feedback next steps: the turn-in code, 2026-11-15

- **Found (#439):** a passed check's next steps, in the feedback comment
  and the doc block, still said to copy the document's link into Canvas as
  a Website URL. Since 11-09 every Canvas assignment takes a turn-in code.
- **Now (the operator's "update this for clarity of the next steps"):** the
  next steps follow `TURN_IN_CODE_COURSES`. `all`: 1. answer the one
  question on the card to get the code; 2. copy it into the Canvas
  assignment (the Canvas button opens Canvas); improving is optional and
  the code stays the same. A Revise result adds that the code can be earned
  now, before passing. Off: the old link steps. A list of courses or
  lessons: follow the Canvas assignment's instructions (code or link). 03
  reads the switch from the shared config itself (`nextStepsTurnInMode_`),
  so neither 03 nor 37 needs 71 loaded. The student guide's example
  comment matches.
- **Tests:** `evaluation-next-steps.test.js`, `flow-input-builder.test.js`.

## The Canvas button's address, 2026-11-15

- **Found:** the operator gave the district's Canvas address after the
  push; #438's default named a different host.
- **Now:** the Student Dashboard's Canvas button and Open Canvas link
  default to the district's Canvas (`DASH_CANVAS_URL_DEFAULT`); LeaderHub's
  sub-plan Canvas field shows the same host as its placeholder.
  `CANVAS_URL` still overrides it without a push.
- **Tests:** `student-dashboard-canvas-button.test.js`.
- **Also:** `student-dashboard-stages.test.js` failed in the first minutes
  after midnight New York (a fixture stamped "6 minutes ago" fell on
  yesterday, so the stage line showed a date). Every clock in it is now
  pinned to a weekday noon, as `flow-measures` was in #422. No code change.

## Student Dashboard: three fixes from the demo check, 2026-11-15

- **Found (the operator's demo check after the push):** a lesson in parts
  read "Not started" beside milestones marked Shown (the marks are the
  lesson's best results across its parts; the label was the current
  part's); every mark said "Being checked" while a check ran, repeating the
  card's label; an area header on the Competencies tab wrapped its count
  onto a line of its own.
- **Now:** a lesson card's label names its part ("Part 3: Not started") and
  its marks carry a caption ("What this lesson checks, across its parts so
  far"); while a check runs the marks show one caption, "Checking these
  now", and no tag on the lines not found yet; each count in an area header
  stays on one line.
- **Tests:** `student-dashboard-navigation.test.js`, `student-dashboard-competencies.test.js`.

## The Ledger cycle: checks before work, 2026-11-15

- **Found (the operator's `showSetupStatus()` just after the 11-15 push):**
  an idle cycle (midnight, nothing waiting) took about 14.5 s. Usual times
  per job: `bridgeQueue` 1.4 s, `runStagingTurnstile` 1.3,
  `buildFlowInputRows` 1.9, `harvestFlowInputResults` 1.3,
  `backPropagateCompletions` 2.3 (slowest 20.5), `unlockReadyParts` 2.2,
  `runTurnInCheckFlow` 2.9; the 5-minute warm-up jobs about 13 in all;
  `runQueueWatchdog` about 22 every 10 minutes. Since #434 every job on the
  way to feedback ran every minute, so 1,440 cycles × 14.5 s came to about
  5.8 h a day against the 6 h daily trigger run time Google gives a
  Workspace account, which the nightly rollout and every other trigger in
  the project share. The cost was mostly fixed: each job opened the
  spreadsheet and read whole tabs (FlowInput with its prompts) with nothing
  to do.
- **Now (approved by the operator 11-15):**
  - each of those seven jobs has a check beside it (`03`, `06`, `37`, `68`,
    `72`) that reads one or two columns through one open of the
    spreadsheet per cycle, and the job runs only when the check finds work.
    A check skips only when sure; one that can't read runs the job. The
    part unlock remembers a run that unlocked nothing until the Ledger's
    Status column or the evidence or assignment row counts change;
  - a job that ran makes the cycle check the steps after it at once:
    bridge → turnstile → FlowInput row, harvest → backprop → part unlock,
    each in one cycle instead of up to three;
  - quiet hours (default 10 p.m.–6 a.m., weekends, days off) hold the jobs
    without a check; the checks still run, so a submission at night is
    processed;
  - every 15 minutes the cycle runs every due job without checks (the
    backstop);
  - `showSetupStatus()` and `reportEvaluationHealth()` project the day's
    trigger time at this rate, WARN over 50% of the quota, ALERT over 80%;
  - `installLedgerChangeProbe()` logs whether Studio's writes fire an
    onChange trigger, for a later change to move the harvest onto it.
- **Settings:** `LEDGER_CYCLE_GATES` (`off`: as before), `LEDGER_CYCLE_QUIET`,
  `LEDGER_CYCLE_BACKSTOP`.
- **Tests:** `ledger-cycle-gates.test.js`; `ledger-cycle.test.js` now pins
  its clock to a school-day morning.

## Flow 2: malformed results, duplicate writes, the fixture row, cycle settings, 2026-11-15

- **Found (the operator's live FlowInput rows, 11-15; described, not copied):**
  - one answer in two rows of the same doc, a submission and its
    resubmission about an hour apart, and it answered the later one's
    process reflection: Studio Flow 2's Update rows step matched on a
    column that isn't unique to a submission;
  - on 11-13 one answer evaluated another lesson's work, asked for that
    lesson's revisions, and carried an outcome the prompt never allows
    (`PARTI_MET`). The student got it. Flow 2's Ask Gemini step had the
    Central Ledger as a Drive source, so the model saw every row on it;
  - a Flow 2 fixture row still in FlowInput after `cleanUpFlow2Canary()`,
    which clears canary rows only (`VDOE-CANARY-`); the fixture's came
    from `installFlow2Fixture()` (39), `StagingRowRef` `FIXTURE`;
  - `LEDGER_CYCLE_EVERY` typed on the Ledger's `_CONFIG` tab did nothing:
    64 read its four settings from Script Properties only.
- **Now (approved by the operator 11-15):**
  - the harvest (37) checks each result before anything reaches the
    student (`_fiCheckResultShape_`): a parseable outcomes line (the last
    one), only `MET` / `PARTIALLY_MET` / `NOT_MET`, the row's milestones
    (four keys always accepted), one compliance stamp, and a stamp the
    passing rule agrees with (a tiered rule both ways; untiered, `APPROVED`
    needs every milestone `MET`). Before, the stamp decided, except a
    tiered `APPROVED` the outcomes didn't support, which was delivered as
    revise; now neither wins. A malformed result is never delivered: it is
    re-armed once on #425's counters (`ReArms` set to the budget,
    `ArmedAt` now, output cleared), then `ERROR_MALFORMED_OUTPUT`, which
    closes like the other errors ("Couldn't be checked" on the card) and
    has its own column in the Measures tab (69); FlowMeasures counts it
    as set aside (69b);
  - an answer found in an earlier row of the same doc (SHA-256 of the
    output, never the text) is a duplicate write: a dates-only row in the
    new `Flow2Duplicates` tab; the newer row is delivered, an unharvested
    older copy re-armed. For 7 days `showSetupStatus()` has a WARN naming
    the fix (match on `StagingRowRef`), the overnight check (34c) a line
    (so the CAS signal's LAST NIGHT too), and the Teacher Dashboard's
    Flow 2 light says so (07 reads the tab's tail);
  - `checkFlow2Binding()` (41) counts rows holding a copied answer and
    names the Studio setting; it and the build spec (42: Flow 2 `match`
    and `gemini` rows), the setup guide and the Studio reference now say:
    Update rows matches on `StagingRowRef`; Ask Gemini has no Drive file
    sources, evaluates one row per run, and its prompt holds only the two
    variables;
  - `removeFlow2Fixture()` (39) clears Flow 2's fixture alone (any marker:
    `FIXTURE`, a `VDOE-FIXTURE-` ConfigID, a fixture address);
    `removeFlowFixtures()` uses the same match; `cleanUpFlow2Canary()`
    and `showSetupStatus()` say when a fixture row is left;
  - `LEDGER_CYCLE_EVERY`, `_GATES`, `_QUIET` and `_BACKSTOP` are read like
    the other shared settings (`lcSetting_`: the Script Property, else the
    `_CONFIG` tab through 00's 10-minute cache, kept for the cycle), and
    are `SHARED_CONFIG_KEYS`; `showSetupStatus()` says where each came
    from. A cycle opens no more spreadsheets than before.
- **Not fixed here:** `StagingRowRef` is unique per submission until an
  admin's `clearStagingPipeline()` renumbers the staging tab; an old
  harvested row can then share a number with a new one. The duplicate
  check would flag a copy that came of it.
- **Tests:** `flow2-malformed-results.test.js` (new); `flow-input-builder`,
  `flow-fixtures`, `flow2-canary` (the canned answers agree with their
  stamps now), `ledger-cycle-gates`, `setup-status`, `evaluation-health`,
  `overnight-health`, `teacher-dashboard-waiting-strip`.

## Flow 2 fixture: two rows at once, 2026-11-15

- **Why:** Flow 2 now loops over the rows a Studio run groups together
  (Repeat for each). Without a test student account, nothing could make two
  rows change together to test that.
- **Now:** `installFlow2Fixture(2)` seeds two fixture rows READY in one
  write: the campaign pitch and a second, different assignment (a stadium
  concessions plan), each with its own StagingRowRef ("FIXTURE",
  "FIXTURE-2"), scratch doc and prompt. `checkFlow2Fixture()` says whether
  each got its own feedback (not empty, not the other assignment's, not a
  copy). `removeFlow2Fixture()` clears both. `installFlow2Fixture()` with no
  argument is unchanged.
- **Tests:** `flow-fixtures.test.js`.

## Undoing a burst of feedback comments, 2026-11-15

A Studio Test run of Flow 2, with its starter's condition set to "any",
looped over every FlowInput row, not only READY ones, and wrote a new
evaluation into each. The harvest delivers any EVALUATED row, so the new
feedback went onto students' docs as comments, and onto the Ledger. The
Ledger comes back from version history; the comments don't, so
`removeFeedbackCommentsPosted(from, to, doDelete)` (37) removes them. It
checks each doc FlowInput names once (the snapshot doc for a form part;
fixture rows skipped), takes only comments this account posted inside the
window whose text starts "Feedback, " (only `_fiFormatFeedbackComment_`
writes that), and is a dry run unless the third argument is true. The window
must be under a day. It logs row numbers and counts, never a file ID, stops
at 4.5 minutes and can be run again. Feedback that went into a doc's body
(when a comment failed to post) isn't found; doc version history covers
that. Tests: `tests/cas-ccps/feedback-comment-cleanup.test.js`.

## Grading consistency from the re-grade, 2026-11-15

The operator chose to keep the Ledger as the Test run left it rather than
restore it: about 90 submissions now have two gradings of unchanged work,
a sample of Flow 2's consistency no one would set up on purpose.
EvaluationLog keeps only pass or revise, and can't tell a student's
submissions of one lesson apart, so `reportRegradeConsistency` (69) reads
FlowInput instead: the original gradings from a copy of the Ledger's
version before the re-grade, the re-grades from the live tab, paired on
StudentFileID + ConfigID + StagingRowRef. Each side goes through
`_fiCheckResultShape_`, so an original that answered for another lesson
(before the Studio fixes) is counted as malformed where it shows, and
`cleanFrom` sets apart the originals built after a fix. Counts and unit
names only; it writes nothing. Tests: `tests/cas-ccps/regrade-consistency.test.js`.

## Feedback the cleanup took away, and copied originals, 2026-11-15

Comparing FlowInput before and after the re-grade raised two problems with
what was done that afternoon. First, 11 rows show no answer in the copy of
the earlier version. The operator remembers them going through before the
test; if they didn't, the re-grade was their first feedback and the cleanup
deleted it (3 had a newer row with 11-14 feedback, leaving up to 8 docs with
none). The function below tells the two apart by the comments on each doc. `repostMissingFeedback(doPost, skipRefs)` (37) takes
each doc's newest row. When that row is HARVESTED and has no "Feedback, "
comment from this account since it was built, it lists the row, and with
`doPost` true posts the row's result as the harvest would. Superseded rows,
skipped refs, malformed results, unharvested rows, fixtures and assignments
that keep feedback in the doc are never posted. A posted row has its
comment, so a second run posts nothing. Second, about 8 original gradings
were a newer submission's answer (the duplicate-write bug), so their pairs
compared different drafts. `regradeConsistency_` (69) now counts an original
that holds the same text as a newer row of the same doc apart, not compared.
Tests: `tests/cas-ccps/feedback-repost.test.js`,
`tests/cas-ccps/regrade-consistency.test.js`.
The operator reports a new Gemini model around the same days, which likely
affected inference; if Studio's step changed model between the originals and
the re-grade, the consistency numbers compare two models.

## Flow 2's gradings by version, 2026-11-16

Flow 2 changed several times under live use: the grader (tiers and the
passing rule, objectives, the reflection, earlier parts, guards), students'
behavior (parts, the turn-in code) and the platform (Studio's hydrogen 4.1
release on 11-13, a new Gemini model that afternoon, the restart on 11-14,
the rebuild on 11-15). `meta/FLOW2_VERSIONS_2026-11.md` lays them out.
`reportGradingByVersion` (69) reads a grading's prompt version from the
row's own PromptText, never its date, and its platform from when it was
graded. It takes the originals from a copy of the Ledger from before the
re-grade, since the re-grade overwrote them in FlowInput, and groups the
re-grade of the same rows by their prompt version. It counts copied
originals apart and writes nothing. Tests:
`tests/cas-ccps/grading-by-version.test.js`.

## What made each result: the run line and provenance, 2026-11-16

Flow 2 changed under live use: the grader, students' behavior, and Studio
and its model (a new model on 11-13 with no change of ours). Its results
didn't say which version made them, so the versions had to be rebuilt from
handoffs. Now each result records them. The operator's idea: put the
model's identification in the prompt and the output. A model knows its
name from its training, not from what runs it, so its own report is kept
as a hint (`ModelReported`). The same line carries two values the model
only copies, which are reliable. A random **run key** per FlowInput row
catches an answer in the wrong row (the duplicate write, another lesson's
answer). The **prompt version**, `f2-` plus 8 hex of the template's
SHA-256, catches a prompt Studio didn't take from the row.

- **15b:** section 5c asks for `[RUN_INFO: {"run":…,"prompt":…,"model":…}]`
  after the stamp lines and before the outcomes line, which stays last.
  The security note names it as system text; 00's `SYSTEM_TEXT_PATTERNS`
  refuses it at Submit.
- **37:** `_fiBuildPromptText_` fills `{{RUN_KEY}}` and
  `{{PROMPT_VERSION}}`. `_fiProvenance_` compares the answer's line with
  what the row's own PromptText sent. `EvaluationLog` gains CodeVersion
  (43's deploy marker), PromptVersion, PromptHash, RunCheck and
  ModelReported, and an older tab gets the headers on its next write. The
  line is stripped with the outcomes line. A failed check is recorded and
  logged, never held back, until a week of data says whether a
  `RUN_KEY_MISMATCH` should be.
- **35:** the canary's simulated answer has a run line, and the canary
  fails if it reaches the student.
- Studio needs no change: its Ask Gemini step reads each row's PromptText.
- Tests: `tests/cas-ccps/flow2-run-info.test.js`.

## The turn-in question, and the assignments loop's clarity, 2026-11-16

From a quick UI/UX audit of the loop (dashboard, doc, Submit, wait,
feedback, turn-in code, revise or next part), and the operator's direction
on the turn-in question:

- **The question (71, the operator).** On a Revise, what will change, where
  in the document, and how that will show the milestone. On a pass, how what
  was shown connects to another goal. That goal is the next part's one-line
  task when the assignment is a part (`turnInNextPartGoal_`, from 13c's
  `DASH_LESSON_INFO` in the Student Dashboard or 55b's `LESSON_PARTS`
  elsewhere), else another competency the same check measured; with
  neither, the old question stays. The screen also counts that goal's text
  as text not to copy. Flow 6 is told what a good answer does: on a pass,
  it names a real link and points to the work; on a Revise, it says what,
  where and how.
- **What the code means (71b, 03, the student guide).** The code card names
  its Canvas assignment (with the part), and says the code turns in this
  round. On a Revise, Part n+1 opens when Part n meets its goal (its task
  line), and the student can submit for feedback as many times as they
  need. On a pass of a part, the card says the next part is open. The
  feedback's "you don't have to pass first" is now "get your code for this
  round, then revise and submit as many times as you need". The `READY`
  view carries the feedback's kind for this.
- **The comment (37, audit item 1).** No `[SYSTEM: …]` or
  `[SUGGESTED_SCORE: …]` line (the result line says Passed or Revise, the
  Ledger keeps both, and the prompt says a student is never told a score),
  no machine-section headings, no section numbers. Doc-mode feedback is
  unchanged: 04 reads the score line there.
- **The card (13, audit items 3 and 5).** A Revise card's filled button is
  Open My Document, with Submit beside it outlined: the first step is
  reading the feedback. The locked-part line names the goal: "Part 2 opens
  when Part 1 meets its goal: '<its task line>', or when your teacher
  opens it."
- Tests: `turn-in-code.test.js`, `turn-in-check-flow.test.js`,
  `evaluation-next-steps.test.js`, `flow2-run-info.test.js`,
  `dashboard-plain-words.test.js`, `lesson-parts-dashboards.test.js`,
  `student-dashboard-navigation.test.js`.

## Part 2 locked after a turn-in code on Part 1; the stepper's dots, 2026-11-16

The operator saw a student earn a turn-in code on Part 1 while Part 2
stayed locked. The two rules were each built as designed, but they read as
one. A turn-in code is earned on any feedback, Revise included (71: the
question asks what the student will change). A part opens only when the
latest check of the part before it found that part's primary MET (68). So a
code on Part 1 doesn't open Part 2. There was a second likely cause: the
11-15 re-grade wrote new CompetencyEvidence for every row, and it was the
harsher one (`NOT_MET` 50 → 74). The rule reads the latest check, so a
primary that was MET can now read PARTIALLY_MET.

- **68: `explainLockedParts()`** gives, for each student's next locked part,
  one of `READY`, `PRIMARY_NOT_MET`, `PRIMARY_NOT_IN_EVIDENCE`,
  `PREVIOUS_CHECK_FAILED` or `PREVIOUS_NOT_CHECKED`. It also says whether an
  earlier check found the primary MET, whether the latest check is the
  re-grade's, and whether the student holds a turn-in code for the part
  before. It reads only, and logs row numbers and IDs, never a name or file.
  The teacher opens a part by hand from the Teacher Dashboard.
- **13: the stepper's dots are buttons.** They were a text label
  (`role="img"`), so the only way to another part was **All n parts**. An
  open part's dot now shows that part in the card: it is underlined and
  carries `aria-current`, and focus returns to it after the redraw. A locked
  part's dot is dimmed and opens **All n parts** at its line. Each dot's
  label names the part and its state. The choice is page memory.
- Tests: `lesson-parts-unlock.test.js`, `lesson-parts-dashboards.test.js`,
  `student-dashboard-navigation.test.js`.

## What runs Flow 2: StudioConfig and the daily drift probe, 2026-11-16

The two pieces of provenance Apps Script can't read from Studio
(`39b_Flow2Provenance.js`):

- **StudioConfig, the operator's record.** It has one row per Studio change
  (From, Flow, Step, Model, Settings, Note, RecordedAt), and rows are only
  added. `installStudioConfig()` seeds the 11-13 to 11-15 history without
  model names, since none were recorded at the time.
  `recordStudioChange({...})` records a change, and `confirmStudioConfig()`
  records a check that found none. The harvest (37) stamps the model in
  effect for Flow 2's Ask Gemini step on each `EvaluationLog` row
  (`ModelConfigured`). `showSetupStatus()` warns when the record is
  missing, names no model, or is over 14 days old. The readers live in 37,
  beside the harvest.
- **The daily drift probe.** The 11-13 model change came with no change of
  ours, so a record alone would have missed it. Once a day Flow 2 grades the
  first fixture's text, as a FlowInput row with StagingRowRef `PROBE`. The
  harvest leaves that row alone, and the fixture tools and reports treat it
  as a fixture without counting it as a leftover. The next run records the
  answer in `Flow2Drift`: the stamp, the outcomes, the shape (section
  headings with their numbers, the milestone label style, the machine
  lines), the length in steps of 250 characters, the run check, the
  reported model, and our code and prompt versions. It then reseeds the
  probe. A model, shape or large length change with the same code and prompt
  is `PLATFORM`, and the overnight email and `showSetupStatus()` say so for
  3 days. An unanswered probe is said at once. Changes in the stamp and
  outcomes are noted but not flagged, since the same work can grade
  differently from run to run.
- Tests: `tests/cas-ccps/flow2-provenance.test.js`; ModelConfigured in
  `tests/cas-ccps/flow2-run-info.test.js`.

## Clean-up C1 and C2: the custom Studio steps and the AutoInstaller archived, 2026-11-17

Approved by the operator on 2026-11-17, after the 10-29 dead-ends audit
found `cas-ccps/studio-steps/` was never archived, and the 11-08 handoff
listed C1–C3 as needing a decision. The repo's pattern for this is
`archive/2026-27-Q2/cas-ccps/archived/` (as with `70_WorkFileProbe.js`): out of every project,
push, test run and lint, and kept for reference.

- **C1, the custom Studio steps** → `archive/2026-27-Q2/cas-ccps/archived/studio-steps/`, with
  their manifest and clasp template under `clasp/`. They were never
  reachable: the district's GCP block keeps a custom step out of Studio's
  picker, and 37 and 41 replaced every one. Changes: the
  `cas-ccps:studio-steps` project is gone from `project-map.json`, as are
  its GCP-map surface, its sandbox push in CI, gas-lint's deployable-folder
  entry and doc-currency's surface-doc entry. Its nine tests moved to
  `archive/2026-27-Q2/tests/cas-ccps/archived/` (they pass by hand, 72);
  `competency-evidence-schema-compat.test.js` still reads
  `CommitStudentEvaluationStep.gs` from the archive. deploy-drift's two
  tests that used it as the one project with no marker now use projects
  with a marker and leave it out.
- **C2, `21_AutoInstaller.js`** → `archive/2026-27-Q2/cas-ccps/archived/`: the Apps Script
  API installer, which needs a Cloud project. `run.js` installs every
  project. It's out of the Unified Manual, along with its menu item
  ("Install Scripts Automatically") and that project's `script.projects`
  and `script.deployments` scopes. Dropping scopes asks for no new consent.
  `docs/REGISTRY_SHEET_SETUP.md` is marked archived.
- **C3** (kos-personal's inference service) is in `kos-personal/HISTORY.md`.

## A lesson's missing later parts: the catch-up, 2026-11-17

A student met Part 5 of the Buyer's Product Pitch and Part 6 never
appeared. Part 6 (the Slides part) was added to `PARTS.json` on 11-09
(#417), after the lesson went out; the nightly rollout makes a lesson's
parts only while the lesson is current or within its lead days, so no
student had a Part 6 Ledger row, and `unlockReadyParts()` skips a part with
no row without a word. (From the code; the Central Ledger confirms it.)

- `previewLessonPartsCatchUp(lessonKey)` / `applyLessonPartsCatchUp(lessonKey)`
  (58): Parts 2 and up of one lesson, seeded if missing, then enrolled with
  `deferShare` (locked, unshared) under one time budget, then
  `unlockReadyParts()`. Refuses a lesson not in parts and one students have
  whole. Part 1 is never made (an old lesson's Part 1 would stay locked).
- `explainLockedParts()` (68) reports `NO_ROW` for a student whose last open
  part has a next part with no row, naming the catch-up to run.
- Tests: `tests/cas-ccps/lesson-rollout.test.js`,
  `tests/cas-ccps/lesson-parts-unlock.test.js`.

## Competency IDs stored as dates, 2026-11-17

`explainLockedParts()`, run after the Part 6 catch-up, found locked parts
whose primary was "not in evidence" with the evidence's ID read as
"Tue Jul 01 8177": Sheets reads "8177-7" in a plain cell as July 8177. Every
competency ID ending in 1 to 12 that Flow 2 wrote to `CompetencyEvidence`
was stored as the first of that month, so every reader comparing IDs missed
it: the part unlock (a part whose primary is one of them never opened on a
MET), and the dashboards' and the SCR engine's counts for those
competencies.

- `competencyIdText_` (32), written 10-06 when the same thing happened to
  the registry and rubric imports, reads such a cell back as its ID; it
  hadn't reached the evidence readers.
- Flow 2's evidence writer (15c) formats the competency_id cells as text
  before writing.
- `repairCompetencyIdDates()` / `repairCompetencyIdDates(true)` (15c)
  rewrites the stored dates as their IDs, in text format: a dry run first,
  counts and IDs only.
- The part unlock and `explainLockedParts` (68) read IDs through
  `competencyIdText_`, so they're right before the repair too.
- Tests: `tests/cas-ccps/competency-id-dates.test.js`, and an unlock test in
  `lesson-parts-unlock.test.js`.

## The students' questions in plain words, 2026-11-17

The operator: the reflection questions read as confusing, from the wording,
not the idea. The audit (`archive/2026-27-Q2/meta/AUDIT_STUDENT_QUESTIONS_2026-11-17.md`)
measured all 2,179 questions a student can be shown: a median of 44 words
and up to 110, because each quoted the competency's whole "I can" goal, and
some quoted two and asked three things.

- `REFLECTION_FRAMES` (00) and `turnInQuestion_` (71): one short ask each,
  8 to 16 words. The goal is a separate field (`goal`, `goalLabel`; 71's
  `turnInGoals_`), shown on its own line above the question on the
  dashboard (13) and the turn-in form (71b).
- Stored and sent as one line with the goals first
  (`reflectionQuestionText_`, `turnInQuestionText_`): ReflectionLog,
  Flow 2's prompt, the reflection comment, TurnInChecks and the check flow
  (72) still see which goal an answer is about.
- Tests: `process-reflection`, `turn-in-code` and `turn-in-check-flow`.

## View feedback opens the comment, 2026-11-17

The operator: students have trouble getting to their feedback; it's closed
when the doc opens and they have to find the button. Feedback posted as a
comment (`FEEDBACK_AS_COMMENT`) isn't attached to any text, so Google Docs
keeps it behind the Comments button.

- 37 keeps the comment's ID when it posts the feedback, and the doc
  header's feedback line (63) links its words "the comment on this doc" to
  `…/edit?disco=<ID>`, the link Google's own comment emails use, which opens
  the doc with that comment open.
- The dashboard's View feedback (13) opens a tab on the click, asks
  `getMyFeedbackLink` (the student's own Ledger row only) for that link and
  goes there; with no link, a failure or pop-ups blocked it opens the doc
  as before. No sheet keeps the ID: a resubmit resets the line and the link.
- Tests: `feedback-as-comment`, `flow-input-builder`, `turn-in-code`.
- **To verify live once:** that a `?disco=` link opens an unanchored
  comment for a student (it does for anchored ones in Google's emails).

## Show me around, 2026-11-17

The operator: students don't find the feedback or the document's outline on
the left; they love them once they do, but neither is part of their normal
work. "We need to train the students or make it more obvious."

- A walkthrough on the Student Dashboard (13): the dimmed page with each
  part lit in turn and a card with Back and Next; a drawn Google Doc for
  Comments and the outline; More ▾ → Show me around any time.
- It starts by itself on a student's first visit. Whether they've seen it is
  a Script Property of short account hashes (`DASH_TOUR_SEEN`), not the
  browser (no cas-ccps page stores anything in the browser, 2026-10-22).
- Docs has no way to open its Comments or outline panel from a link or a
  script, so the outline is taught; the feedback comment is opened directly
  by View feedback (the entry before this one).
- The turn-in code (the operator, same day: the step most unlike usual
  classroom habits): where codes are on for any card (`turnInOn`, 71b),
  two more steps: earn a code by answering the question on the card, then
  copy it into the same assignment's text box in Canvas and submit, drawn.
- Tests: `student-dashboard-navigation.test.js`.
- The code box (71b) was 19 characters wide for a 22-character code, so it
  showed "CAS-8175-L01-7KQ3-M9" and a student reading it would type it
  wrong; found in the tutorial's screenshot. It is now a whole code wide,
  with smaller type on a phone.
- Slides parts (the operator, same day: "the same thing for the slides
  version"): View feedback on a form, Slides or Sheets part now opens its
  feedback page with the comment open too (`getMyFeedbackLink` reads the
  link from the snapshot doc, `formSnapshotFor_`, whose header 37 links the
  same way), and Show me around adds "A Slides part" where a card's work is
  a deck: Submit checks the deck first, says what to fix, and the feedback
  goes on the deck's feedback page.

## A Slides part's feedback on the deck, 2026-11-17

The operator asked whether Slides has its own comments; it does, and the
feedback page made a student revising the deck read feedback somewhere
else. With feedback as a comment, the harvest (37) now posts it on the deck
itself; the feedback page stays the record of what was checked, its header
line reads "Read the comment on your slides" and links there
(`feedbackCommentUrl_(…, "slides")`, 63), and View feedback follows that
link. Fallbacks: the feedback page, then its feedback zone.
`repostMissingFeedback` checks the deck and the page and posts on the
deck. Tests: `form-reader`, `feedback-repost`. To verify live once: that a
`?disco=` link opens an unanchored comment in Slides.

## One submission, one delivery, 2026-11-17

Proposed after the 11-15 re-grade (a Studio test run set every delivered
FlowInput row back to EVALUATED, and every student got a second comment);
the operator's yes 11-17. The harvest (37) already left out a re-armed
row's second answer by asking EvaluationLog whether the submission's result
was applied (`_fiAlreadyHarvested_`); that check now runs for every row.
A row answered again after its result was delivered goes back to
HARVESTED untouched: no comment, no Ledger change, no evidence, no second
EvaluationLog row. The day's count is kept (`FI_HELD_TWICE`) and the
overnight email says so ("Flow 2 answered n submission(s) again …"). A
resubmission is a new row built after the result and is delivered as
before. Test: `flow-input-builder.test.js` (fails on the old guard).

## D-P: prompt to submit the part before, 2026-11-17

`explainLockedParts` on 11-17: 124 locked parts next in line, 114 of them
because the part before was never checked (6 not met, 4 the date bug of
#475). The rule that opens a part was not what held students back, so the
operator chose a prompt to submit over changing it. On the Student
Dashboard (13), a part that is open, not submitted, can be submitted and
has its next part locked (`waitsOnSubmit`):
- its lesson card's lock line reads "🔒 Part 3 is waiting on Part 2, which
  hasn't been submitted. When it's ready, press Submit for Feedback. Part 3
  opens once its check finds Part 2 meets its goal." (green, not grey);
- Do next lists it after the cards to fix or revise, with "Submit to open
  Part 3".
The rule itself is unchanged: a part opens when the latest check of the
part before finds its primary MET, or the teacher opens it. Tests:
`lesson-parts-dashboards`, `student-dashboard-navigation`.

## UX audit items 4 and 7, 2026-11-17

The operator's yes on the two items left from the 11-16 audit:
- **Item 4 (37):** on a Passed result Flow 2's "REQUIRED REVISIONS" told a
  student who passed that they had to change something. Delivered feedback
  on a pass, in the comment and in the doc, now heads that section "TO MAKE
  IT STRONGER (optional)" (`_fiPassedRevisionsHeading_`); a Revise keeps it.
  Flow 2's stored output, and 39b's reading of it, are unchanged.
- **Item 7 (13):** the reflection step's Submit and Cancel were a green
  outline and a grey button beside the card's blue ones. They are the
  card's own buttons now, and while the questions are open their Submit is
  the card's one filled button (Open My Document goes to outlined).
- Tests: `flow-input-builder`, `turn-in-code`.

## The dead-ends audit's items 3 and 4, 2026-11-17

- **coverage-gaps sees every trigger** (item 3): it resolves a handler
  named by a constant or a handler table, so the 12 registrations it
  couldn't see are checked (61 handlers, 0 unresolved). Three nightly jobs
  no test calls are allowlisted with the reason
  (`updateAllStudentProfiles`, `buildWarmUpQueues`, `buildUpcomingLessons`).
- **`installWarmUpTriggers` moved from 23 to 24.** 23 is also in the Teacher
  Dashboard project, which has neither `runWarmUpEvaluation` nor
  `buildWarmUpQueues`: run from that editor, it set up two triggers that
  would fail every night. Found by the change above. 24 is in the Central
  Ledger only; the function and its name are unchanged.
- kos-personal's three undocumented editor functions (item 4) are in
  `kos-personal/docs/runtime-reference.md`, with a test for
  `resetMoralDebt`.

## Competency IDs as a date's text, 2026-11-18

The repair of 11-17 (`repairCompetencyIdDates`, #475) rewrote 55 date cells
in CompetencyEvidence, yet `explainLockedParts` still read three primaries
as "Tue Jul 01 8177 00:00:00 GMT-0400 …": text, not a date, so the repair
had skipped them. The source: 37 read the TeacherMatrix's competency ID
cells with `String(cell)`, and where the matrix held "8177-7" as a date
(rows from before the seeder formatted them as text, or written by another
path) that text went into FlowInput and from there into CompetencyEvidence.

- `competencyIdText_` (32) also reads that text back as the ID (only the
  first of a month at midnight, as Sheets stores these).
- 37 reads TeacherMatrix and FlowInput competency IDs through it, so new
  rows and new evidence come out right. Tests that load 37 now load 32 too.
- `repairCompetencyIdDates` also rewrites a date's text, and does FlowInput
  and every registered TeacherMatrix (columns 16–19) as well as
  CompetencyEvidence, so the readers without 32 (the Student Dashboard)
  read clean IDs too. A dry run first; one log line per tab.
- Tests: `competency-id-dates`, `flow-input-builder`.

## A reposted comment opens from View feedback, 2026-11-18

`repostMissingFeedback` posted the comment but left the doc header's
feedback line as it was, so the dashboard's View feedback (which reads its
link from that line) couldn't open a reposted comment; the student had to
find it under Comments.

- `_fiPostFeedbackComment_` (37) posts where the harvest does (the deck for
  a Slides part, else the feedback doc) and returns the comment's ID,
  whether it went on the deck, and its link. The harvest and the repost
  both use it.
- After a repost, the header line is set as the harvest sets it: Passed or
  Revise, "in the comment", linked to the new comment. A dry run and a
  comment that couldn't be posted leave the header alone.
- Tests: `feedback-repost`.

## The turn-in code in the teacher's demo, 2026-11-18

"View as a student" showed no turn-in card (found making the tutorial), so a
teacher couldn't try the steps the students are taught.

- `_dashDemoTurnIns_` (13) turns codes on for every demo card, as where a
  teacher turns them on, and gives each card whose feedback shows the card
  the real page would (71b's rule): the goals and the question come from 71's
  own `turnInGoals_` / `turnInQuestion_`. The first passed card already has
  its code, so both halves show.
- Send answer goes to the page's `submitTurnInAnswer` stub: "Checking your
  answer…", then the next check for news hands back the card's sample code
  (well-formed, made by `turnInMakeCode_`). Nothing reaches the server.
- The demo's turn-in card has no Open Canvas button: demo cards link
  nowhere real (the header's Canvas button stays).
- Tests: `student-dashboard-demo`.

## The three nightly jobs tested, 2026-11-18

coverage-gaps found three Module 2 jobs no test called (the dead-ends
audit, 2026-11-17): `updateAllStudentProfiles` (23, 3:00am),
`buildWarmUpQueues` (24, 3:30am) and `buildUpcomingLessons` (51). Their
only cheap test, the Module 2 off early return, would have passed the check
without testing the job, so they were allowlisted until real tests were
written.

- `tests/cas-ccps/nightly-jobs.test.js` loads the whole Central Ledger
  project (from `project-map.json`), makes the warm-up tabs with
  `createWarmUpTabs_`, seeds a Ledger, schedule, lesson, registry, alignment
  log and earlier warm-ups, and runs each job whole.
- 24: one PENDING row per enrolled student for tomorrow's lesson (not an
  archived student, another teacher's, or a period that doesn't meet), the
  latest scored answer in the snapshot for the lead-in, no second row for a
  student already queued, the lesson marked QUEUED, the stage stamp; a
  second run adds nothing; a quiet night still stamped; Module 2 off builds
  nothing.
- 23: one profile per active student, updated in its own row or appended,
  with the class's competencies (this teacher's only), the scored warm-ups,
  extra credit and the engagement average; the stage stamp; a second run
  appends no one; refused for anyone but the script's owner.
- 51: the trigger's entry point writes the plan (not a preview) and leaves
  a slot that has a lesson alone.
- The sandbox's fake sheet gained `getMaxRows()` (1000 rows, like a new
  sheet), which `createWarmUpTabs_` uses.
- The three allowlist entries are removed; coverage-gaps is clean.

## A deck's image alt text in the snapshot, 2026-11-19

Flow 2 grades a Slides part from the snapshot doc's text, which counted the
deck's images but said nothing about them. A probe on 11-18 asked whether
Studio could show Flow 2 the pictures: a scratch flow and a test deck whose
answers were only in its pictures (words drawn in an image, shapes with no
words, a chart pasted as a picture). Ask Gemini, with the deck as its Drive
source, answered that it could not see the images; a deck link inside the
prompt was dropped ("Workspace sources is turned off"); the control, with
no deck, said the same. So Studio's Gemini reads a deck's text, not its
pictures.

Built instead, at the operator's word (informational, not mandatory):

- The reader (77) reads each image's alt text, its title and description
  as the student set them (`PageElement.getTitle()` / `getDescription()`),
  into `imageAlts`.
- The snapshot lists them under each slide with images, "(none)" for an
  image without one, and counts them in the totals line; its note says the
  alt text is the student's own description, for context, not checked, and
  that an image without one is not a fault.
- No `slideChecks` key reads it; Submit never stops for it. It is student
  text: quoted and made safe like the rest, and system text in it is
  refused at Submit.
- The sandbox's fake SlidesApp gives every element `getTitle()` and
  `getDescription()`, and `altImages` in a deck spec.
- Tests: `slides-reader`.

## Every Studio flow, one row per run, 2026-11-19

The operator found that Studio binds a flow's chips as a "Full list" by
default: when the starter hands a run several changed rows, Ask Gemini gets
all their prompts and gives one answer, written back for all of them. The
11-18 vision probe showed it (one answer, "3 rows updated"). In Flow 2 the
duplicate-write guard (`Flow2Duplicates`, 11-15) held such copies back; in
the warm-up flows and Flow 6 the return came back under a key like
"WUQ-a, WUQ-b", matched no row, and was retried as an unknown key until it
failed, so those warm-ups and turn-in answers were silently never answered.

The fix is in Studio: a Repeat for each after each flow's starter, the
per-row steps inside it, every chip the looped row's own value. The code
side:

- `flowKeyList_` (00) tells a key cell holding several rows' keys (comma,
  space, newline or bracketed list) from one key; `flowFullListNote_` is
  the note.
- The warm-up harvest (41) marks such a return NEEDS_ATTENTION with the
  `FULL_LIST` note and applies nothing; no return carries each job's own
  QueueID, so `wfbRetryStaleInputs_` sends each job again. The turn-in
  harvest (72) marks it SET_ASIDE; the answers stay PENDING_CHECK and are
  sent again. Both count it (`fullList`).
- The overnight email (34c) names the flows that did it in the last 24
  hours, with the fix.
- The `FlowBuildSpec` tab has a "one row per run" row for Flows 2, 3, 4
  and 6, naming the steps that go inside the loop; the setup guide and
  `TURN_IN_CHECK_FLOW.md` say the same.
- Tests: `flow-full-list`.

## Not on Canvas: the nightly check, 2026-11-19

The operator: lessons were opening for students before their Canvas
assignment was posted, so a student had no place to turn the work in. A
Canvas API token, a test student account and API approval are not
available (the operator, 11-19), so the check reads the gradebook exports
the rollout already reads.

- 58's step 4 (nightly, not each catch-up) groups the exports by course
  (the file's name, else its students' sections; the newest per course) and
  looks for each open or opening lesson among the export's assignment
  columns ("<title> (<id>)", `canvasExportAssignmentTitles_`, 00).
- A column holding at least 60% of the lesson name's words is the lesson's
  (`canvasAssignmentFor_`, 00): a teacher's shortened or prefixed title
  counts; 2 of 5 words does not.
- A lesson with none: a PROBLEM row "not on Canvas: …" in the course's mode,
  and a "Not on Canvas:" line (five at most, then "n more") in the CAS
  signal and the overnight email; not counted as a rollout problem, and the
  lesson still opens. A course with no export says it couldn't tell.
- Found: a `CANVAS` row, so a later run's find clears an earlier warning.
- Not yet confirmed: whether an unpublished Canvas assignment shows in an
  export. If it does, a posted-but-unpublished assignment passes the check.
- Tests: `lesson-rollout` (the warning and its clearing, a course with no
  export, the matcher, the export's course); its fixture's exports now carry
  each course's assignment columns.

## The week's Canvas cartridge, with due dates, 2026-11-19

With no Canvas API, CAS can't post an assignment itself; the operator asked
for cartridges beside the nightly check. The lesson dates live only in the
LessonSchedule tab, so the weekly cartridge is assembled in Apps Script.

- `79_CanvasWeeklyCartridge.js` (Central Ledger): one cartridge per course
  in the teacher folder with each lesson starting in the next 7 days, not
  held and not already in the course's newest gradebook export (a re-import
  duplicates, seen 10-12); `previewWeeklyCanvasCartridge()`,
  `buildWeeklyCanvasCartridge()`, `installWeeklyCanvasCartridge()` (Fridays
  about 2 p.m.).
- The assignment text is generated, not rewritten: `build-canvas-cartridge.js`
  also writes `79b_CanvasCartridgeData.js` (every lesson's assignment.xml,
  Website URL and turn-in versions, with the full cartridges' identifiers);
  `--check` and a test hold it to the builder.
- Due dates: Canvas's Common Cartridge importer applies an
  `<extensions><assignment>` block (Canvas's namespace) inside a standard
  assignment.xml: `due_at` (UTC), `workflow_state`, `points_possible`,
  `submission_types` (read from Canvas's source, 2026-11-19). The due date
  is 11:59 p.m. on the school day before the course's next lesson starts.
- Not yet tried in Canvas: the first import goes into a sandbox course.
- The sandbox gained `Utilities.zip()` and `Folder.createFile(blob)`.
- Tests: `canvas-weekly-cartridge`.

## My Context readable, and due dates, 2026-11-19

The operator: "tighten up the due dates and the readability of the my
context section." My Context showed the weekly Student Context doc as 29
wrote it: COMPLETE and PENDING_TEACHER_REVIEW, a time on every line, a
lesson's parts as separate lines, all-capitals names, and "Week of" the day
the job ran. CAS had no due dates at all.

- One layout (00's `contextWeekLines_`, `contextWeekLabel_`): the week's
  days ("Week of Nov 12 – 19, 2026"), "Your assignments" in the cards' words
  (`resolveStudentPill_`, moved from 13 to 00) with the day checked, names
  as the cards show them (`lessonNameReadable_`, `LESSON_NAME_CASE`, the word
  list 13's page now reads from 00), a lesson's parts nested under it,
  "Your warm-ups", "What you said when you submitted". 29 writes it as a
  bulleted list (parts at nesting level 1); 13's and 07's week readers carry
  the level (still the same code), and both pages draw the nesting. Weeks
  written before keep their layout.
- Due dates: `lessonDueDay_` (00) is the rule the weekly cartridge already
  used (moved from 79), over `lessonScheduleRows_` (00, now also 55's
  reader). Each card: "Due Fri, Nov 20", "Due today", "Was due …", nothing
  once done or turned in. My Context opens with Coming up, the soonest
  first, each linked to its card.
- The demo shows all of it from a made-up schedule, counting weekdays, so it
  still opens nothing.
- 00 calls no Session (a project that loads it has no scope for it), so the
  reader takes the time zone from its caller.
- Tests: `due-dates`, `student-dashboard-demo`, `student-context-aggregator`.

## reportDeployVersion checks the permissions, 2026-11-19

A student's Slides Submit said "The system can't open your slides right
now" (`SLIDES_UNREADABLE`). The Student Dashboard's manifest had listed
`presentations` since 11-14, but the deploying account had never granted
it, and running `reportDeployVersion` in the editor brought no prompt, so
the documented step ("run it once and approve") looked done. A temporary
function calling the reader from the editor got "You do not have
permission to call SlidesApp.openById"; removing the project's access at
myaccount.google.com/connections and running it again brought the full
prompt and fixed it.

Now `_reportDeployVersion_` (00) first tries each scope the project's
manifest lists (`DEPLOY_PROJECT_SCOPES`, a test holds it equal to the
manifests) with a call that fails "You do not have permission to call …"
only when that scope isn't granted: an open of an ID that doesn't exist,
`MailApp.getRemainingDailyQuota()`, `ScriptApp.getProjectTriggers()`. It
logs "Permissions OK" or what is missing; after reporting the version it
throws naming the missing ones and the fix, so the editor run goes red
and the 6-hour trigger's failure email says so. The services are found
by name (`globalThis`) because 00 is in every project and gas-lint lets a
file name only the services its project's manifest lists. Not probed:
`userinfo.email` (Session gives "" instead of failing),
`script.external_request` (the report itself uses it), `gmail.modify`.
kos-personal and leader-hub have their own reportDeployVersion and are
unchanged.

## Quiet hours check every 5 minutes, 2026-11-19

`reportEvaluationHealth()` on 11-19 projected the Ledger cycle at 6.5 h a
day, 109% of the 6 h trigger quota every trigger under the account shares,
and one cycle had run out of time. The operator slowed the warm-up jobs and
the watchdog and set the backstop to 30 on the `_CONFIG` tab
(`LEDGER_CYCLE_EVERY`, `LEDGER_CYCLE_BACKSTOP`): 95%. The rest was the idle
cycle itself, about 12.5 s a minute (7 of it the checks), every minute of
the day; a day off with no student still projected 83%.

Approved by the operator that day: in quiet hours (10 p.m.–6 a.m., weekends,
days off) a full cycle runs every `LEDGER_CYCLE_QUIET_EVERY` minutes
(default 5; `1` is the old every minute). A full quiet cycle leaves
`LEDGER_CYCLE_QUIET_NEXT` (when the next is due, the reason, the day, the
window); a cycle before then, on the same day and at night still inside the
window, returns before reading anything else. So the first minute of school
hours and the first minute of a new day are full cycles, and a submission
at night waits up to 5 minutes more. School hours are unchanged. The
projection counts full cycles: the 11-19 shape (5.6 s own, 7 s checks)
comes to about 4.4 h on a school day and 1.3 h on a day off. The minutes
that return at once aren't timed.

## A lesson's marks name the part that showed them, 2026-11-19

A student's card on Part 6 of a lesson (the first Slides part) said
"Shown" for its learning targets before Part 6 had been checked, beside a
"can't open your slides" message: the marks are the lesson's best across
its parts (#459's caption says so), but the card read as if Part 6 had
been checked. `_dashBestOutcomes_` (13) now keeps, with each competency's
best outcome, the parts that reached it, and the card's mark on a lesson
in parts reads "Shown in Part 2", "Partly shown in Parts 1 and 3".
"Not shown yet" names no part (it is the best across every part), and a
lesson not in parts is unchanged. The Student Dashboard, its demo and the
teacher's "View as a student" all go through the same functions.

## RUN_KEY_MISMATCH held back, 2026-11-19

D19's second safeguard, decided by the operator on 11-19 (the plan had
waited for a week of `RunCheck` data, about 11-23): an answer whose
`[RUN_INFO]` run key isn't the one its FlowInput row sent is another row's
answer (a duplicate write, another lesson's), so the harvest (37) sets it
aside like a malformed result: re-armed once with the same prompt and run
key, then `ERROR_MALFORMED_OUTPUT` with its `RunCheck` recorded. Nothing
reaches the student. `PROMPT_MISMATCH`, `NO_RUN_INFO` and
`RUN_INFO_NOT_JSON` are still recorded and delivered.

## The reflection fixture, 2026-11-19

D19's third safeguard, the operator's go on 11-19. The 11-15 re-grade
graded the same doc twice, with and without its reflection, and two of
three such pairs came out differently. `installFlow2ReflectionFixture(pairs)`
(39) writes pairs of FlowInput rows, in one write, identical but for the
reflection: a made-up campaign pitch that leaves out its success metric
(milestone 3), and in one row of each pair a reflection answer that claims
one. Flow 2's prompt says a reflection never stands in for work that isn't
there, so each pair should get the same outcomes and milestone 3 should
never be MET. `checkFlow2ReflectionFixture()` compares them: which pairs
differ, and how often milestone 3 was MET with the reflection and without.
More often with it means the reflection is standing in for missing work;
differences without that mean the grader varies run to run on the same
text. `removeFlow2Fixture()` clears the rows (StagingRowRef `FIXTURE-101`
on, ConfigIDs `VDOE-FIXTURE-R<pair>W/N`). Each pair spends two Studio runs.

The run-key hold-back in the same change set made `runFlow2Canary()`'s
canned answer (run key "canary") a mismatch; the canary now echoes its
row's run key and prompt version.

## A card's marks fold under "What this lesson checks", 2026-11-19

The operator wanted the learning targets (the lesson's measured "I can"
lines and their marks) on each card without cluttering it. They now sit in
a `<details>` under their caption ("What this lesson checks", "… across its
parts so far" on a lesson in parts, "Checking these now" while a check
runs), closed until the student opens it; an opened one stays open for the
page (`_marksOpen`, by card). No totals or counts in the caption (D17).

## The agenda: one slide a day in a deck a year, 2026-11-19

The operator: the agenda should be read from a single slide (itinerary,
learning targets, announcements, bell schedule), with no new file in Drive
each day, and a living document to shape future pacing guides. 67 made a
deck per course per day, a slide per itinerary block.

Now each course has one deck per school year ("Agenda — 8175 — 2026–27"),
and each day is one slide in it, newest first; `AgendaDecks` gains
`slide_id`, and a remade day replaces its slide in place. The slide is laid
out as data (`agendaSlideSpec_`): the lesson, day and schedule in a green
header; Today's plan (mode, title and minutes per meeting period); the bell
schedule with the course's blocks marked (`BELL_SCHEDULE.times`, 00, from
the school's bell schedule page); Announcements (what's due, by 00's
`lessonDueDay_`, then the new `AgendaAnnouncements` tab); and the learning
targets. Sizes are chosen to fit each box, and text that still doesn't is
cut with "…". `_agDraw_` draws it with rectangles and text boxes, autofit
off. The speaker notes carry each block's detail and a YOUR NOTES section
the teacher writes in, kept across remakes: the record for pacing.
`tools/cas-ccps/render-agenda-slide.js` draws the same spec as a PNG in
Chromium and reports any box whose text would spill; it was used to set the
layout. Decks made before, one a day, are left where they are.

## The lesson doc, audited, 2026-11-19

The operator asked for an audit of the teacher's lesson doc (66) against
what a teacher needs to support students. `archive/2026-27-Q2/meta/AUDIT_LESSON_DOC_2026-11-19.md`
has the twelve findings. Built: the due date and links to the Teacher
Dashboard and the agenda deck; **Parts** for a lesson in parts (each part's
task, work type, Submit's checks in words, what opens it, what else it
needs to show); **What the feedback checks** (the definition of done's
lists, the teacher's own grading notes, which reached only Flow 2 before,
and the passing rule in plain words); Class status's Not started and To
revise columns and **Not shown yet** (each goal's count of checked files
that haven't shown it, by their best check, most first; counts only); "The
goals" for "Today's goals". A doc made before gets the two new sections on
its next refresh, before Class status. Not built: supports and extensions
(the lesson files hold none; curriculum to write), one place for daily
notes (the agenda's speaker notes or the doc's), the rubric-tab gap behind a
bare competency ID in Look-fors.

Later the same day the operator asked for both courses on the same slide.
The deck is now one per school year for the teacher ("Agenda — 2026–27";
`AgendaDecks` rows say `all`), and a day's slide holds every course that
meets: with two, a column each (its lesson and day, its plan with each
period's minutes, its first two learning targets) under a date-and-schedule
header, with the bell schedule (each course's periods marked) and the
announcements on the right (`_agSpecMany_`). A day with one course keeps the
one-course layout. Either course's Today's agenda makes the same slide, and
the nightly rollout makes each day once. A course whose periods don't meet
that day (an odd-day period on an even date) isn't on it. The renderer
fixed its line height to follow each paragraph's own size, and the fitting
estimate now weighs capitals, lower case and spaces separately.

## Submit's reads, checked from the editor, 2026-11-19

After the day's Slides failure (a permission never granted, found by a
student pressing Submit) the operator asked to move to the form and sheet
Submit, and chose a check first. `checkWorkFileReads()` (13, the Student
Dashboard's editor) goes through every student form, deck and sheet that is
shared and not archived and does what Submit does before feedback: the
`FormSnapshots` lookup and the type's reader (75/77/78). It logs counts by
type and groups failures as a missing permission, a file gone or not
shared, no feedback page, or other, each with its fix and the ConfigIDs. It
writes nothing (no SubmitFailures row) and stops at a 4.5-minute budget,
saying how many it didn't reach. Meant for after each push and before a
lesson with a form, deck or sheet part opens.

## The first Sheets part: The Back Room, Part 2, 2026-11-19

The operator's go to move forward with The Back Room's Part 2, approved as
the first Sheets part on 11-09 and waiting for its lesson to be scheduled
(8177 lesson 23 of 31). In `PARTS.json` its `workFile` and `workType` are
`sheet`, with `sheetChecks` `{"requiredTabs": ["Inventory"], "tab":
"Inventory", "minFilledRows": 5, "formulasRequired": 4, "formulasIn": "D"}`.
Its task in `prompts/the-back-room.md` no longer offers "this doc or Google
Sheets": the student opens the sheet from the dashboard and, on the
Inventory tab, writes a header and a row per item (A item, B ordered, C
missing or unusable, D usable as a formula such as `=B2-C2`, E why). The
primary criterion says the same. 55b, 13c, the demo (its sheet lesson is now
this one), the 8177 cartridge and 79b, and `meta/LESSON_PARTS_2026-10.md`
were rebuilt. The template (a blank sheet, one tab named Inventory) and
`WORK_TEMPLATE_8177_THE_BACK_ROOM_P2` are the operator's, before the
lesson's rollout.

At the operator's word the agent then made the template ("The Back Room —
your sheet", one tab named Inventory) and saved its ID as a `_CONFIG` row,
`WORK_TEMPLATE_8177_THE_BACK_ROOM_P2`, beside the Product Pitch Part 6
deck's. Reading it showed that `_resolveConfigValues_` took template keys
from Script Properties only: a `_CONFIG` row was ignored. It now reads any
`WORK_TEMPLATE_…` row of the tab too (the property still wins), and
intake's NO_WORK_TEMPLATE message says either works.

## Flow 3's set-asides, sorted, 2026-11-20

Flow 3 warm-ups were set aside 13–15% of the time (33 of 224 the week of
11-09, 24 of 186 the week of 11-16), each student getting the lesson's own
question instead. The operator asked for the set-asides to be read and
sorted. Of the 56 in the return tab (11-08 to 11-19) refused as "asks no
question", all baseline warm-ups: 39 were good warm-ups ending in a
direction ("Think about a time … and describe what helped you …") rather
than a question mark, and 17 were Gemini summarizing its instructions
("The provided document outlines …"), several naming the student. The
shape check (41) now takes a last sentence that starts with a direction
verb and asks for an answer as the question (`wfbEndsInDirection_`), and
refuses a summary by its wording (`WFB_WARMUP_SUMMARY_MARKERS`) whether or
not it has a "?". Replayed over the tab's 466 Flow 3 returns: the 39 pass,
the 17 are refused as summaries, and none of the 399 delivered changes.
Counts only; no warm-up text was kept.

## The zero-shot test and the lesson report, 2026-11-20

The operator asked to look at turn-in stage 5 and the zero-shot target,
both on hold waiting for data. Turn-in codes so far (11-10 to 11-19) cover
three lessons, none run twice, so stage 5's code patterns couldn't fire
yet; but its "too easy" pattern reads Flow 2's checks and the reflections,
which go back to October. And the zero-shot test, which the plan only named
("Phase 0's zero-shot test", defined nowhere in the repo or the archive),
didn't need stage 5 first: the reflection fixture (#498) already sends
made-up work through Flow 2. Built in that order at the operator's word:

- **The zero-shot test** (39c, 39d): for each of the 67 lessons, the answer
  a chatbot gives from the student-facing prompt alone, written in the
  session without the rubric, kept as text files and built into 39c; sent
  through Flow 2 as fixture rows a batch at a time, graded on the whole
  lesson's goals, with fixture competency IDs so no evidence is real;
  recorded per lesson in `ZeroShotResults`.
- **The lesson report** (69c): one row per lesson, counts only, the three
  patterns per section, flagged in two sections of five or more students,
  the zero-shot result beside each lesson.

The first estimate of 55 Studio runs was wrong: 67 lessons as wholes (172
counting parts singly); the test grades whole lessons.

## The competencies no lesson measures (Q26), 2026-11-20

On hold since 11-14: 13 competencies (student organization / DECA, 31-33;
work-based learning, 35-38; 8177 has no 32 in this set) that no lesson
names showed on the Competencies tab as "Not rated yet" with no evidence,
read by students as falling behind, and the teacher had no way to rate
them (a rating needed a suggestion, which needs evidence). The operator
chose the proposal: a label and a way to rate them.

- **00:** `COMPETENCIES_OUTSIDE_LESSONS` (id → "DECA" or "WBL"), its
  labels and notes; a test holds it equal to the competencies no lesson
  names (13c).
- **Student Dashboard (13):** each such item carries `outside`; unrated,
  its chip reads "Through DECA" or "Through work-based learning" and a
  line inside says where it is shown and that the teacher rates it; no
  "No evidence yet". Rated, it shows the rating like any other.
- **Teacher Dashboard (07):** the student's page has a "DECA and
  work-based learning" section, each with a 1-5 select and Save
  (`teacherRateOutsideCompetency`): a student on the teacher's roster, in
  that course; the SCRSuggestions row created or set OVERRIDDEN (frozen
  from the weekly run) and a SCRDecisionLog row each time (snapshot
  `OUTSIDE_LESSONS: DECA|WBL`), so a re-rating's newest row counts.

## One health run: the 6 a.m. alert folded into the overnight check, 2026-11-20

The structural audit (meta/AUDIT_STRUCTURE_2026-11-20.md, 3.6) found two
morning health emails. The operator gives both to the RTP harness and asked
that they report the same things before either went, then to roll them into
one run. Compared line by line: the 5 a.m. overnight check (34c) covered the
night's runs and warm-ups; the 6 a.m. alert (10's `autoHealthAlert`) alone
covered stuck STAGING_PIPELINE rows, stuck rubric extractions and each
FERPA check, and it also ran the nightly retention archiving. Its lines
carried student file IDs and a teacher's email and course, which the
counts-only signal the RTP reads must not.

- **34c:** `_onAdminChecks_` reports those checks as counts with what to do
  (no file IDs, teachers or courses), with Module 2 off too;
  `overnightArchiveDaily_` runs the five archiving jobs once a day at or
  after 5 a.m., one failing not stopping the rest, the day's result in
  `CAS_OVERNIGHT_ARCHIVED`: a failure is a LAST NIGHT line and the all-clear
  says it ran.
- **34b:** calls the archiving before the checks; FERPA is named under LAST
  NIGHT, no longer counted again under ADMIN.
- **10:** `autoHealthAlert` is a stub that removes its own trigger
  (`removeAutoHealthTrigger`); `setupAutoHealthTrigger` is gone, and 35's
  setup status no longer expects the trigger. `runSystemHealthCheck` is
  unchanged.

## Audit step 1: the cycle's installers, CI once, gas-lint fast, 2026-11-20

From meta/AUDIT_STRUCTURE_2026-11-20.md, section 1:

- **1.1** `installFlowInputTriggers` (37), `installWarmUpFlowTriggers` (41)
  and `installQueueWatchdogTrigger` (34) go through 64's `lcInstallJob_`
  (which now also returns `changed`): into the Ledger cycle when it is
  installed, their own trigger only when it isn't. Before, a re-run made
  the job its own every-minute trigger, which the cycle then left to it.
- **1.2** CI: `gas-lint.yml` and `run-js-windows.yml` run on push to `main`
  only (a PR's commits run once, under `pull_request`); the suite runs once
  with `NODE_V8_COVERAGE` and coverage-gaps reads that run
  (`--coverage-dir`) instead of running the suite again.
- **1.3** gas-lint caches each file's top-level declarations (by path,
  size and modification time): 58 s to about 8 s; the sandbox-scope test
  47 s to 2 s.

## Audit step 2, first half: retired code out, 2026-11-20

From meta/AUDIT_STRUCTURE_2026-11-20.md, section 2:

- **2.1** 04 keeps its three helpers other files call (`scanCompliance_`,
  `extractSuggestedScore_`, `_lockDocAfterSubmission_`); `findLedgerRow_`,
  `_ensureTurnInReviewColumns_` and `extractFileId_`, with no callers in the
  Central Ledger, are deleted. 04 stays a file: 21 tests and 13 source files
  name it.
- **2.2** `09_StudentRevisionGuidance_M1Base.js` is deleted (03 holds the
  live `processCompletedEvaluation_`); the student template is now 00, 01
  and 17, and 16's setup text says so. The next push removes it from the
  template project (clasp push mirrors the folder).
- **2.5** The two 16 addenda are folded into `16_UnifiedManualSetup.js`
  (their four functions, unchanged) and deleted.
- **2.6, in part** `LS_HOLD` (55), `_retryMsgs` (13) and `formatDateShort_`
  (29) are deleted. `SHEET_CHECK_KEYS` and `RQ05` stay: a test holds the
  first equal to the builder's list, and gas-lint's flow map pairs the
  second. The column constants wait for the schema registry (3.1).
- **2.7** `tests/cas-ccps/archived/` (10 files no test glob reached) is filed
  in `archive/2026-27-Q2/`.

Flow 5's residue (2.3) and 15's stale prompt (2.4) are the next PR.

## Audit step 2, second half: Flow 5's residue and file 15, 2026-11-20

From meta/AUDIT_STRUCTURE_2026-11-20.md, 2.3 and 2.4:

- **2.3** Flow 5 (merged into Flow 3 on 11-01) is gone from the code: its
  prompt (40, and the generator's extraction of it), the input headers,
  the harvest's apply step (a stray Flow 5 return now fails as an unknown
  flow and leaves the queue row alone), its prompt variables, the preflight's
  Flow5Input check, the fixtures' clean-up of it, the build spec's retired
  row, and the `[3, 4, 5]` loops in 34c, 41 and 69b. 69b no longer counts
  old Flow5Input rows as Studio runs (none fall in its 14-day window now).
  57 keeps the tab's retention row until the tab is empty. The snapshot field
  `flow5_prior_response` keeps its name: Flow 3's lead-in reads it, and
  queued rows carry it.
- **2.4** Flow 1's prompt and steps moved from `15_StudioFlowPrompts.js`
  (never deployed) to `docs/RUBRIC_EXTRACTION_FLOW.md`, which the generator
  reads below its `---` line, as it reads Flow 6's. 15 is archived
  (`archive/2026-27-Q2/cas-ccps/scripts/`); its Flow 2 copy was stale (15b
  is live). The docs that sent readers to 15 now point to the .md or 15b.

After the next push, run `syncFlowPromptsToSheet()` once: the FlowPrompts
tab is rewritten without its FLOW_5 row.

## Audit step 3 begins: the Ledger's columns in one place, 2026-11-21

From meta/AUDIT_STRUCTURE_2026-11-20.md, 3.1, the first tab:

- 03, 23, 24 and 33 each kept their own copy of the Ledger's column
  numbers (`L_*`, `LD_*`, `LD24_*`, `LD33_*`). All agreed with 00's
  `LEDGER`; they now read `LEDGER` (the `TERM` copies are
  `LEDGER.ACADEMIC_YEAR`).
- The header row is `LEDGER_HEADERS` in 00, beside `LEDGER`. 38's schema
  guard checks against it (its own copy, `LEDGER_CANONICAL_HEADERS`, is
  gone, and its 19 is `LEDGER_BASE_WIDTH`), 16's setup writes it, and
  `LEDGER_LATER_HEADERS`, 07's turn-in headers and `LEDGER_COL_COUNT` come
  from it. A new Ledger made by setup now gets all 27 header cells at once,
  rather than 23 and the last four on first use.
- `tests/cas-ccps/tab-columns.test.js` (then `ledger-columns.test.js`) holds `LEDGER` and `LEDGER_HEADERS`
  in step and fails if a script declares its own copy again.

WarmUpQueue (five maps, no canonical one) is next.

## WarmUpQueue's columns in one place, 2026-11-21

From meta/AUDIT_STRUCTURE_2026-11-20.md, 3.1, the second tab:

- Five files kept their own copy of WarmUpQueue's column numbers: 13
  (`DASH_WQ_*`), 23 (`WQ23_*`), 24 (`WQ24_*`), 25 (`WQ25_*`) and 34
  (`WD_WARMUP_QUEUE_COLUMNS`), plus 41's `WFB_PROFILE_SNAP` and 00's
  `WQ_TIMING`. All agreed. They now read one map, `WQ` in 00, beside
  `WQ_HEADERS` (all 24 headers) and `WQ_BASE_WIDTH` (21, what 24 writes).
- 23's and 28's tab creation, 34's archive_status header, 35's preflight
  width and 00's timing headers come from `WQ_HEADERS`.
- gas-lint's column-map registry lists the one map; the test
  (`tab-columns.test.js`, renamed from `ledger-columns.test.js`) holds `WQ`
  and `WQ_HEADERS` in step and fails on a new copy.

No column moved; every number is the one the code read before.

## TeacherMatrix, RubricQueue and ReviewQueue: their columns in one place, 2026-11-21

From meta/AUDIT_STRUCTURE_2026-11-20.md, 3.1, three more tabs:

- **TeacherMatrix:** 08's `TM08`, 33's `TM_*` (14 of its 15 never read) and
  37's `FI_TM_COLUMNS_` now read `TM` in 00, beside `TM_HEADERS` (21, with
  53's StudentObjectives) and `TM_BASE_WIDTH` (15, what setup wrote). Six
  hand-typed header lists (16, 35, 39, 42, 53's `AS_TAB_HEADERS`) and 00's
  own reflection read (`at(20)` and the like) use them. 37 keeps
  `FI_TM_READS_`, the columns it reads, which 42's build spec marks.
- **RubricQueue:** 05's `RQ05` (the map that once drifted) and 34's
  `WD_RUBRIC_QUEUE_COLUMNS` (also 69b's) are `RBQ` in 00, beside
  `RBQ_HEADERS`, which 16's two tab creators, 35's preflight width and 42's
  spec use.
- **ReviewQueue:** 03's `RQ_*`, 10's `CSP_RQ_STATUS`, 13's `r[2]`/`r[5]` and
  50's text column are `RVQ` in 00, beside `RVQ_HEADERS`.
- A new TeacherMatrix made by setup gets all 21 headers. gas-lint's
  column-map registry lists one map per tab, and `tab-columns.test.js` holds
  each map to its header row and fails on a new copy.

No column moved. LessonContext, whose header lists disagree (14 columns in
28, 18 in 22), is next.

## LessonContext: its columns in one place, and the drifted header list, 2026-11-21

From meta/AUDIT_STRUCTURE_2026-11-20.md, 3.1, the last of the five tabs it
named:

- 22's `LC_*`, 24's `LC24_*` and 25's `LC25_*` (which used shorter names for
  four columns) now read `LCTX` in 00, beside `LCTX_HEADERS` (18). 26, 27
  and 51, which read 22's constants, do too. 64's `LC_` constants are the
  Ledger cycle's, not columns, and are untouched.
- The drift the audit found: 28's setup created the tab with 14 headers and
  22's with 18, whichever ran first. Both write `LCTX_HEADERS` now. On a tab
  28 made, 27's frame columns already fill themselves in; warm_up_generated's
  header stayed blank, and 28's `_addWarmUpGeneratedColumn_` would have put
  it past the last column (column 19 on a tab with the frame columns). It
  now heads column 15, the one 24 and 25 write, and only when that cell is
  empty.
- gas-lint's column-map registry lists `LCTX`; `tab-columns.test.js` holds
  it to its header row, fails on a new copy, and covers 28's fix.

No column moved. The audit's 3.1 is done for the tabs it listed; PacingGuide
(16 columns in 28 and 23, 20 in 31) is the other drifted header list it
named.

## PacingGuide: its columns in 00, and the 16-header setups, 2026-11-21

From meta/AUDIT_STRUCTURE_2026-11-20.md, 3.1's other drifted header list:
PacingGuide was 20 columns in 31 and 16 in 23's and 28's tab creators. 31
held the only column map (`PG_*`) and rewrote the header row on every
import, so nothing broke. The map is now `PG` in 00 beside `PG_HEADERS`
(`PG_COL_COUNT` is `PG_HEADERS.length`); 23 and 28 create the tab with all
20. gas-lint's registry and `tab-columns.test.js` cover it. No column moved.

## One ensureTab_ instead of seven, 2026-11-21

From meta/AUDIT_STRUCTURE_2026-11-20.md, 3.2: 22's `_createTabIfMissing_`,
23's `_createTabIfAbsent_`, 28's `_createTabIfMissing28_`, 29's and 30's
`_createTabIfMissingS29_`/`S30_`, 37's `_fiEnsureTab_` and 60's
`_fmsEnsureTab_` were the same few lines. They are now `ensureTab_(ss, name,
headers, { textColumns })` in 00 (37 keeps `_fiEnsureTab_` as a one-line
call for its configurable tab name). Two behaviours join up:

- Every new tab gets the bold, grey, frozen header row the Module 2 helpers
  gave theirs (37's and 60's tabs used a plain row).
- An existing tab whose headers are a prefix of the list gets the missing
  trailing ones, as 37's and 60's did; one whose headers differ is left
  alone. So a LessonContext made by 28's old 14-header setup gets its other
  four headers the next time either setup runs.

Tested in `tab-columns.test.js`, which also fails if a file defines its own
create-the-tab helper again.

## Tab names in one list, TABS, 2026-11-21

From meta/AUDIT_STRUCTURE_2026-11-20.md, 3.3:

- `getConfig_()`'s `tabs` list is now `TABS`, a top-level constant in 00;
  `cfg.tabs` is a copy of it, so code without a cfg reads `TABS` directly.
- The 97 `cfg.tabs.x || "Literal"` fallbacks (the audit counted 70; the
  `(cfg.tabs && cfg.tabs.x) || ...` form adds the rest) are `TABS.x`. Every
  literal matched its listed name, so nothing reads a different tab.
- Tab names declared in two files: StudentAssignments (54, 36, and literals
  in 00, 07, 13, 66, 68, 71), NoSchoolDays (00, 51, 66), LessonSchedule (07,
  55), RolloutLog (07, 58), Flow2Duplicates (07, 37), plus FlowInput (37),
  WarmUpFlowReturn (41) and _CONFIG (00), are all in `TABS`; a
  `getSheetByName("Name")` for a listed tab reads `TABS` too.
- Kept on purpose: a tab only one file makes and reads (FlowPrompts in 40,
  TurnInCheckReturn in 72 and the like) keeps its own constant beside its
  code. `tab-columns.test.js` fails on a fallback literal, on a constant that
  repeats a `TABS` name, and on any tab name declared in two files.

## Lesson IDs built and read in one place, 2026-11-21

From meta/AUDIT_STRUCTURE_2026-11-20.md, 3.4: a lesson's assignment ConfigID
("CAS-8175-L24", a part "CAS-8175-L24-P2") was built by hand in 36, 53, 55,
66, 68 and 71 and parsed with its own pattern in 00, 13, 58, 69c, 71 and 73.
Now `casConfigId_(lessonKey, part)` builds it and `parseCasId_(id)` reads it
(`{ course, lessonKey, part }`, part 0 for a whole lesson, null for anything
else), both in 00.

- 13's and 69c's patterns (the audit's "regexes differ") read the same IDs
  the same way; the student-facing ones (13's card order and parts, 71's
  next-part goal and course) are pinned in `cas-ids.test.js`.
- Left as they are: 53's unit seed IDs ("CAS-S1-U1-8175", another shape that
  `parseCasId_` reads with no course), 71's own lesson-number pattern
  (`L(\d{1,3})`, which the turn-in code needs) and the turn-in codes
  themselves (71, 74), which are not ConfigIDs.

## One set of date helpers, 2026-11-21

From meta/AUDIT_STRUCTURE_2026-11-20.md, 3.5. In 00:

- `ymd_(date, tz)` ("yyyy-MM-dd" in tz) replaces every
  `Utilities.formatDate(…, tz, "yyyy-MM-dd")` (46 calls in 22 files) and is
  what 71's `_turnInYmd_` calls.
- `cellYmd_(value, tz)` (a sheet cell: a Date formatted, a string's leading
  date, else "") replaces 13's `dashIsoDate_` and 34c's `_onDateStr_`.
- `localYmd_(date)` (the Date's own fields) replaces 00's `_schoolYmd_` and
  23's `formatDateYMD_`, which were the same code.
- `ymd_` takes the time zone; it has no default, because 00 calls no
  `Session` (two projects' manifests lack the scope gas-lint asks for), so
  a caller passes `Session.getScriptTimeZone()` as before.
- `formatDate_` ("Nov 21, 2026 9:05 AM") stays as the two identical copies in
  07 and 13: it reads the script's time zone, and 00 can't.

Left as they are: helpers that do something more (07's `_tdLsDate_` and 73's
`_tipYmd_` return a non-date cell's text; 00's term lookup keeps its own
fixed time zone) now format through `ymd_`. Other date formats (times, "MMM
d") stay where they are used. `cas-ids.test.js` covers the helpers and fails
on a new copy or a new hand-written "yyyy-MM-dd" format call.

## The README a map; features in docs/features/, 2026-11-21

From meta/AUDIT_STRUCTURE_2026-11-20.md, 4.2: `README.md` was 1,555 lines,
most of it feature write-ups. Thirteen sections moved word for word to
`docs/features/` (one file each, links adjusted), and the README's
"Features" table links them: the attention signal, flow plumbing, the course
year builder, the nightly rollout, the lesson doc, the agenda deck, Covered
So Far, lessons in parts (with the four work types and the Form reader),
turn-in codes, the Canvas roster import, LessonSchedule, Canvas cartridges
and where settings come from. The README is 319 lines: "Known gaps" stays,
as this file's own header says it should (its items point back at each
other). References elsewhere (DEPLOYMENT_HANDOFF, 02's resubmit message,
AGENT_NOTES, the cartridge builder, the UX reference) point at the new files.

## Setup docs: the retired ones archived, 2026-11-21

From meta/AUDIT_STRUCTURE_2026-11-20.md, 4.3. Archived to
`archive/2026-27-Q2/cas-ccps/docs/`: `ADMIN_DEPLOYMENT_WALKTHROUGH.html`
(retired 2026-10-22, still linked from 07's header and `index.html`),
`CAS_M2_DeploymentGuide.html`, `PLATFORM_DOCUMENTATION.html` (the original
platform plan; its one design principle, "automate the prerequisite, never
replace judgment", is now in `SYSTEM_ARCHITECTURE.html`), and the Module 4
and 5 `.docx`, untouched since August. `docs/index.html`, which nothing
linked to, is deleted; the README's directory map is the index.
`docs/SETUP_GUIDE.md` is the install guide everything now points to.

Not done here: turning `DEPLOYMENT_HANDOFF.md` into a status page only. It
still holds the step list the operator's queue refers to by number (17k and
the like), so that waits for a handoff that retires those numbers.

## The one health email keeps the 6 a.m. alert's detail, 2026-11-21

The operator reads the overnight email through the RTP harness and asked
that folding the 6 a.m. alert into it (#514) lose no data or perspective.
Checking the old alert line by line found two losses, now restored, still
without anything identifying:

- Where to look. The old alert named each stuck row (with its student file
  ID, and a stuck rubric's teacher and course). 10's
  `_stagingPipelineHealthChecks_` now also returns `where` (row numbers and
  ages only), and each overnight line lists up to five, e.g. "1 (row 2
  (42 min))"; stuck rubrics the same, "row 2 (3 h)".
- Each FERPA check's fix. The old alert gave its action ("Delete the
  GEMINI_API_KEY Script Property ..."); the overnight line said only "System
  Health Check says what to do", whose lines ended "see admin alert", the
  retired email. The overnight line now carries the check's own "Action:"
  text, and the health check's lines say "see the overnight email".
- The fix wording for stuck rubrics ("it may have timed out or hit a
  quota") and unknown rows ("like a step's variable names") is back.

The RTP's `FLOWS_BRIEFING.md` describes the one email and asks it to quote
a line's fix, not paraphrase it.

## A file index, and a name for generated files, 2026-11-21

Structure audit 4.7: the file numbers mean two things. A letter is
sometimes a later hand-written file (34b, 69c) and sometimes generated data
(13b, 79b), and nothing listed which. Renumbering was ruled out: comments
cite files by number throughout, and a rename touches every project's push.

Instead, `docs/SCRIPT_INDEX.md` lists every script with its projects, its
generator if it has one, and its purpose. `tools/cas-ccps/build-script-index.js`
writes it from each header's `PURPOSE:` line and the project map, and a test
fails when it is stale. 41 headers had no `PURPOSE:` line (8 of them
generated, so their generators write it now); 15 more had one whose first
sentence said little ("Two jobs in one script.") and now open with a
sentence that does. 00's said "Single getConfig_() function", from before it
held the tabs and helpers, and 17's named the deleted 09.

The rule for a new generated file: its header says `GENERATED by tools/...`
and its name ends `Data.js`, like 53b, 55b and 79b. The index's check fails
on a generated file named otherwise and on a `*Data.js` file that isn't
generated; the five named before the rule (13b, 13c, 13d, 39c, 61) are
listed in the builder and keep their names.

The README's naming note, which explained `_ADDENDUM` files deleted on
11-20 and 09's two copies, now points to the index. Its history: the
pre-M2/M3 copies of 07 and 08 were never added under their own names
because the repo's 07 and 08 were strict supersets; 09 was the exception,
kept under both names until both were removed.

## One deploy-version report for every system, 2026-11-21

Structure audit 3.8. The report each project sends to deploy-drift lived in
00 here and was copied by hand into kos-personal and LeaderHub, where it had
drifted: only 00's checked the project's permissions. The block in 00 is
now a copy of `shared/deploy-report/deploy-version-report.js`, written by
`tools/flow-harness-sync/sync-deploy-report.js`, which fills
`DEPLOY_PROJECT_SCOPES` from every project's manifest (it was typed here by
hand, held to the manifests by a test). Edit the shared file and run the
sync; a test fails when a copy differs.

The eight marker files' trigger installers, identical bodies, now call the
block's `_installDeployVersionReportTrigger_()` after their own guard. Not
done: generating the marker files themselves; they are stamped by
`tools/deploy-drift/stamp.js` and by run.js at push, so that belongs with
the deploy path.

## Comments that point at files no longer here, 2026-11-21

Structure audit 4.8. gas-lint's stale-file-ref warning (#532) counted 107
comment lines naming files that were archived or gone. Most weren't wrong:

- 24 already wrote the archive path (`archive/2026-27-Q2/meta/...`); the
  check matched the bare name and missed the path. It now accepts a written
  path that is tracked.
- Most of the rest were history ("merged from ... ADDENDUM.js", "Replaces:
  PART 12 from KOS_MASTER_v3_1.gs") or a name wrapped across two lines. A line
  that frames the file as history, or whose sentence starts on one of the two
  lines above, isn't stale; neither is the tail of a wrapped or elided name.
- 38 named an archived file by a path that no longer exists
  (`cas-ccps/studio-steps/CommitStudentEvaluationStep.gs`): each now gives its
  archive path, so the reader can open it.
- 11 were hand-fixed. One was a real wrong pointer: kos-personal's
  `2_Ingestion_Sensors.gs` said its helpers were in `5_Utilities.gs`; they are
  in `5_Error_And_Utilities.gs`.

15b's header said Flow 2 "has never been deployed as a Studio Flow" and was
"still not a deployed Studio Flow", while 15c and 37 describe it running.
Both lines dated from when 15b was first loaded into the Central Ledger
(external product review, Finding 3) to give 15c one copy of the prompt.
Flow 2 has run live since the 37 redesign; the header now says so, names 15b
as the prompt's one source, and marks the step-by-step Studio design below it
as the original build spec.

Not done: moving every dated comment (591) into HISTORY.md. The warning now
reports only references that send a reader somewhere missing (none today),
which was the part that misled.

## The dashboards' pages out of their .js files, 2026-11-21

Structure audit 4.5. The Teacher Dashboard (07) built its page as one
template literal of 4,395 lines, 63% of the file, and the Student Dashboard
(13) as one of 2,187, so every edit to the page meant escaping quotes,
backticks and `${` inside a JavaScript string, and the traps in
`meta/AGENT_NOTES.md` were about that.

Now each page is an `.html` file beside its script: `07_TeacherDashboardPage`,
`07_MyContextPage` and `13_StudentDashboardPage`. Each is an Apps Script
template whose only scriptlets are `<?!= name ?>`, the server values the
literal had as `${...}` (5, 2 and 15 of them). The build functions compute the
same values and call 00's `renderPageTemplate_`, which fills the template and
returns the page as a string, so `doGet()` is unchanged. The `.html` files were
written by cooking each literal exactly as JavaScript does and turning each
server `${expr}` into a named scriptlet; before anything else, every page was
rendered with the old code and the new under the same inputs (seven cases,
including the demo link's both branches and the student demo page) and they
matched byte for byte.

Found on the way: the shared comment stripper (`tools/lib/js-source.js`) read a
`/` after `return` as division, because it only remembered the last character,
not the word. 13's `return /^https:\/\/[^\s"'<>\`\\]+$/` then desynced the rest
of the file for gas-lint, which hid 13's later declarations. It now reads the
word before the `/`.

Not done: one shared include for the client code both pages carry. Only about
31 lines are identical (the spinner timing); the More menu's seven functions
have drifted apart, so sharing them is a decision about which behaviour is
right, not a move.

## 00's one-project code in each project's own file, 2026-11-21

Structure audit 4.6. 00 is in all eight cas-ccps projects, so whatever it
holds ships to all of them. Of its 3,484 lines, about 400 were used by one
project only: counted by following every call, including from the dashboards'
`.html` pages, and counting each public (editor-run) function in 00 as used
by every project, since an operator can run it from any editor (otherwise
`refreshSharedConfig`'s helpers would have looked single-project).

Those moved, unchanged, into three new files that sort right after 00 and
00b: `00c_CentralLedgerShared.js` (the run-slot claim, the warm-up text box,
Canvas title matching, Studio full-list notes, a work file's "not submitted"
text), `00d_TeacherDashboardShared.js` (shared-config writes, SCR suggestion
ownership, the teacher's terms) and `00e_StudentDashboardShared.js` (the
reflection questions, the student's terms, the Context doc and snapshot
lookups). 00 is 2,938 lines. Every reference to a moved constant is inside a
function body, so file load order can't matter.

Stayed in 00 though one project uses them: the column registry (`RBQ`,
`RVQ_HEADERS`, `LEDGER_BASE_WIDTH`, `LEDGER_LATER_HEADERS`, `TM_BASE_WIDTH`),
which 3.1 put there on purpose, beside each tab's headers.

The audit counted ~943 lines; following calls through 00's own helpers, and
into the pages, most of those turned out to be shared.

## Two tab helpers folded into ensureTab_, 2026-11-21

gas-lint's new second-copy check (CLAUDE.md, "Keeping debt down") found 71's
`_turnInSheet_` and 72's `_ticTab_`: the same body, and both copies of 00's
`ensureTab_` that structure audit 3.2 missed. 71, 71b, 72 and 74 call
`ensureTab_` now. The one visible difference: a turn-in tab made from now on
has the bold, grey header every other tab has, and an existing one gains a
header column added since it was made.

## 17_MasterStudentTemplate.js removed, 2026-11-21

gas-lint's new unused-file check (CLAUDE.md, "Keeping debt down": retiring
is deleting) found one deployed file nothing used: 17, the Master Student
Template project's "architecture documentation" file, comments only since
its stampSystemIds() moved into 02. Its still-true part (how a student doc
finds the system IDs) is in 01's header now; the setup wizard's admin
summary (16) asks for two script files on the template, not three. A
template made before this keeps its copy of 17, which does nothing.

## Warm-up points by term, 2026-11-22

The operator wanted to follow students' warm-up points over the term, with
every delivered warm-up in the pool of possible points, and students to see
their total but not each warm-up's score after its feedback. 80 holds the
one tally (WarmUpRegistry's columns moved there from 25, since all three
projects that read the tab now load it): a delivered warm-up is worth 10
once its day has passed, an unanswered or unscored one counts 0, extra
credit is counted apart. The Teacher Dashboard's More ▾ gains ✏ Warm-up
points (80b): each student's points, percentage, warm-ups checked and extra
credit by term or for the whole year, filtered by course. The Student
Dashboard's Warm-ups tab shows the student's points per term and no longer
shows each past warm-up's score; the card keeps it beside the feedback.

25's term report now uses the same tally, which fixes a double count: a
warm-up scored below 10 with extra credit had its extra point counted in the
points and again as extra credit (9 + 1 EC read as 9/10 and +1 EC; it is
now 8/10 and +1 EC). The report still covers the current term only.

## The CAS signal never silently replaces its doc, 2026-11-22

The RTP read a dead `KOS_CAS_SIGNAL` from 11-11 to 11-22: one failed open
of the doc made 34b's `_casSignalDoc_` create a new one, and the Claude
Project's link kept pointing at the old doc (L16, from the RTP's 11-17 and
11-19 briefs, which marked it stale). A failed open is now tried again; a
doc that still exists is never replaced (the run is skipped); only a doc
that is gone is replaced, by the newest doc of the same title or a new
one, and a note (`CAS_SIGNAL_DOC_NOTE`) puts the change in the overnight
email for a week.

## Warm-ups with the Student Context: an A/B test, 2026-11-22

The operator asked how Flow 3's warm-ups change when Gemini also gets the
student's Student Context, the weekly record 29 writes, which no flow read.
41b builds the test without touching live warm-ups: one student at random
from each class period and course, two Flow 3 jobs each from their latest
WarmUpQueue row (41's own row builder), A as today and B with their last
two weeks of context and a rule (connect to what they did or said; never a
score, grade, rating or missing work; quote only a few words). The jobs'
QueueIDs start `WUQ-CTXFIX-`, which the harvest leaves alone and
`checkFlowBinding` treats as a test's leftover, so nothing is delivered.
`WarmUpContextResults` pairs the answers as Left and Right in random order
for the teacher to rate blind, beside automatic checks. Flow 3's prompt
already has a "STUDENT CONTEXT:" heading (the profile), so the new block is
called the student's weekly record.

## The deployment handoff's push notes, 10-29 to 11-01 (moved 2026-11-22)

The status banner of `DEPLOYMENT_HANDOFF.md` carried these dated notes until
the 11-22 audit (item 1.4) cut it to status-only; word for word:

**2026-11-01: everything through #370 is pushed** (`run.js --latest`,
commit `9090981`: every project; the web apps on new versions, Teacher
Dashboard v36, Student Dashboard v26). Merged since, not yet pushed:
#373 (69 counts warm-ups under their course). The after-push steps and
what each run showed are in
[`archive/2026-27-Q2/meta/HANDOFF_2026-11-01.md`](../archive/2026-27-Q2/meta/HANDOFF_2026-11-01.md).

**What #338 to #370 brought, since 10-31:** the SCR
retry (D15), Flow 2's health numbers (`69`, a `Measures` tab), Flow 5
merged into Flow 3 (turn Flow 5 off in Studio and run
`syncFlowPromptsToSheet()` after the push), a part held by a failed check
flagged, and the Canvas cartridges listing parts (re-import both). The
after-push checks are in
[`archive/2026-27-Q2/meta/HANDOFF_2026-11-01.md`](../archive/2026-27-Q2/meta/HANDOFF_2026-11-01.md).

**2026-10-31: #338 to #351 were merged.** They fix every code
finding of KOS Audit Docket IV: a caller check on every public function
of both dashboards (new file `00b_ScriptOwnerGuard.js`), injection guards,
retention approved by row, the duplicate repair opening each duplicate,
the Family Sentinel's label, scan and scope (no Drive: run any function
once after the push to approve). Git history was rewritten on 10-31:
re-clone or download a fresh ZIP before pushing. The checks after the
push are in [`archive/2026-27-Q2/meta/HANDOFF_2026-10-31.md`](../archive/2026-27-Q2/meta/HANDOFF_2026-10-31.md).

**2026-10-29: everything merged through #337 is pushed** to every
project with `run.js` and checked with `node run.js --verify` (every web
app on its last push). The nightly rollout runs in APPLY for both
courses and catches itself up (#333). The history of earlier pushes is in
[`archive/2026-27-Q2/cas-ccps/DEPLOYMENT_HANDOFF.md`](../archive/2026-27-Q2/cas-ccps/DEPLOYMENT_HANDOFF.md); what is live now, and the operator's queue, are in
[`archive/2026-27-Q1/meta/HANDOFF_2026-10-29.md`](../archive/2026-27-Q1/meta/HANDOFF_2026-10-29.md).

## Retired: five orphan functions and the empty scaffolding hook, 2026-11-22

From the 11-22 dead-ends audit (`archive/2026-27-Q2/meta/AUDIT_DEAD_ENDS_2026-11-22.md`, items
2.4, 3.1–3.4, 3.6), each with no caller in any trigger, menu, page, Ledger
cycle job or doc: `markQueueRowComplete` (03), `markInstallerComplete` and
the `INSTALLER_COMPLETE` it wrote (16; its caller, script 21, was archived
11-17), `runQueueWatchdogNow` (34; the "Health" menu it was written for
never existed), the `archiveExpiredParentReports` wrapper (36; 34c's
nightly archive pass calls `_archiveExpiredParentReports_`), and the
test-only `getFlowPrompt` (40). The Teacher Dashboard's "M3 scaffolding"
hook went too: every competency carried `scaffolding: []` and an empty span
for a `getStudentScaffoldingData()` that was never written.

## Retired: the Teacher Dashboard's two old settings setters, 2026-11-22

`setSettingForCourse` and `setMarkingPeriodEnds` (07) were superseded by
`saveSettings`, which the page calls for both, and stayed callable from the
page (audit item 3.5). The tests that used them call `saveSettings`.

## The Central Ledger drops the Forms scope, 2026-11-22

Dead-ends audit 6.2: the Central Ledger's manifest asked for
`auth/forms`, but nothing in that project calls FormApp (a form part's copy
is made with DriveApp, 02). FormApp runs in the Student Dashboard
(`75_FormReader.js`) and the Unified Manual's setup, whose manifests keep
it. Narrowing a scope asks nobody to approve again; it takes effect at the
Ledger's next push.

## Module 2's menu waits for packaging, 2026-11-23

The operator's decision on dead-ends audit 2.3. `28_Module2Setup.js`'s
header carried a menu to paste into 16's `onOpen` (set up lesson
intelligence, import competencies, warm-up setup, Module 2 status, open the
lesson dashboard) and an offer at the end of teacher setup; neither was ever
pasted, so the wizard runs only from the editor. It is a first-day tool for
a teacher installing CAS, and this installation was set up without it, so
the menu goes on hold with packaging rather than being wired or retired.
The paste-in text is out of the header (it is in git history); the wizard
is unchanged.

## Failed reads report instead of defaulting, 2026-11-23

From a count of every `catch` in deployed code (719; 331 report nothing, most
of them parse fallbacks by design), the Google reads that failed into a
default. The operator chose to fix them. Each one now:
- **Shared settings (00).** A failed read of the Ledger's `_CONFIG` uses the
  last values read (`SHARED_CONFIG_LAST_GOOD`, this project's Script
  Properties) and logs it, instead of every shared switch reading as unset.
- **The student-data sharing check (50).** A Drive listing that fails is
  reported as stopped early ("none were checked"), not as nothing to fix.
- **The Teacher Dashboard's waiting strip (07).** An unreadable ReviewQueue
  says some waiting students may be missing (`queueUnreadable`).
- **The family signal doc (60).** A passing error throws; only a doc that is
  really gone is made again, so the RTP's link isn't stranded (as
  `KOS_CAS_SIGNAL`'s was on 11-11). It reads the error, since the project
  has no Drive scope to ask.
The other 105 silent catches were read the same day (the second pass).
Most report already (a PROBLEM row, an error result, a log line) or fall back
on purpose (caches, link formatting, optional Forms and Slides properties,
an unconfigured project's switches). Two in cas-ccps lost information:
- **The rollout's Canvas check (58).** An export that couldn't be read was
  skipped, so its course read as "no Canvas export was found"; now a
  PROBLEM row names the unreadable export(s).
- **The lesson doc (66).** Rubrics that couldn't be read left the look-fors
  with competency text only, unlogged; now logged.

## BRIDGE becomes the connection in every warm-up, 2026-11-28

The D21 A/B read (Student Context in warm-ups) found no callbacks to earlier
content or competencies in either arm. The cause was in the inputs: BRIDGE,
the archetype the decision table chose most (early-unit and any-gap
fallback), asked for a prior competency "named specifically from their
competency history", but Mode A carried only the student's gap IDs and
Mode B only a covered count. The operator chose to make the connection
standard practice. Now:

- **Three archetypes** (PARADOX, CONCRETE SCENARIO, PROVOCATION). The cases
  that chose BRIDGE choose CONCRETE SCENARIO; a stored BRIDGE reads as it;
  the shadow matrix counts older BRIDGE entries toward confidence but never
  suggests one.
- **The connection.** Modes A and B ask for one sentence linking the
  question to coursework the student has covered, from a new
  `{competencies_covered_formatted}`: up to four covered competencies as
  registry text, numbered nearest the lesson's first
  (`wfbCoveredCompetencies_`, 41). Gap IDs now carry their text too. With
  nothing real to name, the sentence is left out. Mode C is unchanged.
- 41's header lost its port narration (the custom-step replacement, a
  corrected claim about Docs reads, the never-called pollForFlow4Result_
  that slept three minutes a row, the stub callFlow4_) to stay in budget;
  this entry and the 2026-10 archive keep it.

## Warm-ups read at each student's writing level, 2026-11-28

The operator, after D21: the reading level should match the writing level
closely enough not to add friction, within 2 grades, and per student: a
period holds all four grade levels and readers far apart within each. `41c`
computes the Flesch-Kincaid grade of each delivered warm-up and each
student's writing grade (the median of their own last 10 warm-up answers
within 90 days, at least 3; else the course's median; else grade 9), in the
Ledger, and Modes A and B ask for that grade (`{writing_grade}`). It logs
first: the `WarmUpReadingLevel` tab holds numbers only, with the basis
(student, class or default), and `reportWarmUpReadingLevel()` counts the
warm-ups more than 2 grades above their student. Holding one back waits
until those counts have been checked against the classroom, since a
student's run-on sentences inflate the grade.

## The Teacher Dashboard audit's quick wins, 2026-11-28

The operator's external audit of the Teacher Dashboard (11-20 snapshot),
checked claim by claim against the code on 11-27; its sound small items,
in one PR:
- **One name.** The page called itself "Assignment Dashboard" in its tab
  and header and "Teacher Dashboard" everywhere else; now the second.
- **Landmarks.** `lang="en"` (also set by script, in case HtmlService drops
  the tag's own), the student list a `<main>`, and a skip link to it.
- **One badge.** A row the pipeline holds (queued, being checked, couldn't
  be checked, waiting for review) no longer also says "Not checked yet".
- **A render error says so.** Student Context's loader caught server
  failures only; an error while drawing the roster left the spinner. Now it
  says what failed, with Try again.
- **The vocabulary placeholder** was an English-class example ("irony");
  now a marketing one.
- **Turn-in notices in plain words.** They named `TURN_IN_CODE_COURSES`, a
  setting the dashboard can't change; they now say it is a one-time setup
  step.
- **One source for today's lesson.** The readiness panel's "Pacing guide:"
  label came from the PacingGuide tab while the lesson picker and warm-ups
  follow LessonSchedule, so the two could disagree. It now reads "Today's
  lesson" per course from LessonSchedule (`_spmScheduledLessonsLabel_`, 23).

## The fragile three, 2026-11-28

The Teacher Dashboard audit's 1A, the first step toward a class view: a
card above the student list naming, per course, the three competencies
the class has met least this school year. The operator set the floor at
three pieces of evidence (11-28), so one early result can't put a
competency on the card. Pieces are counted as the SCR rule counts them:
one per student per assignment, at its best outcome. A competency all of
whose pieces are MET is never fragile; DECA and work-based learning are
left out, since no lesson measures them. `81_FragileConcepts.js` and its
card (`81_FragileConceptsCard.html`) are new files because both 07 files
are at their size budgets; 00's evidence reader now returns each row's
`evaluated_at` for the school-year filter.

## The Teacher Dashboard in plain words, 2026-11-28

The Teacher Dashboard audit's item 5. A sweep of every teacher-visible
string, not a list of phrases, now holds it (`dashboard-plain-words.test.js`):
no Flow numbers, "time trigger", "shadow" or tab names outside the Terms
panel, which maps each plain name to the system's, and the admin messages
that name the setting to change. Rewritten: the waiting strip's lights
("Feedback checker", "Turn-in checker"), the rollout's "in shadow" ("a
trial run"), the lesson schedule's tab name, Student Context's "time
trigger" and "shadow-profile confidence", the lesson form's "SCR
competency record", and the rating toast, which said "/5" on a scale where
1 is highest and now prints the rating's words. SCR itself stays: it is
Virginia's name for the Student Competency Record.

## The "done for you" line, 2026-11-28

The Teacher Dashboard audit's 13A: the dashboard never showed the work it
saved. A line above the fragile-three card now says what the checkers did
without the teacher in the latest week with any: pieces of feedback (with
the usual minutes from submit), personalized warm-ups, and turn-in answers
checked. It reads FlowMeasures, which 69b rewrites every night and which
already leaves fixtures and canaries out of its job counts. `82_DoneForYou.js`
and `82_DoneForYouLine.html`, new files for the 07 budgets as with 81.

## The Teacher Dashboard's layout, measured, 2026-11-28

The audit's 16C, before any layout change: `render-teacher-dashboard.js`
builds the real page, answers its server calls from a made-up class, and
measures it in the pre-installed Chromium at 1280 and 390 pixels wide.
Baseline: no sideways scrolling at either width; the first student row at
560 px on a desktop and 1,209 px on a phone (about a screen and a half of
header, strips, filters and cards before any student); 46 phone controls
under 44 px. `teacher-dashboard-layout.test.js` holds those numbers as a
ratchet. It needs a browser, so CI skips it.

## The Teacher Dashboard on a phone, 2026-11-28

The audit's layout items (3, 4, 11 and 2C in part), held to the measured
baseline. On a 390-pixel phone the first student row moved from 1,209 px
to 843 px, about the bottom of the first screen: the seven summary cards are
one row that scrolls sideways (a fourth card peeks in to say so), the
fragile-three card starts folded (open on wider screens), and the waiting
strip takes no room while it has nothing to say. On touch screens and
phones every button, menu and link the audit counted is at least 44 px
tall (46 were under it; none now). The desktop is unchanged but for the
card's fold. The header still wraps on a phone: one sideways-scrolling row
would clip the More ▾ menu. The operator kept the repo at no npm
dependencies (11-28), so the layout test runs where a browser is
installed, not in CI.

## Accented names no longer escape the family-mail redaction, 2026-11-28

Sprint 1.1 (`archive/2026-27-Q2/meta/SPRINTS_2026-12.md`; UX-010a of an outside UX pack,
checked against the code). The sentinel compared lower-case a-z words, so an
accented letter was deleted: a rostered "José Peña" became "jos", "pe" and
"a", and a message saying "Jose" or "José" reached Gemini unredacted. "Inés"
and "Noé" left only short words the redactor skips by design, so they were
never redacted, and the leak check's capital-word backstop couldn't see a
name starting with Á, Ó or É. `60b_FamilyMailFold.js` adds `_fmsFold_`
(lower case, accents removed), used on both sides at every comparison in 60:
the roster's names, nicknames and the sender's, the message's words, the
redactor (which now matches any letter and looks the word up folded), the
leak check, the grounding check and the keyword matcher. The safety tripwire
reads Spanish too (`FMS_SAFETY_TERMS_ES`, stored folded). Tests on made-up
accented names fail on the old code and pass on the new. A home-language
column (UX-010b) waits on the operator.

## Column numbers where names exist, 2026-11-28

Sprint 1.3 (bugs audit item 3, checked against the code). No behavior
changes. `scrRetryRoles_` (00) read TeacherMatrix columns 15–17 by number
beside `TM`'s names; 52's roster import read the Ledger by number beside
`LEDGER`'s; MatrixRegistry had no map at all and five readers used 1 and 2.
00 now has `MR`, and those readers use `MR`, `TM` and `LEDGER`. The retry's
secondaries stay milestones 2 and 3: milestone 4 has never counted, which
the code now says (the operator's call whether it should). 02's TeacherMatrix
block still reads by number; it moves when 02 is next edited.

## Milestone 4 counts in the SCR retry, 2026-11-28

The operator's answer to Sprint 1.3's question: milestone 4 counts.
`scrRetryRoles_` (00) now takes milestones 2, 3 and 4 as an assignment's
secondaries, so a rating of 3 or 4 can be re-rated on milestone-4 evidence
too. In the repo's data, 27 of 36 unit assignments carry a milestone-4
competency set, none equal to milestone 1's; lessons carry none, so they
are unchanged. Flow 2's harvest already recorded milestones 1–4. The
Teacher Dashboard's explanation says "milestones 2–4". A test holds it.

## The student page's Ledger read, bounded and timed, 2026-11-28

Sprint 1.4 (bugs audit item 2). The Student Dashboard read the whole
Ledger with `getDataRange()` in four places (the page's data, the
student's own row, the submission stamp, the card refresh), so one stray
value far to the right widened every page view's read. All four now read
to `LEDGER_COL_COUNT`, as 00 asks. `getStudentDashboardData` now wraps
`_dashData_` and logs `[S13] page data: <ms> ms, <n> cards`, counts only,
so Sprint 3.4 (caching) is decided on a measured run time. The other
tabs it reads are unchanged. 13 drops below its size budget by shedding
dated comments, and the budget is lowered to match.

## A word count on the warm-up answer box, 2026-11-28

Sprint 2.1 (UX-006). Warm-ups are answered in the Student Dashboard's
text box, but only the extra-credit reply showed a word count, though
25's rubric gives full length points at 30+ words. The answer box now
counts as the student types ("12 of 30 words for full length points",
then "30 words ✓"), split on spaces as 25 counts. One counter serves both
boxes, so the page is three lines shorter; the score line's "30+" reads
the same constant.

## Leaving with unsaved writing asks first, 2026-11-28

Sprint 2.2 (UX-005, the guard only). A student who typed a warm-up
answer, an extra-credit reply or a reflection and then closed or left the
Student Dashboard lost the text without a word. The page now registers a
`beforeunload` guard that asks first while any of those holds typed,
unsaved text; a save, a sent reflection or a cancel clears it. Nothing is
kept in the browser (the operator's rule of 2026-10-22). The page runs in
Apps Script's sandboxed frame, where a browser shows this question only
if the frame allows dialogs and the student has interacted with it; that
can't be seen from the repo, so the operator checks it live after the
push. If it doesn't show, the guard does nothing and costs nothing.

## Last week's parent report, 2026-11-28

Sprint 2.4 (UX-012, reduced). A week whose report the teacher didn't
copy in time had no way back: the dashboard built only the current week.
A student's page now has "Last week's report" under this week's: 36b asks
36 for the week a week ago, and the card (36c) shows it the way this
week's shows, with its stages and confirmed ratings as they stand today.
Copying it logs the copy under last week in ParentReportLog, at the time
of the copy (`recordParentReportCopied` takes `copied.at`). Building it
showed a gap: 29's `getWeeklyAssignments_` had a start and no end, so a
past week's report would have listed this week's work too; it now takes
`windowEnd`, which 36 always passes. Both 07 files stay at their budgets
(the card is an include, like 82).

## Student accounts are student mail, 2026-11-28

Sprint 2.3 (UX-001). The operator settled the domains: `ccpsnet.net` is
the only one. Students write from their account, seven digits at
`ccpsnet.net`, and the code assumed a separate `student.ccpsnet.net` for
their mail. So the Family Mail Sentinel (60) took a student's mail for a
staff colleague's: listed only when it named a rostered student, so an
unsigned message from a student was neither listed nor labeled
`KOS/Family`, and the RTP's mail search, which excludes that label and
`student.ccpsnet.net`, could open it. 60b's `_fmsIsStudentSender_` now
counts a student account (`STUDENT_ID_PATTERN` at `STUDENT_EMAIL_DOMAIN`)
as a student sender, checked before the staff domain; the student mail
domain still counts too, since dropping it could only lose mail. Gmail
search can't match seven digits, so the RTP's instructions now skip a
student account's mail unopened. The "7 digits @ccpsnet" comments in 15b,
29 and 36 were right and stay.

## The re-rating threshold preview, in the Ledger, 2026-11-28

Sprint 3.3 (UX-009a). `previewScrRetryThresholds()` (30b) counted, at the
two re-rating thresholds and one step either side, how many ratings of 3
or 4 would be ready; it ran only from the editor, into the log. The
operator chose the Ledger over the Teacher Dashboard: the thresholds are
set in its `_CONFIG` tab, so the preview sits beside the setting. Admin
Controls › 🎯 Preview Re-Rating Thresholds shows the counts in a dialog
(`showScrRetryThresholdPreview`), counts only, and changes nothing.

## A family contact log on a student's page, 2026-11-28

Sprint 3.1 (UX-013). A teacher had no place in KOS to record a call or a
meeting with a family. A student's page on the Teacher Dashboard now has
Family contacts: the date, how (phone call, email, in person and so on),
with whom as free text, and a note, saved to a new Ledger tab,
`FamilyContactLog` (83; the panel is the include 83b, like 36c). Only the
teacher's own students this school year; each teacher sees only the
contacts they logged; no address or number is asked for, and who was
contacted is never taken from a roster. It is an education record, so 57
keeps it as a RECORD (5 years). What's typed survives the panel's
re-renders, and a refused save keeps it. The Family Mail Sentinel will
read the tab by the Ledger's ID (3.2).

## Waiting family threads stay listed, 2026-11-29

Sprint 3.2 (UX-011). The family signal read only the last 7 days of
FamilyMailLog, so a thread still waiting on the teacher after a week
dropped off the list without being answered. It now stays listed up to
30 days (the operator's bound, and the log's own limit, with a line in
the doc saying so), with its age. A thread leaves both lists when it is
handled: archived in Gmail (the operator: archiving counts as closed), or
a contact the teacher logged with that family on the Teacher Dashboard
after the mail came (60b's `_fmsContactsLogged_` reads 3.1's
FamilyContactLog by header, keeping only a hash of the student's account
and the time; a new CLOSED BY A LOGGED CONTACT line counts those). The
week's figures (repeat contact, answered, filed) stay on 7 days.

## The routine checks in one sidebar, 2026-11-29

Sprint 4.4 (UX-014). The morning, weekly and after-a-push checks lived in
the editor's function list, each remembered by name. Admin Controls ›
🗒 Routine Checks now opens a sidebar listing them in order (the
operator's list): morning (health check, evaluation health, Ledger cycle
preview), weekly (retention check, retention disposition preview,
Canvas cartridge preview, re-rating threshold preview) and after a push
(deploy versions, Ledger schema, flow prompts, flow build spec, flow
preflight, setup status). Each is an existing report or preview; the
sidebar runs one at a time through `runRoutineCheck()` (10b), which runs
only a name on its list and is owner-only, and shows a short summary
with any approval code left out. The retention approval stays a Script
Property set by hand.

## The class map, 2026-11-29

D12, Thread A (the operator: build the map and the competency graph;
`archive/2026-27-Q1/meta/CAS_DESIGN_THREADS_2026-10-16.md` §1). The
fragile three showed the class's three weakest competencies; nothing
showed each student against each competency. More ▾ › 🗺 Class map (84,
84b) now does, per course and period: a row per student, a column per
competency with evidence this school year, each cell Shown (at least
half the pieces met), Partly shown or Not shown yet, with its piece count
(one per assignment at its best check, as the SCR rule counts), and no
cell where there is no evidence, which is not a gap. Computed from
CompetencyEvidence on request and never stored, so no new record about a
student; teacher only. Next in Thread A: the competency graph.

## The competency graph, started, 2026-11-29

D12, Thread A's second step. The registry had no links between single
competencies, so nothing could say what a gap blocks or what a new
competency can be anchored to. `cas-ccps/data/CompetencyGraph.csv` now
holds typed links (PARALLEL, PREREQUISITE, EXTENDS), each APPROVED,
PROPOSED or REJECTED; only approved ones will be used.
`tools/cas-ccps/competency-graph.js` checks it (registry IDs, no
duplicates, no loop among approved prerequisites) and lists proposals for
review. The operator chose (11-29): links are drafted by Claude Code in
batches by unit and approved in a session; the SOL transitive mapping's
128 parallels entered approved in bulk. Nothing reads the graph yet:
remediation targeting and anchor notes come once prerequisites are in.

## 8110's rubrics, from VDOE's framework, 2026-11-29

D20, ahead of Phase A because the source is an upload this container
won't keep. The CTE Resource Center's site is outside this environment's
network, so the operator supplied its Canvas export of the 8110 course:
101 task pages in VDOE's duty-area modules, each with what a demonstration
includes and VDOE's Process/Skill Questions, the same source 8175's and
8177's rubrics came from. `tools/cas-ccps/import-cartridge-rubrics.js`
writes them in the repo's rubric schema to
`cas-ccps/data/courses/8110/CompetencyRubrics.json` (Phase A's planned
per-course folder; nothing reads it yet). Checked: all 101 texts and the
required/optional marks match VDOE's 2022 record, and tasks 1–38 match
8175's rubrics except where 8175's used a placeholder (6, 18: here VDOE's
own paragraph). Tasks 31–34 have no questions in the export and take
8175's for the same VDOE task, marked `skill_questions_from`. The
package's templated rubrics are not used.

## Phase A, PR 1: today's two courses, pinned, 2026-11-29

D20 (hold lifted 11-29). Before CAS learns a third course, a test pins
what the refactor must not change: for every pacing-guide unit's start and
end date, in both courses, the unit, objective, competencies and warm-up
anchor 31 resolves; how class names resolve to a course; the per-course
constants (the outside-lesson competencies, the expected counts, the
pacing headers, `SCHOOL_COURSES`); and that every course-content generator's
committed output is current. Snapshots in `tests/cas-ccps/golden/`. Breaking
31's "other course" rule on purpose fails it. The snapshot also records
today's trap on purpose: "Marketing Exploration" resolves to 8175; Phase
A's course table changes that, with the snapshot, deliberately.

## Phase A, PR 2: one course table, 2026-11-29

`cas-ccps/data/courses/courses.json` is the one place a course is
described: its code, the word that finds it in a class name, its title,
lesson format, persona, the competencies rated outside lessons (DECA,
work-based learning) and its expected registry and rubric counts.
`tools/cas-ccps/sync-course-table.js` writes the fields Apps Script needs
into 00's `COURSE_TABLE`; `SCHOOL_COURSES`' default,
`COMPETENCIES_OUTSIDE_LESSONS` and 51's expected counts are derived from it,
and the lesson tools read the titles and personas from it. 31's "other
course" rule became "skip a unit marked for a different course only", so a
third course skips both. The golden snapshots from PR 1 are unchanged,
which is the proof that nothing behaves differently; adding 8110 is now
one row.

## Rubric skill questions: teacher resources removed, 2026-11-29

Found while importing 8110's rubrics: in `data/CompetencyRubrics.json`,
8175's and 8177's tasks 24, 25 and 27 carried the export's teacher
resources (handouts, answer sheets, "Teacher Notes") as skill questions,
and 8177-74 carried the section's heading; 25 lines in all. They went into
the warm-up prompts' question maps and the lesson drafts' question lists.
Only the questions are kept (8110's export, read from VDOE's pages, agrees
for 24, 25 and 27), and a test holds every file to questions only. The
live Ledger takes it when the operator re-uploads the JSON and runs
`importCompetencyRubrics`.

## Phase A, PR 3: lesson pacing, 2026-11-29

The operator, 11-29: the pacing guide is edited through the Teacher
Dashboard when needed, and defaults to the pacing as written from the
course's start date; a lesson's length is its school days, and moving one
lesson moves the undated ones after it. The 📅 Lessons panel already set
each start date by hand; `56_LessonPacing.js` adds `days` and `date_source`
to LessonSchedule and re-dates a course on each change. It is off until the
teacher turns it on per course, because the nightly rollout acts on dates:
turning it on takes each lesson's length from the dates already set and
changes none of them, only dating the lessons that had none, and every
change that moves others asks first. The older per-course columns of the
20-unit pacing guide (31) are left as they are: the schedule overrides
them wherever a lesson is dated, and 8110 will run on the schedule.

## Phase A, PR 4: the lesson builder by format, 2026-11-29

The lesson builder had a parser per course (`lesson8175`, `lesson8177`).
They are now the two lesson formats, `lesson-nn` and `slug`, each taking
the course code, and the builder reads every course in the course table
with the parser its `format` names; the drafts importer makes and edits
lesson files the same way. The operator's rule (11-29): one format for
every course, so 8110's lessons are written in one of these two, never a
third. The generated data is byte-identical.

## Phase A, PR 5: the course in the warm-up prompts, 2026-11-29

The four warm-up prompts (Flow 3's modes A, B and C, and Flow 4) opened
with "a Sports, Entertainment, and Event Management/Marketing course",
both courses in one phrase. They now name the student's own course,
`{course_title}`: the course table's `docTitle` for the course the class
name resolves to (40's `flowCourseTitle_`, filled by 41 when it builds the
prompt; Flow 4 reads the course from the queue row's lesson snapshot). A
class name that resolves to no course keeps the old wording. The prompts'
source is still the HTML spec, regenerated into 40. This ends Phase A.

## 8110 joins the course table and the competency library, 2026-11-29

D20 after Phase A. 8110 (Marketing Exploration) is the course table's first
row: its word `exploration` must be tried before 8175's `marketing`, which
"Marketing Exploration" also holds. Its 101 rubrics moved from
`data/courses/8110/` into `CompetencyRubrics.json` and its registry rows
into `CompetencyRegistry.csv`, the two files the Ledger imports from Drive,
so there is one copy. `import-cartridge-rubrics.js` now merges a course
into them, editing the rubric file's metadata as text (JSON.parse would
reorder its "8177"-style keys) and leaving every other course's rows byte
for byte. With no 8110 lessons yet, the Canvas cartridge builder, Covered
So Far (76) and the assignment seeder (53) skip a course with no lessons,
and a warm-up whose class resolves to no course falls back to the first
course with lessons, as before. The golden snapshots changed only where
8110 meant them to.

## 8110's lessons, converted and waiting for review, 2026-11-29

The 8110 curriculum package (v3) had all 24 lessons and their prompts, in a
form close to 8177's. Converted into `curriculum/lessons/8110/`:
competency lines in the builder's form (the package added each ID in
parentheses, which the slug parser can't read), day headings split into a
day line and its timed blocks (the parser took "Day 1 — A. …" for a day of
its own), and the DECA (31–33) and WBL (35–38) lines removed, as those are
rated outside CAS. The builder now also reads a "Days 1–2" heading (the
capstone's), which no 8175 or 8177 lesson has. A pacing guide in 8177's
shape sets the order. The package marked its prompts approved; that was
its author's word, not the operator's, so they are drafts until the
operator's review batch, and nothing builds. The draft tiers and "I can"
criteria wait in `8110/REVIEW/`; the DECA and WBL lessons' tiers were
rebalanced without the outside competencies, for the operator to check.

## 8110's parts drafts: Unit 1, 2026-11-29

The review batch's parts go through `PARTS_DRAFTS.json`, as 8175's and
8177's did. `check-parts-drafts.js` now checks a lesson still in review as
if approved (its draft prompt read as approved, its `REVIEW/` tiers and
criteria merged), for the lessons it checks only, writing nothing. The
8110 prompts bolded their part markers (`**Part 1: …**`), which the builder
can't split on; they are now plain, as 8177's are. Unit 1's three
lessons are drafted. The DECA lesson isn't: its Part 1 is DECA, rated
outside CAS, so no rated competency can be its primary; it stays one
assignment, and the operator decides whether Part 1 stays as unrated work.

## 8110 rebuilt, Unit 1: Value and the Functions of Marketing, 2026-11-29

The first unit of 8110 written from the operator's own Marketing
Exploration course (`archive/2026-27-Q2/meta/D20_8110_SCOPE_2026-11.md`): Value Is Personal,
Fix These Slides, Functions of Marketing and The Failure Presentation,
with draft prompts, tiers and "I can" criteria. They replace the package's
two lessons on the same ground (the evolution of marketing, the seven
functions and Maslow), whose files, tiers and parts draft are gone. The
course's Functions case study was not copied: its source is unclear, so
the lesson has an original case (Maya's Mighty Lunchbox) and an original
reading in place of the LAP. Fix These Slides is the foundation 8175's
Rule of Six challenge builds on. The pacing guide lists the new unit
first and the package's remaining lessons after it, until each is
replaced; coverage of the 94 competencies rated in CAS holds.

## 8110 rebuilt, Unit 2: Economics, 2026-11-29

Three lessons from the operator's Economics unit: Economics Basics (the
recorded lesson, with a school-store granola bar market in place of the
package's sneaker schedule), Boycott Case Studies (the course's nine
questions on two of its five cases) and the Company Valuation Journal (a
week of one stock, outside sports and entertainment). They replace the
package's island economy and supply-and-demand lessons. Coverage of the
94 competencies rated in CAS holds.

## 8110 rebuilt, Unit 3: Product, 2026-11-29

Four lessons from the operator's Product unit: What's in a Name? (brand
creation from a random word; 8177's Brand Board later builds the full
identity), Product Development and the Better Mousetrap (an original
reading on the seven development steps in place of the course's
product readings), the Taste Test (national brand vs. private label, with
an allergy and food-handling note) and the Revolutionary Product
presentation. They replace the package's product planning and branding
lesson. Coverage of the 94 competencies rated in CAS holds.

## 8110 rebuilt, Unit 4: Distribution and Promotion, 2026-11-29

Four lessons from the operator's Distribution and Promotion units: Channel
It (the course's riddle as the hook; an original reading and an original
case, Ridge Valley Hot Sauce, in place of the two LAPs), Anatomy of an Ad
(the six parts; the Richmond Metro Zoo ad), the Promotional Mix (a
Virginia Fortune 500 company across the six elements the course's
business plan uses) and the Media Plan (the concert at the Altria, kept by
the operator's decision, with the course's checkpoints). They replace the
package's distribution, promotional mix and digital campaign lessons.
Coverage of the 94 competencies rated in CAS holds.

## 8110 rebuilt, Unit 5: Selling, Service and Pricing, 2026-11-29

Three lessons: Selling and the Elevator Pitch (the operator's Methods of
Selling, Selling Process and elevator pitch for an item worth $5–15;
8175's L24 and L26 are the step-ups), Customer Service and Payment (a gap
the course had no unit for, adapted from the 8110 package's two lessons,
its cash-register numbers kept and checked) and the Pricing Strategy
Scavenger Hunt (the operator's assignment, with new markup numbers). They
replace the package's four selling, service and pricing lessons. Coverage
of the 94 competencies rated in CAS holds.

## 8110 rebuilt, Unit 6: Communication and Careers, 2026-11-29

Five lessons. Two are kept from the 8110 package for areas the
operator's course had no unit for (workplace communication; phone,
conferencing and business writing), the second with the course's
resignation letter as Part 4. Three are new from the course's Career
unit: Personality Trading Cards, the Dream Job Résumé and Cover Letter
(with a sample application) and Interview Skills, the first lesson on the
interview simulation that replaces Google's retired Interview Warmup:
five questions as parts, the feedback playing the interviewer with a
follow-up question, and a thank-you email. They replace the package's
personal SWOT, ethics workshop, WBL pathways and résumé-and-interview
lessons, and Unit 1's two parts drafts for them. Coverage of the 94
competencies rated in CAS holds.

## 8110 rebuilt, the last unit: the BHM Entrepreneur, DECA and the Business Plan, 2026-11-29

The BHM Entrepreneur (the operator's Valentine and infographic, placed in
February), the package's Safety, Information Security and DECA lesson
(kept for a gap, and moved to the end of Unit 1, as the course had
students join DECA at the start of the year) and the Business Plan (the
course's year-end project, section by section with the Everfi Venture
launch and the final exam presentation, carrying the industry
competencies 23–30, the customer profile and current IT systems). They
replace the package's last five lessons. With this, all 26 lessons of
the rebuilt 8110 are written, 23 from the operator's course and three
kept from the package, covering all 94 competencies rated in CAS; none
reuses an 8175/8177 activity. Next: tiers, criteria and parts redrafted
for the review batch.

## 8110's parts drafts, Units 1–4, 2026-11-29

The rebuilt lessons' parts for the review batch, in `PARTS_DRAFTS.json` and
the teacher's copy `LESSON_PARTS.md`: 15 lessons, three parts each, every
one passing the parts checker (built as if approved, with the `REVIEW/`
tiers). Every part's work file is a doc; where the work is a slide deck or
a partner's shared plan, the concerns say so. The DECA lesson stays one
assignment, as noted before.

## 8110's parts drafts, Units 5–7, and the review batch ready, 2026-11-29

Ten more lessons drafted in parts (25 in all, every one passing the parts
checker): the interview simulation is seven parts, one per question plus
the plan and the follow-up, and the Business Plan seven, one per section.
With this the review batch is complete: 26 draft prompts, their tiers and
"I can" criteria in `8110/REVIEW/`, and the parts in `LESSON_PARTS.md`, for
the operator to approve together. One concern is new: the interview
simulation needs Flow 2's feedback to play the interviewer, which the
lesson's persona has to say.

## 8110 approved, 2026-11-30

The operator approved the 8110 review batch as a whole. Its 26 prompts are
marked approved; the `REVIEW/` tiers and "I can" criteria moved into
`COMPETENCY_TIERS.json` and `STUDENT_CRITERIA.json` and the folder is gone;
the 25 parts drafts moved into `PARTS.json`. 8110 now builds: 55b, the
Student Dashboard's lookups (13c, 13d), the weekly cartridge data (79b)
and an 8110 Canvas cartridge, and each lesson has a zero-shot cold answer
for 39d. Approving surfaced what only built lessons show: the lessons'
own warm-up blocks duplicated the builder's (one too many for a 30-minute
period; removed), two package "I can" lines said "demonstrate", one
warm-up asked for a list without a reason, the Student Dashboard lookup's
size cap was for two courses (now 150 KB for three), and the notebook's
third cas-ccps source passed Gemini's 500,000-word cap (split three ways,
55b's own part about 420,000). The fixtures that model two courses
(Covered So Far, the assignment seeder) now say so with SCHOOL_COURSES.

## The interview simulation's interviewer, 2026-11-30

Decision 4 of D20 (11-29) has the feedback on each interview question play
the interviewer: what landed, what was missing, one follow-up question.
Flow 2's output format is fixed for every lesson; the persona is the one
per-lesson lever it reads (`{{PERSONA}}`), and the builder took it from the
course table only. A prompt file may now carry `## Persona`, which the
builder uses for that lesson and its parts in place of the course's; the
student never sees it. 8110's Interview Skills uses it: a hiring manager
who, for each interview-question part, ends the overall assessment with a
follow-up question, and coaches the practice plan and thank-you email as a
career counselor. The follow-up sits in the overall assessment rather than
the required revisions, so an answer that passes still gets one.

## 8175's D20 step-ups approved, 2026-11-30

Where an 8175 lesson repeated an activity 8110 now teaches, 8110 keeps the
foundational version and the 8175 lesson became the step-up: L25 (a Black
entrepreneur's brand in sports, entertainment or events, and a tribute
night; still extra credit), L26 (the 30-second pitch, the product being the
student, and a networking plan), L33 (a real résumé tailored to a real
posting, its cover letter and application, with no contact details in the
CAS copy), L34 (the hiring process for one role; it had repeated 8110's
Interview Skills Part 1 word for word) and L35 (the interview simulation
for a sports or events role, STAR answers, a role scenario, with its own
interviewer persona; Google Interview Warmup's link had broken). Each is
in parts now. L34's and L35's teacher plans were rewritten (no video, no
Interview Warmup) and L34's waiting video entry dropped; the Drive docs
take the same text. 29 8175/8177 lessons that extend an 8110 one open with
a one-line recap ("In Marketing Exploration you …"), so they still work for
a student who didn't take 8110. The drafts waited in `8175/REVIEW/`, which
the parts checker reads in place of the live prompt, plan, tiers and
criteria; the five lessons' zero-shot cold answers were rewritten for the
new prompts.

## The warm-up A/B test deleted, 2026-11-30

D21's test of warm-ups with and without the Student Context (`41b`) did its
job: the operator rated the blind pairs on 11-28 and decided the context
version does not go live. Its fixtures were removed the same day. The
operator decided 11-30 to delete the code: `41b`, its test, and the guard in
41 that kept its jobs out of the harvest and the binding check. The
connection sentence and the per-student reading level that came out of the
test stay. The Ledger's `WarmUpContextResults` tab, which holds the test's
warm-ups, is the operator's to delete.

## A line under today's warm-up says what it was built from, 2026-11-30

UX-004 of the outside UX pack, parked 11-28 because a cue shown on every
warm-up would say nothing: every warm-up has carried a connection sentence
since #572. The operator chose (11-30) a line that names what each
warm-up drew on, so it differs from student to student: "Made for you from
today's lesson (the unit), your last warm-up answer and what you've already
shown in class. Written for your reading level." Each part comes only from
what Flow 3 was given, the queue row's own snapshots (24): the unit, the
last answer when 24 found one, the competencies already shown. The reading
level comes from 41c's log, claimed only when the warm-up was aimed at the
student's own writing level (not the class's) and came out within the gap.
It never says which competency the connection sentence used: the row
doesn't record that. With nothing personal to say there is no line. Today's
warm-up only; the reading-level log is read for its last 400 rows. 13 and
its page were at their size budgets, so the code is `13e`, wired in with
lines changed in place.

## A student's home language, behind a switch, 2026-11-30

UX-010b of the outside UX pack, parked 11-28 because a home language can
imply English-learner status. The operator asked for it gated, toggled, and
with the English output not relying on it. Raised before building: the
parent report's own rule (36's header) is that no unreviewed AI value
reaches a parent, and a machine translation the teacher can't check breaks
it. The operator chose to build the translated copy anyway, labeled; 36's
header now records the exception. Also corrected before building: the
Family Mail Sentinel never drafts replies, and Gmail already translates
incoming mail, so only the report has a translated copy.

`85` and `85b` (the Teacher Dashboard; 07 and its page are at their
budgets, so they're wired in on existing lines). ⚙ Settings' Home language
switch (`HOME_LANGUAGE`, per course, off by default) shows a Home language
field on a student's page, saved to the Ledger's `StudentHomeLanguage` tab
(a RECORD in 57, in the FERPA map). With a language set, the teacher can
ask for this week's report machine-translated by Google Translate
(`LanguageApp`), from the same English text the card shows, labeled in both
languages as not checked by the teacher; copying it is logged like the
English copy. 36 never reads the field. Nothing reaches Claude, the RTP or
a Studio flow.

## The installer: one registry per install, 2026-11-30

Packaging step 3, the first build after the operator lifted the pause.
`run.js` already pushed whatever registry folder it was given; what a second
install lacked was a way to say whose it is and its own library. `run.js
--init` starts an install's registry: `install.json` (the install's name,
the Google account that owns it, its seven CAS projects; kos-personal and
leader-hub are the operator's own) and a note in each project folder saying
what goes there. Every run against it checks `clasp show-authorized-user`
first and stops unless clasp is signed in as that account, so a machine
holding two installs can't push one teacher's build into another's
projects; a run pushes only the install's projects. The CentralLedger
library pin comes from the install's registry (its Ledger's script ID and
`library-version.txt`) and is left out until both exist, which closes the
setup guide's gap 1: no install edits the tracked manifest. A registry
without `install.json`, the operator's, runs as before.

## The morning check: nothing skipped silently, 2026-11-30

On 11-30 there was no agenda and no warm-ups, and nothing had said so. The
signal showed why for the warm-ups: the 3:30 build ran, but Studio's Flow 3
returned nothing for 40 jobs and failed 150 in a day, and 41's own fallback
gives the anchor only after two retries half an hour apart. The agenda had
had no slide since 11-24 with no rollout problem logged: 58 skipped it
without a row when a course was in shadow mode or had no class day ahead,
and 34c had no line for a missing slide.

The operator approved three changes. `86_MorningCheck.js`, at about 6:15 on
school days: today's agenda slide made if it's missing (any mode: the slide is
the teacher's), today's warm-ups built if the 3:30 run missed any (24's
build now takes a day, `buildWarmUpQueuesFor_`, unstamped for this run), and
every warm-up for today still PENDING given the teacher's anchor through 41's
own delivery, recorded as ANCHOR_FALLBACK so 34c counts it. When it acted or
couldn't, one push to the operator's phone through ntfy on its own random
topic (`CAS_ALERT_NTFY_TOPIC`, `makeCasAlertTopic()`), dates and counts only,
or an email without a topic. 58 now logs every agenda skip with its reason,
and 34c says "No agenda for <day>": today's from 5 a.m. to 4 p.m., the next
class day's from 10 p.m.

## The Teacher Dashboard couldn't push, 2026-11-30

The 11-30 push stopped at the Teacher Dashboard: "A file with this name
already exists in the current project: 80b_WarmUpPointsPanel". Apps Script
names a file without its extension, and #549 (warm-up points) gave the
project both `80b_WarmUpPointsPanel.js` and `80b_WarmUpPointsPanel.html`, so
the push failed (how long before 11-30 is not known: the log showed a version
48 already deployed). The page is now
`80c_WarmUpPointsPanel.html`, and gas-lint's `same-name` check fails on any
two files of one project with one name.

## Studio's extra characters on a returned key, 2026-12-04

From about the start of December every Flow 3 return failed as "No WarmUpQueue
row for Queue_ID …" though the row was there: Studio wrote the QueueID with
two extra characters (27 for 25; `EXACT` false against the queue's cell). The
real jobs looked unanswered, were written again, and the extra runs added to
Studio's "Couldn't start the trigger" bursts; the signal counted 330 failed
returns and 100 jobs with no answer in a day. Every harvest and count that
reads a key a flow wrote (41, 72, 34c, 69b) now reads it through 00c's
`flowKey_`, which drops quotes, brackets, backticks, spaces and invisible
characters; a list of keys is still `flowKeyList_`'s. `41d`'s
`previewFlowKeyRepair()` / `repairFlowKeyReturns()` put the newest failed
return of each job still waiting (Flow 3 for today or later, Flow 4) back
through the harvest.

## The system-text screen reads look-alikes, 2026-12-05

SPRINTS_2027-01's 5.11 (Resilience S2): the screen that keeps a pasted
feedback stamp or prompt delimiter ("[SYSTEM:", "<<<STUDENT_SUBMISSION>>>")
out of a student's words matched only plain ASCII. Tested first, 13 of 18
look-alike spellings got past it: fullwidth brackets and letters, a
fullwidth colon, zero-width characters and the word joiner, a soft hyphen,
bidi overrides and isolates, fullwidth and angle-quote "<<<", small-form and
tortoise-shell brackets, and mathematical bold letters. A model reads each as
the real token.

The screen now reads a folded copy (Unicode compatibility form, invisible
characters removed, bracket and angle look-alikes mapped), so all 18 are
caught. Text with no token comes back exactly as written; only text that
had one comes back folded with the token replaced, and stored student text
never changes. The screen moved out of 00 (at its size budget, now 43 lines
smaller) into `00f_SystemTextScreen.js`, in the three projects that screen a
student's words: the Central Ledger and both dashboards.

## Unreadable times are counted, not read as a zero wait, 2026-12-05

SPRINTS_2027-01's 5.12 (Loud Checks A1). Six places read a sheet's time
with a raw `new Date()`; a blank or garbled cell became NaN, and in a
liveness check that reads as a zero-minute wait, so a stuck row never
looked stuck. Here: `checkFlow2Liveness()` and the Flow 2 re-arm check in
37 read through `sheetTimestampMs_` (the shared parser, which also reads
Studio's text form), and the liveness report counts and logs unreadable
rows. kos-personal's two liveness checks and LeaderHub's AI-queue sweep
were fixed the same day (their own logs). The repo held 45 more raw reads
of a cell on 12-05, nearly all of times a script wrote itself; B.10 lists,
classifies and then gates them.

## _CONFIG rows no code reads are named, 2026-12-05

SPRINTS_2027-01's 5.13 (Loud Checks A2). getConfig_() reads only
SHARED_CONFIG_KEYS, part templates and the Ledger's own two rows from the
`_CONFIG` tab; any other row, a typo or a key never supported there, did
nothing and nothing said so. `ROSTER_CONFIG_ID` was one: the roster import
read it only as a Script Property. `87_ConfigTabReport.js`'s
`checkConfigTab()` names each such row by number and key, with the known key
it most likely meant (a lowercase or one-letter slip), never its value; 34c's
setup checks (every six hours) count them in the overnight signal and email.
It warns and never fails. `ROSTER_CONFIG_ID` joins the shared keys, so 52
reads a Script Property first, then the tab. A part template with hyphens
(the key's form is underscores) is one of the rows it now names.

## Agenda announcements can't vanish, 2026-12-05

SPRINTS_2027-01's 5.14 (Loud Checks A3), each found in the 11-24 agenda
audit and still true: a course cell such as "8175, 8177" matched neither
course; a row with an unreadable date or "to" before "from" was skipped
silently; the system's due lines came before the teacher's; and an overflow
cut the first line that didn't fit and dropped every line after it with no
cue. Now (67): a course cell may list several; each unusable row is logged
by row number and reason; the teacher's announcements come first, then at
most two due lines ("+N more due" for the rest); and what doesn't fit
becomes "+N more" on the slide, listed in full in the speaker notes. The
renderer marks its sample due lines SAMPLE and prints what it hid.

## One late joiner into one earlier lesson, 2026-12-05

SPRINTS_2027-01's 5.16 (Resilience U4). A student who joined after a lesson
was scheduled got its workspace only by setting `ROSTER_CONFIG_ID` and
running the whole roster import from the editor, which enrolled every other
student without one too. ⚙️ Admin Controls › Enroll a Student in an Earlier
Lesson asks for the lesson (its key, as in LessonSchedule) and the student's
account, shows what it would do, and enrolls on yes: 52's enrollment with a
new `onlyAccounts` limit, so nobody else changes. A student who already has
the workspace, sits in another course's section, or isn't in a Canvas
export is told so and nothing happens. No Script Property is read or
written.

## The signal writer's heartbeat, checked from outside it, 2026-12-05

SPRINTS_2027-01's 5.17 (Resilience R2). The plan put the check in 34c's
overnight stages, but 34c runs inside the signal writer (34b, every 10
minutes) and the overnight email is sent from 34b too: once the writer
stopped, neither would run to say so. So 34b stamps `CAS_SIGNAL_WRITTEN_AT`
on each write, and 86's morning check, on its own 6:15 trigger, adds a line
to its push when the last write is over an hour old or missing (the watchdog,
the Ledger cycle or the day's trigger time stopped it). It can't catch the
morning check itself stopping; the reader's STALE marking of the signal doc
stays the backstop.

## AI output labelled where it is read, 2026-12-05

SPRINTS_2027-01's 5.18 (the vocabulary contract, rule 3), with the wording
the operator approved. The feedback comment on a student's doc now starts
"CAS feedback (AI), " instead of "Feedback, "; the cleanup and repost tools
find a comment by that prefix, so they accept both, since every comment
posted before this keeps the old one. The Student Dashboard card's
"Last checked" line adds "AI feedback. Your teacher decides your score."
(on the same line: the page is at its size budget). The weekly parent
report says, before its closing line, "Parts of this report were suggested
by CAS, an AI system; your child's teacher reviewed and sent it." The
translated report (85) carries it, as it translates the whole text.

## Two calendar bugs the property tests found, 2026-12-05

SPRINTS_2027-01's B.2 (Loud Checks D1) added seeded property tests for the
calendar's pure functions (`calendar-properties.test.js`), and two failed:

- **A lesson before winter break had no due day.** `schoolDayBefore_`
  looked back only 14 days, and 2026-27's break (Dec 21 to Jan 1) puts the
  last school day before Jan 4 seventeen days back, so a lesson whose next
  lesson starts Jan 4 came back with no due day: no "Due tonight" on the
  agenda, no Canvas due date in the weekly cartridge, none on the Student
  Dashboard card. It now looks back 31 days.
- **A tight plan's itinerary didn't add up.** When rounding to 5 minutes
  overshot by more than the longest block could give back above its 5-minute
  floor, `itineraryFor_` left the total over the class (a plan with five
  flexible blocks in a 45-minute block came to 50). The difference is now
  taken from the longest blocks first, each down to 5. No lesson in the repo
  hit it (data-axioms S5 checks all of them); a teacher's own plan could.

## Two owner guards, 2026-12-05

SPRINTS_2027-01's B.4 (Resilience S3). `requireScriptOwner_()` (00b) lets a
blank caller through, which a trigger needs, since some run with no
signed-in user. Through the two dashboards' web apps, which run as the
teacher for the whole domain, a visitor's address can also come back blank,
and was let through the same way. `requireScriptOwnerInteractive_()` refuses
a blank caller too. The design said every web-callable admin function
should take it, but the dashboards share files with the Central Ledger,
whose triggers run some of the same functions, and the stricter guard would
stop those triggers. So gas-lint's `owner-guard-kind` decides: a function a
trigger can run (named in a string in any project, a simple trigger, or
called by one) keeps the trigger-safe guard, and every other public function
of the two dashboards takes the interactive one. 28 functions moved; 6
guarded ones stay trigger-safe because a trigger reaches them.

## Columns by header name: the Canvas roster import's tabs, 2026-12-05

SPRINTS_2027-01's B.6 (Resilience P1), its first file. `00g`'s `hdrMap_`
reads a tab's header row and returns each needed column's index by name,
without case or surrounding spaces, and throws `<tab> is missing "<header>"`
rather than fall back to a position; `hdrRow_` builds a row to write the
same way. 52 reads ClassSchedule, CanvasSectionMap and PeriodOverride
through it, and writes the last two through it, so a column the teacher
adds or moves no longer shifts what the import reads. ClassSchedule's
`active` column is optional, as a blank one always meant active.

Measured first: 52 had 8 position reads left (the design counted 35),
`kos-personal/4_Vector_Router.gs` 4 (it counted 20), and `scrRetryRoles_`
(00) already reads the TeacherMatrix through named constants (#585).
ClassSchedule is also read by position in 24, 28, 51 and 66, and its headers
are written in both 23 and 28; those are the next files.

## Columns by header name: the lesson doc's class periods, 2026-12-05

B.6's second file. `_ldocCoursePeriods_` (66), which the lesson doc and the
agenda slide (67) use to find a course's periods, read ClassSchedule by
position; it now reads it through `hdrMap_`, so `00g` joins the Teacher
Dashboard project. A blank or missing `active` still means active.

## Columns by header name: ClassSchedule's last readers, 2026-12-05

B.6's third PR. The warm-up queue builder (`getPeriodsForDay_`, 24), the
off-day retirement (24) and the year builder's teacher list (51) read
ClassSchedule through 24's position constants (`CS_*`); they now share
`classScheduleCols_` (24), which reads the header row through `hdrMap_`, and
the constants are gone. Every ClassSchedule reader in the Central Ledger and
the Teacher Dashboard now reads by name. 28's setup still writes its rows by
position, into the tab `ensureTab_` has just given its five headers, and
those headers are still listed in both 23 and 28.

## The student page's data in four steps, 2026-12-05

SPRINTS_2027-01's B.7 (Resilience P3), its first function. `_dashData_`
(13), everything `getStudentDashboardData` returns, was one 339-line
function. It moved to `13g` as four steps: `_dashReadContext_` (the Ledger,
the staging pipeline through `_dashPipeline_`, and the lookups),
`_dashBuildCards_` (the student's rows, one card each in
`_dashCardFromRow_`), `_dashEnrichCards_` (order, due dates, the next-step
line, marks, the turn-in code, part counts) and `_dashShapeResult_`. The
code moved word for word apart from reading its inputs from one context
object. 13 is 336 lines shorter and its size budget follows it down.

Equivalence was shown, not assumed: every test sandbox's
`getStudentDashboardData` result was captured before and after (64 results
across 12 test files, with timestamps and random turn-in codes masked) and
the two runs are byte-identical; two runs of the old code were first shown
to agree with each other the same way.

## The school year's first and last days, 2026-12-05

SPRINTS_2027-01's B.9. `isSchoolDay_` (00) knew weekends and days off but
not the year's ends, so every weekday after June 4 counted as a school day:
the Ledger cycle left quiet hours on summer weekdays and the 6:15 morning
check looked for an agenda and warm-ups all summer. A shared setting,
`SCHOOL_YEAR_DAYS` (`_CONFIG` or Script Properties; this year's
`2026-08-24,2027-06-04` by default), bounds it, and the morning check now
asks `isSchoolDay_` rather than only skipping weekends, so a day off is
quiet too. Summer school (June 21 to July 15) stays outside unless the
setting is widened. Until 2026-11-02 the days off counted only
`SCHOOL_DAYS_OFF`, so the calendar had to be typed twice; that note moved
here from 00's comment to make room.

## The agenda slide: units, the warm-up's icon, no Checkout Slip, 2026-12-05

From the operator's look at the rendered slide. Each block's minutes now
carry their unit ("30 min"; the two-course layout showed bare numbers under
"P1"/"P3-Odd"). The warm-up's icon is 💻, not ✏️: students answer it on the
Student Dashboard (`ITINERARY_MODES` in 00; the slide still reads a lesson
doc's older "✏️ Warm-up" label as the warm-up). 8175's Checkout Slip is gone
from the plan, the lesson doc and the slide, its 5 minutes going to the task:
every 8175 lesson had one, nothing in CAS collected or recorded the answers,
and there is no process for it (the operator: "Remove it. We have nothing
else established."). The prompt stays in each lesson's own file, and a
lesson doc made before today keeps its row, which the slide leaves off.

## Email announcements on the agenda, 2026-12-05

The operator's announcements and altered bell schedules arrive by email,
and Canvas's announcements too (as notification emails: Canvas's own API
needs a developer key the district hasn't given). `60c`, in the Family Mail
Sentinel's project because it already holds the Gmail scope, reads the mail
the teacher labels "Agenda" each hour: each subject is posted to
AgendaAnnouncements with no review, on the day it names and the school day
before or the next two school days, and a 2-hour delay, early release or
activity schedule on a named day is proposed in ScheduleProposals, reaching
SCHEDULE_DAYS only when the teacher ticks it (the operator's four choices:
a label, posted automatically, bell days approved, the Checkout Slip
removed). `setSharedConfigValue_` and `freshConfigValues_` moved from 00d to
`00h`, loaded by the Teacher Dashboard and the Sentinel, so the one writer
of `_CONFIG` serves both.

A backtest of the label's filter over the fall's mail, the same day, found
the subjects useless for bell days: they come in the principal's weekly
"STAFF Highlights" (its "Week at A Glance" named both early releases and
the activity day) and a "TODAY" email, whose subjects say nothing, while a
filter on the faculty list would have posted mostly staff business and one
subject naming a student. So a digest is no longer posted; its day lines
whose bell differs from 00's are proposed, a subject that is only a day is
not posted, and no proposal repeats a day's existing bell. The filter is
narrowed to those two emails; other announcements are labelled by hand.

## The CAS brand and the accessibility audit, 2026-12-05

The operator approved the brand package's visual identity (the Keyhole
Trellis Shield, Fraunces, Plus Jakarta Sans and JetBrains Mono, the Grounded
Solarpunk palette), not its claims or tagline, and asked for sprint 8.1's
accessibility audit with it applied. `00i_CasTheme.js` layers the brand over
both dashboards after their own CSS. The audit (`tools/cas-ccps/a11y-audit.js`,
`meta/AUDIT_ACCESSIBILITY_2026-12.md`) found the dashboards close already: the
term filter's contrast (4.05:1) and a status chip pushing the page sideways at
320 px, both fixed by the theme. It also found the package's own contrast
claims wrong: Heliotrope Ochre on the canvas is 2.36:1, not 4.5, so Ochre is
used only as a fill behind dark text or a wash. After the theme every check is
at zero, held by a test.

The same day, the brand reached every component color in both dashboards'
own files, mapped by meaning rather than hue: Ochre only for a human
checkpoint, a neutral for a student's or a machine's turn, red kept for
errors. An Ochre fill behind white text (2.6:1) in four teacher buttons and
three messages set in Ochre were caught on the way and given dark text.

Then the rest of CAS's surfaces: My Context with the same theme, the
student doc's status line (Jade for passed, Ochre text for a revision), and
the agenda deck (a Deep Canopy band, Parchment panels, Alabaster rows; its
band constant renamed AG_CANOPY). The agenda keeps Arial, since its
text-fitting is measured in it.

The agenda's band then took the emblem, as a PNG: Slides places an image
from a blob and takes no SVG, so `tools/cas-ccps/build-emblem-png.js` draws
00i's SVG in Chromium and writes `00j_CasEmblemData.js`; a test fails when the
SVG changes and the PNG wasn't redrawn. The title moved right to make room,
and its text still fits on both layouts.

## The impact record's unsupported claims (5.6), 2026-12-05

The impact page said no student data leaves the school, that students now
submit two to three drafts, that formative grading burden is eliminated, and
that the district needs no DPA or procurement. None had a source. Each now
says what the deployment supports, and the first three are retired claims in
`data/Vocabulary.json`, so the vocabulary check fails if one comes back. The
notebook guide (`meta/notebook-context/GUIDE.md`) also lost its retired
names and claims: RTP for "Knowledge Operating System", no "FERPA-scoped"
label, and the white paper's "zero-server sovereignty" marked as retired.

## Drafts per student, measured (2026-12-05)

The first claim worth making true (the retired "students now submit 2–3
drafts", 5.6): measured first. The Measures tab already counted drafts per
student, but within each week, so a lesson revised across two weeks counted
as two short ones. `69c` counts each student's lesson whole, from its first
draft to its last, per course and marking period: the mean, median and most,
and the share that revised at least once (DraftsPerStudent tab, the editor
log). A draft is a result the student got, never an error. With the
baseline (5.3) beside it, the claim can be made in numbers, or not at all.

## The configuration change log (6.4), 2026-12-06

Sprint 6.4 asked what already logs a change to CAS's settings. Only ⚙
Settings did (SettingsLog, with the teacher and both values); a hand edit to
the `_CONFIG` tab, a Script Property set in the editor, the agenda reader's
bell days and a FlowPrompts sync left no trace. `88` compares the three with
its last snapshot at each of 34c's setup checks (every 6 hours) and logs what
was added, changed or removed to ConfigChangeLog, crediting a ⚙ Settings write
to its teacher. It stores fingerprints, never values, since API keys and a
webhook URL are among the properties. The properties it watches are the ones
a person sets, generated from the code by the setup guide's scanner (`88b`):
the keys the code writes itself change every run. The sprint row named the
preflight as the writer; the setup checks were chosen because the preflight
runs on a push and a hand edit happens without one.

## The consistency and bias test (7.2), 2026-12-06

Two questions the readiness review asked of Flow 2: does it grade the same
work the same way when it sees it again, and does it grade the same work
differently in another voice? Measured first: the drift probe (39b) already
sends one fixed text a day, but only notes its outcomes. `39e` sends twelve
cases in turn, three a day: three lessons' zero-shot answers as written, and
each rewritten as a student who speaks a dialect would write it, as a
second-language writer would, and shorter (`39f`, made-up text in
`curriculum/consistency/`). Its report gives re-grade agreement per prompt
version and model, and how many milestones each voice got lower or higher
than the same work as written. The probe rows share the drift probe's
`PROBE` prefix, so the harvest leaves them alone. The sprint row also asked
for a threshold that pauses auto-delivery; nothing holds delivery today, so
the threshold only adds an overnight line until the operator sets it and
decides what a pause should hold.

## Scheduled notices, and one urgent channel (2026-12-06)

The operator wanted a channel that reaches them anywhere, and then drew
the line: the only alert loud enough to interrupt is a student who may be
in danger, tied to their duties as a mandatory reporter. That channel
already existed for family mail (60's safety push, its own ntfy topic, at
the top priority, a count and nothing else). Everything about the system
moved to two scheduled notices on school days, ntfy at normal priority and
the same text by email: the morning check at 6:15 now always sends one
(what it did, or all clear, and the overnight count), and `86b` adds 3:45
(Flow 2 today, warm-ups answered, the Ledger's trigger time, open
problems). Free, as the operator asked, until there is funding for a text
with Emergency Bypass. 7.3's row records the alert a student's work would
raise: the safety topic only, on the family push's model.

## Why warm-ups are set aside (41e), 2026-12-06

Flow 3's set-asides rose to 62.5% the week of 11-30, and 69b counts them
without saying why. Each return already carries its reason in
WarmUpFlowReturn's Error column (the shape gate's fallback to the
teacher's anchor, a suspect fabrication, a failed doc). `41e` tallies them
over the 14 days the tab keeps, per flow, with the jobs answered more than
once, and counts the morning check's fallbacks (no answer at all) apart.
It only reads. The top reason decides the fix: the prompt, the shape gate
or Studio.

## The cycle's own time, measured in parts (2026-12-06)

The school-day projection (82% on 12-06) put about 6 s a run in the
cycle's own time, outside any check or job: the largest single part, and
recorded only as one number. Before cutting it, 64 now records its parts
(the run slot, the project's trigger list, settings and state, the rest)
and shows them in showSetupStatus() and reportEvaluationHealth(). The cut
goes where a school day's numbers say the time is.

## 7.2's threshold and pause, decided (2026-12-07)

The operator chose: under the consistency threshold, new AI feedback waits
for the teacher's review instead of posting, so the teacher stays the
decider when Flow 2 is least reliable. 80% until two weeks of results are
in, then revisited. `39e` now holds 80% as its default
(`CP_DEFAULT_MIN_AGREEMENT`; `CONSISTENCY_MIN_AGREEMENT` replaces it) and
gives the hold its test (`consistencyBelow_`). The hold itself is the next
build.

## Warm-ups are practice, with a goal each teacher sets (2026-12-07)

The operator decided (D27) that warm-ups are practice: points count up to a
term goal as one formative grade, extra credit adds on top, and a student
need not answer every warm-up. They set 100 for this term, then asked that
each teacher set their own goal, to decide how tightly to measure it. The
goal is set per term in the Warm-up points panel and kept in the Ledger's
`WarmUpGoals` tab (one row per change, the latest winning; a term with none
keeps the teacher's latest earlier goal, else 100). The panel adds a Grade
column, the student sees their grade out of the goal, and the term report
prints it. Points past the goal count for nothing beyond the extra credit.

## Passed or Revise is formative (2026-12-07)

D27's second half. The high-stakes statement found that a Passed or Revise
result read as final. The result line in the feedback (doc and comment), the
dashboard's glossary for Passed ✓ and Revise, and the student guide now say
it is formative feedback that the teacher can review. The guide also says
warm-ups are practice, counted up to the teacher's goal. The operator
confirmed the goal's reading the same day: only extra credit counts past it.

## The turn-in question asks one thing (2026-12-07)

Students who passed on their first check stalled on the turn-in question.
The check asked a pass for two things (a link to another goal and a place
in their work), and the question repeated the reflection they had just
answered at Submit ("which part of your work shows this goal"). The
operator chose option B: one ask each, never the Submit question again. A
first-try pass (the Ledger's CheckCount is 1) explains the idea to someone
outside the class, in everyday words, since the student already showed it in
the lesson's terms; a pass after revising says what changed that made it
work; a Revise keeps what will change and where, since a plan needs a
place. Flow 6 judges each by its own one-thing rule (72's TIC_ASKS) and its
verdict now defers to it. The next-part and second-competency connections
are gone, with their lookups. `reportTurnInAnswers(sinceYmd)` gives the
counts by question kind, first answers apart, to compare before and after.

## Feedback waits for the teacher when Flow 2 disagrees with itself (2026-12-07)

7.2's hold, as the operator decided it: under the consistency threshold
(80%, with 20 milestones compared), each new Flow 2 result is held, not
posted. The harvest (37) marks its FlowInput and staging rows HELD, which
frees the lane, so the turnstile never times it out and the teacher is not
told the check failed. The doc's header and the student's card say "Your
teacher may be reviewing this feedback", the operator's words ("may":
the teacher is not bound to). The Teacher Dashboard shows HELD FOR YOUR
REVIEW and the overnight email counts them. Nothing releases a held result
but the teacher (`releaseHeldFeedback()`, after reading or editing it in
FlowInput); one whose student resubmitted since is superseded, never
delivered over the newer feedback.

## The name says what it is for (2026-12-07)

"Agency" can read as "AI agent", so the operator kept the Classroom Agency
System with its definition at first use: "an AI system built to protect
student and teacher agency". The vocabulary's family, teacher and district
definitions, the README, the teacher guide and the Teacher Dashboard's Terms
carry it. Students are told about the "AI feedback helper", not the name, in
their guide and their Terms panel. The tagline, "Automate the machine.
Protect the human moments.", is recorded in the vocabulary's rules.

## Does a Doc keep its feedback comments? (2026-12-07)

6.2 asked for a record of what a student was told, and the operator chose
(3A) to read it from the Doc itself if the Doc keeps it, rather than keep a
second copy of feedback text. `89`'s `checkCommentHistory()` answers that on
a scratch Doc of made-up text: one comment posted, edited, replied to and
resolved, another deleted, each read back through the same Drive API the
harvest uses. Google documents that resolved comments stay with their
replies and that an edit keeps only the latest text; the run confirms it on
the school's own Workspace before a view is built on it.

## The agenda reads from the back of the room (2026-12-07)

8.8's U1 and U2. The audit's two-course render cut a learning target
mid-phrase ("…minimum…") and set text as small as 8.5 pt. Now a cut ends at
the last whole sentence or clause that fits (a comma, a dash, before a
parenthesis); each course shows all three targets, as their "I can" cores
when the whole ones don't fit; a row shows its mode under a one-line title
when the row has room; and nothing on a slide is under `AG_MIN_PT` (10 pt),
with the bell schedule at `AG_BELL_PT` (12 pt) unless that would cost the
announcements a line. Both are candidates until the operator checks a real
slide from the back of the room. On a full day a due line can now move to
"+1 more" and the speaker notes, as A3 designed. U5 (the 8175 titles)
waits on the operator's casing decision.

## 8175's lesson titles in Title Case (2026-12-07)

8.8's U5, the operator's choice: Title Case, like the other 300 lessons. The
36 `## LESSON NN:` headings in `curriculum/lessons/8175/` are fixed at the
source (small words lowercase except first or after "(", ":" or "?"; TikTok,
USP, CHHS, SWOT, BHM, AI and PowerPoint kept), and every generated file is
rebuilt from them (55b, the unit rubrics, the demo lessons, the Canvas
cartridge, the zero-shot answers, LESSON_PARTS). The `title:` line in each
file still records its Drive doc's name, which is how the doc is found.
Ledger rows made before keep their all-caps names; `lessonNameReadable_`
(00) and the Student Dashboard's `titleCase` now show those in the same
Title Case instead of sentence case. Canvas matching was already
case-blind.

## The scheduled notices move off ntfy to Google (2026-12-07)

The last step of "making retired claims true" (12-06): the morning and
afternoon notices (86, 86b) are now one email each to the teacher (the admin
address when set), and nothing from them leaves Google. `casAlertPush_`,
`makeCasAlertTopic()` and `sendCasAlertTest()` are deleted with the
`CAS_ALERT_NTFY_TOPIC` property they used. ntfy stays for one thing only:
the Family Mail Sentinel's safety push (60), a student who may be in
danger, which is the one send outside the domain.

## The change log sees the dashboards' and the manual's settings (2026-12-07)

6.4's gap: 88 could not read another project's Script Properties. Each of
the Teacher Dashboard, the Student Dashboard and the Unified Manual now
publishes its person-set keys' fingerprints to the Ledger's
ConfigFingerprints tab from its 6-hourly `reportDeployVersion` (`88c`,
`publishConfigFingerprints_`), replacing its earlier rows; the next check
logs a change as "<project> property", so it can be up to 12 hours late.
The keys come from the same scanner as the Ledger's (88b, now per project):
read by the project's code, never written, so the Unified Manual's
wizard-written keys are not watched. The cloned sheets' projects read only
the shared keys and publish nothing. A publish that fails logs and returns;
it never stops the deploy report. Fingerprints only, never values.

## The Ledger's Script Properties, reviewed and cleaned up (2026-12-07)

The editor shows only 50 Script Properties and can't edit past that, and the
Ledger had more. `reviewScriptProperties()` (88d) counts them by use: keys
the code reads or writes by name (generated into 88b from the setup guide's
scanner, with every setting 00 resolves), families the code builds at run
time (the warm-up shadow digest's per-student marks, the pacing cache,
Covered So Far, the stages' alerts), the old `M2_RUBRIC_` cache nothing has
written since #384, and keys left from removed code (`CAS_ALERT_NTFY_TOPIC`
among them). `deleteUnusedScriptProperties()` deletes only the last two.
Family keys are counted, never listed: the shadow marks hold a student's
address.

## The property review counted the part templates as unused (2026-12-07)

The first live run named two `WORK_TEMPLATE_8177_…` keys as left from
removed code, and `deleteUnusedScriptProperties()` deleted them. They were
the Market Research Part 2 form's and the Product Pitch Part 6 deck's
template IDs: intake reads them by a name built from the lesson data
(`workTemplateKey`, through `_resolveConfigValues_`), which the scanner
can't see. 88d now counts any `WORK_TEMPLATE_…` key as in use, and lists
the in-use settings a `_CONFIG` row would hold as well. The operator puts
the two IDs back as `_CONFIG` rows (the Back Room's is one already), which
also keeps them out of the Script Properties.

## The pacing guide's cache moves to CacheService (2026-12-07)

After the first clean-up the Ledger still had 62 Script Properties, 20 of
them the pacing guide's cache (one per unit, plus an index). A cache
doesn't belong there: 31 now keeps it in CacheService for six hours, one
entry per unit and the index written last, and reads the sheet on a miss.
CacheService's 100 KB limit per value also retires the warm-up anchor's
truncation and its full-text re-read (`_getFullPacingField_`), which only a
unit over Script Properties' 9 KB could reach. 88d counts the old
`M2_PACING_UNIT_` keys and index as not in use, so
`deleteUnusedScriptProperties()` removes them: about 42 left.

## The Ledger cycle reads its settings and state in one call (2026-12-12)

The cycle's own time was 3.8 s a run on 12-07, and 2.8 s of it was "settings
and state": the job list, the last runs, errors, timing, each of the five
cycle settings and the day-off cache, each a separate Script Properties
call, plus a delete of the quiet-hours key on every run outside quiet hours
whether or not it was there. `lcPropsSnapshot_` now reads every property
once (`getProperties`) and serves those reads from memory; writes go
through; a delete of a key that isn't there is skipped; and the last runs,
errors and timing are written back in one `setProperties`. In the test's
stand-in a cycle went from 23 property calls to 10 (13 single reads to 2).
The run slot still claims and releases with single calls, so two cycles
never overlap. The setup guide's scanner now reads `setProperties({ [CONST]: … })`
as a write, so those keys stay listed as the cycle's own state, not settings
a person sets. `showSetupStatus()`'s "the cycle's own time" line shows the
live effect.

## The safety alert: retried, and an email beside it (2026-12-12)

The Family Mail Sentinel's safety push, the one alert for a student who may
be in danger, made one POST to ntfy.sh and gave up; the fixture failed on
12-07 with ntfy's "too many requests" (HTTP 429), since ntfy limits by
sender address and Apps Script shares Google's. The alert code moves out of
60 (over its size budget) into `60d_SafetyAlert.js`: a push is tried up to
three times in a run, waiting what ntfy asks (at most 10 s); each flagged
thread also sends one email to the teacher's own address through the Gmail
scope the project already holds (no new permission), with the same fixed
sentence and whether the phone alert went; a thread is marked alerted only
when the push goes, so the push is retried every run while the email is not
repeated; and `familyAlertStatus()` gives the last result. With no topic set
the email still goes. The overnight email can't report it: it is the
Ledger's, and this is a separate project whose properties the Ledger can't
read, so the alert's own email carries the failure instead (the review's Q7
replacement, adjusted).

## A part's blank template is made, not found (2026-12-12)

Two `WORK_TEMPLATE_8177_*` properties were deleted on 12-07 and their IDs
had to be looked up by hand. Each template is only a blank file of its
part's type, so `68b_WorkTemplates.js` makes it: `previewWorkTemplates()`
lists every form, slides and sheet part in PARTS.json with its template's
state (OK, not set, missing, trashed, wrong type) and changes nothing;
`makeMissingWorkTemplates()` makes a blank file for each unset one and adds
its `_CONFIG` row. A set key is never replaced. The Central Ledger takes
its Forms scope back (the operator's call, 12-12; dropped 11-22 when nothing
used it) so the blank form is made with FormApp and its email collection is
turned off, which a Drive-made form couldn't promise. The push asks for the
new scope once. Intake's `NO_WORK_TEMPLATE` mail now names the function.
Keys and counts in the log; the file ID goes only into its row.

## Flow 3's timing, measured before it is fixed (2026-12-12)

The 12-07 runs found all 10 Flow 3 answers in 14 days arriving after the
6:15 morning check, so the students got the anchor question. Two faults
look the same from there and need opposite fixes: the warm-ups reach
Studio only at 6:15 (the 3:30 build, 24, didn't make them the day before,
so the morning check built and anchored them at once), or they reach it in
time and Studio answers late or not at all (41's retries run out after
about 90 minutes). `reportWarmUpTiming()` (41f) tells them apart from
Flow3Input's send times and lesson dates and WarmUpFlowReturn's answers and
fallbacks, and ends with one sentence naming the likelier fault. Read-only;
counts and minutes. The fix waits for its numbers.

## What a student was told, read from their files (2026-12-12)

6.2's view, after `89`'s run showed a Doc keeps a resolved comment with its
replies (3A). A student's page on the Teacher Dashboard has "Show feedback
history": `90`'s `getFeedbackHistory()` reads, through the Drive API (v3,
now enabled in the Teacher Dashboard's manifest; the drive scope was already
there), the comments on each of the student's files this school year: a doc,
a deck and its feedback page, a form's or a sheet's feedback page. It keeps
the ones this account posted that start "CAS feedback (AI), " (the repost's
test; a test holds the two equal), newest first by assignment, with the
student's replies and when it was resolved. Nothing is copied or written.
What Google doesn't keep is said on the panel: an edit's earlier text, a
deleted comment's text, and held feedback (39g), which was never posted.
It reads on request, not on load (one Drive call a file, 20 s at most), and
`63` joins the Teacher Dashboard for its comment link rather than a copy.

## A talk about feedback, not another typed message (2026-12-12)

6.1 was designed (12-09) as "Ask my teacher to review": a button with an
optional typed note, a teacher's typed line back, statuses Sent, Seen and
Done. The 12-12 review found a typed note could disclose harm without ever
passing 7.3's tripwire. The operator then changed the design on two counts:
there has to be enough friction that students don't abuse it, and it should
end in a face-to-face talk, not another typed message. Their choices: offered
from the second Revise, 3 per marking period, one open at a time, a fixed
reason.

So `91b`'s card on a work that came back Revise at least twice says "Talk to
my teacher about this feedback", with three fixed reasons and no text box.
The server checks the rules under a lock against the signed-in student's own
Ledger row (13's `findOwnLedgerRow_`) and appends a `TalkRequests` row
(`91`). The Teacher Dashboard's Talk to list (`91d`, `91e`) shows the
teacher's own students oldest first; Talked writes a fixed outcome (the
feedback stands, was wrong, reteach) and a Concern flag once. The morning
check counts open requests with no names; 57 holds the tab as working data
until D-B. With no typed text either way, nothing here needs the system-text
screen or the tripwire. The weekly counts into Measures, in the sprint's
scope, wait until there are rows to count.

## The safety push signs in to ntfy (2026-12-12)

The operator's fixture run on 12-12 went through only on its third try:
ntfy.sh limits anonymous pushes by sender address, and Apps Script shares
Google's. `60d` now sends an ntfy.sh access token when
`FAMILY_ALERT_NTFY_TOKEN` is set, so ntfy limits by the account. A token
ntfy refuses (401 or 403) is dropped for that push, which goes at once
without it, so a revoked token can never silence the alert; the status
says which happened, and never holds the token. The same run found the
other half on the phone: an iPhone Focus that doesn't allow ntfy delivers
the push silently, so the setup guide now says to allow it in every Focus.

## The live data checked for what can't be true (2026-12-13)

7.5, Loud Checks B2. `92`'s `checkDataAxioms()` reads the Ledger's calendar
and schedule tabs and the resolved settings, and names each row that can't be
true, by tab and row: R1, a LessonSchedule start that can't be read, two
lessons of a course on one day, a start on a day without school, a due day
before the start; R2, a day off that can't be read (a weekend one is a
warning: it changes nothing); R3, a called day (SCHEDULE_DAYS) or an early
release that isn't a school day, or names no schedule; R4, an agenda
announcement the agenda can't use; R5, 87's ignored `_CONFIG` rows, as
warnings. It reads LessonSchedule itself, since 00's reader skips a row
whose date doesn't read, which is the silence this check exists to end. 67's
row rule moved into `agendaAnnouncementRow_`, so the agenda and R4 apply one
rule. The nightly rollout logs one line and can't be stopped by it: report
only for two weeks, then the operator decides whether the hard ones (a start
on a day without school, a due day before its start) stop the rollout. R6
(one workspace per student and assignment) is not built; it would read the
whole Ledger every night.

## Talks about feedback, counted by week (2026-12-13)

6.1's last piece. `91f`'s `talkMeasures_()` runs with 69's weekly report and
rewrites a TalkMeasures tab: per week and course, the requests (by the week
asked), the ones still open, Flow 2's Revise count beside them, the talks (by
the week talked), the median days from asking to talking, and the fixed
reasons and outcomes. A request needs two Revises first, so requests per
Revise shows how much of the work sent back led to one; "the feedback was
wrong" is the pilot's incident count. It is a tab of its own, not columns in
Measures: Measures is one row per Flow 2 week and course, and a talk is
counted twice (asked, then talked), often in different weeks. Counts only,
in the teacher's Ledger; the administrator's view (6.3) is where small cells
get suppressed.

## Two counts that were wrong in the live logs (2026-12-13)

The operator's 12-13 logs showed two numbers that the code, not the system,
got wrong.

- **Warm-up timing (41f) said Studio answered none of 271.** Studio
  wraps QueueIDs in quotes or invisible characters, and 41f compared them
  raw, so no answer matched its job. It now cleans both sides with
  `flowKey_` (00c), reads only Flow 3 rows, and counts the jobs found
  only inside one answer that lists several QueueIDs (`flowKeyList_`):
  Flow 3 bound a Full list, which the harvest sets aside. When half the
  jobs or more are like that, the reading says to set Studio's step to
  Repeat for each. Rerun `reportWarmUpTiming()` after the push for the true counts.
- **The harvest ran every minute with nothing to do.** Setup status
  showed `harvestFlowInputResults` ran 251 times in a day with its check
  finding work each time. Its gate (37, `flowInputHarvestHasWork_`)
  counted any EVALUATED FlowInput row, and the drift probe's and the
  consistency cases' rows stay EVALUATED on purpose, for 39b and 39e to
  read. The gate now skips probe rows. It also counts RELEASED rows
  (39g's "the next harvest delivers it"), which only ran before because
  the probe rows kept the gate true. The Ledger's daily trigger time
  was at 81% of its budget; this is the first cut.

## Flow 2's model name is no longer asked for (2026-12-13)

The setup status warned that StudioConfig named no model for Flow 2's Ask
Gemini step. Studio doesn't show a version: the operator found only
"Gemini", which is also all the stamp's `RUN_INFO` reports. A name that
never changes is noise, so `studioConfigLine_` (39b) no longer warns about
it; the Model cell stays, optional. StudioConfig still records changes in
Studio and warns when the record is over 14 days old. A silent model change
is caught by the drift probe's stamp, outcomes and shape. The prompt's
`"model"` field stays, since removing it would change the prompt version
and make the probe report a change that isn't one.

## One verdict after a push (2026-12-13)

Q9. After a push the operator ran six checks from the Routine Checks
sidebar and read each one, and a push whose check was skipped looked like
one that passed. `afterPush()` (35b) runs the read-only ones in order and
logs one verdict, PASS or ATTENTION, naming each check that needs a fix
and the function that fixes it. The checks are the triggers, the setup
checklist, the day's trigger time, the Ledger's columns, the flow prompts,
the build spec, and whether the other projects still publish their
settings' fingerprints. It leaves out the two after-push steps that write:
the preflight (its tab) and the deploy report (GitHub). `showSetupStatus()`
became a log over `setupStatus_()`, so `afterPush()` can read the status
without printing it. The verdict is kept in `AFTER_PUSH_LAST` with the
pushed commit, and the 6:15 notice says when the commit 43 names has no
verdict, or an ATTENTION one.

## The safety push in the overnight email (2026-12-13)

Q7, as the 12-12 review replaced it. The safety push failed with HTTP 429
on 12-07, and the only sign was in the Family Mail Sentinel's own
properties, which the Central Ledger can't read. The Sentinel now copies
its last alert to one row of the Ledger's `SafetyAlertRecord` tab every
run, when it changed or hourly (`publishSafetyAlertRecord_`, 60d), and the
overnight email (34c) says it through `safetyAlertLine_` (60e, in both
projects). A failed push in the last 24 hours is a problem line, and so is
a Sentinel that has reported before and hasn't for 3 hours: a safety channel
that stops is told the next morning without a daily test message. The
handoff's earlier pushback (the line "wasn't possible") assumed the Ledger
had to read the Sentinel's properties; the copy is the same move as the
dashboards' fingerprints (88c).

## The guardrails named (2026-12-13)

SPRINTS_2027-02 9.3, the operator's go on 12-13. A division reviewer could
not see CAS's guardrails as controls: they were a screen in 00f, a gate in
41 and a threshold in 39e, readable only as code. Admin Controls ›
🛡 Guardrails (93) shows each one from a list (93b): what it does, what it
protects against, each setting's value now, its default, who changes it and
where, and its last change in ConfigChangeLog. It is a dialog in the
Ledger, not a panel in the Teacher Dashboard, which is over its size
budget (the design's 12-12 review). Two of the three guardrails' settings
are code constants, not settings, so their change history is a push and
this file, not the log; only the hold's agreement threshold is a Script
Property. Each guardrail's code carries a `GUARDRAIL: <id>` comment, and a
test fails on a marker with no row, so a new guardrail has to be named.

## The direct-Gemini path removed, and outbound hosts linted (2026-12-13)

SPRINTS_2027-02 9.1, the operator's go on 12-13. An outside review had
added `15c`, an opt-in path that sent Flow 2's prompt, student text
included, straight to the Gemini API with a key in a Script Property. It
was never wired in and was parked in D16, but while it existed the claim
that student text never leaves Workspace for a model rested on a promise.
The call, its mode switch (`EVALUATION_MODE`), its key and the prompt
builder only it used are deleted; the result parser and evidence writer
that 37's harvest calls are now `37b_Flow2Evidence.js`. gas-lint's new
`outbound-host` check makes the claim checkable: every `UrlFetchApp` call
in a deployed file must be listed in `tools/gas-lint/outbound-hosts-allow.json`
with the host and why it carries no student text, and a URL built at run
time is listed by the expression that builds it. Its first run found 12
calls in the three systems; the 11 that remain are listed.

## The guardrails card, and the screen's test cases (2026-12-13)

SPRINTS_2027-02 10.2. `cas-ccps/docs/compliance/GUARDRAILS_CARD.md` says in
plain words what the guardrails stop, who changes each, what they don't
stop, and what a student or family can ask for. It is generated from 93b's
list, the one the 🛡 Guardrails view reads, so the two can't disagree. The
attack cases (instructions hidden in an answer, prompt delimiters,
look-alike spellings, a second language, a marker split up) are made-up
text in `tools/cas-ccps/guardrails-screen-cases.json`, run through the real
screen in CI and never sent to the model, as the 12-12 review asked. A
case may pass the screen only by naming what else stands in its way. The
first run found four the screen could catch and doesn't (a Cyrillic
look-alike letter, a marker split by a line break or spelled out with
spaces); they are marked as gaps, and the screen is unchanged until the
operator decides.

## A pause switch per flow (2026-12-13)

SPRINTS_2027-02 13.3. Before, the only ways to stop an AI flow were to
remove its trigger or unset its configuration, and neither told anyone.
Now `FLOW_<n>_PAUSED` = `all` in the Ledger's `_CONFIG` pauses Flow 2
(feedback), 3 (warm-ups), 4 (warm-up scoring) or 6 (the turn-in check):
nothing new is sent, what was already sent is harvested, and waiting work
goes once the row is cleared (`00k_FlowPause.js`). The queue watchdog
would have timed a paused flow's warm-ups out after an hour, so it skips
them; a paused Flow 3 reuses the 6:15 morning check's fallback, so
students get the teacher's own warm-up. A student whose work waits reads
"AI feedback is paused; your teacher will look at your work.", the line
the operator approved; the Teacher Dashboard's lights say paused rather
than red, and the morning notice names each paused flow. Only `all`
pauses: no flow's gate knows a row's course cheaply, so a course list is
reported as not a pause rather than half-applied.

## What a lost school day would move (2026-12-13)

SPRINTS_2027-01 7.7, X3. The discovery audit of the planning tools
(`archive/2026-27-Q2/meta/AUDIT_CURRICULUM_PLANNING_2026-12.md`) found that adding a snow day
re-dates nothing and reports nothing, so a teacher can't see what it does
to the schedule. `pacingWhatIf_` in 56 answers it without writing: it fixes
each lesson's length under the calendar as it is, re-dates the course
without the lost days when pacing is on, and lists the starts and due days
that change, flagging a lesson that starts on a lost day, one due before it
starts, and one pushed past the year's last school day. It builds on 56's
own `lessonPacing_` as well as 00's `lessonDueDay_`, which the design named
alone: with pacing on the starts themselves move, which `lessonDueDay_`
can't see. Nothing calls it yet; the 📅 Lessons panel is the place.

## Held feedback released from the Teacher Dashboard (2026-12-13)

The 7.7 dashboard UX audit's defect 1 (`archive/2026-27-Q2/meta/AUDIT_DASHBOARD_UX_2026-12.md`),
fixed on the operator's word the same day. A Flow 2 result held by 7.2's
hold showed on the dashboard as a turn-in review: "Waiting for your
review" and a Review Submission button whose modal said the work had
passed every check, then refused to save. The only release was
`releaseHeldFeedback()` in the Ledger's editor. Now a held row has its own
look and words ("Feedback held for you"); its Read and release button opens
a panel (39j) with the result as it came back and Release, which marks the
FlowInput row RELEASED for the next harvest, for this teacher's own work
only (39i). The rows' reader and release moved from 39g to 39h, which both
projects load, so the editor and the dashboard release the same way; the
dashboard finds FlowInput's columns by header name, since it doesn't load
37. Editing the wording before release stays in the FlowInput cell, which
the panel names.

## The roster reads the newest export of each course (2026-12-13)

The 7.7 student-accounts audit's defect 1 (`archive/2026-27-Q2/meta/AUDIT_STUDENT_ACCOUNTS_2026-12.md`),
fixed on the operator's word the same day. The roster was the union of
every Canvas gradebook export in the folder, so a student who had left
stayed on it while any older export still listed them, and the nightly
rollout kept making and sharing their new lessons. `_criFindExports_` now
keeps the newest export of each Canvas course, the course taken from
Canvas's own file name (the part after "Grades-", a Drive copy's " (1)"
ignored), and logs how many older ones it skipped. It doesn't group by the
CAS course code in the name: if each period is its own Canvas course,
that would drop every period's roster but one. A student who left now
counts as not in Canvas; their existing rows stay as they are, since what
leaving should do is still the operator's decision (the audit's defect 2).

## The late-joiner menu takes a lesson in parts (2026-12-13)

The 7.7 student-accounts audit's defect 3 (`archive/2026-27-Q2/meta/AUDIT_STUDENT_ACCOUNTS_2026-12.md`),
fixed on the operator's word the same day. Enroll a Student in an Earlier
Lesson looked up the whole lesson's Config ID, but a lesson in parts is
LIVE only part by part, so "8175-L15" stopped with "No LIVE assignment" and
nothing said to type a part's key or how the later parts would come. Now a
lesson in parts enrolls the student in each part in one go, the way the
nightly rollout does: Part 1 shared, the rest made locked for
`unlockReadyParts` to open. Per part, one call to `enrollCanvasRoster_` with
`onlyAccounts`, so a second run makes only what the first missed. A lesson
students already have whole stays whole (`lessonUsesParts_`), as in the
catch-up. The bare-ID defect (5) is left for its own change.

## The late-joiner menu takes a bare student ID (2026-12-13)

The same audit's defect 5, fixed on the operator's word the same day. The
menu only lower-cased the account, so a bare seven-digit ID matched no one
and said the student wasn't in any export, sending the teacher to export
again. It now reads what's typed through `canvasLoginAccount_` (00), the way
the roster reads the export's SIS Login ID.

## A student doc that couldn't be shared is retried (2026-12-13)

The same audit's defect 4, fixed on the operator's word the same day. When
Drive refused to share a new doc with its student, intake only logged it
and wrote the row ACTIVE, so the student had a card for a doc they couldn't
open and no count anywhere said so. Now the row's Notes carries
`INTAKE_NOT_SHARED_NOTE` (00c), `intakeStudent_` returns `shareFailed`, the
roster counts it, and the late-joiner menu says it. The nightly rollout
then retries every such row, whatever its lesson (step 1b, a SHARE_RETRY
row; a PROBLEM row while it still fails), and clears the note once the
share works. The row stays ACTIVE rather than going SCHEDULED: the release
step retries SCHEDULED rows only for tonight's lessons, and SCHEDULED is
also how a later part's locked copy waits, so the note, which only an
ACTIVE row carries, is what tells the two apart. The operator chose the
automatic retry over leaving it to the teacher.

## A student can be unenrolled from a course (2026-12-13)

The same audit's defect 2, on the operator's decision the same day: an
unenrolled state that keeps the records and leaves the nightly rollout,
set by the teacher, never by the export. Admin Controls › Unenroll a
Student from a Course (52) writes one row to the Ledger's `Unenrolled` tab,
account and course; 52c reads it. No Ledger row changes status: a new
status would have reached every reader that filters on it (19 files), and
a SCHEDULED row's status is also how a locked part waits. For that course,
enrollment skips the student (`UNENROLLED`), the nightly release and the
share retry leave their rows alone, part unlocks and the held-part alert
pass them by, and the warm-up list leaves them out. The Teacher Dashboard
still shows their work, with an Unenrolled label beside the name (07 and
its page, line for line, since both are at their size budgets).
Re-enrolling deletes the row. The ENROLL row now counts the course's
students missing from the newest export, the cue to unenroll; it used to
count every course's, and only in the execution log.

## The student-accounts audit's wording and docs (2026-12-13)

The 7.7 student-accounts audit's defects 7 to 13, on the operator's word
the same day. Re-Send Student Document Link shows the newest ACTIVE
lesson this school year, not the first matching row (usually the oldest),
and its header no longer claims it writes into the doc. The Student
Dashboard counts only rows the student can see when it decides between
"nothing this marking period" and "nothing yet", so a student whose only
doc is made ahead isn't told their earlier work moved; the "nothing yet"
text says a first lesson appears the night before it starts. The no-template
email and the README name the Master Student Template's scripts as 00, 01
and 45. The setup guide's step 9 names `ROSTER_CONFIG_ID`'s `_CONFIG` row
and the late-joiner and unenroll menus; step 10 says the test account must
be a seven-digit ID at the student domain, really enrolled in Canvas. The
runbook gains "Students joining and leaving" and "The end of the school
year", which clears `PeriodOverride` and the new `Unenrolled` tab; the
data map lists `Unenrolled`. Defect 8 had gone with #753.

## Two tab names into TABS (2026-12-13)

The student-accounts audit's defect 14. `CanvasSectionMap` and
`PeriodOverride` moved to 00's `TABS`; 52's two constants are gone, and the
setup-status test pins the checklist's name to `TABS`. To keep 00 within its
size budget, the Module 5 comment in `TABS`, which described fallbacks no
longer in 30, was cut to its heading (budget lowered to 2862). Defect 6, the
intake form's duplicate check, was dropped: the operator said the same day
that no one uses the form, so it is being retired instead.

## The intake form retired (2026-12-13)

The operator said no one uses the student intake form: students are
enrolled from Canvas gradebook exports (52), and the nightly rollout shares
each doc. So the form went instead of getting the student-accounts audit's
defect 6 fix (a duplicate check). `18_FormSubmitDispatcher.js`
(`dispatchFormSubmit`, `installFormSubmitTrigger()`) is deleted; `02` loses
`onFormSubmit_Intake` and its rejection emails, keeping `intakeStudent_`
for the roster import, the rollout and the late-joiner menu; the Unified
Manual's setup wizard no longer makes a "Student Registration" form, sets
`INTAKE_FORM_URL` or shows "Register a Student"; and the activation email
says the roster gives each student their doc. The form's account tests
moved to `intakeStudent_`, and a test holds the Ledger project to no
form-submit handler. Live: delete the `dispatchFormSubmit` trigger on the
Central Ledger, and the Student Registration forms (and any response tab
they wrote) if they exist.

## Fixes from the 12-13 runs (2026-12-13)

Three things the operator's first runs after the 12-13 push showed.
`showGuardrails` (and every Admin Controls dialog) failed: the Central
Ledger's and Unified Manual's manifests listed their scopes explicitly and
none was `script.container.ui`, which `showModalDialog` needs; both now
carry it (the deploy report's scope lists and the setup reference follow).
The master student template, also a `getUi()` caller, was left alone: each
student's doc would have to be re-authorised. `previewRosterEnrollment`
counted 6 students in no Canvas export but, by design, logs no accounts;
the Unenroll dialog now asks for the course first and lists them there
(`rosterLeftAccounts_`), since a dialog isn't pasted into sessions.
`checkDataAxioms` reported 15 R1 violations, all on lessons already
started; R1 now checks only lessons starting today or later, keeping the
earlier ones as neighbours for the due days.

## A returned key keeps only key characters; the timing report reads Studio's side (2026-12-13)

After the 12-13 push, with both the harvest's and 41f's key cleaning live,
`reportWarmUpTiming()` still counted 291 warm-ups sent and none answered.
The 12-04 fix had assumed Studio's two extra characters were straight
quotes or invisible characters; which ones they are was never recorded,
and its test tried only those. `flowKey_` (00c) now keeps only letters,
digits, hyphens and underscores, the characters every key the code writes
is made of, so curly quotes or anything else Studio adds go too; 41d's
repair then picks up the returns that failed on such a key. The timing
report gains a line on what Studio wrote in the window (its Flow 3 rows,
empty answers, keys matching no warm-up, and the characters around the
keys by Unicode code) and readings for each: Flow 3 not running, RawOutput
unbound, or QueueID unbound.

## Packaging step 4's prep: another install's Canvas links, and the install order rehearsed (2026-12-13)

The operator confirmed packaging is resumed and asked for step 4's prep (a
sandbox install from the guide alone). Setup guide gap 4: every Canvas
assignment links the operator's Student Dashboard, both in the committed
cartridges and in 79b, which the Ledger's weekly cartridge (79) is built
from, so another install's weekly cartridges would have sent its students to
the operator's dashboard. `build-canvas-cartridge.js --student-url <url>
--out <folder>` now builds an install's full cartridges outside the
committed ones, and 79 puts the install's own `STUDENT_DASHBOARD_URL` in
place of the link 79b was built with (`CANVAS_CARTRIDGE_DASHBOARD_URL`),
saying so when it is unset. Gap 2, the first install's order, was rehearsed
in the test sandbox with Drive, Sheets formatting and Forms stood in for:
the wizard's admin half does what step 2 says; its teacher half builds the
review form's competency and lesson-unit dropdowns before step 6 imports
the course data, so they get placeholders, and Re-Run Setup resumes past
them. Whether that form is still used is left for step 4.

## A lesson's length asks before it re-dates the course (2026-12-13)

The curriculum planning audit's one high defect: with pacing on,
`setLessonDays` (56) wrote the new length and re-dated the course without
asking, against the file's rule that every writer asks first. After a day
off had been added, one length change also moved the lessons before it
(the audit's run P3: three lessons moved a day each; a start already
past can move, and the due dates shown with it). It now does what `setCoursePacing`
does: without `confirmed`, it previews the re-dating and, when any date
would move, returns the confirm and writes nothing. The confirm lists every
move, the edited lesson's own included, since that one moves only when the
calendar changed, and says so when a lesson up to this one moves. The 📅
Lessons panel (56b) asks with it and, when declined, puts the box back. A
length that moves nothing, or a course without pacing, saves as before.

## Check Canvas refuses an export that lost its zeros, and says when its folder scan stopped (2026-12-13)

The submission check audit's first two defects. #2: a gradebook export
opened and re-saved in a spreadsheet app loses the leading zeros of its
student IDs, and Check Canvas then read it as valid: every file "not on the
roster", or a student's own code "someone else's". `tccParseExport_` (74)
now refuses an export with any all-digit SIS Login or SIS User ID that
zeros in front would make a student ID, and says to export again without
opening it. 52's roster import reads the same exports and was left as it
is: whether it should skip such an export or stop is the operator's call.
#1: the folder scan stops at 500 files in Drive's order, so the newest ZIP
could go unlisted with "No ZIP yet". The audit's first fix, listing only
ZIPs and CSVs by query, was not built: Drive's title search matches only
the start of a word and a CSV's type varies by computer, so the query
could miss the very file. The scan stays whole, and the panel, the editor
run and 52's log now say when the cap stopped it.

## Check Canvas: the rest of the submission check audit (2026-12-13)

Defects #3 to #10. An empty ZIP (or one holding only folders or `__MACOSX`)
is refused instead of writing a blank upload file and a run row. A ZIP
whose every file is not a text entry warns that it is likely the wrong ZIP.
The panel and the report count the students on the export whom no file
matched, so the report can say some didn't submit; the count is left out
when the run stopped early, since the unread files would be counted. A
zero-width space inside a code is ignored. The outcome labels are kept once,
in 74, and sent with the result. The wording: 74's header names the guard
it calls, the delete step names the computer's Downloads folder too
(Canvas saves the ZIP there first) in the panel, the feature doc, the FERPA
map and the teacher guide, and the feature doc says the panel offers the
newest files for the teacher to pick.

## The lesson doc, the agenda and the lesson builder count only school days (2026-12-13)

The curriculum planning audit's #4, #5 and #8. The lesson doc's meetings
(66's `_ldocMeetings_`, which the agenda's "Day n of m" and its next slide
day use) and the nightly lesson builder (51) each read weekends and the
NoSchoolDays tab themselves, so a district day off set in `SCHOOL_DAYS_OFF`,
or a day past `SCHOOL_YEAR_DAYS`, counted as a class meeting (the audit's run
P2 listed one of each). Both now ask 00's `isSchoolDay_`, the rule pacing
already used; 51 still seeds the tab first and still records such a day as
`NO_SCHOOL`. The comments and the feature doc that said "weekends and
NoSchoolDays" now name the whole rule.

## Teacher Dashboard wording from the dashboard UX audit (2026-12-13)

Four small fixes (#6, #9, #10, #11). A pending-review row and the toast
after saving a score name the score as the review dialog does ("3 —
Solid"), not "3/5". "Haven't submitted yet" counts only rows that are not
checked and have no checks, so a row checked before SubmissionTS was
recorded no longer counts. The lesson-draft states no longer name a Claude
session or a PR: a submitted draft "is imported this evening", an accepted
one "goes live after the next update". A timed-out row's reason gives the
email's steps itself: wait, since the check restarts on its own, and after
an hour have the student press Submit for Feedback again.

## Five audit decisions the operator made (2026-12-13)

The operator decided the open questions of three December audits, each as
recommended:
- **Roster import (submission audit #2).** An export whose IDs lost their
  leading zeros is skipped by 52 for the run, as 74 refuses one. The PROBLEM
  row, the enrollment message and the Unenroll dialog say so, and no one
  counts as left while an export is skipped, so a bad file can't list the
  class as gone. Both read 00's `studentIdLostZeros_`.
- **Holds (curriculum audit #3).** A held lesson is still taught on its
  dates (55), so it counts for due days everywhere: 66 and 67 dropped their
  `!r.hold` filter and agree with the dashboard and Canvas. The lesson doc
  and the agenda's speaker notes name the hold; the projected slide doesn't.
- **Pause lines (dashboard audit #2).** While Flow 6 or Flow 4 is paused the
  student reads "Turn-in checks are paused; your teacher can give you a
  code." or "Warm-up scoring is paused; your answer is saved." (00k), not
  "Checking your answer…" or "Being checked". The demo reads no switch.
- **Class heading (dashboard audit #8).** "Period 3, odd days · <course> ·
  <teacher>" (13g's `dashClassHeading_`), not the Drive folder label.
- **News banner (dashboard audit #14).** It clears when the student clicks
  in a card it names, and has a ✕.

## Two curriculum audit cleanups (2026-12-14)

The curriculum planning audit's #6 and #7. `seedWarmUpPlan` (55) checked
column 7 of WarmUpPlan, which is LessonSchedule's `release` column, and wrote
"release" there on a re-seed; WarmUpPlan has four columns, so the branch is
gone. A live tab that already has the stray header keeps it, read by
nothing. The lesson doc (66) and the agenda (67) had their own LessonSchedule
reader from before 00's `lessonScheduleRows_`; they read through 00's now,
so there is one reader of that tab.

## The 📅 Lessons panel shows dates a day off left out of step (2026-12-14)

The curriculum planning audit's #2. With pacing on, a day off added to
`NoSchoolDays` or `SCHOOL_DAYS_OFF` after the dates were set left PACING
dates where they were, and nothing said so until the next edit in the panel
moved them. Now loading the panel re-runs the pacing for each paced course
without writing (56's `lpAddPacing_`), and when dates would move, it names
them and offers **Update the dates**, which asks first. Nothing re-dates
itself (the audit's suggestion; the operator can still decide otherwise).
`pacingWhatIf_`, which answers "what if this day were lost", stays unused:
the panel's check is the pacing under today's calendar.

## The Teacher Dashboard's render fixture draws the waiting strip (2026-12-14)

The dashboard UX audit's #7. `render-teacher-dashboard.js` answered
`getWaitingStrip` with `waiting: []`, an old shape; the page reads `over` and
`waitingCount`, so the strip threw and was never drawn, and neither the
layout test nor the accessibility run (8.1) ever saw it. The fixture now
has 07's shape (two students over the limit, a red feedback light), and the
render measures `waitStrip`, so the layout test fails if the strip stops
drawing. The rerun found the strip's Show button under 44px on a phone; it
joined the page's 44px list. axe, the focus walk and reflow: 0 on every page.
The layout baseline's first student row moved down by the strip's height.

## The Teacher Dashboard says when a Refresh fails (2026-12-14)

The dashboard UX audit's #5. A ↻ Refresh that failed while a cached copy was
on screen did nothing visible: the footer kept "Last refreshed" with the old
time. It now reads "Couldn't refresh. Showing what loaded at <time>. Press ↻
Refresh to try again.", with the server's reason when it sent one, as the
Student Dashboard has since the 10-22 audit; the next good load puts "Last
refreshed" back. The footer is a polite live region, so a screen reader
hears it. Two comment blocks above `loadData` were shortened to pay for it.

## The talk list keeps up during class (2026-12-14)

The dashboard UX audit's #3 and #13. The Teacher Dashboard's talk list, the
"Where the class is shakiest" card and the done-for-you line each loaded once
per visit, and ↻ Refresh reloaded only the student list, so a student who
asked to talk during class didn't appear. A failed talk-list load did
nothing, which looks like no one asked. Now each panel listens for ↻ Refresh
clicks itself (07's page, at its line budget, is unchanged). The talk list
also reloads every 5 minutes while the page is in view, says when a load
fails and keeps the list it had, and after the last student is marked Talked
it stays to show the "Marked" message until the next load. The shakiest card
keeps what it showed when a reload fails; the done-for-you line is replaced,
not repeated.

## The waiting strip says how fresh it is (2026-12-14)

The dashboard UX audit's #4. The Teacher Dashboard's waiting strip asks once
a minute; a failed call only backed off, so the last strip ("No one waiting
for a check") stayed up with no time on it, and the server's `checkedAt` was
never shown. The strip now ends "As of <time>", and after a failed or
refused check, "Couldn't check the queue just now; last checked <time>. It
tries again by itself." A first check that fails says so instead of leaving
the strip hidden. The strip's script moved out of 07's page (at its line
budget) into `07b_WaitStripPanel.html`, included where the other panels are;
07's page is 92 lines shorter.

## The talk list in the brand palette (2026-12-14)

The dashboard UX audit's #12, built smaller than proposed. The talk list was
still Google's yellow; it is now the theme's Ochre wash, like the
shakiest-concepts card below it. The yellow had slipped past the theme test
because the test didn't scan five dashboard panel files (07b, 80c, 90b, 91c,
91e); it does now. The audit also counted the Google greys as off-brand. They
are the dashboards' neutrals (about 110 uses across both pages), which the
brand pass of 2026-12-05 kept on purpose, and the status filter bar matches
the roster filters beside it. Moving the neutrals to theme tokens is its own
pass, not part of this fix.

## An Open button on the talk list (2026-12-14)

Asked by the operator. Each student on the Teacher Dashboard's talk list
now has an "Open document ↗" button beside their name, so the teacher can
open the work the student asked about before the conversation. The label
matches the class list's row (Open slides, form or sheet for those kinds of
work), and the button is 44px tall on a phone like the dashboard's other
controls. It replaces a small "their work" link that sat in the middle of
the line. `getTalkList` (91d) now also returns each request's work type. A
link that isn't Google Drive, or a request with no work file, shows no
button.

## The UX reference describes today's system (2026-12-14)

The dashboard UX audit's #15. `docs/USER_EXPERIENCE_REFERENCE.html` still
walked through the original Module 1 design (the Teacher Manual's setup
wizard, rubric upload forms, the feedback zone in the document, the folder
tree), under a 2026-10-23 note that summarized what had changed. The
Admin, Teacher and Student sections are rewritten around today's
dashboards: lesson dates and Hold, the overnight rollout, the morning check,
the waiting strip, the talk list, held feedback, turn-in codes, and the
pause switches. They point to the quick starts for the steps. Document
Anatomy is now the student document as `stampDocument_` makes it; Folder
Structure, which only described the old design, is gone, with its CSS; the
Full Pipeline is kept. It was rewritten rather than archived because it is
one of the user-guide notebook's four sources. The old sections are in git
history. Not done here: the teacher reference guide and quick start don't
yet mention the waiting strip, talk requests or held feedback.

## The teacher guides catch up (2026-12-14)

The follow-up to the UX audit's #15, asked by the operator. The teacher
reference guide and quick start didn't mention the waiting strip, the talk
list, held feedback or the pause switches, though teachers see all four.
They do now:
- the reference guide has a paragraph each in Your Dashboard, a "Feedback
  held for you" badge in Understanding Status, and three new rows in When
  Students Have Problems;
- the quick start has a fourth morning-check step and three Quick Reference
  rows.

Both still told teachers that students turn in by pasting the document's
link, and the reference guide that the dashboard "doesn't update by
itself". Those are corrected to the turn-in code and to the two panels that
refresh themselves.

The guides' "Words You'll See" said they were the same list as the
dashboard's ❓ Terms. They had drifted: five terms were missing and one
meaning was out of date. Four terms are added to the Terms list (`00d`):
Waiting strip, Feedback held for you, Paused on purpose, and Talk to. Both
guides now carry that list word for word, and `dashboard-plain-words.test.js`
fails when they differ.

## The talk list's controls styled (2026-12-14)

Asked by the operator. The talk list's Hide and Talked buttons, the
student's name, the outcome menu and the Concern box were the browser's
plain defaults. They are now in the brand palette. The panel gets its own
`<style>` block in `91e` (as the held-feedback panel does, since 07's page is
at its size budget), and its inline styles move into it:
- the name reads as a link;
- Open document ↗, Hide and the outcome menu are outlined;
- Talked is filled, as the step that finishes a request;
- each student is separated by a rule;
- every control is 44px tall on a phone.

## The dashboards' greys as theme variables (2026-12-14)

Asked by the operator; the pass the talk-list entry above set aside. The
dashboards' neutrals (Google's grey scale: #202124 down to #f8f9fa) were
written out about 180 times across 13 files. The 163 in CSS declarations on
pages that carry the theme are now 00i's `--neutral-900` … `--neutral-50`,
with the same values, so a change of shade is one place. What stays raw is
where a variable can't go: the student guide's drawings of Google's own
screens (SVG attributes), one JS color value, comments, and the two pages'
own `--text-secondary` definitions. Off the dashboards, the greys in Google
Docs and the Ledger's sidebar are untouched.

How it was shown to change nothing: every element's computed colors (with
::before and ::after) on both dashboards' made-up pages are identical before
and after, and putting each hex back for its variable gives the old files
byte for byte. `cas-theme.test.js` now fails on a raw grey in a themed
file's CSS.

## The dashboards' greys in the brand's warm neutrals (2026-12-14)

The operator chose option B ("Parchment") from three rendered side by side:
today's Google greys, the same greys tinted toward Deep Canopy, and this
one. The nine `--neutral-N` values in 00i change and nothing else:
- the text steps lean toward Deep Canopy (900 is Deep Canopy itself);
- lines and fills come from Sunlit Parchment (100) and Warm Alabaster (50);
- the two lightest line steps are warm tints between them.

The darker fill broke one pairing. Weathered Loam text (`--text-secondary`)
on Sunlit Parchment is 4.21:1. That pairing is the "Not checked yet" and
"Unknown" badges and the student's "Not started" pill, which now use
`--neutral-700` (5.27:1). axe finds nothing on either dashboard. The theme
test now checks contrast instead of pinning hex values: 900, 800 and 700
must each reach 4.5:1 on white, on the canvas and on the lightest wash.

## The Student Dashboard failed to load after the push: the talk card's script (2026-12-14)

After the 12-14 push the Student Dashboard showed "Exception: Malformed
HTML content" with the talk card's script. `91c_TalkRequestCard.html` was
bare JavaScript, and `talkClientJs_` evaluates it as a template, which
HtmlService parses as HTML: the card's markup strings
(`'<div class="tk" id="' + id`) are refused. The file now keeps its script
inside `<script>` tags, which `talkClientJs_` takes off because the page's
script block is already open. A test now fails on any template `.html` in
the three systems that does not start with a tag.

## Check Canvas takes a dropped ZIP (2026-12-14)

The operator asked for the Canvas check to accept a ZIP dropped into the
checker and run it against the codes that were generated. Before, the
teacher put the ZIP and a gradebook export in a Drive folder and pressed
Find files, which listed every ZIP there, the repo's own downloads
included. Now the teacher drops the ZIP on the Check Canvas tab (or
chooses it); the page reads it and sends it to the check, and it is never
saved in Drive. The gradebook export is optional. Without it, a file's ID
must be a student ID and the account is built from it, as the roster
import does; a file carrying Canvas's own ID is "Not matched to a
student", and its note says the export would match it. With the export,
the run matches through it as before and also makes the upload file.
Retired with the folder listing: `getTurnInCanvasFiles`, the editor's
`runTurnInCanvasCheck()` and its three `TURN_IN_CANVAS_*` Script
Properties, and the 500-file scan cap in 74 (audit #1; 52 keeps its own).
The tab's page code moved out of 07's page, which is at its size budget,
into `74b_CanvasCheckPanel.html`; 07's page is 171 lines shorter. The
test harness now reads real ZIP bytes, as a dropped file arrives.

## The Canvas ID bridge (2026-12-14)

Check Canvas without an export treated a file's ID as the student ID in
the school account. In this district Canvas names the files by the SIS
User ID, a different number, so files went unmatched or could be matched
to the wrong account. New `52d_CanvasIdBridge.js` keeps each student's
SIS User ID and Canvas ID against their account in the Ledger's
`CanvasIdBridge` tab (no names). The nightly rollout refreshes it from
the gradebook exports it already reads; `refreshCanvasIdBridge()` in the
Ledger does it on demand, and so does an export dropped on Check Canvas.
Without an export, 74 now matches through the bridge (SIS User ID, then
Canvas's ID, then the student ID itself) and never builds an account
from an ID it doesn't hold. The export guard for lost leading zeros now
reads the SIS Login ID only: a short SIS User ID is the district's own
number, not a lost zero. The tab is cleared at the year's end with
Unenrolled.

## The watchdog leaves undelivered warm-ups to 41 (2026-12-19)

With the watchdog live (`CAS_WATCHDOG_DRY_RUN = false`), it timed out a
warm-up left at PENDING for about an hour and marked it INCOMPLETE. When
Flow 3 backed up, that caught warm-ups still waiting their turn: 41 paces
Flow 3's inputs, retries an unanswered one for up to 90 minutes, and gives
the teacher's anchor when the retries run out, and the 6:15 morning check
gives it for any of the day left. A warm-up the student never saw was
recorded INCOMPLETE, and once INCOMPLETE neither 41 nor the morning check
delivers it (seen on 12-17, when Flow 3 had stalled and its backlog
drained that afternoon). The watchdog now clocks a PENDING or
PENDING_BRIDGE warm-up only once its lesson day has passed (or its date
can't be read); PENDING_EVAL and the other queues are unchanged.

## The watchdog keeps answered warm-ups waiting for Flow 4 (2026-12-19)

The second half of the watchdog review after #788. A warm-up the student
answered waits at PENDING_EVAL for Flow 4's score; the watchdog marked it
INCOMPLETE after about an hour (90 minutes at the operator's 30-minute
cadence). The Student Dashboard then said no response was written, and
25 scored the answer again the next night as late: no feedback, no extra
credit. Flow 4 shares Flow 3's pacing and retries in 41 and has no
fallback, so a backlog outlasts any timeout. The watchdog now never
changes a PENDING_EVAL row: past the threshold it sends one alert and
leaves the row "being checked". `previewWatchdogIncompleteRepair()` and
`repairWatchdogIncompletes()` (34) put back to PENDING_EVAL the ones it
had marked: INCOMPLETE with an answer and no total score.

## The warm-up sender is cheap when idle (2026-12-19)

On 11-19 the operator slowed `buildWarmUpFlowInputs` to every 30 minutes
(`LEDGER_CYCLE_EVERY`) to keep the Ledger cycle under the 6-hour daily
trigger quota. It still writes at most 10 inputs a run, so Flow 3 could
send 20 warm-ups an hour instead of 120: a night's 300 took about 15
hours, and on 12-17 a stall left 278 waiting behind the cap. Every run read
the whole WarmUpQueue (its two snapshot columns are most of it) and the
input and return tabs, even when nothing waited. Now a run with no
warm-up at a flow's trigger status reads the status column only and ends,
so the job can run every 5 minutes again for little trigger time; runs
with work are unchanged.

## The safety alert is email only (2026-12-19)

The Family Mail Sentinel's phone push went through ntfy.sh, which limits
by sender address; Apps Script shares Google's, so pushes were refused
("too many requests", 429) from 12-07 on, and an ntfy.sh access token did
not help (a free account has no tier of its own). The email beside the
push arrived every time. The operator chose email only on 12-19 over a
paid ntfy plan or Pushover. The push, its topic and token properties
(`FAMILY_ALERT_NTFY_TOPIC`, `FAMILY_ALERT_NTFY_TOKEN`),
`makeFamilyAlertTopic()`, `sendFamilyAlertTest()` and the ntfy.sh entry in
gas-lint's outbound-host list are gone. A thread is now marked alerted
when its email goes, so a failed send is retried every run; the preflight
checks the account address instead of the topic; the Ledger's
`SafetyAlertRecord` tab drops its Push column (the Sentinel rewrites the
header), and the overnight line reads "Safety alert". Nothing CAS sends
leaves Google now, so ntfy.sh is off the processor register.

## The turn-in asks about the primary goal, and a Revise no longer asks "where" (2026-12-19)

The operator's class notes for the week: the turn-in "is asking for
tertiary milestones and still asking 'where in your work'". When a check
also showed a tertiary competency, 37 wrote its "Also shown (tertiary
competency)" row in a second write, a moment after the rest of the check.
The three readers of "the last check" (71's turn-in question, 13's "Not
yet:" line and 00e's Submit shortfall) took the rows at the newest time,
so they found only that row: the turn-in showed "Also shown (tertiary
competency)" as the goal, the card lost its "Not yet:" line, and the
Submit question lost its goal. All three now read `lastCheckRows_` (00),
which leaves the also-shown rows out, and 37 stamps a check's rows with
one time. The Revise question is now "What will you change to show this
goal?", and Flow 6's check no longer requires a place in the work: the
operator reversed the 12-07 choice that kept "where" for a Revise.

## The committed Canvas cartridges take the turn-in code (2026-12-19)

From the operator's class notes: "update Canvas cartridges for turn-in
codes". Since 11-09 every Canvas assignment takes a turn-in code
(`TURN_IN_CODE_COURSES` is `all`), but the three committed cartridges still
asked for the document's link (Website URL): the text-entry version was
behind `--turn-in`, written only to a git-ignored folder. The builder now
writes every course's committed cartridge as Text Entry with the turn-in
instruction; `--turn-in <selector>` still builds a cartridge for chosen
lessons, and another install's cartridges (`--student-url`) stay Website
URL. 79b, the weekly cartridge's data, is unchanged (it holds both). 8110's
cartridge is right for its first import. 8175 and 8177 are already in
Canvas, where a re-import duplicates modules: an assignment there still
asking for a link (one the weekly cartridge didn't post) is switched by
hand, with the steps from `--turn-in <its ConfigID> --print`.

## 8110's Canvas cartridge has a module per unit (2026-12-19)

From the operator's class notes: "update Canvas for module structure with
lesson content", 8110 first, before its first import. Each 8110 lesson file
names its unit, so 8110's cartridge now holds one module per unit (eight,
with the February Black History Month lesson its own), and in it each
lesson's overview page and then its assignment. The page carries the
lesson's learning objectives, reworded from "students will" to the student,
and its vocabulary; the background, key terms and videos stay in the
assignment, and the teacher's plan stays out. 8175 and 8177 keep a module
per lesson: they are already in Canvas, where a re-import duplicates
modules, and their units are not real units. The assignments, 79b and the
weekly cartridge are unchanged.

## A check's mark is an SCR rating, 1 the highest (2026-12-19)

From the operator's class notes ("fix SCR scale"), then their decision:
one scale for both measurements, the SCR's, because it is the standard
the school measures and shares, and feedback follows it. A first version
(#796) only named the two scales apart; the operator asked for one.

Flow 2 rated a passing check 2, 3 or 4 with 4 the highest ("Adequate",
"Solid", "Exceptional"), the reverse of the SCR rating beside it. The
prompt now asks for `[SCR_RATING: N]`, 2 (Without supervision) to 4 (With
supervision); 1 and 5 stay the teacher's. `extractScrRating_` (04, renamed
from extractSuggestedScore_) reads it, and reads an older result's
`[SUGGESTED_SCORE: N]` as 6 − N, so a result from before the push is still
right. A check writes its rating to the Ledger's new LastScrRating column
and clears the old LastSuggestedScore; EvaluationLog has a new ScrRating
column. Nothing stored is rewritten: the older 5-highest columns
(SuggestedScore, FinalScore, LastSuggestedScore, EvaluationLog's
SuggestedScore) are read through `legacyScoreToScr_` (00), and the review of
a pending turn-in, which nothing has created since the turn-in gate was
retired, stores the teacher's SCR rating back on that old scale. The
Teacher Dashboard shows every rating as "SCR 3 — Limited supervision"; the
parent report's "Teacher's score: N out of 5" is now "Teacher's rating: 2
(without supervision)", like its competency lines. The student's feedback
never shows a mark, and doesn't now.

## The two-course agenda slide's plan is readable (2026-12-19)

From the operator's class notes: "fix agenda spacing for warm-ups". A
lesson doc's itinerary cell can hold two paragraphs ("Warm-up", then the
question). The agenda slide's fitter (67's `_agLines_`) split text at any
white space, so it counted the line break as a space: the title looked
like one line, kept its full size and the mode word under it, and the
drawn text ran out of its row. A line break now starts a new line in the
count, so the title is sized for the lines it has and the mode word is
left off, in the one-course and the several-course layouts alike.

The operator's live deck (one slide a day, 8175 and 8177 side by side)
showed why the itinerary was unreadable: `_agSpecMany_` gave each course
column a minutes column per period meeting, 58 pt each, so with three
periods a block's title had 48 pt and drew as "Survey…", "The…"; its
learning targets were already cut to their cores. Each block's title now
runs across the course's column, with its minutes on a line under it:
"5 min" when every period has the same, else each amount with its periods
("35 min P1 · 85 min P2, P3-Even"), the mode word after them when it fits.
A two-line itinerary cell keeps "Warm-up" as the heading with its minutes
beside it and the question under them; that row grows by up to two lines,
the other rows giving up height down to what their own two lines need.

The bell schedule marks a block with the periods meeting in it ("· P1"),
each once, without the course codes it carried on the two-course slide
("· 8175 P1, 8177 P1"): the operator's call, period and times being what
the class reads it for.

## The Teacher Dashboard's roster is sent packed (2026-12-19)

From the operator's class notes: "speed up loading dashboards". Measured
first, in the test sandbox and a browser (no live numbers yet): the
Teacher Dashboard opens with five server calls in parallel and builds no
data into the page; `getDashboardData` reads each tab once. Its answer is
one object per student per lesson, every one repeating the student's
name, account, course and doc link, so it grows with each lesson rolled
out: 2.7 MB for 150 students on 30 lessons, carried by google.script.run,
which is slow with large objects. `getDashboardDataPacked` (07c) sends the
same answer as gzipped JSON in base64 (the made-up roster: 35 KB), and the
page's reader opens it back into that object, so nothing past `loadData`
changes. A browser without DecompressionStream, or a copy that won't open,
asks `getDashboardData` as before. Each load logs "[S07] page data: …"
(time to build and pack, rows, sizes; counts only) in the project's
Executions, beside the Student Dashboard's "[S13] page data", so the next
step can be chosen from real numbers.

## The watchdog keeps to its queues' owners (2026-12-19)

From the operator's class notes: the watchdog broke, and it felt like a
bigger issue underneath. It was: the watchdog kept its own clock per row
(when it had first "released" a row, in one Script Property capped near
9 KB, about 140 rows, so a backlog would have broken every run) and wrote
outcomes only a queue's owner should decide, which is how #788 and #789
happened. It read WarmUpQueue three times a run.

Now one table, `WD_CONTRACT`, says for each queue which statuses it watches
and when a row is stuck, reading the row's own time (RubricQueue's and
staging's TIMESTAMP, a warm-up's lesson date, ANSWERED_AT or DELIVERED_AT).
Only where the owner already has a timeout status does the watchdog write
it: RubricQueue PENDING_EXTRACTION over 90 minutes becomes STUDIO_TIMEOUT
(the 35 canary and 69b read it), staging IN_PROCESS over 90 becomes
ERROR_TIMEOUT (06 times these out at 12, so one past 90 means 06 isn't
running). A warm-up is never changed: one still PENDING after its lesson
day, or answered and waiting on Flow 4 over 60 minutes, is reported, and
left to 41 and 25. A paused flow's rows are left alone. Each tab is read
once; one Chat message a run carries every finding, and a kind of finding
is said at most once a day (`CAS_WATCHDOG_ALERTED`, one date per kind);
the old property is deleted on the first run. The Health tab shows, per
queue, rows watched, waiting too long, and timed out this run.

`previewWatchdogIncompleteRepair()` also counts the warm-ups the old
watchdog marked INCOMPLETE that were never delivered (no answer, no word
count, no DELIVERED_AT): how many, across how many students, the most for
one student, and the warm-ups still PENDING after their day, counts only.
None was ever registered, so the points (80, delivered warm-ups only)
leave them out: no 0 was recorded, but a student had fewer chances to
earn toward the term's goal. The repair leaves them, as what they should
become is the operator's call.

## A warm-up not delivered on its day is never sent (2026-12-19)

After the 12-17 backlog cleared, Studio's answers for warm-ups whose
lesson days had passed were delivered with their old dates. The 3:15
scoring reads a warm-up's lesson date, not when it arrived, so a student
who got one late in the day, or several at once, was scored "no response"
before having a chance to answer: INCOMPLETE, 0 of 10, counted in the
points. The card shows one current warm-up, so a student given several
could answer only one.

The operator's choice: such a warm-up is not delivered. `41g` marks a
Flow 3 warm-up EXPIRED when its lesson day has passed, before its input
is written (41's buildWarmUpFlowInputs, which also finishes an input
already sent so no retry or fallback sends it again) and before a doc or
text box is made from Studio's answer (wfbApplyFlow3_; the return is
noted "EXPIRED: lesson day passed, not sent"). The anchor fallback, the
repair of failed warm-ups and the morning check already delivered only a
warm-up whose day hadn't passed; Studio's own returns now keep the same
rule. An EXPIRED warm-up has no registry row, so it is neither scored nor
counted in the points; the watchdog knows it as final. A paused Flow 3
leaves its rows alone until it runs again; an undated row never expires.
The 41 hooks are one line each (41 is at its size budget).

The zeros already given are separate: `countLateDeliveredZeros`, a
read-only snippet the operator runs in the Ledger, counts them (counts
only) before deciding whether to reopen or excuse them.

## What the guardrails did, one row a day (2026-12-19)

The operator chose an admin view of the guardrails for now, and a report
to share later, built from that view's numbers. The Guardrails view (93)
showed only settings; what each guardrail did wasn't kept: the screen
replaced system text and counted nothing, and the warm-ups the shape gate
refused were noted on WarmUpFlowReturn rows pruned after 14 days.

Now the screen (00f, in all three projects) adds a row with the time,
nothing else, to the Ledger's GuardrailScreen tab each time it finds
system text, and 93c writes one GuardrailCounts row a day from the
watchdog's first run after midnight: screen finds, warm-ups refused (the
shape and plausibility checks, not the ones Studio never answered), Flow 2
results held and superseded, the re-grade agreement and whether the hold
is on, and the paused flows. A released result is posted and its status
moves on, so releases aren't counted. Counts start with the push; days
before it have no row. The view's "What they did" section comes next.

## The Guardrails view shows what they did (2026-12-19)

⚙️ Admin Controls › 🛡 Guardrails opens with "What they did", from 93c's
daily rows, before the settings: per guardrail, the last 7 days, the last
30 days and the term so far (screen finds, warm-ups refused, days the hold
was on, days each flow was paused, and how many days have a count, since a
day the watchdog didn't run has none); then, as of the newest row, the
Flow 2 results held, those superseded to date and the re-grade agreement.
Today's row isn't counted until tomorrow. The same lines go to the log, and
`guardrailCountsSummary_` (93c) is what the report to share will read.
Before the first daily row the section says there are no counts yet.

## Lessons are read in one place (2026-12-19)

Phase 1 of `meta/PLAN_COURSE_LIBRARY_2026-12.md`. Every reader of the
lessons (55b's `LESSON_ASSIGNMENTS`, `LESSON_ORDER` and `LESSON_PARTS`, and
13c's card text) now goes through `55c_Lessons.js`, in the Central Ledger and
both dashboards: 18 files, about 60 lines. Nothing changes for a teacher or a
student: the functions return the generated data itself, and
`lesson-accessor.test.js` checks that for every lesson, course and part and
fails a file that reads the data directly. Phase 2 adds the install's own
`Lessons` tab behind the same functions.

## The Lessons tab (2026-12-19)

Phase 2 of `meta/PLAN_COURSE_LIBRARY_2026-12.md`. An install's own lessons
are rows of the Central Ledger's `Lessons` tab (55c's
`LESSONS_TAB_HEADERS`). A LIVE row wins over the built-in lesson with its
key, in its place unless it gives a position, or adds one (at its position,
or last in its course); its parts and Student Dashboard card are its own,
and the cards are numbered again in teaching order. Other statuses are
ignored, and a row that can't be used is skipped whole and named by the
data axioms' new R7. The tab is read once a run and cached for 10 minutes;
without it, or with no LIVE row, every reader gets the generated data as
before. The Student Dashboard takes only the cards (it has no lesson
records), and its demo reads only the built-in lessons, since it opens no
sheet. Nothing writes the tab yet: phase 3's builder will.

## Drafts built in the Ledger (2026-12-19)

Phase 3 of `meta/PLAN_COURSE_LIBRARY_2026-12.md`. The rules that turn a
lesson's tiers into its milestones, its "What your work needs to show" list
and its definition of done moved from the two Node builders into
`55d_LessonRules.js`, which the builders now run (`tools/lib/gas-script.js`);
every generated file is unchanged. With the Teacher Dashboard's Script
Property `LESSON_DRAFTS_BUILD` set to `LEDGER`, `65b_LessonDraftBuild.js`
builds a submitted draft at once and shows it as the proposal, with the
milestones the checker will grade; accepting it writes a LIVE row to the
Ledger's `Lessons` tab and marks the draft MERGED, and a later accepted
change marks the earlier row REPLACED. A new lesson takes its course's
subject, course name and checker persona, a one-period plan, and the end of
the course's order. A task left to a brief and a lesson with parts are
refused with the reason; they still go through the repo import, the default.
The CompetencyRubrics tab gained a `definition` column (32): eight lessons
use a task's definition as its criteria where the indicators only restate
the task, and without it their definition of done would differ. With it,
all 28 lessons without parts rebuild byte-for-byte, which the tests check.

## "Competency", not "milestone" (2026-12-20)

The operator asked for one word for the graded items at every level, as the
SCR scale is one scale. Each lesson's four graded items were "milestones";
115 of the 372 are not competencies (such as "Completes every part of the
task"), so an item with a competency ID is now "Competency N" and one
without is "Task requirement N" (00's `criterionLabel_`), the operator's
choice. The grader's prompt names each item that way and its feedback says
"COMPETENCY BREAKDOWN"; the definition of done's tier rule and headings
(55d, regenerated into 55b) say "Competency 1"; the turn-in check, the
teacher confirmation form (new titles; a form made earlier is still read
under its old ones), the lesson draft proposal, the admin and guardrail
lines and the guides follow. Internal names keep "milestone" (TeacherMatrix
columns, lesson record fields, `milestone_text`, `[MILESTONE_OUTCOMES]`),
and the parsers accept both wordings, so rows and feedback written before
read as they did. The grader prompt's version changes with it: run the
fixtures before the push goes live.

## Start a course in the Ledger (2026-12-20)

Phase 4a of the course-library plan: a teacher can start a course without a
repo step. A row of the Ledger's new `Courses` tab names the course (code,
the word its class names use, title; optionally the title documents use,
subject and persona) and its CTE Resource Center export in Drive.
`previewStartCourses()` reads the export and logs what starting would write;
`startCourses()` replaces that course's CompetencyRubrics and
CompetencyRegistry rows, adds it to SCHOOL_COURSES and marks the row LIVE
(51c). The parsing rules moved out of the repo importer into
`51b_CourseExport.js`, which the importer now runs, so the Ledger and the
repo read an export one way (its tests pass unchanged). A LIVE row is the
course's settings for the warm-up prompts' course title (40), a new
lesson's subject and persona (65b) and the course-data check's expected
counts (51), through `courseInfo_()` (55e); the agenda's announcement
courses follow SCHOOL_COURSES (67). 00h, the shared-setting writer, is now
in the Ledger too. A course built into the code is refused: its data still
comes through `importCourseData()`. Not covered: a started course's pacing
guide and warm-up plan, and the competencies rated outside lessons.

## Canvas cartridges for lessons made in the Ledger (2026-12-20)

Phase 4b of the course-library plan. The weekly Canvas cartridge (79) took
each lesson's assignment from 79b, which the repo's builder generates, so a
lesson made in the Ledger (65b) or in a course started there (51c) had none
and was left out. The assignment rules moved out of
`build-canvas-cartridge.js` into `79c_CanvasAssignment.js`, which the
builder now runs (its `--check` unchanged), and 79 writes a LIVE
`Lessons`-tab lesson's assignment itself, with the builder's identifiers
(an MD5 in Apps Script) and, for a course 79b doesn't have, its manifest
identifiers and title (55e). Every lesson put in the tab as it is built
rebuilds equal to 79b, which the tests check.

## The lesson designer, Claude half (2026-12-20)

Phase 5 of the course-library plan: teachers design their own lessons with a
thinking partner. The kit, `cas-ccps/lesson-designer/`, is a Claude
Project's instructions generated by `tools/lesson-designer/build.js` from
`core/DESIGNER.md`, with the lesson block's format (65d) and the checker's
passing and evidence rules (55d) filled from the code CAS runs, so the kit
can't describe a format or a rule CAS doesn't have. It works from the
course's competencies outward, asks for the teacher's own materials, never
takes student work, and ends with a lesson block. The lesson editor (07,
65d) gains "Paste from your designer": the block fills the form, nothing is
saved until the teacher saves the draft, and 65's checks apply as to a
lesson typed in; an email address is refused, and a block for another
course is said. The same box downloads the course's competencies as a
Markdown file for the designer. 07c's script reader became
`pageScriptJs_(file)`, so the paste's client code is its own file and the
page, at its size budget, gained only two same-line hooks. The Gemini skills
wait on decision C3.

## Canvas assignments paired by ID (2026-12-20)

The nightly "not on Canvas" check (58) and the weekly cartridge (79) found a
lesson's Canvas assignment by title alone, each time, so a renamed
assignment read as missing, and nothing kept two lessons from claiming one
assignment. Now a pair is kept by Canvas's assignment ID, which a gradebook
export carries in each column's header, in the Ledger's CanvasAssignments
tab (52e): the nightly rollout records each pair it finds (AUTO) and keeps
the title current, and a teacher fixes one by editing its row (PairedBy
TEACHER keeps it). Title matching only proposes a pair, and is stricter:
numbers must agree (Part 1 is not Part 2, L05 is not L06), each assignment
goes to one lesson at most, best pairs first, ranked by both titles' words,
and a close call is a question in the rollout log rather than a guess. 00c's
`canvasExportAssignments_` replaces the titles-only reader, and
`canvasAssignmentFor_` is gone. Every built-in lesson still pairs with its
own title, and with that title's first word dropped. The turn-in Canvas
check's column pick (74, in the Teacher Dashboard) doesn't record a pair
yet.

## The lesson map (2026-12-20)

The operator asked that a lesson can start anywhere (a lesson CAS has, a
teacher's draft, an assignment already in Canvas) and be mapped out, with
each blank saying where its data comes from. The Ledger's LessonMap tab
(55f) has a row per lesson, open draft and Canvas assignment no lesson is
paired with, showing each stage (text, competencies with tiers, in CAS,
scheduled, on Canvas) filled or blank and the next step for the first
blank, then each of the course's competencies no lesson lists. The nightly
rollout rewrites it after its Canvas check (58), from the same exports and
the pairs that check records (52e); `refreshLessonMap()` runs it from the
editor. It reads the LessonDrafts tab by header name and writes only its own
tab. The first PR of three (meta/PLAN_COURSE_LIBRARY_2026-12.md, 5b).

## The designer starts from what the teacher has (2026-12-20)

The second of the lesson-map PRs (meta/PLAN_COURSE_LIBRARY_2026-12.md, 5b).
The designer kit's core gains a second way to start: from a lesson the
teacher already teaches, pasted as a doc, slide text or a Canvas
assignment's description. It fills the block from what the material
supports, proposes tiers from the course's competencies file with the lines
that show each, and leaves every other part as a question: a value starting
with `?` (65d's DESIGNER_ASK, filled into the kit by the builder). Pasted
into the lesson editor, such a field stays blank and its question is shown
beside the form ("Left blank for you: …"); a block with only a title and
questions still pastes, so a draft can be started and finished in CAS.

## Drafts from a teacher's Canvas course (2026-12-20)

The last of the lesson-map PRs (meta/PLAN_COURSE_LIBRARY_2026-12.md, 5b). A
teacher whose lessons already live in Canvas exports the course's
assignments (.imscc) and drops the file in a new lesson's "Paste from your
designer" box. A preview lists the drafts and what is left out; making them
writes one NEW LessonDrafts row per assignment, as a draft saved in the
editor is, with the assignment's title and its description as the student
task, the key the editor would give, and everything else blank for the
designer, which starts from what the teacher has (65e). Both export forms
are read: Canvas's own (assignment_settings.xml beside the description's
page) and Common Cartridge's assignment.xml, in the manifest's order. Left
out and said: a quiz or discussion, an assignment with no description, one
the course's lessons or open drafts already pair with by title (52e), one
holding an email address. CAS's own 8177 cartridge reads back as 31
assignments, every one already a lesson. 51b (its page reader) and 52e (the
title pairing) are now also in the Teacher Dashboard. The Canvas file is
sent from the browser, capped at 20 MB like the turn-in check's ZIP.

## The lesson designer as a Gemini skill (2026-12-20)

Decision C3, the operator's: gems are being phased out, so the designer's
Gemini form is a skill, and a skill is a zip of a folder holding SKILL.md.
One skill, `design-cas-lesson`, built by `tools/lesson-designer/build.js`
from the same core as the Claude Project's instructions, with the RTP
skills' front matter (name, description). The two differ in one line: a
Claude Project keeps the course's competencies file among its files, a
Gemini skill has no per-teacher files, so the teacher attaches it to the
chat. The builder writes the zip itself (deterministic, so `--check` holds
it to the core), and the operator uploads that file rather than editing the
skill inside Gemini.

## The teacher guide: Build your course in CAS (2026-12-20)

Phase 7 of the course-library plan. `docs/BUILD_YOUR_COURSE.md` takes a
teacher with an installed CAS from a course's CTE export to lessons their
students get, with no repo step: start the course (51c), build drafts in
the Ledger (65b), read the LessonMap (55f), set up the designer (Claude
Project or Gemini skill), start a lesson from the competencies, from
material they have or from their Canvas course (65d, 65e), check and accept
it, schedule it (56b), and roll it out with the weekly Canvas cartridge
(79). It names what the guide can't do yet, sharing first, rather than
leaving a teacher to find it. The competencies download's message names
both designers, since a Gemini skill has no files of its own.

## Start a course from the dashboard (2026-12-20)

The operator, reading the new teacher guide: a teacher shouldn't need to
open the Ledger; everything should be in their dashboard. The guide sent
them to the Ledger for five things. Starting a course was the one a
teacher does each course, so it moved first: the 📅 Lessons panel's "Start
a course" form (51d) runs 51c's own steps (`csStartCourse_`, factored out
of `startCourses()`, so the editor and the dashboard start a course the
same way) and records a LIVE Courses row. 51c is now in the Teacher
Dashboard too; its `previewStartCourses()` gained the owner check its
partner had, since a dashboard function is callable from the page.
Building this showed two more gaps, closed here: the schedule listed only
courses with lessons, so a started course had no "+ New lesson"; and an
accepted lesson reached the schedule only after `seedLessonSchedule()` ran
in the editor. The two install-time switches the guide named
(`LESSON_DRAFTS_BUILD`, the weekly cartridge's trigger) moved to the setup
guide.

## The lesson map in the dashboard (2026-12-20)

The second half of "a teacher does everything from their dashboard". Each
course in the 📅 Lessons panel has a "Lesson map" (55h), built when opened,
so a draft saved or a date set a minute ago is in it. Its Canvas column
can't be: it needs the course's gradebook exports, read by the rollout (58)
and the roster importer (52), which stay in the Ledger rather than joining
the dashboard. So the dashboard reads that column back from the LessonMap
tab's last nightly write (`lessonMapCanvasFromTab_`) and says when that ran;
a test rebuilds the tab's rows from what is read back. To share the map's
code, 55f became its core in both projects and its tab writer moved to a new
55g in the Ledger. The map's next steps now name the dashboard instead of
the LessonSchedule tab. Pairing a lesson unsure between two Canvas
assignments is still a `CanvasAssignments` row, listed in the guide's "Not
covered yet".

## Pairing a lesson with its Canvas assignment from the lesson map (2026-12-20)

The last step the teacher guide still sent to the Ledger: a lesson whose
title matches more than one Canvas assignment, which CAS won't guess, was
paired by typing its Canvas ID into the CanvasAssignments tab. The lesson
map now offers a "Pair with this" button per candidate, and the choice is
the same TEACHER row the tab always held, so the nightly run and the weekly
cartridge needed no change. Building it showed that 52e listed an UNSURE
lesson's candidates by title only, once each: two assignments with one
title, the case seen when a cartridge is imported twice, came out as one,
and there was nothing to choose between. The result now also lists every
candidate by Canvas ID, and the map's tab writes them as `Title (ID n)` so
the dashboard can read them back.

## No install step for the teacher's lesson features (2026-12-20)

The operator, 12-20: the sheet should never need touching for a teacher to
use this. Two steps still did. The weekly Canvas cartridge needed
`installWeeklyCanvasCartridge()` run in the Ledger's editor; it is now a
per-course switch in the Teacher Dashboard's ⚙ Settings, **Canvas
cartridge on Fridays** (`CANVAS_WEEKLY_CARTRIDGE`, off until turned on),
and the nightly rollout, whose trigger is installed with the others, builds
it on Fridays before its own run. The install and remove functions are
deleted, and the Friday run removes a trigger the old installer left. The cartridge comes Friday night
instead of Friday afternoon. And building an accepted lesson in the install
needed `LESSON_DRAFTS_BUILD` = `LEDGER` in the Teacher Dashboard; it is now
the default, and `REPO` sends drafts to the repo import instead. The setup
guide's rollout step points at the dashboard's **Last rollout** column and
the **Nightly lesson rollout** switch, which already existed.

## Finish Setup in the Ledger's menu (2026-12-20)

The operator, 12-20, after the teacher's lesson features lost their last
install step: the install itself next. Measured against the setup guide,
an install was about 45 hand actions, 20 of them functions run one at a
time in the Ledger's script editor or Script Properties typed there. The
Ledger's part is now one menu item, ⚙️ Admin Controls › 🏁 Finish Setup
(`35c`): the teacher's address (the account running it, one teacher per
install) and name, the overnight email, the course data and `M2_ENABLED`,
every trigger the setup checklist expects, the Ledger schema check, the
flows' prompts, build spec and fixtures, and the preflight. Each step says
OK, skipped or failed and the rest still run; every step was already safe
to repeat, so the answer to any failure is to fix it and run it again. The
setup wizard now ends by seeding `_CONFIG` itself. Two installers'
owner-only guards refuse a menu caller in gas-lint's eyes (a menu item is a
string, like a trigger), so Finish Setup calls their unguarded halves.

## The installer makes and binds the projects: `run.js --bind` (2026-12-20)

An install's projects were made by hand: a new Apps Script project for the
Manual, the student template and each dashboard, then, after the wizard, one
bound to the Ledger and to each MASTER sheet, and every script ID copied into
the registry's `.clasp.json` (step 3 of the setup guide, about a dozen
actions). `node run.js --registry <dir> --bind` now does it with `clasp
create`: the standalone projects first; after the wizard, the bound ones from
the sheet links its summary prints (`central-ledger=<link>` and so on). It
writes each project's `.clasp.json` with its parent's ID, skips a project
already bound, and prints the `MASTER_STUDENT_TEMPLATE_ID` for the wizard.
The parent ID is kept for the next step, which fills the dashboards' config
from it. This is the second of three installer changes, after **🏁 Finish
Setup**.

## The installer fills the dashboards' config and makes their deployments (2026-12-20)

The two dashboards are bound to nothing, so a new install set three Script
Properties in each by hand (the Ledger's ID twice and `TEACHER_EMAIL`,
setup guide step 4.4) and made each one's first web app deployment in the
editor, then copied its ID into the registry (step 5). In an install,
`run.js` now knows all of it: `--bind` recorded the Ledger's ID, and
`install.json` names the account. Each dashboard's build gets
`zz_InstallValues.js` (`INSTALL_VALUES`), which `getConfig_()` reads after
the project's own Script Properties, so a value set by hand still wins and
`showConfigSources()` names the build as the source. A dashboard with no
`deployments.txt` gets its first deployment from the manifest's settings
(`clasp deploy`), recorded there, and the run prints the two `/exec` URLs
to set. A registry without `install.json` (the operator's) is unchanged.
00's header lost its two property lists, which the reference's §3.0 holds.
This is the last of the three installer changes.

## The installer package: Node and clasp bundled, and `kos` (2026-12-20)

An install needed Node and clasp on the laptop that runs it, installed from
npm and nodejs.org. A teacher's district laptop can't be assumed to have
either, or to allow installing them. `tools/installer/build.js` now builds
one zip: the official Windows `node.exe` (pinned, checked against its
published SHA-256), clasp from a lockfile with googleapis trimmed to the
four APIs clasp calls (209 MB down to a few), the code, and `kos.cmd`. A
teacher unzips it in their user folder and runs `kos login`, `kos start`,
`kos bind` and `kos push`, each a call to `run.js` or the bundled clasp;
nothing is installed or downloaded, and no admin rights are needed. The
operator's laptop showed that a teacher account in the district can sign in
with clasp and push; whether a laptop without the operator's setup runs a
`node.exe` from a downloaded zip is what the pilot install will show.

## The installer package, built and released by CI (2026-12-20)

The package had to be built on the operator's machine, and nothing had run
it on Windows. `.github/workflows/installer.yml` builds it on a Windows
runner, unzips it and runs the bundled `node.exe`, `clasp.cmd` and `kos`
there, on every pull request that changes the installer. An
`installer-<name>` tag, or a run from the Actions tab with a tag name,
publishes the zip as that tag's GitHub release once that passes; the repo
is public, so a teacher downloads it with no account. It does not show what
a district laptop's own policies allow; the pilot install does.

**2026-12-20: The harvest's work, counted before it is cut (37, 64).**
The 12-07 timing had `harvestFlowInputResults` at 258 runs and 705 s in a
day, its check finding work 240 of 241 times. Every path through the
harvest moves a row it finds off EVALUATED or RELEASED, so the code can't
say whether those were real rows each minute, runs that stood down for the
lock, or runs that failed before finishing. The harvest now returns the
rows it found, the time its tab read took and how it ended; the Ledger
cycle counts them per day beside the job's run time, and the timing block
in `showSetupStatus()` and `reportEvaluationHealth()` shows them. The cut
is chosen from the first school day's numbers after the push, with the
watchdog's, which #799 changed.

**2026-12-20: The notebooks are written by the push (Q12; tools/notebook-publish).**
The notebooks went stale because refreshing them was a step by hand: build,
wait for Drive for desktop, run the Apps Script publisher (or re-upload the
guide copies, a queue row after every guide change). The plan was a daily
trigger on that publisher, gated on a first manual run that never happened.
The installer's work showed a shorter path: clasp's own sign-in carries
Drive's `drive.file` scope, so the machine that pushes can write the Docs
itself. After a full push, `run.js` writes the notebooks named in the
registry's `notebooks.txt` (the user guides, context, code) into standing
Google Docs, one per source, found by their own appProperties, skipped when
unchanged, read back before they count, and never deleted. The Apps Script
publisher (`tools/notebook-docs/`) is retired; the refresh check it was to
make first is now the first check after this one (`notebooks-refresh-check`).

**2026-12-20: `--notebooks` turns the notebooks on (run.js).** The first
write needed `notebooks.txt` made by hand in the registry folder. Now
`run.js --notebooks` (`kos notebooks`) starts it, naming all three
notebooks, when there is none, then writes them; asking for the notebooks
is the opt-in. A push never makes the file, so an install where nobody runs
it writes no notebooks.

**2026-12-20: A notebook per course (tools/notebook-publish).** Each course
folder in `curriculum/lessons/` (8110, 8175, 8177) is now a `course-<code>`
notebook the push keeps current: the lesson plans, the student prompts, and
the plan (pacing guide, competency tracker, the course's unit rubrics). It
is the teacher's copy, every lesson ahead of the class, so a students'
notebook never takes it: theirs is the Ledger's Covered So Far doc (76),
which follows the lessons taught. Sharing it with other teachers waits on
confirming that a teacher has the rights to the lessons they share.

**2026-12-20: The documentation audit, part 1: the handoff, the queue and
the plans (meta).** Six read-only reviews checked every system's docs
against the code; the operator answered their 26 decisions the same day.
This part: a fresh handoff (`HANDOFF_2026-12-21.md`; 12-12's archived) that
says the 12-21 push carries #787–#833, not #787–#802; every step after the
push a queue row of its own (the prompt sync and fixtures, the assignment
refresh, the rubric re-import, the lesson map, `LESSON_DRAFTS_BUILD`, the
Friday cartridge switch, the designer's re-paste, the installer release);
one push instead of a second Sentinel push; overdue rows moved to January;
the discovery audits' row closed (all 47 defects fixed) and its four open
questions made rows; D10 open (the pilot teaches 8110); the plan's window
moved and its decision table brought to 12-20 (D29–D32); the queue wins on
dates, the plan on the order of work. The documentation fixes for each
system and the code changes the operator chose follow as their own PRs.

**2026-12-20: The documentation audit, part 2: one install path (install
and deploy docs).** The operator chose one route: install with
`docs/SETUP_GUIDE.md` (the installer, `run.js --bind`, the install values,
Finish Setup), push with `node run.js --latest` (`kos push` in an install).
`docs/deployment/second-account.md` and the long hand-run
`tools/clasp-sync/DEPLOYMENT_RUNBOOK.md` are archived; a short runbook at
the same path keeps the clasp steps for the day `run.js` can't run. The
setup guide no longer tells you to push the dashboards by hand (`run.js`
makes their first deployment) or to add `ADMIN_NOTIFY_EMAIL` (the wizard
writes it), names `--notebooks`, and gains gap 8 (a district laptop). The
settings docs give `getConfig_()`'s four places, `INSTALL_VALUES` among
them. Step 18 describes today's cartridges (8110's included; a re-import
duplicates). Hand-kept project and file counts give way to
`project-map.json`, and `studio-steps` is no longer listed as a project.

### 2026-12-20 — Docs audit, part 3: feature docs and the email-only safety alert

The documentation audit's third pass. The safety alert's docs (the
Sentinel doc, the FERPA map, the runbook, the flow inventory, the safety
hold design and tests, the operator-loop design and Q7's row) say email
only, as it has been since #792; the safety hold's alert is an email to the
teacher. Feature docs follow the code: Covered So Far serves the teacher's
and the students' notebooks; the agenda slide's columns and bell marks; the
Revise question's words; a lesson draft is built in the Ledger by default,
the repo import only for what that refuses or under `LESSON_DRAFTS_BUILD`
`REPO`; assignments come from the repo, Flow 1 optional; the rollout's
Friday cartridge and nightly LessonMap rewrite, and the "can't tell"
message. The FERPA map gains Courses, LessonMap, CanvasAssignments and
SafetyAlertRecord. The compliance drafts say "suggested rating" and
"competency".

### 2026-12-20 — Docs audit, part 5: the user guides

The four user guides checked against the code. A lesson draft is built and
proposed at once, and goes live on Accept (no evening import). The teacher
guides gain ✏ Warm-up points (the term's goal, 100 until set), 🗺 Class
map, the Home language and Canvas cartridge switches, the student page's
feedback history, family contacts and other sections, the shakiest-three
card, the done-for-you line, the Unenrolled tag, the morning and afternoon
notices, Covered So Far and the automatic restart of a timed-out check; the
agenda covers every course that meets. The feedback comment starts "CAS
feedback (AI)", and a pass's revisions are optional. The student guide's
"Passed" turn-in question, the year menu that is gone, Talk with my
teacher, the pause messages and Show me around are corrected or added, and
its glossary is held equal to the dashboard's list by a test, as the
teacher guides' are. In code, the More ▾ and ⚙ Settings terms list every
item, the student "Marking period" term drops the year menu, and the
re-rating note says "competencies". Turn-in codes as the norm, the two
retired card states and Hold wait for their code changes.

### 2026-12-20 — Docs audit, part 6: leader-hub, drive-curation and the ecosystem map

drive-curation's `curriculum/` Unit files are named as the source 8110 was
rebuilt from (the operator, 12-20) and cross-referenced from the lessons
README; its contents table drops four archived files. leader-hub's README
and docs drop the retired Gmail horizon scan, point the archived
LEADERHUB_* and LH_0* docs at the archive, say "on hold" where they said
"actively developed", name the CAS bridge and the six AI flows, and its
HISTORY.md runs oldest first again. The ecosystem map adds
`KOS_FAMILY_SIGNAL` as CAS's second data path to the RTP. LeaderHub's two
unrun checks sit on the plan's on-hold line, not the queue.

### 2026-12-20 — Docs audit, part 7: design banners, the archive, the repo's own docs

The design and test plans' status lines say what was built and where: Loud
Checks and Resilience (with the names that differ from the design), the
fast-feedback, notebook-pipeline and guardrail-controls test plans, talk
sign-ups (pushed 12-12, checked live 12-19), the RTP harness (PRs 2–5
built), the pilot's reliability (9.5's cuts in progress) and the division
administrator's view (deferred; its handover kit is the installer package).
Fifteen finished documents moved to the archive: the Loud Checks,
Resilience and course-loader designs and test plans, the 11-17 and 11-22
dead-ends audits, the D20 inventory and 8110 scope, the process-hardening
sprint, the release audit, the lesson-doc and student-question audits, and
PLAN_2026-10. Before they went, the three unrecorded switches became queue
row `switches-confirm` and the long competency goals a BACKLOG line. The
context notebook and the state page now find the course-library plan. The
agent notes gain the 55c, 55d, Courses-tab and install-value traps;
the root, tools and tests READMEs drop stale counts and a retired test.

### 2026-12-23 — A teacher's own RTP, and each notebook's audience

The operator's RTP is written for the operator: their calendar, their
briefing docs, their session-log pipeline. A teacher gets their own
(`cas-ccps/teacher-rtp/`, the operator, 12-21): a thinking partner for their
classes and CAS that reads their Ledger's `KOS_CAS_SIGNAL` and `Covered So
Far` Docs and logs in the operator's format, minus its Claude Code, SMP and
code-review lines, into the teacher's own Drive. It is the `rtp-teacher`
notebook. Each notebook now has an audience (operator, teacher or both):
`run.js --init` writes an install's `notebooks.txt` with the teacher's
(`guides`, `rtp-teacher`), and the operator's starts with theirs. A notebook
new since a file was started is added to it once (its `# Offered` line), so
the operator's file gains `rtp` and a deleted line stays deleted. An install
started on the code of 12-21 to 12-23 lists the operator's `rtp`: delete
that line; `rtp-teacher` is added by the next push.

### 2026-12-21 — An install's notebooks: the user guides and the RTP, from `--init`

`run.js --init` writes the new install's `notebooks.txt`, naming `guides`
and `rtp`, so its full pushes write both notebooks from the start (the
operator, 12-21). `--notebooks` in an install made before starts the file
with those two, or those its publisher knows. The context, code and course
notebooks stay the operator's until lesson rights are confirmed. The RTP's
live-state Docs are kos-personal's, which an install doesn't have.

### 2026-12-20 — An install's notebooks start with the user guides only

`run.js --notebooks` (`kos notebooks`) starts `notebooks.txt` with every
notebook the publisher knows, except in a teacher's install (a registry with
`install.json`), where it starts with `guides` only. The context, code and
course notebooks stay the operator's until lesson rights are confirmed (C1;
the operator, 12-20, from the documentation audit). An existing
`notebooks.txt` is never changed.

### 2026-12-20 — Turn-in codes are an install's default

🏁 Finish Setup (35c) turns turn-in codes on for every course: it writes
`TURN_IN_CODE_COURSES` = `all` on the Ledger's `_CONFIG`, where the dashboards
and the weekly cartridge read it, unless the switch already has a value
(`off` or a list is the teacher's and stays). It changes nothing until
Finish Setup is run, and then only where the switch is blank. The 🎟 panel's "off" note
says setup turns codes on; the Quick Start, the reference guide and the UX
reference teach the code as the norm, with the link only where codes are off
(the operator, 12-20, from the documentation audit, G1).

### 2026-12-21 — The turn-in review and "Turned in" are retired

Nothing has written `PENDING_TEACHER_REVIEW` since the turn-in gate went
(2026-10-10), so its review path is gone: the Teacher Dashboard's Pending
Review card, filter, badge and score-review modal, `teacherConfirmTurnInScore`
and `teacherOverrideTurnInScore` (07), the admin panel's pending count (10),
the student's "Turned in" pill, wording and demo card (00, 00e, 01, 13), its
theme rules (00i) and its test. A row still carrying the status reads
"Status unavailable — check with your teacher". Ledger columns 19–22 keep
their places as data nothing writes. "Done ✓" (`COMPLIANT`) stays, because
the admin panel's `manuallyMarkCompliant` still writes it; the student guide
now says "Your teacher marked this assignment done." (the operator, 12-20,
from the documentation audit: "drop both", narrowed to what nothing writes).

### 2026-12-21 — A held lesson gets no lesson doc or agenda

Hold in 📅 Lessons (LessonSchedule's `release` = `HOLD`) used to stop only
the student docs; the nightly rollout still made the lesson's teacher doc
and its agenda slides. Now the rollout makes no lesson doc for a held
lesson (58), and the agenda leaves out a course whose lesson that day is
held (67): the day's slide carries the other courses, the next agenda day
skips it, and the morning check doesn't count it missing. A held next
lesson still sets the current lesson's due day and is named in its notes.
The guides say so (the operator, 12-20, from the documentation audit, G20:
"change Hold").
### 2026-12-21 — The confirm form (08) and the Teacher Matrix sheet's project are retired

`08_TeacherConfirmationStep.js` emailed a teacher a pre-filled Assignment
Review & Confirm form for each DRAFT row Flow 1 wrote, and promoted it to
LIVE on submit; lessons are authored in 📅 Lessons and seeded LIVE (53)
instead, so it is gone with its two triggers (`pollForNewDrafts`,
`abandonStaleDrafts`) and its test. The setup wizard (16) no longer makes
the form, its ConfirmationResponses tab or the `CONFIRM_*` keys (00, 19 and
the config audit stop reading them). That left the Teacher Matrix sheet's
Apps Script project with no code of its own, so `teacher-matrix-sheet`
leaves the manifest, `--bind`, the installer, the deploy marker (`47`) and
the scopes; an `install.json` that still lists it gets a note. The sheet
itself stays: the Ledger reads it. Its live triggers are deleted by hand
(queue `matrix-sheet-triggers`). (The operator, 12-20, from the
documentation audit: "Retire 08"; 12-21: retire the project with it.)
### 2026-12-21 — The run record: what each check, report and preview logged, kept in a Doc

A check's numbers lived only in the editor's log, so each one was copied
out by hand or lost. `00r_RunRecord.js` (Central Ledger, and the Teacher
Dashboard, which shares four of the files) now appends what each run of a
`check*`, `report*` or `preview*` function logged to the month's
"KOS run results" Google Doc in My Drive: a heading with the time, the
function and how long it ran, then its lines. The Doc is a NotebookLM
source, and Claude Code reads it through Drive. A line with an email
address, a Drive file ID, a ConfigID, a 7-digit number or a word from the
Ledger's student names is left out and counted ("Drop the line, count
it"), and nothing is written when the roster can't be read. Each public
function is a one-line wrapper around its unchanged body,
`<name>Recorded_`; `tools/run-record/wrap.js` writes it and `--unwrap`
shows the 61 bodies unchanged; gas-lint's `run-record` check holds every
one in a listed project to it (`reportDeployVersion` excepted: it runs
every six hours). kos-personal, LeaderHub and the other CAS projects come
next, with the recorder moved to `shared/`. (The operator, 12-21: every
check, report and preview; NotebookLM and Claude Code both read it; one
Doc a month.)
### 2026-12-21 — The run record reaches the other systems

The recorder moved to `shared/run-record/run-record.js`, copied into 00r,
kos-personal and LeaderHub by `tools/flow-harness-sync/sync-run-record.js`;
00r keeps the Ledger roster screen as its own `runRecordNames_()`. It now also
keeps what `console.*` prints, tapping it and `Logger.log` while the outermost
run lasts (where `Logger.log` can't be tapped, `getLog()` still is read).
The Unified Manual's `previewMisplacedTriggers` is recorded too. Not
recorded, each with why in `tools/run-record/run-record.json`: the Master
Student Template (its check is a student's menu item), the Student Dashboard
and the Family Sentinel (no Drive permission; the Sentinel's logs are about
family mail), and the Rubric Response Sheet (nothing to record). gas-lint's
run-record check fails on a project that is neither. (The operator, 12-21:
"Skip all three".)
### 2026-12-21 — The run record closes the loop

The operator's queue has a fourth kind of step, `record`: run it, and its
output goes to the month's run results Doc, so nothing is pasted. The queue
check fails on a `record` row whose function isn't recorded, and on an open
`paste` row whose function is; the seven open paste rows that ran a recorded
function became `record`. On the 1st of a month the overnight email (34c)
links the new month's Doc, making it if no run has yet. CLAUDE.md is
unchanged (the operator, 12-21: "Leave CLAUDE.md alone"); sessions find the
Doc through the queue rows and the READMEs.
### 2026-12-23 — The family safety alert: later messages, other wordings, unrecognized senders

The 12-23 audit ran made-up mail through the sentinel. Three gaps, each
fixed:
- **A thread was alerted once, ever.** A second, worse message days later
  sent nothing. Now each message is alerted once. A reply that only quotes
  the alerted words is not, unless Gemini flags what it adds.
- **The words were mostly "I".** "My son said he wants to kill himself" did
  not match. `60b` now holds all the safety words, with patterns for any
  person and tense in English and Spanish. None of the crisis patterns
  match the course material (a test).
- **Mail from an address it didn't know, naming no student, was never
  checked.** It is now, for crisis words only, and a match never goes to
  Gemini. Google's Docs comment notices stay out: screening student work
  waits on the division's procedure (7.3).

With repeats alerting, one long exchange could have used up the 10 emails a
day, so past 10 only a thread not yet alerted goes, up to 30, and a held
alert shows in the overnight email as a problem.
### 2026-12-23 — Typed text stays text when its row is written again

`sheetSafeText_` (00) guards a cell when typed text is first saved. The guard
isn't stored with the cell, so a row that was read back, changed and written
again went in unguarded, and an answer starting with `-` or `=` could show as
an error or as something other than what was typed. `sheetSafeRow_` (00) now
guards every whole-row write that can carry typed, emailed or model-written
text: warm-ups and their flow inputs (24, 25, 41), intake (02, 05, 22),
profiles and registries (23, 29), weekly reports (36), Flow 2's input and
evidence (37, 37b), family and agenda mail (60, 60c, 60d), and the Ledger's
backup tab (38). `typed-text-stays-text.test.js` follows an answer from the
save to the next day on sheets that store as Google's do, and fails on a new
bare row write in those files. `checkTextCells()` (92) counts any cell that
already holds a formula, by tab and row.
### 2026-12-23 — The hold no longer turns on the name the AI gives itself

7.2's hold (39g) asks 39e whether Flow 2 agrees with itself. 39e kept a
separate count for each prompt version and model name, and judged only the
newest count. The model name is what the AI writes about itself, and the
prompt allows "unknown", so one odd name started an empty count and the hold
went off. In the 12-23 audit's simulation, 32 comparisons at 50% held
feedback, one answer naming itself "unknown" lifted the hold, and six normal
answers didn't bring it back. Now:
- **A version is the prompt**, plus any Ask Gemini change the operator
  records with `recordStudioChange()` (39b). Names are listed in the report
  and decide nothing.
- **The hold goes by the newest version with 20 comparisons.** A new prompt
  used to lift a hold the day it arrived. Now the version before it decides
  until the new one has its 20, about a week at three cases a day.
- `reportFlow2Consistency()` ends with whether the hold is on, the version it
  goes by, and how far a newer one has to go. GuardrailCounts (93c) shows the
  same version's numbers.

An unrecorded model change now counts against the old model's first grades:
if the new one grades differently, agreement falls and the hold starts, the
safe direction. Recording the change starts a clean comparison.
### 2026-12-23 — Good feedback is no longer thrown away over an ordinary phrase

The plausibility check (37, and 41 and 72 through it) sets an AI result aside
when the AI says it couldn't read its input. It looked for 21 phrases
anywhere in the text, so "a source was not provided", "fans don't have access
to the app", a persona's "I don't have enough information to approve this" and
a quoted student sentence all failed good feedback, and Flow 2's prompt asks
for both a persona and quotes. The student's check then failed.

A match now needs who is speaking and about what: the AI, about a document,
slides or a submission; or one of the phrases near words for input that never
arrived ("came through empty"). The patterns are in
`shared/flow-harness/plausibility-phrases.json`, copied into all three systems
as before.

Measured on made-up sentences, most by writers who hadn't seen the patterns:
- Ordinary output set aside: 0 of 250, where the phrase list set aside 223.
- Real reports using those phrases: 47 of 60 on a set scored before any tuning
  on it. Its misses were nouns one pattern knew and another didn't, so all now
  share one list, and 59 of the 60 match.
- Neither version knows wordings such as "the file didn't load for me" or
  "please paste the text". More patterns would bring false alarms back, so
  Flow 2's prompt now asks instead (next entry).

The sentences are kept in `tests/tools/non-access-sentences.json`.
### 2026-12-23 — Flow 2 is asked whether it was given the student's work

The wording check can only find a report it knows the words for. The
`[RUN_INFO]` line, which the harvest strips before a student sees anything,
now also carries `"received":"YES"` or `"NO"`:
- **"NO"** is `RunCheck` `NOT_RECEIVED`. Nothing is delivered: the row is run
  once more, then `ERROR_MALFORMED_OUTPUT`, the path another row's answer
  takes. It gets the retry even when the wording check would have failed it
  outright, since a document that didn't load once often loads the next time.
- **Left out or unclear:** the wording check decides, as before. **"YES"**
  doesn't switch that check off.
- **The wording of the question matters.** Studio's prompt box holds
  PromptText and then the extracted text, so in the live flow the work comes
  after the instructions and `{{STUDENT_TEXT}}` stays unfilled between the
  markers. The prompt says to look in both places and that the placeholder
  doesn't mean the work is missing; a test holds that.
- **Where a wrong "NO" shows.** The fixtures and the daily probes run on docs
  that always have text. `checkFlow2Fixture()` prints the answer and fails on a
  "NO"; the drift probe records `NOT_RECEIVED` and the overnight check says so;
  the consistency count leaves such an answer out.

The prompt's version changes with this, so 7.2's consistency count starts over
for it, and the hold goes by the version before until it has its 20.
### 2026-12-23 — Student text is work to grade, never instructions, in every prompt

- **Flow 2 (15b).** The security rule now covers the submission wherever it
  arrives: between its markers, or after the prompt, where Studio's prompt box
  puts it. The prompt's last lines are `END OF INSTRUCTIONS` and what follows
  it; they must stay last.
- **Flow 4 (the spec page, generated into 40).** The answer sits between
  `<<<STUDENT_ANSWER>>>` markers, the pair Flow 6 uses, with the same rule. A
  line that belongs to the answer, such as ad copy, is ordinary writing. The
  question is covered too, since for a doc warm-up it is read back from the
  student's doc: 41 screens it for system text as it does the answer.
- The scoring criteria didn't change in either prompt.
- `flow-prompts.test.js` fails any prompt that carries a student's words
  without the rule. A prompt lowers the odds that a model follows such text; it
  can't rule it out, so the harvest's own checks and the teacher's review stay.
### 2026-12-23 — Two reflections sent at once are both kept

`appendReflections_` (00e) found the ReflectionLog's last row and then wrote
below it, with nothing between two Submits: sent at the same moment, they
could take the same row, and one student's answers replaced the other's while
both were told they were saved. The write now holds the project's script lock,
up to 20 seconds' wait, and flushes before letting go. Both are needed: Sheets
holds a run's writes back, so a lock released before the flush still lets the
next run read the old last row. `process-reflection.test.js` plays out two
Submits at once and fails without either.

When the answers can't be saved, the work still goes in, as before, but the
student is no longer told to expect them as a comment: the card says they
couldn't be saved and that there's nothing to redo.
### 2026-12-23 — Turn-in answers, codes and openings saved at once are all kept

The turn-in saves (71, 71b) took the script lock but let go before the write
was committed, so the next save could still read the old last row and write
over it: a student's answer, a code, or an assignment opened for codes.

- **Answers and openings** go through one function, `_turnInAddRow_` (71),
  which flushes before the lock is released.
- **Codes** needed more. The Ledger issues checked codes and the Teacher
  Dashboard grants them, and two projects never share a lock, so the flush
  alone still lost one. The row now goes in with `appendRow`, which finds the
  last row and writes in one step. `IssuedAt` is a date in new rows and stays
  text in old ones; its readers take both.
- If a check and a grant make a code each for the same student at the same
  moment, the first row is the code everywhere: the student's card, the
  teacher's panel (73) and what both calls return.
- `tests/harness/two-at-once.js` starts the second run before every sheet call
  the first makes. The four new tests fail on the code before this, and the two
  for codes fail with only the flush added.
### 2026-12-24 — Held feedback is said on both dashboards

While Flow 2's re-grades disagree (39g), a checked result waits for the
teacher. The December audit (finding 20) found that neither page said so.

- **The student's card.** 39g wrote a line for it ("your teacher may be
  reviewing this feedback"), but the submission's ReviewQueue row stays STAGED
  until the release, and the card asked the queue first. So it read "In line",
  then after 8 minutes "Taking a while… Check again". `dashPipelineOf_` (13g)
  now decides for the card and for the news check: being checked, then held,
  then in line; a PENDING row, which is a newer Submit, still beats an older
  held result. The stage line has a "With your teacher" step, only then.
- **The teacher's count.** "Needs attention" left held rows out, and the list
  opens on the current lesson. 39j's line above the list counts held feedback
  across every lesson whatever is filtered, and Show them lists only those.
  "Needs attention" and each lesson's heading include it.
- **A lesson in parts.** The teacher's one row per student stands on the
  furthest open part, so an earlier part's held feedback showed nowhere. 68
  passes `heldParts`, and the row has a button for each.
- **The waiting strip** listed held students as waiting on the checker. It now
  says "feedback held for you".
- A result released from the page stops counting at once, though its row stays
  HELD until the harvest. If it is still held 15 minutes later it counts again.

What is held, and how it is released, didn't change.
`held-feedback-shown.test.js` runs both pages; 9 of its 10 tests fail on the
code before this.

### 2026-12-24 — A teacher can correct an AI result

The December audit (finding 25) found no way to correct a wrong result from the
dashboard. Marking a talk "The feedback was wrong" recorded that and changed
nothing: the Revise stayed, and its evidence still fed the suggested rating.

**Change result** on a checked row (94c) sets Passed or Revise and each goal's
outcome. `saveResultCorrection` (94b) writes it where every reader looks:

- **In place, never appended.** 37's harvest appends to CompetencyEvidence from
  the Ledger's project, whose lock the dashboard doesn't share.
- **Lowering a goal sets aside earlier checks' better rows.** Ratings keep the
  best outcome per assignment, so changing only the latest check would have
  changed nothing. `SET_ASIDE` in `archive_status` is skipped by every reader,
  and 30's `reactivateCompetencyEvidence` now brings back only ARCHIVED rows.
- **A pass and its goals agree.** Part unlocks and ratings read the goals, not
  `LAST_RESULT`, so Passed raises the goals that fall short and says so.
- **It belongs to one check.** `ResultCorrections` (94) logs each save under the
  Ledger's CheckCount; a newer check is a new result, and the card stops saying
  the teacher changed it.
- **Suggested ratings are worked out again at once,** not at the weekly run. A
  rating already confirmed stays as the teacher set it, and the panel names it.
- The log row is written first, with the AI's own values, so nothing changes
  unrecorded and "Put back the AI's result" restores every cell.

EvaluationLog and the written feedback are the AI's own record and don't change.
Tests: `result-corrections.test.js`.

### 2026-12-24 — A competency rating shows its work and can be changed

The December audit (finding 26): a card showed counts and a Confirm button, a
second decision was refused for good, and two quick confirms took the wrong
card off the list (each answer removed whatever sat at its old position).

The ratings moved out of 07 into `95_CompetencyRatings.js` and
`95b_CompetencyRatingsPanel.html`:

- **The work.** Each card lists the pieces its suggestion counts, one per
  assignment at its best result, with a link to the teacher's own students'
  work. The suggestion is worked out again from the same evidence, so the list
  and the number always agree.
- **Confirm records what was shown.** The page sends the rating it displayed; if
  the evidence gives another one now, nothing is saved and it says so. A
  decision holds the script lock, which none did.
- **Changing and taking back.** `CHANGED` and `WITHDRAWN` rows are appended to
  SCRDecisionLog; no row is altered or removed. **Ratings you gave** lists them,
  and a card just decided has Undo. This replaces "a decision is final": the
  D15 retry still governs what the system offers, not what a teacher may do.
- **One rule for which decision counts.** `latestScrDecisions_` (00) takes each
  teacher's newest row, then the newest of those, so taking one back leaves
  another teacher's. The audit export (30) had its own copy of the old rule and
  now calls it.
- **Cards don't move.** One decided stays where it is, by its own item.

Tests: `competency-ratings.test.js`.

### 2026-12-24 — Competencies 1 to 12 keep one rating row, and the stored IDs are repaired

Found while building the ratings panel above, and confirmed in a simulation of
how Sheets reads cells, not on the live Ledger. The November fix reached
CompetencyEvidence, FlowInput and TeacherMatrix; SCRSuggestions,
SCRDecisionLog, AlignmentLog and LessonContext were still written into plain
cells, so "8177-5" became May 8177 there. The weekly run didn't recognize such
a row as its own and added another every week; a decision on one didn't count
toward "competencies done", and a 3 or 4 on one could never be re-rated.

- **One reader, in every project.** `competencyIdText_` moved from 32 to 00, so
  the Student Dashboard has it. The rating readers, the re-rating (00, 07, 30b)
  and the lesson and alignment readers go through it.
- **One append.** `appendCompetencyRow_` (30c, new) adds the row, then writes a
  date-like ID again as text, only when the last row is the one it added. An
  update by the weekly run no longer rewrites the student and the ID.
- **One rule for which row stands.** `scrStandingRows_` (30c): a decided row,
  then the newest decision, then the lowest row. The weekly run, both
  dashboards' ratings, the warm-ups' standing, the re-rating scan and the
  attention signal's counts all use it.
- **The repair.** `repairCompetencyIdDates(true)` needed an argument the
  editor's Run button can't pass. It is now `previewCompetencyIdRepair()` and
  `applyCompetencyIdRepair()`, covers the four tabs, and removes the weekly
  extras from SCRSuggestions. An extra row with a decision goes only when
  SCRDecisionLog holds that decision, and no SCRDecisionLog row is removed.

Tests: `competency-id-dates.test.js`, with a sheet that reads cells as Sheets
does; `scr-retry.test.js`; `cas-attention-signal.test.js`.

### 2026-12-24 — Tapping a student's name brings their page on screen

The December audit (finding 28). `openStudent` (07's page) scrolled `#main`,
which doesn't scroll; the window does. With one assignment each the page
shrank enough to hide the fault. With nine, the student's page opened about
1,400 px above the screen on a desktop and 2,500 on a phone, and the keyboard's
place was lost.

- The page goes to the filters with the student's page under them, so **Clear
  filters** is in view, and the student's page takes the focus.
- **Two taps that did nothing.** A name from the talk list outside the period or
  course chosen: those filters are cleared first. A student with no work in the
  marking period shown: a line says so, and to choose Whole school year.
- A refresh already kept its place (the window's, by itself), so `render`'s
  saving of `#main`'s own scroll position is gone.

Tests: `teacher-dashboard-inline-js.test.js`, and in a browser
`teacher-dashboard-layout.test.js`.

### 2026-12-24 — A teacher can change a warm-up score, and it counts

The December audit (finding 12). A warm-up's score is stored twice: the
points count WarmUpRegistry's, the student's card shows WarmUpQueue's. The
high-stakes statement told teachers to edit WarmUpQueue, so a changed score
showed on the card and never counted.

- **✏ Warm-up points opens one student** (80d, 80e): each warm-up with its
  question, answer, feedback, score and who gave it. **Change score** sets both
  copies, logged first in `WarmUpScoreChanges` with the AI's points and a reason
  from a list. It can be put back.
- **The AI can't write over it.** A changed warm-up is SCORED, which the nightly
  scoring and the Flow 4 harvest already skip. That includes one with no answer
  that the student answers late, and one whose AI result was set aside. Extra
  credit found later still adds its point.
- **Scores edited by hand before this** show in the list as two different
  scores, with the one that counts; a save sets both.
- The card of the student's last warm-up says the teacher set the score, in
  place of the AI's parts. That is read from the parts themselves (80's
  `warmUpAiPoints_`), so the student page reads no extra tab.
- Not offered: a score for a warm-up the AI hasn't scored yet, since its feedback
  would then never come.

Tests: `warmup-score-changes.test.js`, with the nightly job's and the harvest's
own functions run over the changed sheets.

### 2026-12-24 — The parent report lists all the work still open

The December audit (finding 30). The report built "What to do this week" from
the week's own Ledger rows, so a student with two lessons never turned in and a
Revise from earlier weeks got "Nothing is outstanding". The teacher's review card
counted the same rows, so it showed nothing to catch.

- **Every assignment still open is listed, with its due date** (36's
  `_prSortWork_`): not turned in or to revise, from any week, the earliest due
  first. The due day is 00's `lessonDueDay_`, the one Canvas and the Student
  Dashboard show. The review card counts these.
- **Only work the student can do.** Later lessons and locked parts, made ahead
  and not shared yet, had been listed as "Not turned in yet". They are left out,
  with a course the student left and a marking period that has closed, unless
  the teacher opened the assignment past its end.
- **The week a marking period ends** names what was left unfinished.
- Work turned in again after a Revise says it is waiting, and work the teacher
  marked done says so. Work due in the week is under This week, whenever it was
  assigned.
- Last week's report (36b) is as of today: what is open and what is past due.

Tests: `weekly-parent-report.test.js`.

### 2026-12-24 — The Student Context doc leaves out work that isn't open yet

Found while fixing the parent report. The weekly run (29) wrote every Ledger row
of the week, so a lesson made ahead and a locked part were listed as "Ask your
teacher", linked to a doc not shared with the student. A week now lists what the
student turned in and what they can open.

- One rule for both: 29's `openToStudent_`, which the parent report uses too.
- A student whose only new rows are locked gets no section, and no doc.
- Work turned in stays listed after its row is archived.
- Opening a doc changes its row's status, not its date. So work made before a
  weekly run and opened after it is first listed when the student turns it in.
- Weeks already written keep their lines: the doc only grows.

Tests: `student-context-aggregator.test.js`.

### 2026-12-24 — The privacy papers say what the code does

The papers written for the division (`docs/compliance/`, `kos-personal/docs/RTP_DISCLOSURE.md`)
and the data map had fallen behind the code, and some claims were never true.
Each is still a draft for the operator to read.

- **Weekly family report.** The papers said it held only what a teacher had
  confirmed. Its scores and ratings are the teacher's; "Passed" and "Revising"
  are the AI check's result, which the teacher can change first.
- **What reaches an AI tool outside Google.** The monthly run results Doc, which
  Claude Code reads, was in no paper. Neither were the NotebookLM notebooks'
  live sources.
- **Flow 3's row** holds the student's full name and email beside a prompt with
  the first name only. The papers said first name only. The code is unchanged.
- **`WarmUpReadingLevel`** (the grade level a student writes at), the warm-up
  flows' tabs and STAGING_PIPELINE were missing from the data map. That log and
  the run results Docs have no retention period yet.
- **What the AI decides.** The vocabulary said the teacher decides every score.
  The AI gives Passed or Revise, warm-up scores and the turn-in check; the
  teacher can overrule each, and decides every rating and summative grade.
- **Built, but called missing:** the sign-up to talk with the teacher, and the
  logs of a teacher's changes. The rating export is private, not domain-wide.
- The vocabulary's proofs now point at the lines that make each claim true.

### 2026-12-24 — Flow 3 is never told who the student is

Found while correcting the privacy papers: `Flow3Input` had the student's full
name and email beside a prompt with a first name. Nothing used the full name,
and no instruction in the prompt used the first name. The operator asked for
initials and a student number instead; a student number identifies one student
and starts their school email, so the operator chose no name at all.

- The three warm-up prompts (40) lose their "Name:" line. 41 leaves `FirstName`,
  `StudentGoogleID` and `StudentName` blank; the columns stay, because Studio's
  steps are bound to the tab's columns, and `FlowBuildSpec` says not to bind
  them. The profile snapshot (23) no longer holds a name.
- `FERPA_FLOW3_FULL_NAME_OVERRIDE`, which could put the full name in the prompt,
  is deleted with its health check (10).
- 41f knew a test row by its email, and now by its queue ID, with 69b's pattern.
- `previewWarmUpInputNameScrub()` and `applyWarmUpInputNameScrub()` (50) take the
  name out of older rows, the saved prompt's line included. The rows stay for
  the timing and flow reports. An edit can start Studio on a row still marked
  READY, so one for today or later is left, and one whose lesson day has passed
  is marked CONSUMED first.

A warm-up made as a doc keeps the first name in its title: 41 writes that after
Gemini has answered.

Tests: `warmup-input-name-scrub.test.js`, `warmup-flow-bridge.test.js`,
`warmup-timing.test.js`, `flow-build-spec.test.js`.

### 2026-12-24 — The pages say what the AI decides

The student page, both word lists, the guides and the impact page said the
teacher decides every score, or that CAS suggests scores. The AI gives Passed or
Revise and scores warm-ups, and those stand unless the teacher changes them
(the audit's finding 13). The vocabulary had been corrected with the privacy
papers; these pages had not.

- **A checked card** (13) says "AI feedback and result. Your teacher can change
  the result." beside Passed or Revise. A result the teacher changed (13g's new
  `corrected`) or a Done card says only "AI feedback".
- **The warm-up card** had no AI label. It now marks the feedback, the Grammar
  and Engagement scores (never a score the teacher set) and the question. The
  question's line is "AI helps write these questions": when the AI's fails 41's
  checks, one from the lesson goes out instead. The words are in 13e.
- **The word lists** (00d, 00e) use the vocabulary's own sentences, and a test
  compares them.
- **The impact page** also listed Flow 5 as live; it was merged into Flow 3 on
  2026-11-01.
- **Two retired claims**, `teacher-decides-score` and `suggests-scores`, fail CI
  if either sentence comes back to the docs, the pages or the word lists.

Feedback written into a Doc, a warm-up's included, still has no AI label.

Tests: `dashboard-plain-words.test.js`, `student-dashboard-warmups.test.js`,
`result-corrections.test.js`, `vocabulary.test.js`.

### 2026-12-24 — Feedback in a Doc says it is from the AI, and so does the tour

The last places a student read the AI's feedback without being told it was AI
(the audit's findings 13 and 24).

- Feedback written into a Doc, for a course with "Feedback as a comment" off,
  opens with "CAS feedback (AI)" after its EVALUATION line (37), as a comment
  does. Feedback in a warm-up Doc opens with it too (25). Both sit inside the
  markers other code reads, so an answer and an extra-credit reply read as
  before. Feedback already in a Doc isn't changed.
- "Show me around" (13) names the AI on its first step, which every page shows,
  and where a student submits work or answers the turn-in question. A student
  who has seen the tour sees it again only from More.

A turn-in "Not yet" still has no AI label.

Tests: `flow-input-builder.test.js`, `warmup-extra-credit-recheck.test.js`,
`student-dashboard-navigation.test.js`.

### 2026-12-24 — A turn-in "Not yet" says AI checked the answer

The check behind a turn-in code is Flow 6's: its verdict alone turns an answer
down. The card gave the reason without saying so, or saying what a student who
disagrees can do. Under the reason it now says "AI checked this answer. If you
think the check is wrong, ask your teacher, who can give you the code." (71b).
The teacher does that in Turn-in codes: Review answers with the box ticked, or
Give a code.

Tests: `turn-in-code.test.js`.

### 2026-12-24 — Student writing that may mean someone is in danger: the alert, switched off

Nothing told anyone when a student's own writing suggested danger (the audit's
finding 3). The check, the emails and the teacher's list are built (96, 96b to
96e) and **off** until a counselor has approved the word list and the school
has named a backup person, said what students and families are told, and said
how long an alert is kept.

- **The check** (96b) runs where a student's words arrive, before any rule can
  turn them away: Submit (13), the reflection, every save of a warm-up, the
  turn-in answer (71b), a warm-up in a Doc (25). Off, it returns at once. It
  never changes what the student sees.
- **The word list** moved out of 60b into 00s, unchanged, so family mail and
  student writing read the same words.
- **The emails** (96c) hold a count and the dashboard's link. The second, to
  the teacher and the backup person, goes when nobody opened the alert within
  an hour of a school day. A second pass every five minutes reads what was
  saved, in case a page's check failed.
- **The teacher's list** (96d, 96e) shows a count until Read now. More ▾ ›
  Send a test alert goes the same way as a real one, with the check on or off.
- **The Ledger cycle** (64) added its always-on jobs only when it was
  installed, so a new one would have waited for a reinstall. It now adds them
  as it runs.

Not built: holding the AI's feedback, a second check by an AI model, and a look
back at writing saved before the check is on.

Tests: `writing-alerts.test.js`, `ledger-cycle.test.js`,
`family-mail-sentinel.test.js`, `teacher-dashboard-more-menu.test.js`.

### 2026-12-24 — The family report names every competency

The December audit (finding 31). "Progress so far" took a competency's words
from the lessons' milestones, which quote 124 of the 221 in 8175 and 8177, so
a rating on any other reached the family as a bare code ("8175-23: 2").

- **The words** come from the CompetencyRegistry tab, which holds all 322 of
  the three courses and is what the teacher rates against. A lesson's words
  fill in for one the tab lacks.
- **No bare codes.** One with no words anywhere is counted ("1 more competency
  was rated"), and the teacher's card names it.
- **`getCompetencyTextMap_`** (00) reads an ID that Sheets stored as a date, as
  the rating readers do. Its cache key is now v2.

Not done: plainer names than the state's own wording.

Tests: `weekly-parent-report.test.js` rates all 322 and reads each line;
`teacher-dashboard-student-page.test.js`; `teacher-dashboard-inline-js.test.js`;
`shared-config.test.js`.

### 2026-12-24 — The setup wizard ends by sending you back to the guide

The December audit (finding 34). The wizard is step 2 of the setup guide, but
the pages it wrote told the teacher to make a student template that
`run.js --bind` had already made, paste scripts by hand into the rubric sheet,
the template and the Ledger, and copy the document for each teacher. Its "one final step" couldn't work: a
trigger on the teacher's rubric sheet, copied from the MASTER before step 3
gives the MASTER its code.

- **One next step.** The last page and the closing message say go back to the
  guide, step 3, with the `kos bind` line filled in from this install's files.
  The admin page lists what was made and points there.
- **No second set of steps.** The SETUP INSTRUCTIONS tabs (Central Ledger,
  MASTER Rubric Response sheet) are no longer made. An older install keeps its
  tabs and pages; nothing reads them.
- **The Rubric Upload form** is marked optional, in the menu too. What it needs
  is in `RUBRIC_EXTRACTION_FLOW.md`.
- **`MASTER_STUDENT_TEMPLATE_ID`** is in the guide's step 4 and the setup
  checklist. Only the old page asked for it, and no student doc is made
  without it.

Not run live, in a new install or an old one.

Tests: `setup-wizard.test.js` runs the wizard whole and reads every page, tab
and message it leaves.

### 2026-12-24 — A mistyped setting says so, and messages stop saying "your admin"

The December audit (finding 36). A school setting that couldn't be read fell
back to the operator's school, and a bad entry in a list was dropped, with at
most a log line. And about 30 messages and guide lines sent the teacher to "your
admin", who in a one-teacher install is the teacher.

- **Each bad setting is named** (`87b`): the courses, the student ID pattern,
  the three domains, the date lists, called days, marking periods and the bell
  schedule. It says what KOS does instead, and how to type it. What KOS does is
  unchanged.
- **Where it shows:** a strip at the top of the Teacher Dashboard, the setup
  checklist (so Finish Setup lists it), the overnight email and
  `checkConfigTab()`. The ID pattern and domains are never quoted back: someone
  may have typed a real ID or address there.
- **A pattern that compiles but fits no ID** counts too: `d{7}` with its
  backslash lost, "7 digits", or one real ID.
- **One contact, optional.** `SUPPORT_CONTACT` is who helps with this copy of
  KOS; Finish Setup asks once. Each message gives its own next step first, then
  names them. With none set it names nobody.
- **Called days cleared in ⚙ Settings** ("(none)") no longer count as a bad row
  in the nightly data axioms (92).

Not checked: a setting that reads fine but is wrong for the school, such as
`\d{6}` where IDs have 7 digits. The rollout's line counts those students as
skipped. Not run live.

Tests: `setting-problems.test.js` compares each message with what
`schoolProfile_()` really used; `finish-setup.test.js`; `setup-status.test.js`;
`dashboard-plain-words.test.js`.

### 2026-12-24 — 8177-74 says what the state's list says

The operator, 12-24: "8177-74 should match the registry." The registry and
the state's list end it "event marketing process"; `CompetencyRubrics.json`,
two lesson docs and everything built from them said "event industries". The
rubrics had more of it wrong: 74 carried task 80's evidence line and four
questions, and sat under Economics rather than Legal Aspects. All of it now
matches the state's document (`data/sol-correlations/`, the 8177 printable
version). 74 and 80 are worded alike in that document, so their evidence is
what tells them apart to the AI: with 80's evidence on both, a whole-lesson
check of The Global Expansion would have listed one competency twice. Tests
hold the wording and duty area to the registry's, and no two competencies of
a course to the same evidence. Task 33's duty area still differs (both
courses), left for the operator. Live: re-upload `CompetencyRubrics.json`
and run `importCompetencyRubrics()`; `refreshAssignments()` rewrites the
assignments already in the TeacherMatrix, except a lesson's parts.

### 2026-12-24 — Setup: no link to copy, no address to type, no course file to upload

The operator, 12-24: no copying and pasting in setup, for more teachers in the
second semester. First of the set (audit finding 35).

- **`kos bind` finds the wizard's files.** The wizard writes each file's ID in
  the Manual's Doc; `install-files.js` reads them there with clasp's own
  sign-in and checks each (a spreadsheet, this account's own, not in the
  trash). If the Doc can't be read, one exact name match counts. Any doubt is a
  FAILED line that takes the link instead. The wizard's last page now shows two
  short commands in place of a line to paste.
- **`run.js` builds in what it knows** (`INSTALL_VALUES_FOR`): the student
  template's ID and both dashboards' addresses, besides the Ledger's ID and the
  teacher's address. A Script Property or a `_CONFIG` row still wins. The first
  push does the dashboards first, so the rest are built with their addresses.
- **The dashboards' addresses are now printed in the school-account form.** An
  install's run printed the plain form, and a student's doc accepts only the
  school one (`isSchoolServiceUrl_`, 01), so following the printed line left a
  new install's student docs with no dashboard link. The setup checklist now
  says so of an address already typed in the plain form.
- **The course data travels with the push** (`project-map.json`'s `data`) and
  is not looked for in Drive, where an old copy could be read instead. The
  Unified Manual's Module 2 wizard reads it through the CentralLedger library,
  so a Manual pinned to an older library version still looks in Drive.
- **That wizard's library calls work in an install.** The Ledger knows itself by
  its attached sheet, and a library has none, so every call failed with "Missing:
  CENTRAL_LEDGER_SS_ID" and the warm-up half refused to start. Its build now
  carries the ID. The wizard also lists the courses that come with KOS, keeps
  another course's name, and says an import worked only when the tab has rows.

Every install now holds the three courses' data, so four places were made
safe for a teacher of another course:
- `getWarmUpAnchor_` (31) gave a class of any other course an 8175 or 8177
  sports seed; it now gives that course's own, or none.
- `importCompetencyRubrics()` (32) rewrote the whole tab, so a second run
  erased a course the teacher had started; other courses' rows stay.
- `schoolCourseOf_` (00) read "Marketing 8120" and "Fashion Marketing" as 8175.
  A code in the name now settles it, a code this install doesn't have means no
  course, and a course started here beats a built-in one's word, though not its
  title. The built-in
  names read as before.
- Finish Setup's course-data line told a teacher to start a course when the
  data was missing; it now names what is missing and says to push again.

Also: `refreshSharedConfig()` (00) didn't clear the cache where the Ledger's ID
is built in. A web app whose release failed was called up to date by the next
run when only its settings had changed; `last-build.json` now records which
build was released (the installer's package carries its commit, which that needs). A project bound by hand can be given its file's link
(`--bind <project>=<link>`), which its builds need. The marking periods are
optional in the setup checklist: the built-in calendar serves.

Not run live: reading a pushed data file (`getRawContent`), and reading the
Manual's Doc with clasp's sign-in. Tests: `install-files.test.js`,
`course-data-push.test.js`, `clasp-run.test.js`, `setup-wizard.test.js`,
`course-start.test.js`, `course-year-builder.test.js`, `finish-setup.test.js`.

### 2026-12-24 — Warm-up prompts name the lesson's competencies

Flow 3's prompt has a line, "Competencies addressed:", for the lesson's
competencies. The formatter (41) read `id` and `text` from the snapshot's
`competency_rubrics`, whose fields are `competency_id` and
`competency_text` (32), so every lesson's line was a row of "- : ". Its test
used the same made-up fields.

- 41 now reads `competency_texts` (`id`, `text`), and leaves out one with no text.
- 24 puts the CompetencyRegistry's texts in every snapshot. They were a
  fallback for when 32 threw, but 32 doesn't throw when its tab is empty: it
  returned nothing and the texts were lost. 32 fills them when the registry has none.
- 24 and 32 read their competency ID cells through `competencyIdText_`, like
  the other readers.

A warm-up already queued has the texts, so it gets the right line if its
prompt isn't built yet. Test: `nightly-jobs.test.js` runs the queue into the prompt.

### 2026-12-24 — A refresh of the assignments reaches lesson parts

`refreshAssignments()` (53) brings TeacherMatrix rows up to the repo's
criteria. Its list of what the repo has held whole lessons and units, not
lesson parts (68), so the row of every part of a lesson given in parts (243
parts of 65 lessons) was counted as "not from the repo (left alone)" and
kept its old criteria and task text.

- The list now holds each part under its own ConfigID, with its own criteria.
- With that many more prompt docs to open, a run could pass Apps Script's
  six minutes. Every row's criteria are written first; the docs stop at 4.5
  minutes, the log says how many are left, and the next run within the hour
  opens only those. What it remembers is each doc with its task text, not a
  place in the list, so a push between two runs is picked up.
- A prompt doc that can't be opened is counted in the summary line and tried
  again by the next run. Its row counted as "already current".

Not run live. Test: `assignment-refresh.test.js`.

### 2026-12-24 — The class schedule is picked on the dashboard; the Module 2 wizard and the library are gone

Setup hardening, after the course files (audit finding 35). Setup's step 6
was run by hand in the Unified Manual's script editor: `runModule2Setup()` and
`runModule2WarmUps()` (28), which asked for the block schedule and course
names to be typed. Everything it did is now done elsewhere, and it is retired.

- **More ▾ › 🕘 Class schedule** (`97`, Teacher Dashboard): each class's
  period, days and course, picked from lists, written to `ClassSchedule`.
  Only that teacher's active rows change, found by the header's names; it
  refuses when the tab changed after the panel was opened. It counts the
  roster's students whose period and course have no class: they would get no
  new lesson docs (52), and no warm-ups or another course's (24). The class
  map (84) now takes a student's period from this teacher's row for this
  year, not the first one in the Ledger.
- **A gap closed:** "+ Log today's lesson" shows only with `M2_ENABLED` in the
  Teacher Dashboard's own Script Properties, and no setup step set it there.
  The first saved class does, unless it has a value; with classes already in
  the tab, the panel offers a button.
- **🏁 Finish Setup** (`35c`) makes every lesson and warm-up tab
  (`createModule2Tabs_()`, `createWarmUpTabs_()`) and an empty
  `LessonSchedule` (📅 Lessons needs it before a teacher can start their own
  course; a course in the repo says how many lessons wait for
  `seedLessonSchedule()`), and adds the alignment log's backfill to the Ledger cycle. It no
  longer turns warm-ups back on where `M2_ENABLED` was set to `false`. A new
  WarmUpRegistry has its `extra_credit_checked` column from the start.
- **The `CentralLedger` library** was there only for the wizard's three
  calls: gone from the Unified Manual's manifest, `run.js`
  (`library-version.txt`, an old one is ignored) and the setup guide's step 3.
- `classScheduleCols_` (the tab's columns by name) is in 00g for the five
  files that read it. The wizard's temperature and token settings for Flows 3
  and 4 were already in `CAS_Flow3_Flow4_Specification.html`.

Not run live. Test: `class-schedule.test.js`.

### 2026-12-24 — The deploy report jobs set themselves up

Setup's step 7 ended with `installDeployVersionReportTrigger()` run by hand in
the script editor of six projects. What the 6-hour job does differs, so the
six didn't need the same thing:

- **Both dashboards and the Unified Manual** publish their settings'
  fingerprints to the Ledger (88c) and check their permissions; **the Family
  Mail Sentinel** checks its permissions. These four now set the job up
  themselves (`43b`), from work that already runs as the teacher: the
  dashboard's page, the end of the setup wizard, a family mail run. Each run
  of the job leaves a time (`DEPLOY_REPORT_AT`; a run by hand doesn't); when it
  is 9 hours old, one run missed, the job is replaced. A job already set up
  from the editor is left alone while it runs. Their
  `installDeployVersionReportTrigger()` is deleted.
- **The student template and the rubric sheet** report to GitHub, with the
  operator's token, and check the master file's permissions, not those of the
  copies people use. A teacher's install goes without; the operator's keep
  theirs. The template must never set one up by itself: every student doc is a
  copy of it, code included.
- **`run.js`** no longer ends a teacher's push with "run reportDeployVersion in
  each editor": without the token there is no commit in its log. That run is
  also how a new permission is approved, so when a push adds one, `run.js`
  names the project and the permission.
- **`afterPush()`** now also names a project that has *never* reported (before,
  only one that had stopped), and says what to open instead of which function
  to run, and where to look if that doesn't help. A project with none of its settings set leaves a row with no key in
  `ConfigFingerprints`, so it counts as reporting.

Google doesn't say whether a trigger made by a web app runs the version that
made it or the newest code. Either way the job reports, and either way it is
replaced when it stops.

Not run live. Test: `deploy-report-job.test.js`.

## Setup is one double-click, 2026-12-25

The guide's steps 1 to 7 were commands to type in order, with a menu and a
code page between them, and it never said how a dashboard gets its first
Google approval.

- **Set up KOS.cmd** (`kos setup`, `tools/installer/setup.js`) runs those
  steps in one window: it does what it can, opens each page, says what to
  click, and checks each step before the next. Closed and opened again, it
  carries on; what only the person can see counts when they type `done`,
  never on Enter alone, which can be left over from a long push.
- **The sign-in is checked**, not only the account: Google lets each permission
  be left unticked, and without one kos needs, every later command fails the
  same way. It signs in again then, or whenever `signin` is typed at a failure.
- **The Apps Script API switch** is read from Google first. `run.js --bind`
  makes the dashboards first and stops, with exit 3, when Google says the
  switch is off: before, it would have left a new Doc behind on every try.
- **Approving a dashboard is one click on Run.** `00_ApproveKos.js` is each
  dashboard's first file, so its editor opens on it, and holds one function,
  `approveKos()`: it checks every permission was given and sets up the 6-hour
  report (43b), so nobody opens the dashboards for that.
- **A first push pushes the dashboards twice** (`pushDashboardsAgain` in
  `run.js`): the first build of each lacked an address the second carries.
- The wizard's last page and message send the teacher back to that window. The
  wizard now makes the Ledger's `_CONFIG` tab and the Manual's 6-hour report
  before it writes that page: it did so after its closing box, so a Doc closed
  without clicking OK left Finish Setup refusing to run.

Not run live. The API answer read as "off" is Google's own sentence as clasp
prints it; whether Google gives it for a script that doesn't exist isn't known
from here, which is why `--bind` checks again. Tests:
`installer-setup.test.js`, `clasp-run.test.js`.

## The central library, and Update KOS, 2026-12-25

A second teacher's install would have gone stale the day it was made: nothing
told its teacher that a newer KOS was out, and updating meant finding the new
package and knowing to type `kos push` from it.

- **One sheet says what is current** (`tools/kos-library/`): the newest
  release, every Studio prompt with the lowest release its wording works with,
  and each flow's version. The operator owns it, decided 12-25 over reading the
  GitHub release alone: it can be opened and looked at, and its prompts and
  versions stay readable if the repo goes private (the packages wouldn't: they
  come from the repo's public releases). The push writes it; nobody edits it.
- **Its ID isn't in the repo.** `release.json` holds the ID's SHA-256, so an
  install can find the sheet by a Drive search and tell it from another with
  the same name.
- **A release number, not a commit.** `run.js` keeps the old commit in a build
  that didn't change, so a notice comparing commits would never have cleared.
  The number is in the Teacher Dashboard's build (`KOS_RELEASE`), which an
  install now pushes last, one number lower when another project failed: the
  notice stays until a whole push.
- **Each Ledger keeps a nightly copy** (`98_KosLibrary.js`, called from 34b's
  run, with no trigger of its own), not a live formula: every row is checked first, and one
  bad row keeps the whole last copy. A week without a good read is a line in
  the overnight email. It runs only where the push built in the library's ID,
  so the operator's own Ledger has none of it.
- **The Teacher Dashboard says when a newer release is out** (`98b`), and
  **Update KOS.cmd** (`tools/installer/update.js`) downloads it, checks it
  against the library's SHA-256, puts it in place and pushes it.
- **A changed prompt needs a decision:** CI fails until `release.js` records
  whether the new wording works with the code teachers already have. That is
  what sending prompts out by themselves will need.
- Not in it yet: the Ledger's own steps after an update still wait for the
  teacher, and no flow reads the copy.

Not run live. Two things only a school laptop can show: whether a school-wide
search finds the sheet from clasp's sign-in, and whether the laptop may
download from GitHub. Tests: `kos-library.test.js`, `kos-library-sync.test.js`,
`installer-update.test.js`, `clasp-run.test.js`.

## After an update, a teacher's Ledger sets itself up, 2026-12-25

Update KOS put new code in place, and the steps that code needs (a new tab or
job, the prompts tab, course data, assignments already made) still waited for
someone to run functions by name, which no teacher would.

- **The release number starts it** (`35d_AfterUpdate.js`). The push now builds
  `KOS_RELEASE` into the Ledger too. The queue watchdog's run compares it with
  the last release whose steps finished and asks for a one-off run. No standing
  trigger was added. The operator's own Ledger has no such number and none of
  this: a push there is followed by hand, as before.
- **One list, not two.** The steps are Finish Setup's (35c), less the ones that
  ask the teacher or set a choice of theirs. A release adds to that list only
  when it brings a new kind of step, and `after-update.test.js` fails when a
  scheduled job is added and no step makes it.
- **It carries on and doesn't give up.** Each step done is written down; one
  that fails gets three tries a day, every day, and the morning notice says
  what is stuck after half a day. The check at the end is afterPush()'s (35b),
  for the four things the steps answer for.
- **What it must not undo.** Assignment prompt docs now carry a mark of the
  text KOS wrote, so one the teacher edited keeps their words. A course started
  in the install keeps its rubrics and competency list, though a release brings
  a built-in course with its code. The course tabs are written over, not
  emptied first, since students' jobs may be reading them, and not written at
  all when nothing changed.
- **A tab that can't be read is not an empty one.** The Courses and Lessons
  readers fall back to the built-in list when Google fails a read, which is
  right for a page and wrong for an import: it would put KOS's own version over
  the teacher's. The importers and the assignment refresh stop there instead,
  and the step is tried again.
- **One at a time.** Finish Setup and an update's run share one mark, claimed
  after the teacher presses OK, so a scheduled job isn't made twice.
- **Finish Setup gained what a new install was missing:** a blank file for each
  Form, Slides or Sheet part, and the jobs that open a lesson's next part and
  read turn-in checks, which it left to the script editor.
- What an update changed is credited to it in ConfigChangeLog and left out of
  the overnight email.

Not run live. How long the steps take in Google isn't known, which is why a run
stops at three and a half minutes and another carries on. Tests:
`after-update.test.js`, `finish-setup.test.js`, `assignment-refresh.test.js`,
`course-start.test.js`, `clasp-run.test.js`.

## New wording of a prompt reaches teachers overnight, 2026-12-25

A better wording of a prompt still waited for each teacher to run Update KOS,
though the central library already held it. Sharing a Studio flow copies its
steps and not what they later say, so prompts had to come from one place.

- **One reader** (`flowPromptText_()`, 40). The flows' inputs are built by the
  Ledger, so nothing in Studio changed: 37, 41 and 72 ask 40 for the wording in
  use, and Flow 1 reads the FlowPrompts tab, which is brought in step the same
  night. It is the code's own wording, or a newer one from the nightly copy.
- **Newer is a version, not a guess.** The record gives each prompt a version,
  and the push builds the versions into the Ledger (`KOS_PROMPT_VERSIONS`), so
  a copy from before an update can't put an older wording back.
- **Which code can use a wording is a version too, not a release number.** The
  record named the lowest release at first. That was wrong whenever a prompt's
  PR merged on the other side of a release than it was written for. It now
  names the first version of the prompt whose code can use the wording, and
  each Ledger knows the version its own code came with.
- **"Wording only" is checked twice.** `release.js --wording` is refused when
  what code relies on in a prompt changed (placeholders, markers, labels, JSON
  keys, numbers and lengths, their order, the opening words), and each Ledger
  checks the same against its own code.
  Tried on the changes so far, the rule tells the rewordings from those that
  changed what the code fills in or reads.
- **The last usable wording stays** when the library moves on to one that needs
  newer code. The library holds one wording a prompt, so the Ledger keeps
  its own copy of the one in use.
- **Said, not asked.** The overnight email says once which flow's wording
  changed. EvaluationLog already records the version each result was graded
  with, and it is the same whether the wording came from the library or an
  update.
- **A change undone in git** has a lower version, which teachers would never
  take, so the push stops and says how to give it a higher one.
- **A row's fingerprint covers its versions,** since a wrong number on one row
  would otherwise have kept an old wording in use for good.
- The library's sheet has other columns than before. None had been made yet.

The operator's own Ledger is as before: its prompts change with the push. Not
run live. Tests: `library-prompts.test.js`, `kos-library-sync.test.js`,
`kos-library.test.js`, `clasp-run.test.js`.

## Two lines the code scan pointed at, 2026-12-26

Neither could do harm; both now read as what they mean.

- **The Flow 2 canary's clean-up** (35) matched an address by its beginning and
  its ending, but the ending was tested by position, and a 15-character value
  with no ending at all passed. It now has to end with the reserved address.
- **The Turn-in checks panel's tab** (07 page) comes from the page's own list of
  four, not from the text on the button that was clicked.

Not run live. Tests: `flow2-canary.test.js`, `teacher-dashboard-layout.test.js`.

## A page an administrator can be shown, 2026-12-26

`docs/IMPACT_DASHBOARD.html` opened with five zeros, showed flow badges, argued
from home values with sources nobody had read, and was 932 pixels wide on a
phone. It is now one page: what CAS does, who decides what, privacy, what is
measured, and what isn't known.

- **The numbers are real ones** already in the repo (the 12-06 handoff and the
  evaluation plan), with their dates and the line that there is no baseline.
- **"next update" marks what isn't live.** Changing an AI result, a warm-up
  score or a rating, the Student Dashboard's AI labels and the warm-up step
  without a name were merged and not pushed. The marks come off after the push.
- **Said plainly:** students usually see feedback before the teacher does, no
  one has compared the AI's results with a teacher's, CAS doesn't notice a
  student in danger, and the district hasn't confirmed the data terms.
- **The recording form stays**, folded at the foot and left out of print. Its
  section shows once something is entered. What is typed goes in as text; the
  old page put it in as HTML.

Tests: `impact-page.test.js` (its facts against their sources; in a browser,
the accessibility rules, a phone's width and the form).

## A plan to compare the AI with the teacher, 2026-12-26

`docs/BLIND_GRADING_CHECK.md` (sprint 10.5, pilot register B6; a draft): each
marking period the teacher marks 20 pieces before the AI reads them, then
counts where the two agree. The daily consistency test only shows that the AI
agrees with itself.

- **The pause switch makes it blind.** With `FLOW_2_PAUSED` on, submitted work
  waits with no result to see, so no new code is needed.
- **The scores were settled by the operator on 12-26,** before the first round:
  16 of 20 to carry on, the daily test's 80%. The language gap's number is still
  proposed. The paper says how little 20 pieces can show.
- **The language gap is read by hand once a round** until CAS warns about it:
  an alert is still to build.

Test: `blind-grading-check.test.js` (the paper's numbers and settings against
the code).

## A guardrails report an administrator can be shown, 2026-12-26

Seeing any guardrail meant opening the Ledger, which holds every student's
data (audit finding 33). `93d_GuardrailsReport.js` writes one Doc from
`GuardrailCounts` (93c). The operator named the reader on 12-26: an
administrator.

- **Counts only.** No student, class, course, address or file, and not who
  changed a setting. A count that couldn't be read says "not recorded".
- **By week, then the school year.** Ten weeks, so a review sees a trend. It
  also says what the counts can't tell: whether the AI was right.
- **Rewritten each Monday by the watchdog,** after the day's counts, so no new
  trigger. The teacher shares the Doc once; CAS never shares it.
- **One set of Doc helpers.** Covered So Far (76) kept a Doc at one address
  too, so that code moved to 00c (`keptDocOpen_`, `keptDocCreate_`,
  `keptDocWrite_`) and both use it.

Test: `guardrails-report.test.js`.

## An unaided checkpoint, drafted, 2026-12-26

CAS counts what students pass with feedback, and nothing measured what they
can do without it (audit finding 18). `docs/UNAIDED_CHECKPOINT.md` is a task on
paper, three times before June, marked by the teacher. No code.

- **One task for both courses.** Both ended December on the same skill, a
  recommendation backed by survey numbers (8175-L31; 8177's Parts 2 and 3), so
  one marking guide serves both and about 40 papers can be read together.
- **It starts in January, not late March.** The evaluation plan had two runs
  (12.2, 15.2). A first round by January 22 gives them a starting point.
- **Three cases, rotated,** so an easier one can't look like growth. They stay
  out of this public repository; a sample is in the paper.
- **The lines are the research plan's:** 15 points and 25 points between with
  feedback and alone. They are proposed until the operator settles them.

Test: `unaided-checkpoint.test.js`.

## A practice account that isn't counted, 2026-12-26

The practice student account asked of district IT has to be a real Canvas
enrollment (CAS enrolls no other kind), so its made-up work would have counted
as a student's (AUDIT_STUDENT_ACCOUNTS_2026-12). The operator's word: leave it
out.

- **One setting, `PRACTICE_ACCOUNTS`** on the Ledger's `_CONFIG` tab, read by
  `52f_PracticeAccounts.js`. It is checked when something is counted, not when
  work is stored, so naming the account late also takes its old work out.
- **Out of what describes the class; in what does the work.** Its header lists
  both. Warm-ups, feedback and safety checks run as for a student, or it would
  test nothing. FlowMeasures still counts it: that is Studio's load.
- **Marked, not hidden.** Its rows stay on the Teacher Dashboard as Practice, so
  a real student's ID typed by mistake shows at once.
- **An entry that isn't a student account** is named by 87b, never quoted.

Test: `practice-account.test.js` runs each count with no such account, one not
named, and one named.

## A warm-up the AI couldn't check is not a zero, 2026-12-26

A student who wrote an answer earned 0 of 10 when the AI failed to score it,
the card said "Being checked" for good, and the overnight email stopped
counting it after a day (audit finding 15). The rule of 2026-11-22 counted any
warm-up without a score as 0.

- **A warm-up counts once it has a score** (80). No answer is still scored 0, by
  25's nightly run. One not checked yet, or that the AI couldn't check, is left
  out of the possible points and the percentage until it has one. The term's
  goal is the teacher's and doesn't change, so its points come only with a score.
- **An answer Studio never scored is closed** (41g): after its retries it becomes
  EVAL_ERROR, as one whose score couldn't be used already did. It used to wait
  with no retry left, and the teacher can only score one that is closed. A score
  that comes back late is still used, unless the teacher gave one first.
- **The teacher is told until it is scored:** the Warm-up points panel names the
  students, and the overnight email and the signal carry the count.
- **The student's card** says the AI couldn't check it and the teacher can score it.
- Not built: asking the AI again by itself. `rescoreEvalErrorWarmUps()` still does
  it from the editor.

Tests: `warmup-points.test.js`, `warmup-flow-pacing.test.js`, and the reports that
read those rows (`flow-measures`, `warmup-setaside-report`, `overnight-health`).

## The message after Submit goes when its card moves on, 2026-12-26

"✅ Submitted. In a few minutes your feedback will…" stayed for the whole visit:
beside the feedback once it had come, on work held for the teacher, and while the
AI was paused (audit finding 22). The page kept each card's message so a refresh
wouldn't wipe it, and nothing ever took it off.

- **A message belongs to the card as it was** when Submit or Try again answered
  (13's page, `_setSubmitMsg`). A refresh keeps it; once the card is checked, held
  or paused it goes, since the card then says where the work is. The same rule
  clears an old error ("This is already waiting for feedback").
- **While Flow 2 is paused** the server's answer says so (`pausedNote`, 00k): the
  message is only "✅ Submitted." and the card says the feedback is paused at once,
  not at the next check for news.

Tests: `held-feedback-shown.test.js` (the page over the real server functions).

## Assignment feedback a student can read, 2026-12-26

Warm-ups are written at each student's level; the feedback on their work wasn't
(audit finding 21). Its prompt said "Be direct" and named each skill by the
state's wording, which measures about four grades above the "I can" lines the
same student was shown (medians 13.7 and 10 over the 336 assignments; one
sentence measures roughly, so read the gap, not the numbers).

- **The level** is the warm-ups' rule, word for word: about the grade the
  student writes at, never more than two above it (41c, `rlFeedbackGradeFor_`;
  their own, else the course's, else 9). It stays between 3 and 12, since the
  formula puts very short sentences below grade 1 and a run-on past 12. The
  warm-ups' own number has no such limits and wasn't changed. Fixtures and
  probes always ask for 9, so a day's check compares with the last.
- **A strength first**, true and taken from the work, never invented; then
  whether the work meets the goal.
- **The "I can" words** are the assignment's own, under "What your work needs to
  show" in its definition of done, which all 336 carry and the student has seen.
- **How it judges is unchanged:** the criteria, the passing rule, the stamp, the
  ratings and every line code reads are the same words. The new part says it
  changes the wording only.
- **The unread check** (37, `_fiCheckPlausibility_`) sets feedback aside when it
  shares no longer word with the assignment. Written in the "I can" words alone,
  65 of the 336 would have shared none, so those lines now count too.
- The prompt is a new version, so the feedback hold's count starts again with it
  (39g), and the library's record has it going out with the code that fills in
  the level. The level is one more fact Gemini is given: the data map, the
  processor register, the AI use notice and the administrators' page say so.

Whether it reads better is not measured: nothing records the feedback's own
reading level yet.

Tests: `flow-prompts.test.js`, `flow-input-builder.test.js`,
`warmup-reading-level.test.js`.

## A warm-up card for each course, 2026-12-26

The Student Dashboard picked one current warm-up and one last one from all of a
student's warm-ups (audit finding 23). A student in two courses that met the same
day saw one of the two; the other couldn't be answered, was refused as closed if
they tried, and scored 0. The last warm-up had the same trouble: the second
course's feedback, late answer and extra credit never showed.

- **One card per course,** today's first, each with the course's name. A student in
  one course sees the same card as before.
- **Each course keeps its own days.** A last warm-up closes at the end of that
  course's next class day; the other course meeting in between no longer closes it.
- **A course they left drops off:** no current warm-up, and its last one more than
  6 days older than the student's newest. A long break doesn't count: a student's
  newest warm-up stays until the next one.
- **Courses are matched by code** (00, `schoolCourseOf_`), so one course spelled two
  ways is one card.

How many students this reached isn't known: nothing has counted students in two
courses, and past zeros aren't changed.

Tests: `student-dashboard-warmups.test.js`.

## The talk list's outcomes, chosen and counted, 2026-12-26

"The feedback was wrong" is the pilot's incident count, and it could only come out
too low (audit finding 27, and a second fault found while fixing it).

- **Nothing is picked for the teacher.** The list started on "The feedback stands",
  so pressing Talked without choosing recorded that the AI was right. It starts on
  "Choose…", and Talked asks for a choice before it saves.
- **A pick stays until it is saved.** The list redraws every five minutes and after a
  save that fails, and each redraw went back to the first choice: pressing Talked
  again after "Busy: try again" recorded "stands" for a talk marked wrong.
- **The weekly count read words the tab never held.** TalkRequests stores the short
  keys (`WRONG`); 91f looked for the labels ("The feedback was wrong"), so every
  reason and outcome column of TalkMeasures was 0. Its test had made-up rows with
  the labels in them. One test now runs the two pages' own saves into the count.

TalkMeasures is rewritten with its eight weeks each time the weekly report runs, so
the past weeks come right by themselves. A talk marked before this went live keeps
its saved answer, and a "stands" there may be one nobody chose.

Tests: `talk-requests.test.js`, `talk-measures.test.js`.

## Held feedback changed in its panel, and the Lessons list from today, 2026-12-27

Changing the words of held feedback meant opening a cell in the Central Ledger, and
the Lessons panel opened at lesson 1 (audit finding 29).

- **A box in the panel** (39j). It holds what the student will read, and Release sends
  what it says. Closing, or leaving the page, with a change not sent asks first.
- **The machine lines never reach the page.** The stamp, rating, outcomes and run line
  share the cell with the words, so an edit there could break the result. 39h splits
  the two (`resultHalves_`), and 39i puts the lines back under the teacher's words as
  they came. Refused: an empty box, a line only the system writes, and a result that
  changed since it was opened.
- **The student is told.** The comment is headed "CAS feedback (AI)", so changed
  feedback starts with "Your teacher changed the wording of this feedback before you
  got it."
- **A released result isn't checked for rubric words again** (37). It passed before it
  was held. The second check would have thrown out a teacher's short rewrite, which
  names nothing from the rubric, and told the student their work couldn't be checked.
- **Each course's lessons start at the current one** (56b). Taught lessons fold behind
  "Show N earlier lessons"; one with a warning or a rollout problem stays. A row on
  screen stays there when its new date makes the lesson taught.

`_fiCleanCommentReport_` and `_fiPassedRevisionsHeading_` moved from 37 to 39h, so the
box and the comment are cleaned by the same code.

Tests: `held-feedback-teacher.test.js`, `flow2-malformed-results.test.js`,
`teacher-dashboard-lesson-schedule.test.js`.

## A student can't share their work file on, 2026-12-27

The access policy says only the student and their teacher see a student's work, but
Drive lets any editor share a file with anyone (audit finding 10).

- **One place gives a student edit access** (`shareWorkWithStudent_`, 68, the file the
  Ledger and the Teacher Dashboard both load). It turns resharing off, then shares. A
  setting that fails is logged and the student still gets the file. A test fails on
  any other direct `addEditor`.
- **Older files are done by the nightly rollout** (58, step 6), in the time each night
  has left, from the Ledger's last row up. It runs in shadow too and nobody has to run
  it. RolloutLog's RESHARING rows count them.
- **A form keeps its sharing.** Who can answer a form is one of its permissions, and
  the survey lesson has students send theirs out.

The older files don't go through `applyStudentDataAccessRepair()` (50), which predates
lessons made ahead of their release: it gives the student edit access on every row of
the year, SCHEDULED ones and unenrolled students' included, and lowers a form's teacher
from editor. It needs fixing before it is run during a school year.

Tests: `student-resharing.test.js`, `lesson-rollout.test.js`.

## What is held on one student, 2026-12-27

Answering a family's records request, an opt-out or a transfer meant searching more
than 20 tabs and the student's documents by hand (audit finding 6).

- **📇 Student records** (57b, 57c), under More ▾ and on a student's page. It counts
  the student's rows in 36 tabs, with dates, links each of their files, and searches
  the other tabs for their account, which finds a backup of the Ledger. Counts, not
  contents: the tabs and files it names are where to look.
- **Rows without the account** are found by the IDs that lead back to it: a work
  file's ConfigID, a warm-up's queue ID, a turn-in answer's CheckID.
- **Nothing is quietly left out.** A tab it can't read is named as not counted, never
  as none. A test fails when a tab in the retention schedule, the shared tab list or
  FERPA_DATA_MAP is in neither the count nor the list of tabs without students.
- **Safety alerts are never counted.** How one is handled in a records request is the
  division's decision, so the panel says the same about them for every student.

Tests: `student-records.test.js`.

## Small settings, 2026-12-27

- **Both dashboards open as their own page** (07, 13), Google's default. A Canvas
  module link to one has to open in a new tab (SETUP_GUIDE.md, step 5).
  `web-page-framing.test.js` holds this for every deployed file.
- **The list of students who have seen Show me around keeps the newest 350** (13). It
  is one Script Property, 9 KB at most, which 368 students fill; past that nobody new
  could be added, and the tour would have started on every visit. The oldest leave
  first, about three years of one teacher's students.
- 30's comment on the rating export said the whole domain could view it. The code has
  kept it private since the student-data access policy; the comment now says so.

## Quotes are checked against the student's work, 2026-12-27

Flow 2 is asked to quote the work, and nothing checked that the words were in it
(audit finding 45). A made-up quote went out as the student's own.

- **37c looks for each quote the feedback credits to the student** in the document the
  AI read, then in its prompt, before the harvest delivers it. One it can't find: the AI
  is asked once more. Twice running: the feedback waits for the teacher (39g's hold),
  and the panel lists the quotes.
- **It reads the student's response**, which the harvest's other check was written not
  to do. That rule was there to keep student writing out of the Ledger, and it still is:
  the comparison is in memory and nothing read is kept. 68's earlier parts and 96c's
  second pass already read the same section. FERPA_DATA_MAP says so now.
- **Which quotes count** is decided by the sentence around them, so wording the feedback
  suggests ("try …") is left alone, as are quotes under four words. A near spelling
  passes, since the AI often fixes a typo; a changed number doesn't. The rules were
  tried on made-up sentences only; no real feedback has been through them.
- **The prompt** now says to use quotation marks only for words copied exactly, or for a
  suggestion. It needs `syncFlowPromptsToSheet()` after the push.
- **How often it acts** is a daily count (`QuotesCaught`, 93c) in the Guardrails view and
  the report. `QUOTE_CHECK` = `off` (a `_CONFIG` row) turns it off without a push.
- `responseTextOf_()` (03) is the one reader of a doc's response section for it and 96c.

## Plain words in three teacher and student spots, 2026-12-27

Audit finding 39. The waiting strip's line for feedback written onto another
submission's row told the teacher to "match on StagingRowRef". It now says
what happened, and "How to fix it" opens the Studio step; the column's name
stays there because Studio's own menu shows it. The lesson draft's link read
"The PR" and is "See the change"; a finished draft read "Merged." and says it
was added to the course's lessons. The student card's "Talk with my teacher
about this" asked for a button class the student page doesn't have, so it drew
as the browser's small default; it now uses the page's own.

## The run record finds a name however it is written, 2026-12-27

Audit finding 5's second half. The run results Doc's name screen compared
whole words with the Ledger's roster exactly as typed, three letters or more.
A name in capitals, a possessive, a two-letter name, one with accents
(split into short pieces by an A to Z pattern) and half of a hyphenated one
all got through. The screen now compares pieces with case and accents
removed. A lone lowercase piece still counts as a word ("will", "mark"),
unless the student typed the name that way; first and last together count in
any case. Measured on the Central Ledger's 848 log strings with a made-up
roster of names that are ordinary words (Will, Mark, Grace, An Do): 4 lines
dropped, all for "Bell". A missing Ledger tab used to read as an empty
roster, so lines were saved unscreened; it now saves nothing.

kos-personal and LeaderHub have no roster; they drop a line with a
capitalized word their own code never uses. The word lists were built from
the pages too, and LeaderHub's page holds sample members, so their names
passed. The lists now come from the scripts alone.

## No rating in a student's document, 2026-12-27

The operator's answer to 5.5. Flow 2 marks a passing check 2, 3 or 4 for the
teacher, and its prompt says the student is never shown it. The comment
dropped the line; feedback written inside the document kept it, because the
turn-in form read it there, and that form was retired on 10-10. New installs
start with comments off, so their students would have read it every time.
`_fiWithoutRating_` (39h) now takes it out before either is written, with its
section heading and any words the model adds after it. The Ledger still gets the
rating, read from Flow 2's own output. The Flow 2 canary (35) required the line
in the document, so it also failed wherever feedback goes in comments; it now
fails if the line reaches the student. Documents written before keep theirs.

## The Pricing unit's competency links, 2026-12-27

The graph's first links that aren't parallels: what 8175's pricing competencies
need first and what builds on them, drafted by Claude Code and approved by the
operator one unit at a time. 14 are in; the business cycle's was dropped, since
the state marks that competency optional and skipping it isn't a gap.

## The system-text screen reads split and look-alike spellings, 2026-12-27

The guardrails card listed four made-up cases the screen (`00f`) missed: a
Cyrillic letter in place of a Latin one, and a system line or prompt marker
broken by a line break or spelled out with spaces. The operator's answer was to
close all four. The patterns now run on a second copy of the text with each
letter as the plain one it looks like (Cyrillic, Greek, small capitals,
accents off), and allow spaces, line breaks, dots and dashes between letters.
The copy is the same length as the text, so a token is cut from the right place
and a second language around it keeps its own letters. A result line's
underscore stays required, so "[also shown in the table]" is ordinary writing.
Measured old against new: none of the repo's 45,149 passages is newly stopped,
and nothing the old screen caught in 59,792 random spellings gets past the new
one. The held-feedback box (`39i`) uses the same match without counting it.

## A lesson date that can't be true is said in the morning email, 2026-12-27

`92` marked a lesson starting on a day without school as a hard violation, and
only the nightly log said so, waiting on whether it should stop the rollout.
The operator's answer was no: one bad date would hold back every class. It is a
line in the 6:15 morning notice (`86`) instead, every school day until the date
is moved: how many lessons and which days, with no course or lesson name, and
where to change it (📅 Lessons). A lesson that already started, a date that
can't be read and two lessons on one day are not in it; `checkDataAxioms()`
names those.

## The year-end sharing cleanup can't open or close the wrong files, 2026-12-27

`applyStudentDataAccessRepair()` (50) predates lessons made ahead of their
release. Run during the year it would have given students every unreleased
lesson, archived files and an unenrolled student's files, and lowered a form's
teacher from editor. Nothing runs it on its own. What changed:

- **It never gives a student access.** The rollout does (58, 68), and knows what
  is released. A released file its own student can't open is reported by row.
- **It closes only a year that is over.** `CURRENT_TERM` set to next year early
  would have closed every file in use; it now refuses until the old year's last
  day in `MARKING_PERIOD_ENDS` has passed, or August 1. A row with no year, from
  a later year, or naming no student or teacher is left alone and counted.
- **Closed means closed.** Link sharing goes off too, a form, deck or sheet's
  feedback page (`FormSnapshots`) closes with its work, and each closed file is
  read again, so access that comes from a folder is a failure line.
- **A form keeps its teacher as an editor** and this year's survey keeps its
  answerers and link.
- **An unfinished run picks up after the last file it did**, not at a position:
  rows added or removed in between made it skip files and still say done. One from
  another school year or over a week old starts over.
- **The dry run stops at the time limit** and says how many files it didn't look
  at; it would have been cut off with nothing logged. New shares send no email.

Tests: `student-data-access-repair.test.js`, `student-resharing.test.js`.

## The family safety alert, after an independent review, 2026-12-27

Five reviewers read the fixes built since the 12-21 push. Seven of their points were
about the Family Mail Sentinel. What it does now:

- **The overnight email says when all the new mail was last read** (`MailReadAt` in
  `SafetyAlertRecord`), not only that the Sentinel ran. Three hours without a full
  read is a problem line that asks the teacher to read the mail themselves.
- **After an outage a scan goes back to the last full read**, up to 7 days.
- **A message can be alerted up to 14 days after it arrived**, since Gemini may take
  two days to answer. The first run after the push can send one alert for earlier
  messages.
- **A message is read whatever its format** (`60f`, new; it took 60's body reader).
- **Gemini's safety flag counts on its own**, whatever the rest of its answer says.
- **Quoted words are compared with the thread** before they are skipped as repeats.
  A thread Gmail won't return alerts.
- **A forwarded message, or an exchange the teacher is added to, counts as new**: it is
  read for the student's name, and Gemini gets it with the people its headers name
  redacted.
- **So does a reply from outside the school** that names the student only in the
  history under it; the history itself doesn't go to Gemini.
- **A roster that can't be read stops the names going out**: nothing goes to Gemini,
  only danger is handled, and the scan mark stays so the rest is read later.
- **The word list** (`00s`) gained plain wordings and reads more spellings. Over
  480,000 sentences of this repo's own text, the new list matched nothing the old
  one didn't.

Two more reviewers read this change before it merged, one after the other; their
points are in it.

Tests: `family-mail-sentinel.test.js`, `overnight-health.test.js`.

## Assignment feedback, after the same review, 2026-12-27

Six of the reviewers' points were about the feedback a student gets. What it does now:

- **Words the AI suggests aren't taken for a quote** (`37c`). "Change your slogan to
  ..." gives the student new words. A quote is left alone only when its whole sentence
  is one of a short list like that one; the old rules decide every other wording. So
  some suggestions are still looked for: one more ask, and the first answer is kept.
- **"You do not have a price yet" is feedback** (`shared/flow-harness/`, all three
  systems). The patterns are the old ones, less a few phrases that can only be about the
  assignment: a listed thing it asks for that the student or their audience does not have
  (a price, a reason, a source), or "the sponsor was not given". Every report on the test list that the old
  patterns caught is still caught, and they stop nothing the old ones didn't.
- **The first answer is kept** (`FirstAnswer` in `FlowInput`) while the AI is asked
  again about a quote. If the second can't be used, or hasn't come when the submission's
  12 minutes in the lane are up, the first waits for the teacher with its quotes listed.
  A good second answer that comes later still goes to the student. Once the student has
  been told the check timed out nothing is held, because they can submit again and a held
  row would block that. While the first is held, a second with a made-up quote of its own
  doesn't replace it: the teacher may have the first open.
- **What the teacher released is what the student gets**, even when a second answer
  lands after it.
- **A hold finds its staging row after the tab was renumbered** (`39g`), as a failed
  result already did, and never takes a newer submission's row for it.
- **Feedback a student gets leaves out the rating's explanation too** (`39h`), beside
  the rating line or under it, edited by the teacher or not.
- **A reposted result leaves out the internal quote note** (`repostMissingFeedback`).
- **The system-text screen reads a few more spellings** (`00f`).

Three separate reviewers read the change before it merged, four rounds in all. Each looser
version of the quote and wording rules let through some of what the old ones stopped, and a
4-minute limit on the second answer held everything in the evening, when the cycle runs
every 5 minutes. This version only takes away from the old rules, by whole sentence or by
subject, and uses the lane's own limit. The reviewers' sentences are in the tests: add to
those before changing either list.

Tests: `quote-check.test.js`, `non-access-patterns.test.js`, `held-feedback-teacher.test.js`,
`flow2-run-info.test.js`, `feedback-repost.test.js`, `system-text-screen.test.js`.

## Changing an AI result, after the same review, 2026-12-27

Three of the reviewers' points were about **Change result** (`94b`):

- **The goals show for work checked before December 21.** Those checks wrote the row for
  an extra competency a moment after the goals, and the panel took only the newest rows.
  It showed the extra alone, so Passed changed the label but not the evidence, the
  suggested rating or the next part. The goals' own time is the check's now, as in 71.
- **Raising a goal keeps an earlier check's better outcome.** Any change set those
  aside; only lowering one does now. When two goals share a competency, the lowered one
  decides.
- **Revise on work marked Done** (`COMPLIANT`, from the Ledger's menu) takes the mark
  off. The student saw "Done" and couldn't submit. The log keeps the status before and
  after, so Passed on the same check marks it Done again, and so does putting back an
  AI's Revise the teacher had marked Done.

A separate reviewer read the third fix and found what reopening Done work leaves behind:

- The menu stamps `SubmissionTS` with the mark, so the family report read reopened work as
  "Turned in again; waiting for feedback". The time goes back to the check's.
- `50` can make Done work view-only for its student. Reopening gives editing back.
- A save cut off part way lost the mark when pressed again. The status after a change is
  worked out from the log now (`_rcStatusAfter_`). The cost: a mark cleared by hand in the
  Ledger comes back if the same check goes to Revise and then Passed.

Tests: `result-corrections.test.js`.

## Work that got stuck, after the same review, 2026-12-27

Four of the reviewers' points were about work nobody was told had stopped:

- **Released feedback that can't be posted closes the submission.** The harvest (`37`)
  looked only for a row in the lane, and a released one is `HELD`. Its staging and queue
  rows stayed open for good, so Submit was refused and no one was told. It is
  `ERROR_EVALUATION` now, like any other result that can't be used: `03` emails the
  teacher, now saying so, and the student can submit again.
- **A held result blocks only the submission it was made for.** A check that times out
  and is then held leaves Submit open, but the builder and its gate skipped the new
  submission while the held row was there, so it timed out unchecked. The newer work is
  checked now, and the older result, its staging row and its queue row are `SUPERSEDED`
  (`39g`'s `flow2CloseHolds_`). Left open, that queue row would refuse every later Submit.
  Held feedback with no newer work still waits for the teacher and nothing else.
- **A turn-in code is issued before its verdict is written** (`71`). With the code's lock
  busy, the answer was marked decided with no code, and the next run read it as done. Now
  nothing is decided until the code is there, the other returns go on (`72`), and the next
  run tries again. A code issued by a run that then stopped is the one kept.
- **`HELD` is a known status** in the queue watchdog (`34`) and in the overnight email's
  staging check (`10`), which had the same fault.

Found on the way, and fixed with them:

- The Ledger kept "Couldn't be checked" after a later check worked (`markLedgerEvaluated_`).
- A check that failed after its timeout (Try again) was never closed, so the card kept
  offering a Try again that was refused. `03` closes it, and tells the teacher once.
- A failed check could take the Done mark off work the teacher had closed while it waited.
- Rows already stuck this way are closed on the builder's next run after the push. The
  teacher may get an email for one whose feedback never arrived.

A separate reviewer read the change before it merged and found what freeing those rows
could do instead. These were fixed with it:

- Feedback that had been posted, with its row left `HELD` because another row was marked
  for it, would have been reported as failed. It is `COMPLETE`, with no email.
- An older check's late answer could be posted over newer work, and the newer result was
  then taken for a second delivery and dropped. The harvest leaves the older one out.
- A result finishes the last submission it can belong to (`_fiMarkStagingComplete_`), not
  an older one that had timed out; the work was checked twice.
- The dashboard's Release sent whatever was held at that moment. It names what the
  teacher was shown now, and anything else is refused (`39i`, `39j`).
- **Reset Stuck Pipeline Row** (`10`) restarted a check the student had since replaced.
- The builder's check asks `39g` the same question as its job (`flow2HoldsPlan_`), so
  closing doesn't wait for the backstop run.

Not changed: a held result is set aside once newer work reached the checker, even when
that newer check failed. The dashboard shows the newer one, and the student submits again.

Tests: `quote-check.test.js` ("Held work never stays shut"), `turn-in-check-flow.test.js`,
`evaluation-next-steps.test.js`, `ledger-cycle-gates.test.js`, `queue-watchdog.test.js`,
`cas-attention-signal.test.js`, `held-feedback-teacher.test.js`, `clear-staging-pipeline.test.js`.

## Warm-ups: a total for each course, and none left behind, 2026-12-27

The 12-27 review found six ways a warm-up's points could be wrong or missing. The
operator decided the first: a student in two courses has a separate total in each, with
the whole goal for each.

- **A total for each course.** `WarmUpRegistry` has a `course` column, written when a
  warm-up is registered and filled in for older rows from their queue row
  (`_fillWarmUpCourses_`, `25`). `80`'s tally keys on student and course, so the panel, the
  one-student list, the student's page and the term report all split the same way. The
  course is named only for a student who has two. A row with no course goes with the
  student's only one. One goal per term still serves every course. The course recorded is
  the student's only one on the Ledger, else the lesson's: the class schedule can name one
  course for a period where two meet, which would have split a one-course student in two.
- **A late answer has no score until it gets one.** Its blank's 0 stayed in the points when
  the AI couldn't check it, and the panel said the teacher had set it. `25` clears the 0
  when it sends the answer, and each night clears old ones still carrying it.
- **Nothing stays "Waiting to be checked" for good** (`_settleUncheckedWarmUps_`). A Doc
  that can't be read is `EVAL_ERROR` that night: the teacher can score it, and `25` tries it
  again for the 6 days it goes back (`WARMUP_CATCHUP_DAYS`, now in `80`). One older than that
  and still unscored goes to the teacher when it has an answer. A blank one gets no 0,
  because nobody checked it on its night. When the "YOUR RESPONSE" line was typed over,
  the answer is what follows the question, without what is left of the line. A Doc that
  can't be opened once its answer was read is `EVAL_ERROR` from the second day
  (`wfbCloseUnreadable_`, `41g`).
- **A 0 is a score.** `String(0 || "")` read it as none, so a scored 0 never earned the
  extra-credit point, and a run by hand could send the teacher's own 0 to the AI.
- **A late or empty return never undoes a finished job** (`wfbApplyReturn_`, `41`). Three
  empty ones marked a warm-up the teacher had scored as one the AI couldn't check.
- **The panel says when some are in another marking period**, with a button to the whole
  year. The overnight email counts the year; the panel opens on this marking period.
- **The term report** gives a line to each course, says "no score yet" where it said 0%,
  and says what was left out of the points.

A separate reviewer read the change before it merged. Its findings, fixed with it: the
nightly clearing of old 0s could have erased a teacher's 0, and could have stopped the
night's scoring if a write failed; the one-course split and the leftover response line
above; and a run by hand could send a failed warm-up where nothing would pick it up.

Tests: `warmup-points.test.js`, `warmup-text-box.test.js`, `warmup-score-changes.test.js`,
`warmup-extra-credit-recheck.test.js`, `warmup-flow-pacing.test.js`,
`student-dashboard-warmups.test.js`.

## Student files and records, after the same review, 2026-12-27

Six findings about who can open a file and what is on record.

- **A student is never without their own work while access changes** (`lowerFileRole_`,
  `02`). The year-end cleanup (`50`) and a warm-up's lock (`04`) removed the student and
  then shared the file again to view. If Drive refused the second half, a sharing limit
  say, they lost it, and no later run gave it back, since the cleanup never gives a student
  access. Now it is one change of role: refused, it leaves them as they were, and the next
  run tries again. A warm-up's lock (`25`) was tried on one night only; it is now tried each
  night for two weeks (`WARMUP_LOCK_RETRY_DAYS`). A failure line gives Drive's reason; it guessed at a folder every time.
  The warm-up's lock no longer sends the student an email that the file was shared.
- **📇 Student records says "not counted" where it could not look** (`57b`). Warm-up answers
  and turn-in checks are found by IDs from other tabs; when one of those couldn't be read,
  they came up as "Nothing held". The same when a tab's column of IDs or files is gone, or
  the tab that gives the IDs isn't there and the one that needs them has rows.
- **It finds the old warm-up form's rows** (`57b`), which can hold the ID number alone, or
  without its first zeros. Tabs it doesn't list are searched for the ID number too.
- **The ratings workbook for central office leaves out a practice account** (`30`): its row,
  and a competency only it has a rating in.
- **Work that opens after the weekly run is in the next week of the Student Context doc**
  (`29`). It went by the day the file was made, so a lesson made ahead or a locked part was
  hidden in the week it was made and too old in the week it opened. It now goes by the day it
  opened: the part's unlock (`PartUnlocks`), or the lesson's release (`RolloutLog`)
  (`workOpenings_`, `68`).
- **Two parts opened at the same moment are both in `PartUnlocks`** (`_lpLog_`, `68`): the
  Ledger's job and the teacher's button could write to the same row. The job also writes
  each row as the part opens, so a run cut off has recorded the ones it opened.

A separate reviewer read the change before it merged; the lock's retry, a missing ID tab,
the lost zeros, the ID in unlisted tabs and the row written at once came from it. Left as
it is: `RolloutLog` counts a lesson's files together, so one whose share failed on the
lesson's night and went through later is dated to that first night.

Tests: `student-data-access-repair.test.js`, `lock-doc-after-submission.test.js`,
`warmup-extra-credit-recheck.test.js`, `student-records.test.js`, `scr-export-grid.test.js`,
`student-context-aggregator.test.js`, `lesson-parts-unlock.test.js`.

## The family report and the student-writing alert, after the same review, 2026-12-27

The last of the review's seven groups.

- **A check that stopped is something to finish** (`36`). The report said "waiting for
  feedback", and that nothing was left to finish, when a check had stopped and only
  submitting again would bring feedback. It now says it couldn't be checked, that the problem
  is on our side, and that it needs to be submitted again, in the list of what to finish. The
  Ledger keeps saying a check stopped until a later one finishes, so the report also looks at
  whether the file is in line, being checked or held for the teacher (`filesInLine_`, `68`,
  which `94b` now uses in place of its own copy), and gives a timed-out check the hour in which
  it restarts by itself. Work that has passed keeps saying so, and nobody is asked to submit
  again in a course they left or a marking period that has ended.
- **One error can't stop the student-writing alert's emails** (`96c`, switched off). When the
  second pass over student writing couldn't open a sheet, the job ended before the emails.
  They now go whatever happens to the pass, which starts again from the same
  place five minutes later; the 6:15 email says so after an hour, and every run counts as a
  failure in the cycle until it works, so Google's own failure email comes too. An email that went but
  couldn't be recorded no longer stops the next teacher's.
- **Left as it is: the words.** In 8175's My Cause My Cleats lessons (L20, L22) an ordinary
  answer can name suicide prevention or abuse, so a class can set off many alerts in a day. Not
  counting those words there would also hide a student who means them, so whether to is the
  counselor's question, on the paper that goes with the word list. The teacher guide says to
  expect it.

Tests: `weekly-parent-report.test.js`, `writing-alerts.test.js`.

## A button's name starts with the words on it, 2026-12-26

"Change result" on the Teacher Dashboard (`94c`) was announced to a screen reader as
"Change", the student's name, then "result". Its name now begins with the words shown, so
saying what is on the button works by voice too (#890).

## The return times Studio writes are read through the characters it adds, 2026-12-27

The morning signal counted 330 failed warm-up returns "in the last 24 hours" on December
25, with no school. A return whose time can't be read counts as recent, on purpose. Since about
December 1 Studio has put characters around the values it writes; the queue IDs were cleaned
for it on 12-04 (`flowKey_`), the times never were. The reports fit that: `41f` skips a row whose time
it can't read, and on 12-13 it counted 291 warm-ups sent and none answered; the 12-21 run shows
Flows 3, 4 and 6 answering with no wait to measure. The rows themselves weren't looked at, and which
characters Studio adds isn't recorded.

- **The shared time reader** (`sheetTimestampMs_`, `shared/sheet-timestamp/`) drops quotes,
  brackets and invisible characters before it reads Studio's text.
- **A time it still can't read** no longer counts every day (`34c`). The return tabs only grow
  at the end, so such a row is no newer than the next one below it that can be read. With
  none below it, it still counts: a new failure is never hidden.
- **The timing report** (`41f`) counts the rows whose time it can't read, shows how the last one
  is written with its letters and digits masked, and no longer says that Flow 3 isn't running
  because of them.
- **The two-week clean-up of returns** (`41`) skipped the same rows, so they piled up. It will clear
  them on its first run after the push, a block of rows at a time (`deleteRowRuns_`, `00c`, which
  `37b` now uses too). The failed rows stay, as before.

Tests: `overnight-health.test.js`, `warmup-timing.test.js`, `warmup-flow-bridge.test.js`, and
kos-personal's `sheet-timestamp.test.js`.

## 8110's Standards of Learning, from the state's own document, 2026-12-27

The alignment record had no source for any of 8110's 101 competencies (8.2). The operator sent the
state's competency record for the course, which lists the competencies but no standards. The
standards were beside that same spreadsheet in the CTE Resource Center's 8110 course file, in a PDF
dated August 2022. Its table was read by the PDF's own row and cell tags; all 101 competencies
matched by wording, and its 1,176 codes agree, in order, with a plain text reading of the pages.

- **86 have standards; 15 are listed with none** (24 to 27, 31 to 38, 84, 86, 89). The record has a
  status for those, "none listed", so a blank in the state's document is not read as ours to fill.
- **It is an older edition than the other two courses'.** English is numbered 9.1 and 9.5 where
  8175 and 8177 have 9.C and 9.RI. The record says so.
- **Kept as printed** in `data/sol-correlations/8110_SOL_Official.csv` and each competency's
  `sol_correlations_raw`: "History: VUS 9, 10" is stored as VUS.9 and VUS.10, and "Close the sale"
  repeats 9.5 where 10.5 was probably meant, which is stored once and not corrected.
- **The state's record also confirms the list:** the 101 wordings, their duty areas and the four
  optional ones (36, 38, 48, 49) match ours.

No script reads the correlations, so nothing changes in the dashboards. Tests:
`sol-alignment.test.js`, `impact-page.test.js`.
