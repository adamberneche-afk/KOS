'use strict';
// The line under today's warm-up on the Student Dashboard
// (13e_StudentDashboardWarmUpCue.js): what the warm-up was built from, taken
// only from what Flow 3 was given (the queue row's snapshots) and 41c's
// reading-level log; no line when nothing in it is personal; only today's
// warm-up; and the page's renderer.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const vm = require('vm');
const { loadGasFiles } = require('../harness/gas-sandbox');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);
const ME = 'student@ccpsnet.net';
const CFG = { tabs: { warmUpQueue: 'WarmUpQueue', warmUpTextBox: 'WarmUpTextBox' } };
const NOW = new Date('2026-10-21T16:00:00Z'); // Wed Oct 21, noon in New York

let n = 0;
function wqRow(date, lesson, profile) {
  const row = new Array(21).fill('');
  row[0] = 'WQ-' + (++n);
  row[4] = ME;
  row[5] = date;
  row[6] = JSON.stringify(Object.assign({ course_name: 'Sports Marketing' }, lesson || {}));
  row[7] = JSON.stringify(profile || {});
  row[8] = 'DELIVERED';
  return row;
}

function load(rows, levels) {
  const { exported, sandbox } = loadGasFiles(
    [S('00_SharedConfig.js'), S('00c_CentralLedgerShared.js'), S('00d_TeacherDashboardShared.js'), S('00e_StudentDashboardShared.js'),
      S('00k_FlowPause.js'), S('13_StudentDashboard.js'), S('80_WarmUpPoints.js'), S('13e_StudentDashboardWarmUpCue.js'), S('71_TurnInCodes.js'), S('71b_TurnInStudent.js')],
    ['getStudentWarmUps_', 'dashWarmUpCue_', 'WU_CUE_CLIENT_JS', 'CLIENT_ESC_JS'],
    { Session: { getActiveUser: () => ({ getEmail: () => ME }), getScriptTimeZone: () => 'America/New_York' } });
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  sandbox.PropertiesService.getScriptProperties().setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  const wq = ss.insertSheet('WarmUpQueue');
  wq.appendRow(new Array(21).fill('header'));
  const tb = ss.insertSheet('WarmUpTextBox');
  tb.appendRow(['queue_id', 'lesson_date', 'bridge_text', 'warmup_text', 'response_text', 'submitted_at', 'reply_text', 'replied_at']);
  rows.forEach((r) => { wq.appendRow(r); tb.appendRow([r[0], r[5], '', 'Warm-up text', '', '', '', '']); });
  if (levels) {
    const rl = ss.insertSheet('WarmUpReadingLevel');
    rl.appendRow(['Logged', 'QueueID', 'Course', 'WarmUpGrade', 'WritingGrade', 'Basis', 'AnswersMeasured', 'OverBy']);
    levels.forEach((l) => rl.appendRow(['2026-10-21', l.id, '8175', 8, 8, l.basis, 5, l.over === undefined ? '' : l.over]));
  }
  return { exported, ss };
}

const FULL_LESSON = { pacing_unit_name: 'The 4 Ps', flow5_prior_response: 'Last time I said price matters most.' };
const SHOWN = { competencies_addressed: ['8175-39', '8175-41'] };

test('today\'s warm-up names the lesson, the last answer and what was shown, and the reading level from the log', () => {
  const today = wqRow('2026-10-21', FULL_LESSON, SHOWN);
  const { exported, ss } = load([wqRow('2026-10-20', FULL_LESSON, SHOWN), today], [{ id: today[0], basis: 'student' }]);
  const wu = exported.getStudentWarmUps_(ss, CFG, ME, NOW)[0];
  assert.deepEqual(JSON.parse(JSON.stringify(wu.current.cue)), {
    parts: ["today's lesson (The 4 Ps)", 'your last warm-up answer', "what you've already shown in class"], level: true });
  assert.equal(wu.previous.cue, undefined, 'only today\'s warm-up carries the line');
});

test('the reading level is claimed only for the student\'s own level, within the gap', () => {
  const { exported } = load([]);
  const row = wqRow('2026-10-21', FULL_LESSON, SHOWN);
  assert.equal(exported.dashWarmUpCue_(row, { basis: 'class', overBy: '' }).level, false, 'a class fallback is not "your" level');
  assert.equal(exported.dashWarmUpCue_(row, { basis: 'student', overBy: '1.4' }).level, false, 'over the gap');
  assert.equal(exported.dashWarmUpCue_(row, null).level, false, 'not in the log');
});

test('no line when nothing in it is personal; the lesson alone is not enough', () => {
  const { exported } = load([]);
  assert.equal(exported.dashWarmUpCue_(wqRow('2026-10-21', { pacing_unit_name: 'The 4 Ps' }, {}), null), null);
  assert.equal(exported.dashWarmUpCue_(['x'], null), null, 'snapshots that don\'t parse');
  const firstDay = exported.dashWarmUpCue_(wqRow('2026-10-21', {}, SHOWN), null);
  assert.deepEqual(JSON.parse(JSON.stringify(firstDay.parts)), ["today's lesson", "what you've already shown in class"]);
});

test('the page renders it under the warm-up, escaped, with "and" before the last part', () => {
  const { exported } = load([]);
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(exported.CLIENT_ESC_JS + exported.WU_CUE_CLIENT_JS, ctx);
  assert.equal(ctx.wuCue(null), '');
  assert.equal(ctx.wuCue({ parts: ["today's lesson (<b>4 Ps</b>)", 'your last warm-up answer'], level: false }),
    '<div class="wu-cue">Made for you from today&#39;s lesson (&lt;b&gt;4 Ps&lt;/b&gt;) and your last warm-up answer.</div>');
  assert.match(ctx.wuCue({ parts: ['a', 'b', 'c'], level: true }), /from a, b and c\. Written for your reading level\./);
});
