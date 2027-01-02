'use strict';
// tools/kos-library: the release record (release.js), the central library
// sheet (publish.js) and an install's side of it (find.js). Pins: a changed
// prompt goes out with its code unless its change was wording only; the sheet
// names a release only once its package is on GitHub, and only after it read
// back as written; an unchanged one isn't rewritten; nothing is shared
// without --share, and then view-only; an install takes only the sheet with
// the recorded fingerprint; and the Ledger's nightly check (98) accepts what
// the push writes. Drive and GitHub are stand-ins behind fetch.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const lib = require('../../tools/kos-library/release.js');
const pub = require('../../tools/kos-library/publish.js');
const { findLibrary } = require('../../tools/kos-library/find.js');
const { driveClient } = require('../../tools/notebook-publish/publish.js');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const CODE = lib.current();
const RECORD = lib.readRecord();
const OWNER = ['the.operator', 'school.example'].join('@');
const SHA = 'ab'.repeat(32);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kos-library-test-'));

// ── the release record ───────────────────────────────────────────────────────

test('the record is up to date with the code (CI runs --check)', () => {
  assert.deepEqual(lib.plan(RECORD, CODE).changes, []);
  assert.deepEqual(Object.keys(RECORD.prompts), Object.keys(CODE.prompts));
  assert.deepEqual(Object.keys(RECORD.flows), ['Flow 1', 'Flow 2', 'Flow 3', 'Flow 4', 'Flow 6']);
  Object.values(RECORD.prompts).forEach((p) => assert.ok(p.from >= 1 && p.from <= p.version));
  assert.equal(lib.noteOf(RECORD.note), RECORD.note);
});

test('a changed prompt goes out with its code; said to be wording only, the code that could use the last one can use it', () => {
  const now = { prompts: { ...CODE.prompts, FLOW_2: { ...CODE.prompts.FLOW_2, text: 'Another wording.' } }, flows: CODE.flows };
  const had = { ...RECORD, release: 7, prompts: { ...RECORD.prompts, FLOW_2: { ...RECORD.prompts.FLOW_2, version: 5, from: 3 } } };
  const byDefault = lib.plan(had, now);
  assert.deepEqual(byDefault.record.prompts.FLOW_2, { version: 6, sha256: lib.sha256('Another wording.'), from: 6, fixed: CODE.prompts.FLOW_2.fixed });
  assert.equal(byDefault.record.release, 7, 'the number goes up only with --next');
  assert.deepEqual(byDefault.changes, ['FLOW_2: wording 6, with the next update']);
  const wording = lib.plan(had, now, { wording: ['FLOW_2'] });
  assert.deepEqual([wording.record.prompts.FLOW_2.version, wording.record.prompts.FLOW_2.from], [6, 3]);
  assert.deepEqual(wording.changes, ['FLOW_2: wording 6, overnight for teachers whose code has 3 or later']);
  const next = lib.plan(had, now, { next: 'Shorter feedback.' }).record;
  assert.deepEqual([next.release, next.note, next.prompts.FLOW_2.from], [8, 'Shorter feedback.', 6]);
  assert.throws(() => lib.plan(had, now, { wording: ['FLOW_4'] }), /FLOW_4's wording is the one already recorded/);
  assert.throws(() => lib.plan(had, now, { wording: ['FLOW_9'] }), /FLOW_9 is not a prompt/);
  assert.throws(() => lib.plan({ ...had, prompts: {} }, now, { wording: ['FLOW_2'] }), /FLOW_2 is new/);
});

test('--wording is refused when the change touches what code fills in or looks for; a real reword passes', () => {
  // What each prompt's change is worked out from is the Ledger's own (40), tried there on each kind of change.
  const S = (f) => path.join(ROOT, 'cas-ccps', 'scripts', f);
  const { exported } = loadGasFiles([S('00_SharedConfig.js'), S('00c_CentralLedgerShared.js'), S('00d_TeacherDashboardShared.js'), S('00e_StudentDashboardShared.js'),
    S('15b_StudioFlowPrompts_Flow2_Revised.js'), S('40_FlowPrompts.js')], ['flowPromptFixed_']);
  const as = (key, from, to) => {
    assert.ok(CODE.prompts[key].text.includes(from), from);
    const text = CODE.prompts[key].text.split(from).join(to);
    return { prompts: { ...CODE.prompts, [key]: { ...CODE.prompts[key], text, fixed: lib.sha256(exported.flowPromptFixed_(text)) } }, flows: CODE.flows };
  };
  const reword = lib.plan(RECORD, as('FLOW_2', 'Never mention this level.', 'Say nothing of this level.'), { wording: ['FLOW_2'] });
  assert.equal(reword.record.prompts.FLOW_2.from, RECORD.prompts.FLOW_2.from);
  assert.equal(reword.record.prompts.FLOW_2.fixed, RECORD.prompts.FLOW_2.fixed);
  const more = as('FLOW_2', '[SYSTEM: APPROVED]', '[SYSTEM: PASSED]');
  assert.throws(() => lib.plan(RECORD, more, { wording: ['FLOW_2'] }), /FLOW_2 changed in more than wording: .* record it without --wording/);
  assert.equal(lib.plan(RECORD, more).record.prompts.FLOW_2.from, RECORD.prompts.FLOW_2.version + 1);
  const other = { ...RECORD, prompts: { ...RECORD.prompts, FLOW_1: { ...RECORD.prompts.FLOW_1, fixed: SHA } } };
  assert.deepEqual(lib.plan(other, CODE).changes, ['FLOW_1: what code relies on in it is worked out another way now']);
  assert.deepEqual(lib.plan(other, CODE).record, RECORD, 'the same version of the same wording');
});

test('a wording taken back in git goes above the one the library has, so teachers get it back', () => {
  const v = RECORD.prompts.FLOW_4;
  const o = lib.parseArgs(['--above', 'FLOW_4:' + (v.version + 2), '--wording', 'FLOW_4']);
  const back = lib.plan(RECORD, CODE, o);
  assert.deepEqual(back.record.prompts.FLOW_4, { ...v, version: v.version + 3 }, 'the same text, under a version of its own, for the code it had');
  assert.deepEqual(lib.plan(back.record, CODE).changes, []);
  assert.equal(lib.plan(RECORD, CODE, { above: { FLOW_4: v.version + 2 } }).record.prompts.FLOW_4.from, v.version + 3, 'without --wording, with the next update');
  assert.equal(lib.plan(RECORD, CODE, { above: { FLOW_4: v.version } }).record.prompts.FLOW_4.version, v.version + 1, 'the same number, on other words');
  assert.throws(() => lib.plan(RECORD, CODE, { above: { FLOW_4: v.version - 1 } }), /recorded as version \d+: --above is for that one or a higher one/);
  assert.throws(() => lib.plan(RECORD, CODE, { above: { FLOW_9: 4 } }), /FLOW_9 is not a prompt/);
  assert.throws(() => lib.parseArgs(['--above', 'FLOW_4']), /e\.g\. --above FLOW_2:3/);
});

test('a flow\'s version goes up when what its steps are bound to changes, not when a note is reworded', () => {
  const rows = [['Flow 1', 'trigger', 'T', 1, 'Status', 'x', 'Trigger on Status = READY. Words.'],
    ['Flow 2', 'read', 'T', 2, 'Name', 'x', ''], ['Flows 3/4/5', 'return', 'T', 3, 'Back', 'x', ''], ['Flow 6', 'read', 'T', 4, 'Code', 'x', '']];
  const but = (i, j, v) => lib.flowFingerprints(rows.map((r, n) => (n === i ? r.map((c, m) => (m === j ? v : c)) : r)));
  const was = lib.flowFingerprints(rows);
  assert.deepEqual(but(0, 6, 'Trigger on Status = READY. Other words.'), was);
  const changed = (now) => Object.keys(was).filter((f) => now[f] !== was[f]);
  assert.deepEqual(changed(but(0, 6, 'Trigger on Status = DONE. Words.')), ['Flow 1']);
  assert.deepEqual(changed(but(1, 3, 5)), ['Flow 2'], 'a column that moved');
  assert.deepEqual(changed(but(2, 4, 'Other')), ['Flow 3', 'Flow 4'], 'a row for both');
  assert.throws(() => lib.flowFingerprints(rows.slice(1)), /no rows for Flow 1/);
  const moved = lib.plan(RECORD, { ...CODE, flows: { ...CODE.flows, 'Flow 6': SHA } }).record.flows;
  assert.deepEqual([moved['Flow 6'].version, moved['Flow 1'].version], [RECORD.flows['Flow 6'].version + 1, RECORD.flows['Flow 1'].version]);
  assert.equal(lib.plan(RECORD, CODE, { flow: ['Flow 2'] }).record.flows['Flow 2'].version, RECORD.flows['Flow 2'].version + 1, 'said by hand');
});

test('the record refuses a link for a fingerprint, and a note the notice can\'t show', () => {
  assert.throws(() => lib.plan(RECORD, CODE, { library: 'https://docs.example/d/abc' }), /never the file's ID or link/);
  assert.equal(lib.plan(RECORD, CODE, { library: SHA }).record.library, SHA);
  for (const bad of ['', '  ', 'x'.repeat(201), 'two\nlines', '=1+1']) assert.throws(() => lib.plan(RECORD, CODE, { next: bad }), Error, JSON.stringify(bad));
  assert.throws(() => lib.parseArgs(['--check', '--next', 'x']), /goes alone/);
  assert.throws(() => lib.parseArgs(['--next']), /needs a value/);
  assert.deepEqual(lib.parseArgs(['--wording', 'FLOW_1, FLOW_2', '--wording=FLOW_4']), { check: false, wording: ['FLOW_1', 'FLOW_2', 'FLOW_4'] });
});

// ── the sheet ────────────────────────────────────────────────────────────────

/** Drive and GitHub behind fetch. released: the release numbers whose package is on GitHub. */
function google({ released = [], files = [], me = OWNER, domainSearch = true } = {}) {
  const g = { files: files.slice(), calls: [], released, damage: null };
  const res = (body, status = 200) => ({ ok: status < 300, status, json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
  const shown = (f) => ({ id: f.id, name: f.name, properties: f.properties, appProperties: f.appProperties, webViewLink: 'https://docs.example/' + f.id });
  const props = (f, meta) => ['properties', 'appProperties'].forEach((k) => Object.entries(meta[k] || {}).forEach(([p, v]) => {
    f[k] = f[k] || {};
    if (v === null) delete f[k][p]; else f[k][p] = v;
    assert.ok(Buffer.byteLength(p + v) <= 124, `Drive refuses a property this long: ${p}`);
  }));
  g.fetch = async (url, init = {}) => {
    const method = init.method || 'GET', u = new URL(url);
    if (u.host === 'oauth2.googleapis.com') return res({ access_token: 'TOKEN-SECRET' });
    if (u.host === 'github.com') {
      const n = Number(/installer-(\d+)\/package\.json$/.exec(u.pathname)[1]);
      if (g.github) return res('', g.github);
      return g.released.includes(n) ? res({ release: n, note: `What release ${n} brings.`, file: 'KOS-installer-abcdef1.zip', sha256: SHA, ...g.manifest }) : res('', 404);
    }
    g.calls.push(`${method} ${u.pathname.split('/').slice(-1)[0]}`);
    assert.equal(init.headers.Authorization, 'Bearer TOKEN-SECRET');
    if (u.pathname.endsWith('/about')) return res({ user: { emailAddress: me } });
    const f = g.files.find((x) => u.pathname.includes('/files/' + x.id));
    if (u.pathname.startsWith('/upload/')) {
      const b = /boundary=(\S+)/.exec(init.headers['Content-Type'])[1];
      const [meta, csv] = init.body.split('--' + b).slice(1, 3).map((p) => p.split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n$/, ''));
      const m = JSON.parse(meta), into = f || { id: 'SHEET' + 'x'.repeat(30) + g.files.length, owner: me, permissions: [{ type: 'user', role: 'owner' }] };
      assert.match(init.body, /Content-Type: text\/csv/);
      if (!f) { Object.assign(into, { name: m.name, mimeType: m.mimeType }); g.files.push(into); }
      props(into, m);
      into.csv = csv;
      return res({ id: into.id, webViewLink: 'https://docs.example/' + into.id });
    }
    if (u.pathname.endsWith('/export')) return res((g.damage || ((t) => t))(f.csv.replace(/\r\n/g, '\n')));
    if (u.pathname.endsWith('/permissions')) {
      if (method === 'GET') return res({ permissions: f.permissions });
      f.permissions.push(JSON.parse(init.body));
      return res({ id: 'P' });
    }
    if (method === 'PATCH') { props(f, JSON.parse(init.body)); return res({ id: f.id }); }
    const corpora = u.searchParams.get('corpora') || 'user', q = u.searchParams.get('q');
    assert.match(q, /mimeType='application\/vnd\.google-apps\.spreadsheet' and trashed=false/);
    if (corpora === 'domain' && !domainSearch) return res('no domain', 403);
    const all = g.files.filter((x) => !x.trashed && (x.name === pub.TITLE || (x.properties || {}).kosRole === 'library'))
      .filter((x) => (corpora === 'user' ? x.owner === me || (x.given || []).includes(me) : (x.permissions || []).some((p) => p.type === 'domain' && p.allowFileDiscovery)))
      
      .filter((x) => !/'me' in owners/.test(q) || x.owner === me).map(shown);
    // Google may give any page short, with the rest behind a token.
    const from = Number(u.searchParams.get('pageToken') || 0);
    return res({ files: all.slice(from, from + 2), ...(all.length > from + 2 ? { nextPageToken: String(from + 2) } : {}) });
  };
  return g;
}

/** The operator's laptop: a registry, clasp's sign-in, and this checkout with `record` for its release record. */
function operator(o = {}) {
  const w = { registry: tmp(), home: tmp(), g: google(o), lines: [] };
  fs.writeFileSync(path.join(w.home, '.clasprc.json'), JSON.stringify({ tokens: { default: { client_id: 'c', client_secret: 's', refresh_token: 'r' } } }));
  w.root = tmp();
  for (const d of ['tests', 'cas-ccps']) fs.symlinkSync(path.join(ROOT, d), path.join(w.root, d));
  w.record = (r) => {
    fs.mkdirSync(path.join(w.root, 'tools', 'kos-library'), { recursive: true });
    fs.writeFileSync(path.join(w.root, lib.RECORD_REL), JSON.stringify({ ...RECORD, ...r }));
  };
  w.record({ release: 2, ...o.record });
  w.go = (share = false) => { w.lines = []; return pub.publishLibrary({ registry: w.registry, repoRoot: w.root, share, env: { clasp_config_auth: w.home }, fetchFn: w.g.fetch, log: (l) => w.lines.push(l) }); };
  w.sheet = () => w.g.files[0];
  w.cells = () => pub.parseCsv(w.sheet().csv);
  w.said = () => w.lines.join('\n');
  return w;
}

test('the first run makes the sheet, read back before it names a release; the next leaves it alone', async () => {
  const w = operator({ released: [1, 2] });
  assert.equal(await w.go(), 0);
  assert.equal(w.g.files.length, 1);
  assert.deepEqual(w.sheet().properties, { kosRole: 'library', kosRelease: '2', kosFile: 'KOS-installer-abcdef1.zip', kosSha256: SHA });
  assert.deepEqual(w.g.calls, ['GET files', 'POST files', 'GET export', 'PATCH ' + w.sheet().id, 'GET permissions'], 'named only after the read-back');
  const rows = w.cells();
  assert.deepEqual(rows[0], pub.HEADERS);
  assert.deepEqual(rows.filter((r) => r[0] === 'release'), [['release', 'KOS', '2', '', '', 'What release 2 brings.']]);
  assert.deepEqual(rows.filter((r) => r[0] === 'prompt').map((r) => r[1]), Object.keys(CODE.prompts));
  assert.deepEqual(rows.filter((r) => r[0] === 'flow').map((r) => [r[1], r[2]]), Object.entries(RECORD.flows).map(([n, f]) => [n, String(f.version)]));
  assert.match(w.said(), /made and written \(release 2, 7 prompts, 5 flows\)/);
  assert.match(w.said(), /Only you can open it/);
  assert.ok(w.said().includes(lib.sha256(w.sheet().id)), 'the fingerprint to record');
  assert.ok(!w.said().includes('TOKEN-SECRET'));
  const kept = fs.readFileSync(path.join(w.registry, pub.REGISTRY_FILE), 'utf8');
  assert.ok(!kept.includes(w.sheet().id), 'and its fingerprint only, here too');

  w.g.calls.length = 0;
  w.record({ release: 2, library: lib.sha256(w.sheet().id) });
  await w.go();
  assert.deepEqual(w.g.calls, ['GET files', 'GET export', 'GET permissions'], 'read, not written');
  assert.match(w.said(), /up to date \(release 2\)/);
  assert.doesNotMatch(w.said(), /fingerprint/);
  w.record({ release: 2, library: SHA });
  await w.go();
  assert.match(w.said(), /NOT the one recorded, so installs refuse it/);
});

test('a release whose package isn\'t on GitHub isn\'t named: the newest that is stays, with its own note', async () => {
  const w = operator({ released: [1] });
  await w.go();
  assert.equal(w.sheet().properties.kosRelease, '1');
  assert.deepEqual(w.cells().find((r) => r[0] === 'release').slice(2), ['1', '', '', 'What release 1 brings.']);
  assert.match(w.said(), /installer-2 isn't on GitHub yet, so teachers aren't told of it/);
  w.g.released = [1, 2];
  await w.go();
  assert.equal(w.g.files.length, 1, 'the same sheet');
  assert.equal(w.sheet().properties.kosRelease, '2');
  assert.doesNotMatch(w.said(), /isn't on GitHub/);

  const none = operator();
  await none.go();
  assert.deepEqual(none.sheet().properties, { kosRole: 'library' }, 'no package, so none named: but the sheet is there to share and record');
  assert.equal(none.cells().find((r) => r[0] === 'release')[2], '0');
  const down = operator({ released: [1, 2] });
  down.g.github = 503;
  await assert.rejects(down.go(), /GitHub answered 503/, 'not the same as "not there"');
  assert.equal(down.g.files.length, 0);
  const odd = operator({ released: [2] });
  odd.g.manifest = { file: '../../evil.zip' };
  await assert.rejects(odd.go(), /doesn't describe release 2/);
});

test('the push says which new wordings teachers get tonight, once', async () => {
  const w = operator({ released: [2] });
  await w.go();
  assert.doesNotMatch(w.said(), /New wording/, 'a first sheet has nothing new');
  const at = (version, from, more) => w.record({ release: 2, prompts: { ...RECORD.prompts, FLOW_4: { ...RECORD.prompts.FLOW_4, version, from }, ...more } });
  at(9, 8, { FLOW_1: { ...RECORD.prompts.FLOW_1, version: 5, from: 5 } });
  await w.go();
  assert.deepEqual(w.lines.filter((l) => /New wording/.test(l)), ['  New wording of FLOW_1: teachers get it with the update that brings its code.', '  New wording of FLOW_4: teachers get it tonight.']);
  await w.go();
  assert.doesNotMatch(w.said(), /New wording/);
});

test('a lower version than the library\'s is not written, since teachers would keep the higher one: it says what to do', async () => {
  const w = operator({ released: [2] });
  const at = (version) => w.record({ release: 2, prompts: { ...RECORD.prompts, FLOW_4: { ...RECORD.prompts.FLOW_4, version } } });
  at(9);
  await w.go();
  const good = w.sheet().csv;
  at(7); // the change taken back with git, or an older checkout
  await assert.rejects(w.go(), /other wording than this checkout, under the same version or a newer one \(FLOW_4: 9, here 7\)\. If this is an older copy of KOS, .*--latest\. If a change was taken back .*release\.js --above FLOW_4:9, with --wording/);
  assert.equal(w.sheet().csv, good);
  // Undone in git and another change recorded since, under the number the library has on other words.
  w.record({ release: 2, prompts: { ...RECORD.prompts, FLOW_4: { ...RECORD.prompts.FLOW_4, version: 9, from: 9 } } });
  await assert.rejects(w.go(), /\(FLOW_4: 9, here 9\).*--above FLOW_4:9/);
  assert.equal(w.sheet().csv, good);
  // A version someone typed into the sheet is no version the push wrote.
  at(9);
  w.sheet().csv = good.replace(/"FLOW_4","9"/, '"FLOW_4","99"');
  assert.notEqual(w.sheet().csv, good);
  await w.go();
  assert.equal(w.sheet().csv, good);
});

test('a sheet that doesn\'t read back names nothing new, and the next run writes it again', async () => {
  const w = operator({ released: [1] });
  await w.go();
  w.g.released = [1, 2];
  w.g.damage = (t) => t.replace(/feedback/, 'feedbak');
  await assert.rejects(w.go(), /did not read back/);
  assert.deepEqual([w.sheet().properties.kosRelease, w.sheet().appProperties.kosHash], ['1', '']);
  w.g.damage = null;
  await w.go();
  assert.equal(w.sheet().properties.kosRelease, '2');
});

test('an edit made in the sheet, which the Ledgers refuse or would believe, is written over by the next run', async () => {
  const w = operator({ released: [1, 2] });
  await w.go();
  const good = w.sheet().csv;
  for (const [from, to] of [['feedback', 'feedbak'], ['"KOS","2"', '"KOS","9"']]) {
    assert.ok(good.includes(from));
    w.sheet().csv = good.replace(from, to);
    await w.go();
    assert.equal(w.sheet().csv, good);
    assert.match(w.said(), /Library: written \(release 2/);
  }
});

test('it never goes back: an older checkout, or a package that is gone from GitHub, changes nothing and says why', async () => {
  const w = operator({ released: [1, 2] });
  await w.go();
  const was = JSON.stringify(w.sheet());
  w.record({ release: 1 });
  await assert.rejects(w.go(), /names release 2 and this checkout is release 1: download a new KOS-main zip and add --latest/);
  w.record({ release: 2 });
  w.g.released = [];
  await assert.rejects(w.go(), /names release 2, and its package isn't on GitHub any more \(or the repo is private\)/);
  assert.equal(JSON.stringify(w.sheet()), was);
});

test('a school that refuses the sharing still leaves the library made, its fingerprint said, and later pushes keeping it', async () => {
  const w = operator({ released: [2], me: ['a', 'gmail.com'].join('@') });
  assert.equal(await w.go(true), 1);
  assert.match(w.said(), /made and written[\s\S]*Written, but not shared: this sign-in is a personal account/);
  assert.ok(w.said().includes(lib.sha256(w.sheet().id)));
  assert.ok(fs.existsSync(path.join(w.registry, pub.REGISTRY_FILE)));
});

test('two library sheets, or a record behind the code: nothing is written', async () => {
  const w = operator({ released: [2] });
  await w.go();
  w.g.files.push({ ...w.sheet(), id: 'ANOTHER' });
  await assert.rejects(w.go(), /2 library sheets in your Drive/);
  const old = operator({ released: [2], record: { prompts: { ...RECORD.prompts, FLOW_4: { ...RECORD.prompts.FLOW_4, sha256: SHA } } } });
  await assert.rejects(old.go(), /release record is behind the code/);
  assert.equal(old.g.files.length, 0);
});

test('sharing: only when asked, view-only, for the school of the account; anything looser is said', async () => {
  const w = operator({ released: [2] });
  await w.go(true);
  assert.deepEqual(w.sheet().permissions[1], { type: 'domain', role: 'reader', domain: 'school.example', allowFileDiscovery: true });
  assert.match(w.said(), /anyone at school\.example can now view it/);
  await w.go(true);
  assert.equal(w.sheet().permissions.length, 2, 'once');
  assert.match(w.said(), /Your school can view it and find it in search/);
  w.sheet().permissions[1].allowFileDiscovery = false;
  await w.go(true);
  assert.match(w.said(), /not find it in search, so no new install can/);
  w.sheet().permissions[1].role = 'writer';
  w.sheet().permissions.push({ type: 'anyone', role: 'reader' });
  await w.go(true);
  assert.match(w.said(), /WARNING: your whole school can change it/);
  assert.match(w.said(), /WARNING: anyone with the link can open it/);
  const byName = operator({ released: [2] });
  await byName.go();
  byName.sheet().permissions.push({ type: 'user', role: 'reader' });
  await byName.go();
  assert.match(byName.said(), /Only you and the people you shared it with can open it/);
  assert.doesNotMatch(byName.said(), /WARNING/);
  byName.sheet().permissions.push({ type: 'group', role: 'writer' });
  await byName.go();
  assert.match(byName.said(), /WARNING: someone you shared it with by name can change it/);
});

test('the sheet\'s text: quotes, commas and lines survive; what a sheet would change is refused', () => {
  const rows = [['a', '1', 'say "hi", then\nstop', '']];
  assert.deepEqual(pub.parseCsv(pub.toCsv(rows)), rows);
  assert.deepEqual(pub.parseCsv('\uFEFFa,b\n"x",'), [['a', 'b'], ['x', '']]);
  const withText = (text) => pub.libraryRows(RECORD, { FLOW_1: { ...CODE.prompts.FLOW_1, text } }, null);
  assert.throws(() => withText('=IMPORTRANGE(1)'), /starts with =/);
  assert.throws(() => withText('x'.repeat(50001)), /a cell holds 50000/);
});

test('an install finds the sheet with the recorded fingerprint and no other, whatever it is called', async () => {
  const w = operator({ released: [1, 2] });
  await w.go(true);
  const TEACHER = ['a.teacher', 'school.example'].join('@');
  const real = w.sheet();
  const fake = { id: 'FAKE' + 'y'.repeat(30), name: pub.TITLE, owner: TEACHER, permissions: [], properties: { ...real.properties, kosRelease: '99' } };
  const g = google({ files: [fake, real], me: TEACHER });
  const drive = await driveClient({ client_id: 'c', refresh_token: 'r' }, g.fetch);
  const fp = lib.sha256(real.id);
  assert.deepEqual(await findLibrary(drive, fp), { id: real.id, release: 2, file: 'KOS-installer-abcdef1.zip', sha256: SHA });
  real.name = 'Renamed';
  assert.equal((await findLibrary(drive, fp)).release, 2, 'by its mark');
  real.properties = { kosRole: 'library', kosRelease: '3', kosFile: '../x.zip', kosSha256: SHA };
  assert.deepEqual(await findLibrary(drive, fp), { id: real.id, release: 0, file: '', sha256: '' }, 'a package it can\'t mean');
  assert.equal(await findLibrary(drive, SHA), null);
  assert.equal(await findLibrary(drive, ''), null, 'no library recorded yet');
  assert.ok(g.calls.every((c) => c === 'GET files'), 'it only looks');
  const crowd = google({ files: Array.from({ length: 5 }, (_, i) => ({ ...fake, id: 'DECOY' + i, owner: 'x', permissions: real.permissions })).concat(real), me: TEACHER });
  assert.equal((await findLibrary(await driveClient({ client_id: 'c', refresh_token: 'r' }, crowd.fetch), fp)).id, real.id, 'behind other sheets of the same name');

  const alone = google({ files: [real], me: TEACHER, domainSearch: false });
  const d2 = await driveClient({ client_id: 'c', refresh_token: 'r' }, alone.fetch);
  await assert.rejects(findLibrary(d2, fp), /403/, 'couldn\'t look isn\'t "not there"');
  real.given = [TEACHER];
  assert.equal((await findLibrary(d2, fp)).id, real.id, 'shared with this teacher by hand');
});

test('what the push writes, a teacher\'s Ledger accepts, every prompt to the letter', async () => {
  const w = operator({ released: [2] });
  await w.go();
  const S = (f) => path.join(ROOT, 'cas-ccps', 'scripts', f);
  const { exported } = loadGasFiles(['00_SharedConfig.js', '00c_CentralLedgerShared.js', '00d_TeacherDashboardShared.js', '00e_StudentDashboardShared.js', '98_KosLibrary.js'].map(S),
    ['kosLibraryChecked_', 'KL_HEADERS', 'KL_NOTE_MAX']);
  assert.deepEqual([...exported.KL_HEADERS], pub.HEADERS);
  assert.equal(exported.KL_NOTE_MAX, lib.NOTE_MAX);
  // As a sheet gives it back: numbers as numbers.
  const cells = w.cells().map((r) => r.map((c, i) => ((i === 2 || i === 3) && /^\d+$/.test(c) ? Number(c) : c)));
  const got = exported.kosLibraryChecked_(cells);
  assert.deepEqual({ ...got.release }, { number: 2, note: 'What release 2 brings.' });
  assert.equal(got.rows.find((r) => r[1] === 'FLOW_2')[5], CODE.prompts.FLOW_2.text);
  assert.match(CODE.prompts.FLOW_2.text, /[^\x00-\x7F]/, 'with letters outside ASCII, which both sides must fingerprint alike');
});
