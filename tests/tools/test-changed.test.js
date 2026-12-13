'use strict';
// tools/test-changed/run.js picks the test files a change can break, from a
// map of what each test file read in a traced run (trace.js). These checks
// cover the selection over a fixture map, the git-status parsing, the
// coverage report, and the tracer itself on a throwaway test in a temp
// folder (TC_ROOT points the tracer at it).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { parsePorcelain, select, uncovered, mergeTraces, staleTests } = require('../../tools/test-changed/run.js');

const ROOT = path.resolve(__dirname, '..', '..');
const TESTS = ['tests/cas-ccps/a.test.js', 'tests/cas-ccps/b.test.js', 'tests/tools/c.test.js'];
const MAP = {
  tests: {
    'tests/cas-ccps/a.test.js': { files: ['cas-ccps/scripts/00_SharedConfig.js', 'cas-ccps/scripts/41_X.js'], dirs: [] },
    'tests/cas-ccps/b.test.js': { files: ['cas-ccps/scripts/00_SharedConfig.js'], dirs: ['cas-ccps/scripts'] },
    'tests/tools/c.test.js': { files: ['tools/lib/repo.js'], dirs: ['*'] },
  },
};
const mod = (p) => ({ path: p, kind: 'modified' });
const picked = (s) => [...s.selected.keys()].sort();

test('a modified source selects exactly the tests that read it', () => {
  assert.deepEqual(picked(select([mod('cas-ccps/scripts/41_X.js')], MAP, TESTS)), ['tests/cas-ccps/a.test.js']);
  assert.deepEqual(picked(select([mod('cas-ccps/scripts/00_SharedConfig.js')], MAP, TESTS)),
    ['tests/cas-ccps/a.test.js', 'tests/cas-ccps/b.test.js']);
});

test('an added file selects the tests that list its folder or an ancestor, or see the repo through git', () => {
  const s = select([{ path: 'cas-ccps/scripts/99_New.js', kind: 'added' }], MAP, TESTS);
  assert.deepEqual(picked(s), ['tests/cas-ccps/b.test.js', 'tests/tools/c.test.js']);
  assert.match(s.selected.get('tests/cas-ccps/b.test.js')[0], /lists cas-ccps\/scripts/);
  // A deleted file also selects the tests that read it.
  assert.deepEqual(picked(select([{ path: 'cas-ccps/scripts/41_X.js', kind: 'deleted' }], MAP, TESTS)),
    ['tests/cas-ccps/a.test.js', 'tests/cas-ccps/b.test.js', 'tests/tools/c.test.js']);
});

test('a changed test selects itself; a test missing from the map or edited since it was traced is selected', () => {
  assert.deepEqual(picked(select([mod('tests/tools/c.test.js')], MAP, TESTS)), ['tests/tools/c.test.js']);
  const withNew = TESTS.concat('tests/tools/d.test.js');
  assert.deepEqual(picked(select([], MAP, withNew)), ['tests/tools/d.test.js']);
  assert.deepEqual(picked(select([], MAP, TESTS, ['tests/cas-ccps/b.test.js'])), ['tests/cas-ccps/b.test.js']);
});

test('the harness, package.json and the runner itself select everything', () => {
  for (const p of ['package.json', 'package-lock.json', 'tests/harness/gas-sandbox.js', 'tools/test-changed/trace.js']) {
    const s = select([mod('cas-ccps/scripts/41_X.js'), mod(p)], MAP, TESTS);
    assert.equal(s.all, true, p);
    assert.match(s.reason, new RegExp(p.replace(/\./g, '\\.')));
  }
});

test('a document no test reads selects nothing and is reported; code no test reads selects everything', () => {
  const s = select([mod('meta/PLAN_X.md')], MAP, TESTS);
  assert.deepEqual(picked(s), []);
  assert.deepEqual(s.unread, ['meta/PLAN_X.md']);
  const code = select([mod('tools/deploy-drift/check.js')], MAP, TESTS);
  assert.equal(code.all, true);
  assert.match(code.reason, /tools\/deploy-drift\/check\.js is code no test read/);
});

test('git status lines parse to added, deleted and modified paths; a rename is both', () => {
  const text = [' M cas-ccps/scripts/41_X.js', '?? tools/new/file.js', 'A  tests/tools/d.test.js',
    ' D old.md', 'R  a/from.js -> a/to.js', '?? "with space.md"', ''].join('\n');
  assert.deepEqual(parsePorcelain(text), [
    { path: 'cas-ccps/scripts/41_X.js', kind: 'modified' },
    { path: 'tools/new/file.js', kind: 'added' },
    { path: 'tests/tools/d.test.js', kind: 'added' },
    { path: 'old.md', kind: 'deleted' },
    { path: 'a/from.js', kind: 'deleted' },
    { path: 'a/to.js', kind: 'added' },
    { path: 'with space.md', kind: 'added' },
  ]);
});

test('the coverage report lists source files no test reads, and a test reading most of the repo covers nothing', () => {
  const files = ['cas-ccps/scripts/41_X.js', 'cas-ccps/scripts/42_Y.js', 'tools/lib/repo.js', 'meta/README.md'];
  assert.deepEqual(uncovered(MAP, files), ['cas-ccps/scripts/42_Y.js']);
  const wide = { tests: Object.assign({}, MAP.tests, { 'tests/tools/all.test.js': { files: files.slice(), dirs: ['*'] } }) };
  assert.deepEqual(uncovered(wide, files), ['cas-ccps/scripts/42_Y.js']);
});

test('a test edited since it was traced is stale', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-stale-'));
  fs.mkdirSync(path.join(dir, 'tests'));
  fs.writeFileSync(path.join(dir, 'tests/x.test.js'), 'one');
  const crypto = require('crypto');
  const hash = crypto.createHash('sha1').update('one').digest('hex').slice(0, 12);
  const map = { tests: { 'tests/x.test.js': { files: [], dirs: [], hash } } };
  assert.deepEqual(staleTests(map, ['tests/x.test.js'], dir), []);
  fs.writeFileSync(path.join(dir, 'tests/x.test.js'), 'two');
  assert.deepEqual(staleTests(map, ['tests/x.test.js'], dir), ['tests/x.test.js']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the tracer records what a test and its child processes read, and nothing for the runner', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-trace-'));
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-out-'));
  try {
    fs.writeFileSync(path.join(dir, 'data.txt'), 'x');
    fs.writeFileSync(path.join(dir, 'child-data.txt'), 'y');
    fs.mkdirSync(path.join(dir, 'listed'));
    fs.writeFileSync(path.join(dir, 'child.js'), "require('fs').readFileSync(__dirname + '/child-data.txt');\n");
    fs.writeFileSync(path.join(dir, 'probe.test.js'), [
      "const fs = require('fs');",
      "fs.readFileSync(__dirname + '/data.txt');",
      "fs.readdirSync(__dirname + '/listed');",
      "require('child_process').execFileSync(process.execPath, [__dirname + '/child.js']);",
      "require('node:test')('probe', () => {});",
    ].join('\n'));
    const env = { PATH: process.env.PATH, TC_OUT: out, TC_ROOT: dir, NODE_OPTIONS: '--require ' + JSON.stringify(path.join(ROOT, 'tools/test-changed/trace.js')) };
    const r = spawnSync(process.execPath, ['--test', path.join(dir, 'probe.test.js')], { cwd: dir, env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(fs.readdirSync(out).length, 2, 'the test process and its child each write a record; the runner none');
    const rec = mergeTraces(out)['probe.test.js'];
    assert.ok(rec, 'the record is filed under the test');
    for (const f of ['data.txt', 'child-data.txt', 'child.js', 'probe.test.js']) assert.ok(rec.files.includes(f), f);
    assert.ok(rec.dirs.includes('listed'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(out, { recursive: true, force: true });
  }
});
