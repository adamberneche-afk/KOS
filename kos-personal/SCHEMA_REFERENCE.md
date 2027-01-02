# KOS v8.0 — Schema Reference

Reference for the sheets in BRAIN_TRUST_INDEX, all Drive document roles, all valid status values, and the PropertiesService key registry.

---

## BRAIN_TRUST_INDEX Sheets

### STAGING_PIPELINE

The central queue. Every session chunk passes through this sheet.

| Col | Name | Type | Description |
|---|---|---|---|
| A | Timestamp | DateTime | When the row was created by a sensor |
| B | Payload_UID | String | Unique identifier — `LOG-{8char_hash}` plus `_CHnn` (a Curator chunk) or `_VCnnofmm` (a classify part). Rows from before the epoch was dropped carry `LOG-{ms}-{8char_hash}` |
| C | Payload_Type | Enum | See Payload Types below |
| D | Doc_URL | String | Full Google Drive URL of the chunk document |
| E | File_ID | String | Google Drive file ID (used to open the document) |
| F | Status | Enum | Current pipeline status — see Status Lifecycle below |
| G | Retry_Count | Integer | Queue Processor retries: parse, audit and processing (resets on manual re-queue). Turnstile stale resets are counted in the `KOS_TURNSTILE_STALE_COUNTS` Script Property instead |

**Payload Types**

| Value | Description |
|---|---|
| `SESSION_LOG` | Session transcript submitted via web app or Sensor 1 folder-drop |
| `EXTERNAL_DATA` | Research or context submitted via web app Research tab |
| `COG_STIMULUS` | Council stimulus doc — **one shared document per council run**, not one per cog. Sequestration comes from each advisor reviewing in its own Studio run (BRIDGE_FIDELITY_001), not from a doc per cog. **No `.gs` writes a STAGING_PIPELINE row with this Payload_Type**: the Cog Review (`30_SmpReview.gs`) makes the Drive doc, and verdicts come back through `submitCogVerdict()`. The value is live in the Studio prompt contract (`CURATOR_PROMPT.md` §3.3) rather than in the intake pipeline |
| `EXTERNAL_TELEMETRY` | Data from Sensor 3 (onChange on BRAIN_TRUST_INDEX) |
| `VECTOR_CLASSIFY` | Sentence-level vector classification, one row per part of a session (at most 8,000 characters, `LOG-xxxxxxxx_VC01of03`); the parts are aggregated into one VECTOR_MATRIX row per session (`20_VectorClassifySessions.gs`) — see STUDIO_INTEGRATION_SPEC.md's "Inference Flow — Sentence Classification" |

**Status Lifecycle**

| Status | Set by | Meaning |
|---|---|---|
| `PENDING_FLOW` | Sensors 1, 2, 3 | Chunk created, waiting for Turnstile |
| `STUDIO_ACTIVE` | Turnstile | Released to Studio for inference |
| `STUDIO_TIMEOUT` | Turnstile | Reset for staleness more than CFG.TURNSTILE_STUCK_THRESHOLD times without ever reaching `FLOW_COMPLETE` — terminal, human review required. Covers two different underlying causes identically, since this check only measures elapsed time at `STUDIO_ACTIVE`: a Flow that never runs at all, and (since the groundedness gate below was added) a Flow that runs and returns every cycle but keeps failing that gate — see STUDIO_RETURN's `SUSPECT_FABRICATION` |
| `FLOW_COMPLETE` | `harvestStudioReturns()` (`12`) | Inference complete, ready for queue processor |
| `NEEDS_CURATOR` | Queue Processor | JSON parse failed, retry 1 or 2 |
| `FAILED_PARSE` | Queue Processor | Retry cap hit, manual intervention required |
| `PROCESSED` | Queue Processor | Successfully routed to all ledgers |
| `MISSING_FILE_ID` | Queue Processor | Row has no File_ID — terminal, non-retryable. Stays in STAGING_PIPELINE (archiving moves finished rows only) and is listed under the web app's Queue → Failed items |
| `PROCESSING_ERROR` | Queue Processor | Catch-all read/parse failure — retries like NEEDS_CURATOR, escalates to terminal after CFG.MAX_RETRIES |
| `INTAKE_PROCESSED` | Queue Processor (legacy) | Alias for PROCESSED, used in v5.4 migration |
| `INTAKE_ERROR` | Studio (error path) | Studio couldn't open or process the document |
| `PARTITIONED` | Legacy | v5.4 chunking status, not used in v8.0 |
| `CONSOLIDATED` | Legacy | v5.4 Phase 4 status, not used in v8.0 |
| `PHASE_2_ERROR` | Legacy | Pre-v8.0 catch-all processing error (`archived/legacy-pre-v8/`) — no current code writes this, but it's kept in `TERMINAL_FAILED_STATUSES` (`5_Error_And_Utilities.gs`) so an old row surviving from that era is still recognized as terminal rather than falling through as unrecognized (see `KNOWN_STAGING_STATUSES` / `_isKnownStagingStatus_()` below) |
| `DUPLICATE` | `applyDuplicateSessions()` (`21_VectorMatrixRepair.gs`) | A later copy of a session already in the pipeline under another UID. Terminal: nothing releases, requeues or classifies it again |
| `AUDIT_REJECTED` | Queue Processor | The Curator's own output carried a nested `auditor_sign_off` (see `CURATOR_PROMPT.md`) that didn't clear the Auditor's verification pass, and this row exhausted `CFG.MAX_RETRIES` retries — terminal, human review required. The rejected payload and trace log are archived to `AUDIT_LOG` before this status is set (the Drive doc body itself gets overwritten by Studio's next attempt, so this is the only durable record). Below `MAX_RETRIES`, a failed audit instead reverts the row to `PENDING_FLOW` with priority re-release — see `KOS_AUDIT_RETRY_PRIORITY` in `10_Turnstile.gs`. |

**Recognized vs. unrecognized statuses:** `5_Error_And_Utilities.gs`'s
`_isKnownStagingStatus_()` is the single source of truth for whether a
Status value is any of the 16 above — an exact match, or (for
`PROCESSING_ERROR`/`INTAKE_ERROR`, which can carry a `: <message>`
suffix) a prefix match. Anything else is genuinely unrecognized: found in
production as a row stuck at `AUDITING _LOG`, a status no code in this
repo, current or archived, ever writes. `10_Turnstile.gs` alerts once per
row via `_sendChatAlert()`, and `getQueueMetrics()`
count it as `unknown` rather than silently excluding it — see
`HISTORY.md` for the fix.

**Finished vs. failed.** The 7 terminal-failure statuses are
`TERMINAL_FAILED_STATUSES` (`FAILED_PARSE`, `PHASE_2_ERROR`,
`INTAKE_ERROR`, `MISSING_FILE_ID`, `PROCESSING_ERROR`, `STUDIO_TIMEOUT`,
`AUDIT_REJECTED`); the finished ones are `STAGING_SUCCEEDED_STATUSES`
(`PROCESSED`, `INTAKE_PROCESSED`, `PARTITIONED`, `CONSOLIDATED`). Only
finished rows and `DUPLICATE` rows (`STAGING_ARCHIVABLE_STATUSES`) are ever
moved to STAGING_ARCHIVE; failed rows stay, because
`requeueStagingRows()` (`19_StagingRequeue.gs`) reads STAGING_PIPELINE
only. The web app lists failed rows with `getFailedQueueRows()`, and offers
Retry (`previewRetryFailedRow()`, then `retryFailedRow()`, both through
`requeueStagingRows()`) for `STUDIO_TIMEOUT` and `AUDIT_REJECTED`.

---

### STUDIO_RETURN

Where a Studio Flow's last step writes back — added when the custom-step
write-back was ported into Apps Script (`12_StudioReturnHarvest.gs`; see
`STUDIO_INTEGRATION_SPEC.md`'s banner for why). One row per Flow return,
keyed by the same `Payload_UID` STAGING_PIPELINE queued it under. Not a
STAGING_PIPELINE column extension deliberately — see that file's header
for why a new tab was chosen over an 8th column.

| Col | Name | Type | Description |
|---|---|---|---|
| A | Returned_At | DateTime | When the Flow's "add row to sheet" step fired |
| B | Payload_UID | String | Must match the STAGING_PIPELINE row's Payload_UID exactly |
| C | Payload_Type | Enum | Must match what STAGING_PIPELINE queued for this UID — selects the output contract (Curator merge-and-reserialize vs. Classification write-verbatim), not just a label |
| D | Primary_JSON | String | The Curator or Classification step's raw model output |
| E | Auditor_JSON | String | The optional Auditor pass's raw output, Curator flow only — blank otherwise |
| F | Harvest_Status | Enum | Empty until the harvest processes this row — see below |
| G | Attempts | Integer | Harvest attempts on this return row |
| H | Error | String | Harvest's own diagnostic, if any |

Columns A-E are the Flow's to write; F-H belong to the harvest — a Flow
writing into F-H is a mis-binding, exactly what `checkStudioFlowBinding()`
looks for.

**Harvest_Status values**

| Value | Meaning |
|---|---|
| *(empty)* | Not yet processed, or a recoverable failure below `SR_MAX_ATTEMPTS` — retried on the next harvest pass |
| `HARVESTED` | Applied: doc overwritten, STAGING_PIPELINE row set `FLOW_COMPLETE`. Pruned after `SR_PRUNE_AFTER_DAYS` |
| `FAILED` | Gave up after `SR_MAX_ATTEMPTS` (malformed JSON, usually) — the RETURN row only; STAGING_PIPELINE is deliberately left alone for the staleness guard. Never pruned |
| `NEEDS_ATTENTION` | The doc was already overwritten but the STAGING_PIPELINE mark failed — the one state that can't be blindly retried, since the original source text is gone. Never pruned |
| `SUSPECT_FABRICATION` | The groundedness gate (`_srCheckGroundedness_`) found no overlap between the model's own output and its source document's distinguishing vocabulary — the exact shape of the HISTORY.md Round 17 incident (Gemini proceeding without reading the document). The doc is left untouched and STAGING_PIPELINE stays `STUDIO_ACTIVE`, so this composes with the existing staleness/timeout mechanism above rather than needing one of its own: a Flow that keeps failing this gate every cycle still escalates to `STUDIO_TIMEOUT` after `CFG.TURNSTILE_STUCK_THRESHOLD` resets, identically to a Flow that never runs at all. Unlike `FAILED`/`NEEDS_ATTENTION`, this one is pruned — but only once its STAGING_PIPELINE row is no longer `STUDIO_ACTIVE` (a later attempt reached `FLOW_COMPLETE`, or it escalated to the already-alerted `STUDIO_TIMEOUT`) or the staging row is gone entirely — see `_srPruneResolvedSuspectFabrication_`. A row still `STUDIO_ACTIVE` keeps its flagged history, since that may be the only evidence of why the payload keeps failing. Only engages for `SR_CURATOR_TYPES` above `SR_GROUNDEDNESS_MIN_CHARS` (500 chars), so it never fires on a fixture/canary doc |

---

### CuratorInput / VectorClassifyInput

Materialized inputs for the two Studio flows — added by
`13_StudioInputBuilder.gs` to close the live in-Studio Docs-read both
flows used to have (the exact surface the HISTORY.md Round 17 incident
hit: Gemini proceeding without reading the document because that live
read silently failed, and returning well-formed output anyway). Same
shape for both tabs; `CuratorInput` carries `SR_CURATOR_TYPES`
(`SESSION_LOG`/`EXTERNAL_DATA`/`COG_STIMULUS`/`COG_EXHAUST`),
`VectorClassifyInput` carries `VECTOR_CLASSIFY` only — two tabs rather
than one shared tab so each Flow's own trigger stays a single condition
(`Status = READY`) instead of the compound `AND` shape
`meta/FLOW_DOCTRINE.md` rule 14 warns against.

| Col | Name | Type | Description |
|---|---|---|---|
| A | Timestamp | DateTime | When this row was materialized |
| B | Payload_UID | String | Matches the STAGING_PIPELINE row's Payload_UID exactly |
| C | Payload_Type | Enum | One of the types this tab carries (see above) |
| D | File_ID | String | Traceability only — the harvest re-derives its own from STAGING_PIPELINE, never from here |
| E | SourceText | String | The materialized document text — what Studio used to read live via its own "Get document" step. Studio's Gemini step binds `@trigger.SourceText` directly |
| F | Status | Enum | Always `READY` — this file never advances it. The Flow's own last step (native "add row to sheet" into `STUDIO_RETURN`, unchanged) is what signals an answer |

**Never widened, never advanced past READY.** `buildStudioInputRows()` only
ever appends; nothing in this system sets any other Status value here, and
a row is never re-read once written except by `_ciKnownUids_` (dedup) and
`checkStudioInputBuilder()` (reporting). `12_StudioReturnHarvest.gs`'s
harvest does not read these tabs at all — it looks up `File_ID` from
STAGING_PIPELINE directly, the same as before this file existed.

**Diagnosing "nothing happened" now has a fifth cause.**
`checkStudioFlowLiveness()` (`12_StudioReturnHarvest.gs`) already
separates "never built," "trigger matches nothing," "wrong columns," and
"the model call errored." None of those four can see a STUDIO_ACTIVE row
that is perfectly healthy in every way except that `buildStudioInputRows()`
never ran or keeps failing to open its doc — a Flow with a flawless
trigger and binding still sees nothing, because there is nothing in
either tab for it to match. `checkStudioInputBuilder()` is the check for
that fifth cause specifically.

---

### SESSION_LOG

One row per processed session.

| Col | Name | Type | Description |
|---|---|---|---|
| A | Session_UID | String | Payload_UID of the processed session |
| B | Timestamp | DateTime | When the session was processed |
| C | Session_Type | String | From inference: WORKING, PLANNING, REVIEW, DEBRIEF |
| D | Cold_Start | Boolean | Whether this was a cold-start session (no prior context) |
| E | RTP_Version | String | System version at time of processing |
| F | Session_Summary | String | 2-3 sentence summary from inference |
| G | Harness | String | Intake rows: which harness wrote the log (`Claude Project`, `Gemini skills`, another LLM's name, or `unknown`), from its `Harness:` or older `Source:` line (`37_SessionHarness.gs`); added to an older sheet's header on the next intake |

Two kinds of row share this sheet. A processed chunk writes one row per
Curator chunk (`LOG-xxxxxxxx_CH01`, `_CH02`, ...). Intake writes one
traceability row per log: `Session_UID` is the log ID, `Session_Type` is
`SENSOR_INTAKE`, and `Session_Summary` is `N chunk(s) created (TYPE)`.
Intake rows written before 2026-09-29 have the payload type in
`Session_Type` and `SENSOR_INTAKE` in `Cold_Start`.

---

### MATRIX_LEDGER and DYNAMIC_STATE_MATRIX (retired)

No code writes or reads either tab: theme scores come only from
VECTOR_CLASSIFY, into `VECTOR_MATRIX` below. Setup no longer creates them;
a copy in an existing BRAIN_TRUST_INDEX is history you can keep or delete.

---

### VECTOR_MATRIX

Wide-format living vector state. One row per session, one column per known vector.

| Col | Name | Type | Description |
|---|---|---|---|
| A | Session_UID | String | Payload_UID |
| B | Timestamp | DateTime | Processing timestamp |
| C–I | [Known vectors] | Float | This session's own score per domain, 0 if it didn't score it. The 0.92 decay is applied when the matrix is read (`_vmDecayedState_()`), never stored — 7 columns today (`CFG.KNOWN_VECTORS`: ARCHITECTURE, UI, SECURITY, PEDAGOGY, GAS_DEVELOPMENT, RELATIONAL, DOMAIN_COMPLIANCE); columns expand further on future promotion |
| Second-to-last | INCUBATOR_SIGNALS | String | Comma-separated emerging themes observed this session |
| Last | CHECKSUM | String | MD5 (default; `CFG.MATRIX_ROW_CHECKSUM_ALGO`) of the session UID + every theme score — corruption detection only, not a security control (Law 5, Matrix Row Integrity) |

---

### INCUBATOR

Tracks themes that appear consistently but haven't been promoted to known vectors. Cumulative-score + half-life-decay lifecycle (CE-SMP Vector Weight Calculation Engine v1.0) — replaces the earlier rolling-average design.

| Col | Name | Type | Description |
|---|---|---|---|
| A | Theme | String | Emerging theme name |
| B | First_Detected | DateTime | First session where this theme appeared |
| C | Last_Touched | DateTime | Most recent session that scored this theme |
| D | Session_Count | Integer | Number of sessions this theme has appeared in |
| E | Cumulative_Score | Float | Running score, decayed by half every `CFG.INCUBATOR_HALF_LIFE_DAYS` if untouched; promotes at `CFG.INCUBATOR_PROMOTION_THRESHOLD` |
| F | Raw_Score_Log | String | JSON array of `{session_id, raw_score}` — migrated verbatim into VECTOR_MATRIX on promotion, never re-normalized |
| G | Status | String | INCUBATING, PROMOTED (crossed `CFG.INCUBATOR_PROMOTION_THRESHOLD` on its own), PROMOTED_MANUAL (pinned to Core by explicit operator/Council decision via `pinThemeToCore()` — bypasses the threshold; see `4_Vector_Router.gs`), DECAYED (below `CFG.INCUBATOR_DECAY_FLOOR` — kept for audit, not deleted) |
| H | Core_Fact | String | Roadmap 2.3. Only populated for PROMOTED_MANUAL rows — the actual asserted fact/boundary behind the pin (e.g. "Operator will not schedule client calls after 6pm"), not just the theme label. Read by `getManuallyPinnedCoreFacts()` and surfaced into `buildSessionContext()`'s session-start block for the ALIGNMENT persona's value-consistency-drift threshold. Blank for every other status. |

---

### REGISTRAR_LEDGER

Curriculum-drafts auditing pipeline ledger (`11_Registrar_CogRelay.gs`) — a second, independent pipeline from the session-log flow above. Created lazily on first use, not part of `deployFullSystem()`'s initial sheet provisioning.

| Col | Name | Type | Description |
|---|---|---|---|
| A | File_ID | String | Google Drive file ID of the curriculum draft |
| B | File_Name | String | Original filename |
| C | Current_State | String | State-machine status (e.g. AWAITING_COG1, AWAITING_COG2, AWAITING_CARBON, CRITICAL_FAILURE) |
| D | Cog_1_JSON_Output | String | Stage 1 "Auditor" Master Schema extraction |
| E | Cog_2_JSON_Output | String | Stage 2 "Curator" verification + dissonance score |
| F | Final_Human_Translation | String | The Markdown briefing for the routed draft (its persona blocks go to `CALIBRATION_SILO`) |
| G | Attempt_Tracker | Integer | Consecutive bounce-back count — 3 hits `CRITICAL_FAILURE` (`CFG.REGISTRAR_RETRY_LIMIT`) |
| H | Error_Log | String | Bounce-back / validation error detail |
| I | Timestamp_Intake | DateTime | When `runRegistrarIntake` picked up the file |
| J | Timestamp_Finalized | DateTime | When the file was routed or terminally failed |

Column order matches `CFG.REGISTRAR_COLS` exactly.

### CALIBRATION_SILO

The Calibration Silo (`11_Registrar_CogRelay.gs`): when a draft is routed, one row per Council persona block of its Stage 1 output (ARCHITECT, MUSE, DEVELOPER, ALIGNER, RTP). Headers are `CFG.CALIBRATION_SILO_HEADERS`; created on first use. Nothing in code reads it: it is the record, in one place, that the `04.x` folders used to hold as a JSON doc per draft. Fixture rows (`FIXTURE-RG-`) are never routed, so never land here.

| Col | Name | Type | Description |
|---|---|---|---|
| A | Deposited_At | String | When the draft was routed |
| B | Doc_UID | String | Stage 1's `doc_uid`, or the draft's File_ID |
| C | File_Name | String | The draft's file name |
| D | Persona | String | ARCHITECT, MUSE, DEVELOPER, ALIGNER or RTP |
| E | Block_JSON | String | That persona's block, as JSON (cut at 45,000 characters with a marker) |

---

### ACTION_REGISTER

All action items extracted from sessions. **Audit log (D16, 2026-11-01):** its `DECISION` rows are read by the Vector Item Labeler (`25_VectorDocs.gs`); the rest is history for you to read.

| Col | Name | Type | Description |
|---|---|---|---|
| A | Session_UID | String | Source session |
| B | Timestamp | DateTime | When the action was filed |
| C | Type | String | TASK, DECISION, COMMUNICATION, REVIEW |
| D | Item | String | Description of the action |
| E | Owner | String | Assigned owner (name or role) |
| F | Protected_Time_Risk | String | YES or NO — whether this competes with protected time |
| G | Status | String | OPEN, IN_PROGRESS, COMPLETE, DEFERRED |

---

### COG_REGISTRY

Verdicts from all council sessions and individual cog responses.

| Col | Name | Type | Description |
|---|---|---|---|
| A | Session_UID | String | Source session or council ID |
| B | Timestamp | DateTime | When the verdict was filed |
| C | Cog | String | Persona name (e.g. PERSONA_ARCHITECT) |
| D | Final_Status | String | APPROVED, FLAG, VETO |
| E | Summary | String | One-sentence verdict from the cog |

---

### Blackboard

Governance mutations waiting for or having received operator approval. Also
doubles as a general append-only audit log for filed decisions that aren't
document mutations at all — e.g. `3_Queue_Processor.gs`'s SMP-proposal rows
and `4_Vector_Router.gs`'s `pinThemeToCore()` audit rows both write here with
`Deploy_Trigger` left `FALSE` and `Status` already resolved, using
`Find_String`/`Replace_Payload` as an informational `[title]`/summary pair
rather than literal find-replace text — so `onGovernanceEdit` (which only
acts on an explicit `Deploy_Trigger` edit) never mistakes them for a pending
mutation.

| Col | Name | Type | Description |
|---|---|---|---|
| A | Target_Doc_ID | String | Drive file ID of the document to be mutated |
| B | CE_Tag | String | CE-code identifier for the mutation |
| C | Doc_Title | String | Human-readable document title |
| D | Version | String | Version string for the mutation |
| E | Find_String | String | Exact text to find in the target document |
| F | Replace_Payload | String | Replacement text |
| G | Alt_Doc_ID | String | Optional second document to apply the same mutation |
| H | Notes | String | Context about why this mutation is proposed |
| I | Filed_By | String | Who filed the mutation (persona or operator) |
| J | Filed_Date | DateTime | When it was filed |
| K | Status | String | STAGED_FOR_REVIEW, APPROVED (set by the operator), DEPLOYED, FAILED |
| L | Deploy_Trigger | Boolean | Set to TRUE to execute the mutation (triggers onGovernanceEdit) |

**Deploy_Trigger behavior:** Setting column L to TRUE while the spreadsheet is open triggers the `onGovernanceEdit` installable trigger. It acts only on a row whose Status is `APPROVED` (decision #12, 2026-10-19); any other row, a `DEPLOYED` or `FAILED` one included, is refused with a toast and its checkbox reset. To deploy, set Status to `APPROVED`, then tick the box; to retry a failed row, set it to `APPROVED` again. KOS reads the row, runs `applyMutation()` on the target document, and sets Status to DEPLOYED. The checkbox resets to FALSE whether the mutation succeeds or fails.

---

### EXECUTION_LEDGER

Audit log of all files processed by the Semantic Sweeper. **Audit log (D16, 2026-11-01):** written, never read by code; kept as history for you to read.

| Col | Name | Type | Description |
|---|---|---|---|
| A | UID | String | Stamped UID added to the filename |
| B | TIMESTAMP | DateTime | When the file was routed |
| C | SEMANTIC_TAG | String | CE tag that matched (e.g. CE-CODE) |
| D | FILE_URL | String | Google Drive URL of the routed file |
| E | STATUS | String | ROUTED |
| F | ATTEMPT_TRACKER | String | Reserved by the header row |

---

### ONBOARDING_TRACKER

Day-by-day log of onboarding milestones. **Audit log (D16, 2026-11-01):** written, never read by code; kept as history for you to read.

| Col | Name | Type | Description |
|---|---|---|---|
| A | Day | Integer | Onboarding day number (1–21) |
| B | Date | DateTime | Calendar date |
| C | Event | String | Event type (e.g. SESSION_COMPLETE, WEB_ONBOARDING_COMPLETE) |
| D | Note | String | Optional context |
| E | Vision_90_Day | String | Operator's 90-day vision at time of logging |

---

### EXTERNAL_TELEMETRY

Data submitted via Sensor 3 (onChange on BRAIN_TRUST_INDEX).

| Col | Name | Type | Description |
|---|---|---|---|
| A | Timestamp | DateTime | When the data arrived |
| B | Title | String | Source title or description |
| C | Content | String | Raw content (first 10,000 chars) |
| D | Status | String | QUEUED, PROCESSED |
| E | Payload_UID | String | UID of the corresponding STAGING_PIPELINE row |

---

### ERROR_LOG

All errors reported by `_reportError()`.

| Col | Name | Type | Description |
|---|---|---|---|
| A | Timestamp | DateTime | When the error occurred |
| B | Context | String | Function name or operation that failed |
| C | Message | String | Error message |
| D | Stack | String | First 800 chars of the stack trace |
| E | Reported_At | DateTime | When the daily digest included this error (blank = unreported) |

---

### AUDIT_LOG

Every Curator output rejected by the Auditor accountability check (`_archiveAuditFailure_()`, `5_Error_And_Utilities.gs`) — the only durable record of a rejection, since the Drive doc body itself gets overwritten the moment Studio reruns that row.

| Col | Name | Type | Description |
|---|---|---|---|
| A | Timestamp | DateTime | When this rejection was recorded |
| B | Payload_UID | String | STAGING_PIPELINE row's Payload_UID |
| C | Staging_Row | Integer | STAGING_PIPELINE row number at time of rejection, for cross-reference |
| D | Retry_Count | Integer | This row's Retry_Count after this rejection |
| E | Audit_Status | String | The `auditor_sign_off.status` value that failed (e.g. anything not `PASSED`) |
| F | Unverified_Claims_Count | Integer | `auditor_sign_off.unverified_claims_count` at time of rejection |
| G | Trace_Log | JSON string | `auditor_sign_off.trace_log` — the claim-by-claim verification detail |
| H | Rejected_Payload | JSON string | The full Curator output that was rejected |

---

### STAGING_ARCHIVE

Finished STAGING_PIPELINE rows moved by `archiveStagingPipeline()` (the web app button) and by `archiveFinishedStagingRows()` (nightly at 02:00). Both move finished and `DUPLICATE` rows only; failed rows stay in STAGING_PIPELINE so they can be retried. Rows archived by the button before 2026-10-22 may include failed rows.

| Col | Name | Type | Description |
|---|---|---|---|
| A | Archived_At | DateTime | When the row was archived |
| B–H | [All STAGING_PIPELINE columns] | — | Exact copy of the original row |

Two readers besides the duplicate guards: the VECTOR_MATRIX rederive takes
PROCESSED classify parts from here as well as from STAGING_PIPELINE, and
`applyUnrebuildableReset()` moves a session's old classify part rows here
with the status `SUPERSEDED` (archive-only; the re-queued parts reuse their
UIDs, so nothing reads a `SUPERSEDED` row again).

### VectorClassifyParts

Finished classify parts held until the session's last part lands
(`20_VectorClassifySessions.gs`), then aggregated into one VECTOR_MATRIX
row and removed. `applyUnrebuildableReset()` clears a session's rows.

| Col | Name | Type | Description |
|---|---|---|---|
| A | Stored_At | DateTime | When the part was stored |
| B | Session_UID | String | `LOG-xxxxxxxx` |
| C | Part_UID | String | `LOG-xxxxxxxx_VC01of03` |
| D | Part | Integer | Part number |
| E | Of | Integer | Parts in the session |
| F | Exchanges_JSON | String | The part's classified exchange array |

### VectorItemInput / VECTOR_ITEM_RETURN / VECTOR_ITEM_LABELS

The Vector Item Labeler flow (`25_VectorDocs.gs`, 2026-11-02).
`VectorItemInput` (`Timestamp`, `Batch_ID`, `Item_Count`, `SourceText`,
`Status` = READY) holds up to 40 recorded items per row as
`[ITEM_ID] (SOURCE, date) text`; the flow adds `Returned_At`, `Batch_ID`,
`Output_JSON` to `VECTOR_ITEM_RETURN`, and the harvest fills
`Harvest_Status`, `Error`.

| Col | Header (`VECTOR_ITEM_LABELS`) | Notes |
|---|---|---|
| A | Item_ID | `SOURCE:` + 16 hex (MD5 of source, session and text); stable |
| B | Source | SETTLED, DECIDED, LESSON or OPEN |
| C | Session | The session stem (`LOG-…`) |
| D | Theme | A known vector theme, or NONE. The operator may edit it |
| E | Kind | PERSONAL (names a person or is private; never a standard), PRINCIPLE, CONSTRAINT, OPEN_QUESTION, HOUSEKEEPING, STALE, OTHER, or UNLABELED (given up after three batches). The operator may edit it |
| F | Labeled_At | When the harvest wrote it |
| G | Batch_ID | The batch it came from (empty for UNLABELED) |
| H | Text | The item, for reading; the compiler copies from the source, not from here |

A label row is never rewritten by the code. The `VECTOR_*` docs list the
items labelled PRINCIPLE or CONSTRAINT.

### FIDELITY_AUDIT

The randomized closeout-fidelity check (`27_FidelitySample.gs`, 2026-11-07).
One row per session log drawn at ingestion (rate `FIDELITY_SAMPLE_RATE`,
default 0.10): `Session_UID`, `Log_Title`, `Log_Date`, `Selected_At`,
`Status`, `Transcript_Name`, `Received_At`, `Compared_At`, `Result`,
`Chat_Chars` (how much chat came before the log) and `Log_Exchanges` (how
many exchanges the log claims).

- **Pasted with its chat:** the row starts RECEIVED, and `Transcript_Name` is
  the raw copy, `[RAW]_<Session_UID>`.
- **Pasted alone:** it starts REQUESTED and names a Doc to make,
  `TRANSCRIPT — <Session_UID>`. It turns RECEIVED when that Doc is in
  `03.6_SESSION_TRANSCRIPTS`.
- **Compared:** Claude Code writes only `Compared_At`, `Result` and `Status`
  (COMPARED). `Result` is `MATCHES` or `DIFFERS: <n>`, with `PARTIAL: <k> of
  <n> exchanges covered` first when some of the chat is missing.

### DECISION_REGISTER

Deferred decisions, one row each (`22_BriefingDocs.gs`). The intake records
each `dynamic_state.deferred_decisions` entry as OPEN; `KOS_OPEN_DECISIONS`
lists the OPEN rows.

| Col | Name | Type | Description |
|---|---|---|---|
| A | Decision_ID | String | `<payload uid>#<position>` |
| B | Session_UID | String | The session that deferred it |
| C | Recorded_At | DateTime | When the intake recorded it |
| D | Owner | String | From the Curator output |
| E | Decision | String | The decision text |
| F | Blocking | String | From the Curator output; `unknown` when it gave none |
| G | Status | Enum | `OPEN`, `RESOLVED` or `DROPPED`. The operator closes a row by editing it or with `resolveDecision(id, note, status)` |
| H | Resolved_At | DateTime | Set when the row is closed |
| I | Resolution_Note | String | Why |

`previewDecisionRegisterBackfill()` / `applyDecisionRegisterBackfill()`
read in the decisions already in CURRENT_STATE, once.

### DECISION_ECHOES

Deferred decisions the intake held back as repeats of a `DECISION_REGISTER`
row of any status (plan item L2; the rule is `_decisionEcho_` in
`22_BriefingDocs.gs`). Created on first use. The primer and
`KOS_OPEN_DECISIONS` count its rows; the operator copies one into the
register by hand if it was not a repeat.

| Col | Name | Type | Description |
|---|---|---|---|
| A | Held_At | DateTime | When the intake held it back |
| B | Session_UID | String | The payload uid it came in |
| C | Would_Be_ID | String | The Decision_ID it would have had |
| D | Matched_ID | String | The register row it repeats |
| E | Reason | Enum | `blocking` (its Blocking cites Matched_ID), `text: exact`, `text: contains` or `text: close` |
| F | Similarity | Number | Word-set Dice similarity, 0–1 (1 for exact) |
| G | Owner | String | From the Curator output |
| H | Decision | String | The decision text |
| I | Blocking | String | From the Curator output |

### SMP_REGISTER

The one list of System Modification Proposals (`meta/SMP_PROCESS.md`). The
operator writes it; `22_BriefingDocs.gs` renders `KOS_SMP_REGISTER` from
it, and `nextSmpId()` prints the next free number. Headers come from
`CFG.SMP_REGISTER_HEADERS`.

| Col | Name | Type | Description |
|---|---|---|---|
| A | SMP_ID | String | `SMP-NNN`, assigned here and nowhere else |
| B | Title | String | |
| C | Status | Enum | `APPROVED` is in force; `PENDING` and `NEEDS_REVIEW` are pending; anything else is listed as retired |
| D | Rule | String | |
| E | Filed_At | DateTime | |
| F | Decided_At | DateTime | |
| G | Doc_URL | String | The proposal doc in `01.3_SMP_PROPOSALS` |
| H | Former_IDs | String | Numbers it carried before |
| I | Notes | String | |

### HOW_I_WORK

What the RTP has noticed about how the operator works (`40_HowIWork.gs`;
`meta/design/RTP_WORKING_PROFILE_DESIGN.md`). Made by `turnOnHowIWork()`;
while that is off there is no tab. Ingestion adds rows; only the operator
confirms one.

| Col | Name | Type | Description |
|---|---|---|---|
| A | Finding | String | The finding, as text; blank on a `LEFT_OUT` row |
| B | Evidence | String | The sessions and dates the RTP gave |
| C | Status | Enum | `PROPOSED` when it arrives. The operator picks `CONFIRMED` or `DECLINED`, and at a review `REAFFIRMED` (the morning run dates it and turns it back to `CONFIRMED`) or `RETIRED`. `LEFT_OUT`: the line may have named a person, or gave no evidence |
| D | Proposed_At | Date | The day the log was ingested |
| E | Confirmed_At | Date | Filled in the first morning after it is confirmed |
| F | Reaffirmed_At | Date | The last review that kept it |
| G | Notes | String | The log it came from; why a row was left out or retired |

### ERROR_LOG_ARCHIVE

ERROR_LOG rows older than `CFG.ERROR_LOG_RETENTION_DAYS` (30) that the
daily digest has already reported, moved aside by `archiveErrorLog()`
(run from `sendDailyErrorReport()`), never deleted. Columns:
`Archived_At`, then the five ERROR_LOG columns.

### FlowBuildSpec, FlowPrompts, Preflight

Tabs written by the build and check tools, each rewritten whole on every
run; never edit them by hand.

| Tab | Written by | Columns |
|---|---|---|
| `FlowBuildSpec` | `syncStudioFlowBuildSpec()` (`14_StudioFlowBuildSpec.gs`) | `flow`, `surface`, `tab`, `column`, `header`, `who_writes_it`, `notes` — what to build each Studio Flow from |
| `FlowPrompts` | `syncFlowPrompts()` (`16_FlowPrompts.gs`) | `PromptName`, `PromptText`, `SourceFile`, `Notes` — one row per prompt in `FP_PROMPTS`: the Curator, its auditor, VECTOR_CLASSIFY, the Registrar's two stages, the Vector Item Labeler and the Cog Review, read by the Flows' Ask Gemini steps |
| `Preflight` | `runKosPersonalPreflight()` (`15_Preflight.gs`) | `Check`, `Status` (OK or FAIL), `Detail` |

### Inference_Buffer

**Not created since 2026-11-01** (dead-ends audit): `deployFullSystem()`
used to provision it (`CFG.INFERENCE_BUFFER_SHEET`), and nothing ever read
or wrote its rows. An older deployment still has the tab; it can be
deleted. Documented because a reader who finds it would otherwise assume
something current made it.

| Col | Name | Type | Description |
|---|---|---|---|
| A | Timestamp | DateTime | When the buffered inference row was written |
| B | Session_ID | String | Owning session UID |
| C | Chunk_ID | String | Chunk identifier within the session |
| D | Inference_Payload | String | Serialized inference payload |
| E | Status | String | Row processing status |

---

## Drive Folder Structure

As `_buildFolderTree()` (`1_Config_And_Deploy.gs`) creates it:

```
Active_Brain_Trust_System           ← root (CFG.SYSTEM_NAME)
├── 01_Canonical_Foundation
│   ├── 01.1_SCRIPTS
│   ├── 01.2_SOP_AND_FLOWS
│   └── 01.3_SMP_PROPOSALS
├── 02_Council_Alignments           ← copies of the 6 CFG.PERSONAS docs (PERSONA_*_V5…)
├── 03_Dynamic_State
│   ├── 03.1_CURRENT_STATE          ← CURRENT_STATE doc, daily primers, KOS_* briefing docs
│   ├── 03.2_PIVOTS_AND_LESSONS     ← PIVOTS_AND_LESSONS doc
│   ├── 03.3_PROCESSED_EXHAUST      ← Processed session docs
│   ├── 03.4_RAW_EXHAUST            ← Intake chunk docs, Seven Bridges stimulus docs
│   ├── 03.5_INBOUND_SESSIONS       ← Sensor 1 folder-drop target
│   └── 03.6_SESSION_TRANSCRIPTS    ← Chats asked for by the fidelity check
├── 04_Council_Logs
│   ├── 04.1_ARCHITECT_SILO
│   ├── 04.2_AUDITOR_SILO
│   ├── 04.3_MUSE_SILO
│   ├── 04.4_DEVELOPER_SILO
│   ├── 04.5_ALIGNER_SILO           ← the ALIGNMENT cog (older folder name)
│   ├── 04.6_CURATOR_SILO
│   ├── 04.7_RTP_SILO
│   └── 04.8_COG_GRAVEYARD
├── 05_Vector_Repository           ← VECTOR_<THEME> + VECTOR_GOVERNANCE, compiled from labelled items (25_VectorDocs.gs)
├── 06_CLASSROOM_ASSETS             ← Registrar's default routing target
│   ├── 06.1_LESSON_PLANS
│   ├── 06.2_STUDENT_FACING
│   ├── 06.3_ASSESSMENTS
│   └── 06.4_COMMUNICATIONS
├── 07_Memory_Vault
├── 08_Project_Autopsies
├── CCPS_MASTER_TEMPLATES
│   └── 01_Pending_Tagging
└── 09_Unclassified_Curriculum_Drafts   ← Registrar [UNC] (CFG.REGISTRAR_UNC_FOLDER)
    └── 09.1_HOLD_FOR_REVIEW            ← Registrar [HLD] (CFG.REGISTRAR_HLD_FOLDER)
```

---

## Key Drive Documents

| Document name | Location | Purpose |
|---|---|---|
| `BRAIN_TRUST_INDEX` | Root folder | Central spreadsheet — all sheets live here |
| `CORE_THESIS` | 01_Canonical_Foundation | Sealed operator philosophy — seeded by onboarding |
| `CURRENT_STATE` | 03.1_Current_State | Rolling state document — next steps and deferred decisions |
| `PIVOTS_AND_LESSONS` | 03.2_Pivots_And_Lessons | Rolling lessons log — updated each session |
| `DAILY_PRIMER_YYYY-MM-DD` | 03.1_Current_State | Daily session starter (generated 06:00 each morning) — one new file per day, kept forever as an audit trail |
| `KOS_LATEST_PRIMER` | 03.1_Current_State | The same content as the dated primer above, but as one fixed-name doc overwritten in place every run instead of a new file each day — the integration point for anything external that watches a single Drive file for edits rather than a folder for new files (the Claude Project opens it by link; earlier, the RTP notebook used it as a source). Its doc ID is tracked in `CFG.PROP.LATEST_PRIMER_DOC_ID` so it's found by ID, not by name search, after the first run. Opens with a `Generated at:` stamp and a Data Quality block (OK or FLAGGED, and why). |
| `KOS_OPEN_DECISIONS` | 03.1_Current_State | Every OPEN row of `DECISION_REGISTER` (`CFG.PROP.OPEN_DECISIONS_DOC_ID`). Like the two below it (`22_BriefingDocs.gs`), overwritten in place under one doc ID, with a `Generated at:` stamp under the title; written after the primer each morning and on demand by `generateBriefingDocs()` |
| `KOS_CORE_FACTS` | 03.1_Current_State | The operator-pinned Core facts ALIGNMENT Threshold D reads, plus the relational targets (`CFG.PROP.CORE_FACTS_DOC_ID`) |
| `KOS_SMP_REGISTER` | 03.1_Current_State | Every SMP in `SMP_REGISTER`: in force, pending, then retired (`CFG.PROP.SMP_REGISTER_DOC_ID`). The Claude Project reads it by link |
| `KOS_HOW_I_WORK` | 03.1_Current_State | The findings the operator confirmed in `HOW_I_WORK` (`CFG.PROP.HOW_I_WORK_DOC_ID`). Not made while `40_HowIWork.gs` is switched off |
| `PERSONA_[NAME]_V5…` | 02_Council_Alignments | AI persona calibration docs — `_copyPersonas()` copies the highest-version Drive doc for each `CFG.PERSONAS` entry (6) |

---

## PropertiesService Key Registry

All keys stored via `PropertiesService.getScriptProperties()`.

### Asset ID Pointers (routing cache)

| Key | Description |
|---|---|
| `INDEX_ID` | BRAIN_TRUST_INDEX spreadsheet ID |
| `ID_ROOT_SYSTEM_FOLDER` | Root `Active_Brain_Trust_System` folder ID (the system-folder ownership check, `_isWithinSystemFolderTree_()`) |
| `ID_CURRENT_STATE` | CURRENT_STATE Google Doc ID |
| `ID_PIVOTS_AND_LESSONS` | PIVOTS_AND_LESSONS Google Doc ID |
| `ID_CORE_THESIS` | CORE_THESIS Google Doc ID |
| `ID_00_RAW_EXHAUST` | 03.4_RAW_EXHAUST folder ID |
| `ID_01_1_SCRIPTS` | 01.1_SCRIPTS folder ID |
| `ID_01_2_SOP_AND_FLOWS` | 01.2_SOP_AND_FLOWS folder ID |
| `ID_01_3_SMP_PROPOSALS` | 01.3_SMP_PROPOSALS folder ID |
| `ID_02_COUNCIL_ALIGNMENTS` | 02_Council_Alignments folder ID |
| `ID_03_DYNAMIC_STATE` | 03_Dynamic_State folder ID |
| `ID_03_1_CURRENT_STATE` | 03.1_CURRENT_STATE folder ID |
| `ID_03_2_PIVOTS` | 03.2_PIVOTS_AND_LESSONS folder ID |
| `ID_03_3_PROCESSED` | 03.3_PROCESSED_EXHAUST folder ID |
| `ID_03_5_INBOUND_SESSIONS` | 03.5_INBOUND_SESSIONS folder ID |
| `ID_04_COUNCIL_LOGS` | 04_Council_Logs folder ID |
| `ID_04_1_ARCHITECT` | 04.1_ARCHITECT_SILO folder ID |
| `ID_04_2_AUDITOR` | 04.2_AUDITOR_SILO folder ID |
| `ID_04_3_MUSE` | 04.3_MUSE_SILO folder ID |
| `ID_04_4_DEVELOPER` | 04.4_DEVELOPER_SILO folder ID |
| `ID_04_5_ALIGNER` | 04.5_ALIGNER_SILO folder ID |
| `ID_04_6_CURATOR` | 04.6_CURATOR_SILO folder ID |
| `ID_04_7_RTP` | 04.7_RTP_SILO folder ID |
| `ID_04_8_GRAVEYARD` | 04.8_COG_GRAVEYARD folder ID |
| `ID_05_VECTOR_REPOSITORY` | 05_Vector_Repository folder ID |
| `ID_06_CLASSROOM_ASSETS` | 06_CLASSROOM_ASSETS folder ID |
| `ID_06_1_LESSON_PLANS` | 06.1_LESSON_PLANS folder ID |
| `ID_06_2_STUDENT_FACING` | 06.2_STUDENT_FACING folder ID |
| `ID_06_3_ASSESSMENTS` | 06.3_ASSESSMENTS folder ID |
| `ID_06_4_COMMUNICATIONS` | 06.4_COMMUNICATIONS folder ID |
| `ID_07_MEMORY_VAULT` | 07_Memory_Vault folder ID |
| `ID_08_PROJECT_AUTOPSIES` | 08_Project_Autopsies folder ID |
| `ID_09_UNC` | Registrar UNC folder ID (`CFG.REGISTRAR_UNC_FOLDER`) |
| `ID_09_1_HLD` | Registrar HLD folder ID (`CFG.REGISTRAR_HLD_FOLDER`) |
| `ID_CCPS_MASTER_TEMPLATES` | CCPS_MASTER_TEMPLATES folder ID |
| `ID_BRAIN_TRUST_INDEX` | BRAIN_TRUST_INDEX spreadsheet ID — written by `deployFullSystem()` alongside `INDEX_ID`, which holds the same value. Both are live; `INDEX_ID` is the one every reader uses |
| `FOLDER_ID` | 03.4_RAW_EXHAUST folder ID (legacy unprefixed name, still written and read) |

### Calibration Keys (PIVOT 008 — never logged)

| Key | Default | Description |
|---|---|---|
| `THEME_ARCHITECTURE` | `0.75` | Weighting multiplier for ARCHITECTURE domain |
| `THEME_PEDAGOGY` | `0.75` | Weighting multiplier for PEDAGOGY domain |
| `THEME_FAMILY_ALIGNMENT` | `0.75` | Weighting multiplier for RELATIONAL domain |
| `SOCRATIC_THRESHOLD` | `0.75` | Alignment check sensitivity (< 0.85 = YELLOW fires as error) |
| `IDENTITY_KEY_SALT` | — | Private passphrase used in Identity Key derivation |
| `IDENTITY_KEY` | — | Derived 16-char uppercase key (never exposed in logs) |

### Operator Properties (onboarding state)

| Key | CFG.PROP reference | Description |
|---|---|---|
| `KOS_OPERATOR_ROLE` | `CFG.PROP.OPERATOR_ROLE` | Primary role string |
| `KOS_OPERATOR_AUDIENCE` | `CFG.PROP.OPERATOR_AUDIENCE` | Who the operator serves |
| `KOS_ADMIN_GHOST` | `CFG.PROP.ADMIN_GHOST` | Administrative drag description |
| `KOS_NECESSARY_STRUGGLE` | `CFG.PROP.NECESSARY_STRUGGLE` | Friction the operator refuses to automate |
| `KOS_RELATIONAL_TARGETS` | `CFG.PROP.RELATIONAL_TARGETS` | Comma-separated relational target names |
| `KOS_VISION_90_DAY` | `CFG.PROP.VISION_90_DAY` | 90-day vision statement |
| `KOS_DEPLOYMENT_TYPE` | `CFG.PROP.DEPLOYMENT_TYPE` | INDIVIDUAL, EDUCATOR, or COMMERCIAL |
| `CORE_THESIS_VERIFIED` | `CFG.PROP.THESIS_VERIFIED` | `'true'` once onboarding is complete |
| `KOS_ONBOARDING_DAY` | `CFG.PROP.ONBOARDING_DAY` | Current day number (1–21) |
| `KOS_ONBOARDING_START` | `CFG.PROP.ONBOARDING_START` | ISO timestamp of onboarding completion |
| `KOS_ONBOARDING_CLOSED` | `CFG.PROP.ONBOARDING_CLOSED` | Date the 21-day onboarding was closed out (`closeOutOnboarding()`); cleared by re-arming the engine |
| `KOS_ONBOARDING_ANNOUNCED` | `CFG.PROP.ONBOARDING_ANNOUNCED` | Date the primer announced the close-out, once (L18); cleared by re-arming the engine |
| `KOS_ADMIN_EMAIL` | — | Email address for daily error digests |

### Access Control Keys (set by the operator, fail closed until set)

| Key | CFG.PROP reference | Description |
|---|---|---|
| `KOS_OWNER_EMAIL` | `CFG.PROP.OWNER_EMAIL` | The one Google account `doGet()` lets open the web app (`_isAuthorizedOwner_()`, `7_WebApp.gs`). Required: until set, the web app refuses everyone |
| `KOS_WEBHOOK_SHARED_SECRET` | `CFG.PROP.WEBHOOK_SHARED_SECRET` | The `?secret=` value `doPost()` (Sensor 2) requires (`_isAuthorizedWebhookCall_()`). Until set, every POST is refused |

### Optional Integration Keys (never hardcoded, unset by default)

| Key | CFG.PROP reference | Description |
|---|---|---|
| `KOS_CHAT_WEBHOOK_URL` | `CFG.PROP.CHAT_WEBHOOK_URL` | Google Chat incoming webhook for `_sendChatAlert()` (Registrar Fail Loud Protocol, Apollo Kill-Switch). Degrades to a console.log no-op if unset |
| `KOS_LATEST_PRIMER_DOC_ID` | `CFG.PROP.LATEST_PRIMER_DOC_ID` | Stable doc ID of `KOS_LATEST_PRIMER`. Written on the first `generateDailyPrimer()` run so later runs open the doc by ID instead of searching by name |
| `KOS_OPEN_DECISIONS_DOC_ID`, `KOS_CORE_FACTS_DOC_ID`, `KOS_SMP_REGISTER_DOC_ID` | `CFG.PROP.OPEN_DECISIONS_DOC_ID` etc. | Stable doc IDs of the three briefing docs, written on their first run |
| `KOS_HOW_I_WORK` | `CFG.PROP.HOW_I_WORK` | `on` while "How I work" runs (`40_HowIWork.gs`); set by `turnOnHowIWork()`, which needs its SMP approved, and removed by `turnOffHowIWork()` |
| `KOS_HOW_I_WORK_DOC_ID` | `CFG.PROP.HOW_I_WORK_DOC_ID` | Stable doc ID of `KOS_HOW_I_WORK`, written on its first run |
| `KOS_GEMINI_BRIEF_DOC_ID` | `CFG.PROP.GEMINI_BRIEF_DOC_ID` | Stable doc ID of `KOS_GEMINI_BRIEF` (`28_GeminiBrief.gs`), written with the primer |
| `KOS_GEMINI_CHECK_WORDS` | `GB_WORDS_PROP` (28) | Today's three check words and their date (JSON), picked once a day; the brief's start, middle and end |
| `VECTOR_ITEM_LABELER_LAST_RUN`, `VECTOR_DOCS_LAST_RUN` | `VI_LAST_RUN_PROP`, `VD_LAST_RUN_PROP` (25) | The last run of the Vector Item Labeler and of `compileVectorDocs_` (JSON, with what each did); `checkVectorDocs()` reports them |
| `FIDELITY_LOGS_SEEN` | `FS_SEEN_PROP` (27) | How many session logs the fidelity draw has considered (a count, in the primer's Fidelity line) |
| `ID_03_6_SESSION_TRANSCRIPTS` | `FS_FOLDER_PROP` (27) | The `03.6_SESSION_TRANSCRIPTS` folder's ID, where a drawn log's transcript Doc is looked for |
| `DEPLOY_DRIFT_GITHUB_TOKEN` | `CFG.PROP.DEPLOY_DRIFT_GITHUB_TOKEN` | Fine-grained GitHub token for `reportDeployVersion()` (`17_DeployVersionReport.gs`). Deliberately unprefixed, matching leader-hub and cas-ccps. A no-op if unset |
| `MORAL_DEBT_MUSE_AT`, `MORAL_DEBT_HALF_LIFE_DAYS` | — | Optional overrides for the moral debt counter's MUSE threshold (default 3) and half-life (default 7 days) (`23_MoralDebt.gs`) |

### Runtime State

| Key | Description |
|---|---|
| `KOS_SHADOW_MATRIX` | JSON blob — shadow matrix confidence intervals |
| `KOS_PROMOTED_VECTORS` | JSON array — themes promoted from incubator |
| `KOS_TURNSTILE_RELEASED` | JSON map — Payload_UID → release timestamp, the turnstile's release ledger (`_readReleaseMap()`, `10_Turnstile.gs`). Reset to `{}` if the stored JSON is corrupt |
| `KOS_UNKNOWN_STATUS_ALERTED` | JSON set — `{ Payload_UID: true }` for rows whose unknown status has already raised an alert, so the same row doesn't alert twice (`_readUnknownStatusAlertedSet_()`, `10_Turnstile.gs`) |
| `KOS_REGISTRAR_RELEASED` | JSON map — the Registrar's own release-timestamp ledger (`_readRegistrarReleaseMap()`, `11_Registrar_CogRelay.gs`) |
| `KOS_AUDIT_RETRY_PRIORITY` | JSON set — `{ Payload_UID: true }` for payloads to be retried ahead of the queue, without physically reordering sheet rows (`_readAuditRetryPrioritySet_()`, `5_Error_And_Utilities.gs`) |
| `KOS_TURNSTILE_STALE_COUNTS` | JSON map — Payload_UID → how many times the Turnstile reset the row for staleness (`10_Turnstile.gs`); past `CFG.TURNSTILE_STUCK_THRESHOLD` the row goes `STUDIO_TIMEOUT` |
| `KOS_VM_LAST_DEDUPE_AT`, `KOS_VM_LAST_REDERIVE_AT`, `KOS_VC_LAST_BACKFILL_AT` | ISO timestamps of the last duplicate repair, the last *finished* rederive, and the last classify backfill or reset batch; the primer's Data Quality block reports them |
| `KOS_VM_REDERIVE_DONE` | JSON list — session UIDs an unfinished rederive has already rebuilt; cleared when a run finishes |
| `KOS_VM_REDERIVE_KEPT`, `KOS_VM_REDERIVE_KEPT_UIDS` | How many rows the last finished rederive kept (couldn't rebuild), and which (JSON `[{sessionUid, reason}]`). The primer flags the count; `resetUnrebuildableRows()` reads the list and lowers both as it resets rows |
| `KOS_ADMIN_EMAIL` | Also listed under Operator Properties — recipient of the daily error digest |
| `KOS_SENSOR1_FAILURE_COUNTS` | JSON map — inbound file ID → failure count; a file past `CFG.SENSOR1_QUARANTINE_THRESHOLD` failures is quarantined (`2_Ingestion_Sensors.gs`) |
| `KOS_SENSOR3_LAST_ROW` | Sensor 3's EXTERNAL_TELEMETRY row cursor, so it reads only new rows |
| `KOS_STALE_DEPRIORITIZE` | JSON map — Payload_UID → `{reason, attempt, at}` for rows the Turnstile deprioritized after a stale reset (`5_Error_And_Utilities.gs`) |
| `KOS_STUDIO_DOC_WRITTEN` | JSON map — Payload_UID → when the harvest overwrote that payload's doc (`12_StudioReturnHarvest.gs`); pruned as it is consumed |
| `KOS_COLD_GATE_LAST_REPORT` | JSON map — caller → when its blocked TIER_2 cold gate was last written to ERROR_LOG (`CFG.COLD_GATE_REPORT_INTERVAL_MINS`) |
| `KOS_INCUBATOR_LAST_DECAY_MS` | When the incubator's half-life decay last ran (`4_Vector_Router.gs`) |
| `MORAL_DEBT_VALUE`, `MORAL_DEBT_AS_OF` | The moral debt counter (SMP-019, `23_MoralDebt.gs`) and when it was last written; the primer's `Moral debt:` line decays it from there |
| `RELATIONAL_STREAK`, `RELATIONAL_LAST`, `RELATIONAL_AS_OF` | ALIGNMENT Threshold B's streak (`23_MoralDebt.gs`): sessions in a row whose closeout said no relational check-in; the last answer (`yes`, `no` or `unknown`, never who) and when. The primer's `Relational streak:` line |
| `SEVEN_BRIDGES_LAST_RUN` | **Legacy — no longer read or written by any code.** The manual review start's guard, retired 2026-11-29 (HISTORY.md). Safe to delete. |
| `KOS_COUNCIL_REVIEWS` | JSON list of the last 10 advisor panel reviews started by the Cog Review (`30_SmpReview.gs`), newest first: `{councilId, docUrl, createdAt}`. Read by `getCouncilReviewForWebApp()` for the System tab's review panel and the Needs you strip. Kept by `resetProperties()`. See `6_Governance.gs`. |
| `COUNCIL_LAST_RUN` | **Legacy — no longer read or written by any code.** Was the guard for the shared-context council generator deleted in Round 14 (see `HISTORY.md`). An existing stored value is a harmless orphan; there is no migration. |
| `COUNCIL_ACTIVE_ID` | **Aspirational — never read or written by any code.** Council-in-progress state is not tracked in PropertiesService; a review's identity is the `SB_<ms>` Council ID carried in its stimulus document and stamped on each `COG_REGISTRY` row. |
| `COUNCIL_EXPECTED_VERDICTS` | **Aspirational — never read or written by any code.** No expected-count is stored; `compileCouncilVerdict_()` groups whatever verdicts have arrived for a Council ID and tests them against `CFG.COG_HALT_THRESHOLD`. |
| `COUNCIL_VERDICTS_RECEIVED` | **Aspirational — never read or written by any code.** Counted live from `COG_REGISTRY` at compile time, not tracked incrementally. |

---

## Shadow Matrix JSON Shape

Stored under `KOS_SHADOW_MATRIX` in PropertiesService.

```json
{
  "admin_ghost": {
    "inferred_value": "Grading formatting 4hr/wk, parent email management 3hr/wk",
    "confidence": 0.72,
    "status": "HYPOTHESIZED",
    "evidence_count": 14,
    "last_updated": "2025-05-15T09:22:00.000Z"
  },
  "relational_targets": {
    "inferred_value": "Alice, Bob, Carol",
    "confidence": 0.81,
    "status": "VERIFIED",
    "evidence_count": 22,
    "last_updated": "2025-05-15T09:22:00.000Z"
  },
  "necessary_struggle": {
    "inferred_value": "",
    "confidence": 0.12,
    "status": "HYPOTHESIZED",
    "evidence_count": 3,
    "last_updated": "2025-05-10T14:10:00.000Z"
  },
  "prime_directive": {
    "inferred_value": "",
    "confidence": 0.0,
    "status": "UNKNOWN",
    "evidence_count": 0,
    "last_updated": ""
  },
  "temporal_constraints": {
    "inferred_value": "",
    "confidence": 0.0,
    "status": "UNKNOWN",
    "evidence_count": 0,
    "last_updated": ""
  }
}
```

Status values: `UNKNOWN` (0.0–0.09), `HYPOTHESIZED` (0.10–0.74), `VERIFIED` (0.75–1.0)

---

## CE Tag → Folder Routing Map

The Semantic Sweeper routes files in Drive root based on CE tag prefix. A name
starts with the tag, a colon and a space (SMP-001). A `CE-` tag followed by only a
space is filed too; the two catch-alls need the colon, so a file named
"KOS budget" stays where it is. Full map:

| CE Tag | Target folder property |
|---|---|
| `CE-CODE` | `ID_01_1_SCRIPTS` |
| `CE-FLOW` | `ID_01_2_SOP_AND_FLOWS` |
| `CE-SMP` | `ID_01_3_SMP_PROPOSALS` |
| `CE-COG` | `ID_02_COUNCIL_ALIGNMENTS` |
| `CE-STATE` | `ID_03_DYNAMIC_STATE` |
| `CE-CURR` | `ID_03_1_CURRENT_STATE` |
| `CE-PIVOT` | `ID_03_2_PIVOTS` |
| `CE-PROC` | `ID_03_3_PROCESSED` |
| `CE-LOG` | `ID_04_COUNCIL_LOGS` |
| `CE-ARCH` | `ID_04_1_ARCHITECT` |
| `CE-AUD` | `ID_04_2_AUDITOR` |
| `CE-MUSE` | `ID_04_3_MUSE` |
| `CE-DEV` | `ID_04_4_DEVELOPER` |
| `CE-ALIGN` | `ID_04_5_ALIGNER` |
| `CE-CUR` | `ID_04_6_CURATOR` |
| `CE-RTP` | `ID_04_7_RTP` |
| `CE-GRAVE` | `ID_04_8_GRAVEYARD` |
| `CE-VECTOR` | `ID_05_VECTOR_REPOSITORY` |
| `CE-PRD` | `ID_06_1_LESSON_PLANS` |
| `CE-LESSON` | `ID_06_2_STUDENT_FACING` |
| `CE-RUBRIC` | `ID_06_3_ASSESSMENTS` |
| `CE-COMM` | `ID_06_4_COMMUNICATIONS` |
| `CE-VAULT` | `ID_07_MEMORY_VAULT` |
| `CE-AUTOPSY` | `ID_08_PROJECT_AUTOPSIES` |
| `CE-TEMPLATE` | `ID_CCPS_MASTER_TEMPLATES` |
| `CE` (catch-all) | `ID_00_RAW_EXHAUST` |
| `KOS` (catch-all) | `ID_00_RAW_EXHAUST` |
