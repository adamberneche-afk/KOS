'use strict';
// gas-lint's outbound-host check (SPRINTS_2027-02 9.1): every UrlFetchApp
// call in a deployed file goes to a host listed for that file, with why it
// carries no student text. An unlisted host fails, a listed one passes, a URL
// built at run time fails with its line until listed, an entry without a
// reason or without a call fails; the repo's own list matches the code, and
// no deployed file reaches the Gemini API. Synthetic sources apart from the
// last two tests.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { findOutboundFetches, evaluateOutboundFetches } = require('../../tools/gas-lint/check.js');

const ROOT = path.join(__dirname, '..', '..');
const ALLOW = require('../../tools/gas-lint/outbound-hosts-allow.json');
const MAP = require('../../tools/gas-lint/project-map.json');

test('a literal URL gives its host; a computed one gives its argument; comments and strings are ignored', () => {
  const src = [
    "UrlFetchApp.fetch('https://api.github.com/repos/x/dispatches', { method: 'post' });",
    'const r = UrlFetchApp.fetch(',
    '  "https://Example.org?q=1");',
    'UrlFetchApp.fetch(base + "/" + encodeURIComponent(topic), opts);',
    '// UrlFetchApp.fetch("https://evil.example/") in a comment',
    'const s = "UrlFetchApp.fetch(\'https://evil.example/\')";',
    'UrlFetchApp.fetchAll(requests);',
    'UrlFetchApp.fetch(`https://${host}/x`);',
  ].join('\n');
  assert.deepEqual(findOutboundFetches(src).map((c) => [c.line, c.host, c.expr]), [
    [1, 'api.github.com', "'https://api.github.com/repos/x/dispatches'"],
    [2, 'example.org', '"https://Example.org?q=1"'],
    [4, null, 'base + "/" + encodeURIComponent(topic)'],
    [7, null, 'requests'],
    [8, null, '`https://${host}/x`'],
  ]);
});

test('an unlisted host fails, a listed one passes, a computed URL fails with its line until listed', () => {
  const files = [{ path: 'a.js', src: [
    "UrlFetchApp.fetch('https://api.github.com/x');",
    "UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/m:generateContent?key=' + k);",
    'UrlFetchApp.fetch(url, {});',
  ].join('\n') }];
  const allow = { 'a.js': { 'api.github.com': { why: 'the deploy report: a commit and a time' } } };
  const r = evaluateOutboundFetches(files, allow);
  assert.deepEqual(r.unlisted.map((u) => [u.line, u.host || u.expr]), [[2, 'generativelanguage.googleapis.com'], [3, 'url']]);
  assert.deepEqual(r.stale, []);
  assert.deepEqual(r.noReason, []);

  allow['a.js'].url = { host: 'chat.googleapis.com', why: 'counts to the operator\'s Chat space' };
  allow['a.js']['generativelanguage.googleapis.com'] = { why: 'listed' };
  assert.deepEqual(evaluateOutboundFetches(files, allow).unlisted, []);
});

test('an entry without a reason fails, and so does one with no call left', () => {
  const files = [{ path: 'a.js', src: "UrlFetchApp.fetch('https://api.github.com/x');" }];
  const r = evaluateOutboundFetches(files, {
    'a.js': { 'api.github.com': { why: '  ' }, 'ntfy.sh': { why: 'an old push' } },
    'gone.js': { url: { host: 'x', why: 'a deleted file' } },
    _comment: 'ignored',
  });
  assert.deepEqual(r.noReason, [{ file: 'a.js', key: 'api.github.com' }]);
  assert.deepEqual(r.stale, [{ file: 'a.js', key: 'ntfy.sh' }, { file: 'gone.js', key: 'url' }]);
});

function deployedFiles() {
  const paths = new Set();
  for (const [name, def] of Object.entries(MAP)) {
    if (name.startsWith('_')) continue;
    (def.files || []).filter((f) => /\.(js|gs)$/.test(f) && fs.existsSync(path.join(ROOT, f))).forEach((f) => paths.add(f));
  }
  return [...paths].sort().map((f) => ({ path: f, src: fs.readFileSync(path.join(ROOT, f), 'utf8') }));
}

test('the repo\'s list matches its code: every call listed, every entry used, each with a reason and a host', () => {
  const r = evaluateOutboundFetches(deployedFiles(), ALLOW);
  assert.deepEqual(r, { unlisted: [], stale: [], noReason: [] });
  for (const [file, listed] of Object.entries(ALLOW)) {
    if (file.startsWith('_')) continue;
    for (const [key, e] of Object.entries(listed)) {
      const host = e.host || key;
      assert.ok(host && /^[a-z0-9.-]+\.[a-z]+$/.test(host), file + ' "' + key + '" names the host it reaches');
    }
  }
});

test('no deployed file reaches a model API: CAS has one model route, Studio inside Workspace', () => {
  const MODEL_HOSTS = /generativelanguage\.googleapis\.com|aiplatform\.googleapis\.com|api\.openai\.com|api\.anthropic\.com/;
  const hits = deployedFiles().filter((f) => MODEL_HOSTS.test(f.src)).map((f) => f.path);
  assert.deepEqual(hits, []);
  for (const listed of Object.values(ALLOW)) {
    if (typeof listed !== 'object') continue;
    for (const [key, e] of Object.entries(listed)) assert.doesNotMatch(key + ' ' + (e.host || ''), MODEL_HOSTS);
  }
});
