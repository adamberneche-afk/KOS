'use strict';
// The afternoon notice (86b_AfternoonNotice.js, 3:45 p.m. on school days):
// the second scheduled notice. Flow 2's checks today, today's warm-ups
// answered of delivered, the Ledger's trigger time and its school-day
// projection, and the count of open system problems, as one email (86's
// casNotice_). Counts only. After it, in the operator's own copy, the
// end-of-day checks: each is a recorded report, one that fails doesn't stop
// the rest, and none starts when time is short.
// The whole Central Ledger project is loaded, as the trigger runs it.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT = require('../../tools/gas-lint/project-map.json')['cas-ccps:central-ledger'];
const FILES = PROJECT.files.map((f) => path.join(ROOT, f));

function setup() {
  const pushes = [];
  const env = loadGasFiles(FILES, ['runAfternoonNotice', 'afternoonNotice_', 'installAfternoonNoticeTrigger',
    'EVAL_LOG_HEADERS', 'WQ', 'WQ_BASE_WIDTH'], {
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
  sandbox.overnightHealth_ = () => ({ problems: ['Stage 3:15: no run recorded'], allClear: '' });
  return Object.assign(env, { ss, props, pushes, x: env.exported });
}

test('the lines: Flow 2 today, warm-ups answered of delivered, the Ledger, open problems; counts only', () => {
  const fx = setup();
  const today = new fx.sandbox.Date(2026, 11, 7, 15, 45);
  const yesterday = new fx.sandbox.Date(2026, 11, 4, 10, 0);
  const log = fx.ss.insertSheet('EvaluationLog');
  log.appendRow(fx.x.EVAL_LOG_HEADERS);
  const ev = (at, result) => log.appendRow([at, 'C1', 'file-1', 1, result, '', '', '']);
  ev(new fx.sandbox.Date(2026, 11, 7, 9), 'PASSED');
  ev(new fx.sandbox.Date(2026, 11, 7, 10), 'NEEDS_REVISION');
  ev(new fx.sandbox.Date(2026, 11, 7, 11), 'ERROR_EMPTY_OUTPUT');
  ev(yesterday, 'PASSED');
  const wq = fx.ss.insertSheet('WarmUpQueue');
  wq.appendRow(new Array(fx.x.WQ.ANSWERED_AT + 1).fill('h'));
  const w = (date, delivered, answered) => {
    const r = new Array(fx.x.WQ.ANSWERED_AT + 1).fill('');
    r[0] = 'Q'; r[fx.x.WQ.LESSON_DATE] = date; r[fx.x.WQ.DELIVERED_AT] = delivered; r[fx.x.WQ.ANSWERED_AT] = answered;
    wq.appendRow(r);
  };
  w('2026-12-07', today, today);
  w('2026-12-07', today, '');
  w('2026-12-07', '', '');
  w('2026-12-04', today, today);
  const lines = fx.x.afternoonNotice_(today);
  assert.equal(lines[0], 'Flow 2 today: 3 checks, 1 failed.');
  assert.equal(lines[1], 'Warm-ups today: 1 of 2 answered.');
  assert.match(lines[2], /^Ledger: no cycle timed today; a school day projects to \d+% of Google's daily limit\.$/);
  assert.equal(lines[3], 'System: 1 open problem (KOS_CAS_SIGNAL lists them).');
  assert.doesNotMatch(lines.join(' '), /file-1|C1/);
});

test('the run: nothing on a weekend; a school day sends one email and no push', () => {
  const fx = setup();
  fx.sandbox.localYmd_ = () => '2026-12-05'; // a Saturday
  assert.equal(fx.x.runAfternoonNotice(), null);
  assert.equal(fx.pushes.length + fx.sandbox.MailApp.__sent.length, 0);
  fx.sandbox.localYmd_ = () => '2026-12-07';
  const lines = fx.x.runAfternoonNotice();
  assert.equal(lines.length, 4);
  assert.equal(fx.pushes.length, 0, 'nothing leaves Google');
  const sent = fx.sandbox.MailApp.__sent;
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /^\[CAS\] CAS afternoon notice — /);
  assert.match(sent[0].body, /Flow 2 today: no checks\. Warm-ups today: none delivered\./);
});

test('the end-of-day checks: after the notice, on a school day, in the operator\'s own copy only', () => {
  const NAMES = ['reportWarmUpTiming', 'reportWarmUpSetAsides', 'reportWarmUpReadingLevel', 'reportTurnInAnswers', 'reportEvaluationHealth'];
  const run = (day, opts = {}) => {
    const fx = setup(), ran = [], logs = [];
    fx.sandbox.localYmd_ = () => day;
    if (opts.release) fx.sandbox.INSTALL_VALUES = { KOS_RELEASE: '5' };
    NAMES.forEach((n) => { fx.sandbox[n] = () => {
      ran.push(n);
      assert.equal(fx.sandbox.MailApp.__sent.length, 1, 'the notice is sent first');
      if (opts.fails === n) throw new Error('boom');
      if (opts.slow === n) fx.sandbox.Date = class extends Date { static now() { return Date.now() + 4 * 60 * 1000; } };
    }; });
    fx.sandbox.Logger.log = (m) => logs.push(String(m));
    fx.x.runAfternoonNotice();
    return { ran, last: logs.filter((l) => /End-of-day/.test(l)).join('') };
  };
  assert.deepEqual(run('2026-12-07').ran, NAMES);
  assert.deepEqual(run('2026-12-05').ran, [], 'a Saturday');
  assert.deepEqual(run('2026-12-07', { release: true }).ran, [], 'a teacher\'s install');
  const failed = run('2026-12-07', { fails: NAMES[1] });
  assert.deepEqual(failed.ran, NAMES);
  assert.match(failed.last, /4 run, 1 failed\.$/);
  const slow = run('2026-12-07', { slow: NAMES[2] });
  assert.deepEqual(slow.ran, NAMES.slice(0, 3));
  assert.match(slow.last, /3 run; no time for reportTurnInAnswers, reportEvaluationHealth\.$/);
});

test('the end-of-day checks run for real on an empty Ledger, and none of them throws', () => {
  const fx = setup(), logs = [];
  fx.sandbox.Logger.log = (m) => logs.push(String(m));
  fx.sandbox.endOfDayChecks_(new Date());
  assert.match(logs.filter((l) => /End-of-day/.test(l)).join(''), /5 run\.$/);
});

test('one unreadable part says so and the rest still go; the trigger installs once', () => {
  const fx = setup();
  fx.sandbox.overnightHealth_ = () => { throw new Error('tab missing'); };
  const lines = fx.x.afternoonNotice_(new fx.sandbox.Date(2026, 11, 7, 15, 45));
  assert.equal(lines[3], 'System: unavailable (tab missing).');
  assert.equal(lines[0], 'Flow 2 today: no checks.');
  assert.equal(fx.x.installAfternoonNoticeTrigger(), true);
  assert.equal(fx.x.installAfternoonNoticeTrigger(), false);
});
