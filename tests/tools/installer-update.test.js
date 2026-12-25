'use strict';
// tools/installer/update.js, the update window ("Update KOS.cmd"), against a
// stand-in for the person, the library and GitHub, on real small packages.
// Pins: only the file the library names, by SHA-256, is ever used; a package
// that isn't one, or is another release, changes nothing; a step that fails
// midway is undone, and a swap stopped dead is done again; a program that is
// running is renamed, not written over; one window at a time; what is in place but not pushed is pushed, once; a new
// permission is asked for until the person says done; and it prints plain
// ASCII with no file ID outside a link.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const run = require('../../tools/clasp-sync/run.js');
const kos = require('../../tools/installer/kos.js');
const { Closed } = require('../../tools/installer/setup.js');
const { update, unpack, swapIn, recordLive, liveRelease, LIVE_FILE, WORK_DIR, MARKER_FILES } = require('../../tools/installer/update.js');
const { readRecord, releaseFileUrl } = require('../../tools/kos-library/release.js');
const { writeZip } = require('../../tools/lib/zip.js');

const ROOT = path.join(__dirname, '..', '..');
const ME = ['teacher.two', 'example.org'].join('@');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kos-update-test-'));
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const RELEASE_JSON = 'code/tools/kos-library/release.json';

/** A small KOS package's files, each saying which release it is from. */
function files(release, over = {}) {
  const f = {
    'kos.cmd': 'the same in every release', 'Update KOS.cmd': 'window ' + release, 'README.txt': 'readme ' + release,
    'node/node.exe': 'node', 'node/LICENSE': 'license',
    'clasp/clasp.cmd': 'clasp ' + release, 'clasp/node_modules/@google/clasp/build/src/index.js': 'clasp ' + release,
    'code/tools/clasp-sync/run.js': 'run ' + release, 'code/tools/installer/kos.js': 'kos ' + release, 'code/tools/installer/update.js': 'update ' + release,
    [RELEASE_JSON]: JSON.stringify({ release }),
    ['code/only-in-' + release]: '', ...over,
  };
  Object.keys(f).forEach((k) => { if (f[k] === null) delete f[k]; });
  return f;
}
const zipOf = (f) => writeZip(Object.entries(f).map(([n, t]) => ['KOS/' + n, t]));

/** Everything under a folder but the update's own, as { path: text }. */
function tree(dir, at = '') {
  const out = {};
  for (const e of fs.readdirSync(path.join(dir, at), { withFileTypes: true })) {
    const rel = at ? `${at}/${e.name}` : e.name;
    if (rel === WORK_DIR) continue;
    if (e.isDirectory()) Object.assign(out, tree(dir, rel));
    else out[rel] = fs.readFileSync(path.join(dir, rel), 'utf8');
  }
  return out;
}

/** A laptop with release o.here in place (o.live pushed), and a library that names o.newest. */
function world(o = {}) {
  const o2 = { here: 1, live: 1, newest: 2, ...o };
  const base = tmp(), home = path.join(base, 'KOS'), registry = path.join(base, 'KOS-install');
  for (const [f, t] of Object.entries(files(o2.here))) { fs.mkdirSync(path.dirname(path.join(home, f)), { recursive: true }); fs.writeFileSync(path.join(home, f), t); }
  const cas = (p, f, t) => { fs.mkdirSync(path.join(registry, 'cas-ccps', p), { recursive: true }); fs.writeFileSync(path.join(registry, 'cas-ccps', p, f), t); };
  if (!o2.notSetUp) {
    fs.mkdirSync(registry, { recursive: true });
    fs.writeFileSync(path.join(registry, run.INSTALL_FILE), JSON.stringify({ name: 'KOS', account: ME, projects: run.CAS_INSTALL_PROJECTS }));
    run.CAS_INSTALL_PROJECTS.forEach((p) => cas(p, '.clasp.json', JSON.stringify({ scriptId: 'SCRIPT-' + p, parentId: 'FILE-' + p })));
    cas('teacher-dashboard', 'deployments.txt', 'AKfyTEACHER\n');
    cas('student-dashboard', 'deployments.txt', 'AKfySTUDENT\n');
  }
  const where = { home, code: path.join(home, 'code'), registry };
  if (o2.live && !o2.notSetUp) fs.writeFileSync(path.join(registry, LIVE_FILE), JSON.stringify({ release: o2.live }));
  const zip = o2.zip || zipOf(files(o2.newest));
  const answers = (o2.answers || []).slice(), fail = { ...(o2.fail || {}) };
  const w = { home, registry, where, said: [], asked: [], opened: [], ran: [], got: [], restarts: 0, tree: () => tree(home) };
  w.lib = { id: 'LIBRARYFILE', release: o2.newest, file: 'KOS-installer-abcdef1.zip', sha256: sha(zip) };
  w.say = (t) => w.said.push(t);
  w.ask = async (q) => {
    assert.ok(w.asked.push(q.trim()) < 60, 'it asks for ever: ' + q);
    const at = answers.findIndex(([part]) => q.includes(part));
    const reply = at === -1 ? (/Type done/.test(q) ? 'done' : '') : answers.splice(at, 1)[0][1];
    if (reply === Closed) throw new Closed();
    return typeof reply === 'function' ? reply(w) || '' : reply;
  };
  w.open = (u) => w.opened.push(u);
  w.account = () => (o2.signedOut && !w.ran.includes('login') ? '' : ME);
  w.permissionMissing = async () => false;
  w.library = async () => { if (o2.library === 'down') throw new Error('no network'); return o2.library === null ? null : w.lib; };
  w.download = (url, file) => {
    w.got.push(url);
    const way = (o2.downloads || []).shift();
    if (way === 'fails') return 1;
    fs.writeFileSync(file, way === 'another file' ? Buffer.concat([zip, Buffer.from('x')]) : zip);
    return 0;
  };
  w.kos = (args) => {
    w.ran.push(args.join(' '));
    if (fail[args[0]]) { fail[args[0]]--; return 1; }
    if (args[0] === 'push') {
      recordLive(where);
      if (o2.approvals) fs.writeFileSync(path.join(registry, run.APPROVALS_FILE), JSON.stringify(o2.approvals));
    }
    return 0;
  };
  w.restart = () => { w.restarts++; assert.ok(w.restarts < 3, 'it restarts for ever'); return w.go(); };
  w.go = () => update(w, where);
  w.text = () => w.said.concat(w.asked).join('\n');
  return w;
}
const inPlace = (w) => readRecord(w.where.code).release;

test('an update: downloaded, checked, put in place, pushed by the new release, and nothing left behind', async () => {
  const w = world();
  fs.writeFileSync(path.join(w.home, 'my notes.txt'), 'the teacher\'s own');
  const node = fs.statSync(path.join(w.home, 'node', 'node.exe')).ino;
  assert.equal(await w.go(), 0);
  assert.deepEqual(w.got, [releaseFileUrl(2, 'KOS-installer-abcdef1.zip')]);
  assert.match(w.got[0], /^https:\/\/github\.com\/adamberneche-afk\/KOS\/releases\/download\/installer-2\/KOS-installer-abcdef1\.zip$/);
  assert.deepEqual(w.tree(), { ...files(2), 'my notes.txt': 'the teacher\'s own' }, 'release 2 whole, release 1\'s files gone, the teacher\'s own file there');
  assert.equal(fs.statSync(path.join(w.home, 'node', 'node.exe')).ino, node, 'one that didn\'t change isn\'t touched');
  assert.equal(w.restarts, 1, 'the new release\'s own code pushes');
  assert.deepEqual(w.ran, ['push']);
  assert.equal(liveRelease(w.where), 2);
  assert.equal(fs.existsSync(path.join(w.home, WORK_DIR)), false);
  assert.deepEqual(w.opened, ['https://script.google.com/a/macros/example.org/s/AKfyTEACHER/exec']);
  assert.match(w.text(), /Release 2 of KOS is ready\. This is release 1\.[\s\S]*no class is using KOS[\s\S]*up to date: release 2/);

  w.said.length = w.asked.length = w.ran.length = w.got.length = w.opened.length = 0;
  assert.equal(await w.go(), 0);
  assert.deepEqual([w.ran, w.got, w.asked, w.opened], [[], [], [], []], 'opened again: nothing to do, and it asks nothing');
  assert.match(w.text(), /up to date: release 2/);
});

test('what it says is plain ASCII, fits the window, and shows an ID only in a link', async () => {
  const w = world({ downloads: ['fails', 'another file'], fail: { push: 1 }, approvals: { 'central-ledger': ['x/drive'], 'teacher-dashboard': ['x/drive'] } });
  await w.go();
  const lines = w.text().split('\n');
  assert.deepEqual(lines.filter((l) => /[^\x20-\x7E]/.test(l)), []);
  assert.deepEqual(lines.filter((l) => l.length > 100 && !l.includes('https://')), []);
  assert.deepEqual(lines.filter((l) => /LIBRARYFILE|SCRIPT-|FILE-|AKfy/.test(l) && !l.includes('https://')), []);
});

test('a download that fails, or isn\'t the file the library names, changes nothing and is tried again', async () => {
  const w = world({ downloads: ['fails', 'another file'] });
  const was = w.tree(), seen = [];
  const ask = w.ask;
  w.ask = async (q) => { if (/try again/.test(q)) seen.push(w.tree()); return ask(q); };
  assert.equal(await w.go(), 0);
  assert.deepEqual(seen, [was, was]);
  assert.equal(w.got.length, 3);
  assert.match(w.text(), /download didn't finish[\s\S]*Nothing was changed[\s\S]*not the file the library names, so it was not used[\s\S]*Nothing was changed/);
  assert.equal(inPlace(w), 2);

  const closed = world({ downloads: ['another file'], answers: [['try again', Closed]] });
  await assert.rejects(closed.go(), Closed);
  assert.deepEqual([closed.tree(), closed.ran], [was, []]);
});

test('unpack: a file that isn\'t a KOS package, or is another release, is refused; no name leaves the folder', () => {
  const at = (f) => { const d = tmp(), z = path.join(d, 'p.zip'); fs.writeFileSync(z, Buffer.isBuffer(f) ? f : zipOf(f)); return [z, path.join(d, 'new')]; };
  const refuses = (f, why, n = 2) => { const [z, d] = at(f); assert.throws(() => unpack(z, d, n), why); return path.dirname(d); };
  refuses(files(3), /says it is release 3, not 2/);
  refuses(files(2, { 'node/node.exe': null }), /has no node\/node\.exe/);
  refuses(files(2, { [RELEASE_JSON]: '{}' }), /says it is release undefined/);
  refuses(Buffer.from('not a zip at all, but long enough to be looked at'), /./);
  for (const bad of ['../out', 'code/../../../out', 'a\\..\\..\\out', 'C:/out', 'code//out']) {
    const d = refuses(files(2, { [bad]: 'x' }), /a name KOS does not use/);
    assert.deepEqual(fs.readdirSync(d).filter((f) => f === 'out'), []);
    assert.equal(fs.existsSync(path.join(path.dirname(d), 'out')), false);
  }
  const outside = writeZip([['OTHER/kos.cmd', 'x']]);
  refuses(outside, /a name KOS does not use: OTHER/);
  const [z, d] = at(files(2));
  unpack(z, d, 2);
  assert.deepEqual(tree(d), files(2));
});

test('swapIn: a step that fails partway is undone, wherever it is; Windows\' "in use" is waited for', (t) => {
  const rename = fs.renameSync;
  const make = () => {
    const w = world(), work = path.join(w.home, WORK_DIR), z = path.join(w.home, '..', 'p.zip');
    fs.writeFileSync(z, zipOf(files(2, { 'node/node.exe': 'a newer node' })));
    unpack(z, path.join(work, 'new'), 2);
    return { w, go: () => swapIn(w.home, path.join(work, 'new'), path.join(work, 'old')) };
  };
  const first = make();
  let steps = 0;
  t.mock.method(fs, 'renameSync', (a, b) => { steps++; return rename(a, b); });
  first.go();
  assert.equal(first.w.tree()['node/node.exe'], 'a newer node');
  assert.equal(fs.readFileSync(path.join(first.w.home, WORK_DIR, 'old', 'node', 'node.exe'), 'utf8'), 'node', 'the running one renamed, never written over');
  assert.equal(steps, 8, 'clasp, node.exe and the code twice each, two files at the top once: LICENSE and kos.cmd are the same');
  for (let bad = 1; bad <= steps; bad++) {
    const { w, go } = make(), was = w.tree();
    let n = 0;
    fs.renameSync = (a, b) => { if (++n === bad) throw Object.assign(new Error('no space'), { code: 'ENOSPC' }); return rename(a, b); };
    assert.throws(go, /no space/);
    assert.deepEqual(w.tree(), was, `failed at rename ${bad} of ${steps}`);
  }
  const busy = make();
  let refused = 2;
  fs.renameSync = (a, b) => { if (refused-- > 0) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return rename(a, b); };
  busy.go();
  assert.equal(inPlace(busy.w), 2);
});

test('stopped dead partway through the swap, the next run ends with the new release whole, and Update KOS.cmd is never missing', async (t) => {
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', rename);
  for (let stop = 0; stop <= 8; stop++) {
    const w = world({ zip: zipOf(files(2, { 'node/node.exe': 'a newer node' })) });
    let n = 0;
    // After `stop` renames nothing more happens, the undo included: the window is gone.
    fs.renameSync = (a, b) => { if (n < stop) { n++; rename(a, b); return; } n = 99; throw Object.assign(new Error('gone'), { code: 'GONE' }); };
    const ask = w.ask;
    w.ask = async (q) => { if (/try again/.test(q)) throw new Closed(); return ask(q); };
    if (stop < 8) await assert.rejects(w.go()); else await w.go();
    fs.renameSync = rename;
    w.ask = ask;
    assert.ok(fs.existsSync(path.join(w.home, 'Update KOS.cmd')), `stopped after ${stop}`);
    // The .cmd's first line (build.js, UPDATE_CMD).
    for (const d of ['code', 'clasp', 'node/node.exe']) {
      const old = path.join(w.home, WORK_DIR, 'old', d);
      if (!fs.existsSync(path.join(w.home, d)) && fs.existsSync(old)) rename(old, path.join(w.home, d));
    }
    assert.equal(await w.go(), 0);
    assert.deepEqual(w.tree(), files(2, { 'node/node.exe': 'a newer node' }), `stopped after ${stop}`);
    assert.deepEqual(w.ran, ['push']);
  }
});

test('one window at a time: a second says so and touches nothing; the first carries on; then another may', async () => {
  const w = world();
  const second = world();
  const ask = w.ask;
  let answer = null;
  w.ask = async (q) => {
    if (/Press Enter to start/.test(q)) {
      second.said.length = 0;
      answer = await update(second, w.where);
    }
    return ask(q);
  };
  assert.equal(await w.go(), 0);
  assert.equal(answer, 1);
  assert.match(second.text(), /already updating in another window/);
  assert.deepEqual([second.asked, second.got, second.ran], [[], [], []]);
  assert.equal(await w.go(), 0);
});

test('a file that went missing while unpacking (a virus scan, another window) is a package not used', (t) => {
  const d = tmp(), z = path.join(d, 'p.zip'), write = fs.writeFileSync;
  fs.writeFileSync(z, zipOf(files(2)));
  t.mock.method(fs, 'writeFileSync', (f, ...a) => { if (!String(f).endsWith('README.txt')) write(f, ...a); });
  assert.throws(() => unpack(z, path.join(d, 'new'), 2), /it has no README\.txt/);
});

test('closed at any question and opened again, it carries on: one push, one approval each', async () => {
  const o = { approvals: { 'central-ledger': ['x/drive'] } };
  const full = world(o);
  await full.go();
  assert.ok(full.asked.length >= 3);
  for (let i = 0; i < full.asked.length; i++) {
    const w = world(o), ask = w.ask;
    let n = 0;
    w.ask = async (q) => { if (n++ === i) throw new Closed(); return ask(q); };
    await assert.rejects(w.go(), Closed);
    assert.equal(await w.go(), 0, 'stopped at: ' + full.asked[i]);
    assert.equal(inPlace(w), 2);
    assert.deepEqual(w.ran, ['push'], 'stopped at: ' + full.asked[i]);
    assert.equal(fs.existsSync(path.join(w.registry, run.APPROVALS_FILE)), false, 'stopped at: ' + full.asked[i]);
  }
});

test('a release in place but not pushed is pushed, and again until it works; a newer package unzipped by hand is one', async () => {
  const w = world({ here: 2, live: 1, fail: { push: 2 } });
  assert.equal(await w.go(), 0);
  assert.deepEqual(w.ran, ['push', 'push', 'push']);
  assert.deepEqual(w.got, []);
  assert.equal(liveRelease(w.where), 2);
  const never = world({ here: 1, live: 0, newest: 1 });
  await never.go();
  assert.deepEqual(never.ran, ['push'], 'an install from before releases had numbers');
});

test('a new permission: each project once, the dashboards by 00_ApproveKos, the others by name; kept until done', async () => {
  const waiting = { 'teacher-dashboard': ['x/drive'], 'central-ledger': ['x/mail'], 'not-a-project': ['x'] };
  const w = world({ approvals: waiting, answers: [['Execution completed', ''], ['Execution completed', 'yes']] });
  assert.equal(await w.go(), 0);
  assert.deepEqual(w.opened.slice(0, 2), ['teacher-dashboard', 'central-ledger'].map((p) => 'https://script.google.com/d/' + 'SCRIPT-' + p + '/edit'));
  assert.match(w.text(), /The Teacher Dashboard: a page of code opens, on a file named 00_ApproveKos/);
  assert.match(w.text(), /click 43_DeployVersionMarker_CentralLedger[\s\S]*choose reportDeployVersion/);
  assert.equal(w.asked.filter((q) => /Execution completed/.test(q)).length, 4, 'Enter alone and "yes" don\'t count');
  assert.equal(fs.existsSync(path.join(w.registry, run.APPROVALS_FILE)), false);
  // Closed between two of them: the one that was done isn't asked again, and the other is.
  let words = 0;
  const half = world({ approvals: { 'teacher-dashboard': ['x'], 'central-ledger': ['x'] }, answers: [['Execution completed', () => { words++; return 'done'; }], ['Execution completed', Closed]] });
  await assert.rejects(half.go(), Closed);
  assert.equal(words, 1);
  half.opened.length = 0;
  await half.go();
  assert.deepEqual(half.opened, ['https://script.google.com/d/' + 'SCRIPT-central-ledger/edit']);
  // The files it names are the ones pushed, and each has the function.
  const map = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'gas-lint', 'project-map.json'), 'utf8'));
  const text = JSON.stringify(map);
  assert.deepEqual([...Object.keys(MARKER_FILES), 'student-dashboard', 'teacher-dashboard'].sort(), [...run.CAS_INSTALL_PROJECTS].sort());
  for (const [, file] of Object.values(MARKER_FILES)) {
    assert.ok(text.includes(`cas-ccps/scripts/${file}.js`), file);
    assert.match(fs.readFileSync(path.join(ROOT, 'cas-ccps', 'scripts', file + '.js'), 'utf8'), /function reportDeployVersion\(/);
  }
});

test('not set up, no library, or the wrong account: it says so and changes nothing', async () => {
  const none = world({ notSetUp: true });
  assert.equal(await none.go(), 1);
  assert.match(none.text(), /isn't set up on this laptop yet\. Open "Set up KOS" first/);
  for (const library of [null, 'down']) {
    const w = world({ library });
    assert.equal(await w.go(), 1);
    assert.match(w.text(), /couldn't look for a newer release/);
    assert.deepEqual([w.ran, w.got, inPlace(w)], [[], [], 1]);
    const behind = world({ library, here: 2, live: 1 });
    assert.equal(await behind.go(), 0, 'what is in place is pushed all the same');
    assert.deepEqual(behind.ran, ['push']);
  }
  const out = world({ signedOut: true });
  assert.equal(await out.go(), 0);
  assert.deepEqual(out.ran, ['login', 'push']);
  const older = world({ here: 3, live: 3, newest: 2 });
  assert.equal(await older.go(), 0);
  assert.deepEqual([older.ran, older.got], [[], []], 'never back to an older one');
  const checkout = world();
  fs.rmSync(path.join(checkout.home, 'node'), { recursive: true });
  assert.equal(await checkout.go(), 1);
  assert.match(checkout.text(), /isn't from the installer package/);
  assert.deepEqual(checkout.got, []);
});

test('kos push records the release it put live: a full push that finished, and no other', () => {
  const w = world({ live: 0 });
  const runJs = path.join(w.where.code, 'tools', 'clasp-sync', 'run.js');
  const where = { ...w.where, runJs, claspJs: 'none', claspCmd: 'none' };
  const pushes = (argv, exit) => { fs.writeFileSync(runJs, `process.exit(${exit});`); return kos.runKos(argv, where); };
  assert.equal(pushes(['push'], 1), 1);
  assert.equal(pushes(['push', '--only', 'central-ledger'], 0), 0);
  assert.equal(pushes(['bind'], 0), 0);
  assert.equal(liveRelease(where), 0);
  assert.equal(pushes(['push'], 0), 0);
  assert.equal(liveRelease(where), 1);
});
