'use strict';
// Warm-up expiry (41g): a warm-up not delivered by the end of its lesson day
// is EXPIRED and never sent, whether it is still waiting for its Flow 3
// input or Studio's answer arrives late. Students are made up; addresses
// are .invalid.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const CC = path.join(__dirname, '..', '..', 'cas-ccps', 'scripts');
const FILES = ['00_SharedConfig.js', '00k_FlowPause.js', '00f_SystemTextScreen.js', '00c_CentralLedgerShared.js', '00d_TeacherDashboardShared.js', '00e_StudentDashboardShared.js', '80_WarmUpPoints.js', '22_LessonContextHandler.js', '23_StudentProfileManager.js',
  '04_Form2_TurnInGate.js', '24_WarmUpBridge.js', '25_WarmUpWriter.js', '00s_SafetyWords.js', '96_WritingAlerts.js', '96b_WritingCheck.js', '32_CompetencyRubricImporter.js', '37_FlowInputBuilder.js', '37c_QuoteCheck.js', '39e_ConsistencyProbe.js', '39g_HeldFeedback.js', '68_LessonParts.js', '03_QueueBridge.js',
  '15b_StudioFlowPrompts_Flow2_Revised.js', '40_FlowPrompts.js', '55e_Courses.js', '55b_LessonAssignmentData.js', '55c_Lessons.js', '41_WarmUpFlowBridge.js', '40b_NameFilter.js', '41c_WarmUpReadingLevel.js', '41g_WarmUpExpiry.js']
  .map((f) => path.join(CC, f));
const EXPOSE = ['buildWarmUpFlowInputs', 'harvestWarmUpFlowReturns', 'wfbApplyFlow3_', 'wfbFindQueueRow_',
  'WQ', 'WQ_BASE_WIDTH', 'TABS', 'WFB_RETURN_HEADERS', 'WFB_FLOW3_HEADERS'];

function day(k) {
  const d = new Date();
  d.setDate(d.getDate() + k);
  const pad = (x) => String(x).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

function setup() {
  const { exported, sandbox } = loadGasFiles(FILES, EXPOSE);
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('ADMIN_SS_ID', ss.getId());
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('WARMUP_TEXT_BOX', 'all');
  const wq = ss.insertSheet('WarmUpQueue');
  wq.appendRow(new Array(21).fill('header'));
  return { exported, sandbox, ss, wq };
}

function queue(fx, id, lessonDate, status) {
  const row = new Array(fx.exported.WQ_BASE_WIDTH).fill('');
  row[0] = id;
  row[2] = 'student@example.invalid';
  row[3] = 'Sam Student';
  row[4] = 'student@example.invalid';
  row[5] = lessonDate;
  row[6] = JSON.stringify({ admin_root_folder_id: 'root', course_name: 'Sports Entertainment and Event Marketing',
    teacher_name: 'Teacher', period: '1', warmup_anchor: 'a', learning_objective: 'Stadium pricing strategy for bottled water' });
  row[7] = JSON.stringify({ student_name: 'Sam Student' });
  row[8] = status || 'PENDING';
  fx.wq.appendRow(row);
}

const statusOf = (fx, id) => fx.exported.wfbFindQueueRow_(fx.wq, id).row[fx.exported.WQ.STATUS];
const inputIds = (fx) => {
  const tab = fx.ss.getSheetByName('Flow3Input');
  return tab && tab.getLastRow() > 1 ? tab.getRange(2, 2, tab.getLastRow() - 1, 2).getValues() : [];
};

test('a warm-up whose day passed before its Flow 3 input was written is EXPIRED, with no input; today\'s and an undated one are built', () => {
  const fx = setup();
  queue(fx, 'WQ-PAST', day(-1));
  queue(fx, 'WQ-BRIDGE', day(-3), 'PENDING_BRIDGE');
  queue(fx, 'WQ-TODAY', day(0));
  queue(fx, 'WQ-UNDATED', '');
  queue(fx, 'WQ-EVAL', day(-1), 'PENDING_EVAL'); // answered: Flow 4's, never expired
  const res = fx.exported.buildWarmUpFlowInputs();
  assert.equal(res.expired, 2);
  assert.equal(statusOf(fx, 'WQ-PAST'), 'EXPIRED');
  assert.equal(statusOf(fx, 'WQ-BRIDGE'), 'EXPIRED');
  assert.equal(statusOf(fx, 'WQ-TODAY'), 'PENDING');
  assert.equal(statusOf(fx, 'WQ-UNDATED'), 'PENDING');
  assert.equal(statusOf(fx, 'WQ-EVAL'), 'PENDING_EVAL');
  assert.deepEqual(inputIds(fx).map((r) => r[0]).sort(), ['WQ-TODAY', 'WQ-UNDATED']);
  assert.equal(fx.exported.buildWarmUpFlowInputs().expired, undefined, 'a second run finds none');
});

test('an input already sent to Studio is finished when its warm-up expires, so no retry or fallback sends it again', () => {
  const fx = setup();
  queue(fx, 'WQ-1', day(0));
  fx.exported.buildWarmUpFlowInputs();
  assert.deepEqual(inputIds(fx), [['WQ-1', 'READY']]);
  fx.wq.getRange(2, fx.exported.WQ.LESSON_DATE + 1).setValue(day(-1)); // its day has passed
  fx.exported.buildWarmUpFlowInputs();
  assert.equal(statusOf(fx, 'WQ-1'), 'EXPIRED');
  assert.deepEqual(inputIds(fx), [['WQ-1', 'CONSUMED']]);
});

test('a paused Flow 3 leaves a past day\'s warm-up alone; it expires once Flow 3 runs again', () => {
  const fx = setup();
  queue(fx, 'WQ-1', day(-2));
  const props = fx.sandbox.PropertiesService.getScriptProperties();
  props.setProperty('FLOW_3_PAUSED', 'all');
  fx.exported.buildWarmUpFlowInputs();
  assert.equal(statusOf(fx, 'WQ-1'), 'PENDING');
  props.deleteProperty('FLOW_3_PAUSED');
  fx.exported.buildWarmUpFlowInputs();
  assert.equal(statusOf(fx, 'WQ-1'), 'EXPIRED');
});

test('Studio\'s late answer for a past day\'s warm-up is not delivered: no doc, no text box, EXPIRED, noted on the return', () => {
  const fx = setup();
  queue(fx, 'WQ-LATE', day(-2));
  const returns = fx.ss.insertSheet(fx.exported.TABS.warmUpFlowReturn);
  returns.appendRow(fx.exported.WFB_RETURN_HEADERS);
  returns.appendRow([new Date(), 3, 'WQ-LATE', 'Sam, why would a fan pay five dollars for stadium water?', '', 0, '']);
  fx.exported.harvestWarmUpFlowReturns();
  const row = fx.exported.wfbFindQueueRow_(fx.wq, 'WQ-LATE').row;
  assert.equal(row[fx.exported.WQ.STATUS], 'EXPIRED');
  assert.equal(row[fx.exported.WQ.DOC_ID], '');
  assert.equal(fx.ss.getSheetByName('WarmUpTextBox'), null, 'nothing shown to the student');
  const ret = returns.getRange(2, 1, 1, fx.exported.WFB_RETURN_HEADERS.length).getValues()[0];
  assert.ok(ret.includes('HARVESTED'), JSON.stringify(ret));
  assert.ok(ret.some((c) => /^EXPIRED: lesson day passed, not sent$/.test(String(c))), JSON.stringify(ret));
});

test('an EXPIRED warm-up is never delivered later, by any path', () => {
  const fx = setup();
  queue(fx, 'WQ-X', day(0), 'EXPIRED');
  const found = fx.exported.wfbFindQueueRow_(fx.wq, 'WQ-X');
  assert.deepEqual(JSON.parse(JSON.stringify(fx.exported.wfbApplyFlow3_(fx.wq, found, 'WQ-X', 'A warm-up.'))),
    { ok: true, expired: true });
  assert.equal(statusOf(fx, 'WQ-X'), 'EXPIRED');
  assert.equal(fx.ss.getSheetByName('WarmUpTextBox'), null);
});
