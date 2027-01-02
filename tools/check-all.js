'use strict';
// Every check CI's gas-lint workflow runs, in the same order, from one
// command (structure audit 4.9, 2026-11-21): `npm run check`. `--fast`
// (`npm run check:fast`) leaves out the test suite and the coverage check
// that reads it, the two slow steps. A test compares the two lists
// (tests/tools/browser-tests.test.js). Not here: actionlint, which CI
// downloads, and the docs-check, which compares a PR with its base. The
// browser tests run where a browser is installed (tests/harness/browser.js).
//
// Each step runs to the end even when an earlier one failed, so one run
// shows everything; the exit code is 1 if any step failed. A test or check
// that skipped itself is counted, with its reason, so a skip is never silent.

const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const FAST = process.argv.includes('--fast');

const steps = (coverageDir) => [
  ['gas-lint', ['node', 'tools/gas-lint/check.js']],
  ['doc-currency', ['node', 'tools/doc-currency/check.js']],
  ['setup guide reference', ['node', 'tools/setup-guide/build.js', '--check']],
  ['archive catalog and indexes', ['node', 'tools/archive/build.js', '--check']],
  ['release check', ['node', 'tools/release-check/check.js', '--gate']],
  ['data axioms', ['node', 'tools/data-axioms/check.js']],
  ['release record', ['node', 'tools/kos-library/release.js', '--check']],
  ['clasp-sync build', ['node', 'tools/clasp-sync/sync.js']],
  ['tests', ['npm', 'test'], { NODE_V8_COVERAGE: coverageDir }, 'slow'],
  ['scheduled handlers with no coverage', ['node', 'tools/coverage-gaps/check.js', '--coverage-dir', coverageDir], {}, 'slow'],
  ['student-leader-hub.html scripts', ['node', 'tools/html-lint/check.js', 'leader-hub/student-leader-hub.html']],
];

// Why each skipped check or test in a step's output was skipped:
// { reason: count }. A check prints "SKIPPED: <what>: <reason>"
// (tools/lib/repo.js); a test, "ok 3 - <name> # SKIP <reason>", or
// "﹣ <name> (1ms) # <reason>" in Node's other format.
function skipReasons(out) {
  const by = {};
  String(out).split('\n').forEach((line) => {
    const m = /^SKIPPED: .*?: (.*)$/.exec(line) || /^\s*ok \d+ .*# SKIP\b ?(.*)$/.exec(line) || /^\s*﹣ .*? # (.*)$/.exec(line);
    if (!m) return;
    const why = m[1].trim() || 'no reason given';
    by[why] = (by[why] || 0) + 1;
  });
  return by;
}

const count = (by) => Object.values(by).reduce((n, k) => n + k, 0);

function main() {
  const coverageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kos-coverage-'));
  const results = [];
  for (const [name, cmd, env, slow] of steps(coverageDir)) {
    if (FAST && slow) continue;
    const start = Date.now();
    const r = spawnSync(cmd[0], cmd.slice(1), {
      cwd: ROOT, encoding: 'utf8', shell: process.platform === 'win32',
      env: Object.assign({}, process.env, env || {}), maxBuffer: 64 * 1024 * 1024,
    });
    const ok = r.status === 0;
    const skips = skipReasons(String((r.stdout || '') + (r.stderr || '')));
    results.push({ name, ok, skips, secs: Math.round((Date.now() - start) / 100) / 10 });
    if (!ok) {
      console.log('\n── ' + name + ' failed (' + cmd.join(' ') + ') ──');
      console.log(String((r.stdout || '') + (r.stderr || '')).trim().split('\n').slice(-40).join('\n'));
    }
  }
  fs.rmSync(coverageDir, { recursive: true, force: true });

  console.log('');
  results.forEach((r) => console.log((r.ok ? 'ok    ' : 'FAIL  ') + r.name + '  (' + r.secs + ' s)' +
    (count(r.skips) ? ', ' + count(r.skips) + ' skipped' : '')));
  const why = {};
  results.forEach((r) => Object.entries(r.skips).forEach(([k, n]) => { why[k] = (why[k] || 0) + n; }));
  if (count(why)) console.log('\n' + count(why) + ' check(s) or test(s) skipped:\n' + Object.entries(why).map(([k, n]) => '  ' + n + ': ' + k).join('\n'));
  const failed = results.filter((r) => !r.ok).length;
  console.log(failed ? '\n' + failed + ' step(s) failed.' : '\nAll ' + results.length + ' steps passed' + (FAST ? ' (fast: no tests).' : '.'));
  return failed ? 1 : 0;
}

if (require.main === module) process.exitCode = main();

module.exports = { skipReasons, steps };
