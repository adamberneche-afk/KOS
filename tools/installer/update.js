'use strict';
// kos update ("Update KOS.cmd"): the newest release, downloaded, put in place
// of this one and pushed, in one window.
//
// The central library (tools/kos-library/find.js) says which release is the
// newest and what its package's SHA-256 is. The package comes from that
// release's page on GitHub and is used only if it is that exact file. It is
// unpacked beside the old one, in update-files, and then the two change
// places: a few renames, undone if one fails, with the code, which says which
// release this is, last. The new release's own copy of this file does the push.
//
// It can be closed and opened again. Whether a release is in place is read
// from the package itself (release.json), and whether it was pushed, from
// update.json in the install's folder; both are looked at again every time.
// One window at a time: a second would clear away the first one's files.
//
// Plain ASCII: a Windows command window may not show anything else.

const fs = require('fs');
const net = require('net');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');
const run = require('../clasp-sync/run.js');
const { zipEntries, zipRead } = require('../lib/zip.js');
const { claspCredentials, driveClient } = require('../notebook-publish/publish.js');
const { findLibrary } = require('../kos-library/find.js');
const { readRecord, releaseFileUrl } = require('../kos-library/release.js');
const { state, signIn, untilDone, openPage, typed, approve, APPROVAL, DASHBOARDS } = require('./setup.js');

const LIVE_FILE = 'update.json';
const NODE_EXE = path.join('node', 'node.exe');
const WORK_DIR = 'update-files';
const MEMBER_CAP = 300e6; // bytes; node.exe, the biggest, is about 90 MB
// Without these it isn't a KOS package.
const MUST_HAVE = ['kos.cmd', 'node/node.exe', 'clasp/clasp.cmd', 'clasp/node_modules/@google/clasp/build/src/index.js',
  'code/tools/clasp-sync/run.js', 'code/tools/installer/kos.js', 'code/tools/installer/update.js', 'code/tools/kos-library/release.json'];
// Where a project's owner approves a new permission. The dashboards have 00_ApproveKos (setup.js, approve).
const MARKER_FILES = {
  'central-ledger': ['Central Ledger', '43_DeployVersionMarker_CentralLedger'],
  'unified-manual': ['Unified Manual', '44_DeployVersionMarker_UnifiedManual'],
  'master-student-template': ['Master Student Template', '45_DeployVersionMarker_MasterStudentTemplate'],
  'rubric-response-sheet': ['Rubric Response Sheet', '46_DeployVersionMarker_RubricResponseSheet'],
};

const releaseHere = (where) => (readRecord(where.code) || {}).release || 0;

function liveRelease(where) {
  try { return JSON.parse(fs.readFileSync(path.join(where.registry, LIVE_FILE), 'utf8')).release || 0; } catch { return 0; }
}

/** Every project was just pushed from this package: its release is live. */
function recordLive(where) {
  const release = releaseHere(where);
  if (release) fs.writeFileSync(path.join(where.registry, LIVE_FILE), JSON.stringify({ release, at: new Date().toISOString() }, null, 2) + '\n');
}

// ---------------------------------------------------------------------------
// The package
// ---------------------------------------------------------------------------

/** Unpacks a KOS package into dir, without its KOS folder. Throws, with nothing used, unless it is the release named. */
function unpack(zipFile, dir, release) {
  const buf = fs.readFileSync(zipFile);
  const written = new Set();
  for (const e of zipEntries(buf)) {
    const parts = e.name.split('/');
    if (parts.shift() !== 'KOS' || !parts.length || parts.some((p) => !p || p === '.' || p === '..' || /[\\:]/.test(p))) {
      throw new Error(`a file in it has a name KOS does not use: ${e.name}`);
    }
    const data = zipRead(buf, e, MEMBER_CAP);
    if (data === null) throw new Error(`a file in it is too big: ${e.name}`);
    const file = path.join(dir, ...parts);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
    written.add(parts.join('/'));
  }
  // On the disk, not as remembered: a virus scanner may take a file away again.
  const lost = MUST_HAVE.concat(...written).filter((f) => !fs.existsSync(path.join(dir, f)));
  if (lost.length) throw new Error(`it has no ${lost[0]}`);
  const got = (readRecord(path.join(dir, 'code')) || {}).release;
  if (got !== release) throw new Error(`it says it is release ${got}, not ${release}`);
}

/** rename, tried for ten seconds: Windows refuses while a virus scan has one of the files open. */
function rename(from, to) {
  for (let i = 0; ; i++) {
    try { fs.renameSync(from, to); return; } catch (e) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(e.code) || i >= 40) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
    }
  }
}

/**
 * Puts what is in fresh in place of what is in home, and the old in old. clasp
 * and the code change places as folders; so does node.exe, which is running
 * this: Windows lets a running program's file be renamed, never replaced. Any
 * other file is replaced in one step, so it is never missing, and one that
 * didn't change is left alone. The code goes last: stopped before that, this is
 * still the old release, and the next run does it all again. A step that fails
 * undoes the ones before it.
 */
function swapIn(home, fresh, old) {
  const same = (a, b) => fs.existsSync(a) && fs.readFileSync(a).equals(fs.readFileSync(b));
  const files = (rel) => fs.readdirSync(path.join(fresh, rel), { withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(rel, e.name));
  const items = ['clasp', ...files('node'), ...files('.'), 'code']
    .filter((i) => fs.statSync(path.join(fresh, i)).isDirectory() || !same(path.join(home, i), path.join(fresh, i)));
  const undo = [];
  try {
    for (const i of items) {
      const [now, next, was] = [home, fresh, old].map((d) => path.join(d, i));
      fs.mkdirSync(path.dirname(was), { recursive: true });
      fs.mkdirSync(path.dirname(now), { recursive: true });
      if (!fs.existsSync(now)) {
        rename(next, now);
        undo.push([now, next]);
      } else if (['code', 'clasp', NODE_EXE].includes(i)) {
        rename(now, was);
        undo.push([was, now]);
        rename(next, now);
        undo.push([now, next]);
      } else {
        fs.copyFileSync(now, was);
        rename(next, now);
        undo.push([was, now]);
      }
    }
  } catch (e) {
    while (undo.length) rename(...undo.pop());
    throw e;
  }
}

/** Downloads, checks and puts in place the library's release. Again on Enter until it works, or the window is closed. */
async function putInPlace(w, where, lib) {
  const work = path.join(where.home, WORK_DIR);
  const at = (name) => path.join(work, name);
  for (;;) {
    let why = '';
    try {
      fs.rmSync(work, { recursive: true, force: true });
      fs.mkdirSync(at('old'), { recursive: true });
      w.say(`  Downloading release ${lib.release} (about 50 MB).`);
      if (w.download(releaseFileUrl(lib.release, lib.file), at('package.zip')) !== 0) {
        why = 'The download didn\'t finish. Check that this laptop is online.';
      } else if (crypto.createHash('sha256').update(fs.readFileSync(at('package.zip'))).digest('hex') !== lib.sha256) {
        why = 'What came down is not the file the library names, so it was not used.';
      } else {
        w.say('  Unpacking it. This takes a few minutes.');
        unpack(at('package.zip'), at('new'), lib.release);
        fs.rmSync(at('package.zip'), { force: true });
        swapIn(where.home, at('new'), at('old'));
        return;
      }
    } catch (e) {
      why = ['EPERM', 'EACCES', 'EBUSY'].includes(e.code)
        ? 'Windows says one of KOS\'s files is in use. Close every other window opened from the\n  KOS folder.'
        : `The package could not be used: ${e.message}.`;
    }
    w.say(`  ${why}\n  Nothing was changed: your KOS runs as before.`);
    await w.ask('  Press Enter to try again, or close this window and carry on another time: ');
  }
}

// ---------------------------------------------------------------------------
// The window
// ---------------------------------------------------------------------------

/** The permissions the push said a project's owner has still to approve (run.js, approvals.json), one page each. */
async function approvals(w, st, where) {
  const file = path.join(where.registry, run.APPROVALS_FILE);
  let waiting = {};
  try { waiting = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return; }
  for (const project of Object.keys(waiting)) {
    const dashboard = DASHBOARDS.find(([p]) => p === project);
    w.say('\n  This release needs a permission KOS didn\'t have before.');
    if (dashboard) await approve(w, st, dashboard);
    else if (MARKER_FILES[project]) {
      const [name, marker] = MARKER_FILES[project], url = `https://script.google.com/d/${st.script(project)}/edit`;
      w.say(`  The ${name}: a page of code opens. There is nothing to change.
  1. In the list on the left, click ${marker}.
  2. In the box beside Run and Debug, choose reportDeployVersion. Click Run.
${APPROVAL}
  3. A log opens at the bottom. When it says "Execution completed", come back.`);
      await openPage(w, url, 'the page');
      await typed(w, 'Type done when the log says "Execution completed":', ['done'], url);
    }
    delete waiting[project];
    if (Object.keys(waiting).length) fs.writeFileSync(file, JSON.stringify(waiting, null, 2) + '\n');
    else fs.rmSync(file, { force: true });
  }
}

/** This window's alone until the returned function is called or the process ends; null if another window has it. */
function onlyWindow(home) {
  const name = 'kos-update-' + crypto.createHash('sha256').update(path.resolve(home).toLowerCase()).digest('hex').slice(0, 16);
  return new Promise((resolve) => {
    const server = net.createServer();
    // Any other refusal isn't another window: go on without.
    server.on('error', (e) => resolve(e.code === 'EADDRINUSE' ? null : () => {}));
    server.listen(process.platform === 'win32' ? '\\\\.\\pipe\\' + name : '\0' + name, () => {
      server.unref();
      resolve(() => new Promise((done) => server.close(done)));
    });
  });
}

async function update(world, where) {
  const w = { ...real(where), ...world };
  w.say('KOS update\n');
  const release = await w.onlyWindow();
  if (!release) {
    w.say('KOS is already updating in another window. Carry on in that one; you can close this one.');
    return 1;
  }
  let code;
  try { code = await updateHere(w, where); } finally { await release(); }
  return code === null ? w.restart() : code; // the new release's own copy of this file pushes it
}

/** An exit code, or null once a newer release is in place. */
async function updateHere(w, where) {
  const st = state(where);
  if (!st.install() || !DASHBOARDS.every(([p]) => st.address(p))) {
    w.say('KOS isn\'t set up on this laptop yet. Open "Set up KOS" first.');
    return 1;
  }
  await signIn(w, st);
  let lib = null;
  try { lib = await w.library(); } catch { /* said below, once it matters */ }
  const here = releaseHere(where), live = liveRelease(where);
  if (lib && lib.release > here) {
    if (!fs.existsSync(path.join(where.home, 'node', 'node.exe'))) { // a checkout of the repo, not a package
      w.say(`  Release ${lib.release} is ready, but this copy of KOS isn't from the installer package, so it can't replace itself.`);
      return 1;
    }
    w.say(`\n  Release ${lib.release} of KOS is ready.${here ? ` This is release ${here}.` : ''}
  Pick a time when no class is using KOS: the dashboards change over while this runs.
  Your files, your students' work and your settings stay as they are.`);
    await w.ask('  Press Enter to start: ');
    await putInPlace(w, where, lib);
    w.say(`  Release ${lib.release} is in place.\n`);
    return null;
  }
  if (live < here) {
    w.say(`\n  Putting release ${here} into your KOS files. This prints a lot and takes a while:\n  leave the window open until it says it is done.`);
    await untilDone(w, st, ['push']); // kos.js records it (recordLive)
  }
  await approvals(w, st, where);
  // The old files. The window that started this still runs from the old node.exe: the next update removes what is left.
  try { fs.rmSync(path.join(where.home, WORK_DIR), { recursive: true, force: true }); } catch { /* in use */ }
  if (live >= here && !lib) {
    w.say('  KOS couldn\'t look for a newer release: it can\'t see the central library from this\n' +
      '  account just now. Check that this laptop is online and try again. If it keeps saying\n  this, tell the person who helps you with KOS.');
    return 1;
  }
  const url = st.address('teacher-dashboard');
  w.say(`\nKOS is up to date${here ? `: release ${here}` : ''}. Your Teacher Dashboard:\n  ${url}`);
  if (live < here) w.open(url);
  return 0;
}

function real(where) {
  return {
    onlyWindow: () => onlyWindow(where.home),
    library: async () => findLibrary(await driveClient(claspCredentials()), (readRecord(where.code) || {}).library),
    // curl comes with Windows 10 and later, and trusts what Windows trusts (a school's own network certificate).
    download(url, file) {
      const args = ['-fL', '--proto', '=https', '--retry', '3', '--progress-bar', '-o', file, url];
      // Such a certificate often has no revocation list to check, which curl on Windows refuses unless told; an
      // older curl doesn't know the option (exit 2). What comes down is checked against its SHA-256 either way.
      let r = cp.spawnSync('curl', ['--ssl-revoke-best-effort', ...args], { stdio: 'inherit' });
      if (r.status === 2) r = cp.spawnSync('curl', args, { stdio: 'inherit' });
      return r.status === 0 && fs.existsSync(file) ? 0 : 1;
    },
    restart() {
      const r = cp.spawnSync(process.execPath, [path.join(where.code, 'tools', 'installer', 'kos.js'), 'update'], { stdio: 'inherit' });
      return r.status === null ? 1 : r.status;
    },
  };
}

module.exports = { update, recordLive, liveRelease, unpack, swapIn, onlyWindow, LIVE_FILE, WORK_DIR, MARKER_FILES };
