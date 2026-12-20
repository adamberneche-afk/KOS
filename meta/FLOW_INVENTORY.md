# Flow Inventory & Health

**What this is:** a single reference listing every "Flow" dependency across
all three systems in this repo — a place where GAS code hands off to an
external AI step (a Google Workspace Studio/Flow, or a Gemini Gem
conversation) that this repo's own code cannot see or control — plus where
to check whether each one is actually built and working. Say/Do Ledger
cross-portfolio finding (Addendum 7's "Flow Health & Inventory extension",
Addendum 8 Phase D2): the audit that named this gap found the same pattern
independently discovered/half-fixed in each system (kos-personal's Turnstile/
Registrar retry counters, leader-hub's AI_Queue) with no single place
listing all of them, and no shared vocabulary for what "healthy" even means
across three different underlying signals.

**Why this exists:** none of the three systems' own code can detect "is a
human-built Flow actually connected yet" directly — a Flow is built by hand
in the Google Workspace UI, not deployed with the rest of the code. Every
system below can only *infer* whether one exists, from whether jobs it
hands off ever come back. This doc is the map of where that inference
happens today, so a missing/broken Flow surfaces as a real signal in the
right place instead of as silent, indefinite retrying.

---

## Shared signal semantics (read this before reading any one system's rows below)

Each system's own "is this Flow alive" signal is built from a genuinely
different underlying mechanism (a row's own retry counter; an admin-facing
lifetime counter; a stale-row age check) — there was never one shared
implementation to extract, and forcing one wouldn't fit all three honestly.
What *is* shared, and should stay shared for any future addition to this
list, is the three-state **meaning** every panel below renders to:

| State | Meaning | Precedent |
|---|---|---|
| **No jobs submitted yet** | Nothing has ever been queued through this Flow's pipeline. Hidden or clearly neutral — not a warning, since there's nothing to warn about. | kos-personal's Registrar panel hides entirely when `total === 0` (`8_WebApp_UI.html`'s `loadRegistrarStatus()`). |
| **Never completed a job** | At least one job has been queued, but none has ever reached a terminal outcome (success *or* failure both count as "terminal" — even an error proves the Flow is connected and responding). Rendered as a hedge, not an alarm: this is the normal, expected state for a Flow that simply hasn't been built yet. | kos-personal's `everCompleted = g.routed > 0 || g.failed > 0` — reaching `CRITICAL_FAILURE` counts as proof of life, same as `COMPLETELY_ROUTED`. |
| **Healthy** | At least one job has reached a terminal outcome. Self-updating — the moment a Flow is actually built and processes its first real job, every panel below reflects it automatically, with no doc edit or manual "mark as done" step required anywhere. | Same signal as above, just the positive case. |

A system whose underlying mechanism can't retain history long enough to
compute this (leader-hub's AI_Queue rows are deleted the moment their
outcome is read, or after a 2-hour sweep) needs its own small durable
counter to have anything to report — see leader-hub's row below for how
that was built. The three-state *meaning* stays the same either way.

---

## cas-ccps — Flow 2 (student evaluation)

**What it does:** a student clicks **Submit for Feedback** on the Student
Dashboard (`submitMyWork()` in `13_StudentDashboard.js`; the district turns
Apps Script off for students, so the doc menu is not their path). The
submission is queued to `ReviewQueue`, bridged into `STAGING_PIPELINE`
(`03_QueueBridge.js`), materialized as a `FlowInput` row
(`37_FlowInputBuilder.js`), evaluated by the Studio Flow against its rubric,
and harvested back — the one Flow this system depends on to turn a
submission `COMPLETE`. **Current as of 2026-10-23:** the Studio Flow is
built (operator confirmed) and has evaluated real student submissions since
the week of Oct 13 (`CAS_BUG_HANDOFF_2026-10-16.md`: the first one, and the bugs
it found); the Turn-In Form that used to feed this queue (`04`) is retired.

**Corrected (this document previously described Flow 2 as already
human-built and live — it is not; then, later, as never built at all,
which is now also stale — see the update below.)** cas-ccps/README.md's
"Known gaps" section originally stated plainly: "Flow 2 has never been
built in Studio." That's no longer accurate: `CommitStudentEvaluationStep.gs`
(`archive/2026-27-Q2/cas-ccps/archived/studio-steps/`) is now Flow 2's real, tested writer code. What
remains true is that it isn't *live* — and the reason is not the one this
paragraph used to give ("that project hasn't been pushed to a real Google
account"). It was pushed, successfully; see the correction below. **Update
(`cas-ccps/DEPLOYMENT_HANDOFF.md`, 2026-10-03): Flow 2 is now built in
Studio on the native-step port and verified live with
`checkFlow2Binding()`/`checkFlow2Liveness()`, so the `ERROR_TIMEOUT` age-out
below is the failure path, not the only outcome.** Before that, no flow
had been wired together in Studio's builder, so today a row that reaches
`IN_PROCESS` still has nothing
actually watching it in a real deployment; it sits there until
`06_StagingPipeline_Turnstile.js`'s timeout logic ages it out to
`ERROR_TIMEOUT`, every time, unless someone processes it by hand. "Code
exists" and "wired and live" are different facts — only the second one
closes this gap; see `cas-ccps/README.md`'s Known Gap #1 for the current
wording. (A direct-Gemini escape hatch added for that review was never
wired in, and was removed 2026-12-13, SPRINTS_2027-02 9.1.)

**Corrected again, after the first live deployment.** The line that used to
close this paragraph — "deploying [the custom steps, now `archive/2026-27-Q2/cas-ccps/archived/studio-steps/`] and wiring Flow 2
for real in Studio is still the intended production path" — is no longer
true, and cannot become true on this account. A custom Studio step is a
Workspace Add-on and needs a standard, non-default Cloud project; GCP is
disabled org-wide for `ccpsnet.net`. `CommitStudentEvaluationStep.gs` is
tested code that Studio will never load here. **The production
path is now the port:** `37_FlowInputBuilder.js` materializes one flat
`FlowInput` row, the Flow makes one model call with native steps, and
`harvestFlowInputResults()` applies the result on a time trigger.
`41_WarmUpFlowBridge.js` does the same for Flows 3/4 (Flow 5 is merged into 3), and
`tools/gas-lint/gcp-map.json` carries the declaration.)

**Status lifecycle:** `PENDING_INFERENCE` (queued, waiting for a free
per-teacher lane) → `IN_PROCESS` (Flow 2 is expected to be actively
evaluating it) → `COMPLETE` / `ERROR_TIMEOUT`. `06_StagingPipeline_
Turnstile.js` runs as a job of the Ledger's every-minute cycle
(`runLedgerCycle`, 64); it both promotes queued rows into a lane and
auto-times-out a row that's sat `IN_PROCESS` too long.

**Where to check:** four questions, four checks — "nothing came back" is one
answer covering four causes (never built; the trigger matches nothing; it
writes to the wrong columns; the model call errored), and the third looks
exactly like the first. See `meta/FLOW_DOCTRINE.md` rule 9; `gas-lint`'s Check
I holds each flow to having all four.

| Question | cas-ccps | leader-hub | kos-personal |
|---|---|---|---|
| Is the structure sound? | `runFlowPreflightCheck()` | `runLeaderHubPreflight()` | `runKosPersonalPreflight()` |
| Does the script half work? | `runFlow2Canary()`, `runWarmUpFlowCanary()` | `runAiFlowCanary()` | `runStudioReturnCanary()` |
| Are the columns bound right? | `checkFlowBinding()`, `checkFlow2Binding()` | `checkAiFlowBinding()` | `checkStudioFlowBinding()` |
| Has a Flow ever answered? | `checkFlow2Liveness()`, `checkWarmUpFlowLiveness()` | `checkAiFlowFixtures()` | `checkStudioFlowLiveness()` |

Each system also has a fixture installer, so a Flow has something to match
rather than reporting a green "Run Completed" over zero rows —
`installFlowFixtures()`, `installAiFlowFixtures()`,
`installStudioFlowFixture()`.

The admin-facing signal below predates those and still stands: ⚙️ Admin
Controls → 📊 Run System Health Check, in `10_AdminRecoveryPanel.js`, and
the overnight email (`34c_OvernightHealth.js`'s `overnightHealth_()`, which
took over the 6 a.m. alert's checks on 11-20). Two checks, both fed by the shared
`_stagingPipelineHealthChecks_()` scan:
- **Stuck `IN_PROCESS` rows** (past 15 min) — an evaluation that started
  but never finished. *Never completed a job*-equivalent for one specific
  submission, not the whole Flow.
- **Stuck `PENDING_INFERENCE` rows** (past 20 min, never promoted) — a
  submission that's been queued long enough that either the Turnstile
  trigger isn't running, or every lane for that teacher has been busy the
  entire time. Added by this Flow Health pass — previously these rows were
  only ever counted, never aged, so this specific failure mode was
  invisible.

Rows that DO reach `COMPLETE` retain that status indefinitely (nothing
deletes them) — so "has this ever completed a submission" is directly
checkable from `STAGING_PIPELINE` itself, unlike leader-hub's AI_Queue below.

---

## cas-ccps — Flows 1, 3, 4 and 6

Flow 1 (rubric intake: the Rubric Upload Form → a TeacherMatrix draft the
teacher confirms) and the warm-up flows 3 and 4 (`41_WarmUpFlowBridge.js`:
materialize, then harvest from `WarmUpFlowReturn`) are built in Studio on the
same native-step pattern and verified live; `checkFlowBinding()` and
`checkWarmUpFlowLiveness()` are their checks (`cas-ccps/DEPLOYMENT_HANDOFF.md`).
Flow 5 (the bridge) was merged into Flow 3 on 11-01 and is off.

Flow 6, the turn-in check (`72_TurnInCheckFlow.js`, live since 11-09): Apps
Script writes one `TurnInCheckInput` row per answer to the feedback question,
Studio's Ask Gemini returns a verdict to `TurnInCheckReturn`, and the harvest
applies it (a code, or not yet), retrying and then marking `CHECK_FAILED` for
the teacher's review queue (🎟 Turn-in codes). Its checks:
`checkTurnInCheckFlowBinding()` and `checkTurnInCheckFlowLiveness()`;
`installTurnInCheckFixture()` / `removeTurnInCheckFixtures()` exercise it
end to end (`cas-ccps/docs/TURN_IN_CHECK_FLOW.md`).

Flows 2, 3, 4 and 6 each have a pause switch, `FLOW_<n>_PAUSED` = `all`
in the Ledger's `_CONFIG` (`00k_FlowPause.js`): nothing new is sent, what
was sent is harvested, and waiting work goes when it is cleared. A paused
flow is not a dead one: its light on the Teacher Dashboard says paused,
not red, and the morning notice names it.

## cas-ccps — Family Mail Triage Flow

**What it does:** `60_FamilyMailSentinel.js` (project `cas-ccps:family-sentinel`,
on the teacher's private Family Mail Sentinel sheet) finds student and parent
mail every 15 minutes, labels it `KOS/Family`, and writes one redacted
message per row to `FamilyMailInput` (`Status = READY`). A Studio Flow asks
Gemini for a category, urgency, safety flag and one-line ask, and adds a row
to `FamilyMailReturn`; `harvestFamilyMailReturns()` checks the ask names
nobody, records it in `FamilyMailLog`, and deletes the mail text.
`writeFamilySignal()` turns the log into the name-free `KOS_FAMILY_SIGNAL`
doc the KOS Claude Project reads.

**Where to check:** `checkFamilyMailFlowLiveness()`. No jobs submitted yet →
no family mail yet; never completed → `FamilyMailLog` has no CLASSIFIED,
NOT_FAMILY or fixture row; healthy → it has one. The other three rule 9
checks are in `docs/FAMILY_MAIL_SENTINEL.md`. Live 2026-10-12: the Flow
answered the fixture on the first run, and the safety alert was tested end to
end (an ntfy push then; email only since 2026-12-19).

---

## kos-personal — Studio ingestion/inference Flow

> **Update: built and verified 2026-09-08 on the native-step port**
> (`kos-personal/HISTORY.md`, Rounds 21–22). The Curator flow's output went
> wrong from Sept 10 and was fixed in Studio on Sept 29 (its Ask-a-Gem steps
> became Ask Gemini steps). A second flow, VECTOR_CLASSIFY, reads
> `VectorClassifyInput` and feeds `20_VectorClassifySessions.gs`, one row
> per part of a session. The banner below is the state before the port.
>
> **⚠ NOT LIVE, AND BLOCKED IN ITS CURRENT SHAPE.** Confirmed by the
> operator: kos-personal is deployed on the same `ccpsnet.net` account as
> cas-ccps — not the separate personal account SMP-004 describes — so the
> district's org-wide GCP block reaches it, and the two custom steps in
> `archive/2026-27-Q1/kos-personal/archive/studio-steps/` cannot be published. The flow is not running.
> Everything below describes the intended design and the state machine, all
> of which still holds; what changed is that the write-back half came back
> into Apps Script rather than being a custom step. That port is done:
> `12_StudioReturnHarvest.gs`'s `harvestStudioReturns()` overwrites the
> source doc and sets `FLOW_COMPLETE` on a 5-minute trigger, and the Flow's
> last step is a native add-row into `STUDIO_RETURN`. See
> `archive/2026-27-Q1/kos-personal/archive/studio-steps/README.md`'s status banner for the port's shape
> and its one hard constraint (do not widen `STAGING_PIPELINE`), and
> `tools/gas-lint/gcp-map.json` for the declaration.


**What it does:** `2_Ingestion_Sensors.gs` queues session logs, external
data, and (as of the Seven Bridges pipeline) cog verdicts into
`STAGING_PIPELINE`; a human-built Studio Flow reads a queued doc, runs
inference, and writes structured JSON back. The Flow can optionally run
a second, internal Auditor pass verifying the Curator's own claims
against the source transcript before the row is trusted — see
`CURATOR_PROMPT.md` Rule 8 — merged into the same JSON output as
`auditor_sign_off`, never a second document. Two independent
sub-pipelines depend on their own separate Flow being built: the main
ingestion queue (Turnstile) and the Registrar curriculum-drafts auditor
(a completely separate state machine, `11_Registrar_CogRelay.gs` — not
to be confused with the Curator/Auditor pair above, despite the shared
vocabulary).

**Where to check:** the web app's Queue tab (Turnstile) and Diagnostics tab
(Registrar), `8_WebApp_UI.html`.
- **Turnstile / main queue** — `getQueueMetrics()`'s `cycling` count
  (`3_Queue_Processor.gs`): a `PENDING_FLOW`/`STUDIO_ACTIVE` row whose
  `Retry_Count` has crossed `CFG.TURNSTILE_STUCK_THRESHOLD` (3) is flagged
  as cycling — a UI-only "call it stuck" signal layered on top, not a new
  pipeline state. Say/Do Ledger kos-personal finding #2. **Updated:**
  Turnstile itself now does escalate a row past that same threshold, to
  the terminal `STUDIO_TIMEOUT` status (this note previously said it had
  no ceiling — that's no longer true).
- **Audit gate** — a rejected `auditor_sign_off` is archived to a new
  `AUDIT_LOG` sheet and, past `CFG.MAX_RETRIES`, escalates to a second
  terminal status, `AUDIT_REJECTED` (`5_Error_And_Utilities.gs`'s
  `_isAuditFailure_()`/`_archiveAuditFailure_()`,
  `3_Queue_Processor.gs`'s `processInferenceQueue()`). Like
  `STUDIO_TIMEOUT` and the other terminal-failure statuses, it is named in
  plain words in the web app's failed list (`8_WebApp_UI.html`'s
  `FAILED_STATUS_TEXT`, with a retry where the server has one); there is
  no three-state health signal of its own. `AUDIT_LOG` holds the detail.
- **Registrar** — `getRegistrarStatus()`'s `groups` (`11_Registrar_
  CogRelay.gs`): `groups.routed`/`groups.failed` both count as reaching a
  terminal outcome (an attempt-tracker-driven `CRITICAL_FAILURE` proves the
  Flow is connected and responding, same as a successful route) — the panel
  hides entirely at `total === 0`, and hedges only when `in_progress > 0`
  with neither `routed` nor `failed` ever reached. Say/Do Ledger
  kos-personal finding #9.

---

## kos-personal — the Registrar's two flows, and the Vector Item Labeler

**The Registrar's Stage 1 and Stage 2 flows** (D14, `24_RegistrarFlows.gs`;
Studio: "KOS - Registrar 1" / "KOS - Registrar 2"): `runRegistrarMicrobatch`
writes the draft into `RegistrarStage1Input` / `RegistrarStage2Input`; each
flow adds a row to `REGISTRAR_RETURN`; `runRegistrarProcessor` harvests it.
**Built and verified 2026-11-02** (the fixture through both stages).
Checks: `checkRegistrarFlowBinding()`, `checkRegistrarFlowLiveness()`.

**The Vector Item Labeler** (`25_VectorDocs.gs`; Studio: "KOS - Vector Item
Labeler", built from FlowBuildSpec's `Vector Item Labeler` rows): labels the
operator's recorded items by theme and kind for the `VECTOR_*` docs, Stage
2's standard. `runVectorItemLabeler` (hourly) writes `VectorItemInput`
batches and harvests `VECTOR_ITEM_RETURN`. Checks:
`checkVectorItemBinding()`, `checkVectorItemLiveness()` (no jobs → no
batch yet; never completed → batches with no return; healthy → a return),
`runVectorItemLabelCanary()`, `installVectorItemFixture()`;
`checkVectorDocs()` reports items still awaiting a label. Code 2026-11-02;
the flow is built by the operator after the push.

---

## leader-hub — 6 AI-drafting Flow types

**What it does:** every AI-drafting feature (Brag Board email, Email
Composer, Archive/WBL insights narratives, Lesson Plan assist, Financial
analysis) submits a job to `EmailBridge.gs`'s `AI_Queue` sheet via
`callGAS('aiDraft', {type, ...})` (`google.script.run.lhApiCall`, the
same dispatch table as `doPost()`); a human-built Google Workspace Flow
(one per type, or a shared one branching on `type` — see
`LEADERHUB_AI_FLOW_SETUP.md`) picks it up and writes the drafted text back.
Every feature already degrades gracefully to a template/local draft when no
Flow is connected — this panel is about visibility, not a hard dependency.

**Six real types.** This section used to note that
`LEADERHUB_AI_FLOW_SETUP.md` documented only five, `FIN_ANALYSIS`
(`finAnalysis()`) having shipped without being added alongside
`EMAIL_COMPOSE`, `ARCHIVE_INSIGHTS`, `WBL_INSIGHTS`, `LP_ASSIST` and
`BRAG_EMAIL`, and tracked fixing it as separate work. **That gap is closed** —
that doc now covers all six, including a `FIN_ANALYSIS` payload section and
its own note about being the one type whose payload carries pre-computed
arithmetic. Kept as a correction rather than deleted, because a tracking note
outliving the thing it tracked is its own small failure mode: a reader who
believes it goes looking for work that is already done.

**Why this system needed new code, not just a new panel:** `AI_Queue` rows
are always eventually deleted — either the instant their outcome (COMPLETE/
ERROR) is read back once, or unconditionally once older than 2 hours,
regardless of status (`checkAiJob_()`). There is no durable row history to
compute "has this type ever completed a job" from at read time, unlike
cas-ccps's `STAGING_PIPELINE` above. `EmailBridge.gs` now keeps a small
lifetime counter per type (`submitted`/`completed`/`errored`/
`sweptUnclaimed`), incremented at the only two moments a job's fate is ever
known before its row disappears: `queueAiJob_()` (submitted) and
`checkAiJob_()` (completed/errored on hand-back, sweptUnclaimed if it aged
out still `PENDING`).

**Where to check:** two places now, answering different questions.

For *has this type ever succeeded*: Settings → AI Flow Health,
`student-leader-hub.html` (`renderAiFlowHealthSettings()`, calling the
`flowHealth` action through `callGAS()`, which since 2026-10-22 is
`google.script.run`'s `lhApiCall` in the web app; the Email Bridge URL
setting it used to need is gone with the standalone file).

For *is this Flow live right now*: `FlowOps.gs`'s
`installAiFlowFixtures()` then `checkAiFlowFixtures()`. The counters above
cannot separate "nobody has used this type" from "no Flow exists for it"
except by waiting for a `sweptUnclaimed` two hours later; a fixture row per
type answers it directly, because a `Status` that moved off `PENDING` is
proof a Flow touched that row. `runLeaderHubPreflight()` covers the
prerequisites (queue reachable, header rows un-drifted, prompts synced), and
`runAiFlowCanary()` proves the Apps Script half with the Flow deliberately
stubbed — see that file's header for why a canary pass must never be read as
"the Flows work". One row per type, using the same
three-state semantics as the table above — "completed or errored ever" both
count as healthy, matching the other two systems' own "a terminal outcome
of either kind proves the Flow is alive" convention.

**Update, first real deployment (`HISTORY.md`'s 2026-09-05 entry): all six
are now built in Studio and confirmed live**, not hypothetical —
`checkAiFlowFixtures()` showed every one of `EMAIL_COMPOSE`,
`ARCHIVE_INSIGHTS`, `WBL_INSIGHTS`, `LP_ASSIST`, `FIN_ANALYSIS` and
`BRAG_EMAIL` move off `PENDING`, and `checkAiFlowBinding()` confirmed 6/6
rows clean. The two-place "where to check" split above still holds — this
just answers what it currently reports.

---

## meta / personal Drive — Drive Steward classification Flow

**What it does:** `drive-steward-deploy/DriveSteward_Scanner.gs` (time-
triggered, mechanical, no AI) finds new/changed files in Fluffy's Drive
and appends bare rows to `Drive_Steward_Intake`; a human-built Studio
Flow (`drive-steward-deploy/STUDIO_FLOW_SETUP.md`) reads those rows,
classifies each file against `Drive_Steward_Methodology_and_Prompt.md`'s
Part 1 patterns, and writes the result to `File_Registry` — the one Flow
this whole deployment depends on to ever turn a bare intake row into a
usable registry entry. Not one of this repo's three main systems, but
the same "GAS hands off to a human-built Flow it can't see or control"
shape, so it belongs in this inventory on the same terms.

**Status lifecycle:** a file starts as a `Drive_Steward_Intake` row with
`status='new'` → the Flow classifies it, writes a `File_Registry` row,
and flips the intake row to `status='classified'`. Low-confidence
classifications also get a `Batch_Queue` row (`status='pending'` →
`'confirmed'`/`'corrected'` once Fluffy resolves it).

**Where to check:** `DriveSteward_Calibration.gs`'s
`getDriveStewardFlowHealth_()`, surfaced in the nightly digest email
(`runDriveStewardNightlyDigest()`) and loggable directly. Uses this
doc's shared three-state semantics:
- **No jobs submitted yet** → `Drive_Steward_Intake` has never had a row
  (the Scanner hasn't run yet, or nothing's changed in Drive).
- **Never completed a job** → at least one intake row exists but
  `File_Registry` is still empty — the Flow hasn't classified anything
  yet. Rendered as a hedge in the digest ("check it's wired up per
  STUDIO_FLOW_SETUP.md"), not an alarm, since this is also just what a
  freshly-deployed instance looks like.
- **Healthy** → `File_Registry` has at least one row — the Flow has
  classified something at least once.

Not yet deployed against a real Drive/Sheet as of this writing (see
`drive-steward-deploy/README.md`'s final section) — this is the first
Flow in this inventory documented before its first real run rather than
after.

---

## Adding a new Flow to this list

1. Add a row to whichever system section above (or a new section, if it's
   a fourth system's Flow).
2. Make sure whatever "is it alive" signal you build renders the same
   three states as the table at the top — hidden/neutral when nothing's
   ever been submitted, a hedge (not an alarm) when submitted-but-never-
   terminal, healthy once anything terminal has ever happened.
3. Link the actual UI location (menu item, tab, settings panel) where an
   admin/teacher/operator can see it — this doc is a map, not a substitute
   for the real panel.
