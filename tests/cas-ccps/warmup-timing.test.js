'use strict';
// The Flow 3 timing report (41f): for each warm-up sent to Studio in the last
// 14 days, when it was first sent against its 6:15 deadline, whether and
// when Studio answered, and which fallback gave the anchor. A retry's later
// send doesn't move the first send; fixture students and the canary are left
// out; the reading names the likeliest fault. Counts and minutes only.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT = require('../../tools/gas-lint/project-map.json')['cas-ccps:central-ledger'];
const FILES = PROJECT.files.map((f) => path.join(ROOT, f));

// New York times, written out so the host's zone doesn't matter.
const T = (s) => new Date(s + '-05:00');
const NOW = T('2026-12-12T12:00:00');

function setup() {
  const env = loadGasFiles(FILES, ['warmUpTiming_', 'WFB_FLOW3_HEADERS', 'WFB_RETURN_HEADERS']);
  const x = env.exported;
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  const input = ss.insertSheet('Flow3Input');
  input.appendRow(x.WFB_FLOW3_HEADERS);
  const ret = ss.insertSheet('WarmUpFlowReturn');
  ret.appendRow(x.WFB_RETURN_HEADERS);
  const col = (h) => x.WFB_FLOW3_HEADERS.indexOf(h);
  const send = (at, id, lessonDate) => {
    const row = x.WFB_FLOW3_HEADERS.map(() => '');
    row[col('Timestamp')] = at;
    row[col('QueueID')] = id;
    row[col('Status')] = 'READY';
    row[col('LessonDate')] = lessonDate;
    input.appendRow(row);
  };
  const answer = (at, id, raw) => ret.appendRow([at, 3, id, raw, 'HARVESTED', 1, '']);
  const anchor = (at, id, why) => ret.appendRow([at, 3, id, '', 'HARVESTED', 0, 'ANCHOR_FALLBACK: ' + why]);
  return { x, ss, send, answer, anchor };
}

const MORNING = 'no warm-up from Studio by the 6:15 morning check';
const RETRIES = 'no return from Studio after 2 retries';

test('sent the day before and answered in time: on time; the reading says timing is fine', () => {
  const t = setup();
  t.send(T('2026-12-07T03:35:00'), 'WUQ-1', '2026-12-08');
  t.answer(T('2026-12-07T03:50:00'), 'WUQ-1', 'A warm-up?');
  t.send(T('2026-12-07T03:36:00'), 'WUQ-2', '2026-12-08');
  t.answer(T('2026-12-07T04:06:00'), 'WUQ-2', 'Another?');
  const r = t.x.warmUpTiming_(t.ss, NOW, 14);
  assert.equal(r.jobs, 2);
  assert.deepEqual(r.sent, { dayBefore: 2, morning: 0, late: 0 });
  assert.deepEqual(r.answered, { early: 2, late: 0 });
  assert.equal(r.waitMedianMin, 15);
  assert.match(r.lines[r.lines.length - 1], /timing is not the problem/);
});

test('built at 6:15 by the morning check: sent late, anchored at once, the reading points at the 3:30 build', () => {
  const t = setup();
  ['A', 'B', 'C'].forEach((id) => {
    t.send(T('2026-12-08T06:16:00'), 'WUQ-' + id, '2026-12-08');
    t.anchor(T('2026-12-08T06:16:00'), 'WUQ-' + id, MORNING);
    t.answer(T('2026-12-08T07:30:00'), 'WUQ-' + id, 'Late warm-up?');
  });
  const r = t.x.warmUpTiming_(t.ss, NOW, 14);
  assert.deepEqual(r.sent, { dayBefore: 0, morning: 0, late: 3 });
  assert.deepEqual(r.answered, { early: 0, late: 3 });
  assert.equal(r.anchors.morning, 3);
  assert.match(r.lines[r.lines.length - 1], /the 3:30 build \(24\) isn't making them the day before/);
});

test('sent in time but Studio never answers: the retries give the anchor; the reading points at Studio', () => {
  const t = setup();
  t.send(T('2026-12-09T03:35:00'), 'WUQ-1', '2026-12-10');
  t.send(T('2026-12-09T04:05:00'), 'WUQ-1', '2026-12-10'); // a retry: the first send stays 3:35
  t.send(T('2026-12-09T04:35:00'), 'WUQ-1', '2026-12-10');
  t.anchor(T('2026-12-09T05:05:00'), 'WUQ-1', RETRIES);
  t.send(T('2026-12-09T03:36:00'), 'WUQ-2', '2026-12-10');
  t.anchor(T('2026-12-09T05:06:00'), 'WUQ-2', RETRIES);
  const r = t.x.warmUpTiming_(t.ss, NOW, 14);
  assert.equal(r.jobs, 2);
  assert.deepEqual(r.sent, { dayBefore: 2, morning: 0, late: 0 });
  assert.equal(r.never, 2);
  assert.equal(r.anchors.retries, 2);
  assert.equal(r.anchorAfterSendMedianMin, 90);
  assert.match(r.lines[r.lines.length - 1], /Studio answered fewer than half/);
});

test('sent in time, answered after 6:15: Studio is slow', () => {
  const t = setup();
  t.send(T('2026-12-10T05:00:00'), 'WUQ-1', '2026-12-10');
  t.answer(T('2026-12-10T06:40:00'), 'WUQ-1', 'Slow?');
  const r = t.x.warmUpTiming_(t.ss, NOW, 14);
  assert.deepEqual(r.sent, { dayBefore: 0, morning: 1, late: 0 });
  assert.deepEqual(r.answered, { early: 0, late: 1 });
  assert.match(r.lines[r.lines.length - 1], /Studio is slow \(median 100 min\)/);
});

test('fixtures, the canary and old rows are left out; nothing sent is said', () => {
  const t = setup();
  t.send(T('2026-12-10T05:00:00'), 'WUQ-CANARY-1', '2026-12-10');
  t.send(T('2026-12-10T05:00:00'), 'WUQ-FIXTURE-F3', '2026-12-10');
  t.send(T('2026-11-01T05:00:00'), 'WUQ-OLD', '2026-11-02');
  const r = t.x.warmUpTiming_(t.ss, NOW, 14);
  assert.equal(r.jobs, 0);
  assert.match(r.lines[1], /^None sent/);
});

test('the lines carry counts and minutes, never a queue ID or output', () => {
  const t = setup();
  t.send(T('2026-12-07T03:35:00'), 'WUQ-SECRET', '2026-12-08');
  t.answer(T('2026-12-07T03:50:00'), 'WUQ-SECRET', 'Private warm-up text?');
  const text = t.x.warmUpTiming_(t.ss, NOW, 14).lines.join('\n');
  assert.doesNotMatch(text, /WUQ-SECRET|Private warm-up/);
});

test('Studio\'s QueueID with quotes around it still matches, as the harvest reads it', () => {
  const t = setup();
  t.send(T('2026-12-09T03:35:00'), 'WUQ-1', '2026-12-10');
  t.answer(T('2026-12-09T03:50:00'), '"WUQ-1"', 'A warm-up?');
  t.send(T('2026-12-09T03:36:00'), 'WUQ-2', '2026-12-10');
  t.answer(T('2026-12-09T04:06:00'), ' WUQ-2\u200B', 'Another?');
  const r = t.x.warmUpTiming_(t.ss, NOW, 14);
  assert.deepEqual(r.answered, { early: 2, late: 0 });
  assert.equal(r.never, 0);
});

test('Studio\'s time is read through quotes; one that can\'t be read is counted, and its shape shown without its words', () => {
  let t = setup();
  t.send(T('2026-12-09T03:35:00'), 'WUQ-1', '2026-12-10');
  t.answer('"December 9, 2026 at 3:50 AM EST"', '"WUQ-1"', 'A warm-up?');
  let r = t.x.warmUpTiming_(t.ss, NOW, 14);
  assert.deepEqual(r.answered, { early: 1, late: 0 });
  assert.equal(r.waitMedianMin, 15);
  assert.equal(r.studio.noTime, 0);

  t = setup();
  t.send(T('2026-12-09T03:35:00'), 'WUQ-1', '2026-12-10');
  t.answer('<Wed> 09 Dec 03h50', 'WUQ-1', 'A warm-up?');
  r = t.x.warmUpTiming_(t.ss, NOW, 14);
  assert.match(r.lines[r.lines.length - 2], /\. 1 row\(s\) of any flow or age left out, because their time can't be read;/);
  assert.match(r.lines[r.lines.length - 2], /written like this: \[U\+003C\]aaa\[U\+003E\] 99 aaa 99a99\.$/);
  assert.match(r.lines[r.lines.length - 1], /their time can't be read, so this can't say when it answered/);
  assert.doesNotMatch(r.lines.join('\n'), /Wed|isn't running/);
});

test('one answer for several warm-ups is counted apart, and the reading points at Flow 3\'s Full list', () => {
  const t = setup();
  t.send(T('2026-12-09T03:35:00'), 'WUQ-1', '2026-12-10');
  t.send(T('2026-12-09T03:35:00'), 'WUQ-2', '2026-12-10');
  t.send(T('2026-12-09T03:35:00'), 'WUQ-3', '2026-12-10');
  t.answer(T('2026-12-09T03:50:00'), '["WUQ-1", "WUQ-2"]', 'One for both?');
  const r = t.x.warmUpTiming_(t.ss, NOW, 14);
  assert.equal(r.listed, 2);
  assert.equal(r.never, 1);
  assert.match(r.lines[2], /2 only inside one answer for several warm-ups/);
  assert.match(r.lines[r.lines.length - 1], /Repeat for each/);
});

test('Studio\'s side is counted: its rows, empty answers, keys matching nothing, and the characters around keys by code', () => {
  const t = setup();
  t.send(T('2026-12-09T03:35:00'), 'WUQ-1', '2026-12-10');
  t.answer(T('2026-12-09T03:50:00'), '\u201CWUQ-1\u201D', 'A warm-up?');
  const r = t.x.warmUpTiming_(t.ss, NOW, 14);
  assert.deepEqual(r.answered, { early: 1, late: 0 }, 'a curly-quoted key matches, as the harvest reads it');
  const line = r.lines[r.lines.length - 2];
  assert.equal(line, "Studio's Flow 3 rows: 1; 0 with an empty answer; 0 whose key matches no warm-up sent in these days. " +
    'Characters around the keys (removed when read): U+201C ×1, U+201D ×1.');
});

test('the reading names Studio\'s fault: no Flow 3 row, empty answers, or keys matching nothing', () => {
  let t = setup();
  t.send(T('2026-12-09T03:35:00'), 'WUQ-1', '2026-12-10');
  t.anchor(T('2026-12-09T05:05:00'), 'WUQ-1', RETRIES);
  let r = t.x.warmUpTiming_(t.ss, NOW, 14);
  assert.equal(r.studio.rows, 0, "the harvest's own anchor row is not Studio's");
  assert.match(r.lines[r.lines.length - 1], /wrote no Flow 3 row in these days: Flow 3 isn't running/);

  t = setup();
  t.send(T('2026-12-09T03:35:00'), 'WUQ-1', '2026-12-10');
  t.answer(T('2026-12-09T03:50:00'), 'WUQ-1', '');
  r = t.x.warmUpTiming_(t.ss, NOW, 14);
  assert.equal(r.studio.empty, 1);
  assert.match(r.lines[r.lines.length - 1], /empty answer\. Bind the write step's RawOutput/);

  t = setup();
  t.send(T('2026-12-09T03:35:00'), 'WUQ-1', '2026-12-10');
  t.answer(T('2026-12-09T03:50:00'), 'ROW7', 'A warm-up?');
  r = t.x.warmUpTiming_(t.ss, NOW, 14);
  assert.equal(r.studio.unmatched, 1);
  assert.match(r.lines[r.lines.length - 1], /keys that match no warm-up\. Bind the write step's QueueID/);
  assert.doesNotMatch(r.lines.join('\n'), /ROW7|A warm-up/);
});
