'use strict';
// tools/notebook-context/build.js writes the "KOS Context" notebook
// (meta/notebook-context/). These checks run it in memory against the real
// repo: every source names itself and attributes every section to its
// file, every listed file exists, and the hand-written guide stays in step
// with the list (it names every source, and every repo path it cites is
// real), so a renamed or retired doc fails here instead of going stale in
// the notebook.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { build, datedFiles, filesOf, renderGuide, HANDOFF_TOKEN, SOURCES, GUIDE, GUIDE_NAME } = require('../../tools/notebook-context/build.js');

const ROOT = path.join(__dirname, '..', '..');
const result = build();
const dated = datedFiles();

test('every source names itself, and every section heading names its source and file', () => {
  const names = Object.keys(result.outputs).map((f) => f.replace(/\.md$/, ''));
  assert.deepEqual(names.sort(), [GUIDE_NAME].concat(SOURCES.map((s) => s.name)).sort());
  for (const s of SOURCES) {
    const text = result.outputs[s.name + '.md'];
    assert.ok(text.includes('Notebook source: ' + s.name + '.'), s.name);
    const headings = text.split('\n').filter((l) => /^## /.test(l));
    assert.deepEqual(headings, filesOf(s, dated).map((p) => '## ' + s.name + ' · ' + p), s.name + ': one section per file, in order');
  }
});

test('the guide is GUIDE.md, carries its source line, and names every source', () => {
  const guide = result.outputs[GUIDE_NAME + '.md'];
  assert.equal(guide, renderGuide(fs.readFileSync(path.join(ROOT, GUIDE), 'utf8').replace(/\r\n/g, '\n').trim(), dated) + '\n');
  assert.ok(guide.includes('`' + dated.handoff + '`'), 'the guide names the newest handoff');
  assert.ok(!guide.includes(HANDOFF_TOKEN), 'no token left in the notebook\'s copy');
  assert.ok(guide.includes('Notebook source: ' + GUIDE_NAME + '.'));
  for (const s of SOURCES) assert.ok(guide.includes('`' + s.name + '`'), 'the guide should describe ' + s.name);
});

test('every repo path the guide cites exists', () => {
  const guide = fs.readFileSync(path.join(ROOT, GUIDE), 'utf8');
  const cited = [...new Set((guide.match(/`((?:meta|cas-ccps|kos-personal|leader-hub|drive-curation|tools)\/[^`\s]+\.(?:md|html|js))`/g) || [])
    .map((m) => m.slice(1, -1)))];
  assert.ok(cited.length > 10, 'the guide cites its sources by path');
  for (const p of cited.filter((x) => x !== HANDOFF_TOKEN)) assert.ok(fs.existsSync(path.join(ROOT, p)), 'GUIDE.md cites ' + p + ', which does not exist');
});

test('HTML sources are converted to text', () => {
  // Only the sections copied from .html files: the Markdown docs mention
  // <script> in prose.
  for (const s of SOURCES) {
    const sections = result.outputs[s.name + '.md'].split(/\n(?=## )/)
      .filter((sec) => /^## \S+ · \S+\.html$/m.test(sec.split('\n')[0]));
    for (const sec of sections) {
      const head = sec.split('\n')[0];
      assert.doesNotMatch(sec, /<\/?(div|span|section|script|style)\b/i, head);
      assert.doesNotMatch(sec, /&(rsquo|ldquo|rdquo|nbsp|amp);/, head);
    }
    if (s.files.some((p) => p.endsWith('.html'))) assert.ok(sections.length, s.name + ' has its HTML sections');
  }
});

test('the build is deterministic', () => {
  assert.deepEqual(build().outputs, result.outputs);
});

// Q4: the dated files are found by name, so a new handoff or sprint plan
// needs no edit to the builder.
function metaWith(names) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nbctx-'));
  names.forEach((n) => fs.writeFileSync(path.join(dir, n), ''));
  return dir;
}

test('the newest handoff is chosen, every plan (named ones too) newest first, every sprint plan oldest first', () => {
  const dir = metaWith(['HANDOFF_2026-11-22.md', 'HANDOFF_2026-12-12.md', 'HANDOFF_NOTES.md',
    'PLAN_2026-10.md', 'PLAN_2026-11.md', 'PLAN_COURSE_LIBRARY_2026-12.md', 'PLAN_notes.md', 'SPRINTS_2027-01.md', 'SPRINTS_2026-12.md', 'SPRINTS_X.md', 'BACKLOG.md']);
  const d = datedFiles(dir);
  assert.equal(d.handoff, 'meta/HANDOFF_2026-12-12.md');
  assert.deepEqual(d.plans, ['meta/PLAN_COURSE_LIBRARY_2026-12.md', 'meta/PLAN_2026-11.md', 'meta/PLAN_2026-10.md']);
  assert.deepEqual(d.sprints, ['meta/SPRINTS_2026-12.md', 'meta/SPRINTS_2027-01.md']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('no handoff, or no plan, stops the build with the pattern named', () => {
  const none = metaWith(['PLAN_2026-11.md']);
  assert.throws(() => datedFiles(none), /no meta\/HANDOFF_<yyyy-MM-dd>\.md/);
  const noPlan = metaWith(['HANDOFF_2026-12-12.md']);
  assert.throws(() => datedFiles(noPlan), /no meta\/PLAN_<yyyy-MM>\.md/);
  [none, noPlan].forEach((d) => fs.rmSync(d, { recursive: true, force: true }));
});

test('the repo\'s dated files are all in the direction source, and the guide names no dated handoff by hand', () => {
  const metaNames = fs.readdirSync(path.join(ROOT, 'meta'));
  const direction = result.outputs['KOS_CONTEXT_DIRECTION.md'];
  metaNames.filter((n) => /^(PLAN|SPRINTS)_\d{4}-\d{2}\.md$/.test(n))
    .forEach((n) => assert.ok(direction.includes('## KOS_CONTEXT_DIRECTION · meta/' + n), n));
  assert.ok(direction.includes('## KOS_CONTEXT_DIRECTION · ' + dated.handoff));
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, GUIDE), 'utf8'), /HANDOFF_\d{4}-\d{2}-\d{2}/,
    'write meta/HANDOFF_<date>.md; the builder fills in the newest');
});

test('the context builder writes and checks another folder with --out', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nbout-'));
  const run = (args) => execFileSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8' });
  run(['tools/notebook-context/build.js', '--out', dir]);
  const names = fs.readdirSync(dir).filter((f) => /^KOS_CONTEXT_.*\.md$/.test(f));
  assert.ok(names.length >= 6, 'wrote the context sources');
  assert.match(run(['tools/notebook-context/build.js', '--out=' + dir, '--check']), /All sources current/);
  fs.appendFileSync(path.join(dir, names[0]), 'drift\n');
  assert.throws(() => run(['tools/notebook-context/build.js', '--out', dir, '--check']), (e) => /stale: .*\/?KOS_CONTEXT_/.test(String(e.stdout)));
  assert.throws(() => run(['tools/notebook-context/build.js', '--out']), /--out needs a folder/);
  fs.rmSync(dir, { recursive: true, force: true });
});
