// =============================================================================
// FILE: 35_FlowPreflightAndCanary.js
// BOUND TO: Central Ledger spreadsheet
// PURPOSE: Two flow diagnostics: a structural preflight check, and canaries that seed, verify and clean up a test row.
//          Two diagnostic tools, deliberately different from
//          34_QueueWatchdog.js's ongoing production monitoring:
//
//          1. runFlowPreflightCheck() — a structural check you run once,
//             right after configuring flows in Studio (or any time you
//             suspect something's misconfigured), BEFORE relying on real
//             traffic to reveal a problem. Checks the things a Studio
//             flow depends on existing and being reachable — tabs,
//             columns, script properties — none of which the flow's own
//             execution log would ever complain about if missing (a
//             flow just silently never matches its trigger condition,
//             or a native step silently can't find a sheet it expected).
//
//          2. runFlow1Canary() — an actual end-to-end test: writes a
//             synthetic RubricQueue row with clearly-fake data, waits
//             for the real, live Flow 1 to process it, and reports
//             whether it reached the expected terminal state. This is
//             the one thing 34_QueueWatchdog.js and the pre-flight check
//             can't do — both of those only ever look at data that's
//             already there; this is the only one of the three that
//             actually exercises the deployed Studio flow.
//
// WHICH FLOWS HAVE CANARIES, AND WHY THE OTHERS DON'T: Flow 1 was the
// one flow safe to synthetically trigger without an operator-provided
// fixture — it only reads a prompt template doc and writes a row to an
// existing TeacherMatrix. Flows 3 and 5 create real Drive folders and
// docs and share them with a real Google account (Flow 3 actually calls
// DriveApp.addEditor(), so a synthetic address won't do); Flow 4 needs a
// real WarmUpQueue row already at DELIVERED with a real response in
// Zone 2. Inventing placeholder IDs for those would either silently
// no-op against nothing real or, worse, write test data where a real
// student's data lives.
//
// Flow 2 was in that same "needs a real student doc" category until
// 37_FlowInputBuilder.js moved its entire lookup chain out of Studio and
// into code. runFlow2Canary() below now provisions its own scratch
// student doc and scratch TeacherMatrix and trashes both afterwards, so
// it needs nothing from the operator — at the cost of verifying the code
// half only, with Studio deliberately stubbed out. Read that function's
// own header before trusting a PASS from it: it is a different kind of
// canary than Flow 1's, which does wait on the live Studio flow.
//
// The Flow 1 pattern (write synthetic row -> poll for terminal status ->
// report -> clean up) remains the template for Flows 3-5 once their
// fixtures exist — see the closing notes.
//
// THE CompetencyEvidence CHECK BELOW IS A TRUE POSITIVE, NOT A BUG:
// on a fresh deployment this fails — confirmed directly, not assumed:
// neither 16_UnifiedManualSetup.js nor 28_Module2Setup.js's automatic
// setup flow creates CompetencyEvidence, SCRSuggestions, or
// SCRDecisionLog. All three are only ever created by
// createSCRTabs_() (30_SCRSuggestionEngine.js) — a MANUAL, one-time
// admin action with no menu entry of its own (see that file's own
// "INTEGRATION WITH SCRIPT 16" note on making it discoverable the same
// way 28_Module2Setup.js's own menu items already are) — or, for
// CompetencyEvidence specifically, self-created the first time
// archive/2026-27-Q2/cas-ccps/archived/studio-steps/CommitStudentEvaluationStep.gs actually writes
// to it. Keep this check; it's exactly the gap
// 30_SCRSuggestionEngine.js's own "[S30] Aborting run" log line
// describes on a fresh deployment that hasn't run createSCRTabs_() yet.
//
// FIXES APPLIED HERE, per the Studio Steps adoption review:
//   - Dropped the dead ADMIN_SS_ID script-property check from
//     runFlowPreflightCheck(): getConfig_() on this function's very
//     first line already throws if ADMIN_SS_ID is missing (see
//     00_SharedConfig.js's own required-properties check), so a later
//     check for the same property can never actually observe a failure
//     — by the time execution would reach it, either the property is
//     set, or the function already crashed before getting there.
//   - runFlow1Canary()'s synthetic-row write used to compute
//     sheet.getLastRow() + 1 and write to that exact row number — a
//     race if anything else appends to RubricQueue in the same moment
//     (plausible: this is the same tab Flow 1's own trigger and real
//     teacher rubric submissions use). Switched to appendRow() wrapped
//     in a document lock, the same pattern 03_QueueBridge.js and
//     06_StagingPipeline_Turnstile.js already use for exactly this class of concurrent-write hazard.
//   - cleanUpFlow1Canary()'s deleteRow(rowNum) used to shift every row
//     below it up by one. That's fine in isolation, but this project
//     now also lands 34_QueueWatchdog.js (Step 5 of this adoption),
//     which tracks in-flight rows by absolute row number in its own
//     PropertiesService-backed state — an unrelated canary cleanup
//     deleting a row in between would silently invalidate every one of
//     that state's row-number keys for every row below it. Switched to
//     clearing the row's contents in place (clearContent()) instead of
//     removing it — the row becomes blank but every row number below it
//     stays stable, which is what any other code tracking rows by
//     position needs to be able to assume.
// =============================================================================

// -----------------------------------------------------------------------
// runFlowPreflightCheck — structural validation only. Never touches
// Studio, never writes a test row, safe to run any time, including
// before any flow has been configured at all.
// -----------------------------------------------------------------------
function runFlowPreflightCheck() {
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.adminSsId);
  const results = [];

  results.push(_pfCheckTab_(ss, 'RubricQueue', RBQ_HEADERS.length)); // Flow 1 — 00's RBQ
  results.push(_pfCheckTab_(ss, 'STAGING_PIPELINE', 6)); // Flow 2 — see WD_STAGING_PIPELINE_COLUMNS
  results.push(_pfCheckTab_(ss, 'WarmUpQueue', WQ_BASE_WIDTH)); // Flows 3/4 — 00's WQ
  results.push(_pfCheckTab_(ss, 'WarmUpRegistry', 12)); // Flow 4's finalizeWarmUpScore target
  // 8, not 9 — archive_status (roadmap 2.2) is self-healing
  // (_ensureCompetencyEvidenceArchiveColumn_, 30_SCRSuggestionEngine.js)
  // and read by header name with a graceful "nothing archived" fallback
  // when absent, so its absence on an un-healed pre-2.2 tab is not a
  // flow-breaking gap the way a missing column 1-8 would be.
  results.push(_pfCheckTab_(ss, 'CompetencyEvidence', 8)); // Flow 2's commitStudentEvaluation target
  results.push(_pfCheckTab_(ss, 'Ledger', 19)); // Flow 2's readInstructorConfig source
  results.push(_pfCheckTab_(ss, 'MatrixRegistry', 4)); // Flow 2's readInstructorConfig source
  // Self-healing (37_FlowInputBuilder.js's own _fiEnsureTab_) — absent on
  // a deployment that has never run buildFlowInputRows() yet, same
  // reasoning as the CompetencyEvidence check above. 21, not fewer —
  // GeminiFullOutput (col 21) is written by Studio Flow 2 itself, not by
  // the builder, but the column must already exist for that write to
  // land anywhere. 22 since PromptText (col 22) was appended for the
  // @trigger.PromptText chip — see 40_FlowPrompts.js.
  results.push(_pfCheckTab_(ss, 'FlowInput', 22)); // Flow 2's materialized input row

  // 41_WarmUpFlowBridge.js's four tabs. All self-healing (wfbTab_ creates
  // them on first use), so absent is reported as a note rather than a
  // failure — but present-and-too-narrow IS a failure, because a native
  // "add row to sheet" step bound to a column that doesn't exist writes
  // nowhere and reports success.
  results.push(_pfCheckSelfHealingTab_(ss, 'Flow3Input', 30, 'buildWarmUpFlowInputs()'));
  results.push(_pfCheckSelfHealingTab_(ss, 'Flow4Input', 9, 'buildWarmUpFlowInputs()'));
  results.push(_pfCheckSelfHealingTab_(ss, 'WarmUpFlowReturn', 7, 'harvestWarmUpFlowReturns()'));

  // TRIGGERS. Every install function checks its own, and nothing surveyed the
  // set — so a deployment where installWarmUpFlowTriggers() was never run
  // looks structurally perfect and materializes nothing, with no error
  // anywhere. That is the same silent-nothing-happens class the fixtures and
  // liveness reports exist for, one layer down.
  results.push(_pfCheckTrigger_('buildFlowInputRows', 'installFlowInputTriggers()', 'Flow 2 input'));
  results.push(_pfCheckTrigger_('harvestFlowInputResults', 'installFlowInputTriggers()', 'Flow 2 harvest'));
  results.push(_pfCheckTrigger_('buildWarmUpFlowInputs', 'installWarmUpFlowTriggers()', 'Flows 3/4/5 input'));
  results.push(_pfCheckTrigger_('harvestWarmUpFlowReturns', 'installWarmUpFlowTriggers()', 'Flows 3/4/5 harvest'));

  results.push(_pfCheckScriptProperty_('CAS_CHAT_WEBHOOK_URL', false));
  // Required properties, previously documented in the Script Properties
  // reference (docs/deployment/script-properties.md) and checked nowhere.
  // ADMIN_ROOT_FOLDER_ID is the one that
  // fails silently and late: Flow 3's harvest resolves the student's warm-up
  // folder from it, so an unset value means every warm-up doc has nowhere to
  // go — discovered only when a doc fails to appear.
  // Checked as resolved settings, not raw properties: getConfig_() also
  // finds these on the attached sheet or the Ledger's _CONFIG tab
  // (00_SharedConfig.js), and a property-only check would fail a project
  // that is correctly configured that way.
  results.push(_pfCheckSetting_('ADMIN_ROOT_FOLDER_ID', true));
  results.push(_pfCheckSetting_('CENTRAL_LEDGER_SS_ID', true));

  const failed = results.filter(function (r) { return !r.ok; });
  _pfWriteReport_(ss, results);

  console.log('[Preflight] ' + (results.length - failed.length) + '/' + results.length + ' checks passed.');
  failed.forEach(function (r) { console.error('[Preflight] FAIL: ' + r.label + ' — ' + r.detail); });

  return { total: results.length, failed: failed.length, results: results };
}

function _pfCheckTab_(ss, tabName, expectedMinCols) {
  const sheet = ss.getSheetByName(tabName);
  if (!sheet) {
    return { ok: false, label: 'Tab: ' + tabName, detail: 'Tab does not exist in this spreadsheet.' };
  }
  const lastCol = sheet.getLastColumn();
  if (lastCol < expectedMinCols) {
    return {
      ok: false, label: 'Tab: ' + tabName,
      detail: 'Only ' + lastCol + ' column(s) found; expected at least ' + expectedMinCols +
        '. A flow reading/writing a column past ' + lastCol + ' will fail silently.',
    };
  }
  return { ok: true, label: 'Tab: ' + tabName, detail: lastCol + ' columns, exists.' };
}

function _pfCheckSelfHealingTab_(ss, tabName, expectedMinCols, healer) {
  const sheet = ss.getSheetByName(tabName);
  if (!sheet) {
    return {
      ok: true, label: 'Tab: ' + tabName,
      detail: 'Not created yet — ' + healer + ' creates it on first run. Not a failure.',
    };
  }
  const lastCol = sheet.getLastColumn();
  if (lastCol < expectedMinCols) {
    return {
      ok: false, label: 'Tab: ' + tabName,
      detail: 'Only ' + lastCol + ' column(s); expected at least ' + expectedMinCols +
        '. A Studio step bound to a column past ' + lastCol + ' writes nowhere and ' +
        'still reports success.',
    };
  }
  return { ok: true, label: 'Tab: ' + tabName, detail: lastCol + ' columns, exists.' };
}

function _pfCheckTrigger_(handlerName, installer, purpose) {
  let installed = 0;
  let cycle = 0;
  try {
    ScriptApp.getProjectTriggers().forEach(function (t) {
      if (t.getHandlerFunction() === handlerName) installed++;
      if (t.getHandlerFunction() === "runLedgerCycle") cycle++;
    });
  } catch (e) {
    return {
      ok: true, label: 'Trigger: ' + handlerName,
      detail: 'Could not read project triggers (' + e.message + ') — not treated as a failure.',
    };
  }
  // 64_LedgerCycle.js: a job the Ledger cycle runs has no trigger of its own.
  const inCycle = cycle > 0 &&
    lcRecordedJobs_(PropertiesService.getScriptProperties()).indexOf(handlerName) !== -1;
  if (inCycle && installed === 0) {
    return { ok: true, label: 'Trigger: ' + handlerName, detail: purpose + ', run by runLedgerCycle (64).' };
  }
  if (inCycle) {
    return {
      ok: false, label: 'Trigger: ' + handlerName,
      detail: 'Has its own trigger and is also run by runLedgerCycle, so it runs twice. Run ' +
        'installLedgerCycle() again to take the trigger over.',
    };
  }
  if (installed === 0) {
    return {
      ok: false, label: 'Trigger: ' + handlerName,
      detail: purpose + ' is not installed. Run ' + installer + '. Until then nothing ' +
        'moves and no error is raised anywhere.',
    };
  }
  if (installed > 1) {
    return {
      ok: false, label: 'Trigger: ' + handlerName,
      detail: installed + ' copies installed — it will run ' + installed + ' times per ' +
        'interval. Delete the extras in the Triggers panel.',
    };
  }
  return { ok: true, label: 'Trigger: ' + handlerName, detail: purpose + ', installed once.' };
}

function _pfCheckScriptProperty_(key, required) {
  const value = PropertiesService.getScriptProperties().getProperty(key);
  if (!value) {
    return {
      ok: !required, label: 'Script property: ' + key,
      detail: required
        ? 'Missing and required — most checks and all flows depend on this.'
        : 'Not set — alerts will fall back to the execution log only, not Chat.',
    };
  }
  return { ok: true, label: 'Script property: ' + key, detail: 'Configured.' };
}

// Like _pfCheckScriptProperty_, for a key getConfig_() can also resolve
// from somewhere other than Script Properties. Says where it came from.
function _pfCheckSetting_(key, required) {
  let resolved = null;
  try { resolved = _resolveConfigValues_(); } catch (e) { /* reported below */ }
  const value = resolved && resolved.values[key];
  if (!value) {
    return {
      ok: !required, label: 'Setting: ' + key,
      detail: required
        ? 'Missing and required: not a Script Property, not on the attached sheet, not on the Central Ledger\'s _CONFIG tab.'
        : 'Not set.',
    };
  }
  return { ok: true, label: 'Setting: ' + key, detail: 'Configured (' + resolved.sources[key] + ').' };
}

function _pfWriteReport_(ss, results) {
  let sheet = ss.getSheetByName('Preflight');
  if (!sheet) sheet = ss.insertSheet('Preflight');
  sheet.clear();
  const rows = [['Check', 'Status', 'Detail'], ['Last run', new Date().toString(), '']];
  results.forEach(function (r) {
    rows.push([r.label, r.ok ? 'OK' : 'FAIL', r.detail]);
  });
  sheet.getRange(1, 1, rows.length, 3).setValues(rows);
  sheet.getRange(1, 1, 1, 3).setFontWeight('bold');
  sheet.autoResizeColumns(1, 3);
}

function runFlowPreflightCheckNow() {
  const result = runFlowPreflightCheck();
  SpreadsheetApp.getUi().alert(
    result.failed === 0
      ? 'All ' + result.total + ' preflight checks passed. See the Preflight tab for detail.'
      : result.failed + ' of ' + result.total + ' checks FAILED — see the Preflight tab.'
  );
}

// -----------------------------------------------------------------------
// runFlow1Canary — writes a synthetic RubricQueue row, waits for the
// live Flow 1 to process it, reports pass/fail. Requires a real,
// existing TeacherMatrix spreadsheet to point the canary at — reads its
// ID from a script property rather than inventing one, since a made-up
// ID would just make the canary fail for the wrong reason (Flow 1's
// commitRubricDraft step legitimately can't open a spreadsheet that
// doesn't exist).
//
// SET THIS ONCE BEFORE FIRST USE: PropertiesService script property
// CAS_CANARY_TEST_MATRIX_SS_ID — any real TeacherMatrix-shaped
// spreadsheet you're comfortable writing throwaway test rows into. A
// scratch copy of a real TeacherMatrix works fine; doesn't need to be
// attached to a real teacher's live one.
//
// The synthetic row uses a clearly-fake teacher email
// (canary-test@example.invalid — .invalid is the actual reserved TLD
// for exactly this purpose, never a deliverable address) so it's
// unmistakable in the sheet and impossible to confuse with a real
// submission.
//
// CONCURRENT-WRITE SAFETY: appends under a document lock rather than
// computing sheet.getLastRow() + 1 itself — RubricQueue is the same tab
// real teacher rubric submissions land on, so a canary run overlapping
// with real traffic is a real possibility, not a hypothetical one. See
// this file's own header for the full reasoning and precedent.
// -----------------------------------------------------------------------
function runFlow1Canary() {
  const cfg = getConfig_();
  const testMatrixSsId = PropertiesService.getScriptProperties().getProperty('CAS_CANARY_TEST_MATRIX_SS_ID');
  if (!testMatrixSsId) {
    const msg = 'CAS_CANARY_TEST_MATRIX_SS_ID script property not set — see this function\'s header comment.';
    console.error('[Canary:Flow1] ' + msg);
    return { ok: false, detail: msg };
  }

  const ss = SpreadsheetApp.openById(cfg.adminSsId);
  const sheet = ss.getSheetByName('RubricQueue');
  if (!sheet) {
    return { ok: false, detail: 'RubricQueue tab not found — run runFlowPreflightCheck() first.' };
  }

  const marker = 'canary-' + new Date().getTime();
  const row = [
    new Date(), 'canary-test@example.invalid', 'Canary Test Teacher', 'Canary Subject',
    'Canary Course', 'Standard',
    // A short, clean rubric text — realistic enough for the real
    // FLOW_1_SYSTEM_PROMPT to extract something structured from, not
    // testing prompt quality, just that the pipeline runs end to end.
    'Students will identify three components of a marketing funnel and explain how each ' +
      'connects to customer decision-making. (' + marker + ')',
    'CANARY-NO-TEMPLATE', // PromptTemplateID — Flow 1's Step 1 (Drive read) will fail to find
    // this, which is fine: it exercises the "Gemini gets no template
    // text" path, not a fully realistic run. See the closing notes for
    // why a fully realistic canary needs a real template doc ID too.
    testMatrixSsId,
    'PENDING_EXTRACTION',
  ];

  const lock = LockService.getDocumentLock();
  let newRowNum;
  try {
    lock.waitLock(15000);
  } catch (e) {
    const msg = 'Could not acquire document lock — another write is in progress. Try again shortly.';
    console.error('[Canary:Flow1] ' + msg);
    return { ok: false, detail: msg };
  }
  try {
    sheet.appendRow(row);
    newRowNum = sheet.getLastRow();
  } finally {
    lock.releaseLock();
  }
  console.log('[Canary:Flow1] Wrote synthetic row ' + newRowNum + ' (marker: ' + marker + '). Waiting for Flow 1...');

  // Poll every 15s for up to 3 minutes: a canary is one row run by hand,
  // so waiting on a Studio flow here is fine (unlike a per-row trigger).
  const maxAttempts = 12;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    Utilities.sleep(15000);
    const status = String(sheet.getRange(newRowNum, 10).getValue()).trim();
    if (status === 'COMPLETE' || status === 'EXTRACTION_ERROR' || status === 'STUDIO_TIMEOUT') {
      const result = {
        ok: status === 'COMPLETE',
        detail: 'Row ' + newRowNum + ' reached "' + status + '" after ~' + (attempt * 15) + 's.',
        rowNum: newRowNum,
        finalStatus: status,
      };
      console.log('[Canary:Flow1] ' + (result.ok ? 'PASS' : 'FAIL') + ' — ' + result.detail);
      return result;
    }
  }

  const timeoutResult = {
    ok: false,
    detail: 'Row ' + newRowNum + ' still "' + sheet.getRange(newRowNum, 10).getValue() +
      '" after 3 minutes — Flow 1 likely never picked it up. Check it\'s turned on in Studio ' +
      'and its trigger condition (Status = PENDING_EXTRACTION) is configured correctly.',
    rowNum: newRowNum,
  };
  console.error('[Canary:Flow1] FAIL (timeout) — ' + timeoutResult.detail);
  return timeoutResult;
}

function runFlow1CanaryNow() {
  const result = runFlow1Canary();
  SpreadsheetApp.getUi().alert((result.ok ? '✅ PASS: ' : '❌ FAIL: ') + result.detail);
}

// Blanks a canary's synthetic row after you've reviewed the result —
// not run automatically, since you may want to inspect the row (and
// whatever it wrote to the test TeacherMatrix) before it's gone.
//
// Clears the row's contents in place rather than deleting it — see
// this file's own header for why deleteRow() (which shifts every row
// below it up by one) is unsafe here now that 34_QueueWatchdog.js
// tracks rows by absolute position in its own state.
function cleanUpFlow1Canary(rowNum) {
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.adminSsId);
  const sheet = ss.getSheetByName('RubricQueue');
  const email = String(sheet.getRange(rowNum, 2).getValue());
  if (email.indexOf('canary-test@') !== 0) {
    throw new Error('Row ' + rowNum + ' does not look like a canary row (TeacherEmail: "' +
      email + '") — refusing to clear. Pass the exact rowNum runFlow1Canary() returned.');
  }
  sheet.getRange(rowNum, 1, 1, sheet.getLastColumn()).clearContent();
  console.log('[Canary:Flow1] Cleared row ' + rowNum + '.');
}

// =============================================================================
// runFlow2Canary — exercises the ENTIRE Apps Script half of Flow 2
// (37_FlowInputBuilder.js) end to end against this live deployment,
// with fully synthetic, self-provisioned fixtures.
//
// READ THIS FIRST — IT IS A DIFFERENT KIND OF CANARY THAN FLOW 1'S.
// runFlow1Canary() above waits on the real, live Studio flow and so
// proves Studio itself works. This one deliberately does NOT. It calls
// buildFlowInputRows() directly, then SIMULATES Studio's write (a
// canned Gemini output + ReadyStatus = EVALUATED), then calls
// harvestFlowInputResults() directly. A PASS here means every line of
// code cas-ccps owns in Flow 2 is correct; it says nothing whatsoever
// about whether the Studio flow is built, turned on, or wired to the
// right columns.
//
// That split is the point, not a shortcut. Flow 2's Studio side is now
// only four steps (trigger on FlowInput / Extract the doc / Ask Gemini /
// write the result back), and everything else is code. Proving the code
// half separately means that when the full chain misbehaves, the
// failure is unambiguously Studio's — no hunting across six tabs to
// work out which half broke.
//
// WHY THIS IS NOW POSSIBLE, WHEN THIS FILE'S HEADER USED TO SAY IT
// WASN'T: the old objection was that Flow 2 "read[s] and write[s] real
// student submission docs," needing a test-student fixture only the
// operator could set up. 37_FlowInputBuilder.js's redesign removes
// that: the whole lookup chain now runs in code, so the canary can
// create its OWN scratch student doc and its OWN scratch TeacherMatrix
// spreadsheet and trash both afterwards. Nothing belonging to a real
// student or a real teacher is read or written at any point.
//
// SAFETY — WHY THE SYNTHETIC STAGING ROW CANNOT LEAK INTO REAL
// PROCESSING: its QueueRowRef is the literal string 'CANARY', not a
// number. Both branches of 03_QueueBridge.js's backPropagateCompletions()
// gate on parseInt(queueRowRef) — `if (isNaN(rowNum) || rowNum < 2)
// continue` on the COMPLETE path, and the same !isNaN guard wrapping the
// whole ERROR_TIMEOUT path including its notifyTimeoutToTeacher_() call.
// A non-numeric ref therefore makes that function skip the row entirely
// on every path, so the canary can never close a real ReviewQueue row,
// never stamp a real Ledger row, and never send mail to the fake
// address. That is load-bearing: do not "tidy" QueueRowRef into a
// number.
//
// The live 1-minute buildFlowInputRows and 2-minute
// harvestFlowInputResults triggers may fire mid-canary. That's safe:
// both take the same document lock this function's callees take, so
// they serialize rather than interleave, the builder dedupes on
// StudentFileID + ConfigID so a concurrent run can't double-create, and
// harvest only ever touches rows at EVALUATED.
// =============================================================================
function runFlow2Canary() {
  const cfg = getConfig_();
  // Timestamp plus a random token, not the timestamp alone: two runs in the
  // same millisecond would otherwise share a ConfigID, a teacher address and
  // every derived marker, and the second would resolve against the first's
  // fixtures. Same "+ random token" shape _generateEvidenceId_()
  // (37b_Flow2Evidence.js) already uses for the same reason.
  const stamp = String(new Date().getTime()) + '-' +
    Utilities.getUuid().replace(/-/g, '').substring(0, 6).toUpperCase();
  const configId = 'VDOE-CANARY-' + stamp;
  // Per-run unique, deliberately. _fiFindMatrixSsId_ returns the FIRST
  // MatrixRegistry row matching a teacher email, so a fixed address would
  // make a second canary run resolve to the FIRST run's scratch matrix —
  // which has no row for the new ConfigID, failing the builder stage for a
  // reason that has nothing to do with the deployment. Plus-addressing keeps
  // the runs independent; .invalid is the reserved, never-deliverable TLD.
  const teacherEmail = 'canary-test+' + stamp + '@example.invalid';
  const studentEmail = 'canary-student@example.invalid';
  const stages = [];
  const record = function (label, ok, detail) {
    stages.push({ label: label, ok: ok, detail: detail || '' });
    console.log('[Canary:Flow2] ' + (ok ? 'PASS' : 'FAIL') + ' — ' + label +
                (detail ? ' — ' + detail : ''));
    return ok;
  };
  const fail = function (label, detail) {
    record(label, false, detail);
    return { ok: false, configId: configId, stages: stages, detail: detail };
  };

  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const staging = ss.getSheetByName(cfg.tabs.stagingPipeline);
  const ledger = ss.getSheetByName(cfg.tabs.ledger);
  const registry = ss.getSheetByName(cfg.tabs.matrixRegistry);
  if (!staging || !ledger || !registry) {
    return fail('Fixture tabs present',
      'STAGING_PIPELINE, Ledger or MatrixRegistry missing — run runFlowPreflightCheck() first.');
  }

  let scratchDocId = null;
  let scratchMatrixSsId = null;

  try {
    // ── Provision throwaway fixtures ───────────────────────────────────────
    const doc = DocumentApp.create('[CANARY] Flow 2 Student Doc ' + stamp);
    scratchDocId = doc.getId();
    doc.getBody().appendParagraph('── FEEDBACK ──');
    doc.getBody().appendParagraph(
      '[No feedback yet. Use 📊 AI Evaluation Panel → Run Assignment Check ' +
      'to request your first evaluation.]');
    doc.getBody().appendParagraph('── END FEEDBACK ──');
    doc.getBody().appendParagraph('── YOUR RESPONSE BEGINS HERE ──');
    doc.getBody().appendParagraph('This is a canary submission. Not a real student response.');
    doc.saveAndClose();

    const matrixSs = SpreadsheetApp.create('[CANARY] Flow 2 Teacher Matrix ' + stamp);
    scratchMatrixSsId = matrixSs.getId();
    const matrixSheet = matrixSs.getActiveSheet().setName('TeacherMatrix');
    matrixSheet.appendRow(TM_HEADERS.slice()); // 00_SharedConfig.js
    matrixSheet.appendRow([
      configId, 'Canary Unit', 'Tier 1 Core', 'Canary Coach',
      'Canary milestone one', 'Canary milestone two',
      'Canary milestone three', 'Canary milestone four',
      'Canary definition of done', teacherEmail, new Date(), 'LIVE',
      'CANARY-NO-TEMPLATE', 'Canary Subject', 'Canary Course',
      'CANARY-COMP-1', 'CANARY-COMP-2', 'CANARY-COMP-3', 'CANARY-COMP-4',
    ]);
    SpreadsheetApp.flush();
    record('Provisioned scratch doc + TeacherMatrix', true,
      'doc ' + scratchDocId + ', matrix ' + scratchMatrixSsId);

    // ── Seed the three rows the builder reads ─────────────────────────────
    const lock = LockService.getDocumentLock();
    try {
      lock.waitLock(15000);
    } catch (e) {
      return fail('Acquire document lock', 'Another write is in progress; try again shortly.');
    }
    let stagingRowNum;
    try {
      registry.appendRow(['Canary Test Teacher', teacherEmail, scratchMatrixSsId, new Date()]);

      const ledgerRow = new Array(19).fill('');
      ledgerRow[LEDGER.TIMESTAMP] = new Date();
      ledgerRow[LEDGER.GOOGLE_ID] = studentEmail;
      ledgerRow[LEDGER.CONFIG_ID] = configId;
      ledgerRow[LEDGER.FILE_ID] = scratchDocId;
      ledgerRow[LEDGER.STUDENT_NAME] = 'Canary Student';
      ledgerRow[LEDGER.TEACHER_NAME] = 'Canary Test Teacher';
      ledgerRow[LEDGER.TEACHER_EMAIL] = teacherEmail;
      ledgerRow[LEDGER.STATUS] = 'ACTIVE';
      ledgerRow[LEDGER.ADMIN_FILE_URL] =
        'https://docs.google.com/document/d/' + scratchDocId + '/edit';
      ledger.appendRow(ledgerRow);

      // QueueRowRef = 'CANARY' deliberately — see this function's header.
      staging.appendRow([new Date(), 'CANARY', scratchDocId, configId, teacherEmail, 'IN_PROCESS']);
      stagingRowNum = staging.getLastRow();
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }
    record('Seeded MatrixRegistry + Ledger + STAGING_PIPELINE rows', true,
      'staging row ' + stagingRowNum);

    // ── Stage 1: the builder's 3-hop resolution ───────────────────────────
    buildFlowInputRows();

    const fiSheet = ss.getSheetByName((cfg.tabs && cfg.tabs.flowInput) || 'FlowInput');
    if (!fiSheet) return fail('FlowInput tab created', 'buildFlowInputRows() did not create the tab.');

    const fiData = fiSheet.getDataRange().getValues();
    let fiRowNum = -1;
    for (let i = 1; i < fiData.length; i++) {
      if (String(fiData[i][FI.CONFIG_ID]).trim() === configId) { fiRowNum = i + 1; break; }
    }
    if (fiRowNum === -1) {
      return fail('Builder materialized a FlowInput row',
        'No row for ' + configId + '. Most likely a broken lookup hop — check the ' +
        'execution log for a "will retry next cycle" line naming which one, and run ' +
        'checkLedgerSchema() in case the Ledger columns have drifted.');
    }
    const fiRow = fiData[fiRowNum - 1];

    const expected = [
      [FI.STUDENT_FILE_ID, scratchDocId, 'StudentFileID'],
      [FI.TEACHER_EMAIL, teacherEmail, 'TeacherEmail'],
      [FI.STUDENT_EMAIL, studentEmail, 'StudentEmail'],
      [FI.STUDENT_DOC_URL, 'https://docs.google.com/document/d/' + scratchDocId + '/edit', 'StudentDocURL'],
      [FI.UNIT_NAME, 'Canary Unit', 'UnitName'],
      [FI.TIER, 'Tier 1 Core', 'Tier'],
      [FI.PERSONA, 'Canary Coach', 'Persona'],
      [FI.MILESTONE_1, 'Canary milestone one', 'Milestone1'],
      [FI.MILESTONE_4, 'Canary milestone four', 'Milestone4'],
      [FI.DEFINITION_OF_DONE, 'Canary definition of done', 'DefinitionOfDone'],
      [FI.MILESTONE_1_COMPETENCY_ID, 'CANARY-COMP-1', 'Milestone1CompetencyId'],
      [FI.MILESTONE_4_COMPETENCY_ID, 'CANARY-COMP-4', 'Milestone4CompetencyId'],
      [FI.READY_STATUS, 'READY', 'ReadyStatus'],
    ];
    const wrong = expected.filter(function (e) { return String(fiRow[e[0]]).trim() !== e[1]; });
    if (wrong.length > 0) {
      return fail('Every resolved FlowInput field is correct',
        wrong.map(function (e) {
          return e[2] + ' = "' + fiRow[e[0]] + '" (expected "' + e[1] + '")';
        }).join('; '));
    }
    record('Builder resolved all 3 hops into a correct FlowInput row', true, 'row ' + fiRowNum);

    // ── Simulate Studio ───────────────────────────────────────────────────
    // The run line echoes the row's own run key and prompt version, as
    // Studio's answer does: since 2026-11-19 (D19) the harvest holds back an
    // answer whose run key isn't its row's.
    const sentRun = FI_SENT_RUN_RE.exec(String(fiRow[FI.PROMPT_TEXT] || ''));
    const runInfo = JSON.stringify({ run: sentRun ? sentRun[1] : 'canary', prompt: sentRun ? sentRun[2] : 'canary', model: 'canary', received: 'YES' });
    const cannedOutput =
      'CANARY EVALUATION. This text stands in for a real Gemini response.\n' +
      '[SYSTEM: APPROVED]\n' +
      '[SCR_RATING: 3]\n' +
      // The run line (37, 2026-11-16): recorded, then stripped.
      '[RUN_INFO: ' + runInfo + ']\n' +
      // Every milestone MET: an untiered APPROVED needs that (37's
      // _fiCheckResultShape_), or the harvest sets the result aside.
      '[MILESTONE_OUTCOMES: {"1":"MET","2":"MET","3":"MET","4":"MET"}]';
    fiSheet.getRange(fiRowNum, FI.GEMINI_FULL_OUTPUT + 1).setValue(cannedOutput);
    fiSheet.getRange(fiRowNum, FI.READY_STATUS + 1).setValue('EVALUATED');
    SpreadsheetApp.flush();
    record('Simulated Studio\'s write (GeminiFullOutput + EVALUATED)', true,
      'NOT a test of Studio itself — see this function\'s header');

    // ── Stage 2: the harvest ──────────────────────────────────────────────
    harvestFlowInputResults();

    // With FEEDBACK_AS_COMMENT on (00) the feedback is a comment on the doc,
    // so the same content checks run on the comments instead.
    const inComments = feedbackAsCommentFor_(configId);
    const docText = inComments
      ? _canaryCommentText_(scratchDocId)
      : DocumentApp.openById(scratchDocId).getBody().getText();
    if (inComments && !/RESULT:/i.test(docText)) {
      return fail('Harvest posted the feedback as a comment on the student doc',
        'No comment with a RESULT line on the scratch doc (FEEDBACK_AS_COMMENT is on).');
    }
    if (!inComments && docText.indexOf('── END EVALUATION ──') === -1) {
      return fail('Harvest wrote the feedback block into the student doc',
        'No "END EVALUATION" marker found. 03_QueueBridge.js\'s appendNextSteps_() ' +
        'matches on that exact U+2500 marker, so its absence would also break next-steps.');
    }
    if (!/your work meets the standard/i.test(docText)) {
      return fail('Feedback block reflects the APPROVED compliance stamp',
        'Result line missing or wrong for [SYSTEM: APPROVED].');
    }
    if (docText.indexOf('[MILESTONE_OUTCOMES:') !== -1) {
      return fail('Machine-readable outcomes line stripped before the student sees it',
        'The [MILESTONE_OUTCOMES: ...] line reached the document body.');
    }
    if (docText.indexOf('[RUN_INFO:') !== -1) {
      return fail('Run line stripped before the student sees it',
        'The [RUN_INFO: ...] line reached the student.');
    }
    if (docText.indexOf('[SCR_RATING: 3]') === -1) {
      return fail('SCR-rating line preserved in the doc',
        '04_Form2_TurnInGate.js\'s extractScrRating_() reads that line out of the ' +
        'doc at turn-in time — stripping it would silently lose the rating.');
    }
    record('Harvest wrote correct, correctly-filtered feedback ' +
      (inComments ? 'as a comment on the doc' : 'into the doc'), true);

    const evidenceSheet = ss.getSheetByName((cfg.tabs && cfg.tabs.competencyEvidence) || 'CompetencyEvidence');
    if (!evidenceSheet) return fail('CompetencyEvidence tab exists', 'Harvest did not self-heal the tab.');
    const evidence = evidenceSheet.getDataRange().getValues();
    const canaryEvidence = evidence.filter(function (r) {
      return String(r[5]).trim() === configId; // config_id is column 6 (index 5)
    });
    if (canaryEvidence.length !== 4) {
      return fail('Four CompetencyEvidence rows written (one per competency)',
        'Found ' + canaryEvidence.length + '. All four competencies had both a competency ID ' +
        'and a valid outcome, so all four should have been written.');
    }
    const outcomes = canaryEvidence.map(function (r) { return String(r[4]).trim(); }).sort();
    if (outcomes.join(',') !== 'MET,MET,MET,MET') {
      return fail('Competency outcomes parsed correctly onto the evidence rows',
        'Got: ' + outcomes.join(','));
    }
    record('CompetencyEvidence: 4 rows with correctly parsed outcomes', true);

    const stagingStatus = String(staging.getRange(stagingRowNum, STG_STATUS + 1).getValue()).trim();
    if (stagingStatus !== 'COMPLETE') {
      return fail('STAGING_PIPELINE row marked COMPLETE',
        'Status is "' + stagingStatus + '". Without this, backPropagateCompletions() never ' +
        'closes the loop for a real submission.');
    }
    record('STAGING_PIPELINE row flipped to COMPLETE', true, 'row ' + stagingRowNum);

    const finalFiStatus = String(fiSheet.getRange(fiRowNum, FI.READY_STATUS + 1).getValue()).trim();
    if (finalFiStatus !== 'HARVESTED') {
      return fail('FlowInput row marked HARVESTED',
        'Status is "' + finalFiStatus + '" — the row would be reprocessed on the next cycle.');
    }
    record('FlowInput row flipped to HARVESTED', true, 'row ' + fiRowNum);

    console.log('[Canary:Flow2] ✅ ALL ' + stages.length + ' STAGES PASSED. The Apps Script ' +
                'half of Flow 2 is working end to end. Studio itself is still unverified — ' +
                'build the four-step flow and watch a real submission for that.');
    console.log('[Canary:Flow2] Run cleanUpFlow2Canary(\'' + configId + '\') when you\'re done ' +
                'inspecting, to clear the synthetic rows and trash the scratch files.');

    return {
      ok: true,
      configId: configId,
      stages: stages,
      scratchDocId: scratchDocId,
      scratchMatrixSsId: scratchMatrixSsId,
      detail: 'All ' + stages.length + ' stages passed.',
    };

  } catch (err) {
    console.error('[Canary:Flow2] Threw: ' + err.message);
    return {
      ok: false, configId: configId, stages: stages,
      scratchDocId: scratchDocId, scratchMatrixSsId: scratchMatrixSsId,
      detail: 'Threw: ' + err.message + ' — run cleanUpFlow2Canary(\'' + configId +
        '\') to remove whatever was seeded before the failure.',
    };
  }
}

function runFlow2CanaryNow() {
  const result = runFlow2Canary();
  const failed = result.stages ? result.stages.filter(function (s) { return !s.ok; }) : [];
  SpreadsheetApp.getUi().alert(
    (result.ok ? '✅ PASS — ' : '❌ FAIL — ') + result.detail +
    (failed.length ? '\n\nFirst failure: ' + failed[0].label + '\n' + failed[0].detail : '') +
    '\n\nThis tests the Apps Script half of Flow 2 only, not Studio.' +
    '\n\nClean up with: cleanUpFlow2Canary(\'' + result.configId + '\')'
  );
}

// Clears everything a Flow 2 canary run seeded and trashes its scratch
// files. Not automatic — you may want to look at what it wrote first.
//
// Pass the configId runFlow2Canary() returned. Omit it to clean up every
// canary run's leftovers at once (any row whose ConfigID starts with
// 'VDOE-CANARY-'), which is what you want after a run that threw partway.
//
// Clears row contents in place rather than deleting rows — same reason
// cleanUpFlow1Canary() does: deleteRow() shifts every row below it up by
// one, and 34_QueueWatchdog.js tracks rows by absolute position in its own
// state. Refuses to touch any row that doesn't carry a canary marker.
function cleanUpFlow2Canary(configId) {
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const prefix = 'VDOE-CANARY-';
  const matches = function (v) {
    const s = String(v).trim();
    return configId ? s === configId : s.indexOf(prefix) === 0;
  };
  let cleared = 0;

  const clearRowsWhere = function (tabName, keyIndex) {
    const sheet = ss.getSheetByName(tabName);
    if (!sheet || sheet.getLastRow() < 2) return;
    const data = sheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      if (matches(data[i][keyIndex])) {
        sheet.getRange(i + 1, 1, 1, sheet.getLastColumn()).clearContent();
        cleared++;
      }
    }
  };

  clearRowsWhere(cfg.tabs.stagingPipeline, STG_CONFIG_ID);
  clearRowsWhere(cfg.tabs.ledger, LEDGER.CONFIG_ID);
  clearRowsWhere((cfg.tabs && cfg.tabs.flowInput) || 'FlowInput', FI.CONFIG_ID);
  clearRowsWhere((cfg.tabs && cfg.tabs.competencyEvidence) || 'CompetencyEvidence', 5);

  // MatrixRegistry is keyed by teacher, not ConfigID — match the fake
  // address family instead, and only ever that. Prefix + suffix rather than
  // an exact string because runFlow2Canary() plus-addresses each run
  // (canary-test+<stamp>@example.invalid) to keep runs independent; both
  // halves must match, so no real address can ever be caught by this.
  const registry = ss.getSheetByName(cfg.tabs.matrixRegistry);
  const scratchIds = [];
  if (registry && registry.getLastRow() >= 2) {
    const data = registry.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      const email = String(data[i][1]).trim();
      const isCanaryTeacher = email.indexOf('canary-test') === 0 &&
        email.lastIndexOf('@example.invalid') === email.length - '@example.invalid'.length;
      if (isCanaryTeacher) {
        const id = String(data[i][2]).trim();
        if (id) scratchIds.push(id);
        registry.getRange(i + 1, 1, 1, registry.getLastColumn()).clearContent();
        cleared++;
      }
    }
  }

  scratchIds.forEach(function (id) {
    try {
      DriveApp.getFileById(id).setTrashed(true);
      console.log('[Canary:Flow2] Trashed scratch TeacherMatrix ' + id + '.');
    } catch (e) {
      console.log('[Canary:Flow2] Could not trash ' + id + ': ' + e.message);
    }
  });

  console.log('[Canary:Flow2] Cleared ' + cleared + ' synthetic row(s).');
  // The fixture's row (39's installFlow2Fixture: StagingRowRef FIXTURE) is
  // not a canary row, so it stays; say so, and how to clear it (2026-11-15).
  const fixtures = flow2FixtureRows_(ss);
  if (fixtures) {
    console.log('[Canary:Flow2] FlowInput still has ' + fixtures + ' Flow 2 fixture row(s) from ' +
                'installFlow2Fixture(). Not a canary row, so left alone: run removeFlow2Fixture() ' +
                'once Flow 2 is built.');
  }
  console.log('[Canary:Flow2] The scratch student doc is named "[CANARY] Flow 2 Student Doc …" ' +
              'in your Drive — trash it by hand, or pass its ID to ' +
              'DriveApp.getFileById(id).setTrashed(true).');
  return { cleared: cleared, trashed: scratchIds, fixtureRowsLeft: fixtures };
}

// =============================================================================
// EXTENDING THE CANARY PATTERN TO FLOWS 3-5
//
// Each needs a real test fixture only you can provide, not something
// safe to invent:
//   - Flow 1 (built above): a scratch TeacherMatrix-shaped spreadsheet.
//     Fully realistic testing also wants a real Drive doc ID for
//     PromptTemplateID — CANARY-NO-TEMPLATE above deliberately tests the
//     "template not found" path instead, which still proves the flow
//     fires and Step 4 marks something, just not the full happy path.
//   - Flow 2 (built above): needs no operator-provided fixture at all
//     any more. 37_FlowInputBuilder.js moved the whole lookup chain into
//     code, so runFlow2Canary() provisions its own scratch doc and
//     scratch TeacherMatrix. The tradeoff is that it verifies the code
//     half only and stubs Studio out — see its own header.
//   - Flow 3 and Flow 5: a real Drive folder tree matching Flow 3's
//     expected structure, and — this is the one that needs a genuine
//     answer, not a workaround — a real Google account to share the
//     generated doc with. A synthetic email won't work here the way it
//     does for Flow 1's TeacherEmail column, because Flow 3 actually
//     calls DriveApp.addEditor() with it.
//   - Flow 4: a real WarmUpQueue row already at DELIVERED, with a real
//     doc containing a real student response in Zone 2.
//
// The shape to follow once those exist: write a synthetic row with a
// clear marker (same canary-test@example.invalid / timestamp-marker
// convention as Flow 1's), poll the same way runFlow1Canary() does,
// check for whichever terminal statuses that flow can produce, clean up
// the same way. Nothing about the polling/reporting mechanics above is
// Flow-1-specific — only the row shape and the fixture requirements are.
// =============================================================================

// The text of every comment on a doc, joined, for the Flow 2 canary's checks
// when feedback goes in comments. "" if the Drive service can't list them.
function _canaryCommentText_(fileId) {
  try {
    const res = Drive.Comments.list(fileId, { fields: "comments(content)", pageSize: 20 });
    return ((res && res.comments) || []).map(function (c) { return c.content || ""; }).join("\n");
  } catch (e) {
    Logger.log("[Canary] Could not list comments: " + e.message);
    return "";
  }
}

// =============================================================================
// showSetupStatus — what is on in this Central Ledger (2026-10-27).
// Read-only. One line per expected trigger (installed, run by the Ledger
// cycle, or missing with the function that installs it), any trigger this
// list doesn't know, each switch as this project resolves it, and the
// row counts of the tabs the weekly runs fill. Built after 29's and 30's
// weekly runs turned out never to have been installed: an installer hidden
// from the Run dropdown, and nothing that listed what should be running.
// Since 2026-11-08 (packaging step 2) it ends with the SETUP CHECKLIST:
// cas-ccps/docs/SETUP_GUIDE.md's steps as far as this project can check
// them, each line OK or MISSING with the guide's step number.
// Logs names, values of non-secret switches, "set"/"not set" for keys and
// URLs, and counts only: no student data, IDs or secrets.
// =============================================================================
const SETUP_STATUS_TRIGGERS = [
  { fn: "updateAllStudentProfiles",      installer: "installWarmUpTriggers()",            what: "Warm-ups, 3:00 a.m.: profiles" },
  { fn: "runWarmUpEvaluation",           installer: "installWarmUpTriggers()",            what: "Warm-ups, 3:15 a.m.: scoring" },
  { fn: "buildWarmUpQueues",             installer: "installWarmUpTriggers()",            what: "Warm-ups, 3:30 a.m.: the next warm-ups" },
  { fn: "buildUpcomingLessons",          installer: "installLessonPlanTrigger()",         what: "Lessons, 2 a.m.: upcoming lesson plans" },
  { fn: "runLessonRollout",              installer: "installLessonRolloutTrigger()",      what: "Lessons, 9 p.m.: the nightly rollout" },
  { fn: "runMorningCheck",               installer: "installMorningCheckTrigger()",       what: "School days, 6:15 a.m.: today's agenda and warm-ups, made if missing; the morning notice" },
  { fn: "runAfternoonNotice",            installer: "installAfternoonNoticeTrigger()",    what: "School days, 3:45 p.m.: the afternoon notice" },
  { fn: "runWeeklyStudentAggregation_",  installer: "setupStudentContextDocs()",          what: "Weekly: Student Context docs" },
  { fn: "runWeeklySCRSuggestionUpdate_", installer: "setupCompetencySuggestions()",       what: "Weekly: competency suggestions" },
  { fn: "syncArtifactCompetencies",      installer: "installArtifactSyncTrigger()",       what: "Daily: artifact competency sync" },
  { fn: "reportDeployVersion",           installer: "installDeployVersionReportTrigger()", what: "Every 6 hours: deployed version" },
];

// Not listed: autoHealthAlert (retired 2026-11-20; the overnight run in 34c
// does its checks and archiving; a leftover trigger removes itself).
// Not listed: runWeeklyParentReportPrep. ⚙ Settings' "Parent reports ready
// on Fridays" installs it in the Teacher Dashboard's project (07); one here
// shows under "Other triggers".

// Script Properties whose value is safe to log, with what blank means.
const SETUP_STATUS_SWITCHES = [
  { key: "M2_ENABLED",           unset: "false (warm-ups off)" },
  { key: "AI_FLOWS_LIVE",        unset: "false" },
  { key: "CAS_WATCHDOG_DRY_RUN", unset: "dry run (reports stuck rows, times out none)" },
  { key: "CURRENT_TERM",         unset: "from the marking period dates" },
];
// Present or not; never the value.
const SETUP_STATUS_SECRETS = ["GEMINI_API_KEY", "CAS_CHAT_WEBHOOK_URL",
  "ADMIN_NOTIFY_EMAIL", "TEACHER_EMAIL", "TEACHER_FOLDER_ID", "ADMIN_ROOT_FOLDER_ID", "DEPLOY_DRIFT_GITHUB_TOKEN"];

function showSetupStatus() {
  const status = setupStatus_();
  status.lines.forEach(function (l) { Logger.log(l); });
  return status;
}

// The status itself, unlogged: afterPush() (35b) reads it. Writes nothing.
function setupStatus_() {
  const props = PropertiesService.getScriptProperties();
  const all = props.getProperties();
  const lines = [];
  const missing = [];

  // Triggers.
  const handlers = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
  const count = function (fn) { return handlers.filter(function (h) { return h === fn; }).length; };
  const cycleOn = count(LC_TRIGGER_FN) > 0;
  const cycleJobs = cycleOn ? lcRecordedJobs_(props) : [];
  lines.push("TRIGGERS");
  lines.push("  " + (cycleOn ? "on " : "OFF") + "  Ledger cycle (" + LC_TRIGGER_FN + "), every minute" +
    (cycleOn ? "" : ": run installLedgerCycle()") + (count(LC_TRIGGER_FN) > 1 ? " [installed " + count(LC_TRIGGER_FN) + " times]" : ""));
  if (!cycleOn) missing.push("installLedgerCycle()");
  // Each job's run time (64's LEDGER_CYCLE_TIMING, 2026-11-14): whether the
  // cycle is putting jobs off, and which job costs the time.
  let timing = null;
  try { timing = lcTimingReport_(props); } catch (e) { timing = null; }
  LC_JOBS.forEach(function (j) {
    const own = count(j.fn);
    const inCycle = cycleJobs.indexOf(j.fn) !== -1;
    let state;
    if (inCycle && own) state = "on   " + j.fn + ": in the cycle AND its own trigger, so it runs twice";
    else if (inCycle) {
      state = "on   " + j.fn + ": in the cycle, every " + lcJobEvery_(j.fn, props) + " min" +
        (timing ? " (" + timing.jobs[j.fn] + ")" : "");
    }
    else if (own) state = "on   " + j.fn + ": its own trigger";
    else state = "OFF  " + j.fn + ": not in the cycle and no trigger";
    lines.push("  " + state);
  });
  if (cycleOn && timing) {
    lines.push("  " + timing.cycle);
    // The day at this rate, flagged over half (WARN) or 80% (ALERT) of the
    // daily trigger time (2026-11-15), and how the checks decide.
    lines.push("  " + timing.projection);
    if (timing.base) lines.push("  " + timing.base);
    lines.push("  " + timing.schedule);
    lines.push("  " + timing.gates);
  }
  // The onChange probe (64, 2026-11-15): optional, never "missing".
  const probes = count(LC_PROBE_FN);
  lines.push("  " + (probes ? "on " : "off") + "  onChange probe (" + LC_PROBE_FN + "), optional" +
    (probes ? ": reportLedgerChangeProbe() prints its log" : ": installLedgerChangeProbe() logs whether Studio's writes fire onChange"));
  const expected = { };
  expected[LC_TRIGGER_FN] = true;
  expected[LC_PROBE_FN] = true;
  LC_JOBS.forEach(function (j) { expected[j.fn] = true; });
  SETUP_STATUS_TRIGGERS.forEach(function (t) {
    expected[t.fn] = true;
    const n = count(t.fn);
    lines.push("  " + (n ? "on " : "OFF") + "  " + t.what + " (" + t.fn + ")" +
      (n ? (n > 1 ? " [installed " + n + " times]" : "") : ": run " + t.installer));
    if (!n && missing.indexOf(t.installer) === -1) missing.push(t.installer);
  });
  // The rollout's catch-up (58): a one-off trigger a run that stopped short
  // schedules, so never "missing". Named here; it used to show under
  // "Other triggers" (10-29 handoff).
  expected[ROLLOUT_CATCHUP_FN] = true;
  let catchUpState = {};
  try { catchUpState = JSON.parse(props.getProperty(ROLLOUT_CATCHUP_PROP) || "{}"); } catch (e) { catchUpState = {}; }
  const catchUpToday = catchUpState.day === localYmd_(new Date()) ? Number(catchUpState.count) || 0 : 0;
  lines.push("  " + (count(ROLLOUT_CATCHUP_FN) ? "pending  " : "none     ") +
    "Lessons: rollout catch-up (" + ROLLOUT_CATCHUP_FN + "), one-off, " + catchUpToday + " of at most " +
    ROLLOUT_CATCHUP_MAX + " today" + (count(ROLLOUT_CATCHUP_FN) ? "" : "; scheduled only when the nightly rollout stops short"));
  const other = handlers.filter(function (h, i) { return !expected[h] && handlers.indexOf(h) === i; });
  if (other.length) lines.push("  Other triggers: " + other.join(", "));

  // Switches.
  lines.push("SWITCHES (Script Properties here)");
  SETUP_STATUS_SWITCHES.forEach(function (s) {
    const v = String(all[s.key] || "").trim();
    lines.push("  " + s.key + " = " + (v || "(unset) → " + s.unset));
  });
  SETUP_STATUS_SECRETS.forEach(function (k) {
    lines.push("  " + k + ": " + (String(all[k] || "").trim() ? "set" : "not set"));
  });
  lines.push("⚙ SETTINGS (as this project reads them)");
  let resolved = { values: {}, sources: {} };
  try { resolved = _resolveConfigValues_(); } catch (e) { lines.push("  unreadable: " + e.message); }
  DASHBOARD_SETTING_KEYS.forEach(function (k) {
    const v = String(resolved.values[k] || "").trim();
    lines.push("  " + k + " = " + (v || "(off)") + (v ? "  <- " + (resolved.sources[k] || "?") : ""));
  });
  // The turn-in code's switch (71/72, D17): read like the settings above,
  // set in the Script Properties or the _CONFIG tab, not in ⚙ Settings.
  const turnIn = String(resolved.values.TURN_IN_CODE_COURSES || "").trim();
  lines.push("  TURN_IN_CODE_COURSES = " + (turnIn || "(off: no turn-in codes, Flow 6 sends nothing)") +
    (turnIn ? "  <- " + (resolved.sources.TURN_IN_CODE_COURSES || "?") : ""));
  // Studio's daily run quota (69b): reportEvaluationHealth() measures runs
  // per day against it.
  const runLimit = String(resolved.values.STUDIO_DAILY_RUN_LIMIT || "").trim();
  lines.push("  STUDIO_DAILY_RUN_LIMIT = " + (runLimit || "(not set: copy it from Workspace Studio's quota page)") +
    (runLimit ? "  <- " + (resolved.sources.STUDIO_DAILY_RUN_LIMIT || "?") : ""));
  // The Ledger cycle's settings (64): a Script Property here or a _CONFIG
  // row (2026-11-15), the property first.
  lcSettingLines_(props).forEach(function (l) { lines.push("  " + l); });

  // Tabs the weekly runs fill.
  lines.push("TABS (rows below the header)");
  try {
    const cfg = getConfig_();
    const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
    [cfg.tabs.studentDocRegistry, cfg.tabs.competencyEvidence, cfg.tabs.scrSuggestions,
      cfg.tabs.scrDecisionLog].forEach(function (name) {
      const sh = name ? ss.getSheetByName(name) : null;
      lines.push("  " + name + ": " + (sh ? Math.max(0, sh.getLastRow() - 1) : "MISSING"));
    });
    // Flow 2 writing one answer into several rows (37, 2026-11-15).
    const dup = flow2DuplicateWriteLine_(ss);
    if (dup) lines.push("  WARN " + dup);
    // What runs Flow 2 (39b, 2026-11-16): the operator's StudioConfig record,
    // and the daily drift probe.
    const studio = studioConfigLine_(ss);
    if (studio) lines.push("  WARN " + studio);
    const drift = flow2DriftLine_(ss);
    if (drift) lines.push("  WARN " + drift);
    // The Flow 2 fixture row (39), still in FlowInput once Flow 2 answers.
    const fixtures = flow2FixtureRows_(ss);
    if (fixtures) {
      lines.push("  NOTE FlowInput still has " + fixtures + " Flow 2 fixture row(s) (installFlow2Fixture): " +
        "removeFlow2Fixture() clears them once Flow 2 is built (cleanUpFlow2Canary() clears canary rows only).");
    }
  } catch (e) {
    lines.push("  unreadable: " + e.message);
  }

  // The setup checklist (packaging step 2): the guide's steps, as far as
  // this project can see them.
  const checklist = setupChecklist_(all, resolved, handlers, cycleJobs);
  lines.push("SETUP CHECKLIST (cas-ccps/docs/SETUP_GUIDE.md; [n] is the guide's step)");
  checklist.forEach(function (c) {
    lines.push("  " + (c.ok ? "OK     " : c.optional ? "OPTIONAL" : "MISSING") + " [" + c.step + "] " + c.item + (c.ok ? "" : ": " + c.fix));
  });
  const notChecked = SETUP_CHECKLIST_NOT_HERE.map(function (n) { return "[" + n.step + "] " + n.item; });
  lines.push("  Not checked from this project: " + notChecked.join("; "));

  lines.push(missing.length ? "TO TURN ON: " + missing.join(", ") : "Every expected trigger is installed.");
  return { lines: lines, missing: missing, checklist: checklist,
    level: cycleOn && timing ? timing.level : "", projection: cycleOn && timing ? timing.projection : "" };
}

// =============================================================================
// The setup checklist (packaging step 2, 2026-11-08). One line per thing
// cas-ccps/docs/SETUP_GUIDE.md's steps leave behind in the Central Ledger,
// OK or MISSING, with the step's number and what to run. Read-only, like the
// rest of showSetupStatus(): tab names, row counts, set/not set, never a
// value of an ID, address or URL. The guide's step numbers live here and in
// the guide; tests/cas-ccps/setup-status.test.js checks the two agree.
// =============================================================================

// Tabs, in guide order. `rows`: the tab must also have rows below its header.
// Names as the code that makes each tab spells them (getConfig_().tabs,
// FLOW_PROMPT_TAB in 40, FBS_TAB in 42, TABS.lessonSchedule and
// TABS.canvasSectionMap in 00, CONFIG_TAB_NAME in 00); the test pins them to those constants.
const SETUP_CHECKLIST_TABS = [
  { step: 2, tab: "Ledger",             fix: "run the Unified Manual's setup wizard (⚙️ Assignment System menu)" },
  { step: 2, tab: "ReviewQueue",        fix: "run the Unified Manual's setup wizard" },
  { step: 2, tab: "STAGING_PIPELINE",   fix: "run the Unified Manual's setup wizard" },
  { step: 2, tab: "RubricQueue",        fix: "run the Unified Manual's setup wizard" },
  { step: 2, tab: "MatrixRegistry",     fix: "run the Unified Manual's setup wizard" },
  { step: 4, tab: "_CONFIG",            fix: "run the Unified Manual's setup wizard (it seeds _CONFIG), or seedLedgerConfigTab() there" },
  { step: 6, tab: "LessonContext",      fix: "run runModule2Setup() in the Unified Manual's editor" },
  { step: 6, tab: "CompetencyRegistry", fix: "run importCourseData() here", rows: true },
  { step: 6, tab: "AlignmentLog",       fix: "run runModule2Setup() in the Unified Manual's editor" },
  { step: 6, tab: "StudentProfiles",    fix: "run runModule2WarmUps() in the Unified Manual's editor" },
  { step: 6, tab: "WarmUpQueue",        fix: "run runModule2WarmUps() in the Unified Manual's editor" },
  { step: 6, tab: "ClassSchedule",      fix: "enter the block schedule in runModule2WarmUps()", rows: true },
  { step: 6, tab: "PacingGuide",        fix: "run importCourseData() here", rows: true },
  { step: 6, tab: "CompetencyRubrics",  fix: "run importCourseData() here", rows: true },
  { step: 8, tab: "FlowPrompts",        fix: "run syncFlowPromptsToSheet()" },
  { step: 8, tab: "FlowBuildSpec",      fix: "run syncFlowBuildSpec()" },
  { step: 9, tab: "LessonSchedule",     fix: "run seedLessonSchedule() and type the start dates", rows: true },
  { step: 9, tab: "CanvasSectionMap",   fix: "run prepareRosterSections() and put each section's period in it", rows: true },
];

// Settings, as this project resolves them (Script Property, the _CONFIG tab,
// what run.js built in). `prop`: a Script Property here, since files read it directly.
const SETUP_CHECKLIST_SETTINGS = [
  { step: 4, key: "ADMIN_ROOT_FOLDER_ID",  fix: "set it on the _CONFIG tab (the wizard wrote it in the Unified Manual)" },
  { step: 4, key: "ADMIN_NOTIFY_EMAIL",    fix: "set it on the _CONFIG tab" },
  { step: 4, key: "MASTER_STUDENT_TEMPLATE_ID", fix: "kos push builds it in; without the installer, put the student template Doc's ID on the _CONFIG tab (unset, no student doc can be made)" },
  { step: 4, key: "TEACHER_EMAIL",         fix: "🏁 Finish Setup (step 7) sets it; by hand, a Script Property here, exactly the ClassSchedule teacher_email", prop: true },
  { step: 4, key: "TEACHER_NAME",          fix: "🏁 Finish Setup (step 7) asks for it; by hand, a Script Property here", prop: true },
  { step: 4, key: "MARKING_PERIOD_ENDS",   fix: "optional: on the _CONFIG tab, or in the Teacher Dashboard's ⚙ Settings, if your marking periods aren't the built-in ones", optional: true },
  { step: 4, key: "SUPPORT_CONTACT",       fix: "optional: on the _CONFIG tab, who helps with this copy of KOS (a name or an address); leave it out if that's you", optional: true },
  { step: 5, key: "TEACHER_DASHBOARD_URL", fix: "kos push makes the address and builds it in (run it once more if this push was the dashboard's first); without the installer, a Script Property here" },
  { step: 5, key: "STUDENT_DASHBOARD_URL", fix: "kos push makes the address and builds it in; without the installer, put it on the _CONFIG tab",
    form: /^https:\/\/script\.google\.com\/a\/macros\//, // a student's doc uses no other (01's isSchoolServiceUrl_)
    badForm: "a student's doc uses only the school-account form, https://script.google.com/a/macros/<your domain>/s/<id>/exec. With the installer, delete the one typed here or on the _CONFIG tab: kos push builds the right one in" },
];

// What a guide step needs that this project can't see.
const SETUP_CHECKLIST_NOT_HERE = [
  { step: 1, item: "clasp, Node and the checkout (tools/clasp-sync/sync.js)" },
  { step: 3, item: "the other projects' pushes (node run.js --verify for the web apps)" },
  { step: 4, item: "each other project's settings (showConfigSources() there)" },
  { step: 8, item: "Flow 1 (writes the teacher's TeacherMatrix sheet) and the Family Mail flow (its own project)" },
];

// The guide's step for the triggers.
const SETUP_CHECKLIST_TRIGGER_STEP = 7;
// Cycle jobs the guide's step 7 needs, with their installer. The three
// intake jobs had none before 2026-11-08 (added in the Triggers panel).
const SETUP_CHECKLIST_CYCLE_JOBS = [
  { fn: "bridgeQueue",              installer: "installIntakeTriggers()" },
  { fn: "runStagingTurnstile",      installer: "installIntakeTriggers()" },
  { fn: "backPropagateCompletions", installer: "installIntakeTriggers()" },
  { fn: "buildFlowInputRows",       installer: "installFlowInputTriggers()" },
  { fn: "harvestFlowInputResults",  installer: "installFlowInputTriggers()" },
  { fn: "buildWarmUpFlowInputs",    installer: "installWarmUpFlowTriggers()" },
  { fn: "harvestWarmUpFlowReturns", installer: "installWarmUpFlowTriggers()" },
  { fn: "registerDeliveredWarmUps", installer: "installRegistrationTrigger()" },
  { fn: "runQueueWatchdog",         installer: "installQueueWatchdogTrigger()" },
];

function setupChecklist_(all, resolved, handlers, cycleJobs) {
  const out = [];
  const add = function (step, ok, item, fix, optional) {
    out.push({ step: step, ok: !!ok, item: item, fix: fix, optional: !!optional });
  };
  const values = (resolved && resolved.values) || {};
  const has = function (fn) { return handlers.indexOf(fn) !== -1; };
  const runs = function (fn) { return has(fn) || (has(LC_TRIGGER_FN) && cycleJobs.indexOf(fn) !== -1); };

  let ss = null;
  try { ss = SpreadsheetApp.openById(getConfig_().ledgerSsId); } catch (e) { ss = null; }
  const rowsIn = function (name) {
    const sh = ss ? ss.getSheetByName(name) : null;
    return sh ? Math.max(0, sh.getLastRow() - 1) : -1; // -1: no tab
  };

  // Tabs from steps 2, 4, 6, 8 and 9 are interleaved with settings below in
  // step order, so the list reads like the guide.
  const tabLine = function (t) {
    const n = rowsIn(t.tab);
    if (n < 0) add(t.step, false, "Tab " + t.tab, ss ? t.fix : "the Ledger can't be opened (step 4: CENTRAL_LEDGER_SS_ID)");
    else if (t.rows && n === 0) add(t.step, false, "Tab " + t.tab + " has rows", t.fix);
    else add(t.step, true, "Tab " + t.tab + (t.rows ? " (" + n + " rows)" : ""), "");
  };
  const settingLine = function (s) {
    const v = String((s.prop ? all[s.key] : values[s.key]) || "").trim();
    const bad = !!(v && s.form && !s.form.test(v));
    add(s.step, v !== "" && !bad, s.key + (bad ? " is not in the form it needs" : v ? " set" : ""), bad ? s.badForm : s.fix, s.optional);
  };
  const byStep = function (step) {
    SETUP_CHECKLIST_TABS.filter(function (t) { return t.step === step; }).forEach(tabLine);
    SETUP_CHECKLIST_SETTINGS.filter(function (s) { return s.step === step; }).forEach(settingLine);
  };

  byStep(2);

  // Step 4: the Ledger ID resolves (getConfig_() throws without it).
  add(4, !!values.CENTRAL_LEDGER_SS_ID, "CENTRAL_LEDGER_SS_ID resolves" + (values.CENTRAL_LEDGER_SS_ID ? " (" + (resolved.sources.CENTRAL_LEDGER_SS_ID || "?") + ")" : ""),
    "set it as a Script Property here, or check this sheet's _CONFIG tab says SYSTEM_ROLE = CENTRAL_LEDGER");
  byStep(4);
  // Typed but not readable (87b): the run would go on with the built-in school.
  const unread = settingProblems_({ values: values, sources: (resolved && resolved.sources) || {} });
  unread.forEach(function (p) { add(4, false, p.key + " can be read", settingProblemLine_(p, "Central Ledger project")); });
  if (!unread.length) add(4, true, "The school settings can be read", "");
  byStep(5);

  byStep(6);
  add(6, String(all.M2_ENABLED || "").trim().toLowerCase() === "true", "M2_ENABLED = true here",
    "set the Script Property here (the Module 2 wizard sets it only in the Unified Manual)");

  // Step 7: triggers.
  const T = SETUP_CHECKLIST_TRIGGER_STEP;
  add(T, has(LC_TRIGGER_FN), "Ledger cycle (" + LC_TRIGGER_FN + ")", "run installLedgerCycle() after the jobs below have triggers");
  SETUP_CHECKLIST_CYCLE_JOBS.forEach(function (j) {
    add(T, runs(j.fn), "Job " + j.fn, "run " + j.installer + ", then installLedgerCycle()");
  });
  SETUP_STATUS_TRIGGERS.forEach(function (t) {
    if (t.fn === "runLessonRollout") return; // step 9's, below
    add(T, has(t.fn), "Trigger " + t.fn, "run " + t.installer);
  });
  // Optional (2026-11-15): whether Studio's writes fire onChange (64).
  add(T, has(LC_PROBE_FN), "onChange probe (" + LC_PROBE_FN + ")",
    "optional: run installLedgerChangeProbe(), submit a test assignment, then reportLedgerChangeProbe()", true);
  const pre = ss ? ss.getSheetByName("Preflight") : null;
  if (!pre || pre.getLastRow() < 3) {
    add(T, false, "Preflight has run", "run runFlowPreflightCheck()");
  } else {
    const fails = pre.getRange(3, 2, pre.getLastRow() - 2, 1).getValues()
      .filter(function (r) { return String(r[0]).trim() === "FAIL"; }).length;
    add(T, fails === 0, "Preflight passed" + (fails ? "" : " (last run)"), fails + " FAIL line(s) in the Preflight tab; fix them and run runFlowPreflightCheck() again");
  }

  // Step 8: the flows' build tabs, then whether each has ever answered.
  byStep(8);
  const flow2 = setupFlow2Answers_(ss);
  add(8, flow2.any > 0, "Flow 2 has answered (" + flow2.any + " rows)", "build Flow 2 from the FlowBuildSpec tab; installFlowFixtures() gives it a row; checkFlow2Liveness()");
  const wu = setupWarmUpReturns_(ss);
  [3, 4].forEach(function (f) {
    add(8, wu[f] > 0, "Flow " + f + " returns in WarmUpFlowReturn (" + wu[f] + ")",
      "build Flow " + f + " from the FlowBuildSpec tab; checkWarmUpFlowLiveness() (returns older than 14 days are deleted)");
  });
  const turnIn = String(values.TURN_IN_CODE_COURSES || "").trim();
  if (turnIn && turnIn.toLowerCase() !== "off") {
    add(8, runs("runTurnInCheckFlow"), "Job runTurnInCheckFlow (turn-in codes are on)", "run installTurnInCheckFlow()");
    const n = rowsIn("TurnInCheckReturn");
    add(8, n > 0, "Flow 6 returns in TurnInCheckReturn (" + Math.max(0, n) + ")", "build Flow 6; checkTurnInCheckFlowLiveness()");
  }

  // Step 9: lessons and rosters.
  byStep(9);
  add(9, has("runLessonRollout"), "Trigger runLessonRollout (the nightly rollout)", "run installLessonRolloutTrigger()");
  const rollout = String(values.ROLLOUT_AUTO_APPLY || "").trim();
  add(9, rollout !== "" && rollout.toLowerCase() !== "off", "ROLLOUT_AUTO_APPLY on" + (rollout ? " (" + rollout + ")" : ""),
    "read the RolloutLog after previewLessonRollout(), then set it to one course, then all (or enroll by hand: seedAssignments(), applyRosterEnrollment())");

  // Step 10: a student enrolled and a submission evaluated.
  const ledgerRows = rowsIn("Ledger");
  add(10, ledgerRows > 0, "Ledger has a student's row (" + Math.max(0, ledgerRows) + ")", "enroll a test student account (step 9's enrollment)");
  add(10, flow2.real > 0, "A submission has had Flow 2 feedback (" + flow2.real + ")", "submit as the test student from the Student Dashboard");

  return out;
}

// FlowInput rows with Flow 2's answer: all of them, and those that aren't
// the fixture (StagingRowRef "FIXTURE", 39). Columns found by header.
function setupFlow2Answers_(ss) {
  const res = { any: 0, real: 0 };
  const sh = ss ? ss.getSheetByName(TABS.flowInput) : null;
  if (!sh || sh.getLastRow() < 2) return res;
  const width = sh.getLastColumn();
  const head = sh.getRange(1, 1, 1, width).getValues()[0].map(function (h) { return String(h).trim(); });
  const out = head.indexOf("GeminiFullOutput");
  const ref = head.indexOf("StagingRowRef");
  if (out === -1) return res;
  sh.getRange(2, 1, sh.getLastRow() - 1, width).getValues().forEach(function (r) {
    if (String(r[out] || "").trim() === "") return;
    res.any++;
    if (ref === -1 || String(r[ref]).trim() !== "FIXTURE") res.real++;
  });
  return res;
}

// WarmUpFlowReturn rows per flow, by its Flow column. Read only: never
// creates the tab (checkWarmUpFlowLiveness() does).
function setupWarmUpReturns_(ss) {
  const res = { 3: 0, 4: 0 };
  const sh = ss ? ss.getSheetByName(TABS.warmUpFlowReturn) : null;
  if (!sh || sh.getLastRow() < 2) return res;
  const width = sh.getLastColumn();
  const flowCol = sh.getRange(1, 1, 1, width).getValues()[0].map(function (h) { return String(h).trim(); }).indexOf("Flow");
  if (flowCol === -1) return res;
  sh.getRange(2, 1, sh.getLastRow() - 1, width).getValues().forEach(function (r) {
    const f = Number(r[flowCol]);
    if (res[f] !== undefined) res[f]++;
  });
  return res;
}
