'use strict';
// The tests that open a page in a real browser run on GitHub, in their own
// job, and a skipped test is never silent: tests/harness/browser.js,
// npm run test:browser, gas-lint.yml's browser-tests job, and check-all.js's
// count of what was skipped and why.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { needs } = require('../harness/browser');
const { skipReasons, steps } = require('../../tools/check-all.js');

const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const PKG = JSON.parse(read('package.json'));

test('npm run test:browser names every test file that needs a browser, and no other', () => {
  const using = [], direct = [];
  fs.readdirSync(path.join(ROOT, 'tests'), { withFileTypes: true }).filter((d) => d.isDirectory()).forEach((d) =>
    fs.readdirSync(path.join(ROOT, 'tests', d.name)).filter((f) => f.endsWith('.test.js')).forEach((f) => {
      const file = 'tests/' + d.name + '/' + f, src = read(file);
      if (/NEEDS_(BROWSER|AXE)\b.*\n?.*harness\/browser'/.test(src)) using.push(file);
      else if (/require\('playwright'\)/.test(src) && file !== 'tests/tools/browser-tests.test.js') direct.push(file);
    }));
  assert.ok(using.length >= 3, 'found the browser tests');
  assert.deepEqual(PKG.scripts['test:browser'].replace('node --test ', '').split(' ').sort(), using.sort());
  assert.deepEqual(direct, [], 'a browser test skips through tests/harness/browser.js');
});

test('the job installs what the lockfile holds, then runs them with a skip made an error', () => {
  const yml = read('.github/workflows/gas-lint.yml');
  const job = yml.slice(yml.indexOf('\n  browser-tests:\n'), yml.indexOf('\n  docs-check:\n'));
  const at = ['npm ci --ignore-scripts', 'playwright install --with-deps', "KOS_REQUIRE_BROWSER: '1'", 'run: npm run test:browser'].map((s) => job.indexOf(s));
  assert.ok(at.every((n) => n > 0), at.join());
  assert.deepEqual(at.slice().sort((a, b) => a - b), at);
  const locked = JSON.parse(read('package-lock.json')).packages;
  assert.deepEqual(Object.keys(PKG.devDependencies).sort(), ['axe-core', 'playwright']);
  Object.entries(PKG.devDependencies).forEach(([name, version]) => {
    assert.match(version, /^\d+\.\d+\.\d+$/, name + ' is one exact version');
    assert.equal(locked['node_modules/' + name].version, version);
  });
});

test('a missing browser is a skip with its reason, and an error where the job requires it', () => {
  assert.deepEqual(needs('x', 'needs x', {}, true), { skip: false });
  assert.deepEqual(needs('x', 'needs x', {}, false), { skip: 'needs x' });
  assert.throws(() => needs('x', 'needs x', { KOS_REQUIRE_BROWSER: '1' }, false), /x is not installed/);
  assert.deepEqual(needs('x', 'needs x', { KOS_REQUIRE_BROWSER: '1' }, true), { skip: false });
});

test('npm run check counts each skip with its reason, in both of Node\'s formats', () => {
  assert.deepEqual(skipReasons([
    'SKIPPED: release check: not a git checkout (run in a clone)',
    'ok 1 - passes', '# Subtest: b', 'ok 2 - b # SKIP needs a browser (npm ci)', '    ok 1 - inside # SKIP needs a browser (npm ci)',
    'ok 3 - no reason # SKIP', '﹣ c (0.1ms) # needs axe-core', '✔ d (1ms)', '# skipped 3',
  ].join('\n')), { 'not a git checkout (run in a clone)': 1, 'needs a browser (npm ci)': 2, 'no reason given': 1, 'needs axe-core': 1 });
  assert.deepEqual(skipReasons(''), {});
});

// actionlint is the one step GitHub runs that a laptop doesn't.
test('npm run check runs every step of GitHub\'s gas-lint job, in its order and as strictly', () => {
  const yml = read('.github/workflows/gas-lint.yml').replace(/\\\n\s*/g, '').replace(/"\$\{\{[^}]*\}\}[^"]*"/g, '<dir>');
  const job = yml.slice(yml.indexOf('\n  gas-lint:\n'), yml.indexOf('\n  browser-tests:\n'));
  const onGitHub = job.split('\n').map((l) => /^\s*(?:run: )?((?:node tools\/|npm ).*)$/.exec(l)).filter(Boolean).map((m) => m[1].trim());
  assert.equal((job.match(/^\s*run:/gm) || []).length, onGitHub.length + 1, 'one step is not a check of ours: actionlint');
  assert.deepEqual(steps('<dir>').map((s) => s[1].join(' ')), onGitHub);
  assert.deepEqual(steps('<dir>').flatMap((s) => Object.keys(s[2] || {})),
    [...job.matchAll(/^          ([A-Z0-9_]+): /gm)].map((m) => m[1]), 'and with the same settings');
});
