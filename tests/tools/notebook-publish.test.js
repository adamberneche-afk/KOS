'use strict';
// tools/notebook-publish/publish.js writes the notebooks' sources into
// standing Google Docs after a push. Pins: notebooks.txt chooses them; a
// Doc is found by its own appProperties, so a rerun never makes a second;
// an unchanged source is skipped; a write that doesn't read back keeps no
// hash, so the next run retries it; a source with no Doc yet is listed to
// add to the notebook once; nothing is deleted; the access token is never
// printed. Drive is an in-memory stand-in behind fetch.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const nb = require('../../tools/notebook-publish/publish.js');

const ROOT = path.join(__dirname, '..', '..');
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));

/** A fake Drive behind fetch: folders and Docs with appProperties, multipart uploads, a text export. */
function fakeDrive() {
  const files = {};
  let n = 0;
  const calls = [];
  const res = (body, status = 200) => ({ ok: status < 300, status,
    json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
  const parts = (init) => {
    const b = /boundary=(\S+)/.exec(init.headers['Content-Type'])[1];
    const [meta, media] = init.body.split('--' + b).slice(1, 3).map((p) => p.split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n$/, ''));
    return { meta: JSON.parse(meta), text: media };
  };
  const drive = {
    files, calls, corruptNext: false,
    async fetch(url, init = {}) {
      const method = init.method || 'GET';
      calls.push({ method, url, auth: (init.headers || {}).Authorization || '' });
      if (url.startsWith('https://oauth2.googleapis.com/token')) return res({ access_token: 'TOKEN-SECRET-123' });
      assert.equal(init.headers.Authorization, 'Bearer TOKEN-SECRET-123');
      const u = new URL(url);
      const id = (/\/files\/([^/?]+)/.exec(u.pathname) || [])[1];
      if (method === 'GET' && !id) {
        const q = u.searchParams.get('q');
        const prop = /key='(\w+)' and value='([^']*)'/.exec(q);
        const parent = /^'([^']+)' in parents/.exec(q);
        const list = Object.values(files).filter((f) => !f.trashed && (f.appProperties || {})[prop[1]] === prop[2] &&
          (!parent || f.parents.includes(parent[1])) && (!/mimeType=/.test(q) || f.mimeType === 'application/vnd.google-apps.folder'));
        return res({ files: list.map((f) => ({ id: f.id, name: f.name, appProperties: f.appProperties, webViewLink: 'https://docs.example/' + f.id })) });
      }
      if (method === 'GET' && u.pathname.endsWith('/export')) {
        const text = files[id].text;
        if (drive.corruptNext) { drive.corruptNext = false; return res(text.slice(0, 20)); }
        return res(text.replace(/^#+ /gm, '')); // an import keeps the text, not the Markdown
      }
      if (method === 'POST' && u.pathname.startsWith('/upload/')) {
        const { meta, text } = parts(init);
        const f = { id: 'D' + (++n), ...meta, text };
        files[f.id] = f;
        return res({ id: f.id, webViewLink: 'https://docs.example/' + f.id });
      }
      if (method === 'POST') {
        const f = { id: 'F' + (++n), parents: [], ...JSON.parse(init.body) };
        files[f.id] = f;
        return res({ id: f.id });
      }
      if (method === 'PATCH' && u.pathname.startsWith('/upload/')) {
        const { meta, text } = parts(init);
        Object.assign(files[id].appProperties, meta.appProperties);
        files[id].text = text;
        return res({ id });
      }
      if (method === 'PATCH') {
        Object.assign(files[id].appProperties, JSON.parse(init.body).appProperties);
        return res({ id });
      }
      return res({ error: 'unexpected' }, 400);
    },
    docs: () => Object.values(files).filter((f) => f.mimeType === 'application/vnd.google-apps.document'),
  };
  return drive;
}

/** A registry with clasp's sign-in and notebooks.txt; a checkout with two guide sources. */
function world(selection = 'guides\n') {
  const registry = tmp('nb-reg-');
  const repo = tmp('nb-repo-');
  const home = tmp('nb-home-');
  if (selection !== null) fs.writeFileSync(path.join(registry, 'notebooks.txt'), selection);
  fs.writeFileSync(path.join(home, '.clasprc.json'), JSON.stringify({ tokens: { default: {
    client_id: 'cid', client_secret: 'cs', refresh_token: 'rt', type: 'authorized_user' } } }));
  const dir = path.join(repo, 'cas-ccps', 'docs', 'notebooklm-sources');
  fs.mkdirSync(dir, { recursive: true });
  const put = (name, body) => fs.writeFileSync(path.join(dir, name + '.md'), `# ${name}\n\nNotebook source: ${name}.\n\n${body}\n`);
  put('GUIDE_A', 'First guide.');
  put('GUIDE_B', 'Second guide.');
  fs.writeFileSync(path.join(dir, 'README.md'), 'not a source');
  fs.writeFileSync(path.join(repo, '.kos-build-commit'), 'abcdef1234567890abcdef1234567890abcdef12\n');
  const drive = fakeDrive();
  const lines = [];
  const go = (now = new Date('2026-12-21T12:00:00Z')) => nb.publish({ registry, repoRoot: repo,
    env: { clasp_config_auth: home }, fetchFn: drive.fetch, now, log: (l) => lines.push(l) });
  return { registry, repo, drive, lines, go, put };
}

test('readSelection: no file is null; comments and repeats are ignored; an unknown notebook is refused', () => {
  const dir = tmp('nb-sel-');
  assert.equal(nb.readSelection(dir), null);
  fs.writeFileSync(path.join(dir, 'notebooks.txt'), '\uFEFF# which\nguides\ncode  # the repo\nguides\n\n');
  assert.deepEqual(nb.readSelection(dir), ['guides', 'code']);
  fs.writeFileSync(path.join(dir, 'notebooks.txt'), 'guides\nrecipes\n');
  assert.throws(() => nb.readSelection(dir), /not a notebook: recipes/);
});

test('planNotebook: new, changed and unchanged sources; too large; a Doc with no source; two Docs for one source', () => {
  const sources = { A: 'a', B: 'b2', C: 'c', BIG: 'x'.repeat(nb.DOC_CAP + 1) };
  const docs = [{ id: '1', source: 'B', hash: nb.hashOf('b1') }, { id: '2', source: 'C', hash: nb.hashOf('c') },
    { id: '3', source: 'OLD', hash: 'h' }];
  const p = nb.planNotebook(sources, docs);
  assert.deepEqual(p.create.map((c) => c.name), ['A']);
  assert.deepEqual(p.update.map((u) => [u.name, u.id]), [['B', '1']]);
  assert.deepEqual(p.skip, ['C']);
  assert.deepEqual(p.tooLarge, ['BIG']);
  assert.deepEqual(p.gone, ['OLD']);
  assert.throws(() => nb.planNotebook({ A: 'a' }, [{ id: '1', source: 'A' }, { id: '2', source: 'A' }]), /two Docs for A/);
});

test('the first run makes the folder and a Doc per source, lists them to add, and records the run', async () => {
  const w = world();
  assert.equal(await w.go(), 0, w.lines.join('\n'));
  const docs = w.drive.docs();
  assert.deepEqual(docs.map((d) => d.name).sort(), ['GUIDE_A', 'GUIDE_B']);
  const folder = Object.values(w.drive.files).find((f) => f.mimeType === 'application/vnd.google-apps.folder');
  assert.equal(folder.name, 'KOS user guides (notebook sources)');
  docs.forEach((d) => {
    assert.deepEqual(d.parents, [folder.id]);
    assert.equal(d.appProperties.kosHash, nb.hashOf(fs.readFileSync(path.join(w.repo, 'cas-ccps', 'docs', 'notebooklm-sources', d.name + '.md'), 'utf8')));
    assert.match(d.text, /Written to this Doc on 2026-12-21 12:00 UTC, from the KOS code at commit abcdef1\.\n$/);
  });
  const out = w.lines.join('\n');
  assert.match(out, /guides\s+2 written, 0 unchanged/);
  assert.match(out, /New Docs: add each to the "KOS user guides" notebook once/);
  assert.match(out, /GUIDE_A\s+https:\/\/docs\.example\//);
  assert.doesNotMatch(out, /TOKEN-SECRET/, 'the access token is never printed');
  const last = JSON.parse(fs.readFileSync(path.join(w.registry, 'notebooks-last.json'), 'utf8'));
  assert.equal(last.commit, 'abcdef1234567890abcdef1234567890abcdef12');
  assert.deepEqual(last.notebooks.guides, { written: 2, skipped: 0, added: ['GUIDE_A', 'GUIDE_B'], failed: 0, tooLarge: [], gone: [] });
});

test('a rerun skips unchanged sources and rewrites a changed one in its same Doc; a removed source keeps its Doc', async () => {
  const w = world();
  await w.go();
  const before = w.drive.docs().map((d) => d.id).sort();
  w.lines.length = 0;
  assert.equal(await w.go(new Date('2026-12-22T12:00:00Z')), 0);
  assert.match(w.lines.join('\n'), /guides\s+0 written, 2 unchanged/);

  w.put('GUIDE_B', 'Second guide, revised.');
  fs.unlinkSync(path.join(w.repo, 'cas-ccps', 'docs', 'notebooklm-sources', 'GUIDE_A.md'));
  w.lines.length = 0;
  assert.equal(await w.go(new Date('2026-12-23T12:00:00Z')), 0);
  const out = w.lines.join('\n');
  assert.match(out, /guides\s+1 written, 0 unchanged/);
  assert.match(out, /no longer built: GUIDE_A \(its Doc is left as it was; remove it from the notebook\)/);
  assert.doesNotMatch(out, /New Docs/);
  assert.deepEqual(w.drive.docs().map((d) => d.id).sort(), before, 'same Docs, none new, none deleted');
  const b = w.drive.docs().find((d) => d.name === 'GUIDE_B');
  assert.match(b.text, /Second guide, revised\./);
  assert.match(b.text, /on 2026-12-23 12:00 UTC/);
});

test('a write that does not read back keeps no hash and fails the run; the next run writes it again', async () => {
  const w = world();
  w.drive.corruptNext = true;
  assert.equal(await w.go(), 1);
  assert.match(w.lines.join('\n'), /1 FAILED[\s\S]*failed: GUIDE_A: the Doc did not read back as written \(the next run tries again\)/);
  assert.equal(w.drive.docs().find((d) => d.name === 'GUIDE_A').appProperties.kosHash, '');
  w.lines.length = 0;
  assert.equal(await w.go(), 0);
  assert.match(w.lines.join('\n'), /guides\s+1 written, 1 unchanged/);
  assert.equal(w.drive.docs().length, 2, 'no second Doc');
});

test('no notebooks.txt writes nothing and calls nothing; a missing sign-in is a plain error', async () => {
  const w = world(null);
  assert.equal(await w.go(), 0);
  assert.match(w.lines.join('\n'), /Notebooks: none set up/);
  assert.equal(w.drive.calls.length, 0);
  assert.throws(() => nb.claspCredentials({ clasp_config_auth: path.join(tmp('nb-none-'), 'missing.json') }), /no clasp sign-in.*kos login/);
});

test('lastLine: never written, written from the unpacked commit, or behind it; nothing without notebooks.txt', async () => {
  const w = world();
  const sha = 'abcdef1234567890abcdef1234567890abcdef12';
  assert.match(nb.lastLine(w.registry, sha), /never written/);
  await w.go();
  assert.equal(nb.lastLine(w.registry, sha), 'Notebooks: last written 2026-12-21 12:00 UTC from abcdef1.');
  assert.match(nb.lastLine(w.registry, '1234567' + sha.slice(7)), /BEHIND the code unpacked here \(1234567\)/);
  assert.equal(nb.lastLine(tmp('nb-empty-'), sha), '');
});

test('the real notebooks: every source names itself (the read-back looks for it) and fits a Doc', () => {
  for (const key of Object.keys(nb.NOTEBOOKS)) {
    const sources = nb.NOTEBOOKS[key].sources(ROOT);
    assert.ok(Object.keys(sources).length > 0, key);
    for (const [name, text] of Object.entries(sources)) {
      assert.ok(text.includes('Notebook source: ' + name), `${key}/${name} has its source line`);
      assert.ok(text.length <= nb.DOC_CAP, `${key}/${name} fits a Doc`);
    }
  }
});

test('a course notebook: its lesson plans, its prompts and its plan, each file headed by its path, marked as the teacher\'s copy', () => {
  const root = tmp('nb-course-');
  const dir = path.join(root, 'cas-ccps', 'curriculum', 'lessons', '8175');
  fs.mkdirSync(path.join(dir, 'prompts'), { recursive: true });
  fs.mkdirSync(path.join(root, 'cas-ccps', 'curriculum', 'unit-rubrics'), { recursive: true });
  fs.mkdirSync(path.join(root, 'cas-ccps', 'curriculum', 'lessons', '8177'));
  fs.writeFileSync(path.join(dir, 'L10.md'), 'ten');
  fs.writeFileSync(path.join(dir, 'L2.md'), 'two');
  fs.writeFileSync(path.join(dir, 'PACING_GUIDE.md'), 'pacing');
  fs.writeFileSync(path.join(dir, 'prompts', 'L2.md'), 'prompt two');
  fs.writeFileSync(path.join(root, 'cas-ccps', 'curriculum', 'unit-rubrics', 'S0-U1_8175.md'), 'rubric 8175');
  fs.writeFileSync(path.join(root, 'cas-ccps', 'curriculum', 'unit-rubrics', 'S0-U1_8177.md'), 'rubric 8177');
  assert.deepEqual(nb.courseCodes(root), ['8175', '8177']);
  const s = nb.courseSources(root, '8175');
  assert.deepEqual(Object.keys(s), ['COURSE_8175_LESSONS', 'COURSE_8175_PROMPTS', 'COURSE_8175_PLAN']);
  assert.ok(s.COURSE_8175_LESSONS.indexOf('lessons/8175/L2.md') < s.COURSE_8175_LESSONS.indexOf('lessons/8175/L10.md'), 'lessons in number order');
  assert.doesNotMatch(s.COURSE_8175_LESSONS, /pacing/, 'the plan is its own source');
  assert.match(s.COURSE_8175_PLAN, /# File: cas-ccps\/curriculum\/unit-rubrics\/S0-U1_8175\.md\n\nrubric 8175/);
  assert.doesNotMatch(s.COURSE_8175_PLAN, /rubric 8177/, 'only this course\'s rubrics');
  Object.entries(s).forEach(([n, t]) => {
    assert.ok(t.includes('Notebook source: ' + n + '.'));
    assert.match(t, /not a source for a students' notebook/);
  });
  assert.deepEqual(Object.keys(nb.courseSources(root, '8177')), ['COURSE_8177_PLAN'], 'a course with only a rubric has only its plan');
});

test('pack: a source that fits keeps its name; one over a part is cut into _P01, _P02… at file boundaries', () => {
  const header = (n) => `# ${n}\n\nNotebook source: ${n}.\n\n`;
  assert.deepEqual(Object.keys(nb.pack('X', header, ['a', 'b'])), ['X']);
  const big = 'y'.repeat(nb.PART_CHARS / 2 - 100);
  const parts = nb.pack('X', header, [big, big, big]);
  assert.deepEqual(Object.keys(parts), ['X_P01', 'X_P02']);
  Object.entries(parts).forEach(([n, t]) => { assert.ok(t.length <= nb.PART_CHARS); assert.ok(t.includes('Notebook source: ' + n + '.')); });
  assert.equal(Object.values(parts).join('').split('y').length - 1, big.length * 3, 'every section, whole');
});

test('the repo\'s three courses each have a notebook', () => {
  ['8110', '8175', '8177'].forEach((c) => assert.ok(nb.NOTEBOOKS['course-' + c], c));
});

test('audiences: the operator gets their RTP and the operator-only notebooks; an install gets the guides and the teacher RTP', () => {
  assert.deepEqual(nb.forRegistry(true), ['guides', 'rtp-teacher']);
  const mine = nb.forRegistry(false);
  for (const k of ['guides', 'context', 'code', 'rtp']) assert.ok(mine.includes(k), k);
  assert.ok(!mine.includes('rtp-teacher'));
  for (const k of Object.keys(nb.NOTEBOOKS)) assert.match(nb.NOTEBOOKS[k].audience, /^(operator|teacher|both)$/, k);
});

test('the teacher RTP: its own instructions, chat settings under 10,000 characters, and none of the operator\'s data or state', () => {
  const s = nb.teacherRtpSources(ROOT);
  assert.deepEqual(Object.keys(s), ['RTP_INSTRUCTIONS', 'SESSION_LOG_FORMAT', 'TEACHER_REFERENCE_GUIDE', '12_TeacherQuickStartGuide']);
  const settings = fs.readFileSync(path.join(ROOT, 'cas-ccps', 'teacher-rtp', 'CHAT_SETTINGS.md'), 'utf8');
  assert.ok(settings.length < 10000);
  for (const text of [s.RTP_INSTRUCTIONS, settings]) {
    assert.doesNotMatch(text, /@ccpsnet\.net|KOS_GEMINI_BRIEF|KOS_LATEST_PRIMER|KOS_OPEN_DECISIONS|KOS_CORE_FACTS|KOS_FAMILY_SIGNAL|KOS_SMP_REGISTER|KOS_CODE_REPLY|03\.5_INBOUND_SESSIONS|Moral debt/);
    assert.match(text, /KOS_CAS_SIGNAL/);
  }
  assert.match(s.RTP_INSTRUCTIONS, /leave out the `DECISION \(Claude Code\):`, `Proposed \(Claude Code\):` and\s+`SMP DECISION:` lines/);
  assert.match(s.RTP_INSTRUCTIONS, /in their own Drive/);
});
