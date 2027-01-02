'use strict';
// tools/deploy-drift/silent.js: which projects sent no version report. Against
// a fake GitHub that keeps its issues, so a second day sees the first's.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { checkSilence, whoReported, SILENT_TITLE, RUN_NAME } = require('../../tools/deploy-drift/silent.js');
const { issueTitle, RETIRED } = require('../../tools/deploy-drift/check.js');
const { knownProjectNames } = require('../../tools/deploy-drift/expected-marker.js');

const ALL = knownProjectNames();
const NOW = Date.parse('2026-12-29T12:00:00Z');
const RETIRED_NAME = Object.keys(RETIRED)[0];

function fakeGitHub(issues = []) {
  const gh = { issues, comments: [], urls: [], titles: [] };
  gh.fetchImpl = async (url, opts = {}) => {
    gh.urls.push(url);
    const ok = (body) => ({ ok: true, json: async () => body });
    const payload = opts.body ? JSON.parse(opts.body) : null;
    const number = Number((/issues\/(\d+)/.exec(url) || [])[1]);
    if (url.includes('/runs?')) {
      const page = Number(/&page=(\d+)/.exec(url)[1]);
      return ok({ workflow_runs: gh.titles.slice((page - 1) * 100, page * 100).map((t) => ({ display_title: t })) });
    }
    if (url.endsWith('/comments')) { gh.comments.push([number, payload.body]); return ok({}); }
    if (opts.method === 'PATCH') return ok(Object.assign(gh.issues.find((i) => i.number === number), payload));
    if (opts.method === 'POST') {
      const made = { number: 100 + gh.issues.length, state: 'open', html_url: 'u', ...payload };
      gh.issues.push(made);
      return ok(made);
    }
    return ok(gh.issues);
  };
  gh.day = (names) => {
    gh.titles = names.map((n) => RUN_NAME + n);
    return checkSilence('o', 'r', 'tok', { fetchImpl: gh.fetchImpl, now: NOW });
  };
  return gh;
}
const without = (...names) => ALL.filter((n) => !names.includes(n));

test('a quiet project opens one issue; a second one joins it with a comment; it closes when all report', async () => {
  const gh = fakeGitHub();
  assert.equal((await gh.day(ALL)).action, 'none', 'nobody quiet, no issue');
  assert.deepEqual((await gh.day(without('leader-hub:app'))).silent, ['leader-hub:app']);
  assert.equal(gh.issues.length, 1);
  assert.equal(gh.issues[0].title, SILENT_TITLE);
  assert.match(gh.issues[0].body, /^- \*\*leader-hub:app\*\*$/m);

  assert.equal((await gh.day(without('leader-hub:app'))).action, 'updated');
  assert.equal(gh.comments.length, 0, 'the same one again says nothing new');

  await gh.day(without('leader-hub:app', 'kos-personal'));
  assert.equal(gh.comments.length, 1);
  assert.match(gh.comments[0][1], /Also quiet for two days now: kos-personal\./);

  assert.equal((await gh.day(ALL)).action, 'closed');
  assert.equal(gh.issues[0].state, 'closed');
  assert.equal((await gh.day(without('kos-personal'))).action, 'reopened');
  assert.equal(gh.issues.length, 1, 'one issue throughout');
});

test('a retired project\'s issue stays while its old code reports, and closes once it stops', async () => {
  const gh = fakeGitHub([{ number: 5, state: 'open', html_url: 'u', title: issueTitle(RETIRED_NAME), body: '' }]);
  await gh.day([...ALL, RETIRED_NAME]);
  assert.equal(gh.issues[0].state, 'open');
  await gh.day([]);
  assert.equal(gh.issues[0].state, 'open', 'nobody reported: the shared token, not the old code');
  const quiet = await gh.day(ALL);
  assert.equal(gh.issues[0].state, 'closed');
  assert.deepEqual(quiet.silent, [], 'a retired project is meant to be quiet');
});

test('runs from before the workflow named them: silence is not judged, and nothing is written', async () => {
  const gh = fakeGitHub();
  gh.titles = [RUN_NAME + 'kos-personal', 'gas-version-report'];
  const result = await checkSilence('o', 'r', 'tok', { fetchImpl: gh.fetchImpl, now: NOW });
  assert.deepEqual([result.action, result.unnamed, gh.issues.length], ['waiting', 1, 0]);
});

test('it reads two days of reports, past the first page', async () => {
  const gh = fakeGitHub();
  const result = await gh.day([...Array(100).fill('kos-personal'), ...ALL]);
  assert.deepEqual(result.silent, []);
  assert.match(decodeURIComponent(gh.urls[0]), /event=repository_dispatch&created=>=2026-12-27T12:00:00Z&/);
  assert.match(gh.urls[1], /&page=2$/);
});

test('a hostile run name is compared, never written', async () => {
  const gh = fakeGitHub();
  await gh.day([...without('kos-personal'), '@someone **kos-personal**']);
  assert.doesNotMatch(gh.issues[0].body, /@someone/);
  assert.equal(whoReported(['x']).unnamed, 1);
});

test('the workflow names its runs the way this reads them, and runs this daily', () => {
  const yml = fs.readFileSync(path.join(__dirname, '../../.github/workflows/deploy-drift.yml'), 'utf8');
  assert.ok(yml.includes(`run-name: "${RUN_NAME}\${{ github.event.client_payload.project ||`), 'run-name');
  assert.match(yml, /schedule:\n\s+- cron:/);
  assert.match(yml, /run: node tools\/deploy-drift\/silent\.js/);
});
