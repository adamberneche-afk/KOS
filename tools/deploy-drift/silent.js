#!/usr/bin/env node
// =============================================================================
// deploy-drift/silent — which projects have stopped telling us what is live?
//
// check.js only runs when a project reports, so one that never does looks the
// same as one that is current. Once a day this reads the last two days of
// `.github/workflows/deploy-drift.yml` runs, whose names carry the project
// (the workflow's `run-name`), and keeps one pinned issue listing every
// project in project-map.json that sent nothing. It also closes a retired
// project's issue once its old code has stopped reporting.
//
// The job is green either way: the issue is the notice. An edit to an issue
// sends no email, so a project that newly goes quiet is also a comment.
//
// A run's name is untrusted, like the payload it came from: it is only ever
// compared with the known names, never written anywhere.
//
// Usage: node tools/deploy-drift/silent.js   (needs GITHUB_TOKEN and
// GITHUB_REPOSITORY, both provided by GitHub Actions)
// =============================================================================

const { knownProjectNames } = require('./expected-marker.js');
const { callGitHub, issuesApi, trackedIssue, closeExtras, openOrUpdate, issueTitle, GITHUB_API, RETIRED } = require('./check.js');

const WINDOW_HOURS = 48; // a project reports every 6 hours
const MAX_PAGES = 5;     // 9 projects send about 72 reports in the window
const RUN_NAME = 'Deploy drift: '; // the workflow's run-name, before the project
const SILENT_TITLE = issueTitle('projects that send no report');

// Each run name -> who reported. `unnamed` counts runs from before the
// workflow named them: while one is in the window, silence can't be judged.
function whoReported(titles) {
  const named = titles.filter((t) => t.startsWith(RUN_NAME)).map((t) => t.slice(RUN_NAME.length));
  return { reported: new Set(named), unnamed: titles.length - named.length };
}

function buildSilentIssueBody(silent) {
  return [
    'These projects sent no version report in the last two days, so nothing here can tell whether their latest code is live:',
    '',
    ...silent.map((name) => `- **${name}**`),
    '',
    'For each, open its Apps Script project, run `reportDeployVersion` and read the log. ' +
      'The steps are in tools/deploy-drift/README.md, "A project that sends no report". ' +
      'If every project is listed, the GitHub token they share has probably expired.',
    '',
    'This closes itself the day after all of them have reported.',
    '',
    `_Last checked: ${new Date().toISOString()}_`,
  ].join('\n');
}

const silentIn = (issue) => [...String((issue && issue.body) || '').matchAll(/^- \*\*([^*]+)\*\*$/gm)].map((m) => m[1]);

async function recentRunTitles(owner, repo, token, now, fetchImpl) {
  const since = new Date(now - WINDOW_HOURS * 3600 * 1000).toISOString().replace(/\.\d+Z$/, 'Z');
  const titles = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = `${GITHUB_API}/repos/${owner}/${repo}/actions/workflows/deploy-drift.yml/runs` +
      `?event=repository_dispatch&created=${encodeURIComponent('>=' + since)}&per_page=100&page=${page}`;
    const runs = (await callGitHub(fetchImpl, token, 'GET', url, null, 'list runs')).workflow_runs;
    titles.push(...runs.map((run) => String(run.display_title || '')));
    if (runs.length < 100) break;
  }
  return titles;
}

async function checkSilence(owner, repo, token, { fetchImpl = fetch, now = Date.now() } = {}) {
  const { reported, unnamed } = whoReported(await recentRunTitles(owner, repo, token, now, fetchImpl));
  if (unnamed) return { action: 'waiting', unnamed, silent: [] };

  const api = issuesApi(owner, repo, token, fetchImpl);
  const issues = await api.list();
  // With no report from any project, the token they share is the likely cause,
  // and a retired project's quiet says nothing about its old code.
  const anyReport = knownProjectNames().some((name) => reported.has(name));
  for (const name of Object.keys(RETIRED).filter((n) => anyReport && !reported.has(n))) {
    const { existing } = trackedIssue(issues, issueTitle(name));
    if (!existing || existing.state !== 'open') continue;
    await api.comment(existing.number, 'Resolved: no report for two days, so its old code has stopped.');
    await api.update(existing.number, { state: 'closed' });
  }

  const silent = knownProjectNames().filter((name) => !reported.has(name));
  const tracked = trackedIssue(issues, SILENT_TITLE);
  const { existing } = tracked;
  await closeExtras(api, tracked);
  const isOpen = !!existing && existing.state === 'open';
  if (!silent.length) {
    if (!isOpen) return { action: 'none', silent };
    await api.comment(existing.number, 'Resolved: every project has reported in the last two days.');
    await api.update(existing.number, { state: 'closed' });
    return { action: 'closed', silent };
  }
  const newly = silent.filter((name) => !silentIn(existing).includes(name));
  const done = await openOrUpdate(api, existing, SILENT_TITLE, buildSilentIssueBody(silent));
  if (isOpen && newly.length) await api.comment(existing.number, `Also quiet for two days now: ${newly.join(', ')}.`);
  return { ...done, silent };
}

async function main() {
  const [owner, repo] = (process.env.GITHUB_REPOSITORY || '').split('/');
  const token = process.env.GITHUB_TOKEN;
  if (!owner || !repo || !token) throw new Error('GITHUB_REPOSITORY and GITHUB_TOKEN are needed');
  const result = await checkSilence(owner, repo, token);
  if (result.action === 'waiting') {
    console.log(`Not judged: ${result.unnamed} report(s) in the last two days are from before the workflow named its runs.`);
    return;
  }
  console.log(result.silent.length ? `No report in two days: ${result.silent.join(', ')}` : 'Every project has reported in the last two days.');
  console.log(`Issue ${result.action}${result.issueUrl ? ': ' + result.issueUrl : ''}`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('deploy-drift silent check failed:', err);
    process.exitCode = 1;
  });
}

module.exports = { checkSilence, whoReported, buildSilentIssueBody, SILENT_TITLE, RUN_NAME };
