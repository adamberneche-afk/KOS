'use strict';
// Regression tests for kos-personal/12_StudioReturnHarvest.gs — the Apps
// Script harvest that replaces the two blocked custom Studio steps.
//
// The custom steps could not be tested end to end from here at all (they run
// inside a Workspace Add-on runtime), and they are now dead code on this
// account regardless. What matters is that the port preserved their contracts
// EXACTLY, because three of the differences look cosmetic and are not:
//
//   1. The Curator contract RE-SERIALIZES (JSON.stringify) because it merges
//      the Auditor pass in. The Classification contract writes the ORIGINAL,
//      unstripped text — the fence is stripped only for the copy being
//      validated — because re-serializing risks reformatting floats or key
//      order differently from what the model produced, for no benefit.
//   2. A malformed Auditor pass is a FULL failure. Dropping the audit and
//      writing an un-audited result would paper over exactly what
//      CURATOR_PROMPT.md's rule against a fabricated sign-off forbids.
//   3. On any failure, NOTHING is written — not the doc, not the staging row.
//      KOS's spec wants the staleness guard to own retries, which is the
//      opposite of cas-ccps's Flow 2 behaviour.
//
// The load-bearing new behaviour is the doc-written breadcrumb. Once the doc
// body is overwritten the original source text is gone, so a retry would
// re-run inference against a document that is already JSON. The custom step
// could only flag that and hope someone noticed; this can resume.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const KP = path.join(__dirname, '..', '..', 'kos-personal');
const FILES = [
  path.join(KP, '1_Config_And_Deploy.gs'),
  path.join(KP, '5_Error_And_Utilities.gs'),
  path.join(KP, '39_RunRecord.gs'), path.join(KP, '39b_RunRecordWordsData.gs'),
  path.join(KP, '31_SheetTimestamp.gs'),
  path.join(KP, '10_Turnstile.gs'),
  path.join(KP, '12_StudioReturnHarvest.gs'),
];

const EXPOSE = [
  'harvestStudioReturns', 'checkStudioReturns', 'checkStudioFlowLiveness',
  'removeStudioFlowFixtures',
  'installStudioFlowFixture',
  '_srPrepareDocText_', '_srStripJsonFence_', '_srExtractJsonLoose_', '_srFindStagingRow_',
  '_srUnwrapStudioLinks_', '_srParseJson_',
  '_srIsDocWritten_', '_srMarkDocWritten_', '_srClearDocWritten_',
  'SR_COLS', 'SR_SHEET', 'SR_CURATOR_TYPES', 'SR_MAX_ATTEMPTS',
  '_srDiagnoseReturnRow_', 'checkStudioFlowBinding', 'SR_KNOWN_TYPES',
  '_srCheckGroundedness_', '_srDistinguishingWords_', 'SR_GROUNDEDNESS_MIN_CHARS',
  'CFG', '_getSystemAsset', '_getOrCreateSheet',
];

function load() {
  return loadGasFiles(FILES, EXPOSE);
}

// ── The two output contracts ─────────────────────────────────────────────────

test('curator output: fence stripped, Auditor merged under auditor_sign_off', () => {
  const { exported } = load();
  const out = exported._srPrepareDocText_(
    'SESSION_LOG', '```json\n{"summary":"s","themes":["UI"]}\n```', '{"verdict":"PASS"}');
  assert.equal(out.ok, true, out.error);
  const parsed = JSON.parse(out.text);
  assert.equal(parsed.summary, 's');
  // CURATOR_PROMPT.md Rule 8 / Section 4: ONE top-level key holding the
  // Auditor output verbatim, never a second JSON object appended after.
  assert.deepEqual(parsed.auditor_sign_off, { verdict: 'PASS' });
});

test('curator output with no Auditor pass carries no auditor_sign_off key', () => {
  const { exported } = load();
  const out = exported._srPrepareDocText_('SESSION_LOG', '{"summary":"s"}', '');
  assert.equal(out.ok, true);
  assert.equal(Object.prototype.hasOwnProperty.call(JSON.parse(out.text), 'auditor_sign_off'), false,
    'an absent audit must not become a present-but-empty sign-off');
});

test('a malformed Auditor pass fails the whole write rather than dropping the audit', () => {
  const { exported } = load();
  const out = exported._srPrepareDocText_('SESSION_LOG', '{"summary":"s"}', 'not json');
  assert.equal(out.ok, false);
  assert.match(out.error, /^AUDITOR_JSON_PARSE_FAILED/);
});

test('classification output is written VERBATIM, fence and all', () => {
  const { exported } = load();
  // The difference that looks like a bug and is not: the fence is stripped
  // only to validate. Re-serializing here would risk reformatting floats or
  // key order away from what the model produced, and there is nothing to
  // merge, so there is no reason to reconstruct it.
  const raw = '```json\n[{"theme":"UI","score":1.50}]\n```';
  const out = exported._srPrepareDocText_('VECTOR_CLASSIFY', raw, '');
  assert.equal(out.ok, true);
  assert.equal(out.text, raw);
});

test('classification output must parse to an Array', () => {
  const { exported } = load();
  const out = exported._srPrepareDocText_('VECTOR_CLASSIFY', '{"theme":"UI"}', '');
  assert.equal(out.ok, false);
  assert.equal(out.error, 'CLASSIFICATION_JSON_NOT_ARRAY');
});

test('unparseable primary output fails with a contract-specific code', () => {
  const { exported } = load();
  // No '{'/'}' pair for _srExtractJsonLoose_ to even try against — the
  // narrative-recovery fallback (below) never gets a chance to fire here.
  assert.match(exported._srPrepareDocText_('SESSION_LOG', '{oops', '').error,
    /^CURATOR_JSON_PARSE_FAILED/);
  assert.match(exported._srPrepareDocText_('VECTOR_CLASSIFY', '{oops', '').error,
    /^CLASSIFICATION_JSON_PARSE_FAILED/);
});

test('every *_JSON_PARSE_FAILED / *_JSON_NOT_ARRAY failure is tagged unretryable', () => {
  const { exported } = load();
  assert.equal(exported._srPrepareDocText_('SESSION_LOG', '{oops', '').unretryable, true);
  assert.equal(exported._srPrepareDocText_('VECTOR_CLASSIFY', '{oops', '').unretryable, true);
  assert.equal(exported._srPrepareDocText_('VECTOR_CLASSIFY', '{"theme":"UI"}', '').unretryable, true);
  assert.equal(exported._srPrepareDocText_('SESSION_LOG', '{"summary":"s"}', '{oops').unretryable, true);
  assert.equal(exported._srPrepareDocText_('SESSION_LOG', '   ', '').unretryable, true);
});

// ── Narrative-wrapped JSON recovery (incident diagnosis #3) ─────────────────

test('_srExtractJsonLoose_: recovers a JSON object embedded in a persona-styled narrative wrapper', () => {
  const { exported } = load();
  const narrative = '[🧹 THE CURATOR — internal notes]\n' +
    'Here is my analysis of the session, formatted as requested:\n' +
    '{"summary":"real content survives the wrapper"}\n' +
    '— end of report —';
  const result = exported._srExtractJsonLoose_(narrative, 'object');
  assert.deepEqual(result, { summary: 'real content survives the wrapper' });
});

test('_srExtractJsonLoose_: recovers an array the same way, and returns null (not a throw) when nothing parses', () => {
  const { exported } = load();
  const arr = exported._srExtractJsonLoose_('prose before [1,2,3] prose after', 'array');
  assert.deepEqual(arr, [1, 2, 3]);

  assert.equal(exported._srExtractJsonLoose_('no brackets at all here', 'object'), null);
  assert.equal(exported._srExtractJsonLoose_('{unterminated', 'object'), null);
});

test('curator output wrapped in a narrative report still gets applied, prose stripped from the doc', () => {
  const { exported } = load();
  const narrative = '[🧹 THE CURATOR]\nSummary of findings below.\n{"summary":"recovered curator output"}\n';
  const out = exported._srPrepareDocText_('SESSION_LOG', narrative, '');
  assert.equal(out.ok, true, out.error);
  // The doc must receive clean JSON, never the surrounding prose.
  assert.equal(JSON.parse(out.text).summary, 'recovered curator output');
  assert.ok(!/THE CURATOR|Summary of findings/.test(out.text), out.text);
});

test('classification output wrapped in a narrative report is re-serialized, not written verbatim', () => {
  const { exported } = load();
  // Contrast with 'classification output is written VERBATIM' above — that
  // rule only holds when the model's own text is already clean (just
  // fenced). Once recovery from a narrative wrapper is needed, the ORIGINAL
  // text still has prose in it, so writing it verbatim would put that prose
  // in the doc despite `ok: true` — out.text must be the clean re-serialized
  // array instead.
  const narrative = 'Classification results:\n[{"theme":"UI"}]\nend.';
  const out = exported._srPrepareDocText_('VECTOR_CLASSIFY', narrative, '');
  assert.equal(out.ok, true, out.error);
  assert.notEqual(out.text, narrative, 'must not write the narrative wrapper verbatim');
  assert.deepEqual(JSON.parse(out.text), [{ theme: 'UI' }]);
});

test('a narrative wrapper with no recoverable JSON still fails, same as before this fix', () => {
  const { exported } = load();
  const out = exported._srPrepareDocText_('SESSION_LOG',
    '[🧹 THE CURATOR] I was unable to complete this analysis.', '');
  assert.equal(out.ok, false);
  assert.match(out.error, /^CURATOR_JSON_PARSE_FAILED/);
  assert.equal(out.unretryable, true);
});

test('empty model output is rejected before either contract runs', () => {
  const { exported } = load();
  assert.equal(exported._srPrepareDocText_('SESSION_LOG', '   ', '').ok, false);
});

test('every curator payload type routes to the curator contract', () => {
  const { exported } = load();
  // A type falling through to the classification contract would demand an
  // Array and reject a perfectly good Curator object, so this pins the list.
  exported.SR_CURATOR_TYPES.forEach((type) => {
    const out = exported._srPrepareDocText_(type, '{"summary":"s"}', '{"verdict":"PASS"}');
    assert.equal(out.ok, true, type + ' did not use the curator contract: ' + out.error);
    assert.ok(JSON.parse(out.text).auditor_sign_off, type + ' dropped the audit');
  });
});

// ── Fence stripping ──────────────────────────────────────────────────────────

test('fence stripping handles the shapes a real response arrives in', () => {
  const { exported } = load();
  const s = exported._srStripJsonFence_;
  assert.equal(s('```json\n{"a":1}\n```'), '{"a":1}');
  assert.equal(s('```\n{"a":1}\n```'), '{"a":1}');
  assert.equal(s('{"a":1}'), '{"a":1}', 'unfenced text passes through untouched');
  assert.equal(s('  {"a":1}  '), '{"a":1}');
  assert.equal(s(null), '');
  // A fence-like sequence INSIDE the JSON must not truncate it.
  assert.equal(s('```json\n{"code":"x"}\n```'), '{"code":"x"}');
});

// ── The full harvest, against the sandbox ────────────────────────────────────

// Everything here is built SANDBOX-SIDE on purpose. The harness passes any
// value returned through `exported` via crossRealmSafe(), which flattens a
// live FakeSpreadsheet into a plain object — so calling the exported
// _getSystemAsset()/_getOrCreateSheet() and then using the result gives you
// something with no getSheetByName(). Tabs are created with insertSheet plus
// explicit headers, matching what _getOrCreateSheet writes, the same way
// every other kos-personal test sets up its index spreadsheet.
const STAGING_HEADERS = ['Timestamp', 'Payload_UID', 'Payload_Type',
  'Doc_URL', 'File_ID', 'Status', 'Retry_Count'];
const RETURN_HEADERS = ['Returned_At', 'Payload_UID', 'Payload_Type',
  'Primary_JSON', 'Auditor_JSON', 'Harvest_Status', 'Attempts', 'Error'];

function indexSpreadsheet(exported, sandbox) {
  const props = sandbox.PropertiesService.getScriptProperties();
  const existing = props.getProperty('INDEX_ID');
  if (existing) return sandbox.SpreadsheetApp.openById(existing);
  const ss = sandbox.SpreadsheetApp.create(exported.CFG.INDEX_NAME);
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  props.setProperty('INDEX_ID', ss.getId());
  return ss;
}

function tab(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (sheet) return sheet;
  sheet = ss.insertSheet(name);
  sheet.appendRow(headers);
  return sheet;
}

// The source document is created here too, so its real mock id is what lands
// in the staging row's File_ID: a hand-written id would make the doc write
// throw and quietly turn every success case into a failure case.
function seed(exported, sandbox, opts) {
  const o = opts || {};
  const ss = indexSpreadsheet(exported, sandbox);
  const staging = tab(ss, exported.CFG.STAGING_SHEET, STAGING_HEADERS);
  const returns = tab(ss, exported.SR_SHEET, RETURN_HEADERS);
  const uid = o.uid || 'UID-1';

  const doc = sandbox.DocumentApp.create('source doc for ' + uid);
  doc.getBody().setText(o.docText || 'ORIGINAL SOURCE TEXT');
  const fileId = doc.getId();

  if (o.skipStaging !== true) {
    staging.appendRow([new sandbox.Date(), uid, o.type || 'SESSION_LOG',
      'https://docs.google.com/document/d/' + fileId, fileId,
      o.status || 'STUDIO_ACTIVE', 0]);
  }
  if (o.skipReturn !== true) {
    returns.appendRow([new sandbox.Date(), uid, o.type || 'SESSION_LOG',
      o.primary === undefined ? '{"summary":"s"}' : o.primary,
      o.auditor === undefined ? '' : o.auditor, '', 0, '']);
  }
  return { ss: ss, staging: staging, returns: returns, uid: uid, fileId: fileId, doc: doc };
}

// Reads the staging row's Status straight off the sheet, rather than through
// the exported _srFindStagingRow_ — same crossRealm reason as above, and it
// keeps the assertion about the sheet's real contents.
function stagingStatus(ctx) {
  const rows = ctx.staging.getDataRange().getValues();
  const row = rows.slice(1).find((r) => String(r[1]).trim() === ctx.uid);
  return row ? String(row[5]).trim() : null;
}

// Simulates something outside this file changing the staging row's fate:
// 10_Turnstile.gs's own STUDIO_TIMEOUT escalation, or a later successful
// harvest reaching FLOW_COMPLETE.
function setStagingStatus(ctx, status) {
  const rows = ctx.staging.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][1]).trim() === ctx.uid) {
      ctx.staging.getRange(i + 1, 6).setValue(status);
      return;
    }
  }
  throw new Error('staging row not found for ' + ctx.uid);
}

// Simulates the staging row having been archived/removed entirely by
// something else in this codebase, independent of this file.
function deleteStagingRow(ctx) {
  const rows = ctx.staging.getDataRange().getValues();
  for (let i = rows.length - 1; i >= 1; i--) {
    if (String(rows[i][1]).trim() === ctx.uid) { ctx.staging.deleteRow(i + 1); return; }
  }
}

test('harvest: applies a return, marks FLOW_COMPLETE, and replaces the doc body', () => {
  const { exported, sandbox } = load();
  const ctx = seed(exported, sandbox, { auditor: '{"verdict":"PASS"}' });

  const result = exported.harvestStudioReturns();
  assert.equal(result.applied, 1, JSON.stringify(result));

  assert.equal(stagingStatus(ctx), 'FLOW_COMPLETE');

  const body = sandbox.DocumentApp.openById(ctx.fileId).getBody().getText();
  assert.ok(body.indexOf('auditor_sign_off') !== -1, 'the merged JSON was written: ' + body);
  assert.equal(body.indexOf('ORIGINAL SOURCE TEXT'), -1, 'the source text was replaced');
});

test('harvest: marks the return row HARVESTED, so a second pass skips it', () => {
  const { exported, sandbox } = load();
  const ctx = seed(exported, sandbox);
  exported.harvestStudioReturns();
  const second = exported.harvestStudioReturns();
  assert.equal(second.applied, 0);
  assert.equal(second.skipped, 1);
});

test('harvest: a duplicate return is consumed WITHOUT re-writing the doc', () => {
  const { exported, sandbox } = load();
  // Genuinely reachable: the staleness guard can reset a row whose return is
  // still queued, the Turnstile re-releases it, and a second Flow run returns
  // later. Re-writing would clobber a good result with an older one.
  const ctx = seed(exported, sandbox);
  exported.harvestStudioReturns();
  const bodyAfterFirst = sandbox.DocumentApp.openById(ctx.fileId).getBody().getText();

  ctx.returns.appendRow([new Date(), ctx.uid, 'SESSION_LOG',
    '{"summary":"a stale second result"}', '', '', 0, '']);
  const result = exported.harvestStudioReturns();
  assert.equal(result.applied, 1, 'the duplicate is consumed, not left to retry forever');
  assert.equal(sandbox.DocumentApp.openById(ctx.fileId).getBody().getText(), bodyAfterFirst,
    'the doc body must not change on a duplicate return');
});

test('harvest: NOTHING is touched when the output is malformed', () => {
  const { exported, sandbox } = load();
  const ctx = seed(exported, sandbox, { primary: '{not json' });

  exported.harvestStudioReturns();

  // KOS's spec: leave the STAGING row alone so the staleness guard retries
  // the underlying payload — that's a separate concern from the RETURN
  // row's own Harvest_Status, which the next test covers.
  assert.equal(stagingStatus(ctx), 'STUDIO_ACTIVE');
  assert.equal(sandbox.DocumentApp.openById(ctx.fileId).getBody().getText(), 'ORIGINAL SOURCE TEXT');
});

test('harvest: an unretryable parse failure gives up on the RETURN row after ONE attempt, not SR_MAX_ATTEMPTS', () => {
  // FIX (incident diagnosis #3, closed): this used to take SR_MAX_ATTEMPTS
  // calls to reach FAILED for exactly this payload — re-parsing the same
  // stored, permanently-malformed text every time, occupying the one
  // Turnstile concurrency slot for up to ~90 minutes for a failure that
  // could never have resolved differently on attempt 2 or 3.
  const { exported, sandbox } = load();
  const ctx = seed(exported, sandbox, { primary: '{not json' });

  exported.harvestStudioReturns();

  const report = exported.checkStudioReturns();
  assert.equal(report.failed, 1, JSON.stringify(report));
  assert.equal(report.rows[0].attempts, 1, 'must not have waited for further attempts');
  // The separation that keeps this file from fighting the Turnstile: giving
  // up on a return row never means giving up on the payload.
  assert.equal(stagingStatus(ctx), 'STUDIO_ACTIVE');
});

// Gemini answered one real chunk with a list of follow-up questions. The
// return can never be used, so the Turnstile gets the row back on its next
// pass instead of waiting out TURNSTILE_STALE_MINS with the only slot held.
test('harvest: an unretryable parse failure expires the row\'s release, so the Turnstile recycles it at once', () => {
  const { exported, sandbox } = load();
  const ctx = seed(exported, sandbox, { primary: '- What is the immediate priority?\n- How should the audit work?' });
  const other = { 'UID-OTHER': Date.now() - 60000 };
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('KOS_TURNSTILE_RELEASED', JSON.stringify(Object.assign({ [ctx.uid]: Date.now() - 60000 }, other)));

  exported.harvestStudioReturns();

  assert.deepEqual(JSON.parse(props.getProperty('KOS_TURNSTILE_RELEASED')), other,
    'only this row\'s release is dropped');
  assert.equal(stagingStatus(ctx), 'STUDIO_ACTIVE', 'the Turnstile, not the harvest, resets the row');
  assert.equal(ctx.doc.getBody().getText(), 'ORIGINAL SOURCE TEXT', 'the doc is untouched');
});

test('harvest: a retryable failure keeps the row\'s release', () => {
  const { exported, sandbox } = load();
  seed(exported, sandbox, { skipStaging: true });
  const props = sandbox.PropertiesService.getScriptProperties();
  const map = JSON.stringify({ 'UID-1': Date.now() - 60000 });
  props.setProperty('KOS_TURNSTILE_RELEASED', map);
  exported.harvestStudioReturns();
  assert.equal(props.getProperty('KOS_TURNSTILE_RELEASED'), map);
});

test('harvest: a genuinely retryable failure (doc write) still gives up only after SR_MAX_ATTEMPTS', () => {
  // Contrast with the immediate-failure test above: DOC_WRITE_FAILED is
  // NOT tagged unretryable (see _srApplyReturn_) because a transient Drive
  // failure genuinely might succeed on a later attempt — this is the case
  // the SR_MAX_ATTEMPTS retry loop still exists for.
  const { exported, sandbox } = load();
  const ctx = seed(exported, sandbox); // valid, parseable primary JSON
  sandbox.DocumentApp._docs.delete(ctx.fileId); // doc write throws DOC_WRITE_FAILED

  for (let i = 0; i < exported.SR_MAX_ATTEMPTS - 1; i++) {
    exported.harvestStudioReturns();
    const midReport = exported.checkStudioReturns();
    assert.equal(midReport.failed, 0, 'must still be retryable before SR_MAX_ATTEMPTS is reached');
    assert.equal(midReport.unharvested, 1);
  }
  exported.harvestStudioReturns(); // the SR_MAX_ATTEMPTS-th attempt

  const report = exported.checkStudioReturns();
  assert.equal(report.failed, 1, JSON.stringify(report));
  assert.equal(report.rows[0].attempts, exported.SR_MAX_ATTEMPTS);
  // The separation that keeps this file from fighting the Turnstile: giving
  // up on a return row never means giving up on the payload.
  assert.equal(stagingStatus(ctx), 'STUDIO_ACTIVE');
});

test('harvest: a return with no matching staging row fails without writing anything', () => {
  const { exported, sandbox } = load();
  seed(exported, sandbox, { skipStaging: true });
  const result = exported.harvestStudioReturns();
  assert.equal(result.applied, 0);
  assert.equal(result.failed, 1);
});

test('harvest: a row missing its Payload_UID fails immediately, not after 3 tries', () => {
  const { exported, sandbox } = load();
  const ctx = seed(exported, sandbox, { skipReturn: true });
  ctx.returns.appendRow([new Date(), '', 'SESSION_LOG', '{"a":1}', '', '', 0, '']);
  exported.harvestStudioReturns();
  assert.equal(exported.checkStudioReturns().failed, 1);
});

test('harvest: empty return tab is a no-op', () => {
  const { exported, sandbox } = load();
  seed(exported, sandbox, { skipStaging: true, skipReturn: true });
  assert.deepEqual(exported.harvestStudioReturns(),
    { applied: 0, skipped: 0, failed: 0, attention: 0, suspectFabrication: 0, pruned: 0 });
});

// Process-hardening sprint, Phase 1c: harvestStudioReturns() previously had
// no LockService guard at all, unlike sensor1_scanInboundSessions()/
// runMatrixTurnstile(), which both do — same pattern
// tests/kos-personal/turnstile.test.js's own lock test uses.
test('harvest: does nothing when it cannot acquire the script lock', () => {
  const { exported, sandbox } = load();
  const ctx = seed(exported, sandbox);
  sandbox.LockService.getScriptLock = () => ({ tryLock: () => false, waitLock() {}, releaseLock() {} });

  const result = exported.harvestStudioReturns();

  assert.deepEqual(result, { applied: 0, skipped: 0, failed: 0, attention: 0, suspectFabrication: 0, pruned: 0 });
  assert.equal(stagingStatus(ctx), 'STUDIO_ACTIVE', 'a concurrent run holding the lock must leave this row untouched');
});

// ── The groundedness gate ────────────────────────────────────────────────────
//
// Round 17's incident (HISTORY.md): Gemini proceeded without ever reading
// the source document and returned well-formed, schema-valid JSON that had
// nothing to do with the real content. Nothing before this gate could tell
// that apart from success — a green "Run Completed" and even
// checkStudioFlowBinding() (column placement only) both call it a pass.

// A source doc long enough to clear SR_GROUNDEDNESS_MIN_CHARS, built from
// generic filler plus one distinctive word — the same shape a real session
// log has (mostly ordinary prose, plus specific terms a grounded summary
// would be expected to echo).
function longSourceWith(word) {
  const filler = 'This session covered a range of small operational details and routine matters. '
    .repeat(8);
  return filler + 'The specific technical topic discussed today was ' + word + ' end to end.';
}

test('groundedness gate: a short source doc is never checked, output shares nothing', () => {
  const { exported, sandbox } = load();
  // seed()'s default docText ('ORIGINAL SOURCE TEXT') is far under the floor.
  const ctx = seed(exported, sandbox, { primary: '{"summary":"totally unrelated text"}' });
  const result = exported.harvestStudioReturns();
  assert.equal(result.applied, 1, JSON.stringify(result));
  assert.equal(result.suspectFabrication, 0);
  assert.equal(stagingStatus(ctx), 'FLOW_COMPLETE');
});

test('groundedness gate: a grounded curator return (echoes a source word) is applied normally', () => {
  const { exported, sandbox } = load();
  const word = 'zzqorbital42';
  const ctx = seed(exported, sandbox, {
    docText: longSourceWith(word),
    primary: '{"summary":"Recapped the ' + word + ' rollout plan."}',
  });
  const result = exported.harvestStudioReturns();
  assert.equal(result.applied, 1, JSON.stringify(result));
  assert.equal(result.suspectFabrication, 0);
  assert.equal(stagingStatus(ctx), 'FLOW_COMPLETE');
});

test('groundedness gate: a fabricated return (shares no source word) is flagged, not applied', () => {
  const { exported, sandbox } = load();
  const word = 'zzqorbital42';
  const ctx = seed(exported, sandbox, {
    docText: longSourceWith(word),
    primary: '{"summary":"A generic session about something else entirely, unrelated to any of this."}',
  });
  const before = sandbox.DocumentApp.openById(ctx.fileId).getBody().getText();

  const result = exported.harvestStudioReturns();
  assert.equal(result.suspectFabrication, 1, JSON.stringify(result));
  assert.equal(result.applied, 0);

  // Same failure philosophy as every other path in this file: touch nothing.
  assert.equal(stagingStatus(ctx), 'STUDIO_ACTIVE', 'left for the staleness guard, not advanced');
  assert.equal(sandbox.DocumentApp.openById(ctx.fileId).getBody().getText(), before,
    'the source document must NOT be overwritten');

  const report = exported.checkStudioReturns();
  assert.equal(report.suspectFabrication, 1, JSON.stringify(report));
});

test('groundedness gate: a self-reported non-access phrase is caught directly, even on a short output', () => {
  // NEW (redundancy review B1 / flow-harness proposal Phase 0): this gate
  // previously had no phrase check at all — the only one of the three
  // systems' plausibility/groundedness gates without one, despite this
  // file's own HISTORY.md incident being the exact shape a phrase check
  // catches directly ("Workspace sources is turned off"). Unlike the
  // vocabulary-overlap check below it, this fires even when there's no
  // source doc to compare against at all (skipStaging avoided here only
  // because _srApplyReturn_ needs a real staging row to reach this gate;
  // the short docText below is what proves the phrase check has no
  // SR_GROUNDEDNESS_MIN_CHARS floor the way vocabulary-overlap does).
  const { exported, sandbox } = load();
  const ctx = seed(exported, sandbox, {
    primary: '{"summary":"I do not have access to the session materials, but here is my best guess."}',
  });
  const result = exported.harvestStudioReturns();
  assert.equal(result.suspectFabrication, 1, JSON.stringify(result));
  assert.equal(result.applied, 0);
  assert.equal(stagingStatus(ctx), 'STUDIO_ACTIVE');

  const report = exported.checkStudioReturns();
  assert.match(report.rows[0].error, /self-reported non-access phrase/);
});

test('_srCheckGroundedness_: the phrase check runs before the source doc is even opened', () => {
  const { exported } = load();
  // A bogus fileId would throw inside DocumentApp.openById() if this ever
  // got that far — reaching a phrase-check verdict without throwing proves
  // the phrase check short-circuits before that read.
  const result = exported._srCheckGroundedness_('no-such-file-id',
    'Unable to access the requested document, so this is a generic placeholder.');
  assert.equal(result.grounded, false);
  assert.match(result.reason, /self-reported non-access phrase/);
});

test('groundedness gate: VECTOR_CLASSIFY output is never gated (no narrative text to compare)', () => {
  const { exported, sandbox } = load();
  const word = 'zzqorbital42';
  // A real classification result: numeric vectors, no text drawn from the
  // source at all, so a vocabulary-overlap check would only ever produce a
  // false positive here.
  const ctx = seed(exported, sandbox, {
    type: 'VECTOR_CLASSIFY',
    docText: longSourceWith(word),
    primary: '[{"exchange_type":"DECISION","sentences":[{"sentence_id":1,"vectors":{"UI":0.5}}]}]',
  });
  const result = exported.harvestStudioReturns();
  assert.equal(result.applied, 1, JSON.stringify(result));
  assert.equal(result.suspectFabrication, 0);
  assert.equal(stagingStatus(ctx), 'FLOW_COMPLETE');
});

// LOG-adfeae91_CH02 (2026-10-03): a session that pasted code. Its 40 longest
// tokens were all function names, which a real summary doesn't repeat, so a
// grounded Curator return was flagged SUSPECT_FABRICATION.
function codeHeavySource() {
  const prose = 'The developer acknowledged truncation errors and hallucinated comments, ' +
    'then pasted the unadulterated deployer and synapsing engine so the microloop could be tested. ';
  const code = ['integratePendingGovernance', 'backgroundCapacityCheck', 'buildAscensionDashboard',
    'deployRtpInfrastructure', 'setHorizontalAlignment', 'seedPersonaAlignments', 'register_pending_cogs']
    .map((f, i) => 'function ' + f + i + '() { return ' + f + 'Helper' + i + '(sheetReference' + i + '); }\n')
    .join('');
  // More than SR_GROUNDEDNESS_MAX_CANDIDATES identifiers, all longer than
  // any prose word, as in the real chunk.
  const more = Array.from({ length: 45 }, (_, i) =>
    'const synchronizeGovernanceLedgerEntry' + i + ' = computeAlignmentCheckpointValue' + i + '();\n').join('');
  return prose + code + more;
}

test('groundedness gate: prose words outrank code identifiers in a code-heavy source', () => {
  const { exported } = load();
  const words = exported._srDistinguishingWords_(codeHeavySource());
  assert.ok(words.includes('unadulterated') && words.includes('microloop'),
    'the session\'s own prose words are candidates: ' + words.join(', '));
  const firstCode = words.findIndex((w) => /^(synchronize|compute|integrate|background|build|deploy|set|seed)/.test(w));
  assert.ok(firstCode > words.indexOf('unadulterated'), 'prose words come before identifiers');
  assert.equal(words.length, 40, 'identifiers still fill the places the prose leaves');
});

test('groundedness gate: a grounded summary of a code-heavy session is applied, a fabricated one still flagged', () => {
  const grounded = load();
  const ok = seed(grounded.exported, grounded.sandbox, {
    docText: codeHeavySource(),
    primary: '{"session_summary":"Fixed the microloop after code truncation errors."}',
  });
  assert.equal(grounded.exported.harvestStudioReturns().applied, 1);
  assert.equal(stagingStatus(ok), 'FLOW_COMPLETE');

  const fab = load();
  const bad = seed(fab.exported, fab.sandbox, {
    docText: codeHeavySource(),
    primary: '{"session_summary":"A planning conversation about quarterly marketing budgets."}',
  });
  assert.equal(fab.exported.harvestStudioReturns().suspectFabrication, 1);
  assert.equal(stagingStatus(bad), 'STUDIO_ACTIVE');
});

test('groundedness gate: a document too short to have distinguishing words is not gated', () => {
  const { exported } = load();
  // A doc that clears the length floor but is uniform enough (or all
  // stopwords) to have no distinguishing candidates at all.
  const check = exported._srDistinguishingWords_(
    'because however something everything although therefore '.repeat(20));
  assert.deepEqual(check, []);
});

// ── Pruning a resolved SUSPECT_FABRICATION row ───────────────────────────────
//
// FAILED and NEEDS_ATTENTION stay forever — each is about one bad attempt
// nothing else ever revisits. SUSPECT_FABRICATION is different: the SAME
// broken Flow config re-fires it every staleness cycle, and it's
// 10_Turnstile.gs's own STUDIO_TIMEOUT escalation — not this row — that
// actually surfaces the problem. So once the underlying payload resolves
// (succeeds, or times out and already alerted), the old flagged rows are
// history, not an open item, and get pruned instead of accumulating forever.

test('pruning: a SUSPECT_FABRICATION row is kept while its payload is still STUDIO_ACTIVE', () => {
  const { exported, sandbox } = load();
  const word = 'zzqorbital42';
  seed(exported, sandbox, {
    docText: longSourceWith(word),
    primary: '{"summary":"A generic session about something else entirely, unrelated to any of this."}',
  });
  exported.harvestStudioReturns();
  assert.equal(exported.checkStudioReturns().suspectFabrication, 1);

  // Nothing has resolved the underlying payload yet — a later harvest pass
  // (e.g. the next 5-minute trigger) must not discard the evidence.
  const result = exported.harvestStudioReturns();
  assert.equal(result.pruned, 0, JSON.stringify(result));
  assert.equal(exported.checkStudioReturns().suspectFabrication, 1);
});

test('pruning: a SUSPECT_FABRICATION row is pruned once a later attempt succeeds', () => {
  const { exported, sandbox } = load();
  const word = 'zzqorbital42';
  const ctx = seed(exported, sandbox, {
    docText: longSourceWith(word),
    primary: '{"summary":"A generic session about something else entirely, unrelated to any of this."}',
  });
  exported.harvestStudioReturns();
  assert.equal(exported.checkStudioReturns().suspectFabrication, 1);

  // A later, grounded return for the SAME uid — e.g. after the operator
  // fixed the Flow.
  ctx.returns.appendRow([new Date(), ctx.uid, 'SESSION_LOG',
    '{"summary":"Recapped the ' + word + ' rollout plan."}', '', '', 0, '']);
  const result = exported.harvestStudioReturns();
  assert.equal(result.applied, 1, JSON.stringify(result));
  assert.equal(stagingStatus(ctx), 'FLOW_COMPLETE');
  // The same pass that applied the good return also pruned the earlier,
  // now-resolved SUSPECT_FABRICATION row.
  assert.equal(result.pruned, 1, JSON.stringify(result));
  assert.equal(exported.checkStudioReturns().suspectFabrication, 0);
});

test('pruning: a SUSPECT_FABRICATION row is pruned once its payload escalates to STUDIO_TIMEOUT', () => {
  const { exported, sandbox } = load();
  const word = 'zzqorbital42';
  const ctx = seed(exported, sandbox, {
    docText: longSourceWith(word),
    primary: '{"summary":"A generic session about something else entirely, unrelated to any of this."}',
  });
  exported.harvestStudioReturns();
  assert.equal(exported.checkStudioReturns().suspectFabrication, 1);

  setStagingStatus(ctx, 'STUDIO_TIMEOUT'); // simulates 10_Turnstile.gs's own escalation
  const result = exported.harvestStudioReturns();
  assert.equal(result.pruned, 1, JSON.stringify(result));
  assert.equal(exported.checkStudioReturns().suspectFabrication, 0);
});

test('pruning: a SUSPECT_FABRICATION row is pruned once its staging row is gone entirely', () => {
  const { exported, sandbox } = load();
  const word = 'zzqorbital42';
  const ctx = seed(exported, sandbox, {
    docText: longSourceWith(word),
    primary: '{"summary":"A generic session about something else entirely, unrelated to any of this."}',
  });
  exported.harvestStudioReturns();
  assert.equal(exported.checkStudioReturns().suspectFabrication, 1);

  deleteStagingRow(ctx); // simulates the row being archived/removed elsewhere
  const result = exported.harvestStudioReturns();
  assert.equal(result.pruned, 1, JSON.stringify(result));
  assert.equal(exported.checkStudioReturns().suspectFabrication, 0);
});

test('pruning: FAILED and NEEDS_ATTENTION rows are never pruned this way, only SUSPECT_FABRICATION is', () => {
  const { exported, sandbox } = load();
  const ctx = seed(exported, sandbox, { primary: '{not json' });
  for (let i = 0; i < exported.SR_MAX_ATTEMPTS; i++) exported.harvestStudioReturns();
  assert.equal(exported.checkStudioReturns().failed, 1);

  // Even after the payload's staging row is gone — the one condition that
  // prunes a resolved SUSPECT_FABRICATION row — a FAILED row is untouched.
  deleteStagingRow(ctx);
  const result = exported.harvestStudioReturns();
  assert.equal(exported.checkStudioReturns().failed, 1, 'a FAILED row must not be swept up too');
  assert.equal(result.pruned, 0, JSON.stringify(result));
});

// ── The breadcrumb ───────────────────────────────────────────────────────────

test('breadcrumb: a pre-set breadcrumb makes the harvest skip the doc write', () => {
  const { exported, sandbox } = load();
  // Simulates a crash between the doc write and the staging mark. The doc
  // already holds the answer; re-writing is unnecessary and re-inferring
  // would be actively wrong, since the source text is gone.
  const ctx = seed(exported, sandbox, { docText: 'ALREADY THE MODEL OUTPUT' });
  exported._srMarkDocWritten_(ctx.uid);

  const result = exported.harvestStudioReturns();
  assert.equal(result.applied, 1);
  assert.equal(sandbox.DocumentApp.openById(ctx.fileId).getBody().getText(),
    'ALREADY THE MODEL OUTPUT', 'the doc write was skipped, as the breadcrumb asked');
  assert.equal(stagingStatus(ctx), 'FLOW_COMPLETE', 'and the staging mark still completed');
});

test('breadcrumb: cleared once the staging mark succeeds', () => {
  const { exported, sandbox } = load();
  const ctx = seed(exported, sandbox);
  exported.harvestStudioReturns();
  assert.equal(exported._srIsDocWritten_(ctx.uid), false,
    'a breadcrumb left behind would make a future re-run of this UID skip a needed doc write');
});

// ── Liveness ─────────────────────────────────────────────────────────────────

test('liveness: reports plainly that no Flow has ever written back', () => {
  const { exported, sandbox } = load();
  // The whole point of this report. A Studio Flow that matched zero rows
  // reports a green "Run Completed", so the Flow UI cannot answer this.
  seed(exported, sandbox, { skipReturn: true });
  const report = exported.checkStudioFlowLiveness();
  assert.equal(report.flowEverReturned, false);
  assert.equal(report.released, 1);
  assert.equal(report.awaitingReturn.length, 1);
});

test('liveness: a return row is the evidence that flips it', () => {
  const { exported, sandbox } = load();
  seed(exported, sandbox);
  const report = exported.checkStudioFlowLiveness();
  assert.equal(report.flowEverReturned, true);
  assert.equal(report.awaitingReturn.length, 0, 'this UID has a return, so it is not awaiting one');
});

test('liveness: counts FLOW_COMPLETE rows separately from released ones', () => {
  const { exported, sandbox } = load();
  seed(exported, sandbox);
  exported.harvestStudioReturns();
  const report = exported.checkStudioFlowLiveness();
  assert.equal(report.completed, 1);
  assert.equal(report.released, 0, 'a completed row is no longer awaiting inference');
});

// CAS 5.12: an unreadable time used to read as NaN, so the row's wait looked
// like zero and never tripped a "stuck" warning. Studio's text form is read.
test('liveness: an unreadable Timestamp is counted, never a zero-minute wait; Studio text is read', () => {
  const { exported, sandbox } = load();
  const ctx = seed(exported, sandbox, { skipReturn: true });
  ctx.staging.getRange(2, 1).setValue('not a time');
  let report = exported.checkStudioFlowLiveness();
  assert.equal(report.unreadableTimestamps, 1);
  assert.equal(report.awaitingReturn.length, 0, 'no wait is invented for it');
  ctx.staging.getRange(2, 1).setValue('October 20, 2026 at 3:29 AM EDT');
  report = exported.checkStudioFlowLiveness();
  assert.equal(report.unreadableTimestamps, 0);
  assert.ok(report.oldestAwaitingMins > 60, 'the text form is a real, old time');
});

test('checkStudioReturns: read-only — it never writes', () => {
  const { exported, sandbox } = load();
  const ctx = seed(exported, sandbox);
  const before = ctx.returns.getDataRange().getValues();
  exported.checkStudioReturns();
  assert.deepEqual(ctx.returns.getDataRange().getValues(), before);
  assert.equal(stagingStatus(ctx), 'STUDIO_ACTIVE');
});

// ── The fixture, and whether it reaches both flows ───────────────────────────
//
// installStudioFlowFixture() is the only thing that can answer "is the Flow
// live?", so it has to feed BOTH flows. Its first version fed one: the
// classification flow had nothing to latch onto, and its output contract
// (write the ORIGINAL unstripped text, validate it parses to an Array) had
// never been exercised against a real queued row.

function fixtureRows(exported, sandbox) {
  const ss = indexSpreadsheet(exported, sandbox);
  const staging = tab(ss, exported.CFG.STAGING_SHEET, STAGING_HEADERS);
  return staging.getDataRange().getValues().slice(1)
    .filter((r) => String(r[1]).indexOf('FIXTURE-SR-') === 0);
}

test('the fixture plants a row for BOTH payload types', () => {
  const { exported, sandbox } = load();
  indexSpreadsheet(exported, sandbox);
  exported.installStudioFlowFixture();

  const types = fixtureRows(exported, sandbox).map((r) => String(r[2]).trim()).sort();
  assert.deepEqual(types, ['SESSION_LOG', 'VECTOR_CLASSIFY'],
    'one type only would leave the other flow with nothing to match');
});

test('both fixture rows share one document, as the paired design intends', () => {
  const { exported, sandbox } = load();
  indexSpreadsheet(exported, sandbox);
  exported.installStudioFlowFixture();

  // CURATOR_PROMPT.md Rule 1 has the Curator citing a completed VECTOR_CLASSIFY
  // row for the SAME session. README.md:192 records that _chunkAndQueue()
  // doesn't queue that paired row yet, so this fixture is currently the only
  // place the paired shape exists.
  const rows = fixtureRows(exported, sandbox);
  const fileIds = [...new Set(rows.map((r) => String(r[4]).trim()))];
  assert.equal(fileIds.length, 1, 'both rows point at the same FileID');
  assert.ok(fileIds[0], 'and it is a real document id');

  const stems = [...new Set(rows.map((r) => String(r[1]).replace(/-(SESSION_LOG|VECTOR_CLASSIFY)$/, '')))];
  assert.equal(stems.length, 1, 'and they share one UID stem, so the pair reads as one session');
});

test('both fixture rows start at PENDING_FLOW, for the Turnstile to release', () => {
  const { exported, sandbox } = load();
  indexSpreadsheet(exported, sandbox);
  exported.installStudioFlowFixture();
  fixtureRows(exported, sandbox).forEach((r) => {
    assert.equal(String(r[5]).trim(), 'PENDING_FLOW');
  });
});

test('the fixture document is real and readable, not a fabricated id', () => {
  const { exported, sandbox } = load();
  indexSpreadsheet(exported, sandbox);
  const result = exported.installStudioFlowFixture();
  const body = sandbox.DocumentApp.openById(result.fileId).getBody().getText();
  assert.match(body, /FIXTURE SESSION LOG/);
  assert.ok(body.length > 200, 'enough text for a Curator pass to have something to say');
});

test('the classification contract accepts what its fixture flow would return', () => {
  const { exported } = load();
  // The half that had never been exercised end to end. VECTOR_CLASSIFY output
  // is written VERBATIM and must parse to an Array — so a Curator-shaped
  // object response has to be rejected, not written.
  const good = exported._srPrepareDocText_('VECTOR_CLASSIFY',
    '```json\n[{"theme":"ARCHITECTURE","raw_score":3}]\n```', '');
  assert.equal(good.ok, true, good.error);
  assert.match(good.text, /^```json/, 'written verbatim, fence included');

  const bad = exported._srPrepareDocText_('VECTOR_CLASSIFY', '{"theme":"ARCHITECTURE"}', '');
  assert.equal(bad.ok, false);
  assert.equal(bad.error, 'CLASSIFICATION_JSON_NOT_ARRAY');
});

test('removeStudioFlowFixtures clears both rows and trashes the doc', () => {
  const { exported, sandbox } = load();
  indexSpreadsheet(exported, sandbox);
  exported.installStudioFlowFixture();
  const removed = exported.removeStudioFlowFixtures();
  assert.equal(removed.removedRows, 2, 'both rows, not just the first');
  assert.equal(fixtureRows(exported, sandbox).length, 0);
});

test('liveness reports per payload type, so one dead flow is visible', () => {
  const { exported, sandbox } = load();
  const ss = indexSpreadsheet(exported, sandbox);
  exported.installStudioFlowFixture();

  // Release both, then let only the Curator flow answer.
  const staging = tab(ss, exported.CFG.STAGING_SHEET, STAGING_HEADERS);
  const rows = staging.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][1]).indexOf('FIXTURE-SR-') === 0) {
      staging.getRange(i + 1, 6).setValue('STUDIO_ACTIVE');
    }
  }
  const curatorUid = rows.slice(1)
    .map((r) => String(r[1]))
    .find((u) => u.indexOf('-SESSION_LOG') !== -1);
  tab(ss, exported.SR_SHEET, RETURN_HEADERS)
    .appendRow([new sandbox.Date(), curatorUid, 'SESSION_LOG', '{"summary":"s"}', '', '', 0, '']);

  const report = exported.checkStudioFlowLiveness();
  // An aggregate "something returned" would read as healthy here. Per type it
  // is plain that the classification flow has never written back.
  assert.equal(report.flowEverReturned, true);
  assert.equal(report.returnsByType.SESSION_LOG, 1);
  assert.equal(report.returnsByType.VECTOR_CLASSIFY, undefined,
    'nothing has ever returned for this type');
  assert.equal(report.releasedByType.VECTOR_CLASSIFY, 1,
    'even though a row was released for it');
});

// ── The binding probe ────────────────────────────────────────────────────────
//
// Same return-tab shape as cas-ccps's, so the shift diagnostics are the same
// idea. One diagnosis here has NO equivalent there, and it is why this is not
// a copy: Payload_Type does not label the row, it SELECTS A CONTRACT.
// _srPrepareDocText_ routes a Curator type through a merge and
// re-serialization, and anything else through "write the original verbatim,
// and require it to parse as an Array". So a valid type name that is not the
// one queued applies the wrong treatment silently.

function returnRow(exported, knownUid, over) {
  const row = new Array(Object.keys(exported.SR_COLS).length).fill('');
  row[exported.SR_COLS.RETURNED_AT] = new Date();
  row[exported.SR_COLS.PAYLOAD_UID] = knownUid;
  row[exported.SR_COLS.PAYLOAD_TYPE] = 'SESSION_LOG';
  row[exported.SR_COLS.PRIMARY_JSON] =
    '{"summary":"a curator result long enough to read as model output"}';
  Object.keys(over || {}).forEach((k) => { row[Number(k)] = over[k]; });
  return row;
}

const KNOWN = { 'UID-1': true };
const QUEUED = { 'UID-1': 'SESSION_LOG' };

test('binding probe: a correctly bound row reports no issues', () => {
  const { exported } = load();
  assert.deepEqual(
    exported._srDiagnoseReturnRow_(returnRow(exported, 'UID-1'), KNOWN, QUEUED), []);
});

test('binding probe: a one-column shift is named as a shift, with the offset', () => {
  const { exported } = load();
  const C = exported.SR_COLS;
  const row = new Array(Object.keys(C).length).fill('');
  row[C.PAYLOAD_UID + 1] = 'UID-1';
  row[C.PAYLOAD_TYPE + 1] = 'SESSION_LOG';
  row[C.PRIMARY_JSON + 1] = '{"summary":"output one column too far right"}';

  const issues = exported._srDiagnoseReturnRow_(row, KNOWN, QUEUED);
  assert.ok(issues.some((m) => /shifted by 1 column/.test(m)), JSON.stringify(issues));
});

test('binding probe: a valid but WRONG Payload_Type is caught against what was queued', () => {
  const { exported } = load();
  const C = exported.SR_COLS;
  // The diagnosis with no cas-ccps equivalent. VECTOR_CLASSIFY is a perfectly
  // valid type, so nothing about the value looks wrong — but this UID was
  // queued as SESSION_LOG, and the two take different contracts.
  const issues = exported._srDiagnoseReturnRow_(
    returnRow(exported, 'UID-1', { [C.PAYLOAD_TYPE]: 'VECTOR_CLASSIFY' }), KNOWN, QUEUED);
  assert.ok(issues.some((m) => /was queued as "SESSION_LOG"/.test(m)), JSON.stringify(issues));
  assert.ok(issues.some((m) => /DIFFERENT output contracts/.test(m)),
    'and says the consequence: ' + JSON.stringify(issues));
});

test('binding probe: a wrong type WITHIN the same contract is flagged more softly', () => {
  const { exported } = load();
  const C = exported.SR_COLS;
  // EXTERNAL_DATA and SESSION_LOG are both Curator types, so the harvest
  // behaves identically. Still wrong, still worth saying, but not the same
  // severity — and conflating the two would train the reader to ignore it.
  const issues = exported._srDiagnoseReturnRow_(
    returnRow(exported, 'UID-1', { [C.PAYLOAD_TYPE]: 'EXTERNAL_DATA' }), KNOWN, QUEUED);
  assert.ok(issues.some((m) => /nothing breaks today/.test(m)), JSON.stringify(issues));
  assert.ok(!issues.some((m) => /DIFFERENT output contracts/.test(m)));
});

test('binding probe: an unrecognized Payload_Type explains the contract it will get', () => {
  const { exported } = load();
  const C = exported.SR_COLS;
  const issues = exported._srDiagnoseReturnRow_(
    returnRow(exported, 'UID-1', { [C.PAYLOAD_TYPE]: 'SESSION' }), KNOWN, QUEUED);
  assert.ok(issues.some((m) => /CLASSIFICATION contract/.test(m) && /NOT_ARRAY/.test(m)),
    'a mislabelled Curator result fails with a confusing array error: ' + JSON.stringify(issues));
});

test('binding probe: an empty Payload_Type is called out as defaulting wrongly', () => {
  const { exported } = load();
  const C = exported.SR_COLS;
  const issues = exported._srDiagnoseReturnRow_(
    returnRow(exported, 'UID-1', { [C.PAYLOAD_TYPE]: '' }), KNOWN, QUEUED);
  assert.ok(issues.some((m) => /takes the classification contract by default/.test(m)),
    JSON.stringify(issues));
});

test('binding probe: an Auditor value on a classification row is caught', () => {
  const { exported } = load();
  const C = exported.SR_COLS;
  // The classification contract writes verbatim with nothing to merge, so an
  // auditor value here is a mis-binding or a leftover from copying the
  // Curator flow's step.
  const issues = exported._srDiagnoseReturnRow_(returnRow(exported, 'UID-1', {
    [C.PAYLOAD_TYPE]: 'VECTOR_CLASSIFY',
    [C.PRIMARY_JSON]: '[{"theme":"UI"}] long enough to count as model output here',
    [C.AUDITOR_JSON]: '{"verdict":"PASS"}',
  }), KNOWN, { 'UID-1': 'VECTOR_CLASSIFY' });
  assert.ok(issues.some((m) => /Auditor_JSON is filled on a "VECTOR_CLASSIFY" row/.test(m)),
    JSON.stringify(issues));
});

test('binding probe: an Auditor value on a Curator row is perfectly fine', () => {
  const { exported } = load();
  const C = exported.SR_COLS;
  assert.deepEqual(exported._srDiagnoseReturnRow_(
    returnRow(exported, 'UID-1', { [C.AUDITOR_JSON]: '{"verdict":"PASS"}' }), KNOWN, QUEUED), []);
});

// The cause behind 95 of 113 unretryable AUDITOR_JSON_PARSE_FAILED rows in
// the live tab, and the one every binding check above is blind to: columns
// bound perfectly, value is the chat persona's prose report instead of the
// sign-off JSON.
test('binding probe: an Auditor returning the chat persona\'s prose report is named as a prompt mis-binding', () => {
  const { exported } = load();
  const C = exported.SR_COLS;
  const issues = exported._srDiagnoseReturnRow_(returnRow(exported, 'UID-1', {
    [C.AUDITOR_JSON]: '[\u{1F6E1} THE AUDITOR]:\n\n[TRIGGER: PROPOSAL STRESS-TEST]\n\n' +
      '[\u{1F4CB} CONSTRAINTS CITED]:\n- PIVOTS_AND_LESSONS: no JSON anywhere in this report.',
  }), KNOWN, QUEUED);
  assert.ok(issues.some((m) => /holds no JSON object at all/.test(m)), JSON.stringify(issues));
  assert.ok(issues.some((m) => /PERSONA_AUDITOR_V5_1\.md/.test(m)),
    'names the wrong prompt by file: ' + JSON.stringify(issues));
  assert.ok(issues.some((m) => /CURATOR_AUDITOR_SYSTEM_PROMPT/.test(m)),
    'and the right one to bind instead: ' + JSON.stringify(issues));
});

test('binding probe: an Auditor wrapped in prose but still carrying its JSON is NOT flagged', () => {
  const { exported } = load();
  const C = exported.SR_COLS;
  // _srExtractJsonLoose_() recovers this shape, so the harvest succeeds and
  // the probe must stay quiet — flagging it would train the reader to ignore
  // the real case above. This is exactly what the Curator side does, which is
  // why its 113 live primaries all parsed while the Auditor's did not.
  assert.deepEqual(exported._srDiagnoseReturnRow_(returnRow(exported, 'UID-1', {
    [C.AUDITOR_JSON]: '[\u{1F6E1} THE AUDITOR]: verification gate passed.\n\n' +
      '{"status":"PASSED","unverified_claims_count":0,"trace_log":[]}',
  }), KNOWN, QUEUED), []);
});

test('binding probe: no output at all is not blamed on Returned_At', () => {
  const { exported } = load();
  const C = exported.SR_COLS;
  // Same bug cas-ccps's probe shipped with: a Date stringifies to ~50 chars,
  // so including Returned_At in the longest-cell scan made an empty
  // Primary_JSON read as "your output landed in Returned_At".
  const issues = exported._srDiagnoseReturnRow_(
    returnRow(exported, 'UID-1', { [C.PRIMARY_JSON]: '' }), KNOWN, QUEUED);
  assert.ok(issues.some((m) => /not reaching this row at all/.test(m)), JSON.stringify(issues));
  assert.ok(!issues.some((m) => /column 1/.test(m)), JSON.stringify(issues));
});

test('binding probe: an already-harvested row is not scolded for its bookkeeping', () => {
  const { exported } = load();
  const C = exported.SR_COLS;
  assert.deepEqual(exported._srDiagnoseReturnRow_(returnRow(exported, 'UID-1', {
    [C.HARVEST_STATUS]: 'HARVESTED', [C.ATTEMPTS]: 1,
  }), KNOWN, QUEUED), []);
});

test('binding probe: the logged binding is derived from the harvest\'s own columns', () => {
  const { exported, sandbox } = load();
  const ctx = seed(exported, sandbox);
  const report = exported.checkStudioFlowBinding();
  assert.equal(report.expected.length, Object.keys(exported.SR_COLS).length);
  const primary = report.expected.find((e) => e.header === 'Primary_JSON');
  assert.equal(primary.column, exported.SR_COLS.PRIMARY_JSON + 1);
  assert.match(primary.owner, /Flow writes this/);
  const status = report.expected.find((e) => e.header === 'Harvest_Status');
  assert.match(status.owner, /leave EMPTY/);
  // And the seeded return row from seed() is correctly bound, so the probe
  // and the fixtures agree rather than contradicting each other.
  assert.equal(report.problems.length, 0, JSON.stringify(report.problems, null, 2));
});

test('binding probe: a SHORT but valid output is not reported as missing', () => {
  const { exported } = load();
  const C = exported.SR_COLS;
  // '{"summary":"s"}' is 15 characters — shorter than the longest-cell
  // threshold, and a perfectly valid Curator result. The heuristic used to
  // read it as "nothing is arriving", which is a false alarm on a working
  // flow and worse than no probe at all.
  ['{"summary":"s"}', '[{"theme":"UI"}]'].forEach((out) => {
    const issues = exported._srDiagnoseReturnRow_(
      returnRow(exported, 'UID-1', { [C.PRIMARY_JSON]: out }), KNOWN, QUEUED);
    assert.deepEqual(issues, [], 'flagged a valid short output ' + JSON.stringify(out) +
      ': ' + JSON.stringify(issues));
  });
});

// On real sessions the Curator copied the RTP Curator JSON the transcript
// ends with: numeric vector_weights and no alignment_observations. The
// harvest forces CURATOR_PROMPT.md Rules 1 and 2 before the doc is written.
test('curator output: numeric vector_weights become null, a missing alignment_observations gets the empty skeleton', () => {
  const { exported } = load();
  const copied = JSON.stringify({
    schema_version: '5.0',
    session_metadata: { session_id: 'x' },
    vector_weights: { ARCHITECTURE: 0.9, GAS_DEVELOPMENT: 0.7 },
  });
  const out = exported._srPrepareDocText_('SESSION_LOG', copied, '{"status":"FAILED","unverified_claims_count":2}');
  assert.equal(out.ok, true, out.error);
  const parsed = JSON.parse(out.text);
  assert.equal(parsed.vector_weights, null);
  assert.equal(parsed.alignment_observations.relational_signal, null);
  assert.deepEqual(parsed.alignment_observations.confidence_deltas, {
    admin_ghost: 0, relational_targets: 0, necessary_struggle: 0, prime_directive: 0, temporal_constraints: 0,
  });
  // The audit verdict is merged unchanged: a FAILED audit is still rejected.
  assert.deepEqual(parsed.auditor_sign_off, { status: 'FAILED', unverified_claims_count: 2 });
});

test('curator output: alignment_observations the Curator did write is kept as is', () => {
  const { exported } = load();
  const ao = { relational_signal: 'Protected the Friday block', confidence_deltas: { relational_targets: 0.05 } };
  const out = exported._srPrepareDocText_('SESSION_LOG', JSON.stringify({ vector_weights: null, alignment_observations: ao }), '');
  assert.deepEqual(JSON.parse(out.text).alignment_observations, ao);
});

test('classification output is not normalized', () => {
  const { exported } = load();
  const raw = '[{"exchange_type":"DECISION","sentences":[]}]';
  assert.equal(exported._srPrepareDocText_('VECTOR_CLASSIFY', raw, '').text, raw);
});

// Studio rewrites file names into Google redirect links when it fills a
// variable, and a value that passed through two steps is wrapped twice.
// Observed on LOG-1789057946401-e3d648f9_CH01: the Auditor failed two true
// claims over the wrapping, and its own "Auditor\'s" lost the sign-off.
const ONCE = 'https://www.google.com/url?q=https://smart_drop_zone.gs&sa=E&source=workflows';
const TWICE = 'https://www.google.com/url?q=https://www.google.com/url?q%3Dhttps://smart_drop_zone.gs%26sa%3DE%26source%3Dworkflows&sa=E&source=workflows';

test('_srUnwrapStudioLinks_: a wrapped file name, once or twice, becomes the plain name', () => {
  const { exported } = load();
  assert.equal(exported._srUnwrapStudioLinks_('Deploy the ' + ONCE + ' module'), 'Deploy the smart_drop_zone.gs module');
  assert.equal(exported._srUnwrapStudioLinks_('Deploy the ' + TWICE + ' module'), 'Deploy the smart_drop_zone.gs module');
  assert.equal(exported._srUnwrapStudioLinks_(
    'see https://www.google.com/url?q=https://RTP.md&sa=E&source=workflows'), 'see RTP.md');
});

test('_srUnwrapStudioLinks_: a wrapped real link keeps its address, and other text is untouched', () => {
  const { exported } = load();
  assert.equal(exported._srUnwrapStudioLinks_(
    'https://www.google.com/url?q=https://docs.google.com/document/d/abc&sa=E&source=workflows'),
  'https://docs.google.com/document/d/abc');
  const plain = 'No links here, just https://example.com/page and smart_drop_zone.gs.';
  assert.equal(exported._srUnwrapStudioLinks_(plain), plain);
});

test('_srParseJson_: repairs a stray backslash-quote escape, and a real error still throws the original message', () => {
  const { exported } = load();
  assert.deepEqual(exported._srParseJson_('{"a":"Auditor\\\'s threshold"}'), { a: "Auditor's threshold" });
  assert.throws(() => exported._srParseJson_('{"a": oops}'), /Unexpected token|not valid JSON/);
});

test('curator output: wrapped file names are unwrapped and a backslash-quote in the Auditor pass no longer loses the sign-off', () => {
  const { exported } = load();
  const primary = JSON.stringify({ dynamic_state: { next_steps: ['Deploy the ' + ONCE + ' module'] } });
  const auditor = '{"status":"PASSED","unverified_claims_count":0,"trace_log":[{"json_claim":"Deploy the ' +
    TWICE + ' module","source_evidence":"Let me know if you would like me to adjust the Auditor\\\'s threshold",' +
    '"verdict":"VERIFIED","kind":"ACCURACY"}]}';
  const out = exported._srPrepareDocText_('SESSION_LOG', primary, auditor);
  assert.equal(out.ok, true, out.error);
  assert.ok(!/google\.com\/url/.test(out.text), out.text);
  const parsed = JSON.parse(out.text);
  assert.equal(parsed.dynamic_state.next_steps[0], 'Deploy the smart_drop_zone.gs module');
  assert.equal(parsed.auditor_sign_off.trace_log[0].json_claim, 'Deploy the smart_drop_zone.gs module');
  assert.match(parsed.auditor_sign_off.trace_log[0].source_evidence, /Auditor's threshold/);
});
