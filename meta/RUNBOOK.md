# KOS runbook: what runs, how to tell it ran, how to restart it

For a second operator: a colleague with access to the operator's Drive and
the Apps Script projects, who has never run KOS (sprint 6.5; Resilience R1,
[design](../archive/2026-27-Q2/meta/design/RESILIENCE_DESIGN.md)). It holds no credentials, IDs,
student data or personal names: where a secret lives, it says so (Script
Properties) and never what it is.

**Every project's triggers** are in the table at the end, generated from the
code (`node tools/runbook/build.js`; the tests fail when it drifts, or when a
trigger has no note here).
The notes cover the jobs whose failure would be noticed first; the table's
Notes column says which. "Where" means the Apps Script project, then the
file: open the project, pick the function from the Run menu, run it.

## Is everything running? The first five minutes

1. **The two notices** (school days): the 6:15 morning notice and the 3:45
   afternoon notice arrive by email. No morning notice by 6:30 on a
   school day is the first sign something stopped.
2. **`showSetupStatus()`** (Central Ledger, `35_FlowPreflightAndCanary`):
   every expected trigger, each job's last run and today's trigger time.
   "Every expected trigger is installed" at the end, or a MISSING line naming
   the installer to run.
3. **The overnight email** (about 5 a.m., "CAS overnight <date>: all clear"
   or "N problems"): each problem line names what to check.
4. **The CAS signal doc** (`KOS_CAS_SIGNAL`): its "Generated at" time should
   be under 30 minutes old.
5. **kos-personal:** `KOS_LATEST_PRIMER`'s "Generated at" is today.

If Google's daily trigger time ran out (the status says over 100%), every
trigger in that project stops until the next day: nothing to restart, but
say so to the operator.

## The jobs

### `runLedgerCycle`

- **Runs:** every minute (Central Ledger). It runs the Ledger's jobs on
  their cadences: the steps from a student's Submit to their feedback every
  minute, the warm-up jobs and the queue watchdog less often
  (`LEDGER_CYCLE_EVERY` on the `_CONFIG` tab), each skipped while its check
  finds no work, and all of them at every backstop regardless
  (`LEDGER_CYCLE_BACKSTOP`). `showSetupStatus()` lists the times in use.
- **Ran?** `showSetupStatus()`: "Ledger cycle today: N run(s)" and each
  job's last run.
- **Breaks first:** students' feedback stops (submissions wait), warm-up
  answers aren't collected, and the CAS signal and overnight email stop (the
  queue watchdog runs inside the cycle).
- **Restart:** `installLedgerCycle()` (Central Ledger, `64_LedgerCycle`).
  It replaces any job's own trigger with the one cycle.

### `bridgeQueue`, `runStagingTurnstile`, `buildFlowInputRows`, `harvestFlowInputResults`, `backPropagateCompletions`, `buildWarmUpFlowInputs`, `harvestWarmUpFlowReturns`, `registerDeliveredWarmUps`, `runAlignmentLogBackfill_`, `runQueueWatchdog`, `unlockReadyParts`, `runTurnInCheckFlow`, `runWritingAlerts`

- **Runs:** inside `runLedgerCycle` (above), not on triggers of their own.
  The table lists them because `restoreLedgerTriggers()` can give each its
  own trigger again, for a rollback only.
- **Ran?** Each has a line in `showSetupStatus()`'s TRIGGERS section.
- **Restart:** `installLedgerCycle()`, not their own triggers.
- **Pause one flow** (13.3): a `_CONFIG` row `FLOW_<n>_PAUSED` = `all` (2 feedback, 3 warm-ups, 4 warm-up scoring, 6 turn-in check); clear it to resume. Nothing new goes to that flow, what was sent comes back, and nothing waiting is lost: warm-ups fall back to the teacher's own at 6:15, and you can give turn-in codes by hand. The morning notice and the Teacher Dashboard say what is paused. Use this, not removing a trigger, to stop one flow.
- **Feedback that doesn't match the work:** pause Flow 2 (above) and tell Claude Code. The AI reads a copy with names and student numbers taken out (`37d`); `AI_NAME_FILTER` = `off` stops that for every flow, so it is the last resort, not the first.
- **The student-writing alert** (`runWritingAlerts`, 96c) is switched off: `STUDENT_WRITING_CHECK` in `_CONFIG`, and only `all` turns it on. More ▾ › Send a test alert on the Teacher Dashboard shows that it reaches you, on or off. The 6:15 email says when an alert is still open, an alert email failed, or the check stopped.

### `updateAllStudentProfiles`, `syncArtifactCompetencies`, `runWarmUpEvaluation`, `buildWarmUpQueues`

- **Runs:** nightly, 3:00 (student profiles), 3:05 (artifact sync), 3:15
  (warm-up scoring), 3:30 (the next school day's warm-ups), Central Ledger.
- **Ran?** Each stamps a Script Property (`M2_STAGE1_LAST_RUN`, `…1B…`,
  `…2…`, `…3…`); the overnight email says "Stage …: didn't run last night"
  when one is over 26 hours old.
- **Breaks first:** tomorrow's warm-ups. The 6:15 morning check builds any
  that are missing and gives students the teacher's own question, and says
  so in its notice.
- **Restart:** `installWarmUpTriggers()` (Central Ledger, `24_WarmUpBridge`);
  `syncArtifactCompetencies` with `installArtifactSyncTrigger()` (Central
  Ledger, `33_ArtifactCompetencyBridge`).

### `runLessonRollout`

- **Runs:** 9 p.m. nightly (Central Ledger). It shares the next lessons'
  student docs, seeds and enrolls them, makes the lesson doc and the next
  school day's agenda.
- **Ran?** Rows in the RolloutLog tab for the night, one per course,
  lesson and step; the overnight email reports a rollout that stopped short.
  When it stops short it schedules its own catch-up
  (`runLessonRolloutCatchUp`, up to 12 a day).
- **Breaks first:** students don't see the next lesson on their dashboard;
  the agenda is missing (the morning check makes it at 6:15).
- **Restart:** `installLessonRolloutTrigger()` (Central Ledger,
  `58_LessonRollout`).

### `runMorningCheck`, `runAfternoonNotice`

- **Runs:** school days, 6:15 a.m. and 3:45 p.m. (Central Ledger).
  In the operator's own copy the afternoon run then makes the end-of-day
  checks (`AN_DAILY_CHECKS`), counts only, for the run results Doc.
- **Ran?** The notice itself; `CAS_MORNING_CHECK_LAST` holds the morning
  run's time and lines. The checks: today's sections in the month's Doc.
- **Breaks first:** nothing a student sees: the notices stop, so a problem
  goes unseen until someone looks.
- **Restart:** `installMorningCheckTrigger()` (`86_MorningCheck`) and
  `installAfternoonNoticeTrigger()` (`86b_AfternoonNotice`), Central Ledger.

### `runFamilySentinel`

- **Runs:** every 15 minutes (Family Mail Sentinel, a sheet the teacher
  owns). It reads family mail's urgency (never its text into KOS) and sends
  the one urgent alert there is: a student who may be in danger.
- **Ran?** `KOS_FAMILY_SIGNAL`'s "Generated at"; the Script Property
  `FAMILY_SENTINEL_LAST_SCAN_AT`, the last scan that read all the new mail
  (the overnight email's "Safety alert" line says it).
- **Breaks first:** **the safety alert.** A message showing a student may
  be unsafe would not reach the teacher's inbox. This is the job to restore first.
- **Restart:** `installFamilySentinelTrigger()` (Family Mail Sentinel,
  `60_FamilyMailSentinel`); then `runFamilySafetyAlertFixture()` there to
  prove the alert email arrives.

### `reportDeployVersion`

- **Runs:** every 6 hours, in every project (in a teacher's install, not in
  the student template or the rubric sheet).
- **Ran?** The Ledger's `afterPush()` names a dashboard or Unified Manual that
  hasn't reported in 12 hours. With `DEPLOY_DRIFT_GITHUB_TOKEN` set, it logs
  the marker `node tools/clasp-sync/run.js` printed at the push.
- **Breaks first:** nothing a student sees; a stale deployment, a changed
  setting or a missing permission goes unnoticed.
- **Restart:** the project does it (`43b`), once 9 hours have passed since the
  job last ran, or was set up or first seen by `43b`: open the dashboard; 📋
  View My Setup Details in the Unified Manual; the family sentinel's next run.
  In the Central Ledger, 🏁 Finish Setup or
  `installDeployVersionReportTrigger()`, which the student template and the
  rubric sheet have too (the operator's install only).

### `generateDailyPrimer`

- **Runs:** 6 a.m. daily (kos-personal). It rewrites `KOS_LATEST_PRIMER`,
  the state the RTP reads at the start of a session.
- **Ran?** The primer's "Generated at" is today.
- **Breaks first:** the RTP starts from yesterday's state and says
  "[PRIMER STALE]".
- **Restart:** `setupAllTriggers()` (kos-personal, `1_Config_And_Deploy`),
  which reinstalls all of kos-personal's triggers.

### `sendWeeklyReview`

- **Runs:** Mondays about 6 a.m. (kos-personal). It mails
  `KOS_WEEKLY_REVIEW`, or mails that it is missing, after it records the
  Registrar's bounce reasons in the run results Doc.
- **Ran?** The Monday email arrives either way.
- **Restart:** `setupAllTriggers()` (kos-personal).

### `sensor1_scanInboundSessions`

- **Runs:** every 5 minutes (kos-personal). It ingests the session logs the
  operator pastes into `03.5_INBOUND_SESSIONS`.
- **Ran?** A pasted log leaves that folder for `_PROCESSED` within minutes,
  and a raw copy appears in `03.4_RAW_EXHAUST`.
- **Breaks first:** sessions aren't catalogued, and the brief's Last session
  block stops moving.
- **Restart:** `setupAllTriggers()` (kos-personal).

### `buildUpcomingLessons`

- **Runs:** 2 a.m. daily (Central Ledger): the upcoming lesson plans.
- **Ran?** Its run in the project's Executions page.
- **Breaks first:** upcoming lesson plans aren't refreshed; students see no
  change that day.
- **Restart:** `installLessonPlanTrigger()` (Central Ledger,
  `51_CourseYearBuilder`).

### `runWeeklyParentReportPrep`, `runWeeklyStudentAggregation_`, `runWeeklySCRSuggestionUpdate_`

- **Runs:** weekly (Central Ledger): Friday 5 a.m. the parent report drafts
  for the teacher to review and send; Student Context docs; competency
  suggestions. (The next week's Canvas import file is built by the nightly
  rollout on Fridays, for the courses ⚙ Settings has it on for.)
- **Ran?** The week's drafts, docs and suggestions appear; Executions shows
  each run.
- **Breaks first:** that week's item is missing; nothing is sent to anyone
  without the teacher.
- **Restart:** `installWeeklyParentReportTrigger()` (`36_WeeklyParentReport`),
  `setupStudentContextDocs()` (`29_StudentContextAggregator`),
  `setupCompetencySuggestions()` (`30_SCRSuggestionEngine`), Central
  Ledger.

### `runAfterUpdate`

- **Runs:** once, a minute after the queue watchdog sees a new release in a
  teacher's install, or a new push in the operator's own copy
  (`35d_AfterUpdate`): the steps after it. The operator's are
  `35e_AfterPushSteps`'s: prompts, rubrics, assignments, a test of the grader,
  the checks and one email; two repairs wait for 1:00 to 2:50 a.m.
  A run out of time, or a step that failed, is carried on ten or so minutes
  later, a step at most three times a day, then again the next day.
- **Ran?** `showSetupStatus()`: "After an update"; Executions has each step.
- **Breaks first:** nothing a student sees: a new tab, job or prompt waits.
  The morning notice says so after half a day.
- **Restart:** nothing to install: the watchdog asks for it again. 🏁 Finish
  Setup does most of the same steps by hand in an install.

### `runFlow2DriftProbe`, `runFlow2ConsistencyProbe`, `onLedgerChangeProbe`, `runLessonRolloutCatchUp`

- **Runs:** measurement and repair, not daily work: the drift probe at
  6 a.m. and the consistency test at 7 a.m. send fixed made-up text through
  Flow 2 (Flow2Drift and Flow2Consistency tabs); the change probe, when
  installed, logs each Ledger change; the rollout schedules its own catch-up
  when a night stops short.
- **Breaks first:** nothing a student sees: a measurement stops.
- **Restart:** `installFlow2DriftProbe()` (`39b_Flow2Provenance`),
  `installFlow2ConsistencyProbe()` (`39e_ConsistencyProbe`); the change probe
  is optional (`installLedgerChangeProbe()` / `removeLedgerChangeProbe()`,
  `64_LedgerCycle`); the catch-up needs nothing.

### `runAgendaMail`

- **Runs:** hourly (Family Mail Sentinel): reads mail labelled Agenda, puts
  announcements on the agenda and proposes bell-day changes for the
  teacher's approval (never applies them).
- **Ran?** Each read message gets the label "Agenda/Read".
- **Breaks first:** announcements stop reaching the agenda slide.
- **Restart:** `installAgendaMailTrigger()` (Family Mail Sentinel,
  `60c_AgendaMail`).


### `runMatrixTurnstile`, `buildStudioInputRows`, `harvestStudioReturns`, `processInferenceQueue`, `archiveFinishedStagingRows`

- **Runs:** kos-personal's intake pipeline: every 5 minutes, sessions move
  through STAGING_PIPELINE; every minute, rows go to Studio; every 5
  minutes, Studio's answers come back; every 10 minutes, the queue; 2 a.m.,
  finished rows are archived.
- **Ran?** STAGING_PIPELINE rows move on; nothing sits at one status for
  hours.
- **Breaks first:** pasted sessions stop being classified and catalogued.
- **Restart:** `setupAllTriggers()` (kos-personal, `1_Config_And_Deploy`).
  `runMatrixTurnstile()` is safe to run by hand when rows stall.

### `runRegistrarIntake`, `runRegistrarMicrobatch`, `runRegistrarProcessor`

- **Runs:** kos-personal's Registrar: 1 a.m. daily (new files into
  REGISTRAR_LEDGER), every 15 minutes (the next few items to Studio), every
  10 minutes (each answer checked and routed).
- **Ran?** `getRegistrarStatus()` (kos-personal, `11_Registrar_CogRelay`): the
  week's counts and reason codes.
- **Breaks first:** documents stop being registered; nothing a student sees.
- **Restart:** `setupAllTriggers()` (kos-personal).

### `runSmpReview`, `runVectorItemLabeler`, `runSemanticSweeper`, `sweepRootForExhaust`, `sensor3_externalTelemetry`, `onGovernanceEdit`

- **Runs:** kos-personal's governance and housekeeping: SMP reviews every
  10 minutes (idle when none is open); the vector labels hourly; the Drive
  sweeps hourly (files filed by tag; loose files at the root moved); the
  index's change and edit hooks.
- **Ran?** Executions shows each run; an open SMP review finishes once
  every cog has answered.
- **Breaks first:** an SMP review or a file waits; nothing a student sees.
- **Restart:** `setupAllTriggers()` (kos-personal).

### `sendDailyErrorReport`

- **Runs:** 8 a.m. daily (kos-personal): the day's Error_Log as one email.
- **Ran?** The email arrives (or nothing, on a day with no errors).
- **Breaks first:** errors still log, but nobody is told.
- **Restart:** `setupAllTriggers()` (kos-personal).

### `runClassifyBackfillTrigger`, `runAccessProbe`

- **Runs:** temporary (kos-personal): the classify backfill every 15
  minutes until done, then it removes its own trigger; the access probe
  hourly during the Gemini trial.
- **Breaks first:** nothing; a measurement or a backfill stops.
- **Restart:** `installClassifyBackfillTrigger()` (`20_VectorClassifySessions`)
  if a backfill is unfinished; `installAccessProbe()` / `removeAccessProbe()`
  (`34_AccessProbe`).

## Not yet in this runbook

- Nothing about a new trigger until its note is written: `npm test` fails on a
  handler without one (`node tools/runbook/build.js --check` names it).
- A tabletop run of this runbook (6.5's finish: the operator's).

## A two-week absence

What happens if nobody acts, read from the code. The nightly work keeps
running: every trigger runs under the owner's authorization, the Ledger
cycle stays under Google's daily limit on quiet days, and nothing is
archived or deleted beyond the windows named here. Most of what goes wrong
is something that waits on the teacher.

**Before leaving (an hour that prevents most of it):**
- Date every lesson for the absence in LessonSchedule and clear any HOLD
  (`58` rolls out only dated, unheld lessons, two days ahead).
- With Module 2 on, enter LessonContext for each period and day: a day
  without a row gets no warm-up (`24`).
- Release held feedback (`reviewHeldFeedback()`, `releaseHeldFeedback()`,
  `39g`). While you're out it waits for you (decided 12-27): nobody else
  can release it, and you can from a phone. Nothing releases
  it automatically, even after agreement recovers.
- Name who sees a family safety message: the alert email (`60d`) goes to
  the owner's inbox only.

**Day 1.** A day with no LessonContext has no warm-up. With the hold on,
every new Flow 2 result is held and the student reads "Your teacher may be
reviewing this feedback". Each family safety message is emailed once to the owner, up to 14
days after arriving (24 hours until #920 is pushed).

**Day 3.** Turn-in checks Studio didn't answer after three tries are
CHECK_FAILED (the student can send the answer again; codes otherwise come
only from the teacher's grant). SCR suggestions stay unconfirmed. A row the
watchdog reset three times is terminal and the student sees "Check
stopped". The overnight email and the two notices keep counting all this.

**Day 7.** If the Sunday review wasn't written, Monday's mail says so.

**Day 14.** Turn-in check rows older than 14 days are pruned. Students past
the last dated lesson see nothing new. Family threads are still listed
(their window is 30 days); weekly parent reports are prepared and wait to
be sent. A break inside the absence pauses the school-day jobs.

**Coming back, in order:** the overnight email and `showSetupStatus()`;
held feedback; CHECK_FAILED turn-ins; family mail on
WAITING ON YOU; SCR suggestions.

## Students joining and leaving

- **A student joins after a lesson went out:** ⚙️ Admin Controls › Enroll
  a Student in an Earlier Lesson (52): the lesson's key, the account or
  student ID, a preview, then Enroll now. A lesson in parts by its own key.
  New lessons reach them through the nightly rollout once they are in the
  newest Canvas export.
- **A student leaves a course:** ⚙️ Admin Controls › Unenroll a Student from
  a Course (52). Their records stay; the rollout, part unlocks and warm-ups
  leave them out. The RolloutLog's ENROLL row says how many of a course's
  students are no longer in Canvas. Re-Enroll undoes it.
- **A doc that couldn't be shared:** its Ledger row's Notes says so and the
  nightly rollout retries it (a PROBLEM row while it fails).

## The end of the school year

- After the last school day, move the term to the new school year (⚙️ Admin
  Controls › Set Current Term), then close last year's student files: in the
  Central Ledger project, `50_StudentDataAccess`, run
  `previewStudentDataAccessRepair()`, then `applyStudentDataAccessRepair()`
  until it says every file is checked. Do it before typing the new year's
  dates over this year's in `MARKING_PERIOD_ENDS`, or from August 1: without
  this year's last day it can't tell the year is over, and refuses.
- Archive the year (⚙️ Admin Controls › Archive a Completed School Year).
- Clear the `PeriodOverride`, `Unenrolled` and `CanvasIdBridge` tabs (keep
  their header rows): all three hold student accounts, have no date column the retention
  schedule reads (57), and are good for one school year. Nothing clears
  them automatically.

## Every trigger in the code

<!-- runbook:triggers begin (node tools/runbook/build.js) -->

**cas-ccps:central-ledger**

| Handler | Schedule | Installed by | Notes |
|---|---|---|---|
| `backPropagateCompletions` | every `mins` (computed) min | `restoreLedgerTriggers()` (64_LedgerCycle.js) | yes |
| `bridgeQueue` | every `mins` (computed) min | `restoreLedgerTriggers()` (64_LedgerCycle.js) | yes |
| `buildFlowInputRows` | every `mins` (computed) min | `restoreLedgerTriggers()` (64_LedgerCycle.js) | yes |
| `buildUpcomingLessons` | daily, about 02:00 | `installLessonPlanTrigger()` (51_CourseYearBuilder.js) | yes |
| `buildWarmUpFlowInputs` | every `mins` (computed) min | `restoreLedgerTriggers()` (64_LedgerCycle.js) | yes |
| `buildWarmUpQueues` | daily, about 03:30 | `installWarmUpTriggers_()` (24_WarmUpBridge.js) | yes |
| `harvestFlowInputResults` | every `mins` (computed) min | `restoreLedgerTriggers()` (64_LedgerCycle.js) | yes |
| `harvestWarmUpFlowReturns` | every `mins` (computed) min | `restoreLedgerTriggers()` (64_LedgerCycle.js) | yes |
| `onLedgerChangeProbe` | on change, (spreadsheet) | `installLedgerChangeProbe()` (64_LedgerCycle.js) | yes |
| `registerDeliveredWarmUps` | every `mins` (computed) min | `restoreLedgerTriggers()` (64_LedgerCycle.js) | yes |
| `reportDeployVersion` | every 6 h | `_installDeployVersionReportTrigger_()` (00_SharedConfig.js) | yes |
| `runAfternoonNotice` | daily, about 15:00 | `installAfternoonNoticeTrigger()` (86b_AfternoonNotice.js) | yes |
| `runAfterUpdate` | once, after AU_DELAY_MS | `afterUpdateWatch_()` (35d_AfterUpdate.js) | yes |
| `runAlignmentLogBackfill_` | every `mins` (computed) min | `restoreLedgerTriggers()` (64_LedgerCycle.js) | yes |
| `runFlow2ConsistencyProbe` | daily, about 07:00 | `installFlow2ConsistencyProbe()` (39e_ConsistencyProbe.js) | yes |
| `runFlow2DriftProbe` | daily, about 06:00 | `installFlow2DriftProbe()` (39b_Flow2Provenance.js) | yes |
| `runLedgerCycle` | every 1 min | `lcInstall_()` (64_LedgerCycle.js) | yes |
| `runLessonRollout` | daily, about 21:00 | `installLessonRolloutTrigger()` (58_LessonRollout.js) | yes |
| `runLessonRolloutCatchUp` | once, after ROLLOUT_CATCHUP_DELAY_MS | `_lrScheduleCatchUp_()` (58_LessonRollout.js) | yes |
| `runMorningCheck` | daily, about 06:00 | `installMorningCheckTrigger()` (86_MorningCheck.js) | yes |
| `runQueueWatchdog` | every `mins` (computed) min | `restoreLedgerTriggers()` (64_LedgerCycle.js) | yes |
| `runStagingTurnstile` | every `mins` (computed) min | `restoreLedgerTriggers()` (64_LedgerCycle.js) | yes |
| `runTurnInCheckFlow` | every `mins` (computed) min | `restoreLedgerTriggers()` (64_LedgerCycle.js) | yes |
| `runWarmUpEvaluation` | daily, about 03:15 | `installWarmUpTriggers_()` (24_WarmUpBridge.js) | yes |
| `runWeeklyParentReportPrep` | Fridays, about 05:00 | `installWeeklyParentReportTrigger()` (36_WeeklyParentReport.js) | yes |
| `runWeeklySCRSuggestionUpdate_` | every 7 days, about 04:00 | `installSCRTrigger_()` (30_SCRSuggestionEngine.js) | yes |
| `runWeeklyStudentAggregation_` | every 7 days, about 03:00 | `installStudentAggregatorTrigger_()` (29_StudentContextAggregator.js) | yes |
| `runWritingAlerts` | every `mins` (computed) min | `restoreLedgerTriggers()` (64_LedgerCycle.js) | yes |
| `syncArtifactCompetencies` | daily, about 03:05 | `installArtifactSyncTrigger_()` (33_ArtifactCompetencyBridge.js) | yes |
| `unlockReadyParts` | every `mins` (computed) min | `restoreLedgerTriggers()` (64_LedgerCycle.js) | yes |
| `updateAllStudentProfiles` | daily, about 03:00 | `installWarmUpTriggers_()` (24_WarmUpBridge.js) | yes |

**cas-ccps:family-sentinel**

| Handler | Schedule | Installed by | Notes |
|---|---|---|---|
| `reportDeployVersion` | every 6 h | `_installDeployVersionReportTrigger_()` (00_SharedConfig.js) | yes |
| `runAgendaMail` | every 1 h | `installAgendaMailTrigger()` (60c_AgendaMail.js) | yes |
| `runFamilySentinel` | every 15 min | `installFamilySentinelTrigger()` (60_FamilyMailSentinel.js) | yes |

**cas-ccps:master-student-template**

| Handler | Schedule | Installed by | Notes |
|---|---|---|---|
| `reportDeployVersion` | every 6 h | `_installDeployVersionReportTrigger_()` (00_SharedConfig.js) | yes |

**cas-ccps:rubric-response-sheet**

| Handler | Schedule | Installed by | Notes |
|---|---|---|---|
| `reportDeployVersion` | every 6 h | `_installDeployVersionReportTrigger_()` (00_SharedConfig.js) | yes |

**cas-ccps:student-dashboard**

| Handler | Schedule | Installed by | Notes |
|---|---|---|---|
| `reportDeployVersion` | every 6 h | `_installDeployVersionReportTrigger_()` (00_SharedConfig.js) | yes |

**cas-ccps:teacher-dashboard**

| Handler | Schedule | Installed by | Notes |
|---|---|---|---|
| `reportDeployVersion` | every 6 h | `_installDeployVersionReportTrigger_()` (00_SharedConfig.js) | yes |
| `runWeeklyParentReportPrep` | Fridays, about 05:00 | `installWeeklyParentReportTrigger()` (36_WeeklyParentReport.js) | yes |
| `runWeeklyStudentAggregation_` | every 7 days, about 03:00 | `installStudentAggregatorTrigger_()` (29_StudentContextAggregator.js) | yes |

**cas-ccps:unified-manual**

| Handler | Schedule | Installed by | Notes |
|---|---|---|---|
| `reportDeployVersion` | every 6 h | `_installDeployVersionReportTrigger_()` (00_SharedConfig.js) | yes |

**kos-personal**

| Handler | Schedule | Installed by | Notes |
|---|---|---|---|
| `archiveFinishedStagingRows` | daily, about 02:00 | `setupAllTriggers()` (1_Config_And_Deploy.gs) | yes |
| `buildStudioInputRows` | every 1 min | `setupAllTriggers()`, `installStudioInputTrigger()` (1_Config_And_Deploy.gs, 13_StudioInputBuilder.gs) | yes |
| `generateDailyPrimer` | daily, about 06:00 | `setupAllTriggers()` (1_Config_And_Deploy.gs) | yes |
| `harvestStudioReturns` | every 5 min | `setupAllTriggers()`, `installStudioReturnTrigger()` (1_Config_And_Deploy.gs, 12_StudioReturnHarvest.gs) | yes |
| `onGovernanceEdit` | on edit, (spreadsheet) | `setupAllTriggers()`, `installGovernanceTrigger()` (1_Config_And_Deploy.gs, 6_Governance.gs) | yes |
| `processInferenceQueue` | every 10 min | `setupAllTriggers()` (1_Config_And_Deploy.gs) | yes |
| `reportDeployVersion` | every 6 h | `setupAllTriggers()`, `_installDeployVersionReportTrigger_()` (1_Config_And_Deploy.gs, 17_DeployVersionReport.gs) | yes |
| `runAccessProbe` | every 1 h | `installAccessProbe()` (34_AccessProbe.gs) | yes |
| `runClassifyBackfillTrigger` | every 15 min | `installClassifyBackfillTrigger()` (20_VectorClassifySessions.gs) | yes |
| `runMatrixTurnstile` | every 5 min | `setupAllTriggers()` (1_Config_And_Deploy.gs) | yes |
| `runRegistrarIntake` | daily, about 01:00 | `setupAllTriggers()` (1_Config_And_Deploy.gs) | yes |
| `runRegistrarMicrobatch` | every 15 min | `setupAllTriggers()` (1_Config_And_Deploy.gs) | yes |
| `runRegistrarProcessor` | every 10 min | `setupAllTriggers()` (1_Config_And_Deploy.gs) | yes |
| `runSemanticSweeper` | every 1 h | `setupAllTriggers()` (1_Config_And_Deploy.gs) | yes |
| `runSmpReview` | every 10 min | `setupAllTriggers()` (1_Config_And_Deploy.gs) | yes |
| `runVectorItemLabeler` | every 1 h | `setupAllTriggers()` (1_Config_And_Deploy.gs) | yes |
| `sendDailyErrorReport` | daily, about 08:00 | `setupAllTriggers()` (1_Config_And_Deploy.gs) | yes |
| `sendWeeklyReview` | Mondays, about 06:00 | `setupAllTriggers()` (1_Config_And_Deploy.gs) | yes |
| `sensor1_scanInboundSessions` | every 5 min | `setupAllTriggers()` (1_Config_And_Deploy.gs) | yes |
| `sensor3_externalTelemetry` | on change, (spreadsheet) | `setupAllTriggers()` (1_Config_And_Deploy.gs) | yes |
| `sweepRootForExhaust` | every 1 h | `setupAllTriggers()` (1_Config_And_Deploy.gs) | yes |

**leader-hub:app**

| Handler | Schedule | Installed by | Notes |
|---|---|---|---|
| `reportDeployVersion` | every 6 h | `_installDeployVersionReportTrigger_()` (DeployVersionReport.gs) | yes |

<!-- runbook:triggers end -->
