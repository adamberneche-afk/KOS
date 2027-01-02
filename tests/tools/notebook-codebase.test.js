'use strict';
// tools/notebook-codebase/build.js writes the repo as Gemini notebook
// sources (meta/notebook-codebase/). These checks run the generator in
// memory against the real repo: every source names itself, stays under the
// notebook's per-source cap, attributes every section to its source and
// file, leaves out what it says it leaves out, and is deterministic.
//
// The output is generated locally and never committed (see the generator's
// header). The build works without git (a zip of main), so the file walk is
// checked against git ls-files whenever there is a checkout.

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { build, renderSource, generatedBy, sourceCountProblem, demote, fence, htmlToText, WORD_CAP, DOC_CAP, PART_CHARS, SOURCE_LIMIT } =
  require('../../tools/notebook-codebase/build.js');
const { walkFiles } = require('../../tools/lib/repo.js');
const { NEEDS_GIT } = require('../harness/git.js');

const ROOT = path.join(__dirname, '..', '..');
const result = build();

test('every source names itself and stays under the per-source cap', () => {
  for (const [file, text] of Object.entries(result.outputs)) {
    const name = file.replace(/\.md$/, '');
    assert.ok(text.includes('Notebook source: ' + name + '.'), file + ' needs its source line');
    const words = (text.match(/\S+/g) || []).length;
    assert.ok(words <= WORD_CAP, file + ' has ' + words + ' words; the cap is ' + WORD_CAP);
  }
});

test('every section heading names its source, so a retrieved passage is attributable', () => {
  for (const [file, text] of Object.entries(result.outputs)) {
    const name = file.replace(/\.md$/, '');
    let open = null;
    for (const line of text.split('\n')) {
      const f = /^(`{3,})/.exec(line);
      if (f) { if (!open) open = f[1]; else if (f[1].length >= open.length) open = null; continue; }
      if (!open && /^## /.test(line)) assert.match(line, new RegExp('^## ' + name + ' · '), file + ': ' + line);
    }
  }
});

test('every included file is in exactly one source, and the exclusions hold', () => {
  assert.deepEqual(result.unassigned, [], 'every tracked text file is assigned to a source');
  const all = result.summary.flatMap((s) => s.files);
  assert.equal(new Set(all).size, all.length, 'no file appears in two sources');
  for (const p of all) {
    assert.doesNotMatch(p, /(^|\/)(archive|archived)\//, 'archived: ' + p);
    assert.notEqual(p, 'leader-hub/student-leader-hub.html', 'the built page is left out');
    assert.doesNotMatch(p, /PERSONA_.*\.md$/, 'persona docs live in the RTP notebook: ' + p);
    assert.doesNotMatch(p, /^meta\/notebook-codebase\//, 'the output never includes itself');
    assert.doesNotMatch(p, /\.(json|csv|docx|xlsx)$/, 'data files are left out: ' + p);
  }
  assert.ok(all.includes('kos-personal/22_BriefingDocs.gs'));
  assert.ok(all.includes('cas-ccps/docs/SYSTEM_ARCHITECTURE.html'), 'HTML guides are converted, not dropped');
  assert.ok(!all.includes('cas-ccps/docs/TEACHER_REFERENCE_GUIDE.html'), 'its Markdown version is used instead');
});

test('the build is deterministic', () => {
  assert.deepEqual(build().outputs, result.outputs);
});

test('helpers: headings demoted outside fences, fences longer than any inner run, HTML to text', () => {
  assert.equal(demote('# Title\n```\n# not a heading\n```\n## Sub'), '### Title\n```\n# not a heading\n```\n#### Sub');
  assert.equal(fence('a ```` b'), '`````');
  assert.equal(fence('plain'), '```');
  const t = htmlToText('<style>x{}</style><h2>Steps</h2><ul><li>One &amp; two</li></ul><script>bad()</script><p>Done&nbsp;now</p>');
  assert.equal(t, '## Steps\n\n- One & two\n\nDone now');
  // Nested or broken fragments can't survive as a tag; an escaped "<" in text does.
  assert.doesNotMatch(htmlToText('<scr<script>x</script>ipt>alert(1)<!-<!-- -->- -->ok <b'), /<(script|!--|b)/i);
  assert.equal(htmlToText('<p>a &lt;tag&gt; in text</p>'), 'a <tag> in text');
  // The guides' curly quotes (the same list as build-guide-notebook-sources.js).
  assert.equal(htmlToText('<p>&ldquo;the school&rsquo;s&rdquo; &lsquo;x&rsquo; 2&times;2 &bull; &copy;</p>'), '“the school’s” ‘x’ 2×2 • ©');
});

test('without git, the folder walk finds every tracked file (a zip of main builds the same sources)', NEEDS_GIT, () => {
  const root = path.join(__dirname, '..', '..');
  const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  const walked = new Set(walkFiles());
  const missing = tracked.filter((p) => !walked.has(p) && fs.existsSync(path.join(root, p)));
  assert.deepEqual(missing, []);
  for (const p of walked) assert.doesNotMatch(p, /(^|\/)(\.git|node_modules)\//, 'never walks ' + p);
});

// The split (Q2): a Google Doc holds about a million characters, so a source
// over DOC_CAP is packed into parts at file boundaries.
test('every source fits a Doc, a split source\'s parts fit PART_CHARS, and the notebook can take them all', () => {
  for (const [file, text] of Object.entries(result.outputs)) {
    assert.ok(text.length <= DOC_CAP, file + ' has ' + text.length + ' characters');
    if (/_P\d\d\.md$/.test(file)) assert.ok(text.length <= PART_CHARS, file + ' has ' + text.length + ' characters');
  }
  assert.equal(sourceCountProblem(result.outputs), '');
  const many = {};
  for (let i = 0; i <= SOURCE_LIMIT; i++) many['KOS_CODE_' + i + '.md'] = '';
  assert.match(sourceCountProblem(many), /Too many sources/);
});

test('generated deployed code is left out and the index names its generator; tests and docs never are', () => {
  const left = result.generated.map((g) => g.path);
  assert.ok(left.includes('cas-ccps/scripts/55b_LessonAssignmentData.js'));
  const all = result.summary.flatMap((s) => s.files);
  for (const p of left) assert.ok(!all.includes(p), p + ' is left out');
  assert.match(result.outputs['KOS_CODE_00_INDEX.md'], /`cas-ccps\/scripts\/55b_LessonAssignmentData\.js` \(from `tools\/cas-ccps\/build-lesson-assignments\.js`\)/);
  assert.equal(generatedBy('tests/x.test.js', '// GENERATED by tools/a.js'), '');
  assert.equal(generatedBy('meta/x.md', '// GENERATED by tools/a.js'), '');
  assert.equal(generatedBy('cas-ccps/scripts/x.js', '// x\n// GENERATED by tools/cas-ccps/b.js from y'), 'tools/cas-ccps/b.js');
  assert.equal(generatedBy('cas-ccps/scripts/x.js', 'a\n'.repeat(12) + '// GENERATED by tools/b.js'), '', 'only the header counts');
});

test('the index lists every output with its first and last file, characters and fingerprint', () => {
  const index = result.outputs['KOS_CODE_00_INDEX.md'];
  for (const s of result.summary) {
    assert.ok(index.includes('| `' + s.name + '` |'), s.name);
    assert.ok(index.includes('`' + s.first + '` | `' + s.last + '` | ' + s.chars.toLocaleString('en-US') + ' |'), s.name);
    assert.ok(index.includes('`' + s.fingerprint + '`'), s.name);
  }
});

const G = { name: 'KOS_CODE_FIX', title: 'a fixture' };
const CAPS = { doc: 15000, part: 12000 };
const file = (p, n) => ({ path: 'tools/' + p + '.js', text: Array.from({ length: n }, (_, i) => p + ' line ' + i).join('\n') });
const body = (text) => text.slice(text.indexOf('\n## '));

test('split: a source that fits keeps its name; two large files make two parts, one file each', () => {
  const small = renderSource(G, [file('a', 100)], CAPS);
  assert.deepEqual(small.map((o) => o.name), ['KOS_CODE_FIX']);
  const two = renderSource(G, [file('a', 700), file('b', 700)], CAPS); // about 7,600 characters each
  assert.deepEqual(two.map((o) => o.name), ['KOS_CODE_FIX_P01', 'KOS_CODE_FIX_P02']);
  assert.deepEqual(two.map((o) => o.files), [['tools/a.js'], ['tools/b.js']]);
  for (const o of two) {
    assert.ok(o.text.length <= CAPS.part);
    assert.ok(o.text.includes('Notebook source: ' + o.name + '.'));
    assert.match(o.text, /\(part \d\)/);
  }
});

test('split: the parts, joined, are the unsplit source; a file added at the end changes only the last part', () => {
  const files = ['a', 'b', 'c', 'd', 'e', 'f'].map((p) => file(p, 300));
  const whole = renderSource(G, files, { doc: 1e9, part: 1e9 })[0];
  const parts = renderSource(G, files, CAPS);
  assert.ok(parts.length >= 2);
  assert.equal(parts.map((o) => body(o.text).replace(/KOS_CODE_FIX_P\d\d · /g, 'KOS_CODE_FIX · ')).join(''), body(whole.text));
  const more = renderSource(G, files.concat([file('g', 50)]), CAPS);
  assert.equal(more.length, parts.length);
  parts.slice(0, -1).forEach((o, i) => assert.equal(more[i].text, o.text, o.name + ' is unchanged'));
  assert.notEqual(more[more.length - 1].fingerprint, parts[parts.length - 1].fingerprint);
});

test('split: one file larger than a part is cut at lines, each piece says so, and the pieces rejoin to the file', () => {
  const big = file('big', 3500); // about 45,000 characters
  const out = renderSource(G, [big], CAPS);
  assert.ok(out.length >= 3);
  const code = [];
  out.forEach((o, k) => {
    assert.ok(o.text.length <= CAPS.part, o.name);
    assert.match(o.text, new RegExp('## ' + o.name + ' · tools/big\\.js \\(piece ' + (k + 1) + ' of ' + out.length + '\\)'));
    code.push(/```javascript\n([\s\S]*?)\n```/.exec(o.text)[1]);
  });
  assert.equal(code.join('\n'), big.text);
});

test('the codebase builder writes and checks another folder with --out, and its stale hint keeps --out', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nbcode-'));
  const run = (args) => execFileSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  run(['tools/notebook-codebase/build.js', '--out', dir]);
  const names = fs.readdirSync(dir).filter((f) => /^KOS_CODE_.*\.md$/.test(f));
  assert.ok(names.length >= 10, 'wrote the code sources');
  fs.appendFileSync(path.join(dir, names[0]), 'drift\n');
  assert.throws(() => run(['tools/notebook-codebase/build.js', '--out', dir, '--check']),
    (e) => /stale: /.test(String(e.stdout)) && /--out/.test(String(e.stdout) + String(e.stderr)));
  fs.rmSync(dir, { recursive: true, force: true });
});
