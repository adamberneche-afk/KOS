'use strict';
// The Teacher Dashboard's "done for you" line (82_DoneForYou.js, the
// audit's 13A): the feedback, warm-ups and turn-in answers the checkers
// applied without the teacher, from FlowMeasures, in the latest week with
// any, and the usual wait for feedback. Teacher only, counts only.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const CC = path.join(__dirname, '..', '..', 'cas-ccps', 'scripts');
const load = () => loadGasFiles([path.join(CC, '00_SharedConfig.js'), path.join(CC, '82_DoneForYou.js')], ['doneForYou_']).exported;
const H = ['WeekOf', 'Flow', 'Kind', 'Sent', 'Runs', 'Retries', 'Returned', 'Applied', 'SetAside', 'NeverReturned',
  'Waiting', 'FailureRate', 'WaitMedianMin'];
const row = (week, flow, applied, median) => [week, flow, 'reliability', applied, '', '', applied, applied, 0, 0, 0, 0, median === undefined ? '' : median];
const NOW = new Date(2026, 10, 28, 12); // Saturday, Nov 28: this week began Mon Nov 23

test('this week, when there was work: feedback with its usual wait, warm-ups, turn-in answers', () => {
  const { doneForYou_ } = load();
  const out = doneForYou_([H,
    row('2026-11-16', 'Flow 2 evaluation', 30, 9),
    row('2026-11-23', 'Flow 2 evaluation', 42, 6.4),
    row('2026-11-23', 'Flow 3 warm-up', 120),
    row('2026-11-23', 'Flow 6 turn-in check', 15),
    row('2026-11-23', 'Flow 1 rubric extraction', 9),
  ], NOW);
  assert.deepEqual({ ...out }, { success: true, week: 'this', feedback: 42, warmups: 120, turnIns: 15, medianMin: 6 });
});

test('last week, when this one has nothing yet; an older week by its date; nothing at all is no line', () => {
  const { doneForYou_ } = load();
  assert.equal(doneForYou_([H, row('2026-11-16', 'Flow 2 evaluation', 30, 9), row('2026-11-23', 'Flow 2 evaluation', 0)], NOW).week, 'last');
  const old = doneForYou_([H, row('2026-11-02', 'Flow 3 warm-up', 50)], NOW);
  assert.deepEqual([old.week, old.warmups, old.medianMin], ['2026-11-02', 50, null]);
  assert.equal(doneForYou_([H], NOW).week, '');
  assert.equal(doneForYou_([H, row('2026-11-30', 'Flow 2 evaluation', 5)], NOW).week, '', 'a week after this one is ignored');
});

test('the server answers only the teacher; the line names no flow and no student', () => {
  const server = fs.readFileSync(path.join(CC, '82_DoneForYou.js'), 'utf8');
  assert.match(server, /if \(!_isAuthorizedTeacher_\(cfg\)\) return \{ success: false, error: "Not authorized\." \};/);
  const line = fs.readFileSync(path.join(CC, '82_DoneForYouLine.html'), 'utf8');
  assert.doesNotMatch(line.slice(line.indexOf('-->') + 3), /Flow \d|email|\.name\b/, 'after the header comment');
  assert.match(line, /"✓ Done for you " \+ when \+ ": "/);
  assert.match(fs.readFileSync(path.join(CC, '07_TeacherDashboardPage.html'), 'utf8'), /<\?!= doneForYouLine \?>/);
});
