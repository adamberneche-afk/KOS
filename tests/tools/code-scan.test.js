'use strict';
// tools/code-scan/scan.js: GitHub's code scan (codeql.yml) reads every code
// file: .gs files as JavaScript, and pages whose scripts hold Apps Script
// tags, which it would otherwise drop whole.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { ROOT, repoFiles, projectMap } = require('../../tools/lib/repo.js');
const { findInlineScriptBlocks } = require('../../tools/html-lint/check.js');
const scan = require('../../tools/code-scan/scan.js');

const YML = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'codeql.yml'), 'utf8');
const files = repoFiles();

test('a tag becomes a name of the same length, and its line breaks stay', () => {
  assert.equal(scan.readable('const A = <?!= x ?>;'), 'const A = _________;');
  assert.equal(scan.readable('a <?= b ?><?!= c\n ?> d'), 'a ______________\n___ d');
  assert.equal(scan.readable('if (a < b) { c = "?>"; }'), 'if (a < b) { c = "?>"; }');
});

test('every page the scan reads has scripts that parse, on their own lines', () => {
  const bad = [];
  let tagged = 0;
  files.filter((f) => /\.html?$/.test(f) && scan.scanned(f)).forEach((f) => {
    const html = fs.readFileSync(path.join(ROOT, f), 'utf8');
    const out = scan.readable(html);
    assert.equal(out.length, html.length, f);
    if (out !== html) tagged++;
    findInlineScriptBlocks(out).forEach(({ contentStart, contentEnd }) => {
      try { new vm.Script(out.slice(contentStart, contentEnd)); } catch (e) {
        bad.push(f + ':' + out.slice(0, contentStart).split('\n').length + ' ' + e.message);
      }
    });
  });
  assert.ok(tagged > 0, 'found pages with tags');
  assert.deepEqual(bad, []);
});

test('the workflow reads .gs files, prepares the pages first and checks what was read last', () => {
  assert.match(YML, /LGTM_INDEX_FILETYPES: .*'\.gs:js'/);
  const at = ['scan.js prepare --write', 'codeql-action/init@', 'codeql-action/analyze@', 'scan.js check'].map((s) => YML.indexOf(s));
  assert.ok(at.every((n) => n > 0), 'all four steps are there');
  assert.deepEqual(at.slice().sort((a, b) => a - b), at);
});

test('the workflow leaves out what the tool says it does, and nothing else', () => {
  const list = /paths-ignore:\n((?:\s+- '.*'\n)+)/.exec(YML)[1];
  assert.deepEqual(list.trim().split('\n').map((l) => l.trim().slice(3, -1)), scan.IGNORED);
  assert.equal(scan.scanned('archive/2026-27-Q1/x.js'), false);
  assert.equal(scan.scanned('tools/archive/file.js'), true, 'archive/ is the top folder only');
  assert.equal(scan.scanned('a/node_modules/b.js'), false);
  assert.equal(scan.scanned('leader-hub/src/00-shell-head.html'), false);
  assert.equal(scan.scanned('leader-hub/student-leader-hub.html'), true);
});

test('a language is scanned only while the repo has code in it', () => {
  const listed = [...YML.matchAll(/^\s+- language: (\S+)$/gm)].map((m) => m[1]);
  const python = files.some((f) => /\.py$/.test(f) && !scan.ignored(f));
  assert.deepEqual(listed, ['actions', 'javascript-typescript'].concat(python ? ['python'] : []),
    'the scan fails on a language with no files, and never reads one that is not listed');
});

test('every deployed file is scanned, but for data (.json, .csv)', () => {
  const map = projectMap();
  const left = [];
  Object.keys(map).filter((n) => !n.startsWith('_')).forEach((n) =>
    [].concat(map[n].files || [], map[n].html || [], map[n].data || []).forEach((f) => {
      if (!scan.scanned(f) && !/\.(json|csv)$/.test(f)) left.push(f);
    }));
  assert.deepEqual(left, []);
});

// Results as the scan writes them: what it read, and what it couldn't parse.
function sarif(read, errors) {
  const at = (uri, line) => ({ physicalLocation: { artifactLocation: { uri }, region: line ? { startLine: line } : undefined } });
  return { runs: [{ invocations: [{ toolExecutionNotifications: []
    .concat(read.map((f) => ({ descriptor: { id: scan.READ_ID }, message: { text: '' }, locations: [at(f)] })))
    .concat((errors || []).map(([f, line, text]) => ({ descriptor: { id: scan.ERROR_ID }, message: { text }, locations: [at(f, line)] })))
    .concat([{ descriptor: { id: 'cli/other' }, message: { text: 'x' } }]) }] }] };
}
const PROJECT = ['a/one.gs', 'a/two words.js', 'a/page.html', 'a/notes.md', 'archive/old.gs'];

test('a scan that read every code file passes; ignored and other files are not asked for', () => {
  const r = scan.readResults(sarif(['a/one.gs', 'a/two%20words.js', 'a/page.html'], [['archive/old.gs', 1, 'Error']]));
  assert.deepEqual(scan.problems(r, PROJECT), []);
});

test('an unread file, a script it could not parse and a result with no list each fail', () => {
  const unread = scan.problems(scan.readResults(sarif(['a/two%20words.js', 'a/page.html'])), PROJECT);
  assert.equal(unread.length, 1);
  assert.match(unread[0], /^a\/one\.gs: the scan did not read it/);
  const broken = scan.problems(scan.readResults(sarif(['a/one.gs', 'a/two%20words.js', 'a/page.html'], [['a/page.html', 12, 'Unexpected token\nmore']])), PROJECT);
  assert.equal(broken.length, 1);
  assert.match(broken[0], /^a\/page\.html:12: the scan could not parse it.*Unexpected token$/);
  assert.match(scan.problems(scan.readResults({ runs: [{}] }), PROJECT)[0], /name no file/);
});

test('prepare --write refuses outside GitHub, writes the tagged pages there, and check needs results', (t) => {
  const quiet = ['log', 'error'].map((k) => t.mock.method(console, k, () => {}));
  assert.equal(scan.main(['prepare', '--write'], {}), 2);
  assert.equal(scan.main([], {}), 2);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'code-scan-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.equal(quiet[1].mock.callCount(), 2);
  fs.writeFileSync(path.join(dir, 'p.html'), '<script>const A = <?= x ?>;</script>');
  fs.writeFileSync(path.join(dir, 'q.html'), '<p>plain</p>');
  assert.deepEqual(scan.prepare(dir, ['p.html', 'q.html'], false), ['p.html']);
  assert.match(fs.readFileSync(path.join(dir, 'p.html'), 'utf8'), /<\?= x \?>/);
  assert.deepEqual(scan.prepare(dir, ['p.html', 'q.html'], true), ['p.html']);
  assert.equal(fs.readFileSync(path.join(dir, 'p.html'), 'utf8'), '<script>const A = ________;</script>');
});
