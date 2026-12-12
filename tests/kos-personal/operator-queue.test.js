'use strict';
// kos-personal/38_OperatorQueue.gs: the primer's queue line, read each
// morning from meta/OPERATOR_QUEUE.json on main. With a fixed clock a row due
// yesterday is overdue and one due tomorrow is not; a done row is not open;
// a failed fetch or a bad file is said plainly, never thrown.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const KP = path.join(__dirname, '..', '..', 'kos-personal');
const FILES = ['1_Config_And_Deploy.gs', '5_Error_And_Utilities.gs', '38_OperatorQueue.gs'].map((f) => path.join(KP, f));

// Noon on Tuesday 2026-12-15 (UTC in the sandbox): far from midnight either way.
const NOW = new Date('2026-12-15T12:00:00Z');

// A fake UrlFetchApp serving one answer; it records each URL asked for.
function setup(answer) {
  const fetched = [];
  const urlFetch = {
    fetch(url, opts) {
      fetched.push({ url, opts });
      if (answer instanceof Error) throw answer;
      const a = typeof answer === 'string' ? { code: 200, body: answer } : answer;
      return { getResponseCode: () => a.code, getContentText: () => a.body };
    },
  };
  const env = loadGasFiles(FILES, ['operatorQueueLine_', 'operatorQueueGroups_', 'OQ_SOURCE_URL'], { UrlFetchApp: urlFetch });
  return { x: env.exported, fetched };
}

const r = (id, due, extra) => Object.assign({ id, title: 'Step ' + id, function: null, due, done: null }, extra);
const queue = (rows) => JSON.stringify({ rows });

test('it reads the queue from main on GitHub, with HTTP errors muted', () => {
  const t = setup(queue([]));
  t.x.operatorQueueLine_(NOW);
  assert.equal(t.fetched.length, 1);
  assert.equal(t.fetched[0].url, 'https://raw.githubusercontent.com/adamberneche-afk/KOS/main/meta/OPERATOR_QUEUE.json');
  assert.equal(t.fetched[0].opts.muteHttpExceptions, true);
});

test('overdue, today, this week and undated are counted against the date', () => {
  const t = setup(queue([]));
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
  const t = setup(queue([
    r('push', '2026-12-14', { title: 'Push' }),
    r('status', '2026-12-15', { title: 'Setup status', function: 'showSetupStatus' }),
    r('later', '2026-12-18'),
    r('someday', null),
  ]));
  const line = t.x.operatorQueueLine_(NOW);
  assert.match(line, /^Operator queue: 1 overdue, 1 due today, 1 due this week, 1 undated\./);
  assert.match(line, /Overdue: Push\./);
  assert.match(line, /Today: Setup status \(showSetupStatus\(\)\)\./);
  assert.match(line, /Tell Claude Code what is done/);
});

test('with nothing overdue or due today, the next step this week is named', () => {
  const t = setup(queue([r('b', '2026-12-18', { title: 'Second' }), r('a', '2026-12-17', { title: 'First' })]));
  const line = t.x.operatorQueueLine_(NOW);
  assert.match(line, /0 overdue, 0 due today, 2 due this week/);
  assert.match(line, /Next: First, 2026-12-17\./);
  assert.doesNotMatch(line, /Tell Claude Code/);
});

test('a long overdue list is cut at five', () => {
  const t = setup(queue(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => r(id, '2026-12-01'))));
  const line = t.x.operatorQueueLine_(NOW);
  assert.match(line, /7 overdue/);
  assert.match(line, /Step e; and 2 more\./);
});

test('a failed fetch, an HTTP error or a bad file is said plainly, never thrown', () => {
  for (const [answer, re] of [
    [new Error('Address unavailable'), /Address unavailable/],
    [{ code: 404, body: 'Not Found' }, /HTTP 404/],
    ['{ not json', /could not read/],
    [JSON.stringify({ nope: [] }), /no rows/],
  ]) {
    const line = setup(answer).x.operatorQueueLine_(NOW);
    assert.match(line, /^Operator queue: could not read meta\/OPERATOR_QUEUE\.json from the repo/);
    assert.match(line, re);
    assert.match(line, /the newest handoff has the table\.$/);
  }
});

test('the repo queue parses into the same groups the primer uses', () => {
  const t = setup(queue([]));
  const rows = require('../../meta/OPERATOR_QUEUE.json').rows;
  const g = t.x.operatorQueueGroups_(rows, NOW);
  const open = rows.filter((x) => !x.done).length;
  assert.equal(g.overdue.length + g.today.length + g.week.length + g.undated.length + g.later, open);
});
