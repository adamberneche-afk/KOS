'use strict';
// tools/clasp-sync/run.js (the Node port of the retired run.ps1) drives clasp across
// the in-scope projects, and it is the last step before code reaches a live
// web app, so its decisions are tested rather than trusted. Pure helpers are
// tested directly; everything that touches clasp is tested end to end against
// a fake `clasp` that records each call (KOS_RUN_CLASP points run.js at it).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const RUN_JS = path.join(ROOT, 'tools', 'clasp-sync', 'run.js');
const run = require(RUN_JS);

// ── pure helpers ─────────────────────────────────────────────────────────────

test('parseArgs accepts run.ps1 spellings, GNU spellings and = forms', () => {
  const a = run.parseArgs(['-Latest', '-HeadOnly', '-Only', 'leader-hub,kos-personal', '-RollbackTo', '6']);
  assert.equal(a.latest, true);
  assert.equal(a.headOnly, true);
  assert.deepEqual(a.only, ['leader-hub', 'kos-personal']);
  assert.equal(a.rollbackTo, 6);

  const b = run.parseArgs(['--zip=C:\\x\\KOS-main.zip', '--repo-root', 'kos', '--registry=reg', '--skip-script-check']);
  assert.equal(b.zip, 'C:\\x\\KOS-main.zip');
  assert.equal(b.repoRoot, 'kos');
  assert.equal(b.registry, 'reg');
  assert.equal(b.skipScriptCheck, true);
});

test('parseArgs reads --only given as repeats or as bare words after it', () => {
  assert.deepEqual(run.parseArgs(['--only', 'a', '--only', 'b']).only, ['a', 'b']);
  assert.deepEqual(run.parseArgs(['-Only', 'a', 'b', 'c']).only, ['a', 'b', 'c']);
});

test('parseArgs refuses unknown options, missing values and non-numeric versions', () => {
  assert.throws(() => run.parseArgs(['--nope']), /Unknown option/);
  assert.throws(() => run.parseArgs(['--zip']), /needs a value/);
  assert.throws(() => run.parseArgs(['--rollback-to', 'six']), /version number of 1 or more/);
  assert.throws(() => run.parseArgs(['stray']), /Unexpected argument/);
  assert.throws(() => run.parseArgs(['--latest=1']), /takes no value/);
});

test('parseArgs refuses --rollback-to 0, which would otherwise push and promote', () => {
  assert.throws(() => run.parseArgs(['--rollback-to', '0', '--only', 'leader-hub']), /1 or more/);
  assert.throws(() => run.parseArgs(['-RollbackTo=0']), /1 or more/);
  assert.equal(run.parseArgs(['--rollback-to', '1', '--only', 'leader-hub']).rollbackTo, 1);
});

test('parseDeploymentLines reads ids, versions, HEAD and descriptions, ignoring colour codes and headers', () => {
  const esc = String.fromCharCode(27);
  const lines = [
    '3 Deployments.',
    `${esc}[32m- AKfycbAAA @9 - abc1234 v9${esc}[0m`,
    '- AKfycbBBB @HEAD',
    '  - AKfycbCCC @4 - rollback to v4 - extra dash',
    '- notadeployment',
  ];
  const d = run.parseDeploymentLines(lines);
  assert.deepEqual(d.map((x) => [x.id, x.version, x.description]), [
    ['AKfycbAAA', '9', 'abc1234 v9'],
    ['AKfycbBBB', 'HEAD', ''],
    ['AKfycbCCC', '4', 'rollback to v4 - extra dash'],
  ]);
});

test('getKeepList skips blanks and # comments, tolerates a BOM, and is null when the file is absent', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keep-'));
  const f = path.join(dir, 'deployments.txt');
  assert.equal(run.getKeepList(f), null);
  fs.writeFileSync(f, '\uFEFF# live ones\nAAA\n\n  BBB  \n#CCC\r\n');
  assert.deepEqual(run.getKeepList(f), ['AAA', 'BBB']);
  fs.writeFileSync(f, '# nothing\n');
  assert.deepEqual(run.getKeepList(f), []);
});

test('getMarker finds the SHA in a DeployVersionMarker file, else (none)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marker-'));
  assert.equal(run.getMarker(dir), '(none)');
  fs.writeFileSync(path.join(dir, 'Code.gs'), "const DEPLOY_VERSION_SHA = 'deadbee';\n");
  assert.equal(run.getMarker(dir), '(none)', 'only DeployVersionMarker files count');
  fs.writeFileSync(path.join(dir, '48_DeployVersionMarker_X.js'), "const DEPLOY_VERSION_SHA = '1a2b3c4d5e';\n");
  assert.equal(run.getMarker(dir), '1a2b3c4');
});

test('quoteForCmd leaves plain arguments alone and quotes spaces and shell characters', () => {
  assert.equal(run.quoteForCmd('update-deployment'), 'update-deployment');
  assert.equal(run.quoteForCmd('--versionNumber'), '--versionNumber');
  assert.equal(run.quoteForCmd('abc1234 v9'), '"abc1234 v9"');
  assert.equal(run.quoteForCmd('a&b'), '"a&b"');
  assert.equal(run.quoteForCmd('say "hi"'), '"say \\"hi\\""');
  assert.equal(run.quoteForCmd('C:\\Program Files\\'), '"C:\\Program Files\\\\"');
});

// ── zip extraction ───────────────────────────────────────────────────────────

/** A minimal zip writer: [{ name, data?, method? }]; a name ending in / is a directory. comment: the archive comment. */
function makeZip(entries, comment) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const data = e.name.endsWith('/') ? Buffer.alloc(0) : Buffer.from(e.data || '', 'utf8');
    const method = e.method === 0 ? 0 : 8;
    const comp = method === 0 ? data : zlib.deflateRawSync(data);
    const crc = e.badCrc ? 1234 : run.crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0, 6); lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0, 8);
    ch.writeUInt16LE(method, 10); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, name, comp);
    central.push(ch, name);
    offset += lh.length + name.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  const note = Buffer.from(comment || '', 'utf8');
  eocd.writeUInt16LE(note.length, 20);
  return Buffer.concat([...locals, cd, eocd, note]);
}

function tmp(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('extractZip writes directories, deflated and stored files, and verifies content', () => {
  const dir = tmp('zip-');
  const zip = path.join(dir, 'a.zip');
  fs.writeFileSync(zip, makeZip([
    { name: 'top/' },
    { name: 'top/a.txt', data: 'hello\n'.repeat(50) },
    { name: 'top/sub/b.txt', data: 'stored', method: 0 },
    { name: 'top/empty.txt', data: '' },
  ]));
  const dest = path.join(dir, 'out');
  run.extractZip(zip, dest);
  assert.equal(fs.readFileSync(path.join(dest, 'top', 'a.txt'), 'utf8'), 'hello\n'.repeat(50));
  assert.equal(fs.readFileSync(path.join(dest, 'top', 'sub', 'b.txt'), 'utf8'), 'stored');
  assert.equal(fs.readFileSync(path.join(dest, 'top', 'empty.txt'), 'utf8'), '');
});

test('extractZip refuses path-escaping entries and corrupt data', () => {
  const dir = tmp('zip-');
  const evil = path.join(dir, 'evil.zip');
  fs.writeFileSync(evil, makeZip([{ name: '../escaped.txt', data: 'x' }]));
  assert.throws(() => run.extractZip(evil, path.join(dir, 'o1')), /escapes the destination/);
  assert.equal(fs.existsSync(path.join(dir, 'escaped.txt')), false);

  const bad = path.join(dir, 'bad.zip');
  fs.writeFileSync(bad, makeZip([{ name: 'a.txt', data: 'content', badCrc: true }]));
  assert.throws(() => run.extractZip(bad, path.join(dir, 'o2')), /corrupt/);

  const junk = path.join(dir, 'junk.zip');
  fs.writeFileSync(junk, 'this is not a zip file at all');
  assert.throws(() => run.extractZip(junk, path.join(dir, 'o3')), /not a zip/);
});

// ── end to end against a fake clasp ─────────────────────────────────────────

const FAKE_CLASP = `
const fs = require('fs');
const f = process.env.FAKE_CLASP_STATE;
const s = JSON.parse(fs.readFileSync(f, 'utf8'));
const a = process.argv.slice(2);
s.log.push({ args: a, cwd: process.cwd() });
let code = 0;
if (a[0] === '--version') console.log('3.0.0');
else if (a[0] === 'show-authorized-user') console.log(s.account ? 'You are logged in as ' + s.account + '.' : 'You are not logged in.');
else if (a[0] === 'push') {
  if (s.pushMode === 'fail') { console.error('push exploded'); code = 1; }
  else if (s.pushMode === 'unchanged') console.log('Script is already up to date.');
  else console.log('\\u2514\\u2500 Pushed 3 files.');
} else if (a[0] === 'list-deployments') {
  console.log(s.deployments.length + ' Deployments.');
  s.deployments.forEach((d) => console.log('- ' + d.id + ' @' + d.version + (d.desc ? ' - ' + d.desc : '')));
} else if (a[0] === 'version') {
  console.log('Created version ' + s.next + '.'); s.next++;
} else if (a[0] === 'create') {
  // Like clasp: a .clasp.json in the folder it runs in; a new Doc's link printed; a bound one's parent recorded.
  s.made = (s.made || 0) + 1;
  const arg = (k) => (a.indexOf(k) === -1 ? '' : a[a.indexOf(k) + 1]);
  const cfg = { scriptId: 'SCRIPT-MADE-' + s.made, rootDir: '.' };
  if (s.createMode === 'fail') { console.error('create exploded'); code = 1; }
  else if (s.createMode === 'api off') { console.error('User has not enabled the Apps Script API. Enable it by visiting https://script.google.com/home/usersettings then retry.'); code = 1; }
  else {
    if (arg('--parentId')) cfg.parentId = [arg('--parentId')];
    else if (arg('--type') === 'docs') console.log('Created new Google Doc: https://drive.google.com/open?' + 'id=' + 'NEWDOCxxxxxxxxxxxxxxxxx' + s.made);
    fs.writeFileSync(require('path').join(process.cwd(), '.clasp.json'), JSON.stringify(cfg));
  }
} else if (a[0] === 'deploy') {
  // Like clasp: a new deployment of the version named, its ID printed.
  if (s.deployMode === 'fail') { console.error('deploy exploded'); code = 1; }
  else {
    const v = a[a.indexOf('--versionNumber') + 1];
    const id = 'AKfy' + 'cbFAKEDEPLOYMENTxxxxxx' + v;
    s.deployments.push({ id: id, version: v, desc: a[a.indexOf('--description') + 1] });
    console.log('Deployed ' + id + ' @' + v);
  }
} else if (a[0] === 'update-deployment') {
  const d = s.deployments.find((x) => x.id === a[1]);
  if (!d || s.updateMode === 'fail') { console.error('no such deployment'); code = 1; }
  else { d.version = a[a.indexOf('--versionNumber') + 1]; d.desc = a[a.indexOf('--description') + 1]; }
}
fs.writeFileSync(f, JSON.stringify(s));
process.exit(code);
`;

const SYNC_STUB = `
const fs = require('fs'); const path = require('path');
const d = path.join('cas-ccps', '.clasp-build', process.argv[2]);
fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(d, '43_DeployVersionMarker_X.js'), "const DEPLOY_VERSION_SHA = 'abc1234';\\n");
console.log('built ' + process.argv[2]);
`;

/** A work folder with a fake checkout, a registry, a fake clasp and its state. */
function world(opts = {}) {
  const work = tmp('runjs-');
  const repo = path.join(work, 'KOS-main');
  const registry = path.join(work, 'clasp-registry');
  fs.mkdirSync(path.join(repo, 'tools', 'clasp-sync'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'tools', 'clasp-sync', 'sync.js'), SYNC_STUB);
  // The wizard's files, as install-files.js would report them (its own test: install-files.test.js).
  fs.writeFileSync(path.join(repo, 'tools', 'clasp-sync', 'install-files.js'),
    "console.log(process.env.FAKE_WIZARD_FILES || JSON.stringify({ found: {}, waiting: true, problems: {} }));\n" +
    "require('fs').appendFileSync(process.env.FAKE_CLASP_STATE + '.looked', process.argv.slice(2).join(' ') + '\\n');\n");
  fs.mkdirSync(path.join(repo, 'leader-hub'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'leader-hub', 'DeployVersionMarker.gs'), "var DEPLOY_VERSION_SHA = 'abc1234deadbeef';\n");

  const reg = (rel, files) => {
    const d = path.join(registry, ...rel);
    fs.mkdirSync(d, { recursive: true });
    for (const [n, text] of Object.entries(files)) fs.writeFileSync(path.join(d, n), text);
  };
  if (opts.registerLeaderHub !== false) {
    reg(['leader-hub'], {
      // A stale absolute rootDir, written with a BOM, as a real `clasp clone` run on Windows can.
      '.clasp.json': '\uFEFF' + JSON.stringify({ scriptId: 'SCRIPT-LH', rootDir: 'C:\\registry\\leader-hub' }),
      'deployments.txt': '# live\nDEPA\nDEPB\n',
    });
  }
  reg(['cas-ccps', 'central-ledger'], { '.clasp.json': JSON.stringify({ scriptId: 'SCRIPT-CL' }) });

  const stateFile = path.join(work, 'state.json');
  const state = {
    pushMode: 'pushed', next: 4, log: [],
    deployments: [
      { id: 'HEADID', version: 'HEAD', desc: '' },
      { id: 'DEPA', version: '3', desc: 'old v3' },
      { id: 'DEPB', version: '3', desc: 'old v3' },
    ],
    ...(opts.state || {}),
  };
  fs.writeFileSync(stateFile, JSON.stringify(state));

  const fakeJs = path.join(work, 'fake-clasp.js');
  fs.writeFileSync(fakeJs, FAKE_CLASP);
  const launcher = path.join(work, process.platform === 'win32' ? 'clasp.cmd' : 'clasp');
  if (process.platform === 'win32') {
    fs.writeFileSync(launcher, `@"${process.execPath}" "${fakeJs}" %*\r\n`);
  } else {
    fs.writeFileSync(launcher, `#!/bin/sh\nexec "${process.execPath}" "${fakeJs}" "$@"\n`, { mode: 0o755 });
  }

  const w = { work, repo, registry, stateFile, launcher };
  w.state = () => JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  w.calls = (cmd) => w.state().log.filter((c) => c.args[0] === cmd);
  w.run = (args, env = {}, cwd = work) => {
    const r = cp.spawnSync(process.execPath, [RUN_JS, ...args], {
      cwd, encoding: 'utf8',
      env: { ...process.env, KOS_RUN_CLASP: launcher, FAKE_CLASP_STATE: stateFile, ...env },
    });
    return { status: r.status, out: (r.stdout || '') + (r.stderr || ''), stdout: r.stdout || '', stderr: r.stderr || '' };
  };
  return w;
}

test('promote: pushes, cuts one version, moves each registered deployment, prints undo and links', () => {
  const w = world();
  const r = w.run(['--only', 'leader-hub']);
  assert.equal(r.status, 0, r.out);

  assert.equal(w.calls('push').length, 1);
  assert.deepEqual(w.calls('push')[0].args, ['push', '--force']);
  assert.equal(w.calls('push')[0].cwd, fs.realpathSync(path.join(w.repo, 'leader-hub')));
  const ver = w.calls('version');
  assert.equal(ver.length, 1);
  assert.match(ver[0].args[1], /^abc1234 \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/);

  const updates = w.calls('update-deployment');
  assert.deepEqual(updates.map((c) => c.args[1]), ['DEPA', 'DEPB']);
  for (const u of updates) {
    assert.equal(u.args[u.args.indexOf('--versionNumber') + 1], '4');
    assert.equal(u.args[u.args.indexOf('--description') + 1], 'abc1234 v4');
  }
  assert.match(r.out, /leader-hub\s+abc1234\s+v4 -> 2\/2 deployment\(s\) \(was v3; undo: --rollback-to 3\)/);
  assert.match(r.out, /\/exec\s+https:\/\/script\.google\.com\/macros\/s\/DEPA\/exec/);
  assert.match(r.out, /editor\s+https:\/\/script\.google\.com\/d\/SCRIPT-LH\/edit/);
  assert.match(r.out, /Deployment IDs are unchanged/);
  assert.match(r.out, /marker in this build: abc1234  \(reportDeployVersion should say the same after the push\)/);
  assert.match(r.out, /reload each pushed project's editor tab and run reportDeployVersion/);

  // The bound config: BOM tolerated on the way in, rootDir forced to ".", no BOM on the way out.
  const written = fs.readFileSync(path.join(w.repo, 'leader-hub', '.clasp.json'));
  assert.notEqual(written[0], 0xef, 'no BOM');
  const cfg = JSON.parse(written.toString('utf8'));
  assert.equal(cfg.scriptId, 'SCRIPT-LH');
  assert.equal(cfg.rootDir, '.');
});

test('promote: an unchanged push with every deployment already on this marker cuts no version', () => {
  const w = world({
    state: {
      pushMode: 'unchanged',
      deployments: [
        { id: 'HEADID', version: 'HEAD', desc: '' },
        { id: 'DEPA', version: '7', desc: 'abc1234 v7' },
        { id: 'DEPB', version: '7', desc: 'abc1234 v7' },
      ],
    },
  });
  const r = w.run(['--only', 'leader-hub']);
  assert.equal(r.status, 0, r.out);
  assert.equal(w.calls('version').length, 0);
  assert.equal(w.calls('update-deployment').length, 0);
  assert.match(r.out, /unchanged \(already up to date\)/);
});

test('promote: an unchanged push still releases when a deployment is behind HEAD', () => {
  const w = world({ state: { pushMode: 'unchanged' } });
  const r = w.run(['--only', 'leader-hub']);
  assert.equal(r.status, 0, r.out);
  assert.equal(w.calls('version').length, 1);
  assert.equal(w.calls('update-deployment').length, 2);
});

test('promote: a failed push stops before versioning and exits 1', () => {
  const w = world({ state: { pushMode: 'fail' } });
  const r = w.run(['--only', 'leader-hub']);
  assert.equal(r.status, 1);
  assert.match(r.out, /FAILED: push/);
  assert.equal(w.calls('version').length, 0);
  assert.equal(w.calls('update-deployment').length, 0);
});

test('promote: a registered id that is not live is reported, skipped, and fails the run', () => {
  const w = world();
  fs.writeFileSync(path.join(w.registry, 'leader-hub', 'deployments.txt'), 'DEPA\nGONE\n');
  const r = w.run(['--only', 'leader-hub']);
  assert.equal(r.status, 1);
  assert.match(r.out, /GONE is in deployments\.txt but not live/);
  assert.match(r.out, /FAILED: v4 -> 1\/2 deployment\(s\).*not live: GONE/);
});

test('--head-only pushes, prints the /dev link, and moves nothing', () => {
  const w = world();
  const r = w.run(['--head-only', '--only', 'leader-hub']);
  assert.equal(r.status, 0, r.out);
  assert.equal(w.calls('push').length, 1);
  assert.equal(w.calls('version').length, 0);
  assert.equal(w.calls('update-deployment').length, 0);
  assert.match(r.out, /\/dev\s+https:\/\/script\.google\.com\/macros\/s\/HEADID\/dev/);
  assert.match(r.out, /live deployments untouched, test at \/dev/);
});

test('--rollback-to moves registered deployments to that version and pushes nothing', () => {
  const w = world();
  const r = w.run(['--rollback-to', '2', '--only', 'leader-hub']);
  assert.equal(r.status, 0, r.out);
  assert.equal(w.calls('push').length, 0);
  assert.equal(w.calls('version').length, 0);
  const updates = w.calls('update-deployment');
  assert.deepEqual(updates.map((c) => c.args[1]), ['DEPA', 'DEPB']);
  assert.equal(updates[0].args[updates[0].args.indexOf('--versionNumber') + 1], '2');
  assert.match(r.out, /rolled back to v2 -> 2\/2 deployment\(s\)/);
  assert.match(r.out, /Rolled back only -- nothing was pushed/);
});

test('--rollback-to needs exactly one project and cannot be combined with pushing flags', () => {
  const w = world();
  assert.match(w.run(['--rollback-to', '2']).out, /exactly one project/);
  assert.match(w.run(['--rollback-to', '2', '--only', 'leader-hub', '--head-only']).out, /pushes nothing/);
  assert.equal(w.calls('push').length, 0);
});

test('a push-only cas-ccps project builds through sync.js and pushes from .clasp-build', () => {
  const w = world();
  const r = w.run(['--only', 'central-ledger']);
  assert.equal(r.status, 0, r.out);
  const push = w.calls('push')[0];
  assert.equal(push.cwd, fs.realpathSync(path.join(w.repo, 'cas-ccps', '.clasp-build', 'central-ledger')));
  const local = JSON.parse(fs.readFileSync(path.join(w.repo, 'cas-ccps', 'clasp', 'local', 'central-ledger.clasp.json'), 'utf8'));
  assert.equal(local.scriptId, 'SCRIPT-CL');
  assert.equal(local.rootDir, '.');
  assert.match(r.out, /central-ledger\s+abc1234\s+pushed/);
  assert.equal(w.calls('version').length, 0, 'push-only projects have no versions');
});

test('a project with no registry entry is skipped with a warning, never invented', () => {
  const w = world({ registerLeaderHub: false });
  const r = w.run(['--only', 'leader-hub']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /SKIPPED: not in registry/);
  assert.match(r.out, /Bind it by hand first/);
  assert.equal(w.calls('push').length, 0);
});

test('a web app with no deployments.txt is skipped before anything is pushed', () => {
  const w = world();
  fs.unlinkSync(path.join(w.registry, 'leader-hub', 'deployments.txt'));
  const r = w.run(['--only', 'leader-hub']);
  assert.match(r.out, /SKIPPED: no deployments\.txt/);
  assert.equal(w.calls('push').length, 0);
});

test('guards: unknown project, registry inside the repo, missing registry, both --zip and --latest', () => {
  const w = world();
  assert.match(w.run(['--only', 'nope']).out, /Not in the manifest: nope/);
  assert.match(w.run(['--registry', path.join(w.repo, 'reg')]).out, /Registry folder not found/);
  fs.mkdirSync(path.join(w.repo, 'reg'));
  assert.match(w.run(['--registry', path.join(w.repo, 'reg')]).out, /inside the repo root/);
  assert.match(w.run(['--zip', 'a.zip', '--latest']).out, /not both/);
  assert.equal(w.calls('push').length, 0);
});

test('a missing clasp fails once, early and plainly', () => {
  const w = world();
  const r = w.run(['--only', 'leader-hub'], { KOS_RUN_CLASP: path.join(w.work, 'no-such-clasp') });
  assert.equal(r.status, 1);
  assert.match(r.out, /clasp/i);
  assert.match(r.out, /npm install -g @google\/clasp/);
});

test('a stale copy of run.js stops the run before anything is pushed', () => {
  const w = world();
  fs.writeFileSync(path.join(w.repo, 'tools', 'clasp-sync', 'run.js'), '// a different, newer run.js\n');
  const stale = path.join(w.work, 'run.js'); // the copy being "run" lives outside the checkout
  fs.copyFileSync(RUN_JS, stale);
  const r = cp.spawnSync(process.execPath, [stale, '--only', 'leader-hub'], {
    cwd: w.work, encoding: 'utf8',
    env: { ...process.env, KOS_RUN_CLASP: w.launcher, FAKE_CLASP_STATE: w.stateFile },
  });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /differs from the one in the checkout\. Nothing was pushed/);
  assert.equal(w.calls('push').length, 0);

  const ok = cp.spawnSync(process.execPath, [stale, '--skip-script-check', '--only', 'leader-hub'], {
    cwd: w.work, encoding: 'utf8',
    env: { ...process.env, KOS_RUN_CLASP: w.launcher, FAKE_CLASP_STATE: w.stateFile },
  });
  assert.equal(ok.status, 0, ok.stderr);
});

// ── --zip ────────────────────────────────────────────────────────────────────

function kosZip(w, files, commit) {
  const entries = [{ name: 'KOS-main/' }];
  for (const [name, data] of Object.entries(files)) entries.push({ name: `KOS-main/${name}`, data });
  const zip = path.join(w.work, 'KOS-main.zip');
  fs.writeFileSync(zip, makeZip(entries, commit));
  return zip;
}

test('--zip replaces the checkout wholesale: new files arrive and files deleted upstream do not linger', () => {
  const w = world();
  fs.writeFileSync(path.join(w.repo, 'leader-hub', 'DeletedUpstream.gs'), 'old');
  const zip = kosZip(w, {
    'tools/clasp-sync/sync.js': SYNC_STUB,
    'leader-hub/DeployVersionMarker.gs': "var DEPLOY_VERSION_SHA = 'fffffff1234567';\n",
    'leader-hub/NewFile.gs': 'new',
  });
  const r = w.run(['--zip', zip, '--only', 'leader-hub']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /Checkout replaced from/);
  assert.equal(fs.existsSync(path.join(w.repo, 'leader-hub', 'DeletedUpstream.gs')), false);
  assert.equal(fs.readFileSync(path.join(w.repo, 'leader-hub', 'NewFile.gs'), 'utf8'), 'new');
  assert.match(r.out, /leader-hub\s+fffffff/, 'the marker comes from the NEW checkout');
  assert.deepEqual(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('kos-zip-') && fs.statSync(path.join(os.tmpdir(), n)).mtimeMs > Date.now() - 60000), [], 'staging is cleaned up');
});

test('--zip creates the checkout when none exists', () => {
  const w = world();
  fs.rmSync(w.repo, { recursive: true, force: true });
  const zip = kosZip(w, { 'tools/clasp-sync/sync.js': SYNC_STUB, 'leader-hub/DeployVersionMarker.gs': "var DEPLOY_VERSION_SHA = 'abcdef0';\n" });
  const r = w.run(['--zip', zip, '--only', 'leader-hub']);
  assert.equal(r.status, 0, r.out);
  assert.ok(fs.existsSync(path.join(w.repo, 'tools', 'clasp-sync', 'sync.js')));
});

test('--zip refuses to delete a checkout that holds real configs the registry lacks', () => {
  const w = world();
  fs.mkdirSync(path.join(w.repo, 'cas-ccps', 'clasp', 'local'), { recursive: true });
  fs.writeFileSync(path.join(w.repo, 'cas-ccps', 'clasp', 'local', 'student-dashboard.clasp.json'), '{"scriptId":"X"}');
  fs.mkdirSync(path.join(w.repo, 'kos-personal'), { recursive: true });
  fs.writeFileSync(path.join(w.repo, 'kos-personal', '.clasp.json'), '{"scriptId":"Y"}');
  const zip = kosZip(w, { 'tools/clasp-sync/sync.js': SYNC_STUB });
  const r = w.run(['--zip', zip, '--only', 'leader-hub']);
  assert.equal(r.status, 1);
  assert.match(r.out, /would be deleted/);
  assert.match(r.out, /student-dashboard\.clasp\.json/);
  assert.match(r.out, /kos-personal/);
  assert.ok(fs.existsSync(path.join(w.repo, 'cas-ccps', 'clasp', 'local', 'student-dashboard.clasp.json')), 'nothing was deleted');
});

test('--zip refuses to run from inside the checkout, to delete a non-KOS folder, or to read a non-KOS zip', () => {
  const w = world();
  const zip = kosZip(w, { 'tools/clasp-sync/sync.js': SYNC_STUB });
  assert.match(w.run(['--zip', zip, '--registry', w.registry, '--repo-root', w.repo], {}, w.repo).out, /Run this from outside/);

  const w2 = world();
  fs.unlinkSync(path.join(w2.repo, 'tools', 'clasp-sync', 'sync.js'));
  assert.match(w2.run(['--zip', kosZip(w2, { 'tools/clasp-sync/sync.js': SYNC_STUB })]).out, /doesn't look like a KOS checkout/);
  assert.ok(fs.existsSync(w2.repo), 'the folder was left alone');

  const w3 = world();
  assert.match(w3.run(['--zip', kosZip(w3, { 'README.md': 'not kos' })]).out, /doesn't look like a KOS zip/);
  assert.ok(fs.existsSync(path.join(w3.repo, 'tools', 'clasp-sync', 'sync.js')), 'the old checkout survived a bad zip');
});

test('the real repo zip layout works: extractZip reproduces this checkout\'s clasp-sync tooling', () => {
  // Zip the real tools/clasp-sync folder the way GitHub would (one top folder) and extract it.
  const dir = path.join(ROOT, 'tools', 'clasp-sync');
  const entries = [{ name: 'KOS-main/' }, { name: 'KOS-main/tools/' }, { name: 'KOS-main/tools/clasp-sync/' }];
  for (const f of fs.readdirSync(dir)) {
    entries.push({ name: `KOS-main/tools/clasp-sync/${f}`, data: fs.readFileSync(path.join(dir, f), 'utf8') });
  }
  const w = tmp('realzip-');
  const zip = path.join(w, 'z.zip');
  fs.writeFileSync(zip, makeZip(entries));
  run.extractZip(zip, path.join(w, 'out'));
  for (const f of fs.readdirSync(dir)) {
    assert.equal(
      fs.readFileSync(path.join(w, 'out', 'KOS-main', 'tools', 'clasp-sync', f), 'utf8'),
      fs.readFileSync(path.join(dir, f), 'utf8'),
      f,
    );
  }
});

test('every non-held project in the manifest has a project-map entry; run.ps1 is gone', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'tools', 'clasp-sync', 'run.ps1')), false, 'retired 2026-10-29');
  const map = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'gas-lint', 'project-map.json'), 'utf8'));
  for (const p of run.MANIFEST) {
    const key = p.type === 'flat' ? (p.name === 'leader-hub' ? 'leader-hub:app' : p.name) : `cas-ccps:${p.name}`;
    assert.ok(map[key], `${p.name} has no project-map.json entry (${key})`);
  }
});

// ── --instructions: the KOS Project instructions, links filled ───────────────

const TEMPLATE = '# KOS — instructions\n\nPaste below the line.\n\n---\n\n# KOS THINKING PARTNER\n' +
  '- Primer: `<link to KOS_LATEST_PRIMER>`\n- CAS: `<link to KOS_CAS_SIGNAL>` → read LAST NIGHT first\n';
const LINKS = '# private doc links\nKOS_LATEST_PRIMER=https://docs.google.com/document/d/P/edit\n\n' +
  'KOS_CAS_SIGNAL = https://docs.google.com/document/d/C/edit\n';

test('fillInstructions pastes only what is below the line, every placeholder filled', () => {
  const t = run.fillInstructions(TEMPLATE, run.parseLinks(LINKS));
  assert.match(t, /^# KOS THINKING PARTNER\n/);
  assert.doesNotMatch(t, /Paste below the line|<link to/);
  assert.match(t, /Primer: `https:\/\/docs\.google\.com\/document\/d\/P\/edit`/);
  assert.match(t, /CAS: `https:\/\/docs\.google\.com\/document\/d\/C\/edit` → read LAST NIGHT first/);
});

test('a missing link stops the fill and names it; a bad links line is refused', () => {
  assert.throws(() => run.fillInstructions(TEMPLATE, { KOS_LATEST_PRIMER: 'https://x' }),
    /No link for KOS_CAS_SIGNAL: add KOS_CAS_SIGNAL=https:\/\/\.\.\./);
  assert.throws(() => run.parseLinks('KOS_CAS_SIGNAL=http://x'), /isn't an https:\/\/ link/);
  assert.throws(() => run.parseLinks('just a line'), /line 1 isn't NAME=https/);
});

function instructionsWorld() {
  const w = world();
  const dir = path.join(w.repo, 'kos-personal', 'claude-project');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'PROJECT_INSTRUCTIONS.md'), TEMPLATE);
  return w;
}

test('--instructions saves the filled copy in the registry, pushes nothing, and needs the links file', () => {
  const w = instructionsWorld();
  const env = { KOS_RUN_NO_CLIPBOARD: '1' };
  const missing = w.run(['--instructions'], env);
  assert.equal(missing.status, 1);
  assert.match(missing.out, /kos-project-links\.txt\. Create it/);

  fs.writeFileSync(path.join(w.registry, 'kos-project-links.txt'), LINKS);
  const r = w.run(['--instructions'], env);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /Filled 2 link\(s\)/);
  assert.match(r.out, /open .*PROJECT_INSTRUCTIONS\.filled\.md/);
  const filled = fs.readFileSync(path.join(w.registry, 'PROJECT_INSTRUCTIONS.filled.md'), 'utf8');
  assert.match(filled, /d\/C\/edit/);
  assert.equal(w.state().log.length, 0, 'no clasp call at all');
  assert.match(w.run(['--instructions', '--only', 'leader-hub'], env).out, /only combines with --latest or --zip/);
});

test('after a push, a changed template is a reminder to run --instructions; an unchanged one is quiet', () => {
  const w = instructionsWorld();
  const env = { KOS_RUN_NO_CLIPBOARD: '1' };
  assert.doesNotMatch(w.run(['--only', 'leader-hub'], env).out, /--instructions/, 'quiet before the links file exists');
  fs.writeFileSync(path.join(w.registry, 'kos-project-links.txt'), LINKS);
  w.run(['--instructions'], env);
  assert.doesNotMatch(w.run(['--only', 'leader-hub'], env).out, /instructions changed/);
  fs.appendFileSync(path.join(w.repo, 'kos-personal', 'claude-project', 'PROJECT_INSTRUCTIONS.md'), '- a new rule\n');
  assert.match(w.run(['--only', 'leader-hub'], env).out,
    /instructions changed since your last filled copy\. Run: node run\.js --instructions/);
});

// ── The deploy marker tracks the push (2026-10-28) ───────────────────────────
// A GitHub zip's archive comment is the commit it was cut from; each build's
// marker is stamped with it, and an unchanged build keeps its last commit so
// a web app cuts no new version.

const C1 = '1'.repeat(40);
const C2 = '2'.repeat(40);
const LH_MARKER = (sha) => `const LH_DEPLOY_VERSION_SHA = '${sha}';\n`;

test('zipCommit reads a GitHub zip\'s commit from its archive comment, else empty', () => {
  const dir = tmp('zipc-');
  const z = (name, comment) => { const f = path.join(dir, name); fs.writeFileSync(f, makeZip([{ name: 'a.txt', data: 'x' }], comment)); return f; };
  assert.equal(run.zipCommit(z('a.zip', C1)), C1);
  assert.equal(run.zipCommit(z('b.zip', 'not a commit')), '');
  assert.equal(run.zipCommit(z('c.zip')), '');
});

test('stampBuild stamps every marker form; an unchanged build keeps the last commit; no commit leaves it alone', () => {
  const dir = tmp('stamp-');
  const repo = path.join(dir, 'repo');
  const build = path.join(dir, 'build');
  const reg = path.join(dir, 'reg');
  [repo, build, reg].forEach((d) => fs.mkdirSync(d));
  fs.writeFileSync(path.join(build, '43_DeployVersionMarker_X.js'), "const DEPLOY_VERSION_SHA = '" + 'a'.repeat(40) + "'; // stamped\n");
  fs.writeFileSync(path.join(build, 'Code.js'), 'v1');
  assert.equal(run.stampBuild(build, repo, reg), null, 'no recorded commit: nothing stamped');
  assert.match(fs.readFileSync(path.join(build, '43_DeployVersionMarker_X.js'), 'utf8'), /'a{40}'/);

  fs.writeFileSync(path.join(repo, run.BUILD_COMMIT_FILE), C1 + '\n');
  const first = run.stampBuild(build, repo, reg);
  assert.deepEqual([first.sha, first.reused], [C1, false]);
  assert.equal(fs.readFileSync(path.join(build, '43_DeployVersionMarker_X.js'), 'utf8'), `const DEPLOY_VERSION_SHA = '${C1}'; // stamped\n`);
  fs.writeFileSync(path.join(reg, run.LAST_BUILD_FILE), JSON.stringify({ hash: first.hash, commit: first.sha }));

  fs.writeFileSync(path.join(repo, run.BUILD_COMMIT_FILE), C2 + '\n');
  const same = run.stampBuild(build, repo, reg);
  assert.deepEqual([same.sha, same.reused], [C1, true], 'same code, a newer zip: the marker keeps C1');
  fs.writeFileSync(path.join(build, 'Code.js'), 'v2');
  const changed = run.stampBuild(build, repo, reg);
  assert.deepEqual([changed.sha, changed.reused], [C2, false]);
  assert.notEqual(changed.hash, first.hash);
});

test('--zip with a commit: the push carries it, and a later zip with the same code keeps it', () => {
  const w = world();
  const files = { 'tools/clasp-sync/sync.js': SYNC_STUB, 'leader-hub/DeployVersionMarker.gs': LH_MARKER('0'.repeat(40)), 'leader-hub/Code.gs': 'v1' };
  const r = w.run(['--zip', kosZip(w, files, C1), '--only', 'leader-hub']);
  assert.equal(r.status, 0, r.out);
  assert.equal(fs.readFileSync(path.join(w.repo, run.BUILD_COMMIT_FILE), 'utf8').trim(), C1);
  assert.equal(fs.readFileSync(path.join(w.repo, 'leader-hub', 'DeployVersionMarker.gs'), 'utf8'), LH_MARKER(C1));
  assert.match(r.out, /commit 1111111 \(from the zip\)/);
  assert.match(r.out, /leader-hub\s+1111111\s+v4 -> 2\/2/);
  const last = JSON.parse(fs.readFileSync(path.join(w.registry, 'leader-hub', run.LAST_BUILD_FILE), 'utf8'));
  assert.equal(last.commit, C1);

  const versionsBefore = w.calls('version').length;
  const again = w.run(['--zip', kosZip(w, files, C2), '--only', 'leader-hub']);
  assert.equal(again.status, 0, again.out);
  assert.match(again.out, /code unchanged since the last push: the marker keeps that push's commit/);
  // clasp pushes a flat project's files whether or not they changed; the
  // build record says they didn't, so no version is cut (leader-hub v72, 11-02).
  assert.equal(w.calls('version').length, versionsBefore, 'no new version for unchanged code');
  assert.match(again.out, /code unchanged since the last push and every deployment is already on 1111111 -- no new version/);
  assert.equal(fs.readFileSync(path.join(w.repo, 'leader-hub', 'DeployVersionMarker.gs'), 'utf8'), LH_MARKER(C1));

  const changed = w.run(['--zip', kosZip(w, Object.assign({}, files, { 'leader-hub/Code.gs': 'v2' }), C2), '--only', 'leader-hub']);
  assert.equal(changed.status, 0, changed.out);
  assert.equal(fs.readFileSync(path.join(w.repo, 'leader-hub', 'DeployVersionMarker.gs'), 'utf8'), LH_MARKER(C2));
});

test('a failed push records nothing, so the next run stamps afresh', () => {
  const w = world({ state: { pushMode: 'fail' } });
  const files = { 'tools/clasp-sync/sync.js': SYNC_STUB, 'leader-hub/DeployVersionMarker.gs': LH_MARKER('0'.repeat(40)) };
  const r = w.run(['--zip', kosZip(w, files, C1), '--only', 'leader-hub']);
  assert.equal(r.status, 1);
  assert.equal(fs.existsSync(path.join(w.registry, 'leader-hub', run.LAST_BUILD_FILE)), false);
});

test('a zip with no commit says so and leaves the marker as committed', () => {
  const w = world();
  const r = w.run(['--zip', kosZip(w, { 'tools/clasp-sync/sync.js': SYNC_STUB, 'leader-hub/DeployVersionMarker.gs': LH_MARKER('3'.repeat(40)) }), '--only', 'leader-hub']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /records no commit/);
  assert.match(r.out, /no commit recorded for this checkout/);
  assert.equal(fs.readFileSync(path.join(w.repo, 'leader-hub', 'DeployVersionMarker.gs'), 'utf8'), LH_MARKER('3'.repeat(40)));
});

// ── --verify (2026-10-29): read only ─────────────────────────────────────────

test('--verify: each registered deployment against the last push; pushes and moves nothing', () => {
  const C = 'abcdef1' + '0'.repeat(33);
  const w = world({
    state: {
      deployments: [
        { id: 'HEADID', version: 'HEAD', desc: '' },
        { id: 'DEPA', version: '9', desc: 'abcdef1 v9' },
        { id: 'DEPB', version: '8', desc: '1234567 v8' },
      ],
    },
  });
  fs.writeFileSync(path.join(w.registry, 'leader-hub', run.LAST_BUILD_FILE), JSON.stringify({ hash: 'h', commit: C }));
  const r = w.run(['--verify', '--only', 'leader-hub,central-ledger']);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /leader-hub\s+DEPA… v9 abcdef1: OK/);
  assert.match(r.out, /leader-hub\s+DEPB… v8 1234567: BEHIND \(last push abcdef1\)/);
  assert.match(r.out, /central-ledger\s+push-only: HEAD runs; no push recorded by run\.js yet/);
  assert.match(r.out, /1 deployment\(s\) not on the last push/);
  assert.equal(w.calls('push').length, 0);
  assert.equal(w.calls('version').length, 0);
  assert.equal(w.calls('update-deployment').length, 0);
});

test('--verify: all current exits 0; it refuses flags that push or move anything', () => {
  const C = 'abcdef1' + '0'.repeat(33);
  const w = world({
    state: { deployments: [{ id: 'DEPA', version: '9', desc: 'abcdef1 v9' }, { id: 'DEPB', version: '9', desc: 'abcdef1 v9' }] },
  });
  fs.writeFileSync(path.join(w.registry, 'leader-hub', run.LAST_BUILD_FILE), JSON.stringify({ hash: 'h', commit: C }));
  const r = w.run(['--verify', '--only', 'leader-hub']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /Every web app deployment is on the commit last pushed/);
  assert.match(w.run(['--verify', '--latest']).out, /--verify only reads/);
  assert.match(w.run(['--verify', '--head-only']).out, /--verify only reads/);
});


// ── the notebooks: written after a full push, from the checkout's publisher ──

// The stand-in for tools/notebook-publish/publish.js: records how run.js
// called it, exits with NB_STUB_EXIT, and gives --verify its line.
const NOTEBOOK_STUB = `
const fs = require('fs');
if (require.main === module) {
  fs.appendFileSync(process.env.NB_STUB_LOG, JSON.stringify(process.argv.slice(2)) + '\\n');
  console.log('stub notebooks written');
  process.exit(Number(process.env.NB_STUB_EXIT || 0));
}
module.exports = { lastLine: (registry, commit) => 'Notebooks: stub line for ' + (commit || 'no commit') };
`;

function notebookWorld(selection = true) {
  const w = world();
  fs.mkdirSync(path.join(w.repo, 'tools', 'notebook-publish'), { recursive: true });
  fs.writeFileSync(path.join(w.repo, 'tools', 'notebook-publish', 'publish.js'), NOTEBOOK_STUB);
  if (selection) fs.writeFileSync(path.join(w.registry, 'notebooks.txt'), 'guides\n');
  const log = path.join(w.work, 'nb.log');
  w.nbRuns = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
  w.nbEnv = (extra = {}) => ({ NB_STUB_LOG: log, ...extra });
  return w;
}

test('a full push with notebooks.txt writes the notebooks after the push, from the checkout; a failure there never fails the push', () => {
  const w = notebookWorld();
  const r = w.run([], w.nbEnv());
  assert.equal(r.status, 0, r.out);
  assert.equal(w.nbRuns().length, 1);
  assert.equal(path.resolve(w.nbRuns()[0][1]), path.resolve(w.registry));
  assert.equal(path.resolve(w.nbRuns()[0][3]), path.resolve(w.repo));
  assert.ok(r.out.indexOf('Summary') < r.out.indexOf('stub notebooks written'), 'after the push');

  const failed = w.run([], w.nbEnv({ NB_STUB_EXIT: '1' }));
  assert.equal(failed.status, 0, 'the push stands');
  assert.match(failed.out, /Notebooks: not all written \(above\)\. The push itself is unaffected/);
});

test('notebooks: --only and --head-only push without writing them, and say so; no notebooks.txt is silent', () => {
  const w = notebookWorld();
  assert.match(w.run(['--only', 'leader-hub'], w.nbEnv()).out, /Notebooks: not written \(--only\): they follow a full push\. Run: node run\.js --notebooks/);
  assert.match(w.run(['--head-only', '--only', 'leader-hub'], w.nbEnv()).out, /Notebooks: not written \(--head-only\)/);
  assert.equal(w.nbRuns().length, 0);
  const quiet = notebookWorld(false);
  const r = quiet.run([], quiet.nbEnv());
  assert.equal(quiet.nbRuns().length, 0);
  assert.doesNotMatch(r.out, /Notebooks/);
});

test('--notebooks with no notebooks.txt starts one naming every notebook its publisher knows, then writes them; an existing one is left as it is', () => {
  const w = notebookWorld(false);
  const file = path.join(w.registry, 'notebooks.txt');
  const r = w.run(['--notebooks'], w.nbEnv());
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /Notebooks: started .*notebooks\.txt with guides, context, code; every full push/, 'a publisher without its list: the first three');
  assert.deepEqual(require('../../tools/notebook-publish/publish.js').readSelection(w.registry), ['guides', 'context', 'code']);
  assert.equal(w.nbRuns().length, 1, 'and writes them');
  fs.writeFileSync(file, 'guides\n');
  const again = w.run(['--notebooks'], w.nbEnv());
  assert.doesNotMatch(again.out, /Notebooks: started/);
  assert.equal(fs.readFileSync(file, 'utf8'), 'guides\n');
  const listed = notebookWorld(false);
  fs.appendFileSync(path.join(listed.repo, 'tools', 'notebook-publish', 'publish.js'),
    "module.exports.NOTEBOOKS = { guides: {}, context: {}, code: {}, 'course-8175': {} };\n");
  assert.match(listed.run(['--notebooks'], listed.nbEnv()).out, /started .* with guides, context, code, course-8175;/);
  assert.match(fs.readFileSync(path.join(listed.registry, 'notebooks.txt'), 'utf8'), /\ncode\ncourse-8175\n$/);
  const pushOnly = notebookWorld(false);
  pushOnly.run([], pushOnly.nbEnv());
  assert.equal(fs.existsSync(path.join(pushOnly.registry, 'notebooks.txt')), false, 'a push never makes the file');
});

// A publisher that sorts its notebooks by audience, as the real one does.
const AUDIENCE_STUB = NOTEBOOK_STUB + "module.exports.NOTEBOOKS = { guides: {}, context: {}, code: {}, rtp: {}, 'rtp-teacher': {}, 'course-8110': {} };\n" +
  "module.exports.forRegistry = (install) => install ? ['guides', 'rtp-teacher'] : ['guides', 'context', 'code', 'rtp', 'course-8110'];\n";

test('--init starts an install\'s notebooks.txt with the teacher\'s notebooks; --notebooks in an older install starts it the same way', () => {
  const w = world({ registerLeaderHub: false, state: { account: PILOT } });
  fs.rmSync(w.registry, { recursive: true, force: true });
  fs.mkdirSync(path.join(w.repo, 'tools', 'notebook-publish'), { recursive: true });
  fs.writeFileSync(path.join(w.repo, 'tools', 'notebook-publish', 'publish.js'), AUDIENCE_STUB);
  const init = w.run(['--init', w.registry, '--name', 'Pilot 8110', '--account', PILOT]);
  assert.equal(init.status, 0, init.out);
  assert.match(init.out, /notebooks\.txt: guides, rtp-teacher; every full push/);
  const file = path.join(w.registry, 'notebooks.txt');
  assert.match(fs.readFileSync(file, 'utf8'), /^# The notebooks[\s\S]*\n# Offered \(run\.js adds a new notebook once\): guides, rtp-teacher\nguides\nrtp-teacher\n$/);
  assert.deepEqual(require('../../tools/notebook-publish/publish.js').readSelection(w.registry), ['guides', 'rtp-teacher']);
  fs.rmSync(file);
  const r = w.run(['--notebooks'], { NB_STUB_LOG: path.join(w.work, 'nb.log') });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /Notebooks: started .*notebooks\.txt with guides, rtp-teacher; every full push/, r.out);
  fs.rmSync(file);
  fs.writeFileSync(path.join(w.repo, 'tools', 'notebook-publish', 'publish.js'), NOTEBOOK_STUB +
    "module.exports.NOTEBOOKS = { guides: {}, context: {}, code: {} };\n");
  assert.match(w.run(['--notebooks'], { NB_STUB_LOG: path.join(w.work, 'nb.log') }).out, /started .*notebooks\.txt with guides;/, 'an older publisher: guides only');
});

test('an existing notebooks.txt gains a new notebook once: the operator\'s rtp, a teacher\'s rtp-teacher; a deleted line stays deleted', () => {
  const w = notebookWorld();
  fs.writeFileSync(path.join(w.repo, 'tools', 'notebook-publish', 'publish.js'), AUDIENCE_STUB);
  const file = path.join(w.registry, 'notebooks.txt');
  fs.writeFileSync(file, '# mine\nguides\ncode\n');
  const r = w.run(['--notebooks'], w.nbEnv());
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /Notebooks: added rtp to .*notebooks\.txt \(new since it was started/);
  assert.equal(fs.readFileSync(file, 'utf8'), '# mine\n# Offered (run.js adds a new notebook once): guides, code, context, course-8110, rtp\nguides\ncode\nrtp\n',
    'context and the course were there to choose before: not added');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\nrtp\n$/, '\n'));
  const again = w.run([], w.nbEnv());
  assert.doesNotMatch(again.out, /Notebooks: added/);
  assert.deepEqual(require('../../tools/notebook-publish/publish.js').readSelection(w.registry), ['guides', 'code'], 'dropped stays dropped');

  const t = installWorld(PILOT);
  fs.mkdirSync(path.join(t.repo, 'tools', 'notebook-publish'), { recursive: true });
  fs.writeFileSync(path.join(t.repo, 'tools', 'notebook-publish', 'publish.js'), AUDIENCE_STUB);
  fs.writeFileSync(path.join(t.registry, 'notebooks.txt'), 'guides\n');
  assert.match(t.run(['--notebooks'], { NB_STUB_LOG: path.join(t.work, 'nb.log') }).out, /Notebooks: added rtp-teacher to/);
  assert.deepEqual(require('../../tools/notebook-publish/publish.js').readSelection(t.registry), ['guides', 'rtp-teacher'], 'never the operator\'s rtp');
});

test('--notebooks writes them and pushes nothing; it refuses pushing flags; --verify reports their last run', () => {
  const w = notebookWorld();
  const r = w.run(['--notebooks'], w.nbEnv());
  assert.equal(r.status, 0, r.out);
  assert.equal(w.nbRuns().length, 1);
  assert.equal(w.calls('push').length, 0);
  assert.equal(w.run(['--notebooks'], w.nbEnv({ NB_STUB_EXIT: '1' })).status, 1, 'alone, a failure is the exit code');
  assert.match(w.run(['--notebooks', '--only', 'leader-hub']).out, /--notebooks pushes nothing/);
  assert.match(w.run(['--notebooks', '--head-only']).out, /--notebooks pushes nothing/);
  assert.match(w.run(['--verify', '--only', 'leader-hub']).out, /Notebooks: stub line for no commit/);
});

// ── --hub: the Mothership hub as one more web app ───────────────────────────

// The stand-in for Mothership's scripts/install-hub-triggers.mjs: records how
// run.js called it, and exits with HUB_STUB_EXIT.
const HUB_INSTALL_STUB = `
import fs from 'fs';
fs.writeFileSync(process.env.HUB_STUB_LOG, JSON.stringify({ url: process.argv[2], token: process.env.ADMIN_SETTINGS_TOKEN }));
if (!process.env.HUB_STUB_SILENT) {
  console.log('Installed: pollSpokesDebug.');
  console.log('Triggers now present: ' + (process.env.HUB_STUB_PRESENT || 'runHarvestReviewResults, pollSpokesDebug, pollSpokesHunt') + '.');
}
process.exit(Number(process.env.HUB_STUB_EXIT || 0));
`;

function hubFiles() {
  return {
    'gas/Code.js': 'function doPost() {}\n',
    'gas/deploy_version_marker.js': "const DEPLOY_VERSION_SHA = 'def5678aaaabbbbccccddddeeeeffff000011112';\n",
    'scripts/install-hub-triggers.mjs': HUB_INSTALL_STUB,
  };
}

/** world() plus a Mothership checkout and its registry entry. */
function hubWorld(opts = {}) {
  const w = world({
    registerLeaderHub: false,
    state: { deployments: [{ id: 'HEADID', version: 'HEAD', desc: '' }, { id: 'HUBDEP', version: '2', desc: 'old v2' }] },
  });
  w.hub = path.join(w.work, 'my-mothership');
  for (const [rel, text] of Object.entries(hubFiles())) {
    fs.mkdirSync(path.dirname(path.join(w.hub, rel)), { recursive: true });
    fs.writeFileSync(path.join(w.hub, rel), text);
  }
  const reg = path.join(w.registry, 'mothership-hub');
  fs.mkdirSync(reg, { recursive: true });
  fs.writeFileSync(path.join(reg, '.clasp.json'), JSON.stringify({ scriptId: 'SCRIPT-HUB' }));
  fs.writeFileSync(path.join(reg, 'deployments.txt'), 'HUBDEP\n');
  if (opts.token !== false) fs.writeFileSync(path.join(reg, 'admin-token.txt'), 'tok-9\n');
  w.stubLog = path.join(w.work, 'hub-stub.json');
  w.hubRun = (args, env = {}) => w.run(args, { HUB_STUB_LOG: w.stubLog, ...env });
  return w;
}

test('--hub: pushes gas/, promotes the hub deployment on its committed marker, then installs its triggers', () => {
  const w = hubWorld();
  const r = w.hubRun(['--hub', w.hub, '--only', 'mothership-hub']);
  assert.equal(r.status, 0, r.out);
  assert.equal(w.calls('push').length, 1);
  assert.equal(w.calls('push')[0].cwd, fs.realpathSync(path.join(w.hub, 'gas')));
  const upd = w.calls('update-deployment');
  assert.deepEqual(upd.map((c) => c.args[1]), ['HUBDEP']);
  assert.equal(upd[0].args[upd[0].args.indexOf('--description') + 1], 'def5678 v4', 'the committed Mothership marker');
  const stub = JSON.parse(fs.readFileSync(w.stubLog, 'utf8'));
  assert.equal(stub.url, 'https://script.google.com/macros/s/HUBDEP/exec');
  assert.equal(stub.token, 'tok-9', 'the token comes from the registry, trimmed');
  assert.match(r.out, /mothership-hub\s+def5678\s+v4 -> 1\/1 deployment\(s\) \(was v2; undo: --rollback-to 2\); triggers ok/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(w.hub, 'gas', '.clasp.json'), 'utf8')).scriptId, 'SCRIPT-HUB');
  assert.match(fs.readFileSync(path.join(w.hub, 'gas', 'deploy_version_marker.js'), 'utf8'), /def5678aaaa/, 'the marker is never re-stamped');
});

test('--hub: no admin-token.txt deploys anyway and says the triggers were skipped', () => {
  const w = hubWorld({ token: false });
  const r = w.hubRun(['--hub', w.hub, '--only', 'mothership-hub']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /triggers: SKIPPED \(no admin-token\.txt\)/);
  assert.equal(fs.existsSync(w.stubLog), false, 'the install was never called');
});

test('--hub: a failed trigger install fails the run, though the deploy itself landed', () => {
  const w = hubWorld();
  const r = w.hubRun(['--hub', w.hub, '--only', 'mothership-hub'], { HUB_STUB_EXIT: '1' });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /mothership-hub\s+def5678\s+FAILED: v4 -> 1\/1.*trigger install failed/);
  assert.equal(w.calls('update-deployment').length, 1);
});

test('--hub: a trigger script that exits cleanly but reports nothing fails the run (the 2026-11-02 Windows case)', () => {
  const w = hubWorld();
  const r = w.hubRun(['--hub', w.hub, '--only', 'mothership-hub'], { HUB_STUB_SILENT: '1' });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /exited without reporting the hub's triggers/);
  assert.match(r.out, /mothership-hub\s+def5678\s+FAILED: .*triggers not confirmed/);
});

test('--hub: a trigger list without the spoke poller fails the run', () => {
  const w = hubWorld();
  const r = w.hubRun(['--hub', w.hub, '--only', 'mothership-hub'], { HUB_STUB_PRESENT: 'runHarvestReviewResults' });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /don't include pollSpokesDebug/);
});

test('--hub refuses --head-only (the hub\'s triggers run what is pushed) and the read-only modes', () => {
  const w = hubWorld();
  for (const extra of [['--head-only'], ['--verify'], ['--instructions'], ['--rollback-to', '2']]) {
    assert.match(w.hubRun(['--hub', w.hub, ...extra]).out, /--hub only combines with a normal run/);
  }
  assert.equal(w.calls('push').length, 0);
});

test('mothership-hub is only a project name when --hub is given; without a registry entry it is skipped', () => {
  const w = hubWorld();
  assert.match(w.hubRun(['--only', 'mothership-hub']).out, /Not in the manifest: mothership-hub/);
  fs.rmSync(path.join(w.registry, 'mothership-hub'), { recursive: true, force: true });
  const r = w.hubRun(['--hub', w.hub, '--only', 'mothership-hub']);
  assert.match(r.out, /mothership-hub\s+\S+\s+SKIPPED: not in registry/);
  assert.equal(w.calls('push').length, 0);
});

test('--hub <zip> extracts to Mothership-main beside the KOS checkout; refuses a non-Mothership zip or folder', () => {
  const w = hubWorld();
  const entries = [{ name: 'Mothership-main/' }];
  for (const [name, data] of Object.entries(hubFiles())) entries.push({ name: `Mothership-main/${name}`, data });
  const zip = path.join(w.work, 'Mothership-main.zip');
  fs.writeFileSync(zip, makeZip(entries));
  const r = w.hubRun(['--hub', zip, '--only', 'mothership-hub']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /Hub checkout replaced from/);
  const target = path.join(w.work, 'Mothership-main');
  assert.ok(fs.existsSync(path.join(target, 'gas', 'Code.js')));
  assert.equal(w.calls('push')[0].cwd, fs.realpathSync(path.join(target, 'gas')));

  const bad = path.join(w.work, 'not-hub.zip');
  fs.writeFileSync(bad, makeZip([{ name: 'Other/' }, { name: 'Other/readme.md', data: 'x' }]));
  assert.match(w.hubRun(['--hub', bad, '--only', 'mothership-hub']).out, /doesn't look like a Mothership zip/);

  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(target);
  fs.writeFileSync(path.join(target, 'precious.txt'), 'keep');
  assert.match(w.hubRun(['--hub', zip, '--only', 'mothership-hub']).out, /doesn't look like a Mothership checkout\. Not deleting it/);
  assert.ok(fs.existsSync(path.join(target, 'precious.txt')));
  assert.match(w.hubRun(['--hub', path.join(w.work, 'nope'), '--only', 'mothership-hub']).out, /--hub: not found/);
});

test('--hub runs after the KOS projects in a full run, and a KOS failure does not stop it', () => {
  const w = hubWorld();
  // leader-hub is unregistered in hubWorld, so the KOS side only skips; the hub still deploys.
  const r = w.hubRun(['--hub', w.hub]);
  assert.match(r.out, /leader-hub\s+\S+\s+SKIPPED/);
  assert.match(r.out, /mothership-hub\s+def5678\s+v4/);
  const names = [...r.out.matchAll(/^== (\S+)/gm)].map((m) => m[1]);
  assert.equal(names[names.length - 1], 'mothership-hub', 'the hub runs last');
});

// ── one registry per install (packaging step 3, 2026-11-30) ─────────────────

/** A registry made by --init in the world's work folder, with central-ledger and unified-manual bound. */
function installWorld(account, extra = {}) {
  const w = world({ registerLeaderHub: false, state: { account: extra.claspAs === undefined ? account : extra.claspAs } });
  fs.rmSync(w.registry, { recursive: true, force: true });
  const r = w.run(['--init', w.registry, '--name', 'Pilot 8110', '--account', account]);
  assert.equal(r.status, 0, r.out);
  const bind = (p, id) => fs.writeFileSync(path.join(w.registry, 'cas-ccps', p, '.clasp.json'), JSON.stringify({ scriptId: id }));
  bind('central-ledger', 'SCRIPT-PILOT-CL');
  bind('unified-manual', 'SCRIPT-PILOT-UM');
  return w;
}
const PILOT = ['teacher.two', 'example.org'].join('@');

// Stand-ins for tools/kos-library: publish.js records how run.js called it,
// find.js answers FAKE_LIBRARY (an ID, '' for not seen, 'down' for no answer).
function withLibrary(w, record) {
  const dir = path.join(w.repo, 'tools', 'kos-library'), log = path.join(w.work, 'library.log');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'release.json'), JSON.stringify(record));
  const logs = `require('fs').appendFileSync(${JSON.stringify(log)}, JSON.stringify([require('path').basename(__filename), ...process.argv.slice(2)]) + '\\n');\n`;
  fs.writeFileSync(path.join(dir, 'publish.js'), logs + "console.log('stub library written'); process.exit(Number(process.env.FAKE_LIBRARY_EXIT || 0));");
  fs.writeFileSync(path.join(dir, 'find.js'), logs + "const id = process.env.FAKE_LIBRARY || ''; if (id === 'down') { console.error('Drive said no'); process.exit(1); } console.log(JSON.stringify({ id }));");
  w.library = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
}

test('--library: the operator\'s run writes the sheet and pushes nothing; after that every full push does, and a failure there never fails the push', () => {
  const w = world();
  withLibrary(w, { release: 1, library: '' });
  w.run([]);
  assert.deepEqual(w.library(), [], 'no library yet: a push doesn\'t start one');
  const pushes = w.calls('push').length;
  let r = w.run(['--library', '--share']);
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(w.library(), [['publish.js', '--registry', w.registry, '--repo-root', w.repo, '--share']]);
  assert.equal(w.calls('push').length, pushes);
  assert.equal(w.run(['--library'], { FAKE_LIBRARY_EXIT: '1' }).status, 1, 'alone, a failure is the exit code');
  assert.equal(w.library().length, 2);

  fs.writeFileSync(path.join(w.registry, 'library.json'), '{}'); // publish.js leaves it
  r = w.run([], { FAKE_LIBRARY_EXIT: '1' });
  assert.equal(r.status, 0, 'the push stands: ' + r.out);
  assert.ok(r.out.indexOf('Summary') < r.out.indexOf('stub library written'), 'after the push');
  assert.deepEqual(w.library()[2].slice(-1), [w.repo], 'and never shares by itself');
  for (const part of [['--only', 'leader-hub'], ['--head-only']]) w.run(part);
  assert.equal(w.library().length, 3, 'a full push only');
  fs.writeFileSync(w.stateFile, JSON.stringify({ ...w.state(), pushMode: 'fail' }));
  w.run([]);
  assert.equal(w.library().length, 3, 'and one that finished');
});

test('--library goes with --share only, and never from an install', () => {
  const w = world();
  withLibrary(w, { release: 1, library: '' });
  assert.match(w.run(['--share']).out, /--share goes with --library/);
  for (const more of [['--only', 'leader-hub'], ['--head-only'], ['--notebooks'], ['--verify']]) {
    assert.match(w.run(['--library', ...more]).out, /--library pushes nothing/, more.join(' '));
  }
  const t = installWorld(PILOT);
  withLibrary(t, { release: 1, library: '' });
  assert.match(t.run(['--registry', t.registry, '--repo-root', t.repo, '--library']).out, /belongs to the person who releases KOS/);
  fs.writeFileSync(path.join(t.registry, 'library.json'), '{}');
  t.run(['--registry', t.registry, '--repo-root', t.repo]);
  assert.deepEqual([...w.library(), ...t.library()].filter(([f]) => f === 'publish.js'), []);
});

test('an install\'s Ledger carries the library\'s ID: only the recorded one, looked up once, and a push goes on without it', () => {
  const w = installWorld(PILOT, {});
  const id = 'LIBRARY' + 'x'.repeat(30), fp = require('crypto').createHash('sha256').update(id).digest('hex');
  withLibrary(w, { release: 1, library: fp, prompts: { FLOW_1: { version: 1, needs: 1 }, FLOW_2: { version: 4, needs: 1 } } });
  const push = (found) => w.run(['--registry', w.registry, '--repo-root', w.repo, '--only', 'central-ledger'], { FAKE_LIBRARY: found });
  const built = () => fs.readFileSync(path.join(w.repo, 'cas-ccps', '.clasp-build', 'central-ledger', 'zz_InstallValues.js'), 'utf8');
  const nothingYet = () => !fs.existsSync(path.join(w.repo, 'cas-ccps', '.clasp-build', 'central-ledger', 'zz_InstallValues.js')) || !/KOS_LIBRARY_ID/.test(built());
  let r = push('');
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /central library: this account can't see it yet\. Everything else works/);
  assert.match(r.out, /not known yet: .*KOS_LIBRARY_ID/);
  assert.ok(nothingYet());
  r = push('down');
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /not looked up \(Drive said no\)/);
  push('ANOTHERSHEET');
  assert.ok(nothingYet(), 'a sheet without the fingerprint is no library');
  assert.equal(w.library().length, 3);

  r = push(id);
  assert.match(r.out, /KOS_LIBRARY_ID, KOS_RELEASE, KOS_PROMPT_VERSIONS built in/);
  const values = {};
  new Function('box', built() + '\nbox.v = INSTALL_VALUES;')(values);
  assert.deepEqual(JSON.parse(values.v.KOS_PROMPT_VERSIONS), { FLOW_1: 1, FLOW_2: 4 }, 'so it knows a newer wording from its own (40)');
  assert.match(built(), new RegExp('"KOS_LIBRARY_ID": "' + id + '"'));
  assert.ok(!r.out.includes(id), 'its name, never its ID');
  push('down');
  assert.equal(w.library().length, 4, 'kept after the first time');
  assert.match(built(), /KOS_LIBRARY_ID/);
  withLibrary(w, { release: 2, library: 'ab'.repeat(32) });
  fs.rmSync(path.join(w.repo, 'cas-ccps', '.clasp-build'), { recursive: true }); // sync.js starts each build empty
  push('');
  assert.equal(w.library().length, 5, 'another library is looked up again');
  assert.ok(nothingYet());
});

test('--init starts an install: install.json with the CAS projects, a note per project, nothing pushed', () => {
  const w = world({ registerLeaderHub: false });
  const dir = path.join(w.work, 'pilot-registry');
  const r = w.run(['--init', dir, '--name', 'Pilot 8110', '--account', PILOT.toUpperCase()]);
  assert.equal(r.status, 0, r.out);
  const inst = JSON.parse(fs.readFileSync(path.join(dir, 'install.json'), 'utf8'));
  assert.deepEqual(inst, { name: 'Pilot 8110', account: PILOT, projects: run.CAS_INSTALL_PROJECTS });
  assert.ok(!inst.projects.includes('kos-personal') && !inst.projects.includes('leader-hub'), 'the operator\'s own systems stay out');
  for (const p of run.CAS_INSTALL_PROJECTS.concat(['family-sentinel'])) {
    assert.match(fs.readFileSync(path.join(dir, 'cas-ccps', p, 'README.txt'), 'utf8'), /clasp clone <scriptId>/, p);
  }
  assert.equal(w.state().log.length, 0, 'clasp not called');
  assert.match(r.out, /refuses to push while clasp is signed in as anyone else/);
});

test('--init refuses a non-empty folder, a missing name or account, and other flags', () => {
  const w = world();
  assert.match(w.run(['--init', w.registry, '--name', 'X', '--account', PILOT]).out, /already exists and isn't empty/);
  const dir = path.join(w.work, 'new');
  assert.match(w.run(['--init', dir, '--account', PILOT]).out, /needs --name/);
  assert.match(w.run(['--init', dir, '--name', 'X', '--account', 'not-an-email']).out, /needs --account/);
  assert.match(w.run(['--init', dir, '--name', 'X', '--account', PILOT, '--latest']).out, /only starts a registry folder/);
  assert.match(w.run(['--name', 'X']).out, /go with --init/);
  assert.equal(fs.existsSync(dir), false);
});

test('an install refuses to push while clasp is signed in as another account, before any clasp call but --version', () => {
  const other = ['someone.else', 'example.org'].join('@');
  const w = installWorld(PILOT, { claspAs: other });
  const r = w.run(['--registry', w.registry, '--repo-root', w.repo]);
  assert.equal(r.status, 1);
  assert.match(r.out, new RegExp('signed in as ' + other.replace('.', '\\.') + ', but install "Pilot 8110" belongs to'));
  assert.match(r.out, /Nothing was pushed/);
  assert.deepEqual(w.state().log.map((c) => c.args[0]), ['--version', 'show-authorized-user']);

  const none = installWorld(PILOT, { claspAs: '' });
  assert.match(none.run(['--registry', none.registry, '--repo-root', none.repo]).out, /clasp is not signed in/);
});

test('an install runs only its own projects; one outside it is refused', () => {
  const w = installWorld(PILOT);
  const r = w.run(['--registry', w.registry, '--repo-root', w.repo]);
  assert.match(r.out, /Install: Pilot 8110/);
  assert.doesNotMatch(r.out, /== (kos-personal|leader-hub|family-sentinel) /, 'not in install.json');
  assert.match(r.out, /== central-ledger /);
  assert.ok(w.calls('push').length >= 2, 'central-ledger and unified-manual pushed');
  assert.match(r.out, /marker in this build: \w+/);
  assert.doesNotMatch(r.out, /reportDeployVersion/, 'no editor to open: the report needs the operator\'s token');
  const refused = w.run(['--registry', w.registry, '--repo-root', w.repo, '--only', 'leader-hub']);
  assert.equal(refused.status, 1);
  assert.match(refused.out, /Not part of install "Pilot 8110"/);
});

test('readInstall: no file is null; a bad account or an unknown project is refused', () => {
  const dir = tmp('inst-');
  assert.equal(run.readInstall(dir), null);
  fs.writeFileSync(path.join(dir, 'install.json'), JSON.stringify({ name: 'X', account: 'nope' }));
  assert.throws(() => run.readInstall(dir), /needs the "account"/);
  fs.writeFileSync(path.join(dir, 'install.json'), JSON.stringify({ name: 'X', account: PILOT, projects: ['central-ledger', 'mystery'] }));
  assert.throws(() => run.readInstall(dir), /not in the manifest: mystery/);
  fs.writeFileSync(path.join(dir, 'install.json'), JSON.stringify({ name: 'X', account: PILOT }));
  assert.deepEqual(run.readInstall(dir).projects, run.MANIFEST.map((p) => p.name), 'no list: every project');
});

test('readInstall: a retired project an older install.json still names is skipped with a note, not refused', () => {
  const dir = tmp('inst-');
  fs.writeFileSync(path.join(dir, 'install.json'),
    JSON.stringify({ name: 'X', account: PILOT, projects: ['central-ledger', 'teacher-matrix-sheet'] }));
  const said = [];
  const log = console.log;
  console.log = (s) => said.push(String(s));
  try {
    assert.deepEqual(run.readInstall(dir).projects, ['central-ledger']);
  } finally {
    console.log = log;
  }
  assert.match(said.join('\n'), /names teacher-matrix-sheet, which is retired .*; it is skipped/);
  assert.ok(!run.MANIFEST.some((p) => p.name === 'teacher-matrix-sheet'));
});

// ── --bind: the install's projects made and recorded, nothing pushed ─────────

const LEDGER_FILE = 'LEDGERFILExxxxxxxxxxxxxx1';
const sheetLink = (id) => 'https://docs.google.com/spreadsheets/' + 'd/' + id + '/edit#gid=0';

test('--bind makes the Manual, the dashboards and the template, then finds the wizard\'s files itself, pushes nothing', () => {
  const w = world({ registerLeaderHub: false, state: { account: PILOT } });
  fs.rmSync(w.registry, { recursive: true, force: true });
  assert.equal(w.run(['--init', w.registry, '--name', 'Pilot 8110', '--account', PILOT]).status, 0);
  const cfg = (p) => JSON.parse(fs.readFileSync(path.join(w.registry, 'cas-ccps', p, '.clasp.json'), 'utf8'));

  // Before the wizard: the Manual (with its Doc), the dashboards and the template; the wizard's files wait.
  const first = w.run(['--registry', w.registry, '--bind']);
  assert.equal(first.status, 0, first.out);
  const creates = w.calls('create').map((c) => c.args);
  assert.deepEqual(creates.map((a) => a.slice(0, 4)), [
    ['create', '--type', 'standalone', '--title'], ['create', '--type', 'standalone', '--title'],
    ['create', '--type', 'docs', '--title'], ['create', '--type', 'docs', '--title']]);
  assert.ok(creates.every((a) => a.slice(-2).join(' ') === '--rootDir .'));
  assert.ok(w.calls('create').every((c) => !c.cwd.startsWith(w.registry)), 'made in a scratch folder, not the registry');
  assert.equal(cfg('unified-manual').scriptId, 'SCRIPT-MADE-3');
  assert.match(cfg('unified-manual').parentId, /^NEWDOC/, 'the new Doc, read from what clasp said');
  assert.deepEqual(Object.keys(cfg('teacher-dashboard')), ['scriptId'], 'standalone: no parent');
  assert.match(first.out, /central-ledger\s+SKIPPED: the setup wizard makes its file\. Run the wizard, then this again/);
  assert.match(first.out, /Next: push the Unified Manual .*\n.*its menu: https:\/\/docs\.google\.com\/document\/d\/NEWDOC/);
  assert.doesNotMatch(first.out, /_CONFIG|MASTER_STUDENT_TEMPLATE_ID/, 'nothing to type');
  assert.equal(w.calls('push').length, 0, 'nothing pushed');
  const looked = () => (fs.existsSync(w.stateFile + '.looked') ? fs.readFileSync(w.stateFile + '.looked', 'utf8').trim().split('\n') : []);
  assert.deepEqual(looked(), [], 'a Manual made in this run has no wizard page to read');

  // Again before the wizard has run: it looks, and still waits.
  const early = w.run(['--registry', w.registry, '--bind']);
  assert.equal(early.status, 0, early.out);
  assert.match(early.out, /central-ledger\s+SKIPPED: the setup wizard makes its file/);
  assert.deepEqual(looked(), ['--manual ' + cfg('unified-manual').parentId]);
  assert.equal(w.calls('create').length, 4);

  // After the wizard: its files found; what is bound already is left alone.
  const second = w.run(['--registry', w.registry, '--bind'], { FAKE_WIZARD_FILES: JSON.stringify({ waiting: false, problems: {}, found: {
    'central-ledger': { id: LEDGER_FILE, name: 'Example High — Assignment System Ledger' },
    'rubric-response-sheet': { id: 'RUBRICFILExxxxxxxxxxxxx2', name: 'MASTER — Rubric Response Sheet' } } }) });
  assert.equal(second.status, 0, second.out);
  assert.match(second.out, /central-ledger\s+bound to "Example High — Assignment System Ledger"/);
  assert.match(second.out, /Next: kos push /);
  assert.doesNotMatch(second.out, new RegExp(LEDGER_FILE + '|SCRIPT-MADE'), 'no ID printed');
  const bound = w.calls('create').slice(4).map((c) => c.args);
  assert.deepEqual(bound.map((a) => a[2]), [LEDGER_FILE, 'RUBRICFILExxxxxxxxxxxxx2']);
  assert.ok(bound.every((a) => a[1] === '--parentId'));
  assert.equal(cfg('central-ledger').parentId, LEDGER_FILE, 'the Ledger\'s spreadsheet, kept for the dashboards');
  assert.match(second.out, /unified-manual\s+already bound/);
  assert.equal(w.calls('create').length, 6, 'nothing made twice');
});

test('--bind: a file it can\'t be sure of is not bound, says why and takes a link; a link given is used without looking', () => {
  const w = installWorld(PILOT);
  const why = w.run(['--registry', w.registry, '--bind'], { FAKE_WIZARD_FILES: JSON.stringify({ waiting: false, found: {},
    problems: { 'rubric-response-sheet': 'two files are named like it' } }) });
  assert.equal(why.status, 1, why.out);
  assert.match(why.out, /rubric-response-sheet\s+FAILED: two files are named like it\. Give its link instead: rubric-response-sheet=<the link of the MASTER Rubric Response sheet>/);
  assert.equal(fs.readFileSync(w.stateFile + '.looked', 'utf8'), '--manual \n', 'no Doc recorded for the Manual: it looks by name');
  const broken = w.run(['--registry', w.registry, '--bind'], { FAKE_WIZARD_FILES: 'not JSON' });
  assert.match(broken.out, /rubric-response-sheet\s+FAILED: .*Give its link instead/);

  fs.rmSync(w.stateFile + '.looked');
  const given = w.run(['--registry', w.registry, '--bind', 'rubric-response-sheet=' + sheetLink('RUBRICFILExxxxxxxxxxxxx2')]);
  assert.equal(given.status, 0, given.out);
  assert.match(given.out, /rubric-response-sheet\s+bound to the file given/);
  assert.equal(fs.existsSync(w.stateFile + '.looked'), false, 'nothing left to look for');
});

test('--bind refuses without an install, with other flags, a project not in the install, or a bad link; a bound one is not rebound', () => {
  const plain = world();
  assert.match(plain.run(['--registry', plain.registry, '--bind']).out, /--bind is for an install's registry/);
  const w = installWorld(PILOT);
  assert.match(w.run(['--registry', w.registry, '--bind', '--latest']).out, /combines with --registry and nothing else/);
  assert.match(w.run(['--registry', w.registry, '--bind', 'leader-hub=' + LEDGER_FILE]).out, /not a project of install "Pilot 8110": leader-hub/);
  assert.match(w.run(['--registry', w.registry, '--bind', 'rubric-response-sheet=not a link']).out, /--bind takes project=<file link or ID>/);
  const bad = w.run(['--registry', w.registry, '--bind', 'rubric-response-sheet=short']);
  assert.match(bad.out, /rubric-response-sheet\s+FAILED: not a file link or ID: short/);
  // Bound by hand, as from clasp clone: the file's ID is missing, and the builds need it. The link adds it, once.
  const cl = () => JSON.parse(fs.readFileSync(path.join(w.registry, 'cas-ccps', 'central-ledger', '.clasp.json'), 'utf8'));
  const push = () => w.run(['--registry', w.registry, '--repo-root', w.repo, '--only', 'teacher-dashboard']).out;
  fs.writeFileSync(path.join(w.registry, 'cas-ccps', 'teacher-dashboard', '.clasp.json'), JSON.stringify({ scriptId: 'SCRIPT-PILOT-TD' }));
  assert.match(push(), /none yet\. The registry has the Central Ledger's script but not its file \(run\.js --bind central-ledger=<its link>\)/);
  const add = w.run(['--registry', w.registry, '--bind', 'central-ledger=' + LEDGER_FILE]);
  assert.match(add.out, /central-ledger\s+already bound; its file is recorded now/);
  assert.deepEqual(cl(), { scriptId: 'SCRIPT-PILOT-CL', parentId: LEDGER_FILE });
  assert.match(push(), /install values: CENTRAL_LEDGER_SS_ID, /);
  // The same command again is not a failure; another file's link is, and says what to do.
  const same = w.run(['--registry', w.registry, '--bind', 'central-ledger=https://docs.google.com/spreadsheets/d/' + LEDGER_FILE + '/edit']);
  assert.match(same.out, /central-ledger\s+already bound\n/);
  assert.doesNotMatch(same.out, /central-ledger\s+FAILED/);
  assert.match(w.run(['--registry', w.registry, '--bind', 'central-ledger=short']).out, /central-ledger\s+FAILED: not a file link or ID: short/);
  const again = w.run(['--registry', w.registry, '--bind', 'central-ledger=' + 'OTHERFILExxxxxxxxxxxxxx9']);
  assert.equal(cl().parentId, LEDGER_FILE);
  assert.equal(again.status, 1);
  assert.match(again.out, /central-ledger\s+FAILED: already bound to another file\. To keep that one, run this again without its link; to change it, correct parentId/);
  assert.match(w.run(['--registry', w.registry, 'central-ledger=x']).out, /Unexpected argument/);
  const other = installWorld(PILOT, { claspAs: ['someone', 'example.org'].join('@') });
  assert.match(other.run(['--registry', other.registry, '--bind']).out, /Nothing was pushed/);
  assert.equal(other.calls('create').length, 0);
});

test('--bind: a failed clasp create records nothing for that project and fails the run', () => {
  const w = installWorld(PILOT);
  const st = w.state(); st.createMode = 'fail'; fs.writeFileSync(w.stateFile, JSON.stringify(st));
  const r = w.run(['--registry', w.registry, '--bind']);
  assert.equal(r.status, 1);
  assert.match(r.out, /teacher-dashboard\s+FAILED: clasp create failed/);
  assert.match(r.out, /Next: fix each FAILED line above and run this again, before any push\./);
  assert.doesNotMatch(r.out, /Next: (kos push|push the)/);
  assert.equal(fs.existsSync(path.join(w.registry, 'cas-ccps', 'teacher-dashboard', '.clasp.json')), false);
});

test('--bind with the Apps Script API off: it stops at the first project, leaves no Doc behind, says what to turn on', () => {
  const w = installWorld(PILOT);
  const set = (mode) => { const st = w.state(); st.createMode = mode; fs.writeFileSync(w.stateFile, JSON.stringify(st)); };
  fs.rmSync(path.join(w.registry, 'cas-ccps', 'unified-manual', '.clasp.json'));
  set('api off');
  const r = w.run(['--registry', w.registry, '--bind']);
  assert.equal(r.status, run.API_OFF_EXIT);
  assert.notEqual(run.API_OFF_EXIT, 1, 'told apart from any other failure');
  assert.deepEqual(w.calls('create').map((c) => c.args[2]), ['standalone'], 'one with a new Doc would leave the Doc');
  assert.match(r.out, /-dashboard\s+FAILED: the Apps Script API is off for this account/);
  assert.match(r.out, /Next: open https:\/\/script\.google\.com\/home\/usersettings, turn the Google Apps Script API on/);
  assert.doesNotMatch(r.out, /Next: (kos push|push the|fix each)/);
  set('');
  assert.equal(w.run(['--registry', w.registry, '--bind']).status, 0);
});

test('kos setup against the real run.js: the wizard\'s files bound, every project pushed once, the dashboards again with both addresses', async () => {
  const kos = require('../../tools/installer/kos.js');
  const { setup } = require('../../tools/installer/setup.js');
  const w = world({ registerLeaderHub: false, state: { account: PILOT } });
  fs.rmSync(w.registry, { recursive: true, force: true });
  fs.writeFileSync(path.join(w.repo, run.BUILD_COMMIT_FILE), 'a'.repeat(40) + '\n');
  const where = { registry: w.registry, code: w.repo, runJs: RUN_JS, claspJs: 'unused' };
  const codes = [], opened = [], said = [];
  const files = { waiting: false, problems: {}, found: { 'central-ledger': { id: LEDGER_FILE, name: 'Ledger' },
    'rubric-response-sheet': { id: 'RUBRICFILExxxxxxxxxxxxx2', name: 'Rubric' } } };
  await setup({
    say: (t) => said.push(t), open: (u) => opened.push(u), account: () => PILOT, pause: async () => null,
    ask: async (q) => (/Type done/.test(q) ? 'done' : /short name/.test(q) ? 'Room 12' : ''),
    permissionMissing: async () => false, apiSwitch: async () => 'ok', wizardDone: async () => true,
    kos: (args) => {
      const r = w.run(kos.plan(args, where, PILOT).args.slice(1), { KOS_SETUP: '1', FAKE_WIZARD_FILES: JSON.stringify(files) });
      codes.push([args.join(' '), r.status]);
      assert.doesNotMatch(r.out, /^Next:|Run: node run\.js/m, 'no advice to run what the window runs');
      if (r.status) said.push(r.out);
      return r.status;
    },
  }, where);
  assert.deepEqual(codes, [['start Room 12', 0], ['bind', 0], ['push --only unified-manual', 0], ['bind', 0], ['push', 0]], said.join('\n'));
  assert.equal(run.readInstall(w.registry).name, 'Room 12');
  assert.equal(w.calls('create').length, 6);
  assert.equal(w.calls('deploy').length, 2);
  assert.ok(opened.some((u) => u.includes('/spreadsheets/d/' + LEDGER_FILE + '/')), opened.join('\n'));
  assert.ok(opened.some((u) => /\/a\/macros\/example\.org\/s\/AKfy\S+\/exec$/.test(u)), opened.join('\n'));
});

test('an install\'s dashboard: the Ledger ID, TEACHER_EMAIL and its release built in, its first deployment made and recorded', () => {
  const w = installWorld(PILOT, {});
  withLibrary(w, { release: 3, library: '' });
  const reg = (p) => path.join(w.registry, 'cas-ccps', p);
  const ledger = 'LEDGER' + 'x'.repeat(30);
  fs.writeFileSync(path.join(reg('central-ledger'), '.clasp.json'), JSON.stringify({ scriptId: 'SCRIPT-PILOT-CL', parentId: ledger }));
  fs.writeFileSync(path.join(reg('teacher-dashboard'), '.clasp.json'), JSON.stringify({ scriptId: 'SCRIPT-PILOT-TD' }));
  const built = path.join(w.repo, 'cas-ccps', '.clasp-build', 'teacher-dashboard', 'zz_InstallValues.js');

  let r = w.run(['--registry', w.registry, '--repo-root', w.repo, '--only', 'teacher-dashboard']);
  assert.equal(r.status, 0, r.out);
  const sandbox = {};
  new Function('box', fs.readFileSync(built, 'utf8') + '\nbox.v = INSTALL_VALUES;')(sandbox);
  assert.deepEqual(sandbox.v, { CENTRAL_LEDGER_SS_ID: ledger, ADMIN_SS_ID: ledger, TEACHER_EMAIL: PILOT, KOS_RELEASE: '3' });
  assert.match(r.out, /install values: CENTRAL_LEDGER_SS_ID, ADMIN_SS_ID, TEACHER_EMAIL, KOS_RELEASE built in; not known yet: STUDENT_DASHBOARD_URL, TEACHER_DASHBOARD_URL/);
  assert.ok(!r.out.includes(ledger), 'names, never a value');
  assert.equal(w.calls('deploy').length, 1);
  const id = 'AKfy' + 'cbFAKEDEPLOYMENTxxxxxx4';
  assert.deepEqual(w.calls('deploy')[0].args.slice(0, 3), ['deploy', '--versionNumber', '4']);
  assert.equal(fs.readFileSync(path.join(reg('teacher-dashboard'), 'deployments.txt'), 'utf8'), id + '\n');
  assert.match(r.out, /v4 -> its first deployment, recorded in deployments\.txt/);
  assert.ok(r.out.includes('Teacher Dashboard: https://script.google.com/a/macros/example.org/s/' + id + '/exec'), r.out);
  assert.match(r.out, /nothing to type:/);
  assert.match(r.out, /Run this once more without --only, so the other projects get them/);

  // The next run promotes that deployment: no second one.
  r = w.run(['--registry', w.registry, '--repo-root', w.repo, '--only', 'teacher-dashboard']);
  assert.equal(r.status, 0, r.out);
  assert.equal(w.calls('deploy').length, 1);
  assert.equal(w.calls('update-deployment').length, 1);
  assert.doesNotMatch(r.out, /Teacher Dashboard: https/);
  assert.match(r.out, /https:\/\/script\.google\.com\/a\/macros\/example\.org\/s\/AKfy/, 'the same address, in the same form');
  r = w.run(['--registry', w.registry, '--repo-root', w.repo, '--only', 'teacher-dashboard', '--rollback-to', '4']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /https:\/\/script\.google\.com\/a\/macros\/example\.org\/s\/AKfy/, 'a rollback prints it so too');
  assert.doesNotMatch(r.out, /script\.google\.com\/macros\/s\//);
});

test('an install\'s first full push: the dashboards first and again, so every build carries what it reads; the student template none', () => {
  const w = installWorld(PILOT, {});
  const reg = (p) => path.join(w.registry, 'cas-ccps', p);
  const ledger = 'LEDGER' + 'x'.repeat(30), template = 'TEMPLATE' + 'x'.repeat(30);
  const put = (p, cfg) => { fs.mkdirSync(reg(p), { recursive: true }); fs.writeFileSync(path.join(reg(p), '.clasp.json'), JSON.stringify(cfg)); };
  put('central-ledger', { scriptId: 'SCRIPT-PILOT-CL', parentId: ledger });
  put('teacher-dashboard', { scriptId: 'SCRIPT-PILOT-TD' });
  put('student-dashboard', { scriptId: 'SCRIPT-PILOT-SD' });
  put('master-student-template', { scriptId: 'SCRIPT-PILOT-MT', parentId: template });
  put('rubric-response-sheet', { scriptId: 'SCRIPT-PILOT-RR', parentId: 'RUBRIC' + 'x'.repeat(30) });
  const values = (p) => {
    const f = path.join(w.repo, 'cas-ccps', '.clasp-build', p, 'zz_InstallValues.js');
    if (!fs.existsSync(f)) return null;
    const box = {};
    new Function('box', fs.readFileSync(f, 'utf8') + '\nbox.v = INSTALL_VALUES;')(box);
    return box.v;
  };
  const order = (out) => [...out.matchAll(/^== ([a-z-]+) /gm)].map((m) => m[1]);

  let r = w.run(['--registry', w.registry, '--repo-root', w.repo]);
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(order(r.out), ['student-dashboard', 'teacher-dashboard', 'central-ledger', 'unified-manual', 'master-student-template', 'rubric-response-sheet',
    'student-dashboard', 'teacher-dashboard'], 'then the dashboards again, with both addresses');
  assert.match(r.out, /teacher-dashboard\s+\S+\s+v\d+ -> its first deployment, recorded in deployments\.txt; then with both addresses/);
  const url = (p) => 'https://script.google.com/a/macros/example.org/s/' + fs.readFileSync(path.join(reg(p), 'deployments.txt'), 'utf8').trim() + '/exec';
  const sd = url('student-dashboard'), td = url('teacher-dashboard');
  assert.notEqual(sd, td);
  const own = { CENTRAL_LEDGER_SS_ID: ledger, ADMIN_SS_ID: ledger, TEACHER_EMAIL: PILOT };
  assert.deepEqual(values('teacher-dashboard'), { ...own, STUDENT_DASHBOARD_URL: sd, TEACHER_DASHBOARD_URL: td });
  assert.deepEqual(values('student-dashboard'), values('teacher-dashboard'), 'no release record in this checkout, so no KOS_RELEASE');
  assert.equal(w.calls('update-deployment').length, 2, 'the live pages carry them, not only the code');
  assert.deepEqual(values('central-ledger'), { CENTRAL_LEDGER_SS_ID: ledger, MASTER_STUDENT_TEMPLATE_ID: template, STUDENT_DASHBOARD_URL: sd, TEACHER_DASHBOARD_URL: td });
  assert.doesNotMatch(r.out, /central library/, 'no library recorded: nothing looked up, nothing said');
  assert.deepEqual(values('unified-manual'), { TEACHER_DASHBOARD_URL: td }, 'never the Ledger\'s ID: the wizard tells its role by it');
  assert.equal(values('master-student-template'), null, 'students can open that code');
  assert.equal(values('rubric-response-sheet'), null);

  // Later pushes: each project once, the Teacher Dashboard last.
  r = w.run(['--registry', w.registry, '--repo-root', w.repo]);
  assert.equal(r.status, 0, r.out);
  assert.equal(order(r.out)[0], 'central-ledger');
  assert.equal(order(r.out).length, 6);
  assert.equal(order(r.out)[5], 'teacher-dashboard');
  assert.equal(w.calls('deploy').length, 2, 'no second deployment');
});

test('an install whose push only half worked keeps the update notice: the Teacher Dashboard goes last, and says the older release', () => {
  const w = installWorld(PILOT, {});
  withLibrary(w, { release: 3, library: '' });
  const put = (p, cfg) => fs.writeFileSync(path.join(w.registry, 'cas-ccps', p, '.clasp.json'), JSON.stringify(cfg));
  put('central-ledger', { scriptId: 'SCRIPT-PILOT-CL', parentId: 'LEDGER' + 'x'.repeat(30) });
  put('teacher-dashboard', { scriptId: 'SCRIPT-PILOT-TD' });
  put('student-dashboard', { scriptId: 'SCRIPT-PILOT-SD' });
  const release = (p = 'teacher-dashboard') => (/"KOS_RELEASE": "(\d+)"/.exec(fs.readFileSync(path.join(w.repo, 'cas-ccps', '.clasp-build', p, 'zz_InstallValues.js'), 'utf8')) || [])[1];
  const push = () => w.run(['--registry', w.registry, '--repo-root', w.repo]);
  const sync = path.join(w.repo, 'tools', 'clasp-sync', 'sync.js'), stub = fs.readFileSync(sync, 'utf8');
  // A dashboard, first in a first push, failed: the Ledger has this release's code all the same, so its steps are this release's.
  fs.writeFileSync(sync, "if (process.argv[2] === 'student-dashboard') { console.error('boom'); process.exit(1); }\n" + stub);
  assert.equal(push().status, 1);
  assert.deepEqual([release(), release('central-ledger')], ['2', '3']);
  fs.writeFileSync(sync, stub);
  assert.equal(push().status, 0);
  assert.equal(release(), '3');
  assert.equal(release('central-ledger'), '3', 'the steps after an update run by it (35d)');
  fs.writeFileSync(sync, "if (process.argv[2] === 'central-ledger') { console.error('boom'); process.exit(1); }\n" + stub);
  assert.equal(push().status, 1);
  assert.equal(release(), '2', 'the library names 3, so the notice stays');
  fs.writeFileSync(sync, stub);
  assert.equal(push().status, 0);
  assert.equal(release(), '3');
});

test('a new permission is noted for the update window as its project lands, so a run closed after that doesn\'t lose it', () => {
  const w = installWorld(PILOT, {});
  const sync = path.join(w.repo, 'tools', 'clasp-sync', 'sync.js'), stub = fs.readFileSync(sync, 'utf8');
  const scopes = (p, list) => `if (process.argv[2] === '${p}') require('fs').writeFileSync(require('path').join('cas-ccps', '.clasp-build', '${p}', 'appsscript.json'), JSON.stringify({ oauthScopes: ${JSON.stringify(list)} }));\n`;
  const push = () => w.run(['--registry', w.registry, '--repo-root', w.repo]);
  const file = path.join(w.registry, run.APPROVALS_FILE);
  fs.writeFileSync(path.join(w.repo, '.kos-build-commit'), 'a'.repeat(40) + '\n');
  fs.writeFileSync(sync, stub + scopes('central-ledger', ['x/documents']));
  assert.equal(push().status, 0);
  assert.equal(fs.existsSync(file), false, 'a first push: nothing to compare with');
  // The next project kills run.js, as a closed window does.
  fs.writeFileSync(sync, "if (process.argv[2] === 'unified-manual') process.kill(process.ppid, 'SIGKILL');\n" + stub + scopes('central-ledger', ['x/documents', 'x/drive']));
  assert.notEqual(push().status, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { 'central-ledger': ['x/drive'] });
  fs.writeFileSync(sync, stub + scopes('central-ledger', ['x/documents', 'x/drive']) + scopes('unified-manual', ['x/mail']));
  assert.equal(push().status, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { 'central-ledger': ['x/drive'], 'unified-manual': ['x/mail'] }, 'kept, with the next one');
});

test('an install\'s first push where one dashboard\'s deployment fails: it says so, never "nothing to type"', () => {
  const w = installWorld(PILOT, {});
  const put = (p, cfg) => fs.writeFileSync(path.join(w.registry, 'cas-ccps', p, '.clasp.json'), JSON.stringify(cfg));
  put('central-ledger', { scriptId: 'SCRIPT-PILOT-CL', parentId: 'LEDGER' + 'x'.repeat(30) });
  put('teacher-dashboard', { scriptId: 'SCRIPT-PILOT-TD' });
  const r = w.run(['--registry', w.registry, '--repo-root', w.repo]); // the Student Dashboard isn't there
  assert.match(r.out, /No address yet for student-dashboard\. Fix what its line above says, then run this again/);
  assert.match(r.out, /So far:\n\s+Teacher Dashboard: https/);
  assert.doesNotMatch(r.out, /nothing to type/);
  assert.doesNotMatch(r.out, /The dashboards once more/, 'one address: a second push would add nothing');
  // Fixed and run again: that dashboard goes first, so the Ledger's build has its address.
  put('student-dashboard', { scriptId: 'SCRIPT-PILOT-SD' });
  const next = w.run(['--registry', w.registry, '--repo-root', w.repo]);
  assert.match(next.out, /^== student-dashboard /m);
  assert.ok(next.out.indexOf('== student-dashboard ') < next.out.indexOf('== central-ledger '), 'the dashboards first until both have an address');
  assert.match(fs.readFileSync(path.join(w.repo, 'cas-ccps', '.clasp-build', 'central-ledger', 'zz_InstallValues.js'), 'utf8'), /STUDENT_DASHBOARD_URL/);
  assert.match(next.out, /nothing to type/);
  assert.match(next.out, /The dashboards once more, now that both have an address/);
});

test('an install\'s first push where the dashboards\' second one fails: the run fails and says which; the next run mends it', () => {
  const w = installWorld(PILOT, {});
  const put = (p, cfg) => fs.writeFileSync(path.join(w.registry, 'cas-ccps', p, '.clasp.json'), JSON.stringify(cfg));
  put('central-ledger', { scriptId: 'SCRIPT-PILOT-CL', parentId: 'LEDGER' + 'x'.repeat(30) });
  put('teacher-dashboard', { scriptId: 'SCRIPT-PILOT-TD' });
  put('student-dashboard', { scriptId: 'SCRIPT-PILOT-SD' });
  const set = (mode) => { const st = w.state(); st.updateMode = mode; fs.writeFileSync(w.stateFile, JSON.stringify(st)); };
  set('fail');
  const r = w.run(['--registry', w.registry, '--repo-root', w.repo]);
  assert.notEqual(r.status, 0);
  assert.match(r.out, /^ {2}teacher-dashboard .*FAILED.*\(its second push, with both addresses\)$/m);
  set('');
  const next = w.run(['--registry', w.registry, '--repo-root', w.repo]);
  assert.equal(next.status, 0, next.out);
  assert.match(fs.readFileSync(path.join(w.repo, 'cas-ccps', '.clasp-build', 'student-dashboard', 'zz_InstallValues.js'), 'utf8'), /TEACHER_DASHBOARD_URL/);
});

// A run in the editor is what asks for a new permission; opening a page never does.
test('a push that adds a permission names the project and the permission, once', () => {
  const w = installWorld(PILOT);
  const reg = (p) => path.join(w.registry, 'cas-ccps', p, run.LAST_BUILD_FILE);
  fs.writeFileSync(path.join(w.repo, run.BUILD_COMMIT_FILE), C1 + '\n');
  const scoped = (scopes) => fs.writeFileSync(path.join(w.repo, 'tools', 'clasp-sync', 'sync.js'), SYNC_STUB +
    `\nif (process.argv[2] === 'unified-manual') require('fs').writeFileSync(require('path').join('cas-ccps', '.clasp-build', 'unified-manual', 'appsscript.json'), ${JSON.stringify(JSON.stringify({ oauthScopes: scopes.map((s) => 'https://www.googleapis.com/auth/' + s) }))});\n`);
  const go = (...more) => { const r = w.run(['--registry', w.registry, '--repo-root', w.repo, ...more]); assert.equal(r.status, 0, r.out); return r.out; };
  const named = (out) => (out.match(/^New permission in .*$/gm) || []);

  scoped(['documents']);
  assert.deepEqual(named(go()), [], 'a first push: setup approves it all');
  scoped(['documents', 'presentations', 'forms.body']);
  const mode = (pushMode) => fs.writeFileSync(w.stateFile, JSON.stringify({ ...w.state(), pushMode }));
  mode('fail');
  assert.deepEqual(named(w.run(['--registry', w.registry, '--repo-root', w.repo]).out), [], 'nothing landed, so nothing to approve yet');
  mode('pushed');
  const out = go();
  assert.equal(named(out).length, 1, 'only that project');
  assert.match(out, /^New permission in unified-manual \(presentations, forms\.body\): open its editor \(link above\), run\n  reportDeployVersion and approve what Google asks\./m);
  assert.deepEqual(named(go()), [], 'said once');
  scoped(['documents']);
  assert.deepEqual(named(go()), [], 'one taken away needs nothing');

  scoped(['documents', 'presentations']);
  const old = JSON.parse(fs.readFileSync(reg('unified-manual'), 'utf8')); delete old.scopes;
  fs.writeFileSync(reg('unified-manual'), JSON.stringify(old));
  assert.deepEqual(named(go()), [], 'a record from before permissions were kept: not known, so not said');
});

// Same commit, other settings: the marker in a deployment's description can't tell the two builds apart.
test('a build whose release failed is released by the next run, though its commit is already live; --verify says BEHIND', () => {
  const w = installWorld(PILOT, {});
  const reg = (p) => path.join(w.registry, 'cas-ccps', p);
  fs.writeFileSync(path.join(w.repo, run.BUILD_COMMIT_FILE), C1 + '\n');
  fs.writeFileSync(path.join(w.repo, 'tools', 'clasp-sync', 'sync.js'), SYNC_STUB.replace("'abc1234'", "'" + C1 + "'"));
  fs.writeFileSync(path.join(reg('central-ledger'), '.clasp.json'), JSON.stringify({ scriptId: 'SCRIPT-PILOT-CL', parentId: 'LEDGER' + 'x'.repeat(30) }));
  fs.writeFileSync(path.join(reg('teacher-dashboard'), '.clasp.json'), JSON.stringify({ scriptId: 'SCRIPT-PILOT-TD' }));
  const go = (...more) => w.run(['--registry', w.registry, '--repo-root', w.repo, '--only', 'teacher-dashboard', ...more]);
  const set = (mode) => { const st = w.state(); st.updateMode = mode; fs.writeFileSync(w.stateFile, JSON.stringify(st)); };
  const verify = () => w.run(['--registry', w.registry, '--verify', '--only', 'teacher-dashboard']);
  assert.equal(go().status, 0);
  assert.equal(verify().status, 0);

  set('fail'); // the second build has the dashboard's own address in it
  assert.match(go().out, /FAILED: v\d+ -> 0\/1/);
  set('');
  assert.match(verify().out, /BEHIND/);
  const third = go();
  assert.match(third.out, /not every deployment is on this build yet -- cutting a version from HEAD/);
  assert.match(third.out, /-> 1\/1 deployment/);
  assert.equal(verify().status, 0);
  const cut = w.calls('version').length;
  assert.match(go().out, /unchanged \(already up to date\)/);
  assert.equal(w.calls('version').length, cut, 'released: no more versions');

  // --head-only leaves the live deployment behind too.
  fs.appendFileSync(path.join(w.repo, 'tools', 'clasp-sync', 'sync.js'), "\nfs.writeFileSync(path.join(d, 'More.js'), '');\n");
  assert.equal(go('--head-only').status, 0);
  assert.match(verify().out, /BEHIND/);
  assert.match(go().out, /-> 1\/1 deployment/);
});

test('an install\'s dashboard before the Ledger is bound: no install values; a failed deploy records nothing', () => {
  const w = installWorld(PILOT);
  const reg = (p) => path.join(w.registry, 'cas-ccps', p);
  fs.rmSync(path.join(reg('central-ledger'), '.clasp.json'));
  fs.writeFileSync(path.join(reg('student-dashboard'), '.clasp.json'), JSON.stringify({ scriptId: 'SCRIPT-PILOT-SD' }));
  const st = w.state(); st.deployMode = 'fail'; fs.writeFileSync(w.stateFile, JSON.stringify(st));
  const r = w.run(['--registry', w.registry, '--repo-root', w.repo, '--only', 'student-dashboard']);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /install values: none yet\. The Central Ledger is not bound \(run the setup wizard, then run\.js --bind\)/);
  assert.equal(fs.existsSync(path.join(w.repo, 'cas-ccps', '.clasp-build', 'student-dashboard', 'zz_InstallValues.js')), false);
  assert.match(r.out, /FAILED: deploy \(v4 is cut/);
  assert.equal(fs.existsSync(path.join(reg('student-dashboard'), 'deployments.txt')), false);
});

test('outside an install a web app with no deployments.txt is still skipped, with no install values', () => {
  const w = world({ registerLeaderHub: false });
  fs.mkdirSync(path.join(w.registry, 'cas-ccps', 'teacher-dashboard'), { recursive: true });
  fs.writeFileSync(path.join(w.registry, 'cas-ccps', 'teacher-dashboard', '.clasp.json'), JSON.stringify({ scriptId: 'SCRIPT-TD' }));
  const r = w.run(['--registry', w.registry, '--repo-root', w.repo, '--only', 'teacher-dashboard']);
  assert.match(r.out, /SKIPPED: no deployments\.txt/);
  assert.equal(w.calls('deploy').length, 0);
  assert.equal(fs.existsSync(path.join(w.repo, 'cas-ccps', '.clasp-build', 'teacher-dashboard', 'zz_InstallValues.js')), false);
});
