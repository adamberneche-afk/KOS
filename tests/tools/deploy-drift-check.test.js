'use strict';
// Regression tests for tools/deploy-drift/check.js — evaluating a GAS
// project's self-reported version marker against what git expects, and the
// pinned-issue publish/close logic that reacts to the result.
//
// evaluateReport() takes an injectable expectedMarkerFn so these don't need
// a real git repo or real project-map.json entries; publishDriftStatus()
// takes an injectable fetchImpl (same convention tools/watchdog/check.js
// already uses) so these don't make real GitHub API calls.

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  evaluateReport,
  buildDriftIssueBody,
  leftBehindBy,
  jobFails,
  publishDriftStatus,
  issueTitle,
  commitContains,
  trackedIssue,
  RETIRED,
  SHA_RE,
} = require('../../tools/deploy-drift/check.js');
const { execFileSync } = require('child_process');

const REAL_SHA = 'a'.repeat(40);
const OTHER_SHA = 'b'.repeat(40);
const fakeExpected = (sha) => () => ({ project: 'kos-personal', sha, committedAt: '2026-01-01T00:00:00Z', subject: 'a commit' });

// ── evaluateReport ───────────────────────────────────────────────────────

test('evaluateReport: match when reported sha equals what git expects', () => {
  const result = evaluateReport(
    { project: 'kos-personal', reportedSha: REAL_SHA, reportedAt: 'now' },
    fakeExpected(REAL_SHA)
  );
  assert.equal(result.status, 'match');
});

test('evaluateReport: drift when reported sha differs from what git expects', () => {
  const result = evaluateReport(
    { project: 'kos-personal', reportedSha: OTHER_SHA, reportedAt: 'now' },
    fakeExpected(REAL_SHA)
  );
  assert.equal(result.status, 'drift');
  assert.equal(result.expected.sha, REAL_SHA);
  assert.equal(result.reportedSha, OTHER_SHA);
});

test('evaluateReport: invalid — unknown project name is rejected, not silently trusted', () => {
  const result = evaluateReport(
    { project: 'not-a-real-project; rm -rf /', reportedSha: REAL_SHA, reportedAt: 'now' },
    fakeExpected(REAL_SHA)
  );
  assert.equal(result.status, 'invalid');
  assert.match(result.reason, /not a known project/);
});

test('evaluateReport: invalid — malformed sha is rejected before it reaches anything', () => {
  const result = evaluateReport(
    { project: 'kos-personal', reportedSha: 'not-a-sha', reportedAt: 'now' },
    fakeExpected(REAL_SHA)
  );
  assert.equal(result.status, 'invalid');
  assert.match(result.reason, /40-char hex/);
});

test('evaluateReport: invalid — a short (abbreviated) sha is rejected, full 40 chars required', () => {
  const result = evaluateReport(
    { project: 'kos-personal', reportedSha: REAL_SHA.slice(0, 7), reportedAt: 'now' },
    fakeExpected(REAL_SHA)
  );
  assert.equal(result.status, 'invalid');
});

test('evaluateReport: invalid — empty project or missing sha, not a crash', () => {
  assert.equal(evaluateReport({ project: '', reportedSha: REAL_SHA, reportedAt: 'now' }, fakeExpected(REAL_SHA)).status, 'invalid');
  assert.equal(evaluateReport({ project: 'kos-personal', reportedSha: '', reportedAt: 'now' }, fakeExpected(REAL_SHA)).status, 'invalid');
});

test('SHA_RE: sanity — matches exactly 40 lowercase hex chars, nothing else', () => {
  assert.ok(SHA_RE.test(REAL_SHA));
  assert.ok(!SHA_RE.test(REAL_SHA.toUpperCase()));
  assert.ok(!SHA_RE.test(REAL_SHA + 'a'));
});

// ── buildDriftIssueBody ──────────────────────────────────────────────────

test('buildDriftIssueBody: names both the expected and reported sha', () => {
  const body = buildDriftIssueBody({
    project: 'kos-personal',
    expected: { sha: REAL_SHA, committedAt: '2026-01-01T00:00:00Z', subject: 'a commit' },
    reportedSha: OTHER_SHA,
    reportedAt: '2026-01-02T00:00:00Z',
  });
  assert.match(body, new RegExp(REAL_SHA));
  assert.match(body, new RegExp(OTHER_SHA));
  // clasp 3.x: update-deployment promotes in place. The 2.x `clasp deploy -i`
  // this used to name is what update-deployment replaced, and create-deployment
  // would mint a new /exec URL instead.
  assert.match(body, /clasp update-deployment/);
  assert.doesNotMatch(body, /clasp deploy\b/);
});

// ── publishDriftStatus (fake fetch — no real GitHub calls) ──────────────

function fakeIssuesApi({ existingIssue = null } = {}) {
  const calls = [];
  let issue = existingIssue;
  const fetchImpl = async (url, opts = {}) => {
    calls.push({ url, method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null });
    if (opts.method === undefined || opts.method === 'GET') {
      return { ok: true, json: async () => (issue ? [issue] : []) };
    }
    if (opts.method === 'POST' && url.endsWith('/issues')) {
      issue = { number: 1, state: 'open', html_url: 'https://github.com/x/y/issues/1', title: JSON.parse(opts.body).title };
      return { ok: true, json: async () => issue };
    }
    if (opts.method === 'POST' && url.endsWith('/comments')) {
      return { ok: true, json: async () => ({}) };
    }
    if (opts.method === 'PATCH') {
      const patch = JSON.parse(opts.body);
      issue = { ...issue, ...patch };
      return { ok: true, json: async () => issue };
    }
    throw new Error(`unexpected call: ${opts.method} ${url}`);
  };
  return { fetchImpl, calls, getIssue: () => issue };
}

test('publishDriftStatus: drift + no existing issue → creates one', async () => {
  const api = fakeIssuesApi();
  const result = evaluateReport({ project: 'kos-personal', reportedSha: OTHER_SHA, reportedAt: 'now' }, fakeExpected(REAL_SHA));
  const pub = await publishDriftStatus('o', 'r', 'tok', result, { fetchImpl: api.fetchImpl });
  assert.equal(pub.action, 'created');
  assert.equal(api.getIssue().title, issueTitle('kos-personal'));
});

test('publishDriftStatus: drift + existing OPEN issue → updates it, does not create a second one', async () => {
  const api = fakeIssuesApi({ existingIssue: { number: 1, state: 'open', html_url: 'u', title: issueTitle('kos-personal') } });
  const result = evaluateReport({ project: 'kos-personal', reportedSha: OTHER_SHA, reportedAt: 'now' }, fakeExpected(REAL_SHA));
  const pub = await publishDriftStatus('o', 'r', 'tok', result, { fetchImpl: api.fetchImpl });
  assert.equal(pub.action, 'updated');
  assert.ok(!api.calls.some((c) => c.method === 'POST' && c.url.endsWith('/issues')));
});

test('publishDriftStatus: drift + existing CLOSED issue → reopens it', async () => {
  const api = fakeIssuesApi({ existingIssue: { number: 1, state: 'closed', html_url: 'u', title: issueTitle('kos-personal') } });
  const result = evaluateReport({ project: 'kos-personal', reportedSha: OTHER_SHA, reportedAt: 'now' }, fakeExpected(REAL_SHA));
  const pub = await publishDriftStatus('o', 'r', 'tok', result, { fetchImpl: api.fetchImpl });
  assert.equal(pub.action, 'reopened');
  assert.equal(api.getIssue().state, 'open');
});

test('publishDriftStatus: clean report + no existing issue → no-op, never creates a "clean" issue', async () => {
  const api = fakeIssuesApi();
  const result = evaluateReport({ project: 'kos-personal', reportedSha: REAL_SHA, reportedAt: 'now' }, fakeExpected(REAL_SHA));
  const pub = await publishDriftStatus('o', 'r', 'tok', result, { fetchImpl: api.fetchImpl });
  assert.equal(pub.action, 'none');
  assert.ok(!api.calls.some((c) => c.method === 'POST'));
});

test('publishDriftStatus: clean report + existing OPEN issue → closes it with a resolution comment', async () => {
  const api = fakeIssuesApi({ existingIssue: { number: 1, state: 'open', html_url: 'u', title: issueTitle('kos-personal') } });
  const result = evaluateReport({ project: 'kos-personal', reportedSha: REAL_SHA, reportedAt: 'now' }, fakeExpected(REAL_SHA));
  const pub = await publishDriftStatus('o', 'r', 'tok', result, { fetchImpl: api.fetchImpl });
  assert.equal(pub.action, 'closed');
  assert.equal(api.getIssue().state, 'closed');
  assert.ok(api.calls.some((c) => c.method === 'POST' && c.url.endsWith('/comments')));
});

test('publishDriftStatus: clean report + existing already-CLOSED issue → stays closed, no duplicate comment', async () => {
  const api = fakeIssuesApi({ existingIssue: { number: 1, state: 'closed', html_url: 'u', title: issueTitle('kos-personal'),
    body: 'Live project reported: `' + REAL_SHA + '`' } });
  const result = evaluateReport({ project: 'kos-personal', reportedSha: REAL_SHA, reportedAt: 'now' }, fakeExpected(REAL_SHA));
  const pub = await publishDriftStatus('o', 'r', 'tok', result, { fetchImpl: api.fetchImpl });
  assert.equal(pub.action, 'none');
});

test('evaluateReport: reportedAt keeps only a real timestamp, since it lands in an issue body', () => {
  const ok = evaluateReport({ project: 'kos-personal', reportedSha: OTHER_SHA,
    reportedAt: '2026-01-02T00:00:00Z' }, fakeExpected(REAL_SHA));
  assert.equal(ok.reportedAt, '2026-01-02T00:00:00.000Z');
  const hostile = evaluateReport({ project: 'kos-personal', reportedSha: OTHER_SHA,
    reportedAt: '@someone [click](https://evil.example)' }, fakeExpected(REAL_SHA));
  assert.equal(hostile.reportedAt, 'an unreported time');
  assert.doesNotMatch(buildDriftIssueBody(hostile), /@someone|evil\.example/);
});

// ── A later commit that contains the change is live too (2026-10-28) ───────
// run.js stamps a build with the commit its zip was cut from, which is
// usually after the project's own last change.

test('evaluateReport: a later commit that contains the expected one is a match; one main does not hold is drift', () => {
  const contains = (yes) => (inner, outer) => {
    assert.ok([[REAL_SHA, OTHER_SHA].join(), [OTHER_SHA, 'HEAD'].join()].includes([inner, outer].join()));
    return yes;
  };
  assert.equal(evaluateReport({ project: 'kos-personal', reportedSha: OTHER_SHA, reportedAt: 'now' },
    fakeExpected(REAL_SHA), contains(true)).status, 'match');
  assert.equal(evaluateReport({ project: 'kos-personal', reportedSha: OTHER_SHA, reportedAt: 'now' },
    fakeExpected(REAL_SHA), contains(false)).status, 'drift');
});

// Its own two-commit repo: CI's checkout of this one is shallow.
test('commitContains: a commit contains itself and its ancestors, not its descendants or an unknown commit', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contains-'));
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...a],
    { cwd: dir, encoding: 'utf8' }).trim();
  git('init', '-q');
  fs.writeFileSync(path.join(dir, 'a'), '1');
  git('add', 'a'); git('commit', '-qm', 'one');
  const parent = git('rev-parse', 'HEAD');
  fs.writeFileSync(path.join(dir, 'a'), '2');
  git('commit', '-qam', 'two');
  const head = git('rev-parse', 'HEAD');
  assert.equal(commitContains(head, head, dir), true);
  assert.equal(commitContains(parent, head, dir), true);
  assert.equal(commitContains(head, parent, dir), false);
  assert.equal(commitContains(parent, 'f'.repeat(40), dir), false);
});

// ── Merged code waiting for a push is not a failure ───────────────────────
// Between pushes every project is behind main, and its report comes every six
// hours: a red mark for that hides the ones that mean something.

const LIVE = OTHER_SHA, NEWER = 'c'.repeat(40);
// main: LIVE, then the project's change (REAL_SHA), then NEWER, which is HEAD.
const ORDER = [LIVE, REAL_SHA, NEWER];
const onMain = (inner, outer) => ORDER.includes(inner) && ORDER.indexOf(inner) <= (outer === 'HEAD' ? 2 : ORDER.indexOf(outer));
const reportOf = (sha, project = 'kos-personal') => evaluateReport({ project, reportedSha: sha, reportedAt: '2026-12-26T00:00:00Z' }, fakeExpected(REAL_SHA), onMain);
const issueOf = (project, sha, state = 'open') => ({ number: 7, state, html_url: 'u', title: issueTitle(project),
  body: buildDriftIssueBody({ ...reportOf(sha, project), project }) });

test('an earlier commit on main waits for a push: the issue says so in plain words, and the job stays green', async () => {
  const behind = reportOf(LIVE);
  assert.equal(behind.status, 'behind');
  assert.equal(reportOf(NEWER).status, 'match');
  assert.equal(reportOf('d'.repeat(40)).status, 'drift', 'not on main');
  const api = fakeIssuesApi();
  const pub = await publishDriftStatus('o', 'r', 'tok', behind, { fetchImpl: api.fetchImpl, containsFn: onMain });
  assert.equal(pub.action, 'created');
  assert.match(api.calls.at(-1).body.body, /merged changes that wait for a push\. Nothing is wrong with what is live/);
  assert.match(api.calls.at(-1).body.body, new RegExp('Live project reported: `' + LIVE + '`'), 'the line that says what is live');
  assert.equal(jobFails(behind, pub), false);
  assert.equal(jobFails(reportOf(NEWER)), false);
  assert.equal(jobFails(reportOf('d'.repeat(40))), true);
});

test('a push that carried a change to one project and not to this one is red, and names the other', async () => {
  const behind = reportOf(LIVE);
  assert.equal(leftBehindBy(behind, [issueOf('kos-personal', NEWER), issueOf('cas-ccps:central-ledger', LIVE)], onMain), null,
    'its own issue is not another project, and one just as far back says nothing');
  assert.equal(leftBehindBy(behind, [{ title: issueTitle('not-a-project'), body: issueOf('kos-personal', NEWER).body }, { title: 'x' }], onMain), null);
  const api = fakeIssuesApi({ existingIssue: issueOf('cas-ccps:central-ledger', NEWER, 'closed') });
  const pub = await publishDriftStatus('o', 'r', 'tok', behind, { fetchImpl: api.fetchImpl, containsFn: onMain });
  assert.deepEqual(pub.leftBehind, { project: 'cas-ccps:central-ledger', sha: NEWER });
  assert.match(api.calls.at(-1).body.body, /missed a push: \*\*cas-ccps:central-ledger\*\* is live at/);
  assert.equal(jobFails(behind, pub), true);
});

test('a current project\'s issue names the commit that is live, open or closed, and says it is current', async () => {
  for (const state of ['open', 'closed']) {
    const api = fakeIssuesApi({ existingIssue: issueOf('kos-personal', LIVE, state) });
    const pub = await publishDriftStatus('o', 'r', 'tok', reportOf(NEWER), { fetchImpl: api.fetchImpl, containsFn: onMain });
    assert.equal(pub.action, state === 'open' ? 'closed' : 'updated');
    assert.equal(api.getIssue().state, 'closed');
    assert.match(api.getIssue().body, /is current: what is live holds its latest merged change/);
    assert.match(api.getIssue().body, new RegExp('Live project reported: `' + NEWER + '`'));
    assert.equal(api.calls.some((c) => c.url.endsWith('/comments')), state === 'open', 'one comment, when it closes');
    const again = fakeIssuesApi({ existingIssue: api.getIssue() });
    await publishDriftStatus('o', 'r', 'tok', reportOf(NEWER), { fetchImpl: again.fetchImpl, containsFn: onMain });
    assert.deepEqual(again.calls.map((c) => c.method), ['GET'], 'the same report again writes nothing');
  }
});

// ── A retired project whose old code still reports ────────────────────────

const MATRIX = 'cas-ccps:teacher-matrix-sheet';

test('a retired project\'s report opens an issue that says what to delete, and the job stays green', async () => {
  const result = reportOf(LIVE, MATRIX);
  assert.equal(result.status, 'retired');
  assert.equal(evaluateReport({ project: 'constructor', reportedSha: LIVE }).status, 'invalid', 'not a name every object has');
  const api = fakeIssuesApi();
  const pub = await publishDriftStatus('o', 'r', 'tok', result, { fetchImpl: api.fetchImpl, containsFn: onMain });
  assert.equal(pub.action, 'created');
  assert.match(api.calls.at(-1).body.body, /retired on 2026-12-21, but its old code still runs/);
  assert.match(api.calls.at(-1).body.body, /delete `pollForNewDrafts`, `abandonStaleDrafts` and `reportDeployVersion`/);
  assert.equal(jobFails(result, pub), false);
});

test('a retired project is not in the project map', () => {
  const { knownProjectNames } = require('../../tools/deploy-drift/expected-marker.js');
  for (const name of Object.keys(RETIRED)) assert.ok(!knownProjectNames().includes(name), name);
});

// ── Two issues for one project ────────────────────────────────────────────

test('trackedIssue: the oldest open one, else the one closed last', () => {
  const at = (number, state, closed_at = null) => ({ number, state, closed_at, title: 'T' });
  const pick = (...issues) => trackedIssue([{ number: 1, state: 'open', title: 'other' }, ...issues], 'T');
  assert.equal(pick().existing, null);
  assert.equal(pick(at(9, 'open'), at(4, 'closed')).existing.number, 9);
  const [early, late] = ['2026-10-22T00:00:00Z', '2026-12-01T00:00:00Z'];
  assert.equal(pick(at(9, 'closed', early), at(4, 'closed', late)).existing.number, 4, '9 was closed as a duplicate of 4');
  assert.equal(pick(at(9, 'closed', late), at(4, 'closed', early)).existing.number, 9);
  const two = pick(at(9, 'open'), at(4, 'open'));
  assert.deepEqual([two.existing.number, two.extras.map((i) => i.number)], [4, [9]]);
});

test('publishDriftStatus: a second open issue for the project is closed as a duplicate', async () => {
  const calls = [];
  const fetchImpl = async (url, opts = {}) => {
    calls.push([opts.method || 'GET', url.split('/issues')[1].split('?')[0], opts.body ? JSON.parse(opts.body) : null]);
    return { ok: true, json: async () => [{ ...issueOf('kos-personal', LIVE), number: 9 }, { ...issueOf('kos-personal', LIVE), number: 4 }] };
  };
  const pub = await publishDriftStatus('o', 'r', 'tok', reportOf(LIVE), { fetchImpl, containsFn: onMain });
  assert.equal(pub.action, 'updated');
  assert.deepEqual(calls.map((c) => c.slice(0, 2)), [['GET', ''], ['POST', '/9/comments'], ['PATCH', '/9'], ['PATCH', '/4']]);
  assert.match(calls[1][2].body, /Duplicate of #4/);
  assert.deepEqual(calls[2][2], { state: 'closed' });
});
