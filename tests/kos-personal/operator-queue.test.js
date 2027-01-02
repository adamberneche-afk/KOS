'use strict';
// kos-personal/38_OperatorQueue.gs: the primer's queue line, from the rows
// tools/operator-queue/build.js generates into 38b (Apps Script can't read
// the repo, so the queue travels as code with the push). With a fixed clock
// a row due yesterday is overdue and one due tomorrow is not; a done row is
// not open. 38b being current is the builder's test.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const KP = path.join(__dirname, '..', '..', 'kos-personal');
const FILES = ['1_Config_And_Deploy.gs', '5_Error_And_Utilities.gs', '38_OperatorQueue.gs', '38b_OperatorQueueData.gs'].map((f) => path.join(KP, f));
const EXPOSE = ['operatorQueueLine_', 'operatorQueueGroups_', 'OPERATOR_QUEUE_ROWS', 'OPERATOR_QUEUE_BATCHES'];

// Noon on Tuesday 2026-12-15 (UTC in the sandbox): far from midnight either way.
const NOW = new Date('2026-12-15T12:00:00Z');

// Loads 38 with the real 38b; a test's own rows go to operatorQueueLine_.
function setup(rows) {
  const x = loadGasFiles(FILES, EXPOSE).exported;
  return { operatorQueueGroups_: x.operatorQueueGroups_, operatorQueueLine_: (now, batches) => x.operatorQueueLine_(now, rows, batches || []) };
}

const r = (id, due, extra) => Object.assign({ id, title: 'Step ' + id, function: null, due, done: null }, extra);

test('overdue, today, this week and undated are counted against the date', () => {
  const g = setup([]).operatorQueueGroups_([
    r('yesterday', '2026-12-14'),
    r('today', '2026-12-15'),
    r('tomorrow', '2026-12-16'),
    r('in-six-days', '2026-12-21'),
    r('in-seven-days', '2026-12-22'),
    r('undated', null),
    r('finished', '2026-12-10', { done: '2026-12-14' }),
  ], NOW);
  assert.deepEqual(g.overdue.map((x) => x.id), ['yesterday']);
  assert.deepEqual(g.today.map((x) => x.id), ['today']);
  assert.deepEqual(g.week.map((x) => x.id), ['tomorrow', 'in-six-days']);
  assert.deepEqual(g.undated.map((x) => x.id), ['undated']);
  assert.equal(g.later, 1);
  assert.equal(g.done, 1);
});

test('the line names what is overdue and due today, with the function to run', () => {
  const line = setup([
    r('push', '2026-12-14', { title: 'Push' }),
    r('status', '2026-12-15', { title: 'Setup status', function: 'showSetupStatus' }),
    r('later', '2026-12-18'),
    r('someday', null),
    r('next-month', '2027-01-15'),
  ]).operatorQueueLine_(NOW);
  assert.match(line, /^Operator queue \(as of the last kos-personal push\): 1 overdue, 1 due today, 1 due this week, 5 open in all\./);
  assert.match(line, /Overdue: Push\./);
  assert.match(line, /Today: Setup status \(showSetupStatus\(\)\)\./);
  assert.match(line, /Tell Claude Code what is done/);
});

test('with nothing overdue or due today, the next step this week is named', () => {
  const line = setup([r('b', '2026-12-18', { title: 'Second' }), r('a', '2026-12-17', { title: 'First' })]).operatorQueueLine_(NOW);
  assert.match(line, /0 overdue, 0 due today, 2 due this week/);
  assert.match(line, /Next: First, 2026-12-17\./);
  assert.doesNotMatch(line, /Tell Claude Code/);
});

test('the batch the operator is on is named with its steps; the others are not', () => {
  const batches = [{ id: 'one', title: 'Batch one', when: 'today' }, { id: 'two', title: 'Batch two', when: 'after school' }];
  const rows = [r('x', null, { batch: 'two' }), r('y', null, { batch: 'two', function: 'fn' }), r('z', null, { batch: 'one' })];
  const line = (over) => setup(rows.map((x) => Object.assign({}, x, over && over[x.id]))).operatorQueueLine_(NOW, batches);
  assert.match(line(), /3 open in all\. You are on "Batch one" \(today\), 1 step: Step z\.$/);
  assert.doesNotMatch(line(), /Batch two|Step x/);
  assert.match(line({ z: { done: '2026-12-14' } }), /You are on "Batch two" \(after school\), 2 steps: Step x; Step y \(fn\(\)\)\.$/);
  const none = line({ x: { done: '2026-12-14' }, y: { done: '2026-12-14' }, z: { done: '2026-12-14' } });
  assert.match(none, /0 open in all\.$/);
});

test('a long overdue list is cut at five', () => {
  const line = setup(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => r(id, '2026-12-01'))).operatorQueueLine_(NOW);
  assert.match(line, /7 overdue/);
  assert.match(line, /Step e; and 2 more\./);
});

test('the real generated rows load and count every open step', () => {
  const x = loadGasFiles(FILES, EXPOSE).exported;
  const rows = x.OPERATOR_QUEUE_ROWS;
  // A decision on hold (no date) is left out of the primer's rows.
  const repo = require('../../meta/OPERATOR_QUEUE.json').rows.filter((x) => !x.hold);
  assert.deepEqual(rows.map((x) => x.id), repo.map((x) => x.id));
  const g = x.operatorQueueGroups_(rows, NOW);
  const open = repo.filter((x) => !x.done).length;
  assert.equal(g.overdue.length + g.today.length + g.week.length + g.undated.length + g.later, open);
  assert.match(x.operatorQueueLine_(NOW), /^Operator queue \(as of the last kos-personal push\): \d+ overdue/);
  const ids = x.OPERATOR_QUEUE_BATCHES.map((b) => b.id);
  rows.filter((x) => !x.done).forEach((x) => assert.ok(ids.includes(x.batch), x.id));
  if (open) assert.match(x.operatorQueueLine_(NOW), /You are on "/);
});
