// ================================================================
// 11_Registrar_CogRelay.gs — KOS v8.0
// BOUND TO: kos-personal (main flat-folder project)
// ================================================================
//
// NEW SYSTEM (built from 4 uploaded design docs — Master Operations
// Guide, the blank ledger template, APP_FLOW_CALIBRATION_SILOS.pdf,
// APP_FLOW_INTERVENTION_CONTRACT.pdf, Cog_data_flow.txt). A curriculum-
// drafts auditing pipeline, independent of the SESSION_LOG/VECTOR_CLASSIFY
// pipeline in 2/3/4_*.gs — different intake, different ledger, different
// purpose (auditing curriculum documents for pedagogical dissonance, not
// distilling session logs).
//
// WHAT THIS PLUGS INTO THAT ALREADY EXISTED
// The 7 "Calibration Silo" folders this pipeline deposits into
// (04.1_ARCHITECT_SILO … 04.7_RTP_SILO) are NOT new — they were already
// live in 1_Config_And_Deploy.gs's _buildFolderTree() and already wired
// into 6_Governance.gs's CE-tag router (CE-ARCH, CE-AUD, CE-MUSE, CE-DEV,
// CE-ALIGN, CE-CUR, CE-RTP). What's new here is the pipeline that
// actually produces per-persona JSON exhaust and deposits it there
// automatically, per APP_FLOW_CALIBRATION_SILOS.pdf's Phase 4 — the live
// system previously only routed already-CE-tagged files, nothing wrote
// fresh exhaust into these folders on its own.
//
// TWO SYNTHESIS DECISIONS MADE WHILE BUILDING THIS (flagged, not hidden)
//  1. STAGE NAMING — the two uploaded design docs disagree on which cog
//     does which pipeline stage: Master_Operations_Guide.pdf calls Stage
//     1 "The Formatter Cog" and Stage 2 "The Auditor Cog" (dissonance
//     math). Cog_data_flow.txt's "Dual-Microloop Architecture" calls
//     Stage 1 "The Auditor Turn" (structural JSON extraction, Quant
//     Gate) and Stage 2 "The Curator Turn" (semantic truth-testing
//     against source, Qual Gate). This file adopts Cog_data_flow.txt's
//     naming — it matches this repo's own persona definitions elsewhere
//     (AUDITOR = quantitative integrity / type-strictness; CURATOR =
//     semantic truth / qualitative nuance) — so Stage 1 = AUDITOR,
//     Stage 2 = CURATOR throughout this file and both Studio prompt
//     files. If that's wrong, it's a one-word swap in the two prompt
//     files and the comments below, not a structural change.
//  2. MASTER VECTOR PRIMER — the Ops Guide says Stage 2 measures
//     deviation from a "Master Vector Primer" without saying what that
//     is. This repo already has a canonical comparison corpus for
//     exactly this purpose (05_Vector_Repository's VECTOR_* docs) — the
//     Stage 2 (Curator) prompt is written to read from there. If a
//     dedicated, separate Master Vector Primer doc is wanted instead,
//     that's a prompt-text change, not a pipeline change.
//  Also unresolved by the source docs and left as a documented default:
//  "target UID folders" for a successfully-routed file are never
//  specified beyond "[HLD] for review" as the failure path. Every
//  successfully-routed file lands in CFG.REGISTRAR_ROUTED_FOLDER
//  (06_CLASSROOM_ASSETS itself, not a subfolder) until finer per-type
//  routing is specified.
//
// STATE MACHINE
// ─────────────────────────────────────────────────────────────
//   QUEUED_FOR_COG_1      → [runRegistrarMicrobatch releases, up to
//                            CFG.REGISTRAR_MICROBATCH_SIZE]
//   COG_1_ACTIVE          → [Stage 1 Studio flow (Auditor) extracts the
//                            Master Schema, writes Cog_1_JSON_Output,
//                            sets PENDING_VALIDATION_1]
//   COG_1_ACTIVE          → [stuck > CFG.REGISTRAR_STALE_MINS] → reset to
//                            QUEUED_FOR_COG_1, Attempt_Tracker++
//   PENDING_VALIDATION_1  → [runRegistrarProcessor: JSON.parse + Key
//                            Presence "Quant Gate"] → READY_FOR_COG_2
//                            or bounced back to QUEUED_FOR_COG_1
//   READY_FOR_COG_2       → [runRegistrarMicrobatch releases] → COG_2_ACTIVE
//   COG_2_ACTIVE          → [Stage 2 Studio flow (Curator) verifies Stage
//                            1's output against source text, computes
//                            Dissonance_Delta_Score, writes
//                            Cog_2_JSON_Output, sets PENDING_VALIDATION_2.
//                            If Curator judges Schema 1 invalid, it sets
//                            schema_1_valid:false — a semantic judgment
//                            GAS cannot make itself.]
//   COG_2_ACTIVE          → [stale] → reset to READY_FOR_COG_2, Attempt_Tracker++
//   PENDING_VALIDATION_2  → [runRegistrarProcessor validates] →
//                            READY_FOR_TRANSLATION, or bounced back to
//                            QUEUED_FOR_COG_1 (schema_1_valid:false) or
//                            READY_FOR_COG_2 (Cog 2's own output malformed)
//   READY_FOR_TRANSLATION → [runRegistrarProcessor: Apollo Kill-Switch
//                            check, then Markdown briefing + Calibration
//                            Silo deposit + file routing] → COMPLETELY_ROUTED
//   READY_FOR_TRANSLATION → [intervention_triage.human_intervention_required]
//                            → AWAITING_CARBON (locked until
//                            clearInterventionTriage() is called)
//   any *_ACTIVE / *_VALIDATION → [Attempt_Tracker > CFG.REGISTRAR_RETRY_LIMIT]
//                            → CRITICAL_FAILURE (Fail Loud Protocol —
//                            _sendChatAlert fires immediately)
//
// THE TWO STUDIO FLOWS (D14, 2026-11-01)
//   24_RegistrarFlows.gs is their Apps Script half. Release writes a flat
//   input row (RegistrarStage1Input / RegistrarStage2Input) with the draft's
//   text, so no flow reads Drive; each flow makes one Gemini call and adds a
//   row to REGISTRAR_RETURN; runRegistrarProcessor harvests it into
//   Cog_N_JSON_Output and PENDING_VALIDATION_N. Where this header says a
//   flow "writes Cog_N_JSON_Output and sets PENDING_VALIDATION_N", the
//   harvest does it. The flows themselves are built in Workspace Studio
//   from the FlowBuildSpec tab (14) with the prompts from FlowPrompts (16).
//
//   getRegistrarStatus() IS now wired into the web app's Diagnostics tab
//   (8_WebApp_UI.html's "Curriculum auditing" panel) as a read-only
//   status summary — see that file's loadRegistrarStatus(). No GAS-side
//   *actions* were added for this pipeline beyond the read (no
//   trigger-now/retry button) — clearInterventionTriage(fileId) above
//   still requires calling it from the Apps Script editor by File_ID,
//   same as before this fix.
// ================================================================


// ================================================================
// PHASE 0 — REGISTRAR INTAKE
// ================================================================

/**
 * Nightly front-desk scan. Finds files in CFG.REGISTRAR_UNC_FOLDER not
 * already present in REGISTRAR_LEDGER (deduped by Drive file ID) and
 * appends them as QUEUED_FOR_COG_1.
 *
 * Fires: daily at 01:00 via time-driven trigger (setupAllTriggers).
 * Safe to run manually — idempotent, dedupes against existing File_ID.
 */
function runRegistrarIntake() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    console.log('[Registrar] Could not acquire lock — another run is active. Skipping.');
    return;
  }
  try {
    const ss     = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
    const ledger = _getOrCreateSheet(ss, CFG.REGISTRAR_LEDGER_SHEET);
    const unc    = _getSystemAsset(CFG.REGISTRAR_UNC_FOLDER, 'ID_09_UNC', true);
    const RC     = CFG.REGISTRAR_COLS;

    const lastRow = ledger.getLastRow();
    const existingIds = new Set(
      lastRow > 1
        ? ledger.getRange(2, RC.FILE_ID + 1, lastRow - 1, 1).getValues().map(r => String(r[0]))
        : []
    );

    const ts = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
    let queued = 0;
    const started = Date.now();

    const files = unc.getFiles();
    while (files.hasNext()) {
      // 6_Governance.gs: the rest are queued on the next run.
      if (Date.now() - started > SWEEP_TIME_BUDGET_MS) {
        console.log('[Registrar] Time budget reached; the rest on the next run.');
        break;
      }
      const f = files.next();
      const id = f.getId();
      if (existingIds.has(id)) continue;

      ledger.appendRow([
        id,                    // File_ID
        f.getName(),           // File_Name
        'QUEUED_FOR_COG_1',    // Current_State
        '',                    // Cog_1_JSON_Output
        '',                    // Cog_2_JSON_Output
        '',                    // Final_Human_Translation
        0,                     // Attempt_Tracker
        '',                    // Error_Log
        ts,                    // Timestamp_Intake
        '',                    // Timestamp_Finalized
      ]);
      queued++;
    }

    if (queued > 0) SpreadsheetApp.flush();
    console.log('[Registrar] Intake complete — ' + queued + ' new file(s) queued.');
  } catch (e) {
    _reportError('runRegistrarIntake', e, null);
  } finally {
    lock.releaseLock();
  }
}


// ================================================================
// PHASE 2 (TURNSTILE-STYLE GATE) — MICRO-BATCHING
// ================================================================

/**
 * Turnstile-style concurrency gate for the Registrar pipeline, mirroring
 * 10_Turnstile.gs's pattern exactly. Two jobs per run:
 *   1. Reset stale COG_1_ACTIVE / COG_2_ACTIVE rows back one step,
 *      incrementing Attempt_Tracker (and escalating to CRITICAL_FAILURE
 *      if the retry limit is exceeded).
 *   2. Release up to CFG.REGISTRAR_MICROBATCH_SIZE rows total this run —
 *      COG_2_ACTIVE slots first (finish in-flight work before starting
 *      new), then COG_1_ACTIVE slots — matching the "2 to 3 UIDs every
 *      15 minutes" pacing in APP_FLOW_CALIBRATION_SILOS.pdf.
 *
 * Fires: every 15 min via time-driven trigger (setupAllTriggers).
 */
function runRegistrarMicrobatch() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    console.log('[Registrar] Microbatch: could not acquire lock. Skipping.');
    return;
  }
  try {
    const ss     = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
    const ledger = _getOrCreateSheet(ss, CFG.REGISTRAR_LEDGER_SHEET);
    const lastRow = ledger.getLastRow();
    if (lastRow <= 1) return;

    const RC   = CFG.REGISTRAR_COLS;
    const data = ledger.getRange(2, 1, lastRow - 1, 10).getValues();
    const released = _readRegistrarReleaseMap();
    const nowMs    = new Date().getTime();
    const staleMs  = CFG.REGISTRAR_STALE_MINS * 60 * 1000;

    let staleReset = 0, activeCount = 0;

    // ── Pass 1: reset stale *_ACTIVE rows ──
    for (let i = 0; i < data.length; i++) {
      const sheetRow = i + 2;
      const state    = String(data[i][RC.STATE]);
      if (state !== 'COG_1_ACTIVE' && state !== 'COG_2_ACTIVE') continue;

      const fileId     = String(data[i][RC.FILE_ID]);
      const releasedAt = released[fileId];
      const isStale    = releasedAt ? (nowMs - releasedAt) > staleMs : true;

      if (!isStale) { activeCount++; continue; }

      const fallbackState = state === 'COG_1_ACTIVE' ? 'QUEUED_FOR_COG_1' : 'READY_FOR_COG_2';
      _bounceRegistrarRow(
        ledger, sheetRow, data[i],
        fallbackState, 'E_STALE',
        'Stale in ' + state + ' for over ' + CFG.REGISTRAR_STALE_MINS + ' minutes.'
      );
      delete released[fileId];
      // Whether bounced back or escalated to CRITICAL_FAILURE, this row no
      // longer occupies an active slot — do NOT increment activeCount here
      // (mirrors 10_Turnstile.gs's runMatrixTurnstile: only the non-stale
      // branch above counts toward activeCount). A vacated slot is
      // available for Pass 2 to fill in this same run.
      staleReset++;
    }

    // ── Pass 2: release up to REGISTRAR_MICROBATCH_SIZE, Cog 2 slots first ──
    let freed = Math.max(0, CFG.REGISTRAR_MICROBATCH_SIZE - activeCount);
    let releasedCount = 0;

    const releasedNow = new Set();
    // Each release writes the flow's flat input row first (24_RegistrarFlows.gs,
    // D14): no row, no release. A file that can never be read (not a Google
    // Doc) fails now rather than after the retry limit (FLOW_DOCTRINE rule
    // 17); one that can't be read this minute stays where it is.
    const flowCtx = { ss: ss };
    let notReadable = 0;
    const releaseByState = (fromState, toState) => {
      const stage = toState === 'COG_1_ACTIVE' ? 1 : 2;
      for (let i = 0; i < data.length && releasedCount < freed; i++) {
        const sheetRow = i + 2;
        if (String(data[i][RC.STATE]) !== fromState) continue;
        const fileId = String(data[i][RC.FILE_ID]);
        const m = _rgMaterialize_(flowCtx, data[i], stage, nowMs);
        if (!m.ok) {
          notReadable++;
          if (m.deterministic) _failRegistrarRowNow_(ledger, sheetRow, data[i], m.reason);
          else console.warn('[Registrar] row ' + sheetRow + ' not released: ' + m.reason);
          continue;
        }
        ledger.getRange(sheetRow, RC.STATE + 1).setValue(toState);
        released[fileId] = nowMs;
        releasedNow.add(fileId);
        releasedCount++;
      }
    };
    releaseByState('READY_FOR_COG_2', 'COG_2_ACTIVE');
    releaseByState('QUEUED_FOR_COG_1', 'COG_1_ACTIVE');

    // Keep entries only for rows still *_ACTIVE, plus this run's releases
    // (`data` predates them). Pruning only rows gone from the ledger, which
    // is never archived, let the map grow past Script Properties' ~9KB
    // per-value limit, after which every write, and so every release, failed.
    const activeIds = new Set(data
      .filter(r => { const st = String(r[RC.STATE]); return st === 'COG_1_ACTIVE' || st === 'COG_2_ACTIVE'; })
      .map(r => String(r[RC.FILE_ID])));
    Object.keys(released).forEach(id => {
      if (!activeIds.has(id) && !releasedNow.has(id)) delete released[id];
    });
    _writeRegistrarReleaseMap(released);

    if (staleReset + releasedCount > 0) SpreadsheetApp.flush();
    console.log(
      '[Registrar] Microbatch — active=' + activeCount +
      ' released=' + releasedCount +
      ' staleReset=' + staleReset +
      ' notReadable=' + notReadable
    );
  } catch (e) {
    _reportError('runRegistrarMicrobatch', e, null);
  } finally {
    lock.releaseLock();
  }
}

/** Reads the Registrar release-timestamp map. Returns {} if unset/corrupt. */
function _readRegistrarReleaseMap() {
  try {
    const raw = PropertiesService.getScriptProperties().getProperty('KOS_REGISTRAR_RELEASED');
    return raw ? JSON.parse(raw) : {};
  } catch (e) {
    console.warn('[Registrar] Release map corrupt — resetting. ' + e.message);
    return {};
  }
}

/** Persists the Registrar release-timestamp map. */
function _writeRegistrarReleaseMap(map) {
  PropertiesService.getScriptProperties()
    .setProperty('KOS_REGISTRAR_RELEASED', JSON.stringify(map));
}


// ================================================================
// SHARED BOUNCE-BACK / FAIL LOUD LOGIC
// ================================================================

/**
 * The "Bounce-Back Mechanism": reverts a row to an earlier state and
 * increments Attempt_Tracker. If that push exceeds CFG.REGISTRAR_RETRY_LIMIT,
 * escalates to CRITICAL_FAILURE instead (Fail Loud Protocol) and fires an
 * immediate chat alert — the row is NOT sent back to fallbackState in
 * that case.
 *
 * @param  {Sheet}  ledger       REGISTRAR_LEDGER sheet.
 * @param  {number} sheetRow     1-indexed sheet row.
 * @param  {Array}  row          That row's current values (0-indexed, CFG.REGISTRAR_COLS).
 * @param  {string} fallbackState  State to bounce back to, if under the retry limit.
 * @param  {string} code         A REGISTRAR_REASONS code (33), counted by countBounceReasons_.
 * @param  {string} detail       The specifics, appended to Error_Log after the code.
 * @returns {boolean} true if bounced back normally, false if escalated to CRITICAL_FAILURE.
 */
function _bounceRegistrarRow(ledger, sheetRow, row, fallbackState, code, detail) {
  const reason = registrarReason_(code, detail);
  const RC = CFG.REGISTRAR_COLS;
  const attempts = (parseInt(row[RC.ATTEMPT], 10) || 0) + 1;
  const fileId    = row[RC.FILE_ID];
  const prevError = String(row[RC.ERROR_LOG] || '');
  const ts = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  const errorEntry = '[' + ts + '] ' + reason;

  if (attempts > CFG.REGISTRAR_RETRY_LIMIT) {
    ledger.getRange(sheetRow, RC.STATE + 1).setValue('CRITICAL_FAILURE');
    ledger.getRange(sheetRow, RC.ATTEMPT + 1).setValue(attempts);
    ledger.getRange(sheetRow, RC.ERROR_LOG + 1).setValue(
      (prevError ? prevError + '\n' : '') + errorEntry + ' — retry limit exceeded, CRITICAL_FAILURE.'
    );
    _sendChatAlert(
      '🔴 CRITICAL_FAILURE — Registrar/Cog Relay\n' +
      'File: https://drive.google.com/open?id=' + fileId + '\n' +
      'Reason: ' + reason + '\n' +
      'Exceeded retry limit (' + CFG.REGISTRAR_RETRY_LIMIT + '). Human review required.'
    );
    console.error('[Registrar] row ' + sheetRow + ' → CRITICAL_FAILURE after ' + attempts + ' attempts: ' + reason);
    return false;
  }

  ledger.getRange(sheetRow, RC.STATE + 1).setValue(fallbackState);
  ledger.getRange(sheetRow, RC.ATTEMPT + 1).setValue(attempts);
  ledger.getRange(sheetRow, RC.ERROR_LOG + 1).setValue(
    (prevError ? prevError + '\n' : '') + errorEntry + ' — bounced to ' + fallbackState + '.'
  );
  console.log('[Registrar] row ' + sheetRow + ' bounced to ' + fallbackState + ' (attempt ' + attempts + '): ' + reason);
  return true;
}


/**
 * A failure no retry can fix (FLOW_DOCTRINE rule 17): straight to
 * CRITICAL_FAILURE with the reason, one alert, no retry cycle.
 */
function _failRegistrarRowNow_(ledger, sheetRow, row, detail) {
  const reason = registrarReason_('E_UNREADABLE', detail);
  const RC = CFG.REGISTRAR_COLS;
  const prevError = String(row[RC.ERROR_LOG] || '');
  const ts = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  ledger.getRange(sheetRow, RC.STATE + 1).setValue('CRITICAL_FAILURE');
  ledger.getRange(sheetRow, RC.ERROR_LOG + 1).setValue(
    (prevError ? prevError + '\n' : '') + '[' + ts + '] ' + reason + ' — CRITICAL_FAILURE (no retry can fix this).');
  _sendChatAlert('🔴 CRITICAL_FAILURE — Registrar/Cog Relay\n' +
    'File: https://drive.google.com/open?id=' + row[RC.FILE_ID] + '\n' + 'Reason: ' + reason);
  console.error('[Registrar] row ' + sheetRow + ' → CRITICAL_FAILURE: ' + reason);
}


// ================================================================
// PHASE 1/2 VALIDATION + PHASE 3 TRANSLATION & ROUTING
// ================================================================

/**
 * Master Schema required top-level keys, per APP_FLOW_INTERVENTION_CONTRACT.pdf
 * Phase 1. This is the GAS-side "Quant Gate" — JSON.parse + Key Presence
 * only. Whether the VALUES are semantically correct is Stage 2's
 * (Curator's) job, not this function's.
 */
const REGISTRAR_SCHEMA_1_KEYS = [
  'doc_uid', 'intervention_triage',
  'architect_data', 'muse_data', 'developer_data', 'aligner_data', 'rtp_data',
];

/**
 * Single sweep that dispatches every REGISTRAR_LEDGER row needing a GAS
 * action by its Current_State: validates Stage 1 output, validates Stage
 * 2 output, or translates + routes a fully-verified row. Mirrors
 * processInferenceQueue()'s single-sweep-per-run style.
 *
 * Fires: every 10 min via time-driven trigger (setupAllTriggers).
 */
function runRegistrarProcessor() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    console.log('[Registrar] Processor: could not acquire lock. Skipping.');
    return;
  }
  try {
    // The flows' answers first (24_RegistrarFlows.gs, D14), so a harvested
    // row is validated in this same pass. Its failure doesn't stop the sweep.
    try {
      harvestRegistrarReturns();
    } catch (hErr) {
      _reportError('runRegistrarProcessor:harvest', hErr, null);
    }
    const ss     = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
    const ledger = _getOrCreateSheet(ss, CFG.REGISTRAR_LEDGER_SHEET);
    const lastRow = ledger.getLastRow();
    if (lastRow <= 1) return;

    const RC   = CFG.REGISTRAR_COLS;
    const data = ledger.getRange(2, 1, lastRow - 1, 10).getValues();
    let touched = 0;

    for (let i = 0; i < data.length; i++) {
      const sheetRow = i + 2;
      const state    = String(data[i][RC.STATE]);
      try {
        if (state === 'PENDING_VALIDATION_1') {
          _validateRegistrarStage1(ledger, sheetRow, data[i]);
          touched++;
        } else if (state === 'PENDING_VALIDATION_2') {
          _validateRegistrarStage2(ledger, sheetRow, data[i]);
          touched++;
        } else if (state === 'READY_FOR_TRANSLATION') {
          _translateAndRouteRegistrarRow(ledger, sheetRow, data[i]);
          touched++;
        }
      } catch (rowErr) {
        _reportError('runRegistrarProcessor:row' + sheetRow, rowErr, null);
      }
    }

    if (touched > 0) SpreadsheetApp.flush();
    console.log('[Registrar] Processor touched ' + touched + ' row(s).');
  } catch (e) {
    _reportError('runRegistrarProcessor', e, null);
  } finally {
    lock.releaseLock();
  }
}

/**
 * Validates the Stage 1 (Auditor) JSON — parseable, and every
 * REGISTRAR_SCHEMA_1_KEYS key present. Structural only, per the Ops
 * Guide's framing ("Apps Script enforces JSON.parse and Key Presence").
 * Advances to READY_FOR_COG_2 on success, bounces to QUEUED_FOR_COG_1 on
 * failure.
 */
function _validateRegistrarStage1(ledger, sheetRow, row) {
  const RC = CFG.REGISTRAR_COLS;
  let parsed;
  try {
    parsed = JSON.parse(row[RC.COG1_JSON]);
  } catch (e) {
    _bounceRegistrarRow(ledger, sheetRow, row, 'QUEUED_FOR_COG_1', 'E_PARSE', 'Stage 1 JSON.parse failed: ' + e.message);
    return;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    _bounceRegistrarRow(ledger, sheetRow, row, 'QUEUED_FOR_COG_1', 'E_NOT_OBJECT', 'Stage 1 output is not a JSON object.');
    return;
  }

  const missing = REGISTRAR_SCHEMA_1_KEYS.filter(k => !(k in parsed));
  if (missing.length > 0) {
    _bounceRegistrarRow(
      ledger, sheetRow, row, 'QUEUED_FOR_COG_1', 'E_MISSING_KEY',
      'Stage 1 output missing required key(s): ' + missing.join(', ')
    );
    return;
  }

  ledger.getRange(sheetRow, RC.STATE + 1).setValue('READY_FOR_COG_2');
  console.log('[Registrar] row ' + sheetRow + ' passed Stage 1 validation → READY_FOR_COG_2.');
}

/**
 * Validates the Stage 2 (Curator) JSON. Expects
 * { schema_1_valid: boolean, dissonance_delta_score: number, action_command: string }
 * — Cog 2's own output schema isn't specified by the source docs beyond
 * "Delta Score and Action_Command are written to Schema 2" (Master Ops
 * Guide, Phase 2), so this shape is this file's synthesis; update
 * REGISTRAR_STAGE2_CURATOR_PROMPT.md and here together if it changes.
 *
 * If Curator judged Stage 1's output invalid (schema_1_valid: false —
 * a semantic call GAS cannot make itself), this bounces the row all the
 * way back to QUEUED_FOR_COG_1, matching the Ops Guide's "Validation
 * Gate: Cog 2 first validates the integrity of Schema 1. If invalid, it
 * bounces the file back to Phase 1."
 */
function _validateRegistrarStage2(ledger, sheetRow, row) {
  const RC = CFG.REGISTRAR_COLS;
  let parsed;
  try {
    parsed = JSON.parse(row[RC.COG2_JSON]);
  } catch (e) {
    _bounceRegistrarRow(ledger, sheetRow, row, 'READY_FOR_COG_2', 'E_PARSE', 'Stage 2 JSON.parse failed: ' + e.message);
    return;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    _bounceRegistrarRow(ledger, sheetRow, row, 'READY_FOR_COG_2', 'E_NOT_OBJECT', 'Stage 2 output is not a JSON object.');
    return;
  }

  if (parsed.schema_1_valid === false) {
    _bounceRegistrarRow(
      ledger, sheetRow, row, 'QUEUED_FOR_COG_1', 'E_CURATOR_REJECT',
      'Stage 2 (Curator) judged Stage 1 output invalid against source text.'
    );
    return;
  }

  const requiredKeys = ['dissonance_delta_score', 'action_command'];
  const missing = requiredKeys.filter(k => !(k in parsed));
  if (missing.length > 0) {
    _bounceRegistrarRow(
      ledger, sheetRow, row, 'READY_FOR_COG_2', 'E_MISSING_KEY',
      'Stage 2 output missing required key(s): ' + missing.join(', ')
    );
    return;
  }

  ledger.getRange(sheetRow, RC.STATE + 1).setValue('READY_FOR_TRANSLATION');
  console.log('[Registrar] row ' + sheetRow + ' passed Stage 2 validation → READY_FOR_TRANSLATION.');
}


// Decision #5 (2026-10-19): intervention_triage runs anonymous. Stage 1's
// prompt asks for a role, course and period and never a name, ID or grade;
// this is the code-side backstop for what a pattern can catch. The target
// is a role from a fixed list; in the free text, email addresses, ID-length
// digit runs and percentages are replaced. A name can't be caught by a
// pattern, so the prompt's rule is the main guard.
const TRIAGE_ROLES_ = ['Student', 'Parent', 'Colleague', 'Admin'];

function _anonymousTriage_(t) {
  t = t || {};
  const role = String(t.target_entity || '').trim().toLowerCase();
  const scrub = function (v) {
    const text = String(v || '').trim()
      .replace(/[^\s@()<>,;]+@[^\s@()<>,;]+\.[A-Za-z]{2,}/g, '[email]')
      .replace(/\b\d{5,}\b/g, '[id]')
      .replace(/\b\d{1,3}(\.\d+)?\s?%/g, '[grade]');
    return text || 'unspecified';
  };
  return {
    human_intervention_required: t.human_intervention_required === true,
    target_entity: TRIAGE_ROLES_.filter(function (r) { return r.toLowerCase() === role; })[0] || 'unspecified',
    friction_source: scrub(t.friction_source),
    pedagogical_gap_identified: scrub(t.pedagogical_gap_identified),
  };
}

// A CALIBRATION_SILO cell holds one persona block, under Sheets' 50,000-character limit.
const RG_SILO_CELL_MAX = 45000;

/**
 * Phase 3: Translation & Routing. For a fully-verified row —
 *   1. Apollo Kill-Switch check (APP_FLOW_INTERVENTION_CONTRACT.pdf
 *      Phase 3): if intervention_triage.human_intervention_required,
 *      halt here — set AWAITING_CARBON, fire an immediate high-priority
 *      chat alert, move the file to [HLD], and stop. Does NOT write
 *      Final_Human_Translation or touch the Calibration Silos yet —
 *      clearInterventionTriage() re-enters this same function once a
 *      teacher clears the triage.
 *   2. Otherwise: build a Markdown briefing, deposit each of the five
 *      Phase-2 hand-off blocks into its Calibration Silo doc, move the
 *      file to CFG.REGISTRAR_ROUTED_FOLDER, and mark COMPLETELY_ROUTED.
 */
function _translateAndRouteRegistrarRow(ledger, sheetRow, row) {
  const RC = CFG.REGISTRAR_COLS;
  let schema1, schema2;
  try {
    schema1 = JSON.parse(row[RC.COG1_JSON]);
    schema2 = JSON.parse(row[RC.COG2_JSON]);
  } catch (e) {
    _reportError('_translateAndRouteRegistrarRow:parse', e, null);
    // Back to Stage 2 validation, which re-reads the JSON and bounces or
    // escalates with the usual Attempt_Tracker limit. It used to stay
    // READY_FOR_TRANSLATION, so every 10-minute run failed the same way and
    // wrote another ERROR_LOG row, indefinitely.
    _bounceRegistrarRow(ledger, sheetRow, row, 'PENDING_VALIDATION_2', 'E_TRANSLATE',
      'Translation-phase parse failure: ' + e.message);
    return;
  }

  const triage = _anonymousTriage_(schema1.intervention_triage);
  const fileId = row[RC.FILE_ID];

  if (triage.human_intervention_required === true) {
    ledger.getRange(sheetRow, RC.STATE + 1).setValue('AWAITING_CARBON');
    _sendChatAlert(
      '🟡 APOLLO KILL-SWITCH — human intervention required\n' +
      // The link, not the file name: a session file's name can carry a
      // student's name, and the triage itself is anonymized (Docket IV).
      'File: https://drive.google.com/open?id=' + fileId + '\n' +
      'Target: ' + triage.target_entity + '\n' +
      'Friction source: ' + triage.friction_source + '\n' +
      'Pedagogical gap: ' + triage.pedagogical_gap_identified + '\n' +
      'Awaiting Carbon — call clearInterventionTriage("' + fileId + '") once resolved.'
    );
    try {
      const hld = _getSystemAsset(CFG.REGISTRAR_HLD_FOLDER, 'ID_09_1_HLD', true);
      DriveApp.getFileById(fileId).moveTo(hld);
    } catch (moveErr) {
      _reportError('_translateAndRouteRegistrarRow:moveToHLD', moveErr, null);
    }
    console.log('[Registrar] row ' + sheetRow + ' → AWAITING_CARBON (Apollo Kill-Switch).');
    return;
  }

  // A fixture (24's installRegistrarFlowFixture) proves the flows answer;
  // it deposits nothing in the Calibration Silos and moves no file.
  if (String(row[RC.FILE_NAME]).indexOf(RG_FIXTURE_PREFIX) === 0) {
    const fts = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
    ledger.getRange(sheetRow, RC.TRANSLATION + 1).setValue('(fixture: not routed)');
    ledger.getRange(sheetRow, RC.STATE + 1).setValue('COMPLETELY_ROUTED');
    ledger.getRange(sheetRow, RC.TS_FINAL + 1).setValue(fts);
    return;
  }

  // ── Build the Markdown briefing ──
  const briefing = [
    '# Registrar Briefing — ' + row[RC.FILE_NAME],
    '',
    '**Doc UID:** ' + (schema1.doc_uid || fileId),
    '**Dissonance Delta Score:** ' + schema2.dissonance_delta_score,
    '**Action Command:** ' + schema2.action_command,
    '',
    '## Pedagogical Gap',
    triage.pedagogical_gap_identified === 'unspecified' ? '_none flagged_' : triage.pedagogical_gap_identified,
  ].join('\n');
  ledger.getRange(sheetRow, RC.TRANSLATION + 1).setValue(briefing);

  // ── The Calibration Silo (Phase 2 hand-off) ──
  // One CALIBRATION_SILO row per persona block: ARCHITECT, MUSE, DEVELOPER,
  // ALIGNER and RTP (APP_FLOW_INTERVENTION_CONTRACT.pdf's Phase 2 lists
  // exactly these 5; AUDITOR and CURATOR are the pipeline's own stages).
  const siloAt = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  const siloRows = [['ARCHITECT', schema1.architect_data], ['MUSE', schema1.muse_data],
    ['DEVELOPER', schema1.developer_data], ['ALIGNER', schema1.aligner_data], ['RTP', schema1.rtp_data]]
    .filter(function (p) { return p[1] !== undefined; })
    .map(function (p) {
      return [siloAt, String(schema1.doc_uid || fileId), String(row[RC.FILE_NAME]), p[0],
        _truncateWithMarker_(JSON.stringify(p[1]), RG_SILO_CELL_MAX)];
    });
  if (siloRows.length) {
    try {
      const silo = _getOrCreateSheet(ledger.getParent(), CFG.CALIBRATION_SILO_SHEET);
      silo.getRange(silo.getLastRow() + 1, 1, siloRows.length, siloRows[0].length).setValues(siloRows);
    } catch (siloErr) {
      _reportError('_translateAndRouteRegistrarRow:silo', siloErr, null);
    }
  }

  // ── Route the file ──
  try {
    const routed = _getSystemAsset(CFG.REGISTRAR_ROUTED_FOLDER, 'ID_06_CLASSROOM_ASSETS', true);
    DriveApp.getFileById(fileId).moveTo(routed);
  } catch (moveErr) {
    _reportError('_translateAndRouteRegistrarRow:route', moveErr, null);
  }

  const ts = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  ledger.getRange(sheetRow, RC.STATE + 1).setValue('COMPLETELY_ROUTED');
  ledger.getRange(sheetRow, RC.TS_FINAL + 1).setValue(ts);
  console.log('[Registrar] row ' + sheetRow + ' → COMPLETELY_ROUTED.');
}


// ================================================================
// MANUAL / HITL ENTRY POINTS
// ================================================================

/**
 * Clears an Apollo Kill-Switch hold. Per APP_FLOW_INTERVENTION_CONTRACT.pdf
 * Phase 3 ("Awaiting Carbon: System remains locked on this item until
 * Teacher clears the triage state") — this is that clearing action. Call
 * from the Apps Script editor (or wire into a future web app button)
 * once a human has actually resolved the flagged friction. Re-enters the
 * translate/route step, which will now proceed since the check only
 * fires once, at the state transition into AWAITING_CARBON.
 *
 * @param  {string} fileId  REGISTRAR_LEDGER File_ID (Drive file ID).
 * @returns {string} Result message.
 */
function clearInterventionTriage(fileId) {
  try {
    const ss     = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
    const ledger = _getOrCreateSheet(ss, CFG.REGISTRAR_LEDGER_SHEET);
    const RC     = CFG.REGISTRAR_COLS;
    const lastRow = ledger.getLastRow();
    if (lastRow <= 1) return 'REGISTRAR_LEDGER is empty.';

    const data = ledger.getRange(2, 1, lastRow - 1, 10).getValues();
    const idx = data.findIndex(r => String(r[RC.FILE_ID]) === String(fileId));
    if (idx === -1) return 'File_ID not found: ' + fileId;
    if (String(data[idx][RC.STATE]) !== 'AWAITING_CARBON') {
      return 'File is not in AWAITING_CARBON (currently ' + data[idx][RC.STATE] + ') — nothing to clear.';
    }

    const sheetRow = idx + 2;
    ledger.getRange(sheetRow, RC.STATE + 1).setValue('READY_FOR_TRANSLATION');
    SpreadsheetApp.flush();
    console.log('[Registrar] Triage cleared for row ' + sheetRow + ' — re-queued for translation & routing.');
    return 'Cleared. Row will finish routing on the next runRegistrarProcessor() pass.';
  } catch (e) {
    _reportError('clearInterventionTriage', e, null);
    return 'Error: ' + e.message;
  }
}

// States that represent a file still moving through Cog 1/Cog 2 —
// grouped here once so getRegistrarStatus()'s "in_progress" count and any
// future caller stay in sync with the state machine documented at the
// top of this file, instead of each re-deriving the list.
const REGISTRAR_IN_PROGRESS_STATES = [
  'QUEUED_FOR_COG_1', 'COG_1_ACTIVE', 'PENDING_VALIDATION_1',
  'READY_FOR_COG_2', 'COG_2_ACTIVE', 'PENDING_VALIDATION_2',
  'READY_FOR_TRANSLATION',
];

/**
 * Read-only status summary — counts per Current_State, plus a friendly
 * `groups` breakdown for a Diagnostics-tab display (same
 * detailed-counts-plus-grouped-summary shape as getQueueMetrics() in
 * 3_Queue_Processor.gs). Safe to run from the Apps Script editor at any
 * time.
 *
 * Called by the web app via:
 *   google.script.run.withSuccessHandler(renderRegistrarStatus).getRegistrarStatus()
 *
 * @returns {Object} { success, counts: { [state]: number },
 *                      groups: { in_progress, needs_review, routed, failed },
 *                      total }
 */
function getRegistrarStatus() {
  try {
    const ss     = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
    const ledger = _getOrCreateSheet(ss, CFG.REGISTRAR_LEDGER_SHEET);
    const RC     = CFG.REGISTRAR_COLS;
    const lastRow = ledger.getLastRow();
    if (lastRow <= 1) {
      return {
        success: true, counts: {}, total: 0,
        groups: { in_progress: 0, needs_review: 0, routed: 0, failed: 0 },
      };
    }

    const states = ledger.getRange(2, RC.STATE + 1, lastRow - 1, 1).getValues();
    const counts = {};
    states.forEach(([s]) => { counts[s] = (counts[s] || 0) + 1; });

    const groups = {
      in_progress:  REGISTRAR_IN_PROGRESS_STATES.reduce((sum, s) => sum + (counts[s] || 0), 0),
      needs_review: counts['AWAITING_CARBON']   || 0,
      routed:       counts['COMPLETELY_ROUTED'] || 0,
      failed:       counts['CRITICAL_FAILURE']  || 0,
    };

    // The week's bounces by reason code (33), counts only.
    return { success: true, counts, groups, total: lastRow - 1, bounceReasons: registrarBounceWeek_(ledger),
      evidence: registrarEvidenceLine_() }; // 24: what the evidence check found this week
  } catch (e) {
    _reportError('getRegistrarStatus', e, null);
    return { success: false, message: e.message };
  }
}


// ================================================================
// END 11_Registrar_CogRelay.gs
// KOS v8.0 — The Headless Studio Edition
// ================================================================
