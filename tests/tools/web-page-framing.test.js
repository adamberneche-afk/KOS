'use strict';
// Every web page the three systems serve keeps Google's default framing
// setting: it opens as its own page. No deployed file sets another.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ROOT, projectMap } = require('../../tools/lib/repo.js');

test('no deployed page changes the framing setting', () => {
  const files = [...new Set(Object.values(projectMap()).flatMap((p) => p.files || []))].filter((f) => /\.(js|gs)$/.test(f));
  assert.ok(files.length > 150, `read ${files.length} files`);
  const pages = files.filter((f) => /^function doGet\(/m.test(fs.readFileSync(path.join(ROOT, f), 'utf8')));
  assert.equal(pages.length, 4, 'both dashboards, LeaderHub and KOS: ' + pages.join(', '));
  const hits = files.filter((f) => /setXFrameOptionsMode|XFrameOptionsMode\./.test(fs.readFileSync(path.join(ROOT, f), 'utf8')));
  assert.deepEqual(hits, []);
});
