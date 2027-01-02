'use strict';
// Every action a workflow uses is pinned to a commit, with its version in a
// comment (SPRINTS_2027-01, 5.19; Resilience H1): a tag can be moved to
// other code, a commit can't. Dependabot (.github/dependabot.yml) proposes
// the updates, and keeps the comment in step. Local actions (./…) and
// commented-out examples are left alone.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', '..', '.github', 'workflows');

test('every uses: in .github/workflows is a 40-character commit with its version in a comment', () => {
  const bad = [];
  let seen = 0;
  fs.readdirSync(DIR).filter((f) => /\.ya?ml$/.test(f)).forEach((f) => {
    fs.readFileSync(path.join(DIR, f), 'utf8').split('\n').forEach((line, i) => {
      const m = /^\s*(?:-\s*)?uses:\s*(\S+)(.*)$/.exec(line);
      if (!m || m[1].startsWith('./')) return;
      seen++;
      if (!/@[0-9a-f]{40}$/.test(m[1]) || !/^\s+#\s*v\d/.test(m[2])) bad.push(f + ':' + (i + 1) + ' ' + line.trim());
    });
  });
  assert.ok(seen > 0, 'found the workflows');
  assert.deepEqual(bad, []);
});

test('Dependabot proposes the actions\' updates', () => {
  const cfg = fs.readFileSync(path.join(DIR, '..', 'dependabot.yml'), 'utf8');
  assert.match(cfg, /package-ecosystem:\s*"github-actions"/);
});

test('the code scan\'s steps are at one version, and Dependabot updates them together', () => {
  const pins = fs.readFileSync(path.join(DIR, 'codeql.yml'), 'utf8').match(/github\/codeql-action\/\w+@\S+ # \S+/g).map((p) => p.split('@')[1]);
  assert.ok(pins.length >= 2, 'found its steps');
  assert.equal(new Set(pins).size, 1, pins.join('\n'));
  const cfg = fs.readFileSync(path.join(DIR, '..', 'dependabot.yml'), 'utf8');
  assert.match(cfg.slice(cfg.indexOf('"github-actions"')), /groups:[\s\S]*patterns: \["github\/codeql-action\*"\]/);
});
