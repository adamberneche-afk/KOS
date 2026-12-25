#!/usr/bin/env node
'use strict';
// Builds the installer package: one zip a teacher unzips on a Windows laptop
// and runs with nothing else installed and no admin rights. It holds
//   KOS/node/         the official Windows node.exe, at a pinned version,
//                     checked against its published SHA-256
//   KOS/clasp/        clasp at the version locked in tools/installer/clasp/,
//                     trimmed to the Google APIs it calls
//   KOS/code/         this repo's tracked files (no archive/, no tests/)
//   KOS/kos.cmd       the launcher (tools/installer/kos.js)
//   KOS/Open KOS.cmd  a command window where `kos` works
// and the two files to double-click, Set up KOS.cmd and Update KOS.cmd.
// Beside the zip goes package.json: the release's number, note, file and
// SHA-256, which the central library (tools/kos-library) passes to teachers.
// Nothing in the package downloads anything when it runs; only the build
// does (the Node zip from nodejs.org, clasp's packages from npm).
//
//   node tools/installer/build.js [--out <dir>] [--node-zip <file>]
//
// --node-zip uses a Node zip already downloaded (it is still checked).
// Tests also pass --node-sha256 and --clasp-modules <node_modules dir>.

const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');
const { zipEntries, zipRead, writeZip } = require('../lib/zip');
const { readRecord } = require('../kos-library/release');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const NODE_VERSION = '24.24.0';
// From https://nodejs.org/dist/v24.24.0/SHASUMS256.txt
const NODE_SHA256 = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc';
const NODE_ZIP = `node-v${NODE_VERSION}-win-x64.zip`;
const NODE_URL = `https://nodejs.org/dist/v${NODE_VERSION}/${NODE_ZIP}`;
const CLASP_DIR = path.join(__dirname, 'clasp');
const CLASP_ENTRY = 'node_modules/@google/clasp/build/src/index.js';
// The Google APIs clasp calls (google.script, .drive, .logging, .serviceusage).
const KEEP_APIS = ['drive', 'logging', 'script', 'serviceusage'];
// Repo folders a teacher's install never reads.
const LEAVE_OUT = ['archive/', 'tests/'];

class Fatal extends Error {}

function crlf(lines) { return lines.join('\r\n') + '\r\n'; }

const KOS_CMD = crlf(['@"%~dp0node\\node.exe" "%~dp0code\\tools\\installer\\kos.js" %*']);
const CLASP_CMD = crlf(['@"%~dp0..\\node\\node.exe" "%~dp0' + CLASP_ENTRY.replace(/\//g, '\\') + '" %*']);
// Opened inside the zip, Windows unpacks this file alone: say so. The pause
// keeps the window, and what it last said, on the screen.
const UNZIPPED = ['@echo off',
  'if not exist "%~dp0node\\node.exe" (',
  '  echo Unzip the whole KOS folder first: right-click the zip and choose Extract All.',
  '  echo Then open this file again from the unzipped folder.',
  '  pause',
  '  exit /b 1',
  ')'];
const SETUP_CMD = crlf([...UNZIPPED,
  'call "%~dp0kos.cmd" setup',
  'pause']);
// An update replaces this file while it runs, and Windows reads a .cmd line by
// line: so everything from node on is one line, and it ends the run. The first
// line puts back what was between places when a window was closed.
const UPDATE_CMD = crlf(['@echo off',
  'for %%d in (code clasp node\\node.exe) do if not exist "%~dp0%%d" if exist "%~dp0update-files\\old\\%%d" move "%~dp0update-files\\old\\%%d" "%~dp0%%d" >nul',
  ...UNZIPPED.slice(1),
  '"%~dp0node\\node.exe" "%~dp0code\\tools\\installer\\kos.js" update & pause & exit /b']);
const OPEN_CMD = crlf(['@cd /d "%~dp0"', '@cmd /k "set PATH=%~dp0;%PATH%&& kos help"']);

function readme(versions) {
  return crlf([
    'KOS installer',
    '',
    'Unzip this folder somewhere in your own user folder (not Program Files).',
    'If Windows warns about the zip, right-click it, Properties, tick Unblock,',
    'then unzip. Nothing is installed and nothing needs admin rights.',
    '',
    'Double-click "Set up KOS.cmd". It takes you through setup, and says what to',
    'click when a page opens. Close it whenever you like: opened again, it carries',
    'on where it stopped.',
    '',
    'Later, when your Teacher Dashboard says an update is ready, double-click',
    '"Update KOS.cmd". It downloads the new version, puts it in place and puts it',
    'into your KOS files. Keep this folder: the update happens in it.',
    '',
    '"Open KOS.cmd" opens a window for the kos commands (kos help lists them). Your',
    'install is in %USERPROFILE%\\KOS-install, outside this folder.',
    '',
    'The setup guide: code\\cas-ccps\\docs\\SETUP_GUIDE.md',
    '',
    versions,
  ]);
}

function parseArgs(argv) {
  const opts = { out: path.join(REPO_ROOT, 'dist'), nodeZip: '', nodeSha256: NODE_SHA256, claspModules: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => { if (i + 1 >= argv.length) throw new Fatal(`${a} needs a value`); return argv[++i]; };
    if (a === '--out') opts.out = path.resolve(val());
    else if (a === '--node-zip') opts.nodeZip = path.resolve(val());
    else if (a === '--node-sha256') opts.nodeSha256 = val().toLowerCase();
    else if (a === '--clasp-modules') opts.claspModules = path.resolve(val());
    else throw new Fatal(`Unknown argument: ${a}`);
  }
  return opts;
}

/** The Node zip's node.exe and LICENSE, after checking the zip's SHA-256. */
function nodeFiles(zipFile, sha256) {
  const buf = fs.readFileSync(zipFile);
  const got = crypto.createHash('sha256').update(buf).digest('hex');
  if (got !== sha256) throw new Fatal(`${path.basename(zipFile)}: SHA-256 ${got}, expected ${sha256}. Not used.`);
  const want = { 'node.exe': null, LICENSE: null };
  for (const e of zipEntries(buf)) {
    const base = e.name.split('/').slice(1).join('/');
    if (base in want) want[base] = zipRead(buf, e, Infinity);
  }
  for (const [k, v] of Object.entries(want)) if (!v) throw new Fatal(`${path.basename(zipFile)} has no ${k} at its top level.`);
  return want;
}

function download(url, dest) {
  // curl honours the proxy settings and ships with Windows 10 and later.
  const r = cp.spawnSync('curl', ['-fsSL', '-o', dest, url], { stdio: 'inherit' });
  if (r.status !== 0) throw new Fatal(`Download failed: ${url}`);
}

/**
 * googleapis requires all of its ~335 APIs when it loads (209 MB). Its two
 * generated index files list them in a fixed form; keep the lines for the
 * APIs clasp calls and delete the rest. Any line that looks like an API
 * entry but doesn't match the form stops the build.
 */
function trimGoogleApis(modulesDir, keep = KEEP_APIS) {
  const src = path.join(modulesDir, 'googleapis', 'build', 'src');
  const keepSet = new Set(keep);
  const idx = path.join(src, 'index.js');
  let lines = fs.readFileSync(idx, 'utf8').split('\n');
  let out = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/require\("\.\/apis\//.test(lines[i])) { out.push(lines[i]); continue; }
    const m = /^var \w+ = require\("\.\/apis\/(\w+)\/[\w.]+"\);$/.exec(lines[i]);
    if (!m || !/^Object\.defineProperty\(exports, "\w+", /.test(lines[i + 1] || '')) {
      throw new Fatal(`googleapis index.js line ${i + 1} is not in the form the trim expects; check the googleapis version.`);
    }
    if (keepSet.has(m[1])) out.push(lines[i], lines[i + 1]);
    i++;
  }
  fs.writeFileSync(idx, out.join('\n'));

  const apisIdx = path.join(src, 'apis', 'index.js');
  lines = fs.readFileSync(apisIdx, 'utf8').split('\n');
  out = [];
  for (const l of lines) {
    const m = /^const (\w+)_1 = require\("\.\/(\w+)"\);$/.exec(l) || /^ {4}(\w+): (\w+)_1\.VERSIONS,$/.exec(l) || /^ {4}(\w+) = (\w+)_1\.\w+;$/.exec(l);
    if (!m) {
      if (/_1\b/.test(l)) throw new Fatal(`googleapis apis/index.js: unexpected line: ${l.trim()}`);
      out.push(l);
      continue;
    }
    if (keepSet.has(m[2] || m[1])) out.push(l);
  }
  fs.writeFileSync(apisIdx, out.join('\n'));

  for (const d of fs.readdirSync(path.join(src, 'apis'), { withFileTypes: true })) {
    if (d.isDirectory() && !keepSet.has(d.name)) fs.rmSync(path.join(src, 'apis', d.name), { recursive: true, force: true });
  }
}

/** Every file under dir as [relative path with /, absolute path]. */
function walk(dir, rel = '') {
  const out = [];
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walk(dir, r));
    else if (e.isFile()) out.push([r, path.join(dir, r)]);
  }
  return out;
}

/** clasp's node_modules, locked, installed and trimmed, in a scratch folder. */
function installClasp(scratch) {
  const dir = path.join(scratch, 'clasp');
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['package.json', 'package-lock.json']) fs.copyFileSync(path.join(CLASP_DIR, f), path.join(dir, f));
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const r = cp.spawnSync(npm, ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'],
    { cwd: dir, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) throw new Fatal('npm ci failed for clasp');
  const modules = path.join(dir, 'node_modules');
  trimGoogleApis(modules);
  const v = cp.spawnSync(process.execPath, [path.join(dir, CLASP_ENTRY), '--version'], { encoding: 'utf8' });
  const want = JSON.parse(fs.readFileSync(path.join(CLASP_DIR, 'package.json'), 'utf8')).dependencies['@google/clasp'];
  if (v.status !== 0 || v.stdout.trim() !== want) {
    throw new Fatal(`The trimmed clasp does not run (clasp --version: ${(v.stdout + v.stderr).trim()})`);
  }
  return modules;
}

/** clasp's files for the package: no type declarations or source maps; no native code. */
function claspFiles(modules) {
  const files = walk(modules).filter(([r]) => !/\.(d\.[cm]?ts|map|ts)$/.test(r));
  const native = files.filter(([r]) => /\.node$/.test(r) || /(^|\/)binding\.gyp$/.test(r));
  if (native.length) throw new Fatal(`clasp's packages have native code, which a Linux build can't ship for Windows: ${native.map(([r]) => r).join(', ')}`);
  return files;
}

function git(args) {
  const r = cp.spawnSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Fatal(`git ${args.join(' ')} failed: ${r.stderr.trim()}`);
  return r.stdout;
}

/** The repo's tracked files a teacher's install needs, as they are on disk. */
function codeFiles() {
  return git(['ls-files', '-z']).split('\0').filter(Boolean)
    .filter((f) => !LEAVE_OUT.some((p) => f.startsWith(p)))
    .filter((f) => fs.existsSync(path.join(REPO_ROOT, f)) && fs.statSync(path.join(REPO_ROOT, f)).isFile())
    .map((f) => [f, path.join(REPO_ROOT, f)]);
}

function build(opts) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'kos-installer-'));
  try {
    let nodeZip = opts.nodeZip;
    if (!nodeZip) {
      nodeZip = path.join(scratch, NODE_ZIP);
      console.log(`Downloading ${NODE_URL}`);
      download(NODE_URL, nodeZip);
    }
    const node = nodeFiles(nodeZip, opts.nodeSha256);
    const modules = opts.claspModules || installClasp(scratch);
    const clasp = claspFiles(modules);
    const claspVersion = JSON.parse(fs.readFileSync(path.join(modules, '@google', 'clasp', 'package.json'), 'utf8')).version;
    const commit = git(['rev-parse', 'HEAD']).trim();
    const { release, note } = readRecord(REPO_ROOT);
    const versions = `KOS release ${release} (${commit}), Node ${NODE_VERSION}, clasp ${claspVersion}`;

    const entries = [
      ['KOS/README.txt', readme(versions)],
      ['KOS/kos.cmd', KOS_CMD],
      ['KOS/Set up KOS.cmd', SETUP_CMD],
      ['KOS/Update KOS.cmd', UPDATE_CMD],
      ['KOS/Open KOS.cmd', OPEN_CMD],
      ['KOS/node/node.exe', node['node.exe']],
      ['KOS/node/LICENSE', node.LICENSE],
      ['KOS/clasp/clasp.cmd', CLASP_CMD],
      ...clasp.map(([r, abs]) => [`KOS/clasp/node_modules/${r}`, fs.readFileSync(abs)]),
      ...codeFiles().map(([r, abs]) => [`KOS/code/${r}`, fs.readFileSync(abs)]),
      ['KOS/code/.kos-build-commit', commit + '\n'], // as run.js --zip leaves it: it stamps and remembers each build by it
    ];
    if (entries.length >= 0xffff) throw new Fatal(`${entries.length} files: past what the zip writer can hold (65,535).`);
    const zip = writeZip(entries);
    if (zip.length >= 0xffffffff) throw new Fatal('The package is over 4 GB.');
    fs.mkdirSync(opts.out, { recursive: true });
    const file = path.join(opts.out, `KOS-installer-${commit.slice(0, 7)}.zip`);
    fs.writeFileSync(file, zip);
    fs.writeFileSync(path.join(opts.out, 'package.json'), JSON.stringify({ release, note, commit, file: path.basename(file),
      sha256: crypto.createHash('sha256').update(zip).digest('hex') }, null, 2) + '\n');
    console.log(`${file}: ${entries.length} files, ${(zip.length / 1e6).toFixed(1)} MB (${versions})`);
    return file;
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

if (require.main === module) {
  try {
    build(parseArgs(process.argv.slice(2)));
  } catch (e) {
    if (!(e instanceof Fatal)) throw e;
    console.error(e.message);
    process.exit(1);
  }
}

module.exports = { build, parseArgs, trimGoogleApis, nodeFiles, claspFiles, Fatal, NODE_VERSION, KEEP_APIS, KOS_CMD, CLASP_CMD, UPDATE_CMD };
