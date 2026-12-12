'use strict';
// kos-personal/38_OperatorQueue.gs: the primer's queue line, read from
// OPERATOR_QUEUE.json in Drive. With a fixed clock a row due yesterday is
// overdue and one due tomorrow is not; a done row is not open; a missing or
// unreadable file is said plainly, never thrown.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const KP = path.join(__dirname, '..', '..', 'kos-personal');
const FILES = ['1_Config_And_Deploy.gs', '5_Error_And_Utilities.gs', '38_OperatorQueue.gs'].map((f) => path.join(KP, f));

// Noon on Tuesday 2026-12-15 in the sandbox's time zone (UTC unless the
// harness says otherwise): far from midnight either way.
const NOW = new Date('2026-12-15T12:00:00Z');

function setup() {
  const env = loadGasFiles(FILES, ['operatorQueueLine_', 'operatorQueueGroups_']);
  const plant = (content, hoursAgo) => {
    const f = env.sandbox.DriveApp.getRootFolder().createFile('OPERATOR_QUEUE.json', content, 'application/json');
    env.sandbox.DriveApp._registerFile(f); // createFile on a folder doesn't index by name
    f.lastUpdated = new Date(NOW.getTime() - (hoursAgo || 1) * 3600000);
    return f;
  };
  return { x: env.exported, plant };
}

const r = (id, due, extra) => Object.assign({ id, title: 'Step ' + id, function: null, due, done: null }, extra);

test('overdue, today, this week and undated are counted against the date', () => {
  const t = setup();
  const g = t.x.operatorQueueGroups_([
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
  const t = setup();
  t.plant(JSON.stringify({ rows: [
    r('push', '2026-12-14', { title: 'Push' }),
    r('status', '2026-12-15', { title: 'Setup status', function: 'showSetupStatus' }),
    r('later', '2026-12-18'),
    r('someday', null),
  ] }));
  const line = t.x.operatorQueueLine_(NOW);
  assert.match(line, /^Operator queue \(file updated 2026-12-15\): 1 overdue, 1 due today, 1 due this week, 1 undated\./);
  assert.match(line, /Overdue: Push\./);
  assert.match(line, /Today: Setup status \(showSetupStatus\(\)\)\./);
  assert.match(line, /Tell Claude Code what is done/);
});

test('with nothing overdue or due today, the next step this week is named', () => {
  const t = setup();
  t.plant(JSON.stringify({ rows: [r('b', '2026-12-18', { title: 'Second' }), r('a', '2026-12-17', { title: 'First' })] }));
  const line = t.x.operatorQueueLine_(NOW);
  assert.match(line, /0 overdue, 0 due today, 2 due this week/);
  assert.match(line, /Next: First, 2026-12-17\./);
  assert.doesNotMatch(line, /Tell Claude Code/);
});

test('the newest copy is read, and a long overdue list is cut at five', () => {
  const t = setup();
  t.plant(JSON.stringify({ rows: [r('old', '2026-12-01')] }), 48);
  t.plant(JSON.stringify({ rows: ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => r(id, '2026-12-01')) }), 2);
  const line = t.x.operatorQueueLine_(NOW);
  assert.match(line, /7 overdue/);
  assert.match(line, /Step e; and 2 more\./);
  assert.doesNotMatch(line, /Step old/);
});

test('no file, or an unreadable one, is said plainly', () => {
  const t = setup();
  assert.match(t.x.operatorQueueLine_(NOW), /^Operator queue: no OPERATOR_QUEUE\.json in Drive yet/);
  t.plant('{ not json');
  assert.match(t.x.operatorQueueLine_(NOW), /^Operator queue: OPERATOR_QUEUE\.json could not be read/);
});

test('the repo queue parses into the same groups the primer uses', () => {
  const t = setup();
  const rows = require('../../meta/OPERATOR_QUEUE.json').rows;
  const g = t.x.operatorQueueGroups_(rows, NOW);
  const open = rows.filter((x) => !x.done).length;
  assert.equal(g.overdue.length + g.today.length + g.week.length + g.undated.length + g.later, open);
});
