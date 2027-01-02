'use strict';
// 6.1's weekly counts (91f_TalkMeasures.js): requests by the week asked,
// talks and outcomes by the week talked, days from asking to talking, the
// share of Revise results that led to a request, and the report line. Counts
// only: no student, file or request ID reaches a row or the line.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT = require('../../tools/gas-lint/project-map.json')['cas-ccps:central-ledger'];
const FILES = PROJECT.files.map((f) => path.join(ROOT, f));

function setup() {
  const env = loadGasFiles(FILES, ['talkMeasures_', 'TKM_HEADERS', 'TALK_HEADERS']);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  const tab = ss.insertSheet('TalkRequests');
  tab.appendRow(env.exported.TALK_HEADERS);
  const row = (id, asked, cfg, reason, status, talked, outcome, concern) =>
    tab.appendRow([id, asked, '2627_MP2', 'student' + id + '@example.org', cfg, 'FILE-' + id, 2, reason, status,
      talked, outcome, concern ? 'YES' : '', 'teacher@example.com']);
  row('T1', '2026-12-14T10:00:00', 'CFG-1', 'UNCLEAR', 'TALKED', '2026-12-16T10:00:00', 'STANDS');
  row('T2', '2026-12-15T00:00:00', 'CFG-1', 'WRONG', 'TALKED', '2026-12-15T12:00:00', 'WRONG', true);
  row('T3', '2026-12-15T09:00:00', 'CFG-2', 'OTHER', 'OPEN', '', '');
  row('T4', '2026-12-08T09:00:00', 'CFG-1', 'WRONG', 'TALKED', '2026-12-14T09:00:00', 'RETEACH');
  return Object.assign(env, { ss });
}

test('requests count by the week asked, talks and outcomes by the week talked, with the Revise share', () => {
  const env = setup();
  const H = env.exported.TKM_HEADERS;
  const out = env.exported.talkMeasures_(env.ss, { 'CFG-1': '8175', 'CFG-2': '8177' },
    new Date('2026-12-16T12:00:00'), new Date('2026-10-26T00:00:00'),
    (week, course) => (week === '2026-12-14' && course === '8175' ? 4 : 0));
  const rows = out.rows.map((r) => Object.fromEntries(H.slice(0, -1).map((h, i) => [h, r[i]])));
  assert.deepEqual(rows, [
    { WeekOf: '2026-12-14', Course: '8175', Requested: 2, StillOpen: 0, Revises: 4, RequestsPerRevise: 0.5, Talked: 3,
      MedianDaysToTalk: 2, Unclear: 1, Wrong: 1, OtherReason: 0, Stands: 1, FeedbackWrong: 1, Reteach: 1, Concern: 1 },
    { WeekOf: '2026-12-14', Course: '8177', Requested: 1, StillOpen: 1, Revises: 0, RequestsPerRevise: '', Talked: 0,
      MedianDaysToTalk: '', Unclear: 0, Wrong: 0, OtherReason: 1, Stands: 0, FeedbackWrong: 0, Reteach: 0, Concern: 0 },
    { WeekOf: '2026-12-07', Course: '8175', Requested: 1, StillOpen: 0, Revises: 0, RequestsPerRevise: '', Talked: 0,
      MedianDaysToTalk: '', Unclear: 0, Wrong: 1, OtherReason: 0, Stands: 0, FeedbackWrong: 0, Reteach: 0, Concern: 0 },
  ]);
  assert.equal(out.line, 'Talks about feedback, week of 2026-12-14: 3 asked, 3 talked (median 2 days after asking); ' +
    '1 found the feedback wrong. The TalkMeasures tab has the weeks by course.');
  assert.doesNotMatch(JSON.stringify(out), /student|FILE-|CFG-|T[1-4]\b|example/, 'counts only');
});

test('every reason and outcome the tab can hold has a column', () => {
  const { exported: x } = loadGasFiles(FILES, ['TALK_REASONS', 'TALK_OUTCOMES', 'TKM_REASON_COL', 'TKM_OUTCOME_COL']);
  assert.deepEqual(Object.keys(x.TKM_REASON_COL), Object.keys(x.TALK_REASONS));
  assert.deepEqual(Object.keys(x.TKM_OUTCOME_COL), Object.keys(x.TALK_OUTCOMES));
});

test('a week with no talks says so', () => {
  const env = loadGasFiles(FILES, ['talkMeasures_']);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  const out = env.exported.talkMeasures_(ss, {}, new Date('2026-12-16T12:00:00'), new Date('2026-10-26T00:00:00'));
  assert.deepEqual(out.rows, []);
  assert.equal(out.line, 'Talks about feedback, week of 2026-12-14: none yet this week.');
});

test('the weekly report runs it beside Flow 2 and rewrites the tab', () => {
  const src = require('fs').readFileSync(path.join(ROOT, 'cas-ccps/scripts/69_EvaluationHealth.js'), 'utf8');
  assert.match(src, /talkMeasures_\(ss, courseOf, now, firstWeek,/);
  assert.match(src, /if \(o\.write\) _tmWriteTab_\(ss, talks\.rows\);/);
});
