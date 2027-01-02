'use strict';
// The morning check (86_MorningCheck.js, 6:15 a.m. on school days): today's
// agenda made when the 9 p.m. rollout didn't make it, every warm-up for today
// still waiting on Studio given the teacher's anchor (recorded so 34c counts
// it), and every school day one scheduled notice by email: what it did, or
// all clear, and the overnight count. Never a push: ntfy is a student's
// safety only (60). Counts and dates only.
// The whole Central Ledger project is loaded, as the trigger runs it.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT = require('../../tools/gas-lint/project-map.json')['cas-ccps:central-ledger'];
const FILES = PROJECT.files.map((f) => path.join(ROOT, f));
const DAY = '2099-01-05';
// The pushed commit (43's marker), as 35d records it.
const COMMIT = /const DEPLOY_VERSION_SHA = '([0-9a-f]{7})/.exec(
  require('fs').readFileSync(path.join(ROOT, 'cas-ccps/scripts/43_DeployVersionMarker_CentralLedger.js'), 'utf8'))[1];
const ANCHOR = 'How does a team make money?';

function setup() {
  const pushes = [];
  const env = loadGasFiles(FILES, ['runMorningCheck', 'morningCheck_', 'morningCheckAlert_', '_mcWarmUps_', 'getConfig_',
    'installMorningCheckTrigger', 'WQ_BASE_WIDTH', 'WFB_FLOW3_HEADERS'], {
    UrlFetchApp: {
      fetch(url, opts) {
        pushes.push({ url, payload: opts.payload, title: opts.headers.Title, priority: opts.headers.Priority });
        return { getResponseCode: () => 200 };
      },
    },
  });
  const { sandbox } = env;
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('ADMIN_SS_ID', ss.getId());
  props.setProperty('TEACHER_EMAIL', 'teacher@ccpsnet.net');
  props.setProperty('WARMUP_TEXT_BOX', 'all'); // delivered to the text box: no Drive doc
  props.setProperty('CAS_SIGNAL_WRITTEN_AT', new Date().toISOString()); // the signal writer is running (5.17)
  props.setProperty('KOS_AFTER_UPDATE', JSON.stringify({ finished: COMMIT })); // 35e: this push's steps are done
  const wq = ss.insertSheet('WarmUpQueue');
  wq.appendRow(new Array(21).fill('header'));
  return Object.assign(env, { ss, props, wq, pushes });
}

function queue(fx, id, date, status, anchor = ANCHOR) {
  const row = new Array(fx.exported.WQ_BASE_WIDTH).fill('');
  row[0] = id; row[3] = 'Sam Student'; row[5] = date; row[8] = status;
  row[6] = JSON.stringify({ course_name: 'Sports Entertainment and Event Marketing', warmup_anchor: anchor });
  fx.wq.appendRow(row);
}

const statusOf = (fx, id) => fx.wq.getRange(2, 1, fx.wq.getLastRow() - 1, 9).getValues().find((r) => r[0] === id)[8];

test('every warm-up for today still waiting on Studio gets the anchor, recorded as a fallback; nothing else is touched', () => {
  const fx = setup();
  queue(fx, 'Q-WAITING', DAY, 'PENDING');
  queue(fx, 'Q-NO-ANCHOR', DAY, 'PENDING', '');
  queue(fx, 'Q-DONE', DAY, 'DELIVERED');
  queue(fx, 'Q-TOMORROW', '2099-01-06', 'PENDING');
  queue(fx, 'WUQ-CANARY-1', DAY, 'PENDING');
  const input = fx.ss.insertSheet('Flow3Input');
  input.appendRow(fx.exported.WFB_FLOW3_HEADERS);
  input.appendRow([new Date(), 'Q-WAITING', 'READY']);

  const out = fx.exported._mcWarmUps_(fx.ss, fx.exported.getConfig_(), new Date(), DAY);
  assert.deepEqual(out, { built: 0, anchored: 1, left: 1 }, 'Module 2 is off here, so nothing is built');
  assert.equal(statusOf(fx, 'Q-WAITING'), 'DELIVERED');
  assert.equal(fx.ss.getSheetByName('WarmUpTextBox').getRange(2, 4).getValue(), ANCHOR);
  assert.equal(statusOf(fx, 'Q-NO-ANCHOR'), 'PENDING', 'no anchor: left, and said');
  assert.equal(statusOf(fx, 'Q-TOMORROW'), 'PENDING');
  assert.equal(statusOf(fx, 'WUQ-CANARY-1'), 'PENDING');
  const ret = fx.ss.getSheetByName('WarmUpFlowReturn').getRange(2, 1, 1, 7).getValues()[0];
  assert.deepEqual([ret[1], ret[2], ret[4]], [3, 'Q-WAITING', 'HARVESTED']);
  assert.match(ret[6], /^ANCHOR_FALLBACK: no warm-up from Studio by the 6:15 morning check$/);
  assert.equal(input.getRange(2, 3).getValue(), 'CONSUMED', 'Studio\'s job is finished');
});

test('a quiet morning has no lines; a missing agenda is made and said; one that can\'t be made says how to make it', () => {
  const fx = setup();
  const made = [];
  let missing = '';
  let result = { success: true };
  fx.sandbox.agendaMissingDay_ = (ss, cfg, from, days) => (days === 1 ? missing : 'wrong call');
  fx.sandbox.makeAgendaDeck_ = (code, ymd) => { made.push([code, ymd]); return result; };
  const now = new fx.sandbox.Date('2026-11-30T11:15:00Z');

  assert.deepEqual(fx.exported.morningCheck_(now).lines, []);
  assert.deepEqual(made, []);

  missing = '2026-11-30';
  const r = fx.exported.morningCheck_(now);
  assert.deepEqual(made, [['', '2026-11-30']], 'every course that meets, on one slide');
  assert.deepEqual(r.lines, ['Today\'s agenda was missing: made it.']);

  result = { success: false, error: 'No lesson L09.' };
  assert.match(fx.exported.morningCheck_(now).lines[0], /couldn't be made \(No lesson L09\.\)\. Make it from 📅 Lessons/);
});

test('a lesson set to start on a day without school is a line (92); moved, it is gone; a check that can\'t run says so', () => {
  const fx = setup();
  fx.sandbox.agendaMissingDay_ = () => '';
  const now = new fx.sandbox.Date('2026-11-30T11:15:00Z');
  const tab = fx.ss.insertSheet('LessonSchedule');
  tab.appendRow(['course', 'lesson_key', 'lesson', 'start_date', 'config_id', 'notes', 'release']);
  tab.appendRow(['8175', 'KEY-1', 'A made-up lesson', '2026-12-05', '', '', '']);
  tab.appendRow(['8175', 'KEY-2', 'Another', '2026-12-08', '', '', '']);
  const lines = fx.exported.morningCheck_(now).lines;
  assert.deepEqual(lines, ['A lesson starts on a day without school (Sat Dec 5). Pick another start date in 📅 Lessons on your Teacher Dashboard.']);
  assert.doesNotMatch(lines[0], /8175|KEY-1|made-up/);
  tab.getRange(2, 4).setValue('2026-12-04');
  assert.deepEqual(fx.exported.morningCheck_(now).lines, []);
  fx.sandbox.lessonDateLine_ = () => { throw new Error('no sheet'); };
  assert.deepEqual(fx.exported.morningCheck_(now).lines, ['The lesson dates couldn\'t be checked (no sheet).']);
});

test('a paused flow is a line, and so is a switch that doesn\'t pause (13.3); with warm-ups paused, students get the anchor', () => {
  const fx = setup();
  fx.sandbox.agendaMissingDay_ = () => '';
  const now = new fx.sandbox.Date('2026-11-30T11:15:00Z');
  fx.props.setProperty('FLOW_2_PAUSED', 'all');
  fx.props.setProperty('FLOW_6_PAUSED', '8175');
  assert.deepEqual(fx.exported.morningCheck_(now).lines, [
    'Paused on purpose: Flow 2, feedback on submitted work. Nothing new goes to it; waiting work goes once FLOW_2_PAUSED is cleared.',
    'FLOW_6_PAUSED is "8175": only "all" pauses a flow, so Flow 6 is running.',
  ]);
  fx.props.setProperty('FLOW_3_PAUSED', 'all');
  queue(fx, 'Q-PAUSED', DAY, 'PENDING');
  const out = fx.exported._mcWarmUps_(fx.ss, fx.exported.getConfig_(), new Date(), DAY);
  assert.equal(out.anchored, 1, 'the teacher\'s own warm-up, as when Studio doesn\'t answer');
  assert.equal(statusOf(fx, 'Q-PAUSED'), 'DELIVERED');
});

test('student writing still open (96) is the first line, as a count; nothing while the check is off', () => {
  const fx = setup();
  fx.sandbox.agendaMissingDay_ = () => '';
  const now = new fx.sandbox.Date('2026-11-30T11:15:00Z');
  fx.props.setProperty('FLOW_2_PAUSED', 'all');
  assert.equal(fx.exported.morningCheck_(now).lines.length, 1);
  const tab = fx.ss.insertSheet('WritingAlerts');
  tab.appendRow(['AlertID', 'FoundAt']);
  tab.appendRow(['WAL-1', new Date('2026-11-29T22:00:00Z'), 'student1@example.invalid', 'WARM_UP', 'Q1', '', 'made up', 'm1',
    'teacher@ccpsnet.net', 'OPEN', '', '', '', '', '']);
  const lines = fx.exported.morningCheck_(now).lines;
  assert.match(lines[0], /^1 piece of student writing .* still open at the top of your Teacher Dashboard \(Nov 29\)/);
  assert.match(lines[1], /^Paused on purpose/);
  assert.doesNotMatch(lines[0], /student1|made up/);
  fx.sandbox.writingAlertLines_ = () => { throw new Error('no sheet'); };
  assert.match(fx.exported.morningCheck_(now).lines[0], /alerts about student writing couldn't be read \(no sheet\)/, 'and it says when it can\'t look');
});

test('the notice: one email, no push; with no address it says so and sends nothing', () => {
  const fx = setup();
  const result = { day: '2026-11-30', lines: ['Today\'s agenda was missing: made it.',
    '40 warm-ups had no answer from Studio: your anchor question went out.'] };
  assert.equal(fx.exported.morningCheckAlert_(result, 'Overnight check: all clear.').ok, true);
  const sent = fx.sandbox.MailApp.__sent;
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'teacher@ccpsnet.net');
  assert.match(sent[0].subject, /^\[CAS\] CAS morning notice — Mon 11-30$/);
  assert.match(sent[0].body, /^Mon 11-30: Today's agenda was missing: made it\. 40 warm-ups.* Overnight check: all clear\.$/);
  assert.equal(fx.pushes.length, 0, 'nothing leaves Google');

  fx.sandbox.PropertiesService.getScriptProperties().deleteProperty('TEACHER_EMAIL');
  assert.deepEqual(JSON.parse(JSON.stringify(fx.exported.morningCheckAlert_(result, ''))), { ok: false, error: 'no recipient' });
  assert.equal(sent.length, 1);
});

test('the trigger installs once, at about 6:15', () => {
  const fx = setup();
  assert.equal(fx.exported.installMorningCheckTrigger(), true);
  assert.equal(fx.exported.installMorningCheckTrigger(), false);
  assert.deepEqual(fx.sandbox.ScriptApp.getProjectTriggers().map((t) => t.getHandlerFunction()), ['runMorningCheck']);
});

test('the trigger\'s run: nothing on a weekend; a quiet school day is stamped and still sends its notice, all clear', () => {
  const fx = setup();
  fx.sandbox.agendaMissingDay_ = () => '';
  fx.sandbox.localYmd_ = () => '2026-11-28'; // a Saturday
  assert.equal(fx.exported.runMorningCheck(), null);
  assert.equal(fx.props.getProperty('CAS_MORNING_CHECK_LAST'), null);
  fx.sandbox.localYmd_ = () => '2026-11-30';
  assert.deepEqual(fx.exported.runMorningCheck().lines, []);
  assert.deepEqual(JSON.parse(fx.props.getProperty('CAS_MORNING_CHECK_LAST')).lines, []);
  const sent = fx.sandbox.MailApp.__sent;
  assert.equal(sent.length, 1, 'no topic here: the email only');
  assert.match(sent[0].body, /^Mon 11-30: All clear this morning\. Overnight check: /);
});

// 5.17: the signal writer (34b) sends the overnight email itself, so only a
// check on another trigger can say it stopped.
test('a stale or missing CAS signal write is a line in the morning alert; a fresh one is not', () => {
  const fx = setup();
  fx.sandbox.agendaMissingDay_ = () => '';
  const now = new fx.sandbox.Date('2026-11-30T11:15:00Z');
  fx.props.setProperty('CAS_SIGNAL_WRITTEN_AT', new Date(now.getTime() - 20 * 60000).toISOString());
  assert.deepEqual(fx.exported.morningCheck_(now).lines, []);
  fx.props.setProperty('CAS_SIGNAL_WRITTEN_AT', new Date(now.getTime() - 3 * 3600000).toISOString());
  assert.match(fx.exported.morningCheck_(now).lines.join('\n'), /CAS signal hasn't been written for 180 minutes/);
  fx.props.deleteProperty('CAS_SIGNAL_WRITTEN_AT');
  assert.match(fx.exported.morningCheck_(now).lines.join('\n'), /CAS signal has no recorded write/);
});

// B.9: a weekday outside the school year (00's SCHOOL_YEAR_DAYS) is skipped
// like a weekend: nothing checked, nothing stamped, nothing sent.
test('the trigger\'s run does nothing on a summer weekday', () => {
  const fx = setup();
  fx.sandbox.agendaMissingDay_ = () => '2027-07-06';
  fx.sandbox.localYmd_ = () => '2027-07-06'; // a Tuesday in July
  assert.equal(fx.exported.runMorningCheck(), null);
  assert.equal(fx.props.getProperty('CAS_MORNING_CHECK_LAST'), null);
  assert.equal(fx.pushes.length + fx.sandbox.MailApp.__sent.length, 0);
});
