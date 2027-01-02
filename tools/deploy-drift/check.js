#!/usr/bin/env node
// =============================================================================
// deploy-drift/check — reacts to one GAS project's self-reported version
// marker (delivered as a `repository_dispatch` payload,
// `.github/workflows/deploy-drift.yml`) by comparing it against what git
// currently expects (`tools/deploy-drift/expected-marker.js`), then opening,
// updating, or closing a single pinned per-project tracking issue.
//
// The job is red only when something is wrong: what is live isn't a commit
// on main, or a push carried a change to another project and not to this
// one, or the report itself is malformed. Merged code that waits for the
// next push is the usual state between pushes: the issue says so, and the
// job stays green. A project that sends nothing is silent.js's to find.
//
// Why a GAS project reports itself instead of this repo polling it: see
// meta/PROCESS_HARDENING_SPRINT.md's Phase 3 "Decision reached" section.
// The short version — `access: MYSELF`/`DOMAIN` web apps sit behind
// Google's own sign-in wall, so an external poll never even reaches their
// code, and 6 of the 9 GAS projects have no web app at all to poll. GAS
// already runs as a trusted context for itself, so it can call OUT with no
// credential beyond a narrowly-scoped GitHub token it holds — flipping the
// direction avoids the wall entirely instead of trying to get a login
// past it.
//
// The payload driving this is UNTRUSTED input the moment the reporting
// token could ever leak (see the threat-model discussion in the sprint
// doc) — `project` is validated against the real project list and `sha`
// against a strict hex-40 pattern before either is used for anything,
// including being written into an issue body.
//
// Same "pinned issue, update in place, reopen if a human closed it"
// pattern tools/watchdog/check.js already uses (which itself notes that
// shape already exists a third time in the hub's own
// health-report.js/watchdog.js) — a fourth small instance of a
// well-understood pattern, not a new one; not extracted into a shared
// helper here to avoid touching an already-shipped, separately-tested tool
// for a ~20-line saving.
// =============================================================================

const { expectedMarkerForProject, knownProjectNames } = require('./expected-marker.js');
const path = require('path');
const { execFileSync } = require('child_process');

const REPO_ROOT = path.resolve(__dirname, '..', '..');

const GITHUB_API = 'https://api.github.com';
const SHA_RE = /^[0-9a-f]{40}$/;

// Projects no longer in project-map.json whose old code still runs in Google
// and reports. Its issue says how to stop it; the job stays green. Delete the
// entry once the issue has closed.
const RETIRED = {
  'cas-ccps:teacher-matrix-sheet': {
    since: '2026-12-21',
    stop: 'In each Teacher Matrix sheet, the MASTER included: Extensions › Apps Script › Triggers, delete ' +
      '`pollForNewDrafts`, `abandonStaleDrafts` and `reportDeployVersion`. Only there: the other projects need ' +
      'their own `reportDeployVersion`. Leave the sheets.',
  },
};

function githubHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

function issueLabel() {
  return 'kos-deploy-drift';
}
function issueTitle(project) {
  return `Deploy drift: ${project}`;
}

// True when `reported` is a commit in this repo's history that contains
// `expected` (expected is reported, or an ancestor of it). False for an
// unknown commit, an older one, or any git error.
function commitContains(expected, reported, cwd = REPO_ROOT) {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', expected, reported],
      { cwd, stdio: 'ignore' });
    return true;
  } catch (e) {
    return false;
  }
}

// No network. Given a self-report and a way to look up what git expects,
// decides what happened. Split out from main() so this is testable with a
// fake `expectedMarkerFn` (and `containsFn`) instead of the git-backed ones.
//
// A match is the project's own latest commit, as stamp.js writes, or since
// 2026-10-28 any later commit that contains it: run.js stamps a build with
// the commit its zip was cut from (tools/clasp-sync/run.js, stampBuild).
// An older commit on main (HEAD: the job checks out main) is behind: merged
// code waits for a push. One main doesn't hold is drift.
function evaluateReport({ project, reportedSha, reportedAt }, expectedMarkerFn = expectedMarkerForProject,
  containsFn = commitContains) {
  const retired = Object.hasOwn(RETIRED, project);
  if (!project || !(retired || knownProjectNames().includes(project))) {
    return { status: 'invalid', reason: `"${project}" is not a known project (see tools/gas-lint/project-map.json)` };
  }
  if (!reportedSha || !SHA_RE.test(reportedSha)) {
    return { status: 'invalid', reason: `reported sha "${reportedSha}" is not a 40-char hex commit SHA` };
  }

  // reportedAt is untrusted payload text that ends up in an issue body, like
  // project and sha (both validated above). Keep only a real timestamp, in
  // one canonical form, so it can't carry Markdown or @mentions.
  const at = Date.parse(reportedAt);
  reportedAt = Number.isNaN(at) ? 'an unreported time' : new Date(at).toISOString();

  if (retired) return { status: 'retired', project, reportedSha, reportedAt };

  const expected = expectedMarkerFn(project);
  if (!expected.sha) {
    return { status: 'invalid', reason: `git has no commit history for project "${project}"'s files` };
  }

  const status = expected.sha === reportedSha || containsFn(expected.sha, reportedSha) ? 'match'
    : containsFn(reportedSha, 'HEAD') ? 'behind' : 'drift';
  return { status, project, expected, reportedSha, reportedAt };
}

// The commit an issue's body says is live, or ''.
function reportedIn(issue) {
  const m = /Live project reported: `([0-9a-f]{40})`/.exec((issue && issue.body) || '');
  return m ? m[1] : '';
}

// Another project whose live commit already holds this one's merged change:
// the push that carried it there missed this project. { project, sha }, or
// null. Read from the other projects' tracking issues.
function leftBehindBy(result, issues, containsFn = commitContains) {
  const found = issues.map((issue) => ({ project: String(issue.title || '').replace(issueTitle(''), ''), sha: reportedIn(issue) }))
    .find((o) => o.sha && o.project !== result.project && knownProjectNames().includes(o.project) &&
      containsFn(result.expected.sha, o.sha));
  return found || null;
}

function buildDriftIssueBody({ status, project, expected, reportedSha, reportedAt, leftBehind }) {
  const checked = `_Last checked: ${new Date().toISOString()}_`;
  const live = `- Live project reported: \`${reportedSha}\` as of ${reportedAt}`;
  if (status === 'match') return [`**${project}** is current: what is live holds its latest merged change.`, '', live, '', checked].join('\n');
  if (status === 'retired') {
    return [
      `**${project}** was retired on ${RETIRED[project].since}, but its old code still runs in Google: it sent this report.`,
      '', live, '', RETIRED[project].stop, '',
      'This closes itself once no report has come for two days.',
      '', checked,
    ].join('\n');
  }
  const latest = `\`${expected.sha}\` (${expected.subject}, ${expected.committedAt})`;
  if (status === 'behind' && !leftBehind) {
    return [
      `**${project}** has merged changes that wait for a push. Nothing is wrong with what is live: it is an earlier commit on main.`,
      '', `- Latest merged change: ${latest}`, live, '',
      'The next `node run.js --latest` carries it, and this closes itself on the project\'s next scheduled report.',
      '', checked,
    ].join('\n');
  }
  return [
    leftBehind ? `**${project}** missed a push: **${leftBehind.project}** is live at \`${leftBehind.sha}\`, which holds this project's latest change, but this project still runs an earlier commit.`
      : `**${project}** self-reported a version that isn't a commit on main.`,
    '',
    `- Git expects: ${latest}, or any later commit that contains it`,
    live,
    '',
    'This usually means either a `clasp push` didn\'t fully land, or the code was ' +
      'pushed but never promoted to the live deployment (`clasp version`, then ' +
      '`clasp update-deployment <id> --versionNumber <n>` — see ' +
      'tools/clasp-sync/DEPLOYMENT_RUNBOOK.md §3.5-3.6). Push and/or promote the ' +
      'deployment, then this closes itself on the project\'s next scheduled report.',
    '',
    checked,
  ].join('\n');
}

// One GitHub API call that must succeed; `what` names it when it doesn't.
async function callGitHub(fetchImpl, token, method, url, payload, what) {
  const res = await fetchImpl(url, method === 'GET' ? { headers: githubHeaders(token) } : {
    method,
    headers: { ...githubHeaders(token), 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`could not ${what}: HTTP ${res.status}`);
  return res.json();
}

// The issues of this check, and the three things done to one.
function issuesApi(owner, repo, token, fetchImpl) {
  const url = `${GITHUB_API}/repos/${owner}/${repo}/issues`;
  return {
    list: () => callGitHub(fetchImpl, token, 'GET', `${url}?labels=${encodeURIComponent(issueLabel())}&state=all&per_page=100`, null, 'list issues'),
    create: (title, body) => callGitHub(fetchImpl, token, 'POST', url, { title, body, labels: [issueLabel()] }, 'create issue'),
    update: (number, patch) => callGitHub(fetchImpl, token, 'PATCH', `${url}/${number}`, patch, `update issue #${number}`),
    comment: (number, body) => callGitHub(fetchImpl, token, 'POST', `${url}/${number}/comments`, { body }, `comment on issue #${number}`),
  };
}

// The issue that tracks `title`: the oldest open one, else the one closed last
// (a duplicate is closed while the original stays open), else null. `extras`
// are other open ones with the same title.
function trackedIssue(issues, title) {
  const all = issues.filter((issue) => issue.title === title).sort((a, b) => a.number - b.number);
  const open = all.filter((issue) => issue.state === 'open');
  const closedAt = (issue) => Date.parse(issue.closed_at) || 0;
  const lastClosed = all.filter((issue) => issue.state !== 'open').sort((a, b) => closedAt(a) - closedAt(b)).pop();
  return { existing: open[0] || lastClosed || null, extras: open.slice(1) };
}

// GitHub's list has missed an existing issue (2026-10-22), and a second was
// opened. Only one is kept up to date, so any other open one never closes.
async function closeExtras(api, { existing, extras }) {
  for (const extra of extras) {
    await api.comment(extra.number, `Duplicate of #${existing.number}, which tracks this.`);
    await api.update(extra.number, { state: 'closed' });
  }
}

// Opens the issue for `title`, or updates it, reopening a closed one.
async function openOrUpdate(api, existing, title, body) {
  if (!existing) return { action: 'created', issueUrl: (await api.create(title, body)).html_url };
  const wasClosed = existing.state === 'closed';
  await api.update(existing.number, wasClosed ? { body, state: 'open' } : { body });
  return { action: wasClosed ? 'reopened' : 'updated', issueUrl: existing.html_url };
}

// Opens/updates the pinned issue when a project is behind, has drifted or is
// retired; closes it (with a resolution comment) if it's currently open and
// this report is clean. A clean report also keeps a closed issue's live commit
// current, which is how leftBehindBy() knows what a push carried. Never creates
// an issue for a clean report — a project that has never drifted should
// never have a tracking issue at all.
async function publishDriftStatus(owner, repo, token, result, { fetchImpl = fetch, containsFn = commitContains } = {}) {
  const api = issuesApi(owner, repo, token, fetchImpl);
  const issues = await api.list();
  const tracked = trackedIssue(issues, issueTitle(result.project));
  const { existing } = tracked;
  await closeExtras(api, tracked);

  if (result.status !== 'match') {
    const leftBehind = result.status === 'behind' ? leftBehindBy(result, issues, containsFn) : null;
    const done = await openOrUpdate(api, existing, issueTitle(result.project), buildDriftIssueBody({ ...result, leftBehind }));
    return { ...done, leftBehind };
  }

  // Clean report — only act if there's an OPEN issue to close, or a closed
  // one that names an older live commit.
  const wasOpen = !!existing && existing.state === 'open';
  if (wasOpen || (existing && reportedIn(existing) !== result.reportedSha)) {
    if (wasOpen) await api.comment(existing.number, `Resolved: \`${result.expected.sha}\` reported as live as of ${result.reportedAt}.`);
    await api.update(existing.number, { state: 'closed', body: buildDriftIssueBody(result) });
    return { action: wasOpen ? 'closed' : 'updated', issueUrl: existing.html_url };
  }
  return { action: 'none', issueUrl: existing ? existing.html_url : null };
}

// Whether the job goes red: something is wrong with what is live, or a push
// missed this project. Merged code that waits for a push is neither, and
// neither is a retired project's report.
function jobFails(result, published = {}) {
  return result.status === 'drift' || !!published.leftBehind;
}

async function main() {
  const report = {
    project: process.env.DEPLOY_DRIFT_PROJECT || '',
    reportedSha: process.env.DEPLOY_DRIFT_SHA || '',
    reportedAt: process.env.DEPLOY_DRIFT_REPORTED_AT || new Date().toISOString(),
  };

  const result = evaluateReport(report);
  console.log(JSON.stringify(result, null, 2));

  if (result.status === 'invalid') {
    console.error(`Rejected report: ${result.reason}`);
    process.exitCode = 1;
    return;
  }

  const [owner, repo] = (process.env.GITHUB_REPOSITORY || '').split('/');
  const token = process.env.GITHUB_TOKEN;
  if (!owner || !repo || !token) {
    console.log('GITHUB_REPOSITORY/GITHUB_TOKEN not set — skipping issue publish (local run).');
    process.exitCode = jobFails(result) ? 1 : 0;
    return;
  }

  const publishResult = await publishDriftStatus(owner, repo, token, result);
  console.log(`Issue ${publishResult.action}${publishResult.issueUrl ? ': ' + publishResult.issueUrl : ''}`);
  if (publishResult.leftBehind) console.error(`A push missed this project: ${publishResult.leftBehind.project} is live at a commit that holds its latest change.`);
  process.exitCode = jobFails(result, publishResult) ? 1 : 0;
}

if (require.main === module) {
  main().catch((err) => {
    console.error('deploy-drift check failed:', err);
    process.exitCode = 1;
  });
}

module.exports = {
  evaluateReport,
  buildDriftIssueBody,
  leftBehindBy,
  jobFails,
  publishDriftStatus,
  issueTitle,
  issueLabel,
  commitContains,
  callGitHub,
  issuesApi,
  trackedIssue,
  closeExtras,
  openOrUpdate,
  GITHUB_API,
  RETIRED,
  SHA_RE,
};
