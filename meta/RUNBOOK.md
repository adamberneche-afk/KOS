# KOS runbook: what runs, how to tell it ran, how to restart it

For a second operator: a colleague with access to the operator's Drive and
the Apps Script projects, who has never run KOS (sprint 6.5; Resilience R1,
[design](./design/RESILIENCE_DESIGN.md)). It holds no credentials, IDs,
student data or personal names: where a secret lives, it says so (Script
Properties) and never what it is.

**Every project's triggers** are in the table at the end, generated from the
code (`node tools/runbook/build.js`; `npm run check` fails when it drifts).
The notes cover the jobs whose failure would be noticed first; the table's
Notes column says which. "Where" means the Apps Script project, then the
file: open the project, pick the function from the Run menu, run it.

## Is everything running? The first five minutes

1. **The two notices** (school days): the 6:15 morning notice and the 3:45
   afternoon notice arrive by ntfy and email. No morning notice by 6:30 on a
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
  minute, the warm-up jobs and the queue watchdog every 15–30 minutes
  (`LEDGER_CYCLE_EVERY` on the `_CONFIG` tab), each skipped while its check
  finds no work, and all of them every 30 minutes regardless (the backstop).
- **Ran?** `showSetupStatus()`: "Ledger cycle today: N run(s)" and each
  job's last run.
- **Breaks first:** students' feedback stops (submissions wait), warm-up
  answers aren't collected, and the CAS signal and overnight email stop (the
  queue watchdog runs inside the cycle).
- **Restart:** `installLedgerCycle()` (Central Ledger, `64_LedgerCycle`).
  It replaces any job's own trigger with the one cycle.

### `bridgeQueue`, `runStagingTurnstile`, `buildFlowInputRows`, `harvestFlowInputResults`, `backPropagateCompletions`, `buildWarmUpFlowInputs`, `harvestWarmUpFlowReturns`, `registerDeliveredWarmUps`, `runAlignmentLogBackfill_`, `runQueueWatchdog`, `unlockReadyParts`, `runTurnInCheckFlow`

- **Runs:** inside `runLedgerCycle` (above), not on triggers of their own.
  The table lists them because `restoreLedgerTriggers()` can give each its
  own trigger again, for a rollback only.
- **Ran?** Each has a line in `showSetupStatus()`'s TRIGGERS section.
- **Restart:** `installLedgerCycle()`, not their own triggers.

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
- **Ran?** The notice itself; `CAS_MORNING_CHECK_LAST` holds the morning
  run's time and lines.
- **Breaks first:** nothing a student sees: the notices stop, so a problem
  goes unseen until someone looks.
- **Restart:** `installMorningCheckTrigger()` (`86_MorningCheck`) and
  `installAfternoonNoticeTrigger()` (`86b_AfternoonNotice`), Central Ledger.

### `runFamilySentinel`

- **Runs:** every 15 minutes (Family Mail Sentinel, a sheet the teacher
  owns). It reads family mail's urgency (never its text into KOS) and sends
  the one urgent alert there is: a student who may be in danger.
- **Ran?** `KOS_FAMILY_SIGNAL`'s "Generated at"; the Script Property
  `FAMILY_SENTINEL_LAST_SCAN_AT`.
- **Breaks first:** **the safety alert.** A message showing a student may
  be unsafe would not reach the phone. This is the job to restore first.
- **Restart:** `installFamilySentinelTrigger()` (Family Mail Sentinel,
  `60_FamilyMailSentinel`); then `runFamilySafetyAlertFixture()` there to
  prove the alert reaches the phone.

### `reportDeployVersion`

- **Runs:** every 6 hours, in every project.
- **Ran?** It logs the deployed version marker; `node tools/clasp-sync/run.js`
  prints the marker each push should report.
- **Breaks first:** nothing a student sees; a stale deployment goes
  unnoticed.
- **Restart:** `installDeployVersionReportTrigger()` in the project.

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
  `KOS_WEEKLY_REVIEW`, or mails that it is missing.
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

## Not yet in this runbook

- Notes for the remaining handlers (the table's "—" rows), added a few at a
  time; `node tools/runbook/build.js --check` lists them.
- The two-week-absence drill (what happens to students and the nightly work
  on days 1, 3, 7 and 14) and a tabletop run of this runbook (6.5's finish).

## Every trigger in the code

<!-- runbook:triggers begin (node tools/runbook/build.js) -->

**cas-ccps:central-ledger**

| Handler | Schedule | Installed by | Notes |
|---|---|---|---|
| `backPropagateCompletions` | every `mins` (computed) min | `restoreLedgerTriggers()` (64_LedgerCycle.js) | yes |
| `bridgeQueue` | every `mins` (computed) min | `restoreLedgerTriggers()` (64_LedgerCycle.js) | yes |
| `buildFlowInputRows` | every `mins` (computed) min | `restoreLedgerTriggers()` (64_LedgerCycle.js) | yes |
| `buildUpcomingLessons` | daily, about 02:00 | `installLessonPlanTrigger()` (51_CourseYearBuilder.js) | — |
| `buildWarmUpFlowInputs` | every `mins` (computed) min | `restoreLedgerTriggers()` (64_LedgerCycle.js) | yes |
| `buildWarmUpQueues` | daily, about 03:30 | `installWarmUpTriggers_()` (24_WarmUpBridge.js) | yes |
| `buildWeeklyCanvasCartridge` | Fridays, about 14:00 | `installWeeklyCanvasCartridge()` (79_CanvasWeeklyCartridge.js) | — |
| `dispatchFormSubmit` | on form submit, (spreadsheet) | `installFormSubmitTrigger()` (18_FormSubmitDispatcher.js) | — |
| `harvestFlowInputResults` | every `mins` (computed) min | `restoreLedgerTriggers()` (64_LedgerCycle.js) | yes |
| `harvestWarmUpFlowReturns` | every `mins` (computed) min | `restoreLedgerTriggers()` (64_LedgerCycle.js) | yes |
| `onLedgerChangeProbe` | on change, (spreadsheet) | `installLedgerChangeProbe()` (64_LedgerCycle.js) | — |
| `registerDeliveredWarmUps` | every `mins` (computed) min | `restoreLedgerTriggers()` (64_LedgerCycle.js) | yes |
| `reportDeployVersion` | every 6 h | `_installDeployVersionReportTrigger_()` (00_SharedConfig.js) | yes |
| `runAfternoonNotice` | daily, about 15:00 | `installAfternoonNoticeTrigger()` (86b_AfternoonNotice.js) | yes |
| `runAlignmentLogBackfill_` | every `mins` (computed) min | `restoreLedgerTriggers()` (64_LedgerCycle.js) | yes |
| `runFlow2ConsistencyProbe` | daily, about 07:00 | `installFlow2ConsistencyProbe()` (39e_ConsistencyProbe.js) | — |
| `runFlow2DriftProbe` | daily, about 06:00 | `installFlow2DriftProbe()` (39b_Flow2Provenance.js) | — |
| `runLedgerCycle` | every 1 min | `lcInstall_()` (64_LedgerCycle.js) | yes |
| `runLessonRollout` | daily, about 21:00 | `installLessonRolloutTrigger()` (58_LessonRollout.js) | yes |
| `runLessonRolloutCatchUp` | once, after ROLLOUT_CATCHUP_DELAY_MS | `_lrScheduleCatchUp_()` (58_LessonRollout.js) | — |
| `runMorningCheck` | daily, about 06:00 | `installMorningCheckTrigger()` (86_MorningCheck.js) | yes |
| `runQueueWatchdog` | every `mins` (computed) min | `restoreLedgerTriggers()` (64_LedgerCycle.js) | yes |
| `runStagingTurnstile` | every `mins` (computed) min | `restoreLedgerTriggers()` (64_LedgerCycle.js) | yes |
| `runTurnInCheckFlow` | every `mins` (computed) min | `restoreLedgerTriggers()` (64_LedgerCycle.js) | yes |
| `runWarmUpEvaluation` | daily, about 03:15 | `installWarmUpTriggers_()` (24_WarmUpBridge.js) | yes |
| `runWeeklyParentReportPrep` | Fridays, about 05:00 | `installWeeklyParentReportTrigger()` (36_WeeklyParentReport.js) | — |
| `runWeeklySCRSuggestionUpdate_` | every 7 days, about 04:00 | `installSCRTrigger_()` (30_SCRSuggestionEngine.js) | — |
| `runWeeklyStudentAggregation_` | every 7 days, about 03:00 | `installStudentAggregatorTrigger_()` (29_StudentContextAggregator.js) | — |
| `syncArtifactCompetencies` | daily, about 03:05 | `installArtifactSyncTrigger_()` (33_ArtifactCompetencyBridge.js) | yes |
| `unlockReadyParts` | every `mins` (computed) min | `restoreLedgerTriggers()` (64_LedgerCycle.js) | yes |
| `updateAllStudentProfiles` | daily, about 03:00 | `installWarmUpTriggers_()` (24_WarmUpBridge.js) | yes |

**cas-ccps:family-sentinel**

| Handler | Schedule | Installed by | Notes |
|---|---|---|---|
| `reportDeployVersion` | every 6 h | `_installDeployVersionReportTrigger_()` (00_SharedConfig.js) | yes |
| `runAgendaMail` | every 1 h | `installAgendaMailTrigger()` (60c_AgendaMail.js) | — |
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
| `runWeeklyParentReportPrep` | Fridays, about 05:00 | `installWeeklyParentReportTrigger()` (36_WeeklyParentReport.js) | — |
| `runWeeklyStudentAggregation_` | every 7 days, about 03:00 | `installStudentAggregatorTrigger_()` (29_StudentContextAggregator.js) | — |

**cas-ccps:teacher-matrix-sheet**

| Handler | Schedule | Installed by | Notes |
|---|---|---|---|
| `abandonStaleDrafts` | Mondays, about 07:00 | `registerTriggersIfNeeded_()` (08_TeacherConfirmationStep.js) | — |
| `pollForNewDrafts` | every 5 min | `registerTriggersIfNeeded_()` (08_TeacherConfirmationStep.js) | — |
| `reportDeployVersion` | every 6 h | `_installDeployVersionReportTrigger_()` (00_SharedConfig.js) | yes |

**cas-ccps:unified-manual**

| Handler | Schedule | Installed by | Notes |
|---|---|---|---|
| `reportDeployVersion` | every 6 h | `_installDeployVersionReportTrigger_()` (00_SharedConfig.js) | yes |

**kos-personal**

| Handler | Schedule | Installed by | Notes |
|---|---|---|---|
| `archiveFinishedStagingRows` | daily, about 02:00 | `setupAllTriggers()` (1_Config_And_Deploy.gs) | — |
| `buildStudioInputRows` | every 1 min | `setupAllTriggers()`, `installStudioInputTrigger()` (1_Config_And_Deploy.gs, 13_StudioInputBuilder.gs) | — |
| `generateDailyPrimer` | daily, about 06:00 | `setupAllTriggers()` (1_Config_And_Deploy.gs) | yes |
| `harvestStudioReturns` | every 5 min | `setupAllTriggers()`, `installStudioReturnTrigger()` (1_Config_And_Deploy.gs, 12_StudioReturnHarvest.gs) | — |
| `onGovernanceEdit` | on edit, (spreadsheet) | `setupAllTriggers()`, `installGovernanceTrigger()` (1_Config_And_Deploy.gs, 6_Governance.gs) | — |
| `processInferenceQueue` | every 10 min | `setupAllTriggers()` (1_Config_And_Deploy.gs) | — |
| `reportDeployVersion` | every 6 h | `setupAllTriggers()`, `_installDeployVersionReportTrigger_()` (1_Config_And_Deploy.gs, 17_DeployVersionReport.gs) | yes |
| `runAccessProbe` | every 1 h | `installAccessProbe()` (34_AccessProbe.gs) | — |
| `runClassifyBackfillTrigger` | every 15 min | `installClassifyBackfillTrigger()` (20_VectorClassifySessions.gs) | — |
| `runMatrixTurnstile` | every 5 min | `setupAllTriggers()` (1_Config_And_Deploy.gs) | — |
| `runRegistrarIntake` | daily, about 01:00 | `setupAllTriggers()` (1_Config_And_Deploy.gs) | — |
| `runRegistrarMicrobatch` | every 15 min | `setupAllTriggers()` (1_Config_And_Deploy.gs) | — |
| `runRegistrarProcessor` | every 10 min | `setupAllTriggers()` (1_Config_And_Deploy.gs) | — |
| `runSemanticSweeper` | every 1 h | `setupAllTriggers()` (1_Config_And_Deploy.gs) | — |
| `runSmpReview` | every 10 min | `setupAllTriggers()` (1_Config_And_Deploy.gs) | — |
| `runVectorItemLabeler` | every 1 h | `setupAllTriggers()` (1_Config_And_Deploy.gs) | — |
| `sendDailyErrorReport` | daily, about 08:00 | `setupAllTriggers()` (1_Config_And_Deploy.gs) | — |
| `sendWeeklyReview` | Mondays, about 06:00 | `setupAllTriggers()` (1_Config_And_Deploy.gs) | yes |
| `sensor1_scanInboundSessions` | every 5 min | `setupAllTriggers()` (1_Config_And_Deploy.gs) | yes |
| `sensor3_externalTelemetry` | on change, (spreadsheet) | `setupAllTriggers()` (1_Config_And_Deploy.gs) | — |
| `sweepRootForExhaust` | every 1 h | `setupAllTriggers()` (1_Config_And_Deploy.gs) | — |

**leader-hub:app**

| Handler | Schedule | Installed by | Notes |
|---|---|---|---|
| `reportDeployVersion` | every 6 h | `_installDeployVersionReportTrigger_()` (DeployVersionReport.gs) | yes |

<!-- runbook:triggers end -->
