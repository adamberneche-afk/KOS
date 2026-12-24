'use strict';
// The course files (competencies, rubrics, pacing guide) travel with the
// Central Ledger's push instead of being uploaded to Drive: project-map.json's
// "data" list names them, sync.js puts each in the build as <name>.html, and
// 31's courseFileText_ reads it there. Pins the build, that a changed course
// file counts as a change to the project (deploy-drift), and that every file
// the importers ask for is on the list.

const test = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { projectMap, dataFileName } = require('../../tools/lib/repo.js');
const { filesForProject } = require('../../tools/deploy-drift/expected-marker.js');

const ROOT = path.join(__dirname, '..', '..');
const LEDGER = projectMap()['cas-ccps:central-ledger'];

/** A small checkout of its own, so the repo's build folder isn't touched. */
function checkout(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'course-data-'));
  const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
  ['tools/clasp-sync/sync.js', 'tools/lib/repo.js'].forEach((f) => put(f, fs.readFileSync(path.join(ROOT, f))));
  put('tools/gas-lint/project-map.json', JSON.stringify({ 'cas-ccps:central-ledger': { files: ['cas-ccps/scripts/A.js'], data: ['cas-ccps/data/Course.csv'] } }));
  Object.entries(files).forEach(([rel, text]) => put(rel, text));
  const r = cp.spawnSync(process.execPath, ['tools/clasp-sync/sync.js', 'central-ledger'], { cwd: dir, encoding: 'utf8' });
  return { r, built: path.join(dir, 'cas-ccps/.clasp-build/central-ledger') };
}

test('the build carries a course file unchanged, under a name Apps Script takes; a missing one stops the build', () => {
  const csv = 'id,text\n8175-1,"Say <?= this ?> & ""that"" x"\n';
  const ok = checkout({ 'cas-ccps/scripts/A.js': 'function a() {}\n', 'cas-ccps/data/Course.csv': csv });
  assert.equal(ok.r.status, 0, ok.r.stderr);
  assert.deepEqual(fs.readdirSync(ok.built).filter((f) => !f.startsWith('.')).sort(), ['A.js', 'Course.html']);
  assert.equal(fs.readFileSync(path.join(ok.built, 'Course.html'), 'utf8'), csv);
  const missing = checkout({ 'cas-ccps/scripts/A.js': 'function a() {}\n' });
  assert.equal(missing.r.status, 1);
  assert.match(missing.r.stderr, /REFUSED to build .*Course\.csv/);
});

test('every course file the importers read is on the Central Ledger\'s list, and a change to one is a change to the project', () => {
  const asked = LEDGER.files.flatMap((f) => [...fs.readFileSync(path.join(ROOT, f), 'utf8').matchAll(/courseFileText_\("([^"]+)"\)/g)].map((m) => m[1] + '.html'));
  assert.equal(asked.length, 3);
  assert.deepEqual(asked.sort(), LEDGER.data.map(dataFileName).sort());
  LEDGER.data.forEach((f) => {
    assert.ok(fs.existsSync(path.join(ROOT, f)), f);
    assert.ok(filesForProject('cas-ccps:central-ledger').includes(f), f);
  });
});
