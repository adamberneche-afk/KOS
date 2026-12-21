'use strict';
// tools/operator-queue/build.js: the operator's queue as data (QoL Q1).
// A bad row fails with its id named; the handoff's block is written from
// the JSON and is the same whenever it is built; the real queue is valid
// and the newest handoff carries it.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const q = require('../../tools/operator-queue/build.js');

function row(over) {
  return Object.assign({
    id: 'a-step', title: 'A step', project: 'Central Ledger', file: '35_FlowPreflightAndCanary',
    function: 'showSetupStatus', due: '2026-12-15', after: null, kind: 'run', note: null, done: null,
  }, over);
}
const errorsFor = (rows) => q.validate({ rows });

test('the real queue is valid and the newest handoff carries it', () => {
  assert.deepEqual(q.validate(q.readQueue()), []);
  const text = fs.readFileSync(q.newestHandoff(), 'utf8');
  assert.equal(q.withBlock(text, q.render(q.readQueue())), text, 'run node tools/operator-queue/build.js');
  assert.equal(q.withBlock(text, q.renderDecisions(q.readQueue()), q.DEC_BEGIN, q.DEC_END), text, 'the decisions list too');
});

test('a good row passes', () => {
  assert.deepEqual(errorsFor([row()]), []);
});

test('a record row runs a recorded function; an open paste row for one is a record row', () => {
  const recorded = { file: '87_ConfigTabReport', function: 'checkConfigTab' };
  assert.deepEqual(errorsFor([row({ ...recorded, kind: 'record' })]), []);
  assert.match(errorsFor([row({ kind: 'record' })]).join('\n'), /kind record, but showSetupStatus\(\) does not reach the run results Doc/);
  assert.match(errorsFor([row({ kind: 'record', file: null, function: null })]).join('\n'), /kind record needs a function/);
  assert.match(errorsFor([row({ ...recorded, kind: 'paste' })]).join('\n'), /checkConfigTab\(\) reaches the run results Doc: make the row record/);
  assert.deepEqual(errorsFor([row({ ...recorded, kind: 'paste', done: '2026-12-10' })]), [], 'a done paste row stays as it was');
  assert.match(q.render({ rows: [row({ ...recorded, kind: 'record' })] }), /\(the output goes to the run results Doc\)/);
});

test('each defect fails with the row named', () => {
  const cases = [
    [row({ due: '2026-02-30' }), /a-step: due is not a yyyy-MM-dd date/],
    [row({ due: '12-15' }), /a-step: due is not/],
    [row({ done: 'yes' }), /a-step: done is not/],
    [row({ kind: 'chore' }), /a-step: kind must be one of/],
    [row({ project: 'Somewhere' }), /a-step: project must be one of/],
    [row({ function: 'noSuchFunctionAnywhere' }), /a-step: function noSuchFunctionAnywhere\(\) is not defined in 35_FlowPreflightAndCanary/],
    [row({ function: 'reportLifespan' }), /is not defined in 35_FlowPreflightAndCanary/], // defined, but in another project
    [row({ file: '99_Nothing' }), /a-step: file "99_Nothing" is not deployed in Central Ledger/],
    [row({ project: 'Drive', file: null }), /function "showSetupStatus" given for a project with no code/],
    [row({ after: 'missing-row' }), /a-step: after names no row: missing-row/],
    [row({ id: 'Bad Id' }), /id must be lower-case/],
    [row({ extra: 1 }), /unknown field "extra"/],
  ];
  for (const [r, re] of cases) {
    const errs = errorsFor([r]);
    assert.ok(errs.some((e) => re.test(e)), re + ' in ' + JSON.stringify(errs));
  }
  const missing = row();
  delete missing.due;
  assert.ok(errorsFor([missing]).some((e) => /a-step: missing field "due"/.test(e)));
  assert.ok(errorsFor([row(), row()]).some((e) => /a-step: id used twice/.test(e)));
});

test('a function with a trailing underscore is refused: the editor cannot run it', () => {
  const errs = errorsFor([row({ project: 'kos-personal', file: '38_OperatorQueue', function: 'operatorQueueLine_' })]);
  assert.ok(errs.some((e) => /ends in _/.test(e)), JSON.stringify(errs));
});

test('the block sorts open rows by due date, undated last, and lists done rows apart', () => {
  const block = q.render({ rows: [
    row({ id: 'undated', title: 'Undated', due: null }),
    row({ id: 'later', title: 'Later', due: '2026-12-21' }),
    row({ id: 'sooner', title: 'Sooner', due: '2026-12-14', after: 'later' }),
    row({ id: 'finished', title: 'Finished', done: '2026-12-13' }),
  ] });
  const order = ['Sooner', 'Later', 'Undated'].map((t) => block.indexOf('**' + t + '**'));
  assert.ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2], block);
  assert.match(block, /^Open: 3 \(2 dated, 1 undated\)\. Done: 1\./m);
  assert.match(block, /\| Mon 12-14 \| \*\*Sooner\*\*/);
  assert.match(block, /- 2026-12-13: Finished `finished`/);
  assert.doesNotMatch(block, /\*\*Finished\*\*/);
  assert.ok(block.startsWith(q.BEGIN) && block.endsWith(q.END));
  // The same input gives the same block: no date relative to today.
  assert.equal(q.render({ rows: [row()] }), q.render({ rows: [row()] }));
});

test('withBlock needs exactly one BEGIN/END pair', () => {
  assert.throws(() => q.withBlock('no markers', 'x'), /exactly one pair of these lines:\n<!-- operator-queue BEGIN/);
  const two = [q.BEGIN, q.END, q.BEGIN, q.END].join('\n');
  assert.throws(() => q.withBlock(two, 'x'), /exactly one/);
  assert.equal(q.withBlock('a\n' + q.BEGIN + '\nold\n' + q.END + '\nb', 'NEW'), 'a\nNEWb'.replace('NEWb', 'NEW\nb'));
});

test('newestHandoff picks the latest dated name', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oq-'));
  fs.mkdirSync(path.join(dir, 'meta'));
  ['HANDOFF_2026-11-22.md', 'HANDOFF_2026-12-12.md', 'HANDOFF_NOTES.md'].forEach((n) => fs.writeFileSync(path.join(dir, 'meta', n), ''));
  assert.equal(path.basename(q.newestHandoff(dir)), 'HANDOFF_2026-12-12.md');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a backslash or a pipe in a note stays inside its table cell', () => {
  const block = q.render({ rows: [row({ note: 'a\\|b | c' })] });
  assert.ok(block.includes('a\\\\\\|b \\| c'), block);
});

test('the primer\'s data file (38b) is generated from the queue and current', () => {
  const data = q.renderData(q.readQueue());
  assert.equal(fs.readFileSync(q.DATA_FILE, 'utf8'), data, 'run node tools/operator-queue/build.js');
  assert.match(data, /^\/\/ GENERATED by tools\/operator-queue\/build\.js/m);
  assert.doesNotMatch(data, /"note"|"project"/, 'only the fields the primer reads');
  assert.equal(q.renderData({ rows: [row()] }), q.renderData({ rows: [row()] }));
});

test('decide rows are the handoff\'s decisions list; one on hold goes on its On hold line, not in the table or the primer', () => {
  const rows = [
    row({ id: 'step', title: 'A step' }),
    row({ id: 'ask', title: 'Decide a thing', kind: 'decide', project: 'Repo', file: null, function: null, due: null, note: 'Why it matters.' }),
    row({ id: 'later', title: 'A paused thing', kind: 'decide', project: 'Repo', file: null, function: null, due: null, hold: true }),
    row({ id: 'gone', title: 'Decided already', kind: 'decide', project: 'Repo', file: null, function: null, due: null, done: '2026-12-10' }),
  ];
  assert.deepEqual(errorsFor(rows), []);
  const list = q.renderDecisions({ rows });
  assert.match(list, /^- \*\*Decide a thing\*\* Why it matters\. `ask`$/m);
  assert.match(list, /^- On hold \(no date; not a question for the week\): A paused thing `later`\.$/m);
  assert.doesNotMatch(list, /A step|Decided already/);
  const table = q.render({ rows });
  assert.doesNotMatch(table, /A paused thing/);
  assert.match(table, /On hold: 1 \(under Decisions waiting\)/);
  assert.doesNotMatch(q.renderData({ rows }), /later/, 'the primer leaves a row on hold out');
  assert.match(q.renderDecisions({ rows: [rows[0]] }), /^- None\.$/m);
});

test('hold is only true, only on a decide row, and never with a due date', () => {
  assert.match(errorsFor([row({ hold: true })]).join('\n'), /hold is only "true", on a decide row/);
  assert.match(errorsFor([row({ kind: 'decide', hold: 'yes' })]).join('\n'), /hold is only "true"/);
  assert.match(errorsFor([row({ kind: 'decide', hold: true, function: null, file: null })]).join('\n'), /a row on hold has no due date/);
});
