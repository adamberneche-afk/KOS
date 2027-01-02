'use strict';
// Regression tests for tools/watchdog/check.js — no real actionlint binary
// or network access needed; execFn/fetchImpl are both injectable, same
// convention as this account's other dependency-injected test harnesses.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const {
  listWorkflowFiles,
  hasScheduleTrigger,
  runActionlint,
  checkScheduledWorkflowRuns,
  checkStalePullRequests,
  buildWatchdogReport,
  publishWatchdogReport,
  STALE_PR_MAX_AGE_DAYS
} = require('../../tools/watchdog/check.js');

const SIMPLE_WORKFLOW = 'name: Simple\non:\n  push:\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps: []\n';
const SCHEDULED_WORKFLOW = "name: Scheduled\non:\n  schedule:\n    - cron: '15 20 * * 1'\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps: []\n";

function makeWorkflowsDir(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kos-watchdog-test-'));
  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), content);
  }
  return dir;
}

test('listWorkflowFiles finds .yml/.yaml files, sorted, ignores everything else', () => {
  const dir = makeWorkflowsDir({ 'z.yml': SIMPLE_WORKFLOW, 'a.yaml': SIMPLE_WORKFLOW, 'notes.txt': 'x' });
  assert.deepEqual(listWorkflowFiles(dir), ['a.yaml', 'z.yml']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('listWorkflowFiles returns [] rather than throwing when the dir does not exist', () => {
  assert.deepEqual(listWorkflowFiles('/no/such/dir'), []);
});

test('hasScheduleTrigger detects a real schedule: block, not a false positive elsewhere', () => {
  assert.equal(hasScheduleTrigger(SCHEDULED_WORKFLOW), true);
  assert.equal(hasScheduleTrigger(SIMPLE_WORKFLOW), false);
  assert.equal(hasScheduleTrigger('# a schedule change\non:\n  push:\n'), false);
});

test('runActionlint: every file reports clean when actionlint exits 0', () => {
  const dir = makeWorkflowsDir({ 'a.yml': SIMPLE_WORKFLOW, 'b.yml': SIMPLE_WORKFLOW });
  const results = runActionlint(dir, { execFn: () => '' });
  assert.equal(results['a.yml'].length, 0);
  assert.equal(results['b.yml'].length, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('runActionlint: findings are attributed to the specific file actionlint named, not every file', () => {
  const dir = makeWorkflowsDir({ 'good.yml': SIMPLE_WORKFLOW, 'bad.yml': SIMPLE_WORKFLOW });
  const fakeExec = () => {
    const err = new Error('exit 1');
    err.stdout = '.github/workflows/bad.yml:3:5: unexpected key "foo"\n';
    err.stderr = '';
    throw err;
  };
  const results = runActionlint(dir, { execFn: fakeExec });
  assert.equal(results['bad.yml'].length, 1);
  assert.ok(results['bad.yml'][0].includes('unexpected key'));
  assert.equal(results['good.yml'].length, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('runActionlint: a missing/unspawnable binary is a finding on every file, never silently reported clean', () => {
  const dir = makeWorkflowsDir({ 'a.yml': SIMPLE_WORKFLOW, 'b.yml': SIMPLE_WORKFLOW });
  const fakeExec = () => {
    const err = new Error('spawnSync actionlint ENOENT');
    err.code = 'ENOENT';
    throw err;
  };
  const results = runActionlint(dir, { execFn: fakeExec });
  assert.equal(results['a.yml'].length, 1);
  assert.equal(results['b.yml'].length, 1);
  assert.ok(results['a.yml'][0].includes('could not run actionlint'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('runActionlint: a failed run with no per-file finding is a finding on every file, not clean', () => {
  const dir = makeWorkflowsDir({ 'a.yml': SIMPLE_WORKFLOW, 'b.yml': SIMPLE_WORKFLOW });
  const fakeExec = () => {
    const err = new Error('exit 1');
    err.status = 1;
    err.stdout = '';
    err.stderr = 'could not read config file ".github/actionlint.yaml": yaml: line 2\n';
    throw err;
  };
  const results = runActionlint(dir, { execFn: fakeExec });
  assert.equal(results['a.yml'].length, 1);
  assert.equal(results['b.yml'].length, 1);
  assert.match(results['a.yml'][0], /failed without a per-file finding: could not read config file/);
  fs.rmSync(dir, { recursive: true, force: true });
});

// Answers the calls checkScheduledWorkflowRuns makes about one workflow: its
// last scheduled run, when its file last changed, and whether it is switched on.
const NOW_RUNS = new Date('2026-12-29T15:00:00Z');
function fakeGitHub({ run = null, changedAt = '2026-01-01T00:00:00Z', state = 'active' }, calls = []) {
  return async (url) => {
    calls.push(url);
    const body = url.includes('/runs?') ? { workflow_runs: run ? [{ html_url: 'https://x/run', ...run }] : [] }
      : url.includes('/commits?') ? [{ commit: { committer: { date: changedAt } } }]
        : { state };
    return { ok: true, status: 200, json: async () => body };
  };
}
async function runFindings(cron, github) {
  const dir = makeWorkflowsDir({ 'w.yml': SCHEDULED_WORKFLOW.replace(/cron: '[^']*'/, `cron: '${cron}'`), 'push.yml': SIMPLE_WORKFLOW });
  const findings = await checkScheduledWorkflowRuns('o', 'r', 'tok', { dir, fetchImpl: fakeGitHub(github), now: NOW_RUNS });
  fs.rmSync(dir, { recursive: true, force: true });
  return findings;
}
const ranAt = (created_at, conclusion = 'success') => ({ run: { created_at, conclusion } });

test('checkScheduledWorkflowRuns only queries workflows that actually declare a schedule trigger', async () => {
  const dir = makeWorkflowsDir({ 'scheduled.yml': SCHEDULED_WORKFLOW, 'push-only.yml': SIMPLE_WORKFLOW });
  const calls = [];
  const findings = await checkScheduledWorkflowRuns('o', 'r', 'tok', { dir, fetchImpl: fakeGitHub(ranAt('2026-12-29T08:00:00Z'), calls), now: NOW_RUNS });
  assert.ok(calls.length > 0 && calls.every((u) => u.includes('/scheduled.yml')));
  assert.deepEqual(findings, []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a scheduled workflow whose last run failed is a finding, with its link', async () => {
  const [found, ...rest] = await runFindings('0 7 * * *', ranAt('2026-12-29T08:00:00Z', 'failure'));
  assert.equal(rest.length, 0);
  assert.equal(found.file, 'w.yml');
  assert.match(found.issue, /concluded 'failure' \(https:\/\/x\/run\)/);
});

test('a workflow that stopped firing is a finding, though its last run succeeded', async () => {
  for (const [cron, lastOnTime, stopped] of [
    ['0 * * * *', '2026-12-28T15:00:00Z', '2026-12-26T14:00:00Z'], // hourly
    ['15 9 * * *', '2026-12-27T09:15:00Z', '2026-12-26T09:15:00Z'], // daily
    ['0 6 * * 2', '2026-12-21T15:00:00Z', '2026-12-15T06:00:00Z'], // weekly
    ['0 4 1 * *', '2026-12-01T04:00:00Z', '2026-11-01T04:00:00Z'], // monthly
  ]) {
    assert.deepEqual(await runFindings(cron, ranAt(lastOnTime)), [], `${cron}: only late`);
    const [found] = await runFindings(cron, ranAt(stopped));
    assert.match(found ? found.issue : 'nothing found', new RegExp(`has stopped running: .*${stopped.slice(0, 10)}`), cron);
  }
});

test('a schedule that never ran is a finding, unless it is too new to have come round', async () => {
  const [found] = await runFindings('0 7 * * *', {});
  assert.match(found.issue, /never had a scheduled run/);
  assert.deepEqual(await runFindings('0 7 * * *', { changedAt: '2026-12-29T13:00:00Z' }), []);
});

test('a schedule that cannot be read is a finding, never a pass', async () => {
  const [found] = await runFindings('whenever', ranAt('2026-12-29T08:00:00Z'));
  assert.match(found.issue, /could not check/);
});

test('one GitHub switched off is a finding; one a person switched off is shown without failing', async () => {
  const old = ranAt('2026-10-01T07:00:00Z');
  const [byGitHub] = await runFindings('0 7 * * *', { ...old, state: 'disabled_inactivity' });
  assert.match(byGitHub.issue, /quiet for 60 days/);
  const [byPerson] = await runFindings('0 7 * * *', { ...old, state: 'disabled_manually' });
  assert.equal(byPerson.note, true);
  const body = buildWatchdogReport({ yamlFindings: {}, runFindings: [byPerson], checkedAt: 'now' });
  assert.match(body, /⏸️ \*\*w\.yml\*\* — switched off by hand/);
});

test('checkScheduledWorkflowRuns reports a non-2xx API response as a finding rather than throwing', async () => {
  const dir = makeWorkflowsDir({ 'scheduled.yml': SCHEDULED_WORKFLOW });
  const fetchImpl = async () => ({ ok: false, status: 401, json: async () => ({}) });
  const findings = await checkScheduledWorkflowRuns('o', 'r', 'bad-token', { dir, fetchImpl });
  assert.equal(findings.length, 1);
  assert.ok(findings[0].issue.includes('401'));
  fs.rmSync(dir, { recursive: true, force: true });
});

// ── checkStalePullRequests ──────────────────────────────────────────────
// Check 3 exists because six dependabot PRs sat open for three weeks while
// every signal this repo had said everything was fine: each was mergeable,
// CI had gone green on all six, and a green PR nobody merges is
// indistinguishable from a merged one on every dashboard here.

const NOW = Date.parse('2026-09-21T00:00:00.000Z');
const daysBefore = (n) => new Date(NOW - n * 86400000).toISOString();

function prPage(prs) {
  return async () => ({ ok: true, status: 200, json: async () => prs });
}

test('checkStalePullRequests flags a PR past the age threshold', async () => {
  const fetchImpl = prPage([
    { number: 14, title: 'bump express', created_at: daysBefore(22), user: { login: 'dependabot[bot]' }, html_url: 'https://x/14' }
  ]);
  const found = await checkStalePullRequests('o', 'r', 't', { now: NOW, fetchImpl });
  assert.equal(found.length, 1);
  assert.equal(found[0].number, 14);
  assert.equal(found[0].ageDays, 22);
  assert.equal(found[0].author, 'dependabot[bot]');
  assert.equal(found[0].draft, false);
});

test('checkStalePullRequests leaves a fresh PR alone', async () => {
  const fetchImpl = prPage([
    { number: 28, title: 'today', created_at: daysBefore(1), user: { login: 'someone' }, html_url: 'https://x/28' }
  ]);
  assert.deepEqual(await checkStalePullRequests('o', 'r', 't', { now: NOW, fetchImpl }), []);
});

test('checkStalePullRequests measures age from creation, not last update', async () => {
  // Dependabot rebases bump updated_at without anyone having looked at the
  // PR. Keying off that would have hidden the exact six that motivated
  // this check — one of them was "updated" the day before it was found.
  const fetchImpl = prPage([
    {
      number: 6, title: 'rebased yesterday, opened a month ago',
      created_at: daysBefore(29), updated_at: daysBefore(1),
      user: { login: 'dependabot[bot]' }, html_url: 'https://x/6'
    }
  ]);
  const found = await checkStalePullRequests('o', 'r', 't', { now: NOW, fetchImpl });
  assert.equal(found.length, 1, 'a recent rebase must not reset the clock');
  assert.equal(found[0].ageDays, 29);
});

test('checkStalePullRequests reports drafts, marked rather than hidden', async () => {
  const fetchImpl = prPage([
    { number: 3, title: 'wip', created_at: daysBefore(60), draft: true, user: { login: 'a' }, html_url: 'https://x/3' }
  ]);
  const found = await checkStalePullRequests('o', 'r', 't', { now: NOW, fetchImpl });
  assert.equal(found.length, 1, 'a forgotten draft is exactly what rots invisibly');
  assert.equal(found[0].draft, true);
});

test('checkStalePullRequests honours an explicit maxAgeDays', async () => {
  const fetchImpl = prPage([
    { number: 1, title: 'x', created_at: daysBefore(20), user: { login: 'a' }, html_url: 'https://x/1' }
  ]);
  assert.equal((await checkStalePullRequests('o', 'r', 't', { now: NOW, maxAgeDays: 30, fetchImpl })).length, 0);
  assert.equal((await checkStalePullRequests('o', 'r', 't', { now: NOW, maxAgeDays: 7, fetchImpl })).length, 1);
});

test('checkStalePullRequests reports a non-2xx response as a finding rather than throwing', async () => {
  const fetchImpl = async () => ({ ok: false, status: 403, json: async () => ({}) });
  const found = await checkStalePullRequests('o', 'r', 't', { now: NOW, fetchImpl });
  assert.equal(found.length, 1);
  assert.match(found[0].issue, /HTTP 403/);
});

test('checkStalePullRequests survives a thrown fetch and malformed rows', async () => {
  const threw = await checkStalePullRequests('o', 'r', 't', {
    now: NOW, fetchImpl: async () => { throw new Error('socket hang up'); }
  });
  assert.match(threw[0].issue, /socket hang up/);

  const junk = await checkStalePullRequests('o', 'r', 't', {
    now: NOW,
    fetchImpl: prPage([null, { number: 2 }, { number: 3, created_at: 'not-a-date' }])
  });
  assert.deepEqual(junk, [], 'rows with no usable created_at are skipped, not crashed on');
});

test('STALE_PR_MAX_AGE_DAYS is shorter than the three weeks that went unnoticed', () => {
  assert.ok(STALE_PR_MAX_AGE_DAYS < 21, `got ${STALE_PR_MAX_AGE_DAYS}`);
});

test('buildWatchdogReport reports both sections clean when there is nothing to flag', () => {
  const body = buildWatchdogReport({ yamlFindings: { 'a.yml': [] }, runFindings: [], checkedAt: '2026-01-01T00:00:00.000Z' });
  assert.ok(body.includes('Every `.github/workflows/*.yml` file is valid'));
  assert.ok(body.includes("Every scheduled workflow is running on time"));
});

test('buildWatchdogReport lists a specific bad file and a specific bad run when both are present', () => {
  const body = buildWatchdogReport({
    yamlFindings: { 'bad.yml': ['bad.yml:1: some error'], 'good.yml': [] },
    runFindings: [{ file: 'sched.yml', issue: "last scheduled run concluded 'failure'" }],
    checkedAt: '2026-01-01T00:00:00.000Z'
  });
  assert.ok(body.includes('bad.yml') && body.includes('some error'));
  assert.ok(!body.includes('good.yml'));
  assert.ok(body.includes('sched.yml') && body.includes('failure'));
});

test('buildWatchdogReport says so explicitly when no PR is stale', () => {
  const body = buildWatchdogReport({ yamlFindings: {}, runFindings: [], prFindings: [], checkedAt: 'now' });
  assert.match(body, /No open pull request has been waiting more than \d+ days/);
});

test('buildWatchdogReport lists each stale PR with its number, age and author', () => {
  const body = buildWatchdogReport({
    yamlFindings: {},
    runFindings: [],
    prFindings: [
      { number: 14, title: 'bump express', ageDays: 22, author: 'dependabot[bot]', draft: false, url: 'https://x/14' },
      { number: 3, title: 'wip thing', ageDays: 60, author: 'adam', draft: true, url: 'https://x/3' }
    ],
    checkedAt: 'now'
  });
  assert.ok(body.includes('#14') && body.includes('bump express') && body.includes('22 days old'));
  assert.ok(body.includes('dependabot[bot]'));
  assert.ok(body.includes('_(draft)_'), 'a draft is marked, so a reader can dismiss it at a glance');
  assert.ok(body.includes('60 days old'));
});

test('buildWatchdogReport surfaces a PR-listing API error in the PR section', () => {
  const body = buildWatchdogReport({
    yamlFindings: {}, runFindings: [],
    prFindings: [{ issue: 'could not list pull requests: HTTP 403' }],
    checkedAt: 'now'
  });
  assert.ok(body.includes('could not list pull requests: HTTP 403'));
});

test('buildWatchdogReport keeps the PR section independent of the other two', () => {
  // The three checks answer different questions; a stale PR must not read
  // as a broken workflow, and vice versa.
  const body = buildWatchdogReport({
    yamlFindings: { 'a.yml': [] },
    runFindings: [],
    prFindings: [{ number: 9, title: 't', ageDays: 30, author: 'a', draft: false, url: 'u' }],
    checkedAt: 'now'
  });
  assert.ok(body.includes('Every `.github/workflows/*.yml` file is valid'));
  assert.ok(body.includes("Every scheduled workflow is running on time"));
  assert.ok(body.includes('#9'));
});

test('publishWatchdogReport creates the pinned issue on the very first run', async () => {
  const calls = { list: [], create: [], update: [] };
  const fetchImpl = async (url, opts = {}) => {
    if (!opts.method) { calls.list.push(url); return { ok: true, json: async () => [] }; }
    if (opts.method === 'POST') {
      calls.create.push(JSON.parse(opts.body));
      return { ok: true, json: async () => ({ number: 1, html_url: 'https://github.com/fake/fake/issues/1' }) };
    }
    calls.update.push(opts.body);
    return { ok: true, json: async () => ({}) };
  };
  const result = await publishWatchdogReport('o', 'r', 'tok', 'body v1', { fetchImpl });
  assert.equal(result.action, 'created');
  assert.ok(calls.create[0].labels.includes('kos-watchdog'));
});

test('publishWatchdogReport updates the same pinned issue in place, never creating a second one', async () => {
  const existing = { number: 7, html_url: 'https://github.com/fake/fake/issues/7', state: 'open', title: 'KOS Scheduled-Job Watchdog' };
  const calls = { create: [], update: [] };
  const fetchImpl = async (url, opts = {}) => {
    if (!opts.method) return { ok: true, json: async () => [existing] };
    if (opts.method === 'POST') { calls.create.push(opts); return { ok: true, json: async () => ({}) }; }
    calls.update.push({ url, body: JSON.parse(opts.body) });
    return { ok: true, json: async () => ({}) };
  };
  const result = await publishWatchdogReport('o', 'r', 'tok', 'body v2', { fetchImpl });
  assert.equal(result.action, 'updated');
  assert.equal(calls.create.length, 0);
  assert.ok(calls.update[0].url.endsWith('/issues/7'));
});

test('publishWatchdogReport reopens the pinned issue if a human closed it', async () => {
  const existing = { number: 9, html_url: 'https://github.com/fake/fake/issues/9', state: 'closed', title: 'KOS Scheduled-Job Watchdog' };
  const calls = { update: [] };
  const fetchImpl = async (url, opts = {}) => {
    if (!opts.method) return { ok: true, json: async () => [existing] };
    calls.update.push(JSON.parse(opts.body));
    return { ok: true, json: async () => ({}) };
  };
  const result = await publishWatchdogReport('o', 'r', 'tok', 'body v3', { fetchImpl });
  assert.equal(result.action, 'reopened');
  assert.equal(calls.update[0].state, 'open');
});

// ── get-actionlint.sh: the download both workflows use ──────────────────────

const GET_ACTIONLINT = path.join(__dirname, '..', '..', 'tools', 'watchdog', 'get-actionlint.sh');

test('get-actionlint.sh: a 503 is tried again, and a file that is not the pinned one is refused', { skip: process.platform !== 'linux' && 'the script runs on GitHub\'s Linux machines only' }, async () => {
  let asked = 0;
  const server = http.createServer((req, res) => {
    asked++;
    if (asked < 3) { res.writeHead(503); res.end(); return; }
    res.writeHead(200); res.end('not actionlint');
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kos-get-actionlint-'));
  try {
    const out = await new Promise((done) => execFile('bash', [GET_ACTIONLINT], {
      cwd: dir, env: { ...process.env, NO_PROXY: '*', no_proxy: '*', ACTIONLINT_URL: `http://127.0.0.1:${server.address().port}/a.tar.gz` },
    }, (err, stdout, stderr) => done({ code: err ? err.code : 0, stderr })));
    assert.equal(asked, 3, 'two refusals, then the file');
    assert.equal(out.code, 1);
    assert.match(out.stderr, /doesn't match its published checksum/);
    assert.deepEqual(fs.readdirSync(dir), [], 'nothing is left to run');
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('every workflow gets actionlint from that script, and none downloads a file on its own', () => {
  const dir = path.join(__dirname, '..', '..', '.github', 'workflows');
  const used = [];
  for (const f of fs.readdirSync(dir)) {
    const yml = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.doesNotMatch(yml, /\b(?:curl|wget)\b/, f);
    if (yml.includes('bash tools/watchdog/get-actionlint.sh')) used.push(f);
  }
  assert.deepEqual(used.sort(), ['gas-lint.yml', 'watchdog.yml']);
});
