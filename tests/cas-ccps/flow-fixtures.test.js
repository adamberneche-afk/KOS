'use strict';
// Regression tests for 39_FlowFixtures.js — persistent dummy data parked at
// every flow's trigger condition, so a flow can be built and Test Run in
// Studio's UI against something real.
//
// What matters here, in priority order:
//   1. Every flow gets a row at the RIGHT status. A fixture parked at the
//      wrong status is worse than none — the flow silently never fires and
//      you debug the flow instead of the fixture.
//   2. Idempotency. These are meant to be re-run as live flows consume them,
//      so a second run must not duplicate.
//   3. Removal is exact. It must clear fixtures and nothing else — this runs
//      against a spreadsheet holding real student rows.
//   4. The namespaces stay separate from 35_FlowPreflightAndCanary.js's
//      canary markers, so neither one's cleanup can eat the other's rows.
//
// Loaded with the central-ledger files the fixtures reference: 00_SharedConfig.js
// (getConfig_/LEDGER), 24_WarmUpBridge.js (00's WQ columns),
// 37_FlowInputBuilder.js (FI, _fiEnsureTab_) and the fixtures themselves.
// 22_LessonContextHandler.js comes along because 24_WarmUpBridge.js calls its
// _normalizeLessonDateCell_ — same one GAS project, see
// tools/gas-lint/project-map.json.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);
const FILES = [
  S('00_SharedConfig.js'), S('00r_RunRecord.js'), S('00k_FlowPause.js'), S('00f_SystemTextScreen.js'), S('00c_CentralLedgerShared.js'), S('00d_TeacherDashboardShared.js'), S('00e_StudentDashboardShared.js'), S('63_DocHeader.js'), S('22_LessonContextHandler.js'), S('23_StudentProfileManager.js'),
  S('24_WarmUpBridge.js'),
  S('80_WarmUpPoints.js'), S('25_WarmUpWriter.js'), S('00s_SafetyWords.js'), S('96_WritingAlerts.js'), S('96b_WritingCheck.js'), S('32_CompetencyRubricImporter.js'), S('37_FlowInputBuilder.js'), S('37d_ReadingCopy.js'), S('40b_NameFilter.js'), S('39e_ConsistencyProbe.js'), S('39g_HeldFeedback.js'), S('39h_HeldFeedbackRows.js'), S('43_DeployVersionMarker_CentralLedger.js'), S('68_LessonParts.js'), S('39_FlowFixtures.js'),
  S('55b_LessonAssignmentData.js'), S('55c_Lessons.js'), S('41_WarmUpFlowBridge.js'), S('41c_WarmUpReadingLevel.js'), S('41g_WarmUpExpiry.js'),
  // 15b holds FLOW_2_SYSTEM_PROMPT and 40 holds substituteFlowPrompt_. Both
  // are bound to cas-ccps:central-ledger alongside everything above, so they
  // are in scope in production — but this sandbox was loading neither, and
  // _fiBuildPromptText_ degrades to "" when they are missing rather than
  // throwing. The result was a fixture seeding an empty PromptText while the
  // tests looked green. Load the real scope, so the tests see what Studio
  // would.
  S('15b_StudioFlowPrompts_Flow2_Revised.js'), S('40_FlowPrompts.js'), S('55e_Courses.js'),
  // The harvest's own collaborators: 37b parses the answer and writes the
  // evidence, 04 holds scanCompliance_/extractScrRating_ that 37b reads
  // with, and 03 holds the STG_* column map _fiMarkStagingComplete_ indexes
  // by. All four are bound to cas-ccps:central-ledger, so all four are in
  // scope in production (gas-lint Check K).
  S('37b_Flow2Evidence.js'), S('37c_QuoteCheck.js'), S('04_Form2_TurnInGate.js'),
  S('03_QueueBridge.js'),
];

function load() {
  return loadGasFiles(FILES, [
    'installFlowFixtures', 'installFlow1Fixture', 'installFlow2Fixture', 'checkFlow2Fixture', 'removeFlow2Fixture',
    '_fiFindTeacherMatrixRow_',
    'installWarmUpFixtures', 'checkFlowFixtures', 'removeFlowFixtures',
    'FI', 'WQ', 'WQ', 'WQ',
    'WQ', 'WQ', 'WQ_BASE_WIDTH',
    'FX_QUEUE_PREFIX', 'FX_CONFIG_PREFIX', 'FX_TEACHER_EMAIL', 'FX_STUDENT_EMAIL',
    // 41_WarmUpFlowBridge.js — the fixtures exist to feed it, so the
    // end-to-end tests at the bottom of this file drive it directly.
    'buildWarmUpFlowInputs', 'wfbBuildFlow3Fields_', 'evaluateWarmUpDoc_',
    'WQ',
    'WQ', 'WQ', 'WFB_INPUT_TABS',
    'WFB_FLOW3_HEADERS', 'WFB_FLOW4_HEADERS',
    'RESPONSE_ZONE_MARKER',
    // 37_FlowInputBuilder.js's harvest — the Flow 2 fixture's consumer. The
    // tests at the bottom of this file drive the fixture through it.
    'harvestFlowInputResults', 'STG_STATUS',
  ]);
}

function setUp(sandbox, opts = {}) {
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('ADMIN_SS_ID', ss.getId());
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  if (opts.adminRootFolderId !== null) {
    props.setProperty('ADMIN_ROOT_FOLDER_ID', opts.adminRootFolderId || 'fake-root-folder');
  }
  ss.insertSheet('RubricQueue').appendRow([
    'Timestamp', 'TeacherEmail', 'TeacherName', 'Subject', 'CourseName',
    'Tier', 'RubricText', 'PromptTemplateID', 'TeacherMatrixSsId', 'Status']);
  if (opts.warmUpQueue !== false) {
    ss.insertSheet('Ledger'); // the name filter's roster (40b)
    ss.insertSheet('WarmUpQueue').appendRow(new Array(21).fill('header'));
  }
  // SpreadsheetApp.create() doesn't self-register for openById() in this
  // harness the way the real API does — bridge it so the fixtures' own
  // scratch-spreadsheet creation resolves.
  const realCreate = sandbox.SpreadsheetApp.create;
  sandbox.SpreadsheetApp.create = function (name) {
    const created = realCreate.call(sandbox.SpreadsheetApp, name);
    sandbox.SpreadsheetApp._registry.set(created.getId(), created);
    return created;
  };
  return ss;
}

// ── Every flow gets a row at the right status ────────────────────────────────

test('installFlowFixtures: seeds all five flows, each at its own trigger status', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);

  const result = exported.installFlowFixtures();
  assert.equal(result.seeded, 5, 'Flow 1 + Flow 2 + three warm-up rows');

  // Flow 1 — RubricQueue, PENDING_EXTRACTION (status is column 10, index 9).
  const rq = ss.getSheetByName('RubricQueue').getDataRange().getValues();
  const rqRow = rq.find((r) => String(r[1]).trim() === exported.FX_TEACHER_EMAIL);
  assert.ok(rqRow, 'a RubricQueue fixture row exists');
  assert.equal(rqRow[9], 'PENDING_EXTRACTION');

  // Flow 2 — FlowInput, READY.
  const fi = ss.getSheetByName('FlowInput').getDataRange().getValues();
  const fiRow = fi.find((r) => String(r[exported.FI.STUDENT_EMAIL]).trim() === exported.FX_STUDENT_EMAIL);
  assert.ok(fiRow, 'a FlowInput fixture row exists');
  assert.equal(fiRow[exported.FI.READY_STATUS], 'READY');

  // Flows 3/4 — WarmUpQueue, one row at each watched status, and a returning
  // student's row for Flow 3's lead-in (Flow 5 merged in, 2026-11-01). The
  // machine is PENDING -> DELIVERED -> PENDING_EVAL -> SCORED,
  // and Flow 4 triggers on PENDING_EVAL (not DELIVERED — that hop belongs to
  // 25_WarmUpWriter.js), so all three Studio-watched statuses must be present
  // at once or one of the three flows has nothing to build against.
  const wq = ss.getSheetByName('WarmUpQueue').getDataRange().getValues();
  const statusOf = (suffix) => {
    const row = wq.find((r) =>
      String(r[exported.WQ.QUEUE_ID]).trim() === exported.FX_QUEUE_PREFIX + suffix);
    return row ? String(row[exported.WQ.STATUS]).trim() : null;
  };
  assert.equal(statusOf('F3L'), 'PENDING');
  assert.equal(statusOf('F3'), 'PENDING');
  assert.equal(statusOf('F4'), 'PENDING_EVAL');
});

test('installFlow2Fixture: the FlowInput row is fully populated, so every Studio chip resolves', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  exported.installFlow2Fixture();

  const fi = ss.getSheetByName('FlowInput').getDataRange().getValues();
  const row = fi[fi.length - 1];
  const FI = exported.FI;

  // The whole point of the fixture: no blanks in anything Ask Gemini reads,
  // because a blank chip is indistinguishable from a broken binding.
  [
    FI.STUDENT_FILE_ID, FI.CONFIG_ID, FI.TEACHER_EMAIL, FI.STUDENT_EMAIL,
    FI.STUDENT_DOC_URL, FI.UNIT_NAME, FI.TIER, FI.PERSONA,
    FI.MILESTONE_1, FI.MILESTONE_2, FI.MILESTONE_3, FI.MILESTONE_4,
    FI.DEFINITION_OF_DONE,
    FI.MILESTONE_1_COMPETENCY_ID, FI.MILESTONE_2_COMPETENCY_ID,
    FI.MILESTONE_3_COMPETENCY_ID, FI.MILESTONE_4_COMPETENCY_ID,
    FI.READY_STATUS,
  ].forEach((idx) => {
    assert.ok(String(row[idx]).trim().length > 0, 'column ' + idx + ' must not be blank');
  });

  assert.match(String(row[FI.STUDENT_DOC_URL]), /^https:\/\/docs\.google\.com\/document\/d\/.+\/edit$/);
  assert.equal(row[FI.GEMINI_FULL_OUTPUT], '', 'left empty — Studio writes this');
  // Non-numeric on purpose: _fiMarkStagingComplete_ then finds no matching
  // STAGING_PIPELINE row and says so, rather than completing a real one.
  assert.ok(Number.isNaN(parseInt(row[FI.STAGING_ROW_REF], 10)));
});

// installFlow2Fixture(2) (2026-11-15): two rows, READY in one write, so
// Studio's starter groups them into one run, as when two students submit
// together. Each has its own StagingRowRef, doc and assignment, and
// checkFlow2Fixture() says whether each got its own feedback.
test('installFlow2Fixture(2): two READY rows in one write, each its own ref, doc and assignment', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  const sheet = () => ss.getSheetByName('FlowInput');
  const res = exported.installFlow2Fixture(2);
  assert.equal(res.seeded, 2);
  const FI = exported.FI;
  const rows = sheet().getDataRange().getValues().slice(1).filter((r) => String(r[FI.CONFIG_ID]).startsWith('VDOE-FIXTURE-'));
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => r[FI.STAGING_ROW_REF]), ['FIXTURE', 'FIXTURE-2']);
  assert.deepEqual(rows.map((r) => r[FI.READY_STATUS]), ['READY', 'READY']);
  assert.notEqual(rows[0][FI.STUDENT_FILE_ID], rows[1][FI.STUDENT_FILE_ID], 'two docs');
  assert.notEqual(rows[0][FI.UNIT_NAME], rows[1][FI.UNIT_NAME], 'two assignments');
  rows.forEach((r) => assert.ok(String(r[FI.PROMPT_TEXT]).includes(r[FI.UNIT_NAME]), 'each prompt is its own'));
  // A second install is refused until removeFlow2Fixture().
  assert.equal(exported.installFlow2Fixture(2).skipped, 1);
});

test('installFlow2Fixture(2): both rows are written by one range write, not two appends', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  exported.installFlow2Fixture(1); // creates the tab the way the single install does
  exported.removeFlow2Fixture();
  const sheet = ss.getSheetByName('FlowInput');
  let appends = 0, ranges = 0;
  const realAppend = sheet.appendRow.bind(sheet);
  sheet.appendRow = (r) => { appends++; return realAppend(r); };
  const realGetRange = sheet.getRange.bind(sheet);
  sheet.getRange = (...a) => { if (a.length === 4 && a[2] === 2) ranges++; return realGetRange(...a); };
  exported.installFlow2Fixture(2);
  assert.equal(appends, 0);
  assert.equal(ranges, 1, 'one setValues covering both rows');
});

test('checkFlow2Fixture: its own feedback passes; mixed, copied or missing feedback does not', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  exported.installFlow2Fixture(2);
  const FI = exported.FI;
  const sheet = ss.getSheetByName('FlowInput');
  const rowOf = (ref) => sheet.getDataRange().getValues().findIndex((r) => r[FI.STAGING_ROW_REF] === ref) + 1;
  const put = (ref, out) => sheet.getRange(rowOf(ref), FI.GEMINI_FULL_OUTPUT + 1).setValue(out);
  assert.equal(exported.checkFlow2Fixture().ok, false, 'no output yet');
  put('FIXTURE', 'The campaign targets the right demographic.');
  put('FIXTURE-2', 'Your pretzel pricing and stadium risk plan are clear.');
  assert.equal(exported.checkFlow2Fixture().ok, true);
  put('FIXTURE-2', 'The campaign targets the right demographic.');
  assert.equal(exported.checkFlow2Fixture().ok, false, 'the same output in both rows');
  put('FIXTURE-2', 'Your concession plan is fine, and so is the promotional campaign.');
  assert.equal(exported.checkFlow2Fixture().ok, false, 'mentions the other assignment');
});

test('checkFlow2Fixture: says whether the AI was given the work, and a "NO" fails it', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  exported.installFlow2Fixture(1);
  const FI = exported.FI;
  const sheet = ss.getSheetByName('FlowInput');
  const i = sheet.getDataRange().getValues().findIndex((r) => r[FI.STAGING_ROW_REF] === 'FIXTURE');
  const sent = /"run":"([^"]*)","prompt":"([^"]*)"/.exec(sheet.getDataRange().getValues()[i][FI.PROMPT_TEXT]);
  const logs = [];
  sandbox.Logger.log = (m) => logs.push(String(m));
  const check = (received) => {
    logs.length = 0;
    sheet.getRange(i + 1, FI.GEMINI_FULL_OUTPUT + 1).setValue('The campaign targets the right demographic.\n[RUN_INFO: ' +
      JSON.stringify({ run: sent[1], prompt: sent[2], model: 'm', received }) + ']');
    return [exported.checkFlow2Fixture().ok, /given the student's work: (NO|YES|not answered)/.exec(logs.join('\n'))[1]];
  };
  assert.deepEqual(check('YES'), [true, 'YES']);
  assert.deepEqual(check('NO'), [false, 'NO']);
  assert.deepEqual(check(undefined), [true, 'not answered']);
});

test('removeFlow2Fixture clears both fixture rows and trashes both docs', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  const res = exported.installFlow2Fixture(2);
  const trashed = [];
  sandbox.DriveApp.getFileById = (id) => ({ setTrashed() { trashed.push(id); } });
  const r = exported.removeFlow2Fixture();
  assert.equal(r.cleared, 2);
  assert.deepEqual(trashed.sort(), res.rows.map((x) => x.studentFileId).sort());
  const FI = exported.FI;
  assert.equal(ss.getSheetByName('FlowInput').getDataRange().getValues().slice(1)
    .filter((x) => String(x[FI.CONFIG_ID]).startsWith('VDOE-FIXTURE-')).length, 0);
});

test('installWarmUpFixtures: snapshots are valid JSON carrying the keys the flows read', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  exported.installWarmUpFixtures();

  const wq = ss.getSheetByName('WarmUpQueue').getDataRange().getValues();
  const rowFor = (suffix) => wq.find((r) =>
    String(r[exported.WQ.QUEUE_ID]).trim() === exported.FX_QUEUE_PREFIX + suffix);

  // Flow 3 reads lesson_context_snapshot + student_profile_snapshot and
  // resolves the doc folder from admin_root_folder_id.
  const f3 = rowFor('F3');
  const ctx = JSON.parse(f3[exported.WQ.LESSON_CTX_SNAP]);
  const profile = JSON.parse(f3[exported.WQ.STUDENT_PROFILE_SNAP]);
  ['lesson_id', 'objective', 'competency_ids', 'course_name', 'admin_root_folder_id',
   'pacing_prior_connection'].forEach((k) => {
    assert.ok(k in ctx, 'lesson context must carry ' + k);
  });
  ['student_email', 'competency_gaps', 'warmup_scores', 'shadow_matrix'].forEach((k) => {
    assert.ok(k in profile, 'profile must carry ' + k);
  });

  // The F3L row is the RETURNING-student case: Flow 3 writes its lead-in
  // from the prior response.
  const f5ctx = JSON.parse(rowFor('F3L')[exported.WQ.LESSON_CTX_SNAP]);
  assert.ok(f5ctx.flow5_prior_response, 'the lead-in needs a prior response to connect');
  assert.ok(f5ctx.flow5_prior_date);
  assert.ok('flow5_prior_score' in f5ctx);
  assert.equal('flow5_prior_response' in ctx, false,
    'the Flow 3 row is the first-week case and must NOT carry prior-response data');

  // Flow 4 reads response_text off the trigger row, not from the doc.
  assert.ok(String(rowFor('F4')[exported.WQ.RESPONSE_TEXT]).trim().length > 0);
});

test('installWarmUpFixtures: reports cleanly when the WarmUpQueue tab does not exist', () => {
  const { exported, sandbox } = load();
  setUp(sandbox, { warmUpQueue: false });

  const result = exported.installWarmUpFixtures();
  assert.equal(result.seeded, 0);
  assert.match(result.error, /WarmUpQueue/);
});

// ── Idempotency: fixtures are meant to be re-run ─────────────────────────────

test('installFlowFixtures: a second run seeds nothing and duplicates nothing', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);

  exported.installFlowFixtures();
  const second = exported.installFlowFixtures();

  assert.equal(second.seeded, 0);
  // skipped counts ROWS, symmetric with seeded — 1 + 1 + 3, not one per flow.
  assert.equal(second.skipped, 5, 'every already-present row is reported, not one per flow');

  const count = (tab, idx, needle) => ss.getSheetByName(tab).getDataRange().getValues()
    .filter((r) => String(r[idx]).trim() === needle).length;
  assert.equal(count('RubricQueue', 1, exported.FX_TEACHER_EMAIL), 1);
  assert.equal(count('FlowInput', exported.FI.STUDENT_EMAIL, exported.FX_STUDENT_EMAIL), 1);
  assert.equal(count('WarmUpQueue', exported.WQ.QUEUE_ID, exported.FX_QUEUE_PREFIX + 'F3'), 1);
});

// ── checkFlowFixtures ────────────────────────────────────────────────────────

test('checkFlowFixtures: reports 5 of 5 ready once seeded, 0 of 5 before', () => {
  const { exported, sandbox } = load();
  setUp(sandbox);

  const before = exported.checkFlowFixtures();
  assert.equal(before.ready, 0);
  assert.equal(before.total, 5);

  exported.installFlowFixtures();
  const after = exported.checkFlowFixtures();
  assert.equal(after.ready, 5);
});

test('checkFlowFixtures: a consumed fixture reads as not-ready, and says why', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  exported.installFlowFixtures();

  // Simulate a live Flow 3 having delivered its lead-in fixture, which is
  // what success looks like from the flow's side.
  const wq = ss.getSheetByName('WarmUpQueue');
  const data = wq.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][exported.WQ.QUEUE_ID]).trim() === exported.FX_QUEUE_PREFIX + 'F3L') {
      wq.getRange(i + 1, exported.WQ.STATUS + 1).setValue('DELIVERED');
    }
  }

  const report = exported.checkFlowFixtures();
  assert.equal(report.ready, 4);
  const f5 = report.report.find((r) => r.label.indexOf('Flow 3 (lead-in)') === 0);
  assert.equal(f5.ok, false);
  assert.match(f5.detail, /already consumed it/,
    'must explain that a consumed fixture is a pass for the flow, not a failure');
});

// ── Removal is exact ─────────────────────────────────────────────────────────

test('removeFlowFixtures: clears every fixture row and leaves real rows untouched', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);

  // Real rows that must survive, in every tab the remover touches.
  ss.getSheetByName('RubricQueue').appendRow([
    new Date(), 'real.teacher@ccpsnet.net', 'Real Teacher', 'CTE', 'Real Course',
    'Tier 1 Core', 'Real rubric text', 'real-template-id', 'real-matrix-id',
    'PENDING_EXTRACTION']);
  const realWq = new Array(21).fill('');
  realWq[exported.WQ.QUEUE_ID] = 'WUQ-REAL-1';
  realWq[exported.WQ.STATUS] = 'PENDING';
  ss.getSheetByName('WarmUpQueue').appendRow(realWq);

  exported.installFlowFixtures();
  const result = exported.removeFlowFixtures();

  assert.equal(result.cleared, 5);

  const gone = (tab, idx, needle) => ss.getSheetByName(tab).getDataRange().getValues()
    .every((r) => String(r[idx]).trim() !== needle);
  assert.ok(gone('RubricQueue', 1, exported.FX_TEACHER_EMAIL));
  assert.ok(gone('FlowInput', exported.FI.STUDENT_EMAIL, exported.FX_STUDENT_EMAIL));
  assert.ok(gone('WarmUpQueue', exported.WQ.QUEUE_ID, exported.FX_QUEUE_PREFIX + 'F3L'));

  const survives = (tab, idx, needle) => ss.getSheetByName(tab).getDataRange().getValues()
    .some((r) => String(r[idx]).trim() === needle);
  assert.ok(survives('RubricQueue', 1, 'real.teacher@ccpsnet.net'), 'real rubric row survives');
  assert.ok(survives('WarmUpQueue', exported.WQ.QUEUE_ID, 'WUQ-REAL-1'), 'real queue row survives');
});

test('removeFlowFixtures: trashes the scratch files the fixtures created', () => {
  const { exported, sandbox } = load();
  setUp(sandbox);
  exported.installFlowFixtures();

  const result = exported.removeFlowFixtures();
  // Flow 1's prompt template + its scratch TeacherMatrix, and Flow 2's
  // student doc. Flow 3's own doc column is empty until a live flow fills it.
  assert.ok(result.trashed >= 3, 'trashed ' + result.trashed + ', expected at least 3');
});

test('removeFlowFixtures: on a spreadsheet with no fixtures, clears nothing and does not throw', () => {
  const { exported, sandbox } = load();
  setUp(sandbox);
  const result = exported.removeFlowFixtures();
  assert.equal(result.cleared, 0);
});

// ── Namespace separation from the canaries ───────────────────────────────────

test('fixture markers never collide with the canary markers in file 35', () => {
  const { exported } = load();
  // 35_FlowPreflightAndCanary.js uses VDOE-CANARY-* and canary-test+*@example.invalid.
  // If either namespace ever overlapped, one cleanup could eat the other's rows.
  assert.equal(exported.FX_CONFIG_PREFIX.indexOf('CANARY'), -1);
  assert.equal(exported.FX_QUEUE_PREFIX.indexOf('CANARY'), -1);
  assert.equal(exported.FX_TEACHER_EMAIL.indexOf('canary'), -1);
  assert.equal(exported.FX_STUDENT_EMAIL.indexOf('canary'), -1);
  // And both stay inside the reserved, non-deliverable TLD.
  assert.ok(exported.FX_TEACHER_EMAIL.endsWith('@example.invalid'));
  assert.ok(exported.FX_STUDENT_EMAIL.endsWith('@example.invalid'));
});

// ── The fixtures against 41_WarmUpFlowBridge.js ──────────────────────────────
//
// The whole point of the warm-up fixtures is that Flows 3, 4 and 5 have
// something to match. Seeding a WarmUpQueue row at the right STATUS is not
// enough for that — the bridge also has to be able to materialize an input
// row from it, and each flow needs different things present before it can:
//
//   Flow 5  a flow5_prior_response inside the lesson snapshot
//   Flow 3  BOTH snapshots, parseable, with the folder-path fields
//   Flow 4  a real Doc_ID whose document carries the zone markers
//
// Flow 4 is the one that silently didn't work: a status-only row makes
// wfbBuildFlow4Row_ log "no Doc_ID — skipped" and write nothing, so the flow
// had nothing to latch onto while the fixture looked installed.

test('the fixtures materialize input rows for Flows 3 and 4 (Flow 5 retired)', () => {
  const { exported, sandbox } = load();
  setUp(sandbox);
  exported.installWarmUpFixtures();

  const built = exported.buildWarmUpFlowInputs();
  assert.equal(built.flow3, 2, 'Flow 3, with and without a last answer: ' + JSON.stringify(built));
  assert.equal(built.flow4, 1, 'Flow 4 — a status-only fixture would be 0 here: ' +
    JSON.stringify(built));
});

test('materializing twice does not duplicate — two docs per student would follow', () => {
  const { exported, sandbox } = load();
  setUp(sandbox);
  exported.installWarmUpFixtures();
  exported.buildWarmUpFlowInputs();
  const second = exported.buildWarmUpFlowInputs();
  assert.equal(second.flow3 + second.flow4, 0);
  assert.equal(second.skipped, 3);
});

test('the Flow 4 fixture brings a real document, with extractable zones', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  exported.installWarmUpFixtures();

  const rows = ss.getSheetByName('WarmUpQueue').getDataRange().getValues();
  const f4 = rows.find((r) => String(r[exported.WQ.QUEUE_ID]).indexOf('F4') !== -1);
  assert.ok(f4, 'the F4 fixture row exists');
  const docId = String(f4[exported.WQ.DOC_ID] || '').trim();
  assert.ok(docId, 'and carries a Doc_ID — without one Flow 4 materializes nothing');

  // The assertion that matters: the reader the bridge actually uses can find
  // both zones. Marker strings copied from the reader rather than retyped.
  const extracted = exported.evaluateWarmUpDoc_(docId, 'WUQ-FIXTURE-F4');
  assert.equal(extracted.error, null, JSON.stringify(extracted));
  assert.match(extracted.promptText, /FIXTURE PROMPT/);
  assert.ok(extracted.responseText.length > 20, 'response: ' + extracted.responseText);
  assert.ok(extracted.wordCount > 5);
});

test('the Flow 4 fixture carries a word-count score, so its total is not blank-scored', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  exported.installWarmUpFixtures();
  const rows = ss.getSheetByName('WarmUpQueue').getDataRange().getValues();
  const f4 = rows.find((r) => String(r[exported.WQ.QUEUE_ID]).indexOf('F4') !== -1);
  // The harvest reads this cell rather than recomputing it, so a 0 here would
  // score a plausible response as if it had been left empty — reading as a
  // scoring bug rather than a fixture gap.
  assert.ok(Number(f4[exported.WQ.WORD_COUNT_SCORE]) > 0);
});

test('the seeded profile drives a real archetype branch, not the fallback tail', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  exported.installWarmUpFixtures();

  const rows = ss.getSheetByName('WarmUpQueue').getDataRange().getValues();
  const f3 = rows.find((r) => String(r[exported.WQ.QUEUE_ID]).indexOf('F3') !== -1);
  const lesson = JSON.parse(String(f3[exported.WQ.LESSON_CTX_SNAP]));
  const profile = JSON.parse(String(f3[exported.WQ.STUDENT_PROFILE_SNAP]));

  // evaluation_signals must be the OBJECT shape. As a plain string array this
  // silently produced "- : (strengths: None; gaps: None)" in the prompt and
  // fell through to a gaps-based BRIDGE, so the fixture exercised nothing.
  assert.equal(typeof profile.evaluation_signals[0], 'object');
  assert.ok(profile.evaluation_signals[0].indicators.strengths.length > 0);

  const fields = exported.wfbBuildFlow3Fields_(lesson, profile);
  assert.equal(fields.archetype, 'CONCRETE_SCENARIO',
    'application strong + analysis gap + engagement 2 should reach this row');
  assert.equal(fields.mode, 'A', 'the fixture snapshot carries a warmup_anchor');
  assert.match(fields.evaluationSignals, /strengths: application/);
  assert.ok(fields.evaluationSignals.indexOf('strengths: None') === -1,
    'a string-array signal would render as None here');
});

// P0-02: the archetype chosen when Flow 3's input row is built is written to
// WarmUpQueue column 19, where 23's shadow matrix reads it back. Nothing used
// to write it, so the matrix never learned anything.
test('building Flow 3\'s input records the chosen archetype on the queue row, once', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  exported.installWarmUpFixtures();
  const archetypeOf = (suffix) => {
    const rows = ss.getSheetByName('WarmUpQueue').getDataRange().getValues();
    const r = rows.find((x) => String(x[exported.WQ.QUEUE_ID]).indexOf(suffix) !== -1);
    return String(r[exported.WQ.ARCHETYPE] || '');
  };
  assert.equal(archetypeOf('F3'), '', 'blank before the input row is built');

  exported.buildWarmUpFlowInputs();
  assert.equal(archetypeOf('F3'), 'CONCRETE_SCENARIO');
  assert.ok(archetypeOf('F3L'), 'the lead-in row is a Flow 3 row too');
  assert.equal(archetypeOf('F4'), '');

  // A second build skips the row, and a value already on it is kept.
  const sheet = ss.getSheetByName('WarmUpQueue');
  const rows = sheet.getDataRange().getValues();
  const idx = rows.findIndex((x) => String(x[exported.WQ.QUEUE_ID]).indexOf('F3') !== -1);
  sheet.getRange(idx + 1, exported.WQ.ARCHETYPE + 1).setValue('PARADOX');
  exported.buildWarmUpFlowInputs();
  assert.equal(archetypeOf('F3'), 'PARADOX');
});

test('removeFlowFixtures clears the bridge tabs too', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  exported.installWarmUpFixtures();
  exported.buildWarmUpFlowInputs();

  const before = [3, 4].map((f) =>
    ss.getSheetByName(exported.WFB_INPUT_TABS[f]).getLastRow());
  assert.deepEqual(before, [3, 2], 'Flow 3: two rows (F3, F3L); Flow 4: one');

  exported.removeFlowFixtures();

  // Left behind, these input rows point at queue rows that no longer exist,
  // and every later harvest pass reports them as failures forever.
  [3, 4].forEach((f) => {
    const values = ss.getSheetByName(exported.WFB_INPUT_TABS[f]).getDataRange().getValues();
    const live = values.slice(1).filter((r) => String(r[1]).trim() !== '');
    assert.deepEqual(live, [], 'Flow ' + f + ' input tab still holds ' + JSON.stringify(live));
  });
});

// Flow 5 merged into Flow 3 (2026-11-01): the returning student's row goes
// to Flow 3, its prompt carrying the last answer; no Flow 5 input is built.
test('the lead-in fixture builds a Flow 3 input carrying the last answer, and no Flow 5 input', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  exported.installWarmUpFixtures();
  exported.buildWarmUpFlowInputs();
  const f3 = ss.getSheetByName('Flow3Input').getDataRange().getValues();
  const row = f3.find((r) => String(r[1]).trim() === exported.FX_QUEUE_PREFIX + 'F3L');
  assert.ok(row, 'a Flow 3 input row for the lead-in fixture');
  assert.match(String(row[row.length - 1]), /FIXTURE PRIOR RESPONSE/);
  const f5 = ss.getSheetByName('Flow5Input');
  assert.ok(!f5 || f5.getLastRow() <= 1, 'no Flow 5 input');
});

// ── The Flow 2 fixture, checked against its consumers ────────────────────────
//
// Three different things read a FlowInput row, and a fixture only proves
// something if all three can use it: Studio's Flow (the row's chips plus the
// student doc it points at), harvestFlowInputResults() (37_FlowInputBuilder.js),
// and the pure parse/write functions in 37b that the harvest reuses.
//
// The gap found by this pass was in the document, not the row: the fixture's
// student doc carried the response marker but NOT the "[CONFIG_ID: …]" footer.
// Flow 2's Extract step reads the response as the text BETWEEN those two
// delimiters (15b's Step 1 note), so a doc with no footer gives it no end
// delimiter — and the failure reads as "the doc was empty".

test('the Flow 2 fixture fills every FlowInput column', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  exported.installFlow2Fixture();

  const row = ss.getSheetByName('FlowInput').getDataRange().getValues()[1];
  const FI = exported.FI;
  // GEMINI_FULL_OUTPUT is the deliberate blank — it is where the Flow
  // writes its answer. REARMS/ARMED_AT are the builder's own record of
  // restarts (37), never a chip, and blank means "never restarted". Nor is
  // FIRST_ANSWER, the harvest's own copy of a doubted answer (37c), and
  // WORK_DOC_ID, set when a real row gets its reading copy (37d).
  // Everything else empty means a chip resolves to nothing.
  const expectedBlank = ['GEMINI_FULL_OUTPUT', 'REARMS', 'ARMED_AT', 'FIRST_ANSWER', 'WORK_DOC_ID'];
  Object.keys(FI).forEach((key) => {
    const value = String(row[FI[key]] === undefined ? '' : row[FI[key]]).trim();
    if (expectedBlank.indexOf(key) !== -1) {
      assert.equal(value, '', key + ' should start empty');
    } else {
      assert.ok(value.length > 0, 'FI.' + key + ' is empty — its @trigger chip ' +
        'would resolve to nothing in Studio');
    }
  });
});

test('the fixture doc carries BOTH delimiters the Extract step reads between', () => {
  const { exported, sandbox } = load();
  setUp(sandbox);
  const result = exported.installFlow2Fixture();

  const text = sandbox.DocumentApp.openById(result.studentFileId).getBody().getText();
  const startIdx = text.indexOf('── YOUR RESPONSE BEGINS HERE ──');
  const endIdx = text.indexOf('[CONFIG_ID:');
  assert.ok(startIdx !== -1, 'response marker present');
  assert.ok(endIdx !== -1, 'CONFIG_ID footer present — this is what was missing');
  assert.ok(endIdx > startIdx, 'and the footer comes after the response, or the ' +
    'extracted range would be empty or inverted');

  const between = text.substring(startIdx + '── YOUR RESPONSE BEGINS HERE ──'.length, endIdx);
  assert.ok(between.trim().length > 40,
    'the text an Extract step would pull: ' + JSON.stringify(between.trim().slice(0, 60)));
});

test('the fixture doc\'s ConfigID footer matches the row, and parses', () => {
  const { exported, sandbox } = load();
  setUp(sandbox);
  const result = exported.installFlow2Fixture();
  const text = sandbox.DocumentApp.openById(result.studentFileId).getBody().getText();

  // Script 01's fallback pulls the ConfigID out of the body with this exact
  // pattern, so a fixture ConfigID that doesn't satisfy the character class
  // would be invisible to it.
  const m = text.match(/\[CONFIG_ID:\s*([A-Z0-9\-]+)\]/);
  assert.ok(m, 'the footer matches the reader\'s regex');
  assert.equal(m[1], result.configId, 'and names this fixture\'s own ConfigID');
});

test('the fixture also carries the feedback zone, so a re-run has somewhere to write', () => {
  const { exported, sandbox } = load();
  setUp(sandbox);
  const result = exported.installFlow2Fixture();
  const text = sandbox.DocumentApp.openById(result.studentFileId).getBody().getText();
  // 04_Form2_TurnInGate.js locates the feedback zone by findText('── FEEDBACK ──').
  assert.ok(text.indexOf('── FEEDBACK ──') !== -1);
  assert.ok(text.indexOf('── END FEEDBACK ──') !== -1);
});

test('PROMPT_TEXT has every placeholder filled except STUDENT_TEXT', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  exported.installFlow2Fixture();

  const row = ss.getSheetByName('FlowInput').getDataRange().getValues()[1];
  const promptText = String(row[exported.FI.PROMPT_TEXT]);
  assert.ok(promptText.length > 1000, 'the pre-substituted prompt is present');

  // {{STUDENT_TEXT}} is left standing DELIBERATELY: student response text must
  // stay in the student's own Doc as the record of origin and must not be
  // copied into the central Ledger (FERPA), so Studio's Extract step fills it
  // at run time. Any OTHER surviving placeholder means a chip resolved to
  // nothing and the model gets a literal "{{...}}" in its instructions.
  const left = [...new Set(promptText.match(/\{\{[A-Z_0-9]+\}\}/g) || [])];
  assert.deepEqual(left, ['{{STUDENT_TEXT}}'],
    'unfilled placeholders: ' + left.join(' '));
});

test('PROMPT_TEXT actually contains the fixture rubric, not just its shape', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  exported.installFlow2Fixture();
  const row = ss.getSheetByName('FlowInput').getDataRange().getValues()[1];
  const promptText = String(row[exported.FI.PROMPT_TEXT]);
  // Substituting the wrong variable names would leave the prompt structurally
  // valid and semantically empty — the failure mode this whole pass is about.
  assert.ok(promptText.indexOf(String(row[exported.FI.UNIT_NAME])) !== -1, 'unit name');
  assert.ok(promptText.indexOf(String(row[exported.FI.MILESTONE_1])) !== -1, 'milestone 1');
  assert.ok(promptText.indexOf(String(row[exported.FI.MILESTONE_4])) !== -1, 'milestone 4');
  assert.ok(promptText.indexOf(String(row[exported.FI.DEFINITION_OF_DONE])) !== -1, 'DoD');
  assert.ok(promptText.indexOf(String(row[exported.FI.PERSONA])) !== -1, 'persona');
});

test('every milestone has a competency ID, or the evidence write has nothing to key on', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  exported.installFlow2Fixture();
  const row = ss.getSheetByName('FlowInput').getDataRange().getValues()[1];
  const FI = exported.FI;
  [FI.MILESTONE_1_COMPETENCY_ID, FI.MILESTONE_2_COMPETENCY_ID,
   FI.MILESTONE_3_COMPETENCY_ID, FI.MILESTONE_4_COMPETENCY_ID].forEach((col, i) => {
    assert.ok(String(row[col]).trim().length > 0,
      'milestone ' + (i + 1) + ' has no competency ID — writeCompetencyEvidenceFromFlow2_ ' +
      'would drop its evidence row');
  });
});

test('StagingRowRef is non-numeric, so the harvest cannot complete a real row', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  exported.installFlow2Fixture();
  const row = ss.getSheetByName('FlowInput').getDataRange().getValues()[1];
  // The safety property: a numeric ref would point the harvest's
  // _fiMarkStagingComplete_ at whatever real STAGING_PIPELINE row happened to
  // sit at that index. The literal 'FIXTURE' can match nothing.
  const ref = String(row[exported.FI.STAGING_ROW_REF]).trim();
  assert.equal(ref, 'FIXTURE');
  assert.ok(isNaN(parseInt(ref, 10)), 'and parseInt cannot turn it into a row number');
});

// ── The Flow 1 fixture, checked against its consumers ────────────────────────
//
// Flow 1 is the one flow verified live end to end, which makes its fixture the
// one most likely to be trusted without checking. Three things read what it
// seeds: Flow 1 itself (the RubricQueue row plus the prompt-template doc),
// 37_FlowInputBuilder.js (the TeacherMatrix Flow 1 writes, for Flow 2), and
// 10_AdminRecoveryPanel.js's stuck-row watchdog.
//
// The scratch TeacherMatrix is the load-bearing part. It is indexed BY
// POSITION (00's TM, which 37_FlowInputBuilder.js reads) — so a
// header order that merely looks right silently feeds Flow 2 the wrong
// fields.

// 00's TM (once TM08 and FI_TM_COLUMNS_), as a name→index map, for comparing against the
// fixture's header row. Spelled out here rather than imported because the
// point is to catch a change on either side.
const TEACHER_MATRIX_ORDER = [
  'ConfigID', 'UnitName', 'Tier', 'Persona',
  'Milestone1', 'Milestone2', 'Milestone3', 'Milestone4',
  'DefinitionOfDone', 'InstructorEmail', 'Created', 'Status',
  'PromptTemplateID', 'Subject', 'CourseName',
  'Milestone1CompetencyId', 'Milestone2CompetencyId',
  'Milestone3CompetencyId', 'Milestone4CompetencyId', 'LessonUnitId',
  'StudentObjectives',
];

const RUBRIC_QUEUE_ORDER = [
  'Timestamp', 'TeacherEmail', 'TeacherName', 'Subject',
  'CourseName', 'Tier', 'RubricText', 'PromptTemplateID',
  'TeacherMatrixSsId', 'Status',
];

test('the Flow 1 fixture row matches the RubricQueue column order exactly', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  exported.installFlow1Fixture();

  const row = ss.getSheetByName('RubricQueue').getDataRange().getValues()[1];
  assert.equal(row.length >= RUBRIC_QUEUE_ORDER.length, true,
    'the fixture writes at least as many columns as the schema has');
  // The order 16_UnifiedManualSetup.js's header row and
  // 05_TeacherIntakePipeline.js's queueRow array both use. Status LAST, at 9 —
  // 05's own RQ05 constant used to say 8, which is corrected now but is
  // exactly why this is pinned positionally rather than by name.
  assert.equal(String(row[1]).trim(), 'fixture-teacher@example.invalid', 'TeacherEmail at 1');
  assert.ok(String(row[6]).indexOf('FIXTURE RUBRIC') === 0, 'RubricText at 6');
  assert.ok(String(row[7]).trim().length > 0, 'PromptTemplateID at 7');
  assert.ok(String(row[8]).trim().length > 0, 'TeacherMatrixSsId at 8');
  assert.equal(String(row[9]).trim(), 'PENDING_EXTRACTION', 'Status at 9, not 8');
});

test('PENDING_EXTRACTION is the status the real writer and the watchdog use', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  exported.installFlow1Fixture();
  const row = ss.getSheetByName('RubricQueue').getDataRange().getValues()[1];
  // 05_TeacherIntakePipeline.js writes this literal, and
  // 10_AdminRecoveryPanel.js alerts on rows stuck in it for 2 hours. A
  // fixture in any other state is invisible to both.
  assert.equal(String(row[9]).trim(), 'PENDING_EXTRACTION');
});

test('the scratch TeacherMatrix header order matches 00\'s TM', () => {
  const { exported, sandbox } = load();
  setUp(sandbox);
  const result = exported.installFlow1Fixture();

  const matrix = sandbox.SpreadsheetApp.openById(result.matrixSsId)
    .getSheetByName('TeacherMatrix');
  assert.ok(matrix, 'the scratch matrix has a TeacherMatrix tab, which is what readers open by name');
  const headers = matrix.getDataRange().getValues()[0].map((h) => String(h).trim());
  assert.deepEqual(headers, TEACHER_MATRIX_ORDER);
});

test('37_FlowInputBuilder can actually read the scratch matrix row it seeds', () => {
  const { exported, sandbox } = load();
  setUp(sandbox);
  const result = exported.installFlow1Fixture();

  // The end-to-end assertion, rather than a header comparison: hand the real
  // reader the real fixture and check the fields come back populated. A
  // one-column shift would return blanks here while the headers still looked
  // plausible.
  const row = exported._fiFindTeacherMatrixRow_(result.matrixSsId, 'VDOE-FIXTURE-F1');
  assert.ok(row, 'the reader finds the seeded ConfigID');
  ['unitName', 'tier', 'persona', 'milestone1', 'milestone2', 'milestone3',
   'milestone4', 'dod', 'milestone1CompetencyId', 'milestone4CompetencyId']
    .forEach((field) => {
      assert.ok(String(row[field] || '').trim().length > 0,
        'matrixRow.' + field + ' came back empty — the columns are shifted');
    });
});

test('the seeded matrix row is LIVE, so it is usable rather than pending review', () => {
  const { exported, sandbox } = load();
  setUp(sandbox);
  const result = exported.installFlow1Fixture();
  const values = sandbox.SpreadsheetApp.openById(result.matrixSsId)
    .getSheetByName('TeacherMatrix').getDataRange().getValues();
  // LIVE is the status a seeded assignment has, so Flow 2 reads the row as
  // it reads a real one.
  assert.equal(String(values[1][TEACHER_MATRIX_ORDER.indexOf('Status')]).trim(), 'LIVE');
});

test('the prompt-template doc Flow 1 step 1 reads is real and non-empty', () => {
  const { exported, sandbox } = load();
  setUp(sandbox);
  const result = exported.installFlow1Fixture();
  // Flow 1's Step 1 is a native "Drive — read prompt template" against
  // PromptTemplateID. A fabricated id makes that step fail before Gemini
  // is ever reached.
  const body = sandbox.DocumentApp.openById(result.templateDocId).getBody().getText();
  assert.match(body, /FIXTURE ASSIGNMENT PROMPT/);
  assert.ok(body.length > 100);
});

test('the rubric text carries all four milestones plus a done condition', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  exported.installFlow1Fixture();
  const rubricText = String(ss.getSheetByName('RubricQueue').getDataRange().getValues()[1][6]);
  // Flow 1's job is to extract four milestones, a definition of done and a
  // persona from this text. Vague rubric text would make Gemini's output
  // thin and the fixture would test the prompt's tolerance rather than the
  // flow's wiring.
  ['(1)', '(2)', '(3)', '(4)'].forEach((marker) => {
    assert.ok(rubricText.indexOf(marker) !== -1, 'rubric text is missing ' + marker);
  });
  assert.match(rubricText, /complete when/i, 'and states a completion condition');
});

test('the fixture is idempotent — a second install does not double the row', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  exported.installFlow1Fixture();
  const again = exported.installFlow1Fixture();
  assert.equal(again.seeded, 0);
  assert.equal(again.skipped, 1);
  assert.equal(ss.getSheetByName('RubricQueue').getLastRow(), 2, 'header + one fixture row');
});

// ── The Flow 2 fixture, driven through the harvest ───────────────────────────
//
// Everything above checks the fixture's shape against the constants its
// consumers use. That is most of rule 4, but not all of it: a row can satisfy
// every column-level assertion and still be un-harvestable, because the
// harvest reads combinations — a ConfigID the doc's footer must agree with, a
// StagingRowRef it feeds to _fiMarkStagingComplete_, four competency IDs that
// have to survive writeCompetencyEvidenceFromFlow2_'s skip rule.
//
// So these tests do what Studio would: write an answer into GEMINI_FULL_OUTPUT,
// flip READY_STATUS to EVALUATED, and run harvestFlowInputResults() against
// the fixture. gas-lint's Check J (FLOW_DOCTRINE.md rule 4) now requires that
// every declared fixture be driven through one of its flow's own consumers
// like this, because a fixture asserted only against itself is self-consistent
// by construction: the test re-derives the shape from the code that wrote it.

// What Flow 2 writes back. The three machine-readable markers are the ones
// 37b's parser reads — [SYSTEM: ...] for compliance (04_Form2_TurnInGate.js's
// scanCompliance_), [SUGGESTED_SCORE: N], and the MILESTONE_OUTCOMES line.
//
// References the fixture's OWN rubric language (Campaign Pitch, target
// demographic, promotional channels) deliberately — not decoration. A
// generic answer with no such reference is exactly what
// 37_FlowInputBuilder.js's _fiCheckPlausibility_ now flags as
// ERROR_SUSPECT_FABRICATION (the FERPA-safe backstop against kos-personal's
// Round 17 incident: a model returning well-formed output without engaging
// with what it was actually given). A prior version of this fixture's stand-in
// answer was itself exactly that — generic prose with no rubric reference at
// all — and started failing the moment that gate existed, which is the
// gate doing its job: a real Flow 2 response is expected to engage with the
// specific assignment it was asked to evaluate.
const FIXTURE_FLOW2_OUTPUT = [
  'Strong work overall on this Campaign Pitch. Your target demographic reasoning for the',
  'first two milestones is clear, and the promotional channels milestone needs one more',
  'concrete example.',
  '',
  // REVISION_REQUIRED: a milestone NOT_MET can't be APPROVED on an untiered
  // Definition of Done; the harvest sets such a result aside (2026-11-15).
  '[SYSTEM: REVISION_REQUIRED]',
  '[MILESTONE_OUTCOMES: {"1":"MET","2":"MET","3":"NOT_MET","4":"MET"}]',
].join('\n');

// Stands in for the Flow: fills the one column the fixture deliberately leaves
// blank, and moves the row to the status the harvest watches.
function simulateFlow2Answer(ss, exported, output) {
  const fi = ss.getSheetByName('FlowInput');
  const values = fi.getDataRange().getValues();
  let rowNum = -1;
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][exported.FI.STUDENT_EMAIL]).trim() === exported.FX_STUDENT_EMAIL) {
      rowNum = i + 1;
      break;
    }
  }
  assert.ok(rowNum !== -1, 'the fixture row is there to answer');
  fi.getRange(rowNum, exported.FI.GEMINI_FULL_OUTPUT + 1)
    .setValue(output === undefined ? FIXTURE_FLOW2_OUTPUT : output);
  fi.getRange(rowNum, exported.FI.READY_STATUS + 1).setValue('EVALUATED');
  return rowNum;
}

function fiRowStatus(ss, exported, rowNum) {
  return String(ss.getSheetByName('FlowInput')
    .getRange(rowNum, exported.FI.READY_STATUS + 1).getValue()).trim();
}

test('the Flow 2 fixture harvests clean — HARVESTED, not ERROR_HARVEST_FAILED', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  exported.installFlow2Fixture();
  const rowNum = simulateFlow2Answer(ss, exported);

  exported.harvestFlowInputResults();

  // ERROR_HARVEST_FAILED is the catch-all the harvest writes when anything in
  // the row's shape defeats it, and it is the single most informative
  // assertion in this file: it fails for a missing doc, an unparseable
  // output, a ConfigID mismatch, or a competency ID the evidence writer
  // rejects — the whole class of gap that the column-level tests above cannot
  // see.
  assert.equal(fiRowStatus(ss, exported, rowNum), 'HARVESTED');
});

test('the harvest writes competency evidence keyed to the fixture\'s own IDs', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  exported.installFlow2Fixture();
  const fixtureRow = ss.getSheetByName('FlowInput').getDataRange().getValues()[1];
  simulateFlow2Answer(ss, exported);

  exported.harvestFlowInputResults();

  // The harvest self-heals this tab; nothing above created it.
  const evidence = ss.getSheetByName('CompetencyEvidence');
  assert.ok(evidence, 'the harvest created CompetencyEvidence');
  const rows = evidence.getDataRange().getValues().slice(1);
  // Three MET/NOT_MET outcomes plus one MET = four milestones, all with a
  // competency ID in the fixture, so all four should produce evidence.
  assert.equal(rows.length, 4,
    'a milestone whose competency ID the fixture left blank would be skipped here');

  const FI = exported.FI;
  const ids = rows.map((r) => String(r[2]));
  [FI.MILESTONE_1_COMPETENCY_ID, FI.MILESTONE_2_COMPETENCY_ID,
   FI.MILESTONE_3_COMPETENCY_ID, FI.MILESTONE_4_COMPETENCY_ID].forEach((col, i) => {
    assert.ok(ids.indexOf(String(fixtureRow[col])) !== -1,
      'milestone ' + (i + 1) + '\'s competency ID did not reach the evidence row');
  });
  // And the outcomes came from the answer, not from a default.
  assert.equal(rows.filter((r) => String(r[4]) === 'NOT_MET').length, 1);
});

test('the harvest appends feedback to the fixture\'s own student doc', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  const installed = exported.installFlow2Fixture();
  simulateFlow2Answer(ss, exported);

  exported.harvestFlowInputResults();

  const text = sandbox.DocumentApp.openById(installed.studentFileId).getBody().getText();
  assert.ok(text.indexOf('Strong work overall') !== -1,
    'the model\'s report reached the doc the fixture row points at');
  // The machine-readable line is stripped before a student sees it.
  assert.ok(text.indexOf('MILESTONE_OUTCOMES') === -1,
    '_fiStripMilestoneOutcomesLine_ ran on the way through');
});

test('the fixture cannot complete a REAL staging row, proven through the harvest', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  // The safety property asserted literally further up ('StagingRowRef is
  // FIXTURE, and parseInt cannot turn it into a row number'), now driven
  // through _fiMarkStagingComplete_ — which has a content-scan fallback that
  // a literal assertion about the ref cannot rule out. Row 2 is a real
  // student's in-flight submission.
  const staging = ss.insertSheet('STAGING_PIPELINE');
  staging.appendRow(['Timestamp', 'QueueRowRef', 'StudentFileID', 'ConfigID',
                     'TeacherEmail', 'Status']);
  staging.appendRow([new Date(), 7, 'real-student-doc-id', 'REAL-CONFIG-001',
                     'someone@example.invalid', 'IN_PROCESS']);

  exported.installFlow2Fixture();
  simulateFlow2Answer(ss, exported);
  exported.harvestFlowInputResults();

  assert.equal(String(staging.getRange(2, exported.STG_STATUS + 1).getValue()).trim(),
    'IN_PROCESS', 'the fixture harvest completed a real student\'s staging row');
});

test('an EVALUATED fixture row with no output is parked, not harvested', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  exported.installFlow2Fixture();
  // The shape of a Flow that fired and returned nothing — the commonest live
  // failure, and the one a fixture exists to make visible.
  const rowNum = simulateFlow2Answer(ss, exported, '');

  exported.harvestFlowInputResults();

  assert.equal(fiRowStatus(ss, exported, rowNum), 'ERROR_EMPTY_OUTPUT',
    'an empty answer must be distinguishable from a harvest that failed');
});

// ── D6 (2026-10-24): baseline warm-ups on competencies 1–22 ─────────────────

// The fixtures' Flow 3 row (status PENDING), copied for a real student.
function addRealStudentFlow3Row(sandbox, queueId, googleId, extra) {
  const wq = sandbox.SpreadsheetApp._registry.get(
    sandbox.PropertiesService.getScriptProperties().getProperty('CENTRAL_LEDGER_SS_ID')).getSheetByName('WarmUpQueue');
  const rows = wq.getDataRange().getValues();
  const fx = rows.find((r) => String(r[8]) === 'PENDING');
  assert.ok(fx, 'the fixtures have a Flow 3 row');
  const row = fx.slice();
  row[0] = queueId;
  row[4] = googleId;
  wq.appendRow(row);
  (extra || []).forEach((r) => wq.appendRow(r));
  return { wq, template: fx };
}

function flow3Inputs(sandbox, exported) {
  const ss = sandbox.SpreadsheetApp._registry.get(
    sandbox.PropertiesService.getScriptProperties().getProperty('CENTRAL_LEDGER_SS_ID'));
  return ss.getSheetByName(exported.WFB_INPUT_TABS[3]).getDataRange().getValues().slice(1);
}

test('D6: a student with no baseline history gets a baseline warm-up (Mode C, competency 3 first, no bridge)', () => {
  const { exported, sandbox } = load();
  setUp(sandbox);
  exported.installWarmUpFixtures();
  const { wq } = addRealStudentFlow3Row(sandbox, 'WUQ-REAL-1', 'real@ccpsnet.net');
  exported.buildWarmUpFlowInputs();

  const rows = wq.getDataRange().getValues();
  const real = rows.find((r) => r[0] === 'WUQ-REAL-1');
  assert.match(String(real[exported.WQ.ARCHETYPE]), /^BASELINE 817[57]-3$/);
  const fixture = rows.find((r) => String(r[0]).indexOf(exported.FX_QUEUE_PREFIX) === 0 &&
    String(r[exported.WQ.ARCHETYPE]).trim());
  assert.ok(fixture && String(fixture[exported.WQ.ARCHETYPE]).indexOf('BASELINE') !== 0,
    'the canary\'s fixture student keeps a lesson warm-up');

  const input = flow3Inputs(sandbox, exported).find((r) => r[1] === 'WUQ-REAL-1');
  const h = exported.WFB_FLOW3_HEADERS;
  assert.equal(input[h.indexOf('Mode')], 'C');
  assert.equal(input[h.indexOf('Archetype')], 'BASELINE');
  assert.equal(input[h.indexOf('BridgeOutput')], '');
});

test('D6: each baseline warm-up is a new skill; five answered or on their way ends the baseline; a blank one doesn\'t count', () => {
  const { exported, sandbox } = load();
  setUp(sandbox);
  exported.installWarmUpFixtures();
  const past = (id, n, status) => {
    const r = new Array(21).fill('');
    r[0] = id; r[4] = 'real@ccpsnet.net'; r[8] = status; r[exported.WQ.ARCHETYPE] = 'BASELINE 8175-' + n;
    return r;
  };
  // 3 and 14 answered, 10 blank, 2 delivered: next is 10 again (blank), then 13.
  const { wq } = addRealStudentFlow3Row(sandbox, 'WUQ-REAL-2', 'real@ccpsnet.net',
    [past('P1', 3, 'SCORED'), past('P2', 14, 'PENDING_EVAL'), past('P3', 10, 'INCOMPLETE'), past('P4', 2, 'DELIVERED')]);
  exported.buildWarmUpFlowInputs();
  const pick = () => String(wq.getDataRange().getValues().find((r) => r[0] === 'WUQ-REAL-2')[exported.WQ.ARCHETYPE]);
  assert.match(pick(), /-10$/, 'the blank one is asked again');

  const done = load();
  setUp(done.sandbox);
  done.exported.installWarmUpFixtures();
  const five = [3, 14, 10, 2, 13].map((n, i) => past('Q' + i, n, i === 4 ? 'DELIVERED' : 'SCORED'));
  const r2 = addRealStudentFlow3Row(done.sandbox, 'WUQ-REAL-3', 'real@ccpsnet.net', five);
  done.exported.buildWarmUpFlowInputs();
  const after = String(r2.wq.getDataRange().getValues().find((r) => r[0] === 'WUQ-REAL-3')[exported.WQ.ARCHETYPE]);
  assert.ok(after && after.indexOf('BASELINE') !== 0, 'five counted: back to lesson warm-ups (' + after + ')');
});
