'use strict';
// tools/operator-queue/build.js: the operator's queue as data (QoL Q1).
// A bad row fails with its id named; the operator's page shows the batch they
// are on in full and the rest folded, and moves on when its last step is
// done; page and handoff block are the same whenever they are built; the
// real queue is valid, and the page and the newest handoff carry it.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const q = require('../../tools/operator-queue/build.js');

function row(over) {
  return Object.assign({
    id: 'a-step', title: 'A step', project: 'Central Ledger', file: '35_FlowPreflightAndCanary',
    function: 'showSetupStatus', due: '2026-12-15', after: null, kind: 'run', note: null, done: null, batch: 'first',
  }, over);
}
const batches = ['first', 'second'].map((id) => ({ id, title: 'The ' + id + ' batch', when: 'on ' + id, how: 'How ' + id + ' goes.' }));
const queue = (rows) => ({ batches, rows });
const errorsFor = (rows) => q.validate(queue(rows));

test('the real queue is valid and the newest handoff carries it', () => {
  assert.deepEqual(q.validate(q.readQueue()), []);
  const text = fs.readFileSync(q.newestHandoff(), 'utf8');
  assert.equal(q.withBlock(text, q.render(q.readQueue())), text, 'run node tools/operator-queue/build.js');
  assert.equal(q.withBlock(text, q.renderDecisions(q.readQueue()), q.DEC_BEGIN, q.DEC_END), text, 'the decisions list too');
  const page = q.renderPage(q.readQueue());
  assert.equal(fs.readFileSync(q.PAGE, 'utf8'), page, 'run node tools/operator-queue/build.js');
  q.readQueue().rows.forEach((r) => assert.equal(page.includes('`' + r.id + '`'), !r.done && !r.hold, r.id + ': every open step is on the page, once a batch'));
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
  assert.match(q.renderPage(queue([row({ ...recorded, kind: 'record' })])), /Run `checkConfigTab\(\)` \(Central Ledger, `87_ConfigTabReport`\)\. Its output goes to the run results Doc: nothing to paste\./);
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
    [row({ batch: 'third' }), /a-step: batch names none of the batches: third/],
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

test('an open row needs a batch; a done one or one on hold doesn\'t; a batch needs all its words', () => {
  const none = (over) => { const r = row(over); delete r.batch; return r; };
  assert.deepEqual(errorsFor([none()]), ['a-step: an open row needs a batch']);
  assert.deepEqual(errorsFor([none({ done: '2026-12-10' })]), []);
  const held = { kind: 'decide', hold: true, due: null };
  assert.deepEqual(errorsFor([none(held)]), []);
  assert.deepEqual(errorsFor([row(held)]), ['a-step: a row on hold is in no batch']);
  assert.deepEqual(q.validate({ rows: [] }), ['the queue has no "batches" array']);
  assert.deepEqual(q.validate({ rows: [], batches: [batches[0], { ...batches[0], when: '' }] }), ['batch first: no when', 'batch first: id used twice']);
});

test('a step stands after the one it follows, in its batch and across batches', () => {
  const a = (over) => row({ id: 'a', ...over }), b = (over) => row({ id: 'b', after: 'a', ...over });
  assert.deepEqual(errorsFor([a(), b()]), []);
  assert.deepEqual(errorsFor([b(), a()]), ['b: comes before a, the step it follows']);
  assert.deepEqual(errorsFor([b({ batch: 'second' }), a()]), [], 'the batches\' order counts, not the file\'s');
  assert.deepEqual(errorsFor([a({ batch: 'second' }), b()]), ['b: comes before a, the step it follows']);
  assert.deepEqual(errorsFor([b(), a({ done: '2026-12-10' })]), [], 'done already');
});

const TWO = [
  row({ id: 'later', title: 'Later', batch: 'second', due: '2026-12-14', after: 'sooner', note: 'How to.' }),
  row({ id: 'sooner', title: 'Sooner', due: null }),
  row({ id: 'also', title: 'Also', due: '2026-12-21', kind: 'decide', file: null, function: null, project: 'Repo' }),
  row({ id: 'finished', title: 'Finished', done: '2026-12-13' }),
];

test('the page: the batch the operator is on in full, dates elsewhere, the rest folded; the next batch when it is done', () => {
  const page = q.renderPage(queue(TWO));
  const [now, folded] = page.split('## After that');
  assert.match(now, /^## Now: The first batch \(2 steps\)\n\n\*\*When:\*\* on first\. How first goes\.\n\n1\. \*\*Sooner\*\* `sooner`<br>\n   Run `showSetupStatus\(\)`/m);
  assert.match(now, /^2\. \*\*Also\*\*, due Mon 12-21 \(a decision\) `also`<br>$/m);
  assert.match(now, /^## Dates to keep in the other batches\n\n- \*\*Mon 12-14:\*\* Later \(The second batch\)$/m);
  assert.doesNotMatch(now, /How to\./, 'the other batch\'s steps are not in view');
  assert.match(folded, /<details><summary><b>The second batch<\/b>: 1 step, on second<\/summary>\n\nHow second goes\.\n\n1\. \*\*Later\*\*, due Mon 12-14 `later`<br>\n   After "Sooner"\. Run `showSetupStatus\(\)` .* How to\.\n\n<\/details>/);
  assert.doesNotMatch(page, /Finished/);

  const done = TWO.map((r) => (r.batch === 'first' ? { ...r, done: '2026-12-13' } : r));
  const next = q.renderPage(queue(done));
  assert.match(next, /^## Now: The second batch \(1 step\)/m);
  assert.doesNotMatch(next, /<details>|Dates to keep|After "Sooner"/);
  assert.match(q.renderPage(queue(done.map((r) => ({ ...r, done: '2026-12-13' })))), /Nothing is open\./);
  const early = q.renderPage(queue(TWO.concat(row({ id: 'early', title: 'Early', batch: 'second', due: '2026-12-11' }))));
  assert.match(early, /^- \*\*Fri 12-11:\*\* Early .*\n- \*\*Mon 12-14:\*\* Later /m, 'soonest first');
  assert.equal(q.renderPage(queue(TWO)), page, 'the same input, the same page: no date relative to today');
});

test('the handoff\'s block: a line for each batch with an open step, then what is done', () => {
  const block = q.render(queue(TWO));
  assert.match(block, /^Open: 3, in 2 batches\. Done: 1\./m);
  assert.match(block, /^\| The first batch \| on first \| 2 \| `sooner`, `also` \|\n\| The second batch \| on second \| 1 \| `later` \|$/m);
  assert.match(block, /- 2026-12-13: Finished `finished`/);
  assert.ok(block.startsWith(q.BEGIN) && block.endsWith(q.END));
  assert.equal(q.render(queue(TWO)), block);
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

test('a backslash or a pipe in a batch\'s words stays inside its table cell', () => {
  const block = q.render({ batches: [{ ...batches[0], when: 'a\\|b | c' }], rows: [row()] });
  assert.ok(block.includes('a\\\\\\|b \\| c'), block);
});

test('the primer\'s data file (38b) is generated from the queue and current', () => {
  const data = q.renderData(q.readQueue());
  assert.equal(fs.readFileSync(q.DATA_FILE, 'utf8'), data, 'run node tools/operator-queue/build.js');
  assert.match(data, /^\/\/ GENERATED by tools\/operator-queue\/build\.js/m);
  assert.doesNotMatch(data, /"note"|"project"/, 'only the fields the primer reads');
  assert.equal(q.renderData(queue([row()])), q.renderData(queue([row()])));
});

test('decide rows are the handoff\'s decisions list; one on hold goes on its On hold line, not in the table or the primer', () => {
  const rows = [
    row({ id: 'step', title: 'A step' }),
    row({ id: 'ask', title: 'Decide a thing', kind: 'decide', project: 'Repo', file: null, function: null, due: null, note: 'Why it matters.' }),
    row({ id: 'later', title: 'A paused thing', kind: 'decide', project: 'Repo', file: null, function: null, due: null, hold: true }),
    row({ id: 'gone', title: 'Decided already', kind: 'decide', project: 'Repo', file: null, function: null, due: null, done: '2026-12-10' }),
  ];
  delete rows[2].batch;
  assert.deepEqual(errorsFor(rows), []);
  const list = q.renderDecisions({ rows });
  assert.match(list, /^- \*\*Decide a thing\*\* Why it matters\. `ask`$/m);
  assert.match(list, /^- On hold \(no date; not a question for the week\): A paused thing `later`\.$/m);
  assert.doesNotMatch(list, /A step|Decided already/);
  const table = q.render(queue(rows));
  assert.doesNotMatch(table, /A paused thing|`later`/);
  assert.match(q.renderPage(queue(rows)), /^On hold, with no date: A paused thing\.$/m);
  assert.match(table, /On hold: 1 \(under Decisions waiting\)/);
  assert.doesNotMatch(q.renderData(queue(rows)), /later/, 'the primer leaves a row on hold out');
  assert.match(q.renderDecisions({ rows: [rows[0]] }), /^- None\.$/m);
});

test('hold is only true, only on a decide row, and never with a due date', () => {
  assert.match(errorsFor([row({ hold: true })]).join('\n'), /hold is only "true", on a decide row/);
  assert.match(errorsFor([row({ kind: 'decide', hold: 'yes' })]).join('\n'), /hold is only "true"/);
  assert.match(errorsFor([row({ kind: 'decide', hold: true, function: null, file: null })]).join('\n'), /a row on hold has no due date/);
});
