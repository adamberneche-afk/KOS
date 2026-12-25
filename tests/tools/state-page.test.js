'use strict';
// tools/state-page/build.js writes meta/STATE.md from the repo's files. These
// checks: the committed page is current and short, with every section; a
// changed queue row or register state changes the page (so --check fails
// until it is rebuilt); a missing source says "source not found"; and the
// page holds no email address and no date-dependent wording.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { build, registerRows, pilotDocuments, waitingOnOperator, nearLimits, OUT } = require('../../tools/state-page/build.js');

const ROOT = path.resolve(__dirname, '..', '..');
const BUILD = path.join(ROOT, 'tools', 'state-page', 'build.js');
const SECTIONS = ['## Where to start', '## Waiting on the operator', '## The pilot\'s documents', '## Near their limits'];

test('the committed page is current, under 120 lines, with every section and no source missing', () => {
  const r = spawnSync(process.execPath, [BUILD, '--check'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const page = fs.readFileSync(path.join(ROOT, OUT), 'utf8');
  assert.ok(page.split('\n').length < 120);
  for (const s of SECTIONS) assert.ok(page.includes(s + '\n'), s);
  assert.doesNotMatch(page, /source not found/);
  assert.doesNotMatch(page, /@|overdue:|due today|this week/i, 'no address and nothing that depends on the date');
});

// A fixture repo: meta/ with a handoff, a plan, the queue and the register.
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'state-page-'));
  const meta = path.join(root, 'meta');
  fs.mkdirSync(meta);
  fs.mkdirSync(path.join(root, 'tools/gas-lint'), { recursive: true });
  fs.writeFileSync(path.join(meta, 'HANDOFF_2026-12-01.md'), '# old');
  fs.writeFileSync(path.join(meta, 'HANDOFF_2026-12-12.md'), '# new');
  fs.writeFileSync(path.join(meta, 'PLAN_2026-11.md'), '# plan');
  fs.writeFileSync(path.join(meta, 'OPERATOR_QUEUE.json'), JSON.stringify({ rows: [
    { id: 'a', title: 'Run a thing', kind: 'run', after: 'push', done: null },
    { id: 'b', title: 'Decide a thing', kind: 'decide', after: null, done: null },
    { id: 'c', title: 'Done thing', kind: 'run', after: null, done: '2026-12-10' },
    { id: 'd', title: 'Paused thing', kind: 'decide', after: null, done: null, hold: true },
  ] }));
  fs.writeFileSync(path.join(meta, 'PILOT_DOCUMENT_REGISTER.md'), [
    '# Register', '', '| # | Document | State | Lives in |', '|---|---|---|---|',
    '| A1 | **One** | In repo | x |', '| A2 | **Two** | Draft in the repo | x |', '| A3 | **Three** | To write | x |', '',
  ].join('\n'));
  fs.writeFileSync(path.join(root, 'tools/gas-lint/size-budgets.json'), JSON.stringify({
    budgets: { file: 100, literal: 10, readme: 20 }, over: { 'big.js': { lines: 120 } } }));
  return root;
}
const FILES = [{ path: 'a.js', text: 'x\n'.repeat(96) }, { path: 'b.js', text: 'x\n'.repeat(10) }];

test('a fixture page names the newest handoff, counts the queue and the register, and names what is near a budget', () => {
  const root = fixture();
  const page = build({ root, files: FILES });
  assert.match(page, /The newest handoff: \[`HANDOFF_2026-12-12\.md`\]/);
  assert.match(page, /2 open steps \(run 1, record 0, paste 0, manual 0, decide 1\): 1 wait on a push, 0 on another step, 1 on nothing/);
  assert.match(page, /  - Decide a thing \(`b`\)/);
  assert.doesNotMatch(page, /Done thing/);
  assert.match(page, /- On hold, with no date: Paused thing \(`d`\)\./);
  assert.match(page, /  - in the repo, 1: A1\n  - draft, 1: A2\n  - to write, 1: A3\n/);
  assert.match(page, /1 files, 0 string literals, 0 READMEs/);
  assert.match(page, /not yet held: `a\.js`\./);
  fs.rmSync(root, { recursive: true, force: true });
});

test('a step waits on a push through the steps before it, and on nothing once they are done', () => {
  const row = (id, after, done) => ({ id, title: id, kind: 'run', after: after || null, done: done || null });
  const line = (rows) => waitingOnOperator({ rows })[0].match(/: (\d+ wait on a push, \d+ on another step, \d+ on nothing)/)[1];
  assert.equal(line([row('push-851-887'), row('a', 'push-851-887'), row('b', 'a')]),
    '2 wait on a push, 0 on another step, 1 on nothing');
  assert.equal(line([row('push-1-2', null, '2026-12-21'), row('a', 'push-1-2'), row('b', 'a')]),
    '0 wait on a push, 1 on another step, 1 on nothing', 'the push is done');
  assert.equal(line([row('push-sentinel-email-only'), row('a', 'push-sentinel-email-only')]),
    '0 wait on a push, 1 on another step, 1 on nothing', 'named for a push, not one');
  assert.equal(line([row('a', 'b'), row('b', 'a')]), '0 wait on a push, 2 on another step, 0 on nothing', 'a loop ends');
});

test('a changed queue row or register state changes the page', () => {
  const root = fixture();
  const before = build({ root, files: FILES });
  const qp = path.join(root, 'meta/OPERATOR_QUEUE.json');
  const q = JSON.parse(fs.readFileSync(qp, 'utf8'));
  q.rows[0].done = '2026-12-13';
  fs.writeFileSync(qp, JSON.stringify(q));
  const afterQueue = build({ root, files: FILES });
  assert.notEqual(afterQueue, before);
  const rp = path.join(root, 'meta/PILOT_DOCUMENT_REGISTER.md');
  fs.writeFileSync(rp, fs.readFileSync(rp, 'utf8').replace('| To write |', '| Division |'));
  const afterRegister = build({ root, files: FILES });
  assert.notEqual(afterRegister, afterQueue);
  assert.match(afterRegister, /the division's, 1: A3/);
  fs.rmSync(root, { recursive: true, force: true });
});

test('a missing source or a renamed column says "source not found", never an empty section', () => {
  assert.match(waitingOnOperator(null).join('\n'), /source not found: meta\/OPERATOR_QUEUE\.json/);
  assert.match(pilotDocuments(null).join('\n'), /source not found: meta\/PILOT_DOCUMENT_REGISTER\.md/);
  assert.match(pilotDocuments('| # | Document | Status |\n|---|---|---|\n| A1 | x | In repo |\n').join('\n'),
    /source not found: a table with "#" and "State" columns/);
  assert.match(nearLimits([], null).join('\n'), /source not found: tools\/gas-lint\/size-budgets\.json/);
  const root = fixture();
  fs.rmSync(path.join(root, 'meta/HANDOFF_2026-12-01.md'));
  fs.rmSync(path.join(root, 'meta/HANDOFF_2026-12-12.md'));
  assert.match(build({ root, files: FILES }), /source not found: meta\/HANDOFF_<date>\.md/);
  fs.rmSync(root, { recursive: true, force: true });
});

test('a state outside the register\'s status words is named, not counted as done', () => {
  const rows = registerRows('| # | Document | State |\n|---|---|---|\n| A8 | x | Written: the runbook |\n| C3 | y | In the data map; unconfirmed |\n');
  assert.deepEqual(rows.map((r) => r.id), ['A8', 'C3']);
  assert.match(pilotDocuments('| # | Document | State |\n|---|---|---|\n| A8 | x | Written: the runbook |\n').join('\n'),
    /a state not among the register's status words, 1: A8/);
});
