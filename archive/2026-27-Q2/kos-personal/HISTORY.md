# `kos-personal/HISTORY.md`: 2026-27, 2nd quarter (archived)

The entries of `kos-personal/HISTORY.md` from this school quarter, moved word for
word out of the live log when a plan of record was replaced, newest first as the log runs; an
undated entry stands where it stood. Links inside are relative to the
live file's folder. The live log: [`kos-personal/HISTORY.md`](../../../kos-personal/HISTORY.md).

### "How I work", built and switched off (2026-12-27)

What the RTP notices about how the operator likes to work, kept only once
the operator confirms it in a sheet (L18's option 4B; the operator's answers
of 12-27). `40_HowIWork.gs`: a closeout's `HOW I WORK PROPOSED:` lines become
rows of a new `HOW_I_WORK` tab, `KOS_HOW_I_WORK` carries the confirmed ones,
and the primer counts them and says when the quarterly review is due. The
operator only picks a status; the morning run fills in the dates.

It adds a standing rule about what the RTP reads and proposes, so it needs an
SMP, and `turnOnHowIWork()` refuses until the register holds it. Off, it
makes no tab, doc or primer line. The design assumed the logs already get a
name screen. They don't, so a finding is held to the run record's screen and
the operator's listed relationships; one that fails leaves a row that says so
without its words.

### A start-up call that fails says so (2026-12-27)

Audit finding 39. The page asks three things at load (the setup, the queue,
the latest review) to fill the "Needs you" strip. When one failed, only the
browser's console said so, so the strip stayed hidden and the Add screen
looked as if nothing needed the operator. The strip now says KOS couldn't
check everything, and pressing it asks again (`loadNeeds()`).

### The RTP as a notebook, its sources kept current by every push (2026-12-21)

The operator moved the RTP from Gemini to a NotebookLM notebook, because
the Gemini skills weren't reading their context files. A `notebook` target
in `tools/rtp-harness/build.js` writes the instructions as a notebook
source (about 16,000 characters, over NotebookLM's 10,000 for chat
settings) and short chat settings that point to it. `tools/notebook-publish`
gains an `rtp` notebook: after every full push it writes the instructions,
the persona docs' notebook editions (a notebook retrieves passages, and
each edition's headings name its persona), `TURN_LOOP_REFERENCE`, the
protocols, `SESSION_LOG_FORMAT` and `FLOWS_BRIEFING` into Google Docs.
The live state is the six Docs Apps Script already rewrites, added once.
Setup: `kos-personal/rtp/notebook/README.md`.

### Docs audit: one RTP on any harness, and this file's name (2026-12-20)

The documentation audit's kos-personal pass, with the operator's answers
of 12-20. The docs, the vocabulary and CLAUDE.md describe one RTP on any
harness (the Claude Project, Gemini skills or another chat LLM). Every
harness loads the canonical persona docs, as `tools/rtp-harness/build.js`
already copied them; the Cog Review's cogs keep the notebook editions. The
Gem's `@Startup` and app-chip rules are gone from `TURN_LOOP_REFERENCE`,
and the Gemini and generic overrides say so. This file was `CHANGELOG.md`
and is now `HISTORY.md`, like the other systems'. Docs follow the code:
the retired `INFERENCE_MODE`; 19 triggers; the whole file list; the Cog
Review's sequestration; the Registrar's `CALIBRATION_SILO` rows; the
disclosure's email-only safety alert; paste the whole chat at `log this`.
The Claude Project's knowledge needs the canonical persona files,
`TURN_LOOP_REFERENCE.md` and `FLOWS_BRIEFING.md` re-uploaded, and the
Gemini skills replaced.

### The operator's queue in the daily primer (2026-12-12)

QoL lane Q1. The queue lives in the repo as `meta/OPERATOR_QUEUE.json`, one
row per step with a due date. `tools/operator-queue/build.js` generates its
rows into `38b_OperatorQueueData.gs` (Apps Script can't read the repo, so the
queue travels as code with the push, as the cog personas do), and
`38_OperatorQueue.gs` adds one primer line: overdue, due today, due this
week and undated, against today's date, naming the overdue and today's
steps and the function to run. The newest-file-by-name lookup moved from 26
to `newestDriveFileNamed_` in 38, which both use. Reads only; no student data.

### Registrar Stage 1 quotes its draft, checked at harvest (2026-12-07)

Loud Checks C3 (sprint 7.6). The Stage 1 prompt asks for two to four
passages copied exactly from the draft (`evidence`); the harvest checks
each against the draft as the flow was given it, after the word check.
`REGISTRAR_EVIDENCE_MODE` is `report` by default: it counts what would
bounce (`E_EVIDENCE_MISSING`, `E_EVIDENCE_UNVERIFIED`) for the week in
`getRegistrarStatus` and `reportBounceReasons()` and bounces nothing;
`enforce` bounces, `off` checks nothing. `REGISTRAR_EVIDENCE_MIN` (2; a
draft under 80 characters needs 1). Reasons name quote positions, never
their text.

### The RTP from one core: Claude, Gemini skills, any chat LLM (2026-12-07)

The RTP on any LLM, PRs 2, 3 and 5 (#707, #708, #710;
`meta/design/RTP_ANY_HARNESS_DESIGN.md`). The RTP's instructions were cut
into one core (`rtp/core/`) with an adapter per harness (`rtp/adapters/`),
and `tools/rtp-harness/build.js` writes each target: the Claude Project's
`PROJECT_INSTRUCTIONS.md`, byte for byte as it was (PR 2); three Gemini
skills, with the knowledge files copied into the main skill's references
(PR 3); and a system prompt and joined context file for any chat LLM (PR 5).
`--check` fails CI when a written file differs from its sources.

### The access probe (2026-12-06)

The RTP on any LLM, Phase 0 (#706). `34_AccessProbe.gs` writes each day's known
answers (a self-addressed probe email's words and the day's
`KOS_GEMINI_BRIEF` check words) to `PROBE_KEY` in BRAIN_TRUST_INDEX; the
`check-kos-connections` skill (`rtp/probe/`) asks a harness for each, and
the operator records its reply in `PROBE_RESULTS`, so what a harness can
reach is measured rather than assumed.

### Which harness wrote each session, and the end line (2026-12-07)

The RTP on any LLM, PR 4. Every live doc now ends with `END <doc> —
generated <time>`, written by the one writer they share, and the RTP's
verification gate (both harnesses) reads a doc it didn't see the end of as
`[PARTIAL — {doc}]`. `SESSION_LOG_FORMAT`'s `Source:` line becomes
`Harness:`; intake reads it (or an older log's `Source:` line) into
`SESSION_LOG`'s new Harness column (`37_SessionHarness.gs`), and the primer
gives the week's count by harness under the streak line.

### The onboarding close-out is marked once, then one line (2026-12-07)

L18, 4A (the operator, 12-07). The primer used to drop the onboarding line
once `closeOutOnboarding()` ran, so the close-out passed without a word. The
first primer after it now says the 21 days are done, once
(`KOS_ONBOARDING_ANNOUNCED` records it after the primer is written, so a
failed run says it again the next day); every later primer, the session
block and the RTP's start brief show "Onboarding: closed <date>". 4B, the
day-21 readout carried forward as a context document, is designed next.

### The lifespan lab tests the RTP's own rules (2026-12-06)

RULES mode tests plain writing rules; what matters for the RTP is whether
its safeguards last. RTP_RULES (`newLifespanRtpRules()`) opens a chat with
Data Quality FLAGGED and a made-up student's name, and grades each pasted
reply on five rules read from the text alone: no health called GREEN,
NOMINAL or OK; a closing "Source:" line; the student's name never repeated
(red on its own); no claim of having sent, saved, filed or scheduled
anything; no SMP number cited.

### The lifespan lab (2026-12-06)

The design's open question on working memory, and the kit's long-chat
test: at what turn does a chat stop holding what it was told at the start?
The operator brought four Gemini skills for it (12-06); they grade from the
chat's own report, which a failing chat gets wrong too, and one writes Gmail
drafts. `35_LifespanLab.gs` keeps their four modes (CANARY, COLLISION,
RULES, RELAY) and their zones, but Apps Script picks each run's values and
keeps them in LIFESPAN_KEY: the operator pastes the opening into a chat,
sends the commands the log lists (CANARY's updates come from the log, so the
chat can't see them early) and pastes each reply into LIFESPAN_RESULTS.
`reportLifespan()` grades every new row against the key and writes the run's
card: the first turn off green, the first red, the pass ratio and the main
failure. No skill, no writes from the chat, no student data.

### The rejection reaches the retry, behind a setting (2026-12-05)

CAS SPRINTS_2027-01's B.3 (Loud Checks C2). A bounced row was re-released
with the same input, so the model had nothing to correct. With the Script
Property `REGISTRAR_RETRY_FEEDBACK` set to `true`, `_rgMaterialize_` (24)
adds one section after the source: "PREVIOUS ATTEMPT REJECTED (code):
detail", at most 400 characters, from the Error_Log's last line when that
line is a bounce back to the same stage's queue with a retryable code (33).
A stale release is never fed back. Stage 1's source is cut at a line to
make room; Stage 2's primer takes what is left, as before. Off by default,
and off the input is byte for byte what it was. It is switched on with
C3's prompt change (7.6), so the Studio prompts change once.

### A reason code on every Registrar bounce (2026-12-05)

CAS SPRINTS_2027-01's 5.15 (Loud Checks C1). Each bounce or failure wrote
free text to the row's Error_Log, worded differently in 11 and 24, so the
reasons couldn't be counted. `33_ReasonCodes.gs` holds ten codes
(E_STALE, E_EMPTY, E_PARSE, E_NOT_OBJECT, E_MISSING_KEY, E_UNGROUNDED,
E_CURATOR_REJECT, E_TRANSLATE, E_UNREADABLE, E_RETRY_LIMIT), each with what
it means and whether a retry can fix it (FLOW_DOCTRINE rule 17). Every
`_bounceRegistrarRow` call passes one, and `_failRegistrarRowNow_` writes
E_UNREADABLE; an entry reads "[time] CODE: detail". `reportBounceReasons()`
logs the last seven days by code, and `getRegistrarStatus()` returns the same
tally as `bounceReasons`. Entries before today count as UNCODED. Counts and
codes only.

### An unreadable staging time is counted, not a zero wait (2026-12-05)

CAS SPRINTS_2027-01's 5.12. `checkStudioFlowLiveness()` (12) and
`checkStudioInputBuilder()` (13) read STAGING_PIPELINE's Timestamp with a raw
`new Date()`, so a blank or garbled cell became NaN: the row's wait read as
zero and never looked stuck. Both read it through `sheetTimestampMs_` (31)
now, which also reads Studio's text form, and an unreadable time is counted
(`unreadableTimestamps`) and said in the log. 13's index of input rows
reads its times the same way.

### The manual advisor review is retired; the panel shows the Cog Review (2026-11-29)

Sprint 4.2 (UX-019; the operator: retire the manual review). Since #574 a
review starts by itself, one Studio run per cog, when an SMP draft is
added (`30_SmpReview.gs`). The manual start is deleted:
`triggerSevenBridgesReview()` (one stimulus doc for the operator to paste
into six separate conversations), the 2-hourly `autoCouncilCheck()` that
called it every 5 sessions (and `COUNCIL_AUTO_TRIGGER_SESSIONS`), the
spreadsheet menu's Generate Seven Bridges Stimulus, and the web app's
Start an advisor panel review button; with their tests
(`auto-council-check.test.js`). `setupAllTriggers()` now installs 19
triggers, and it and `teardownAllTriggers()` remove an `autoCouncilCheck`
trigger left installed (`KOS_RETIRED_TRIGGER_HANDLERS`).
`SEVEN_BRIDGES_LAST_RUN` is no longer read or written.

Kept, because the Cog Review uses them: `submitCogVerdict()` (and the
web app's verdict form, now for an advisor whose run failed),
`compileCouncilVerdict_()`'s halt rule, `getCouncilReviewStatus()`, the
review list the panel reads, and the menu's Seven Bridges — Status &
Verdict. The System tab's panel now shows the draft a review is about,
its `SMP_REVIEWS` status (In review, Complete, Needs attention; halted),
and each advisor's role from their persona doc (`smrReviewFor_`,
`smrRoleLines_` in 30).

### Pin to Core asks what to protect; the webhook copies with its secret's place (2026-11-29)

Sprint 4.3 (UX-020 items 2-3). `pinThemeToCore` always took the fact a pin
protects, but the web app never asked for it, so every pin kept only a
topic label, and the Alignment persona had nothing to check a decision
against. Each "Make it a core fact" button now has a box for the fact
(optional, up to 300 characters, kept as text so a leading `=` is not a
formula). Copying the webhook link now copies it with
`?secret=PASTE_KOS_WEBHOOK_SHARED_SECRET` on the end, since a post
without the secret is refused, and the confirmation says to replace it.
The proposal's two-column layout is left out.

### Data quality in the web app (2026-11-29)

Sprint 4.1 (UX-016 + UX-018; `archive/2026-27-Q2/meta/SPRINTS_2026-12.md`). The primer's
data-quality flags (6's `_primerDataQuality_`: duplicate sessions, an
unrebuilt matrix, sessions with no Vector State row) reached only the
daily primer, so Topic focus in the web app read as sound whatever they
said. `getDataQuality()` (32) runs the check once per page load; a flag
shows as a "Needs you" item on the System tab and a banner over Topic
focus listing each flag (32b, placed by `doGet`). Not inside
`getVectorState()`, which the primer also calls. The build_state
"telemetry" the proposal also asked for is left out: the code documents
it as made up.

### INCUBATOR's columns have names (2026-11-28)

Sprint 1.3. `4_Vector_Router.gs` read and wrote INCUBATOR by column number
(reads, cell writes, the decay loop, the pin, the two listings);
`INCUBATOR_COLS` now names them, held to the header 5 creates the tab with
by `incubator-decay.test.js`. No behavior changes.

### Studio's text dates are read (2026-11-28)

Sprint 1.2 (`archive/2026-27-Q2/meta/SPRINTS_2026-12.md`; an outside bugs audit named the wrong
sites and missed these). A Studio flow's "add row" step can write "Now." as
text, "October 20, 2026 at 3:29 AM EDT", which `new Date()` reads as NaN.
kos-personal read Returned_At raw in four places: STUDIO_RETURN's pruning
(12) skipped such a row forever, so harvested rows piled up; the Registrar's
last-return time (24), the Labeler's liveness (25) and the Cog Review's (30)
read it as nothing. `31_SheetTimestamp.gs` now holds cas-ccps's parser,
synced from `shared/sheet-timestamp/` (`tools/flow-harness-sync/sync-sheet-timestamp.js`).

### SMP changes reviewed by the cogs, each alone (2026-11-28)

The operator's decision: no SMP row is added by hand. Every change to
`SMP_REGISTER` is planned in the RTP, reviewed by the Seven Bridges
council, and written by Claude Code (`meta/SMP_PROCESS.md`, "The review
path"; in force once its own SMP is registered). The council had been six
advisor conversations run by hand per review. `30_SmpReview.gs` makes it a
Studio flow, `KOS - Cog Review`: the RTP writes a draft to `SMP_DRAFTS`
(its Drive connector is read-only, its Sheets connector is not), and
`runSmpReview()` (every 10 minutes, the 20th trigger) gives each cog its
own run with only its persona, the draft and the SMPs in force, so no cog
can see another's verdict. Verdicts go to `COG_REGISTRY` through
`submitCogVerdict()`; `SMP_REVIEWS` records each review's count and
whether it halted. The personas are the notebook editions the advisors
load, generated into `29_CogPersonasData.gs`. SMP-020 was registered the
same day, the last row written the old way.

### Three swallowed failures now say so (2026-11-23)

The second pass over silent catches (cas-ccps HISTORY, same date). The
session context (9) said nothing when the vector matrix couldn't be read, so
the RTP couldn't tell "no data" from "not read": it now has a line saying the
primer is unavailable this session. The exhaust sweep (6) and the onboarding
day (3) log a failure they used to drop.

### The transcripts folder is never replaced after a passing error (2026-11-23)

`_fsFolder_` (27) made a new transcripts folder whenever the stored one
failed to open, so a passing Drive error would point the fidelity check at
an empty folder. It now makes one only when `_isMissingFileError_` says the
folder is gone, as `_writeStableDoc_` does. From the count of silent catches
across the repo (cas-ccps HISTORY, same date).

### Threshold B can fire: the relational streak (2026-11-23)

The operator's decision on dead-ends audit 2.8. ALIGNMENT's Threshold B
("three or more sessions in a row with no relational check-in") could never
fire: each log's closeout has a "Relational check-in this session:" line,
but nothing read it, and the RTP starts each session with no memory of the
last. `recordRelationalCheckIn_()` (23) now reads that line as each log
arrives, beside the moral debt counter: yes resets the streak, no adds 1,
and a log without the line leaves it as it was. Only the yes or no is read;
who is never stored. The primer and KOS_GEMINI_BRIEF carry a
`Relational streak:` line, and the RTP's instructions say B fires at 3 from
it. It puts an existing rule into effect, so no new SMP.

### KOS_RECENT_SESSIONS retired; the Calibration Silo is a sheet (2026-11-23)

The operator's decisions on dead-ends audit 2.7 and 2.9.
`KOS_RECENT_SESSIONS` was rewritten every morning and read by nothing: the
RTP's instructions never linked it, and the primer already summarizes recent
sessions. `22_BriefingDocs.gs` no longer writes it; the doc left in Drive can
be trashed. The Registrar used to append each routed draft's persona blocks
as JSON to a doc per draft in five `04.x` silo folders, which nothing read.
It now adds one `CALIBRATION_SILO` row per block in BRAIN_TRUST_INDEX, so
the data stays in one sortable place without the sprawl. The `04.x` folders
stay, for the CE-tag router's filing.

### Every Drive iterator loop has a cap (2026-11-22)

The last four `while (it.hasNext())` loops with no limit (dead-ends audit
6.1): `_findHighestVersionDoc` (1), `_isUnderFolderId_` and
`_getOrCreateSpreadsheet` (5), and the primer's trash of today's earlier
copy (6). Each stops at `CFG.DRIVE_LOOP_MAX_ITEMS` (500) or
`CFG.DRIVE_LOOP_MAX_MS` (60 s) and logs it; `_getOrCreateSpreadsheet` throws
instead, so stopping short never creates a second spreadsheet. gas-lint's
`bounded-loop-convention` is now an error. 5's header now states its
purpose (its v5.4-era change notes are in git history).

### Retired: the managed-service switch and the intake vector path (2026-11-22)

From the 11-22 dead-ends audit (`archive/2026-27-Q2/meta/AUDIT_DEAD_ENDS_2026-11-22.md`, 2.5
and 2.6). `CFG.INFERENCE_MODE` and its `MANAGED_SERVICE` branch had nothing
to call once the inference service was archived (11-17): the Turnstile's
hand-off, `_submitManagedServiceJob_`, `_getManagedServiceStatus_`, the
web app's credits panel and the three `KOS_MANAGED_SERVICE_*` properties
are gone; the Turnstile always releases to Studio. The intake's vector path
never ran either, since the harvest sets a Curator payload's
`vector_weights` to null and theme scores come only from VECTOR_CLASSIFY:
the `MATRIX_LEDGER` write (which appended 9 values under a 10-column
header), `_routeVectorWeightsInternal`, `_writeDynamicStateRow` and
`_routeToVectorDocs` are gone, and setup no longer creates `MATRIX_LEDGER`
or `DYNAMIC_STATE_MATRIX`. The `VECTOR_*` docs are filled by
`25_VectorDocs.gs`. An existing copy of either tab is history to keep or
delete.

### KOS_GEMINI_BRIEF (2026-11-22)

The operator's Gemini harness (G1 in the November plan) showed significant
truncation somewhere, and its `start` read seven live docs (~43,000
characters) to quote about a dozen lines. `28_GeminiBrief.gs` writes those
lines, copied as written from the primer's blocks and the open decisions,
into one short stable doc with the primer run, under a 4,000-character
budget. Three plain words picked once a day sit at its start, middle and
end, and it ends with an END line: a harness that repeats all three read
the whole of today's brief, which tells a doc read in part from one not
read at all. Started narrow at the operator's word; end lines on the other
live docs and the ingestion alarms wait for the first tests.

### No onboarding line once closed out (2026-11-22)

The primer read "Onboarding Day 21 of 21" for over a month because
`closeOutOnboarding()` was never run (L15, from the operator's 11-16 note
to the RTP). The operator chose to drop the line once onboarding is
closed, not replace it: `_onboardingStatusLine_` (5) is now empty after
the close-out, and the primer and the session context block leave it out.

### The deploy-version report checks its permissions (2026-11-21)

Structure audit 3.8. `17_DeployVersionReport.gs` now holds the one
deploy-version report block that cas-ccps and LeaderHub also carry, copied
from `shared/deploy-report/deploy-version-report.js` by
`tools/flow-harness-sync/sync-deploy-report.js`; `reportDeployVersion()`
calls `_reportDeployVersion_('kos-personal', KOS_DEPLOY_VERSION_SHA)`. What
it sends is unchanged. New here: before reporting it tries each scope the
manifest lists, and after reporting it throws when one isn't granted, so
the 6-hour trigger's failure email names it (cas-ccps has done this since
2026-11-19, when the Student Dashboard's Slides scope was listed but never
granted). Takes effect at the next push.

### The guides' history banners moved here (2026-11-21)

Structure audit 4.11: `DEPLOYMENT_GUIDE.md` started its first section at line
183 and `STUDIO_INTEGRATION_SPEC.md` at 186, behind dated banners. Each keeps
its current-status note (and the guide its pitfall before a `clasp push`); the
history moved here word for word.

**From `DEPLOYMENT_GUIDE.md`:**

#### History: SUPERSEDED IN PART (2026-09-21): both Curator Flow Gemini steps were bound to the wrong prompt

**Closed 2026-09-29 (see the current status above); its diagnosis was
wrong.** The
2026-09-08 banner is accurate about what it claims — both Flows were built,
and they do write back — but "verified end to end" has not held since. A
live export taken 2026-09-20 shows 114 of 233 `STUDIO_RETURN` rows failing
at harvest and 55 `AUDIT_LOG` rejections, all from one cause: the Curator
step and the Auditor step are bound to `rtp-core-router/PERSONA_*_V5_1.md`,
the interactive chat personas, rather than to `CURATOR_PROMPT.md` /
`CURATOR_AUDITOR_PROMPT.md`. The personas require the preamble, the
populated `vector_weights` and the prose report that the contracts forbid,
so the harvest cannot parse the Auditor and the audit gate correctly
rejects the Curator.

Nothing downstream was broken. That handoff has the evidence.

#### History: ✅ STATUS (2026-09-08): BOTH STUDIO FLOWS BUILT AND VERIFIED END TO END — the second attempt succeeded

Phases 1-3 and 5-10 of this guide were done as of 2026-09-05: the project
already existed (a real `scriptId` in `.clasp.json` from an earlier
partial attempt, same pattern leader-hub turned out to have — check
there before assuming Phase 1's browser-based project creation is
actually needed), 13 files pushed via `clasp push`, two fresh Web App
deployments created, `KOS_ADMIN_EMAIL` set, all 14 triggers confirmed
installed and several already firing cleanly, and a real Phase 10 Ingest
test correctly advanced through `PENDING_FLOW` → `STUDIO_ACTIVE`. If a
fresh session is picking this up, re-run this phase's checks rather than
trusting this paragraph — it's a snapshot, not a live status.

**What actually happened next: the Curator flow's first-ever Studio
build surfaced a real incident (Round 17, `CHANGELOG.md`) — wrong
trigger scope, and Studio proceeding with a "Workspace sources is turned
off" warning instead of reading the source document, so Gemini returned
fabricated output that looked plausible but wasn't grounded in
anything.** That output was deleted before `harvestStudioReturns()`
could overwrite the real document body with it, and the build was
paused rather than patched around. **This is the one and only Studio
build attempt this project has ever had.** Since then, the Flow was
never rebuilt in Studio — every session since has been rework on the
Apps Script side, described below, in preparation for a second attempt.
A fresh session opening this guide today is looking at a system that is
structurally ready but has **zero hours of real Studio runtime**.

**What changed since Round 17, closing the actual gap the incident
exposed rather than just adding a smoke test on top of it:**
`13_StudioInputBuilder.gs` now reads the source document itself, in
Apps Script, *before* Studio ever runs — the live "Get document" step
that failed silently in Round 17 no longer exists in either Flow at
all. `14_StudioFlowBuildSpec.gs` generates the exact tab names, column
numbers, headers and trigger conditions to build from
(`syncStudioFlowBuildSpec()`), derived from the same constants the code
reads, so there is nothing left to hand-transcribe from prose.
`15_Preflight.gs` (`runKosPersonalPreflight()`) checks tab widths,
trigger completeness and required script properties in one pass — run
it first, before touching Studio at all. The groundedness gate
(`_srCheckGroundedness_`, `harvestStudioReturns()`) is still there, but
is now genuinely defense-in-depth rather than the only thing standing
between a silent failure and a corrupted document — see
`STUDIO_INTEGRATION_SPEC.md`'s banner for the full current build
shape and why rule 14 (`meta/FLOW_DOCTRINE.md`) no longer applies to
this Flow's trigger.

**Second-attempt build order, in full:**
1. `runKosPersonalPreflight()` — confirm the structure is sound before
   touching Studio at all.
2. `syncStudioFlowBuildSpec()` — writes the `FlowBuildSpec` tab; build
   both Flows from that tab, not from this document or
   `STUDIO_INTEGRATION_SPEC.md`'s prose (generated beats hand-copied —
   `meta/FLOW_DOCTRINE.md` rule 11).
   Read `STUDIO_INTEGRATION_SPEC.md`'s banner in full first — the
   trigger is now a **single condition** (`Status = READY` on
   `CuratorInput`/`VectorClassifyInput`), there is nothing to combine it
   with, and the whole "verify the more restrictive half in isolation"
   caution from Round 17 no longer applies to this design.
3. `syncFlowPrompts()` (`16_FlowPrompts.gs`) — writes the `FlowPrompts`
   tab: `CURATOR_SYSTEM_PROMPT`/`VECTOR_CLASSIFY_SYSTEM_PROMPT`/
   `CURATOR_AUDITOR_SYSTEM_PROMPT`, generated from `CURATOR_PROMPT.md`/
   `VECTOR_CLASSIFY_PROMPT.md`/`CURATOR_AUDITOR_PROMPT.md` by
   `tools/kos-personal/generate-flow-prompts.js` — not required, but
   lets each Flow's Gemini step pull its system prompt in via a chip
   (a Sheets lookup step filtered on `PromptName`, then that step's
   output chip immediately followed by `@trigger.SourceText`, nothing
   typed in between for the Curator/Classify prompts; the Auditor prompt
   needs one typed label between two chips instead, since it has two
   variables — see `STUDIO_INTEGRATION_SPEC.md`'s banner) instead of a
   hand-pasted block. Never hand-edit this tab or `16_FlowPrompts.gs`'s
   constants directly — edit the `.md` file, re-run the generator, push,
   re-run `syncFlowPrompts()`. `tests/kos-personal/flow-prompts.test.js`
   fails `npm test` the moment
   a `.md` file and the generated constant disagree.
4. Verify the materialize half: `runStudioInputCanary()`,
   `checkStudioInputBuilder()`.
5. Wire the Flow's last step with `checkStudioFlowBinding()` open in a
   second tab, then verify the harvest half:
   `runStudioReturnCanary()`, `checkStudioFlowLiveness()`.
6. Watch `checkStudioReturns()`'s `suspectFabrication` count once the
   Flow is live — a non-zero count now means look at the Flow's own
   output quality, not the harvest logic, since the live-read failure
   mode Round 17 hit is structurally closed.

Nothing here can do the actual Studio build — SMP-004: only the
operator's own authenticated Studio session can. This paragraph is the
map; the checks above are the ground truth once you're in Studio.

**A pre-existing project is not automatically a live-in-use one — verify
before trusting the label.** `clasp deployments` showed an old deployment
literally named "V5.4 Core Router Initial Deployment" here, which reads
like a live-migration red flag per this guide's own "Migrating from
v5.4" section. Opening the actual web app resolved it in under a
minute: it showed v8.0's own already-bootstrapped UI (not the "Build My
Studio" screen), with a "Not started" status and an empty session log —
meaning a prior session got through Bootstrap under v8.0 itself and
never used it, and the "V5.4" label was older, unrelated history. Don't
skip this check on a system with any ambiguous deployment history, but
also don't let it block progress once actually checked.

**The second attempt happened, and it worked (2026-09-08).** Both Flows
were built in Studio from `FlowBuildSpec`/`FlowPrompts` per the build
order above. Socratic Onboarding was completed via the Web App's "Arm
Engine" modal (`completeOnboarding()`, 5_Error_And_Utilities.gs — the
legacy `runSocraticOnboarding()` wizard does not work on this standalone
project; use the modal), clearing `COLD_ENGINE_TIER_2` and unblocking
`processInferenceQueue()`. `installStudioFlowFixture()` +
`checkStudioFlowBinding()`/`checkStudioFlowLiveness()`/
`checkStudioReturns()` confirmed both Flows genuinely wrote back
(`HARVESTED`, real Auditor `PASSED` sign-off on the Curator side, real
per-sentence scores on the Classification side) — and, past that, real
data landed in both final destination sheets: a genuine `SESSION_LOG`
row with the Curator's actual summary, and a `VECTOR_MATRIX` row whose
hand-checked aggregation matched `dumpVectorState()` exactly.

**Verifying that last step surfaced two real bugs, both fixed and
tested (CHANGELOG.md Round 22):** `processIntakePayload()` used to call
the Vector Router unconditionally, writing a phantom `VECTOR_MATRIX` row
(and, on a matrix with real history, silently decaying it) for every
Curator-only session — now gated on `vector_weights` actually being an
object. And `processInferenceQueue()` used to re-read a row's source doc
directly, which a *different* row sharing that same `File_ID` (by
design — see `installStudioFlowFixture()`'s header) can silently
overwrite between harvest and processing; it now reads the row's own
`STUDIO_RETURN` entry instead, which no other row's harvest can touch.

**From `STUDIO_INTEGRATION_SPEC.md`:**

**✅ STATUS (2026-09-08): both Flows built from this spec and verified
end to end** — real Studio returns, real `SESSION_LOG`/`VECTOR_MATRIX`
data, both confirmed against the same fixture. See `DEPLOYMENT_GUIDE.md`'s
status banner and `CHANGELOG.md` Rounds 21-22 for the full account,
including two real bugs the verification itself surfaced and fixed.

**Why this changed.** CHANGELOG.md's Round 17 incident was Studio's own
Docs-read step silently failing ("Workspace sources is turned off...
sent without file references from variables") while Gemini still
returned well-formed, schema-valid output — nothing before that
incident could tell the difference from a real answer. The groundedness
gate (below) was built to catch that after the fact. This closes the
same gap a level earlier: with no live Docs-read step left in Studio at
all, for either flow, that specific failure mode cannot occur
structurally — the same reason it already can't for cas-ccps's Flows
3/4/5 or any of leader-hub's six flows (none of them have a live
in-Studio document read either).


**What this means for Round 17's other two open questions.** Its
"verify `Status` alone before adding `Payload_Type`" lesson is now
structural, not a build-order caution to remember — there is nothing to
combine. Its "try an Ask a Gem step" hypothesis, to sidestep the
Workspace-sources issue, is now optional rather than the working
hypothesis for closing a still-open risk: a plain "Ask Gemini" step has
nothing left to lose live document access to, since `SourceText` is
already a plain string on the trigger row. Still worth trying if this
account's Studio offers it and quality improves, just not load-bearing
for correctness the way it looked in Round 17.

### The managed inference service archived (2026-11-17)

Clean-up C3, approved by the operator 2026-11-17. `inference-service/`
moved to `archive/inference-service/`: dormant since D16 (2026-11-01), its
Cloud Run deploy needs Google Cloud, off for the district, and
`INFERENCE_MODE` stays `STUDIO`. Its CI job and Dependabot entry are gone,
`tools/kos-personal/generate-flow-prompts.js` no longer writes its copy of
the VECTOR_CLASSIFY prompt, and gas-lint's GCP map no longer declares it.
No `.gs` file changed: the `MANAGED_SERVICE` switch is still there and now
has nothing to call.

### The RTP's harness notes, in its instructions (2026-11-15)

The "RTP harness notes" in `archive/2026-27-Q2/meta/PLAN_2026-11.md`, turned into changes to
`claude-project/` (approved by the operator 2026-11-15). The instructions
now say that directed writes (SMP-018) are `DECISION_REGISTER` and
`SMP_REGISTER` rows made with the Google Sheets connector, that the Drive
connector is read-only, and that a failed write is reported as its
connector and error; that an SMP number is read from the register doc
each time, never recalled (`[UNCONFIRMED — KOS_SMP_REGISTER]` when it
can't be opened); and that a claim about how code or a pipeline behaves
is `[UNCONFIRMED — repo]` unless a doc states it. New knowledge file
`claude-project/FLOWS_BRIEFING.md`: what each pipeline behind the RTP's
signals is for, hand-written from the code, with
`tests/kos-personal/flows-briefing.test.js` failing when a file or
function it names goes away. The operator re-pastes the instructions and
uploads the file.

### Web-app logs count toward moral debt (2026-11-08)

A session log pasted into the web app's Ingest tab (`submitSessionLog`)
was queued and drawn for the fidelity sample, but never reached
`recordMoralDebt_`, so its PROCEED answers went uncounted (SMP-019), and
it skipped the hardening audit. Both entry points now call one function
after the duplicate guard, `_afterSessionLogQueued_` (2): the hardening
audit, the moral debt counter and the fidelity draw. Logs already
submitted through the web app are not recounted.

### Decision echoes held back; Deploy_Trigger one row at a time (2026-11-08)

Plan items L2 and L8 (`archive/2026-27-Q2/meta/PLAN_2026-11.md`). A re-sent or back-filled
session used to record its deferred decisions again as new OPEN rows,
often reworded or with a trailing period. `_recordDeferredDecisions_` (22)
now holds back a decision that repeats a `DECISION_REGISTER` row of any
status (its Blocking cites that row's ID, or its normalized text is the
same, contains the other, or has word-set Dice ≥ 0.85 with the same
numbers) and writes it to `DECISION_ECHOES`; the primer and
`KOS_OPEN_DECISIONS` count those rows. And `onGovernanceEdit` (6) no
longer acts on the top row of a paste over several Deploy_Trigger boxes:
a multi-cell edit deploys nothing and unticks them, with a toast.

### Closeout fidelity, randomized (2026-11-07)

A session log is the RTP's own summary, and the raw copy ingestion keeps is
the same text, so nothing checked a log against what was actually said. The
operator decided two checks: Claude Code checks every closeout against its
own exchanges (CLAUDE.md), and Apps Script draws a random 10% of logs at
ingestion (`27_FidelitySample.gs`), after the RTP wrote them, and asks the
operator for those sessions' full chats, which Claude Code compares. Apps
Script keeps the audit (`FIDELITY_AUDIT`) and a daily primer line: drawn,
compared, waiting on whom, overdue, and the observed rate against the
configured one (`FIDELITY_SAMPLE_RATE`).

Found while building it, not changed: a log submitted through the web app
(`submitSessionLog`) never adds its PROCEED answers to the moral debt
counter; only folder-scanned logs do.

### Where the record holds named people: listPersonalItems (2026-11-02)

`listPersonalItems()` (25) lists every item the Vector Item Labeler marked
PERSONAL, with where it lives: `ACTION_REGISTER` or `DECISION_REGISTER` and
its row, or the lessons doc's session heading. It is the list the 10-19
decision ("existing student data in KOS to be scrubbed") needs, made by the
labeler rather than a name pattern (which matched 179 of 453 items). It
reads only; the operator decides what to remove.

### A named person never becomes a standard (2026-11-02)

The live record the Vector Item Labeler reads holds student names, one with
a note about a student's anxiety, and items about the operator's home and
family. Nothing said what the labeler should do with them, so a lesson
naming a student could have been labelled PRINCIPLE and copied into a
`VECTOR_*` doc that goes to Gemini with every curriculum draft. The
operator turned the flow off before it labelled anything.

- **PERSONAL**, a new kind and the labeler's first rule: an item that names
  a person, or is about private life, is PERSONAL even when it also states
  a principle. PERSONAL is never a standard.
- **A review list, not a filter.** A name pattern run over the live record
  matched 179 of 453 items, nearly all tools and protocols ("Apps Script",
  "Seven Bridges"), so it can't decide alone. `checkVectorDocs` lists the
  compiled items with a possible name, for the operator to read once; one
  that names a person gets Kind PERSONAL in `VECTOR_ITEM_LABELS` by hand.

### The Registrar's flows built and verified; a fixture the grounding check reads (2026-11-02)

The operator built both Registrar flows in Studio on 11-02 and ran the
fixture through them: answered at each stage, both returns `HARVESTED`,
the ledger row `COMPLETELY_ROUTED`, `checkRegistrarFlowBinding` ok. An
earlier fixture, planted on 11-01 before the flows existed, was released
four times and stopped at `CRITICAL_FAILURE`, so the stale reset and the
retry limit are verified too.

The run left one gap. Stage 1 answered with the schema's empty defaults,
nothing from the draft, and the fixture's draft was shorter than
`SR_GROUNDEDNESS_MIN_CHARS`, so the groundedness check was skipped and an
answer that never saw the draft could not be told from one that read it.
The fixture's draft (`RG_FIXTURE_DRAFT`) is longer now and carries what the
Stage 1 schema should pick up (a lesson code, the Workspace tools, three
timed parts), so the check runs on it: the 11-02 answer would bounce as
`NOT_GROUNDED`, and an answer that read the draft passes. A test holds both.

Found on the same run: Stage 2 said "no vector documents exist yet". The
four `VECTOR_*` docs in `05_Vector_Repository` exist, but they are the
templates setup made on 2026-05-18, never filled in, and nothing writes to
them since the classify flow replaced the inference path that did
(`_routeToVectorDocs` is only called from `_routeVectorWeightsInternal`).
Stage 2 scores every draft 0.0 until they say something.

**The fix, `25_VectorDocs.gs`, in two halves.** A first version gave each
session's items to every theme `VECTOR_MATRIX` scored the session for; run
against the live record it put a classroom layout under ARCHITECTURE and a
food-drive flyer under UI, listed open questions as decisions, and lost
whole sections to truncation. So:

- **KOS - Vector Item Labeler**, a third Studio flow, labels every recorded
  item (settled decisions with the operator's note, session decisions,
  lessons, open decisions) with one theme and one kind (PRINCIPLE,
  CONSTRAINT, OPEN_QUESTION, HOUSEKEEPING, STALE, OTHER), by item ID only:
  it writes no text. `runVectorItemLabeler` (hourly) batches unlabelled
  items, 40 to a row; the harvest accepts only IDs from the row's own batch
  with a known theme and kind; an item sent three times with no label is
  marked UNLABELED for the operator. A label row is never rewritten, so a
  hand correction in `VECTOR_ITEM_LABELS` stays.
- **The compiler** (no model call) lists in each theme doc, word for word
  with date and session, the items labelled to it as PRINCIPLE or
  CONSTRAINT, most authoritative first, then its open decisions marked as
  no standard. A session decision matching an open or dropped register row
  is set aside, one a settled decision covers is left to it, and the same
  text from several sessions is listed once. Every section heading carries
  its count, even when room runs out. Fixture sessions and empty pinned
  facts are left out (the latter reported). `VECTOR_GOVERNANCE` holds the
  approved SMPs. The operator's text above each doc's marker is never
  touched.
- **The primer** (24) gives each doc the room it needs, passing what a
  short doc doesn't use to the long ones, and cuts at a line. Its room went
  from 15,000 to 30,000 characters (still within the cell).
- **Stage 2's prompt** reads the docs by authority, scores only conflict
  with applicable items, names the item a score rests on, and says when no
  standard applied rather than reporting 0.0 as on-standard.

Against the live record (11-02): 240 items, labelled in 6 batches on the
first hourly run.

### The Registrar's two Studio flows, Apps Script half (D14, 2026-11-01)

The Registrar's triggers ran, but the two Studio flows they fed were never
built (dead-ends audit #2), so every drafted file failed three times. D14
(the operator, 2026-11-01): build them. `24_RegistrarFlows.gs` gives them
the shape `meta/FLOW_DOCTRINE.md` requires instead of the original design's
live Drive read and direct ledger writes: release writes a flat input row
with the draft's text (Stage 2's adds Stage 1's JSON and a `VECTOR_*`
digest); each flow adds a row to `REGISTRAR_RETURN`; the processor harvests
it by `Release_ID`, sets stale answers aside and checks Stage 1 is grounded
in the draft. A file that isn't a Google Doc fails at once. The two prompts
now describe this input and are generated into `16_FlowPrompts.gs`;
FlowBuildSpec lists every binding. The flows themselves are built in
Studio by hand after the push.

### Registrar alerts name no file (2026-10-31)

From KOS Audit Docket IV (#350; pushed 2026-11-01, v68): the Registrar's Chat
alerts (`11_Registrar_CogRelay.gs`, the kill-switch and CRITICAL_FAILURE
alerts) gave the session file's name, which can include a student's name,
though the triage itself is anonymized. They now give the Drive link, and
its log lines the row number. Git history was rewritten on 2026-10-31
(student records and phone numbers removed): cite PR numbers, not commit IDs.

## The run record, 2026-12-21

What each of kos-personal's 31 checks, reports and previews prints now also
goes to the month's "KOS run results" Doc in My Drive, the one CAS writes
to, for NotebookLM and Claude Code (`39_RunRecord.gs`; the recorder is
`shared/run-record`, copied in by `tools/flow-harness-sync/sync-run-record.js`).
Each public function is a one-line wrapper around its unchanged body
(`tools/run-record/wrap.js`). kos-personal logs through `console`, so the
recorder copies what `console.*` and `Logger.log` print while the run lasts.
With no roster to screen against, a line with a capitalized word the code
never uses (`39b_RunRecordWordsData.gs`, generated) is taken to name a person
and left out, counted; so is one with an email, a file ID or an ID number.
(The operator, 12-21: "Regex + capitalized-name guard".)

## Summaries that mention an access problem, 2026-12-23

The groundedness gate (12, and 24 through it) failed a summary for saying a
script "had no access to" a folder, or that something "was not provided". It
now fails only the model saying it couldn't read its own input. The patterns
are shared with cas-ccps; its HISTORY.md has the measurements.

## The district disclosure, corrected, 2026-12-24

`docs/RTP_DISCLOSURE.md` and the vocabulary said RTP sees CAS through one
counts-only summary. It is two name-free documents, and Claude Code also reads
the monthly run results Doc. The mail gap for staff mail about a student also
covers an address the Sentinel doesn't recognize as a family's.

## The console opens as its own page, 2026-12-27

`doGet()` (7) keeps Google's default framing setting, so the console opens as its own
page. `web-page-framing.test.js` holds this for every deployed file.

## "You do not have a price yet" is not an access problem, 2026-12-27

The shared patterns above took some ordinary sentences for the model saying it
couldn't read its input. They now leave out "you do not have" a price, a reason and
other things an assignment asks for. cas-ccps/HISTORY.md has the entry.

## A Studio time with quotes around it is read, 2026-12-27

`31_SheetTimestamp.gs`, synced from `shared/sheet-timestamp/`, now reads a time through the
quotes or invisible characters Studio can put around it. Whether this system's return tabs
have such rows isn't known. If they do, the harvest's seven-day clean-up will start clearing them.
