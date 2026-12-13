'use strict';
// The pause switch per flow (00k_FlowPause.js, SPRINTS_2027-02 13.3): each
// switch is a shared key, read from the Ledger's _CONFIG tab or a Script
// Property; only "all" pauses; the morning notice's lines name each paused
// flow and each switch set to a value that doesn't pause; the student line is
// the one the operator approved (12-13). Each flow's own behavior while paused
// is tested beside it: staging-turnstile (2), warmup-flow-pacing and
// queue-watchdog (3, 4), turn-in-check-flow (6), morning-check,
// teacher-dashboard-waiting-strip, student-dashboard-stages, config-change-log.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);

function setup(props, config) {
  const env = loadGasFiles([S('00_SharedConfig.js'), S('00k_FlowPause.js')],
    ['flowPaused_', 'flowPauseLines_', 'flowPauseNote_', 'flowPausedStudentNote_', 'pausedFlows_',
      'FLOW_PAUSE_FLOWS', 'FLOW_PAUSED_STUDENT_LINE', 'SHARED_CONFIG_KEYS']);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  env.sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const p = env.sandbox.PropertiesService.getScriptProperties();
  p.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  Object.entries(props || {}).forEach(([k, v]) => p.setProperty(k, v));
  const tab = ss.insertSheet('_CONFIG');
  tab.appendRow(['Key', 'Value']);
  Object.entries(config || {}).forEach(([k, v]) => tab.appendRow([k, v]));
  return env.exported;
}

test('a switch per flow, each a shared key; the student line is the approved one', () => {
  const x = setup();
  assert.deepEqual(x.FLOW_PAUSE_FLOWS.map((f) => f.flow), [2, 3, 4, 6]);
  [2, 3, 4, 6].forEach((n) => assert.ok(x.SHARED_CONFIG_KEYS.includes('FLOW_' + n + '_PAUSED'), 'FLOW_' + n + '_PAUSED'));
  assert.equal(x.FLOW_PAUSED_STUDENT_LINE, 'AI feedback is paused; your teacher will look at your work.');
});

test('nothing set: every flow runs, and there is nothing to say', () => {
  const x = setup();
  [2, 3, 4, 6].forEach((n) => assert.equal(x.flowPaused_(n), false));
  assert.deepEqual(JSON.parse(JSON.stringify(x.flowPauseLines_())), []);
  assert.equal(x.flowPausedStudentNote_(), '');
  assert.equal(x.flowPauseNote_(4), '');
});

test('"all" pauses, from _CONFIG or a Script Property; "off", blank or a course list does not', () => {
  const x = setup({ FLOW_2_PAUSED: 'all', FLOW_4_PAUSED: 'off' }, { FLOW_3_PAUSED: 'ALL', FLOW_6_PAUSED: '8175' });
  assert.equal(x.flowPaused_(2), true, 'a Script Property');
  assert.equal(x.flowPaused_(3), true, 'a _CONFIG row, any case');
  assert.equal(x.flowPaused_(4), false);
  assert.equal(x.flowPaused_(6), false, 'a course list is not a pause');
  assert.equal(x.flowPausedStudentNote_(), x.FLOW_PAUSED_STUDENT_LINE);
  assert.equal(x.flowPauseNote_(3), ' (Flow 3 is paused: FLOW_3_PAUSED)');
  assert.deepEqual(JSON.parse(JSON.stringify(x.flowPauseLines_())), [
    'Paused on purpose: Flow 2, feedback on submitted work; Flow 3, the warm-up written for each student. ' +
      'Nothing new goes to them; waiting work goes once FLOW_2_PAUSED, FLOW_3_PAUSED is cleared.',
    'FLOW_6_PAUSED is "8175": only "all" pauses a flow, so Flow 6 is running.',
  ]);
});

test('a project with no Ledger set up pauses nothing, and does not throw', () => {
  const env = loadGasFiles([S('00_SharedConfig.js'), S('00k_FlowPause.js')], ['flowPaused_', 'flowPauseLines_']);
  assert.equal(env.exported.flowPaused_(2), false);
  assert.deepEqual(JSON.parse(JSON.stringify(env.exported.flowPauseLines_())), []);
});
