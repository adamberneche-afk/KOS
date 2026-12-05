'use strict';
// tools/lib (structure audit 3.9): the helpers the tools share instead of
// copying. zip (one reader, one writer), js-source (the comment stripper),
// repo (root, tracked files, project map), prompt-constants.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const zip = require('../../tools/lib/zip.js');
const js = require('../../tools/lib/js-source.js');
const repo = require('../../tools/lib/repo.js');
const pc = require('../../tools/lib/prompt-constants.js');
const os = require('os');
const { NEEDS_GIT } = require('../harness/git.js');

test('zip: what writeZip writes, readZip and zipEntries read back, byte for byte', () => {
  const buf = zip.writeZip([['a.txt', 'hello'], ['dir/b.xml', Buffer.from('<x/>')]]);
  assert.deepEqual(Object.fromEntries(Object.entries(zip.readZip(buf)).map(([k, v]) => [k, v.toString()])),
    { 'a.txt': 'hello', 'dir/b.xml': '<x/>' });
  assert.deepEqual(zip.zipEntries(buf).map((e) => e.name), ['a.txt', 'dir/b.xml']);
  assert.deepEqual(zip.writeZip([['a.txt', 'hello']]), zip.writeZip([['a.txt', 'hello']]), 'deterministic');
});

test('zip: a member over the cap reads as null; a damaged or foreign file throws ZipError', () => {
  const buf = zip.writeZip([['big.txt', 'x'.repeat(5000)]]);
  assert.equal(zip.zipRead(buf, zip.zipEntries(buf)[0], 100), null);
  assert.throws(() => zip.zipEntries(Buffer.from('not a zip at all, just text here')), zip.ZipError);
  const bad = Buffer.from(buf); bad[40] ^= 0xff; // inside the deflated data
  assert.throws(() => zip.readZip(bad), zip.ZipError);
});

test('zip: crc32 is the standard one', () => {
  assert.equal(zip.crc32(Buffer.from('123456789')), 0xcbf43926);
});

test('js-source: comments, strings and regex literals blanked, length and lines kept', () => {
  const src = "const a = 'x // not a comment'; // gone\nconst r = /{2,4}/g; /* gone\n too */ f();";
  const out = js.stripCommentsAndStrings(src);
  assert.equal(out.length, src.length);
  assert.equal(out.split('\n').length, src.split('\n').length);
  assert.doesNotMatch(out, /gone|not a comment|\{2,4\}/);
  assert.match(out, /f\(\);/);
  assert.equal(js.lineAt(src, src.indexOf('f();')), 3);
  assert.ok(js.ALLOWLIST.has('SpreadsheetApp') && js.ALLOWLIST.has('if'));
});

test('js-source: gas-lint still exports the same functions', () => {
  const gl = require('../../tools/gas-lint/check.js');
  assert.equal(gl.stripCommentsAndStrings, js.stripCommentsAndStrings);
});

test('repo: ROOT is the repo, trackedFiles lists tracked files, projectMap is the map', NEEDS_GIT, () => {
  assert.ok(fs.existsSync(path.join(repo.ROOT, 'package.json')));
  assert.ok(repo.trackedFiles().includes('tools/lib/repo.js') || repo.trackedFiles().includes('package.json'));
  assert.ok(repo.projectMap()['cas-ccps:central-ledger'].files.length > 10);
});

test('prompt-constants: replaces one named constant, escapes, and never reads $ as a pattern', () => {
  const src = 'const A = `\nold\n`.trim();\nconst B = `\nkeep\n`.trim();';
  const out = pc.replaceTemplateConstant(src, 'A', 'new `tick` ${x} $& $1', 'f.js');
  assert.match(out, /const A = `\nnew \\`tick\\` \\\$\{x\} \$& \$1\n`\.trim\(\);/);
  assert.match(out, /const B = `\nkeep\n`\.trim\(\);/);
  assert.throws(() => pc.replaceTemplateConstant(src, 'C', 'x', 'f.js'), /f\.js: could not find "const C/);
});

test('js-source: a regex after return, typeof or case is a regex, quotes and backticks inside it included', () => {
  const src = 'function f(v) {\n  return /^https:\\/\\/[^\\s"\'<>`\\\\]+$/.test(v) ? v : "x";\n}\nfunction g() { return 1; }\n';
  const out = js.stripCommentsAndStrings(src);
  let depth = 0;
  for (const c of out) { if (c === '{') depth++; else if (c === '}') depth--; }
  assert.equal(depth, 0, 'braces balance: the regex did not open a string');
  assert.match(out, /function g\(\) \{ return 1; \}/);
});

// R5 (SPRINTS_2027-01 B.5): a folder without .git.
function noGitCopy() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kos-nogit-'));
  fs.mkdirSync(path.join(dir, 'tools'));
  fs.writeFileSync(path.join(dir, 'README.md'), 'x');
  fs.writeFileSync(path.join(dir, 'tools', 'a.js'), 'x');
  fs.mkdirSync(path.join(dir, 'node_modules'));
  fs.writeFileSync(path.join(dir, 'node_modules', 'dep.js'), 'x');
  fs.writeFileSync(path.join(dir, '.env'), 'SECRET=1');
  return dir;
}

test('repo without git: trackedFiles throws NotAGitCheckout; repoFiles walks what git would track', () => {
  const dir = noGitCopy();
  try {
    assert.equal(repo.hasGit(dir), false);
    assert.throws(() => repo.trackedFiles(dir), (e) => e instanceof repo.NotAGitCheckout && e.message === repo.NO_GIT_REASON);
    assert.deepEqual(repo.repoFiles(dir), ['README.md', 'tools/a.js'], 'no node_modules, no .env');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('repo.skipped: one SKIPPED line outside CI; in CI a skip is an error', () => {
  const lines = [];
  assert.equal(repo.skipped('release check', (l) => lines.push(l), {}), true);
  assert.deepEqual(lines, ['SKIPPED: release check: ' + repo.NO_GIT_REASON]);
  assert.equal(repo.skipped('release check', (l) => lines.push(l), { CI: 'true' }), false);
  assert.match(lines[1], /^FAIL: release check needs git.*a skip in CI is an error/);
});

test('release check without git: skipped, exit 0; in CI, exit 1', () => {
  const rc = require('../../tools/release-check/check.js');
  const realHasGit = repo.hasGit;
  repo.hasGit = () => false;
  try {
    const lines = [];
    const r = rc.run({ log: (l) => lines.push(l), env: {} });
    assert.equal(r.code, 0);
    assert.equal(r.skipped, true);
    assert.match(lines.join('\n'), /^SKIPPED: release check: not a git checkout/);
    assert.equal(rc.run({ log: () => {}, env: { CI: 'true' } }).code, 1);
  } finally {
    repo.hasGit = realHasGit;
  }
});
