'use strict';
// The consistency and bias test (39e, sprint 7.2): three lessons' zero-shot
// answers as written and rewritten (dialect, second-language, short; 39f,
// made-up) go through Flow 2 as probe rows, CP_PER_DAY a day in turn. The
// report gives re-grade agreement per prompt version, and each voice against
// the same work as written; the hold (39g) and the overnight line go by the
// newest version with enough compared, whatever the model calls itself. The harvest and the other fixture
// tools leave the rows alone.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT = require('../../tools/gas-lint/project-map.json')['cas-ccps:central-ledger'];
const FILES = PROJECT.files.map((f) => path.join(ROOT, f));

function load() {
  const env = loadGasFiles(FILES, ['consistencyCases_', 'installFlow2ConsistencyProbe', 'runFlow2ConsistencyProbe',
    'removeFlow2ConsistencyProbe', 'consistencyReport_', 'consistencyLines_', 'consistencyBelow_', 'flow2ConsistencyLine_', 'flow2HoldActive_',
    'recordStudioChange', 'CP_MIN_COMPARED',
    'reportFlow2Consistency', 'runFlow2DriftProbe', 'harvestFlowInputResults', 'removeFlow2Fixture',
    'FI', 'FI_HEADERS', 'CP_HEADERS', 'CP_PER_DAY', 'ZERO_SHOT_ANSWERS', 'CONSISTENCY_VARIANTS']);
  const sb = env.sandbox;
  const ss = sb.SpreadsheetApp.create('Central Ledger');
  sb.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = sb.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  const fi = ss.insertSheet('FlowInput');
  fi.appendRow(env.exported.FI_HEADERS);
  return { sb, x: env.exported, ss, fi, props };
}

const refOf = (t, r) => String(r[t.x.FI.STAGING_ROW_REF]);
const cpRows = (t) => t.fi.getDataRange().getValues().filter((r) => /^PROBE-C\d+$/.test(refOf(t, r)));

function answer(t, ref, outcomes) {
  const v = t.fi.getDataRange().getValues();
  const i = v.findIndex((r) => refOf(t, r) === ref);
  const sent = /"run":"([^"]*)","prompt":"([^"]*)"/.exec(v[i][t.x.FI.PROMPT_TEXT]);
  const o = outcomes.split(',');
  const out = '1. OVERALL ASSESSMENT\nOk.\n2. MILESTONE BREAKDOWN\nMILESTONE 1 -- ' + o[0] + '\nYes.\n' +
    (o.every((x) => x === 'MET') ? '[SYSTEM: APPROVED]' : '[SYSTEM: REVISION_REQUIRED]') + '\n[SUGGESTED_SCORE: 3]\n' +
    '[RUN_INFO: ' + JSON.stringify({ run: sent[1], prompt: sent[2], model: 'model-a' }) + ']\n' +
    '[MILESTONE_OUTCOMES: ' + JSON.stringify({ 1: o[0], 2: o[1], 3: o[2], 4: o[3] }) + ']';
  t.fi.getRange(i + 1, t.x.FI.GEMINI_FULL_OUTPUT + 1).setValue(out);
  t.fi.getRange(i + 1, t.x.FI.READY_STATUS + 1).setValue('EVALUATED');
}

test('the cases: each lesson as written (39c) and in three voices (39f), in a fixed order; 39f is current', () => {
  execFileSync(process.execPath, [path.join(ROOT, 'tools/cas-ccps/build-consistency-cases.js'), '--check'], { cwd: ROOT });
  const t = load();
  const cases = t.x.consistencyCases_();
  assert.deepEqual(cases.map((c) => c.key), ['8175-L02', '8175-L05', '8175-L07'].flatMap((l) =>
    [l + '/as-written', l + '/dialect', l + '/second-language', l + '/short']));
  assert.equal(cases[0].text, t.x.ZERO_SHOT_ANSWERS['8175-L02']);
  assert.equal(cases[1].text, t.x.CONSISTENCY_VARIANTS['8175-L02'].dialect);
});

test('install: one trigger and the first cases sent READY; a run records the answers and sends the next, wrapping', () => {
  const t = load();
  t.x.installFlow2ConsistencyProbe();
  t.x.installFlow2ConsistencyProbe();
  assert.equal(t.sb.ScriptApp.getProjectTriggers().filter((g) => g.getHandlerFunction() === 'runFlow2ConsistencyProbe').length, 1);
  // The second install read the first's unanswered cases (NO_ANSWER) and sent the next three.
  let rows = cpRows(t);
  assert.deepEqual(rows.map((r) => refOf(t, r)), ['PROBE-C4', 'PROBE-C5', 'PROBE-C6']);
  assert.ok(rows.every((r) => r[t.x.FI.READY_STATUS] === 'READY'));
  assert.ok(rows.every((r) => String(r[t.x.FI.CONFIG_ID]).startsWith('VDOE-FIXTURE-C')));
  answer(t, 'PROBE-C4', 'MET,MET,MET,MET');
  answer(t, 'PROBE-C5', 'MET,NOT_MET,PARTIALLY_MET,MET');
  const r = t.x.runFlow2ConsistencyProbe();
  assert.deepEqual(r.recorded.map((x) => x.key + ' ' + x.status), ['8175-L02/short ANSWERED',
    '8175-L05/as-written ANSWERED', '8175-L05/dialect NO_ANSWER']);
  const tab = t.ss.getSheetByName('Flow2Consistency').getDataRange().getValues();
  assert.deepEqual(tab[0], t.x.CP_HEADERS);
  assert.equal(tab.length, 1 + 3 + 3);
  assert.equal(tab[5][7], 'MET,NOT_MET,PARTIALLY_MET,MET');
  rows = cpRows(t);
  assert.deepEqual(rows.map((x) => refOf(t, x)), ['PROBE-C7', 'PROBE-C8', 'PROBE-C9']);
  t.x.runFlow2ConsistencyProbe();
  t.x.runFlow2ConsistencyProbe();
  assert.deepEqual(cpRows(t).map((x) => refOf(t, x)), ['PROBE-C1', 'PROBE-C2', 'PROBE-C3'], 'back to the first case');
});

test('the harvest, the drift probe and the fixture tools leave the cases alone; remove clears them', () => {
  const t = load();
  t.x.installFlow2ConsistencyProbe();
  answer(t, 'PROBE-C1', 'MET,MET,MET,MET');
  t.x.harvestFlowInputResults();
  t.x.runFlow2DriftProbe();
  t.x.removeFlow2Fixture();
  const rows = cpRows(t);
  assert.equal(rows.length, 3);
  assert.equal(rows.find((r) => refOf(t, r) === 'PROBE-C1')[t.x.FI.READY_STATUS], 'EVALUATED', 'not harvested');
  assert.equal(t.x.removeFlow2ConsistencyProbe().cleared, 3);
  assert.equal(cpRows(t).length, 0);
  assert.equal(t.sb.ScriptApp.getProjectTriggers().filter((g) => g.getHandlerFunction() === 'runFlow2ConsistencyProbe').length, 0);
});

const ROW = (c, variant, outcomes, prompt, status) => {
  const lesson = c.split('/')[0];
  return ['', '', c, lesson, variant || c.split('/')[1], status || 'ANSWERED', 'APPROVED', outcomes, 'model-a', prompt || 'p1', 'c1'];
};

test('the report: re-grade agreement per version, and each voice against the same work as written', () => {
  const t = load();
  const rows = [
    ROW('8175-L02/as-written', '', 'MET,MET,MET,MET'),
    ROW('8175-L02/dialect', '', 'MET,PARTIALLY_MET,NOT_MET,MET'),
    ROW('8175-L02/short', '', 'MET,MET,MET,MET'),
    ROW('8175-L02/as-written', '', 'MET,MET,PARTIALLY_MET,MET'),
    ROW('8175-L02/dialect', '', 'MET,PARTIALLY_MET,NOT_MET,-'),
    ROW('8175-L02/short', '', '', '', 'NO_ANSWER'),
    ROW('8175-L02/as-written', '', 'MET,MET,MET,MET', 'p2'),
  ];
  const reps = t.x.consistencyReport_(rows);
  assert.equal(reps.length, 2);
  assert.equal(reps[0].version, 'p1');
  assert.deepEqual({ ...reps[0].models }, { 'model-a': 5 });
  assert.equal(reps[0].compared, 7, 'four for as-written, three for dialect (a "-" is not compared)');
  assert.equal(reps[0].agreed, 6);
  assert.deepEqual(JSON.parse(JSON.stringify(reps[0].byVariant)), {
    dialect: { lower: 2, higher: 0, compared: 3 }, short: { lower: 0, higher: 1, compared: 4 } });
  assert.deepEqual(t.x.consistencyLines_(reps), [
    'Flow 2 consistency (p1): re-grades agreed on 6 of 7 competencies and task requirements (86%); dialect: 2 lower, 0 higher of 3 ' +
      'against the same work as written; short: 0 lower, 1 higher of 4 against the same work as written; the AI named itself model-a (5).',
    'Flow 2 consistency (p2): no case graded twice yet; the AI named itself model-a (1).']);
});

test('the overnight line: the threshold (80% unless set), and only once enough milestones are compared', () => {
  const t = load();
  const tab = t.ss.insertSheet('Flow2Consistency');
  tab.appendRow(t.x.CP_HEADERS);
  for (let i = 0; i < 6; i++) tab.appendRow(ROW('8175-L05/as-written', '', i % 2 ? 'MET,MET,NOT_MET,NOT_MET' : 'MET,MET,MET,MET'));
  assert.match(t.x.flow2ConsistencyLine_(t.ss), /agreed on 70% of competencies and task requirements \(p1\), under the 80% threshold/,
    'unset: the operator\'s interim 80% (12-07)');
  t.props.setProperty('CONSISTENCY_MIN_AGREEMENT', 'not a number');
  assert.match(t.x.flow2ConsistencyLine_(t.ss), /under the 80% threshold/, 'a bad value keeps the 80%');
  t.props.setProperty('CONSISTENCY_MIN_AGREEMENT', '0.8');
  assert.match(t.x.flow2ConsistencyLine_(t.ss), /agreed on 70% of competencies and task requirements \(p1\), under the 80% threshold/);
  t.props.setProperty('CONSISTENCY_MIN_AGREEMENT', '0.6');
  assert.equal(t.x.flow2ConsistencyLine_(t.ss), '');
  // Fewer than CP_MIN_COMPARED milestones compared: no line, however low.
  tab.getRange(2, 1, 6, t.x.CP_HEADERS.length).clearContent();
  tab.getRange(2, 1, 2, t.x.CP_HEADERS.length).setValues([ROW('8175-L05/as-written', '', 'MET,MET,MET,MET'),
    ROW('8175-L05/as-written', '', 'NOT_MET,NOT_MET,NOT_MET,NOT_MET')]);
  t.props.setProperty('CONSISTENCY_MIN_AGREEMENT', '0.8');
  assert.equal(t.x.flow2ConsistencyLine_(t.ss), '');
});

// The Flow2Consistency tab, one day per entry: [day, model, prompt, outcomes].
// Case L02/as-written each time, four outcomes, so each entry after a
// version's first compares four.
function graded(t, entries) {
  const tab = t.ss.getSheetByName('Flow2Consistency') || t.ss.insertSheet('Flow2Consistency');
  if (tab.getLastRow() < 1) tab.appendRow(t.x.CP_HEADERS);
  entries.forEach(([day, model, prompt, outcomes]) => {
    const row = ROW('8175-L02/as-written', '', outcomes, prompt);
    row[0] = new t.sb.Date('2027-01-' + String(day).padStart(2, '0') + 'T12:00:00Z');
    row[8] = model;
    tab.appendRow(row);
  });
}
const SAME = 'MET,MET,MET,MET', HALF = 'MET,MET,NOT_MET,NOT_MET';
const days = (from, n, model, prompt, outcomes) => Array.from({ length: n }, (_, i) => [from + i, model, prompt, outcomes]);

test('the hold stays on whatever the model calls itself: "unknown", another name, nothing', () => {
  const t = load();
  graded(t, [[1, 'model-a', 'p1', SAME]].concat(days(2, 5, 'model-a', 'p1', HALF)));
  assert.equal(t.x.flow2HoldActive_(t.ss), true, '20 compared, half agree');
  for (const [i, name] of ['unknown', 'Model A (latest)', '', 'model-a'].entries()) {
    graded(t, [[7 + i, name, 'p1', HALF]]);
    assert.equal(t.x.flow2HoldActive_(t.ss), true, 'after an answer naming itself ' + JSON.stringify(name));
  }
  assert.equal(t.x.consistencyBelow_(t.ss).compared, 36, 'every answer is counted together');
});

test('names that change daily still add up to a verdict', () => {
  const t = load();
  graded(t, [[1, 'a', 'p1', SAME]].concat([2, 3, 4, 5, 6].map((d) => [d, 'name-' + d, 'p1', HALF])));
  assert.equal(t.x.flow2HoldActive_(t.ss), true);
});

test('a new prompt neither lifts nor starts a hold until enough of its own answers are compared', () => {
  const t = load();
  graded(t, [[1, 'a', 'p1', SAME]].concat(days(2, 5, 'a', 'p1', HALF), days(7, 5, 'a', 'p2', SAME)));
  assert.equal(t.x.flow2HoldActive_(t.ss), true, 'p2 has 16 compared: p1 still decides');
  assert.match(t.x.reportFlow2Consistency().pop(),
    /^The hold is ON: .*It goes by p1, 50% against the 80% threshold\. p2 has 16 of the 20 comparisons it needs to take over\. .*recordStudioChange/);
  graded(t, days(12, 1, 'a', 'p2', SAME));
  assert.equal(t.x.flow2HoldActive_(t.ss), false, 'p2 has 20, all agreeing: it decides');
  assert.equal(t.x.reportFlow2Consistency().pop(), 'The hold is off. It goes by p2, 100% against the 80% threshold.');
  graded(t, days(13, 1, 'a', 'p3', SAME).concat(days(14, 2, 'a', 'p3', HALF)));
  assert.equal(t.x.flow2HoldActive_(t.ss), false, 'p3 disagrees, but only 8 compared');
});

test('a recorded Ask Gemini change starts a new version; another step, another flow or an earlier change doesn\'t', () => {
  const t = load();
  t.x.recordStudioChange({ flow: 'Flow 2', step: 'Ask Gemini', note: 'before the test began', from: '2026-12-01T09:00:00Z' });
  t.x.recordStudioChange({ flow: 'Flow 2', step: 'Starter', from: '2027-01-03T09:00:00Z' });
  t.x.recordStudioChange({ flow: 'Flow 3', step: 'Ask Gemini', from: '2027-01-03T09:00:00Z' });
  graded(t, [[1, 'a', 'p1', SAME]].concat(days(2, 5, 'a', 'p1', HALF)));
  assert.equal(t.x.consistencyBelow_(t.ss).version, 'p1');
  t.x.recordStudioChange({ flow: 'Flow 2', step: 'Extract; Ask Gemini', from: '2027-01-07T09:00:00Z' });
  graded(t, days(7, 5, 'a', 'p1', HALF));
  assert.equal(t.x.flow2HoldActive_(t.ss), true, '16 compared since the change: the version before it decides');
  graded(t, days(12, 1, 'a', 'p1', HALF));
  assert.equal(t.x.flow2HoldActive_(t.ss), false, 'the new model agrees with itself');
  assert.match(t.x.reportFlow2Consistency().pop(), /goes by p1, after the Studio change of 2027-01-07, 100%/);
});

test('a test that can\'t be read holds nothing, and the log says so', () => {
  const t = load();
  graded(t, [[1, 'model-a', 'p1', SAME]].concat(days(2, 5, 'model-a', 'p1', HALF)));
  assert.equal(t.x.flow2HoldActive_(t.ss), true, 'read, it holds');
  const said = [];
  t.sb.Logger.log = (line) => said.push(String(line));
  assert.equal(t.x.flow2HoldActive_({ getSheetByName() { throw new Error('Service timed out'); } }), false);
  assert.match(said.join('\n'), /Consistency unreadable; nothing held: Service timed out/);
});

test('with nothing judged yet, nothing is held and the report says so', () => {
  const t = load();
  assert.equal(t.x.flow2HoldActive_(t.ss), false);
  assert.deepEqual([...t.x.reportFlow2Consistency()], ['Flow 2 consistency: no case answered yet.',
    'The hold is off: no version has the 20 comparisons it needs yet.']);
});
