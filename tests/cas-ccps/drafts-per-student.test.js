'use strict';
// 69c_DraftsPerStudent.js: drafts per student over the whole lesson, per
// course and marking period (the claim "students submit more drafts" needs
// a measurement, sprint 5.6). Made-up ConfigIDs and files only.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);
const FILES = ['00_SharedConfig.js', '00r_RunRecord.js', '00c_CentralLedgerShared.js', '00d_TeacherDashboardShared.js', '00e_StudentDashboardShared.js', '03_QueueBridge.js', '34_QueueWatchdog.js', '32_CompetencyRubricImporter.js', '37_FlowInputBuilder.js', '37c_QuoteCheck.js', '39e_ConsistencyProbe.js', '39g_HeldFeedback.js',
  '41_WarmUpFlowBridge.js', '41g_WarmUpExpiry.js', '71_TurnInCodes.js', '72_TurnInCheckFlow.js', '64_LedgerCycle.js', '69_EvaluationHealth.js', '52f_PracticeAccounts.js', '69b_FlowMeasures.js', '69c_DraftsPerStudent.js', '91_TalkRequests.js', '91f_TalkMeasures.js'].map(S);
const DAY = (m, d, h) => new Date(2026, m - 1, d, h || 10, 0, 0);

function setup() {
  const env = loadGasFiles(FILES, ['draftsPerStudent_', 'evaluationHealth_', 'reportEvaluationHealth', 'EVAL_LOG_HEADERS', 'DPS_HEADERS', 'LEDGER', 'LEDGER_COL_COUNT']);
  const { sandbox, exported: x } = env;
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('ADMIN_SS_ID', ss.getId());
  const ledger = ss.insertSheet('Ledger');
  ledger.appendRow(new Array(x.LEDGER_COL_COUNT).fill('h'));
  [['M1', '8175 Sports Marketing'], ['M2', '8175 Sports Marketing'], ['B1', '8177 Business Management']].forEach(([id, cls]) => {
    const r = new Array(x.LEDGER_COL_COUNT).fill(''); r[x.LEDGER.CONFIG_ID] = id; r[x.LEDGER.CLASS_NAME] = cls; ledger.appendRow(r);
  });
  const log = ss.insertSheet('EvaluationLog');
  log.appendRow(x.EVAL_LOG_HEADERS);
  const ev = (at, config, file, result) => log.appendRow([at, config, file, 1, result, '', '', '']);
  // MP2 (from Oct 31), 8175. f1 revises across two weeks: three drafts, one lesson.
  ev(DAY(11, 13), 'M1', 'f1', 'NEEDS_REVISION');
  ev(DAY(11, 17), 'M1', 'f1', 'NEEDS_REVISION');
  ev(DAY(11, 19), 'M1', 'f1', 'PASSED');
  ev(DAY(11, 13), 'M1', 'f2', 'PASSED');          // one draft
  ev(DAY(11, 20), 'M2', 'f2', 'NEEDS_REVISION');  // the same student file on another lesson: its own lesson
  ev(DAY(11, 21), 'M2', 'f2', 'PASSED');
  ev(DAY(11, 21), 'M2', 'f3', 'ERROR_EMPTY_OUTPUT'); // not a draft: no lesson
  // MP1 (to Oct 30), 8177.
  ev(DAY(10, 20), 'B1', 'f4', 'PASSED');
  return { x, ss };
}

test('a student\'s lesson is counted whole, across weeks; errors are not drafts; by course and marking period', () => {
  const { x, ss } = setup();
  const out = x.draftsPerStudent_(ss, { M1: '8175', M2: '8175', B1: '8177' }, DAY(11, 28));
  const rows = out.rows.map((r) => r.slice(0, 7));
  assert.deepEqual(rows, [
    ['8175', '2627_MP2', 3, 2, 2, 3, 0.667],
    ['8177', '2627_MP1', 1, 1, 1, 1, 0],
  ], 'newest term first; mean, median, most, share revised');
  assert.equal(out.lines[0], '8175, 2627_MP2: 3 student lessons, 2 drafts on average (median 2, most 3); 67% revised at least once.');
  assert.ok(!/f1|f2|M1|M2|B1/.test(JSON.stringify(out)), 'no file or ConfigID in the rows or lines');
});

test('the weekly run writes the DraftsPerStudent tab and logs its lines; an empty log is no rows', () => {
  const { x, ss } = setup();
  const out = x.evaluationHealth_({ write: true, now: DAY(11, 28) });
  assert.equal(out.draftRows.length, 2);
  const tab = ss.getSheetByName('DraftsPerStudent').getDataRange().getValues();
  assert.deepEqual(tab[0], x.DPS_HEADERS);
  assert.equal(tab.length, 3);
  ss.getSheetByName('EvaluationLog').clear();
  assert.deepEqual(x.draftsPerStudent_(ss, {}, DAY(11, 28)).rows, []);
});
