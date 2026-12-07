'use strict';
// tools/runbook/build.js (sprint 6.5, Resilience R1): meta/RUNBOOK.md's
// trigger table is generated from the code's ScriptApp.newTrigger calls in
// every project, and --check fails when it drifts or a handler has no note
// (a "### " heading naming it in backticks).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const rb = require('../../tools/runbook/build.js');

const ROOT = path.join(__dirname, '..', '..');
const DOC = fs.readFileSync(path.join(ROOT, 'meta', 'RUNBOOK.md'), 'utf8');

test('the committed table matches the code (--check passes) and covers every project with a trigger', () => {
  const out = execFileSync(process.execPath, [path.join(ROOT, 'tools/runbook/build.js'), '--check'], { cwd: ROOT }).toString();
  assert.match(out, /the trigger table matches the code, and every handler has a note/);
  assert.ok(rb.triggers().every((r) => rb.noted(DOC).has(r.handler)), 'every handler has a note');
  const projects = new Set(rb.triggers().map((r) => r.project));
  for (const p of ['kos-personal', 'cas-ccps:central-ledger', 'cas-ccps:family-sentinel', 'leader-hub:app']) {
    assert.ok(projects.has(p), p);
    assert.ok(DOC.includes('**' + p + '**'), p + ' has its table');
  }
});

test('a trigger missing from the table is drift: render() changes the document', () => {
  const stale = DOC.replace(/\| `runLessonRollout` \|[^\n]*\n/, '');
  assert.notEqual(stale, DOC, 'the fixture really removed a row');
  assert.notEqual(rb.render(stale), stale);
  assert.equal(rb.render(DOC), DOC);
});

test('notes: every backticked name in a ### heading counts; the rest are listed without notes', () => {
  const names = rb.noted('# x\n### `a`, `b`\ntext `c`\n### `d_` and more\n');
  assert.deepEqual([...names].sort(), ['a', 'b', 'd_']);
  const rows = [{ project: 'p', handler: 'a', schedule: 'every 1 min', installers: ['i'], files: ['f.gs'] },
    { project: 'p', handler: 'z', schedule: 'daily', installers: ['j'], files: ['g.gs'] }];
  const t = rb.table(rows, names);
  assert.match(t, /\| `a` \| every 1 min \| `i\(\)` \(f\.gs\) \| yes \|/);
  assert.match(t, /\| `z` \| daily \| `j\(\)` \(g\.gs\) \| — \|/);
});

test('the runbook names no ID, address or secret', () => {
  assert.doesNotMatch(DOC, /@[a-z0-9.-]+\.(net|com|org)|docs\.google\.com|script\.google\.com|AKfyc|ntfy\.sh\/kos-/i);
  assert.throws(() => rb.render('no markers here'), /no trigger-table markers/);
});
