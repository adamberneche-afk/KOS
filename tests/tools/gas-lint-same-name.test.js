'use strict';
// gas-lint's same-name check: Apps Script names a project's files without
// their extension, so a .js and a .html with one name can't both be pushed
// (80b_WarmUpPointsPanel, 2026-11-30: the Teacher Dashboard's push failed).

const test = require('node:test');
const assert = require('node:assert/strict');
const { findSameNames } = require('../../tools/gas-lint/check.js');
const PROJECT_MAP = require('../../tools/gas-lint/project-map.json');

test('a script and a page with one name clash; different names, or the same name in two projects, do not', () => {
  assert.deepEqual(findSameNames(['s/80b_Panel.js', 's/80b_Panel.html', 's/81_Card.js', 's/81_CardPage.html']),
    [{ name: '80b_Panel', files: ['s/80b_Panel.js', 's/80b_Panel.html'] }]);
  assert.deepEqual(findSameNames(['s/Code.gs', 's/page.html']), []);
  // A course file is pushed as <name>.html (project-map.json's "data" list).
  assert.deepEqual(findSameNames(['s/Registry.js', 'data/Registry.csv']).map((c) => c.name), ['Registry']);
});

test('no project in the repo has two files with one name', () => {
  for (const [name, def] of Object.entries(PROJECT_MAP)) {
    if (name.startsWith('_')) continue;
    assert.deepEqual(findSameNames((def.files || []).concat(def.html || [], def.data || [])), [], name);
  }
});
