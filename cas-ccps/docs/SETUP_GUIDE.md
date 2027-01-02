# Setting up CAS: one install for one teacher

This guide sets up a new CAS install: one teacher's own Central Ledger,
dashboards and Studio Flows, from this repo's code (shape A in
`archive/2026-27-Q2/meta/PLAN_2026-11.md`, "Packaging CAS for more teachers"). It is written
from the code. Each step ends with **the check that says it worked**: a
function to run or something you can see.

**The short way: Set up KOS.** On a Windows laptop, unzip the installer
package ([`tools/installer/`](../../tools/installer/README.md)) in your user
folder and double-click **Set up KOS.cmd** (`kos setup`). It runs steps 1 to 7
below in one window: it does what it can by itself, opens each page you need,
and says what to click there. Nothing is copied or pasted. Close it whenever
you like; opened again, it carries on where it stopped. It asks you to:

1. sign in to Google, once, as the account that will own the install;
2. turn on one Google setting, the Apps Script API, if it is off;
3. answer the setup wizard's questions (step 2);
4. click **Run** once in each dashboard's code page and approve what Google
   asks (step 5);
5. pick your classes from the lists (step 6), and run 🏁 Finish Setup (step 7).

Steps 8 to 10 come after it: the Studio flows, the lessons' dates and the
students, and a test student. The steps below are the same work by hand, with
what each one does and how to check it.

**What each step refers to** (projects, manifests, every Script Property,
every trigger, every flow and its checks) is generated from the code in
[`SETUP_GUIDE_REFERENCE.md`](./SETUP_GUIDE_REFERENCE.md), so it can't go
stale. This page is the order.

**The checklist.** Once the Central Ledger's code is pushed (step 3), run
`showSetupStatus()` in its Apps Script editor at any time. Its last section,
SETUP CHECKLIST, has one line per thing these steps leave in the Ledger:
`OK` or `MISSING`, the step number in brackets, and what to run. It reads
names, counts and set/not set only, never an ID, address or URL. What it
can't see from the Ledger is listed on its "Not checked from this project"
line.

**Known gaps.** This guide was written from the code and from the
operator's install records; nobody other than the operator has set up an
install yet (that is plan step 4). Where a step depends on the operator's
own setup today, it says so under **Gap**. Every gap is collected at the
end for packaging step 3.

---

## Step 1 — Before you start

You need:

- A Google Workspace account in the school's domain that will own the
  install (it runs every nightly job and deploys both dashboards). Student
  data stays in this account's Drive.
- On a Windows laptop, the **installer package** (`KOS-installer-<commit>.zip`,
  [`tools/installer/`](../../tools/installer/README.md)): Node, clasp and
  the code in one folder, nothing to install, no admin rights. Unzip it in
  your user folder. **Set up KOS.cmd** does these steps for you (above). To do
  them by hand, double-click **Open KOS.cmd**, then `kos login` as that
  account and `kos start "<install>"`. With the package, `kos bind` and
  `kos push` stand for the `run.js --bind` and `run.js --registry …` lines
  below. Otherwise (the operator's way): Node 20 or later, clasp 3.x
  (`npm install -g @google/clasp`) and a checkout of this repo, then
  `clasp login` as that account.
- clasp needs the Apps Script API turned on for that account, once:
  <https://script.google.com/home/usersettings>, **Google Apps Script API**,
  on. It can take a few minutes to reach the rest of Google. With it off,
  `kos bind` stops at the first project, makes nothing, and says so.
- A **registry folder outside the code** for the install's real script IDs
  (`tools/clasp-sync/README.md`, "run.js"). IDs never go in the repo. `kos
  start` makes it (`%USERPROFILE%\KOS-install`); from a checkout, `node
  run.js --init <folder> --name "<install>" --account <the install's
  account>` ([`tools/clasp-sync/INSTALLS.md`](../../tools/clasp-sync/INSTALLS.md)).
  It writes the install's `install.json` and a note in each project's
  folder, and from then on a push refuses to run while clasp is signed in
  as anyone else.
- Workspace Studio available to the account (step 8).

Read first: `cas-ccps/docs/FERPA_DATA_MAP.md` (what student data goes
where) and its "Disclosure to parents" section.

**Check:** `kos whoami` (or `clasp show-authorized-user`) names the
install's account. From a checkout, also: `npm test` passes and `node
tools/clasp-sync/sync.js` builds every cas-ccps project into
`cas-ccps/.clasp-build/` (each says "no real scriptId yet" until step 3).

---

## Step 2 — Push the Unified Manual and run its setup wizard

The Unified Manual is a Google Doc whose project (`unified-manual`) holds
the setup wizard (`16_UnifiedManualSetup.js`). Run in a new account, the
wizard is in admin mode (no `ADMIN_SS_ID` yet, `detectRole_()`): it makes
the Assignments folder tree, the Central Ledger spreadsheet with its five
Module 1 tabs (`Ledger`, `ReviewQueue`, `STAGING_PIPELINE`, `RubricQueue`,
`MatrixRegistry`), the master Rubric Response and Teacher Matrix sheets, the
teacher's forms, and writes the Manual's Script Properties; then it runs
teacher setup for the same account.

1. Make the projects that need no file from the wizard:
   `kos bind` (`node run.js --registry <your registry> --bind`). It makes the
   Unified Manual's Doc and project, the master student template's Doc and
   project, and the two dashboards' standalone projects, and records each
   script ID in the registry ([`INSTALLS.md`](../../tools/clasp-sync/INSTALLS.md)).
   It pushes nothing, and it ends with what to do next and the Doc's link.
2. Push it: `kos push --only unified-manual` (`node run.js --only
   unified-manual`; or `sync.js unified-manual` then `clasp push` in
   `cas-ccps/.clasp-build/unified-manual`).
3. Open the Doc. From **⚙️ Assignment System → 🚀 Run Admin + Teacher
   Setup** (`runSetupWizard()`), answer the prompts. The Doc's last page,
   "What to do next", has the two commands step 3 starts with; the page before it lists
   what the wizard made.

**Gap (which Ledger).** The operator's install was made the other way round
(the hand-run runbook, archived: `archive/2026-27-Q2/tools/clasp-sync/DEPLOYMENT_RUNBOOK.md` §3.2b): every project made with
`clasp create`, so the Ledger had no Module 1 tabs and a throwaway function
made them; how the wizard then ran against that Ledger isn't recorded. This
guide's order (wizard first, then bind the projects to the files it made)
follows the wizard's own design and avoids that, but has not been run end
to end.

**Check:** the Doc's last page says "What to do next"; in the Manual's
editor, `showConfigSources()` shows `CENTRAL_LEDGER_SS_ID` and
`ADMIN_SS_ID` from Script Properties. After step 3, `showSetupStatus()` in
the Ledger shows `OK [2]` for the five Module 1 tabs.

---

## Step 3 — Bind and push the other projects

Run `kos bind` again (`node run.js --registry <your registry> --bind`). It
finds the two files the wizard made that carry code, the Central Ledger and
the MASTER Rubric Response sheet (the MASTER Teacher Matrix sheet holds data
only, so it has no project): the wizard wrote their IDs into the Manual's
Doc, and the command reads them there. There is no link to copy.

Each becomes a project bound to its file (`clasp create --parentId`), and
the Ledger's spreadsheet ID is kept in the registry with its script ID. A
project already in the registry is never rebound. If a line says FAILED, it
says why, and takes the file's link instead: `kos bind
central-ledger=<the Ledger's link>`. The optional
`family-sentinel` is bound the same way, to a new private sheet the teacher
owns (`cas-ccps/docs/FAMILY_MAIL_SENTINEL.md`), once it is in
`install.json`'s projects (`kos bind family-sentinel=<its link>`). By hand instead: open the file, **Extensions →
Apps Script**, **Project Settings → Script ID**, and put that ID in the
registry (`cas-ccps\<project>\.clasp.json`, as from `clasp clone
<scriptId>`); reference §1 lists each project's file.

The custom Studio steps and `21_AutoInstaller.js` were archived on
2026-11-17 (`archive/2026-27-Q2/cas-ccps/archived/`): custom steps need a Cloud project, which
the operator's district blocks, and the flows were rebuilt without them;
the installer needed the Apps Script API through a Cloud project, and its
file lists predated most of the code.

Then push everything: `kos push` (`node run.js` from the folder holding your
copy of `run.js`; `--only <names>` limits it). In an install, a dashboard
with no `deployments.txt` yet gets its first deployment from this push:
`run.js` pushes it, cuts a version, deploys it, records the deployment in
`deployments.txt` and prints its address. The dashboards go first, so the
other projects are built with those addresses (step 4), and once more at the
end, so each carries both. Every later push
promotes that same deployment, so the address never changes.

**Check:** `node run.js` ends with no FAILED project. In the Ledger's
editor, `showSetupStatus()` runs at all (the push landed).

---

## Step 4 — Script Properties and the `_CONFIG` tab

Settings resolve in each project in this order: its own Script Property,
then (for the Ledger ID) the sheet it is bound to, then the Central
Ledger's `_CONFIG` tab for the keys a row may supply, then what `run.js`
built in (reference §3.0). In an install, for a school with the operator's
calendar and email domains, there is nothing to type in this step until the
flows are built (point 5).

1. The wizard (step 2) ends by making the Ledger's `_CONFIG` tab, marking
   it `SYSTEM_ROLE = CENTRAL_LEDGER` and copying in the district-wide values
   it wrote (`seedLedgerConfigTab()`, which never overwrites a row; run it
   in the Unified Manual's editor if the wizard's log says it didn't).
2. In an install, `run.js` builds in what its registry knows
   (`INSTALL_VALUES`): the student template's ID (`MASTER_STUDENT_TEMPLATE_ID`;
   without it no student doc is made) and both dashboards' addresses. Outside
   an install, set those by hand (step 5.3), the template's ID on `_CONFIG`.
   Also on `_CONFIG`, only where the built-in value isn't yours:
   `MARKING_PERIOD_ENDS` (`2627_MP1=2026-10-30,...`; the Teacher Dashboard's
   ⚙ Settings writes it), and, for a school other than the operator's, the
   school profile:
   `SCHOOL_COURSES`, `STUDENT_EMAIL_DOMAIN`, `STUDENT_ID_PATTERN`,
   `STUDENT_MAIL_DOMAIN`, `STAFF_MAIL_DOMAIN`, `EARLY_RELEASE_DAYS`,
   `SCHOOL_YEAR_DAYS` (each new school year), `SCHOOL_DAYS_OFF`, `BELL_SCHEDULE` (their defaults are one school's;
   reference §3.0 lists them). One that can't be read as typed is not used, and
   is named in the setup checklist, the overnight email, `checkConfigTab()`
   and a strip at the top of the Teacher Dashboard.
   Optional: `SUPPORT_CONTACT`, who helps with this copy of KOS (a name or an
   address). KOS's messages name them; with none, each gives its next step only.
3. Central Ledger Script Properties `TEACHER_EMAIL` and `TEACHER_NAME`:
   **⚙️ Admin Controls → 🏁 Finish Setup** (step 7) sets them, the address
   from the account running it and the name asked for once, along with
   `SUPPORT_CONTACT`. The overnight
   email's address, `ADMIN_NOTIFY_EMAIL`, comes from the wizard (step 2);
   Finish Setup sets it on `_CONFIG` to the teacher's address only if it is
   blank. A value already set is kept. `TEACHER_EMAIL` must be exactly the address the
   ClassSchedule carries. `CURRENT_TERM` from **⚙️ Admin Controls → 📅 Set
   Current Term**.
4. The two dashboards are bound to nothing, so each needs the Ledger's ID
   (`CENTRAL_LEDGER_SS_ID`, `ADMIN_SS_ID`) and `TEACHER_EMAIL`, the Teacher
   Dashboard's access gate. Neither reads `TEACHER_EMAIL` from `_CONFIG`, on
   purpose. In an install, `run.js` builds all three in (`INSTALL_VALUES`):
   the Ledger's ID that `--bind` recorded (step 3) and the account in
   `install.json`. A Script Property set by hand still wins;
   `showConfigSources()` says which one is used.
   A lesson the teacher writes and accepts is built in this install with
   nothing to set ([`BUILD_YOUR_COURSE.md`](BUILD_YOUR_COURSE.md));
   `LESSON_DRAFTS_BUILD` = `REPO` in the Teacher Dashboard sends drafts to
   an import in the repo instead.
5. `AI_FLOWS_LIVE` = `true`, once Flow 2 answers (step 8): a Script Property
   of the Student Dashboard. Until then it doesn't promise students feedback
   within minutes (`00_SharedConfig.js`, `aiFlowsLive`). The master student
   template needs no property: a copy of a Doc doesn't take its Script
   Properties along, and each student's doc carries the dashboard's link that
   KOS puts in it.
6. Leave unset: `GEMINI_API_KEY` (`10_AdminRecoveryPanel.js`'s health check
   alerts on it).

Edits to `_CONFIG` reach every project within 10 minutes;
`refreshSharedConfig()` in a project makes it immediate there.

**Check:** `showConfigSources()` in each project says where every value
came from. `showSetupStatus()`: the `[4]` lines are OK, but for
`TEACHER_EMAIL` and `TEACHER_NAME`, which Finish Setup sets in step 7.

---

## Step 5 — Deploy the two web apps

1. `node run.js --registry <dir>` makes each dashboard's first deployment
   the first time it pushes it, with the manifest's settings: execute as
   **me** (the deploying account), access **anyone in the domain**
   (reference §2). Students need no access to the Ledger: the Student
   Dashboard runs as you and shows a student only their own rows.
2. It writes the deployment ID to the project's `deployments.txt` in the
   registry. From then on each run moves that deployment to the new
   version, so the `/exec` URL never changes. (Outside an install, or if
   the deploy fails: **Deploy → New deployment → Web app** in the editor,
   and put its ID in `deployments.txt`.)
3. The run ends by printing both addresses; the other projects are built
   with them, so there is nothing to set. Bookmark the Teacher Dashboard's.
   Outside an install, set `TEACHER_DASHBOARD_URL` (Central Ledger and
   Unified Manual Script Properties) and `STUDENT_DASHBOARD_URL` (`_CONFIG`)
   yourself, the second in the school-account form,
   `https://script.google.com/a/macros/<your domain>/s/<id>/exec`: a
   student's doc uses no other.
4. **Approve each dashboard, once.** It runs as you, so Google needs your
   approval for what it uses, and opening the page never asks for it. Open the
   project's editor (the push prints the link): it opens on
   `00_ApproveKos`, which holds one function. Click **Run**, pick your
   account, tick every box, and allow it. "Execution completed" in the log
   means every permission is there; it also sets up the dashboard's 6-hour
   report to the Ledger. A red line names a permission that is missing: remove
   the project at <https://myaccount.google.com/connections> and click Run
   again. (The Unified Manual and the Ledger ask when you first use their
   menus, in steps 2 and 7. The student template and the rubric sheet need no
   approval of yours.)
5. Optional: the leader-hub connection, `LEADER_HUB_OAUTH_CLIENT_ID`
   (`cas-ccps/docs/LEADERHUB_CONNECTION_SETUP.md`;
   `runLeaderHubConnectionCheck()` in the Teacher Dashboard).

**Canvas cartridges (gap closed 2026-12-13).** The committed course
packages link the operator's Student Dashboard. Another install builds its
own with `node tools/cas-ccps/build-canvas-cartridge.js --student-url <its
/exec URL> --out <a folder>`, and imports those. Its weekly cartridges
(`buildWeeklyCanvasCartridge()`, 79) link the dashboard in its own
`STUDENT_DASHBOARD_URL` (point 3); while it is unset the run says so and the
assignments link the operator's.

**Links in Canvas.** The dashboards open as their own page, not inside another
site's. If you add one to a Canvas module as an External URL, tick **Load in a
new tab**. Links in an assignment's text need nothing.

**Check:** open the Teacher Dashboard's `/exec` URL signed in as the
teacher: it loads (any other account is refused). `node run.js --verify`
says each web app's live deployment is on the last push.
`showSetupStatus()`: the `[5]` lines are OK.

---

## Step 6 — Your classes and the course data

1. On the Teacher Dashboard, **More ▾ → 🕘 Class schedule** (`97`): add
   each class you teach by picking its period, the days it meets and its
   course from the lists, then Save changes. Nothing is typed. The first save
   also turns on **+ Log today's lesson** (the dashboard's own `M2_ENABLED`);
   if the tab already has classes, the panel shows a **Turn it on** button.
   If two groups meet in one period on alternate dates, pick the odd-dates
   and the even-dates half of the period (`3-Odd`, `3-Even`); those are the
   names the Canvas sections get in step 9.
2. In the Central Ledger, **🏁 Finish Setup** (step 7) makes the lesson and
   warm-up tabs, runs `importCourseData()` (the three importers,
   `checkCourseData()` and the `NoSchoolDays` tab) and sets the Ledger's
   `M2_ENABLED` = `true`, unless it already has a value. The competencies, rubrics and pacing guide come with
   the push of step 3 (`cas-ccps/data/`, `cas-ccps/curriculum/`): nothing is
   uploaded.

**A course that isn't in the repo:** run 🏁 Finish Setup first (it makes the
tabs a course goes in), then start the course from the Teacher Dashboard
(📅 Lessons, Start a course), then add its classes (point 1). It stays when
Finish Setup runs again.

**Gap (courses).** The course data, lessons and Canvas cartridges in this
repo are the operator's courses. Adding another is
[`ADD_A_COURSE.md`](ADD_A_COURSE.md) (a teacher builds their own with no repo step:
[`BUILD_YOUR_COURSE.md`](BUILD_YOUR_COURSE.md)); its lessons and competency data are
still written for it, not generated. `NoSchoolDays` is seeded from the operator's district calendar
(`51_CourseYearBuilder.js`); edit it for another calendar.

**Check:** `checkCourseData()` reports the competency, rubric and unit
counts and readable dates. `showSetupStatus()`: the `[6]` lines are OK.

---

## Step 7 — 🏁 Finish Setup: the triggers, then the preflight

In the Central Ledger, **⚙️ Admin Controls → 🏁 Finish Setup** (`35c`).
One run does the Ledger's part of steps 4, 6, 7 and 8, each step reported
OK, skipped (with why) or failed, then lists what the setup checklist still
misses through this step. Every step is safe to repeat: after a fix, or a
run that stopped, run it again. It runs, in order:

1. the teacher's address and name, and the overnight email (step 4.3);
2. the lesson and warm-up tabs, the course data and `M2_ENABLED` (step 6.2),
   and turn-in codes for every course (`TURN_IN_CODE_COURSES` = `all` on
   `_CONFIG`, unless it already has a value: `off` or a list stays);
3. `installLedgerCycle()`: one `runLedgerCycle` trigger every minute, which
   runs the intake jobs (`installIntakeTriggers()`) and the feedback and
   warm-up jobs (`installFlowInputTriggers()`, `installWarmUpFlowTriggers()`,
   `installQueueWatchdogTrigger()`, `installRegistrationTrigger()`,
   `installAlignmentBackfillTrigger()`, `installPartUnlocks()`,
   `installTurnInCheckFlow()`);
4. the nightly and weekly jobs (`installWarmUpTriggers()`,
   `installArtifactSyncTrigger()`, `installLessonPlanTrigger()`, the Student
   Context docs, `setupCompetencySuggestions()`, the deploy version report,
   `installLessonRolloutTrigger()`: the nightly lesson rollout, about 9
   p.m., which on Fridays also builds the Canvas cartridges the teacher
   turns on in ⚙ Settings) and the morning and afternoon notices (the daily
   health email and the retention archiving run in the overnight check,
   34c, with the watchdog: nothing to install);
5. `checkLedgerSchema()`, the flows' tabs (step 8.1, 8.2:
   `syncFlowPromptsToSheet()`, `syncFlowBuildSpec()`,
   `installFlowFixtures()`), a blank file for each lesson part that needs one
   (`makeMissingWorkTemplates()`), and last `runFlowPreflightCheck()`.

The same list runs by itself after each update, in an install made from the
package (After setup, below), without the steps that ask the teacher or set a
choice of theirs.

Each dashboard's own 6-hour report to the Ledger was set up when you approved it
(step 5.4), and opening the dashboard sets it up again if it stops (`43b`);
the Unified Manual's was set up when the wizard ended.
The student template and the rubric sheet have no job to set up. The optional
family sentinel has its own steps (`FAMILY_MAIL_SENTINEL.md`).

The queue watchdog starts in dry run (`CAS_WATCHDOG_DRY_RUN`, reference
§3.1); set it to `false` when you want it to time out stuck RubricQueue
and staging rows. It never changes a warm-up: those it only reports.

The cycle checks each job on the way to feedback before running it, holds
the jobs without a check in quiet hours (when it checks only every 5
minutes, `LEDGER_CYCLE_QUIET_EVERY`), and runs everything every 15
minutes (reference §4, "The Ledger cycle"; `LEDGER_CYCLE_QUIET`,
`LEDGER_CYCLE_BACKSTOP`, `LEDGER_CYCLE_GATES` in §3.1). Optional:
`installLedgerChangeProbe()` logs whether Studio's writes fire an onChange
trigger (`reportLedgerChangeProbe()` prints it; `removeLedgerChangeProbe()`
removes it).

**Check:** `showSetupStatus()`: TRIGGERS ends "Every expected trigger is
installed", and the `[7]` lines are OK (the onChange probe's line may say
OPTIONAL), including "Preflight passed" (the `Preflight` tab has no FAIL
line). Its "At this rate" line is the cycle's day against the 6 h trigger
quota: WARN over half, ALERT over 80%.

---

## Step 8 — Build the Studio Flows

Each Flow is built by hand in Workspace Studio: a Sheets trigger on its
input tab, one Gemini call, a native step writing back
(`meta/FLOW_DOCTRINE.md`). Reference §5 lists every flow with its fixture,
canary, binding and liveness checks.

1. The `FlowPrompts` tab (each Flow reads its prompt from there) and the
   `FlowBuildSpec` tab (every tab, column, header and trigger condition,
   from the code): 🏁 Finish Setup made them (`syncFlowPromptsToSheet()`,
   `syncFlowBuildSpec()` rewrite them).
2. A fixture row at each flow's trigger condition, so a Flow has something
   to match: Finish Setup made them too (`installFlowFixtures()`).
3. `runFlow2Canary()` and `runWarmUpFlowCanary()`: the Apps Script half
   works with Studio stubbed.
4. Build Flow 2, then Flows 3 and 4 (Flow 5 is merged into Flow 3), from
   the `FlowBuildSpec` tab. The judgement half (connector names,
   temperature, token limits) is in `cas-ccps/docs/CAS_Flow3_Flow4_Specification.html`
   for Flows 3 and 4 and `cas-ccps/docs/RUBRIC_EXTRACTION_FLOW.md` for Flow 1. Keep `checkFlow2Binding()` /
   `checkFlowBinding()` open while wiring each Flow's last step.
   **Every flow, one row per run** (2026-11-19): Studio's starter can hand
   a run several changed rows and binds a chip as a "Full list" by
   default, which gives one answer for several rows. After the starter add
   a **Repeat for each** over its rows, put the per-row steps inside it
   (Flow 2: Extract, Ask Gemini, Update rows; Flows 3, 4 and 6: Ask Gemini
   and the add-row), and pick every chip from the loop's current row. The
   harvests set aside a return whose key holds several rows' keys
   (`FULL_LIST`) and the overnight email counts it.
   Flow 2 needs four settings right (the `FlowBuildSpec` tab's `match`
   and `gemini` rows; added 2026-11-15):
   - **Update rows** finds its row by `StagingRowRef` (column B) = the
     trigger row's StagingRowRef. Matched on StudentFileID or ConfigID, one
     answer lands in every row of that doc.
   - **Ask Gemini** has no Drive file sources (no "specific sources", no
     Central Ledger). A source gives the model the whole spreadsheet, other
     students' rows included. The prompt carries everything.
   - **One row per run:** the Repeat for each above, with Extract inside
     it too (it reads each row's own doc). A Full list shows up in Flow 2
     as one answer in several rows, which the harvest holds back.
   - **The prompt box holds only the two variables** (PromptText and the
     extracted student text), no notes: anything there reaches the model on
     every run.
5. Flow 6 (the turn-in check): Finish Setup turned turn-in codes on, so
   build it unless you set them `off`:
   `cas-ccps/docs/TURN_IN_CHECK_FLOW.md`. Its job is already running (step 7).
   Flow 1 (rubric extraction) is optional: assignments now come from the
   repo (`seedAssignments()`), not from rubric uploads. The wizard's Rubric
   Upload form does nothing without it (`cas-ccps/docs/RUBRIC_EXTRACTION_FLOW.md`).
6. `checkFlow2Liveness()` and `checkWarmUpFlowLiveness()`: a green "Run
   Completed" in Studio proves nothing; these say whether a Flow has ever
   written back. Then `removeFlowFixtures()` (or `removeFlow2Fixture()`
   for Flow 2's alone; `cleanUpFlow2Canary()` clears canary rows only),
   and set `AI_FLOWS_LIVE` = `true` (step 4.5).

**Check:** `showSetupStatus()`: the `[8]` lines are OK (Flow 2 has
answered; Flows 3 and 4 have returns; Flow 6's if turn-in codes are on).

---

## Step 9 — Lessons, rosters and the student-doc rollout

The courses run on the teacher's lessons and the `LessonSchedule` dates
([`docs/features/lesson-schedule.md`](features/lesson-schedule.md)).

1. `seedLessonSchedule()`, then date the lessons: in the Teacher
   Dashboard's 📅 Lessons panel, **Use pacing** and **Course starts** date a
   course from its first day by each lesson's school days (or type each
   `start_date`, `YYYY-MM-DD`, in `LessonSchedule`).
2. Upload each Canvas course's gradebook export to Drive;
   `prepareRosterSections()`, then put each section's period in
   `CanvasSectionMap`.
3. The rollout (its trigger is from step 7) starts in shadow: the Teacher
   Dashboard's 📅 Lessons, **Last rollout** column, says what each night's
   run would do. Then turn on **Nightly lesson rollout** in ⚙ Settings for
   one course, then the others. Docs are made two days ahead and shared the
   night before.
4. Or by hand, per lesson: `previewAssignmentSeed()` / `seedAssignments()`,
   then set `ROSTER_CONFIG_ID` (a Script Property or a `_CONFIG` row) to
   the lesson's Config ID and run
   `previewRosterEnrollment()` / `applyRosterEnrollment()`
   (`cas-ccps/DEPLOYMENT_HANDOFF.md`, Phase 6, step 17b).
5. Import the Canvas cartridges once students have docs (step 18 there;
   see the gap in step 5).
6. Later, one student at a time, from ⚙️ Admin Controls: **Enroll a
   Student in an Earlier Lesson** for a late joiner, **Unenroll a Student
   from a Course** for one who leaves (`meta/RUNBOOK.md`, "Students joining
   and leaving").

**Check:** the `RolloutLog` tab's would-seed and would-enroll counts, with
no PROBLEM rows. `showSetupStatus()`: the `[9]` lines are OK.

---

## Step 10 — The first test student

Use a test student account in the student domain (from district IT), never
a real student, and never Canvas's own "Test Student" (the roster import
skips it). The account must be a student ID (seven digits) at the student
domain: CAS refuses any other account.
And it must be enrolled in one Canvas section of the course as a real
student, or it won't be in the gradebook export the roster reads.

1. On the Ledger's `_CONFIG` tab, add a row: `PRACTICE_ACCOUNTS`, and the
   account's student ID (a comma between two). Do this before the next step:
   the account then stays out of class numbers and family reports, and the
   Teacher Dashboard marks its rows Practice.
2. Put the account in a Canvas section's export, and enroll it as in
   step 9.
3. Signed in as the test student: open the Student Dashboard, open the
   assignment's doc, write an answer, **Submit for feedback**.
4. Within a few minutes the doc's header line changes from "submitted …,
   waiting for feedback" to the result, and the feedback appears (in the
   doc, or as a comment when `FEEDBACK_AS_COMMENT` is on).

**Gap (test account).** The operator is still waiting on a test student
account from district IT; a sandbox install (plan step 4) needs one too.

**Check:** the doc shows the feedback; `checkFlow2Liveness()` counts an
answered row; `showSetupStatus()`: the `[10]` lines are OK.

---

## After setup

- Every morning the CAS signal (`KOS_CAS_SIGNAL`) and its 5 a.m. email
  report last night's jobs and the setup checks (`34c_OvernightHealth.js`).
- Each push: `node run.js --latest` (`kos push` in an install), then the
  checks the handoff lists. If its summary names a new permission, approve it
  as it says: opening the page won't ask.
- An install made from the package: when a new release of KOS is out, a strip
  at the top of the Teacher Dashboard says so the next morning. Double-click
  **Update KOS.cmd** in the KOS folder: it downloads the release, puts it in
  place and pushes it
  ([`tools/installer/`](../../tools/installer/README.md)). The Ledger then does
  its own steps, starting within half an hour (`35d_AfterUpdate.js`): new tabs, the
  course data, scheduled jobs, the prompts, the assignments already made, and
  a check. A prompt document you edited keeps your text. Nothing to do, unless
  the morning notice says an update hasn't finished setting itself up;
  `showSetupStatus()` shows how far it is.
- Between updates, better wording of the AI's instructions can come in by itself
  overnight. The next CAS overnight email names the flow, and
  `ConfigChangeLog` keeps when. Nothing to do.
- The NotebookLM notebooks: `node run.js --latest --notebooks` (`kos
  notebooks`) writes them into Google Docs once and starts `notebooks.txt`
  in the registry (an install's comes from `run.js --init`, with the user
  guides and the teacher's own RTP, `cas-ccps/teacher-rtp/`); every full push
  after that keeps them current
  ([`tools/notebook-publish/README.md`](../../tools/notebook-publish/README.md)).
  Add each Doc as a source in its notebook. A course's Covered So Far doc
  (step 9's rollout keeps it current) goes in that course's notebook, and in
  a students' notebook if you make one.
- `showSetupStatus()` stays the one list of what is on.

## The gaps, for packaging step 3

1. ~~**The library pin.**~~ **Closed 2026-12-24:** no project uses a library.
2. **The order of the first install.** Wizard first (this guide) versus
   `clasp create` everything first (the runbook, what the operator did):
   only the second has been run, and its Ledger-tab workaround was a
   throwaway function. **Rehearsed in the test sandbox, 2026-12-13** (not
   live; Drive, Sheets formatting and Forms stood in for): the wizard's
   admin half makes the folders, the Central Ledger with the five Module 1
   tabs, the two MASTER sheets and the Manual's Script Properties, as step 2
   says. Its teacher half makes the Rubric Upload form; lessons are
   authored in the Teacher Dashboard's 📅 Lessons panel, not by a review
   form.
3. ~~**Three intake jobs without an installer**~~ **Closed 2026-11-08:**
   `installIntakeTriggers()` (step 7).
4. ~~**The Canvas cartridges**~~ **Closed 2026-12-13:** another install
   builds its own with `--student-url` and `--out`; its weekly cartridges
   use its `STUDENT_DASHBOARD_URL` (step 5).
5. **The courses** (registry, pacing guide, rubrics, lessons, cartridges)
   and the no-school calendar are the operator's (step 6).
6. **A test student account** (step 10).
7. **`21_AutoInstaller.js`** (archived 2026-11-17) described an install path
   that needed a Cloud project; `run.js` is the install path (step 3).
8. **A district laptop.** The installer package bundles `node.exe` and
   clasp, and CI runs them, and the start of **Set up KOS.cmd**, on a Windows
   runner; the whole walkthrough has been played only against stand-ins for
   Google; whether a district laptop
   without the operator's setup lets them run is known only once the pilot
   teacher installs (plan step 4).
9. **Another school's domain.** A student's doc accepts the dashboard's link
   only in the built-in school domain (`01`, `_schoolScriptDomain_()`): it
   can't read `_CONFIG`, and the template's Script Properties don't reach it.
   Nothing to do for a teacher in the operator's division.
