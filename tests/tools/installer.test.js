'use strict';
// tools/installer: the package build (build.js) and its launcher (kos.js).
// The build runs here with a stand-in Node zip and clasp folder; the real
// download, npm ci and trim run in a real build, which checks clasp starts.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { writeZip, readZip } = require('../../tools/lib/zip');
const build = require('../../tools/installer/build');
const kos = require('../../tools/installer/kos');
const { readRecord } = require('../../tools/kos-library/release');

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'kos-installer-test-')); }

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

/** A stand-in Node zip, its SHA-256, and a stand-in clasp node_modules. */
function inputs(extraModules = {}) {
  const dir = tmp();
  const top = `node-v${build.NODE_VERSION}-win-x64/`;
  const nodeZip = path.join(dir, 'node.zip');
  fs.writeFileSync(nodeZip, writeZip([[top + 'node.exe', 'MZ stand-in'], [top + 'LICENSE', 'Node license'], [top + 'npm.cmd', 'not shipped']]));
  const sha = crypto.createHash('sha256').update(fs.readFileSync(nodeZip)).digest('hex');
  const modules = path.join(dir, 'node_modules');
  const files = {
    '@google/clasp/package.json': JSON.stringify({ version: '3.4.1' }),
    '@google/clasp/build/src/index.js': 'console.log("clasp")',
    '@google/clasp/build/src/index.d.ts': 'export {}',
    '@google/clasp/build/src/index.js.map': '{}',
    ...extraModules,
  };
  for (const [f, t] of Object.entries(files)) write(path.join(modules, f), t);
  return { dir, nodeZip, sha, modules };
}

test('build: one zip with node.exe, clasp, the launchers and the code (no tests, no archive)', () => {
  const { dir, nodeZip, sha, modules } = inputs();
  const file = build.build({ out: path.join(dir, 'out'), nodeZip, nodeSha256: sha, claspModules: modules });
  assert.match(path.basename(file), /^KOS-installer-[0-9a-f]{7}\.zip$/);
  const z = readZip(fs.readFileSync(file));
  const names = Object.keys(z);

  assert.equal(z['KOS/node/node.exe'].toString(), 'MZ stand-in');
  assert.equal(z['KOS/node/LICENSE'].toString(), 'Node license');
  assert.ok(!names.some((n) => n.endsWith('npm.cmd')), 'only node.exe and its license from the Node zip');
  assert.ok(z['KOS/clasp/node_modules/@google/clasp/build/src/index.js']);
  assert.ok(!names.some((n) => /\.(d\.ts|map)$/.test(n) && n.startsWith('KOS/clasp/')), 'no type declarations or source maps');
  assert.ok(z['KOS/code/tools/clasp-sync/run.js'], 'run.js');
  assert.ok(z['KOS/code/tools/installer/kos.js'], 'the launcher');
  assert.ok(z['KOS/code/cas-ccps/scripts/00_SharedConfig.js'], 'the Apps Script sources');
  assert.match(z['KOS/code/.kos-build-commit'].toString(), /^[0-9a-f]{40}\n$/, 'without it run.js stamps no build and remembers none: a failed release would look done');
  assert.ok(!names.some((n) => n.startsWith('KOS/code/tests/') || n.startsWith('KOS/code/archive/')));

  for (const cmd of ['KOS/kos.cmd', 'KOS/clasp/clasp.cmd', 'KOS/Open KOS.cmd', 'KOS/Set up KOS.cmd']) {
    assert.match(z[cmd].toString(), /\r\n$/, `${cmd} has Windows line ends`);
    assert.doesNotMatch(z[cmd].toString(), /[^\r]\n/, cmd);
  }
  assert.match(z['KOS/kos.cmd'].toString(), /node\\node\.exe" "%~dp0code\\tools\\installer\\kos\.js" %\*/);
  assert.match(z['KOS/clasp/clasp.cmd'].toString(), /@google\\clasp\\build\\src\\index\.js" %\*/);
  assert.match(z['KOS/Set up KOS.cmd'].toString(), /\r\ncall "%~dp0kos\.cmd" setup\r\npause\r\n$/, 'the window stays to be read');
  assert.match(z['KOS/Set up KOS.cmd'].toString(), /if not exist "%~dp0node\\node\.exe" \(\r\n {2}echo Unzip the whole KOS folder first/, 'opened inside the zip');
  assert.ok(z['KOS/code/tools/installer/setup.js'], 'the walkthrough');
  assert.match(z['KOS/README.txt'].toString(), /Double-click "Set up KOS\.cmd"/);
  assert.match(z['KOS/README.txt'].toString(), new RegExp(`KOS release ${readRecord().release} \\([0-9a-f]{40}\\), Node ${build.NODE_VERSION}, clasp 3\\.4\\.1`));
});

test('build: a Node zip whose SHA-256 is not the pinned one is refused, and nothing is written', () => {
  const { dir, nodeZip, modules } = inputs();
  const out = path.join(dir, 'out');
  assert.throws(() => build.build({ out, nodeZip, nodeSha256: build.parseArgs([]).nodeSha256, claspModules: modules }),
    (e) => e instanceof build.Fatal && /SHA-256 [0-9a-f]{64}, expected [0-9a-f]{64}\. Not used\./.test(e.message));
  assert.equal(fs.existsSync(out), false);
});

test('build: native code in clasp\'s packages stops the build (a Linux build can\'t ship it for Windows)', () => {
  const { dir, nodeZip, sha, modules } = inputs({ 'fsevents/fse.node': 'binary', 'other/binding.gyp': '{}' });
  assert.throws(() => build.build({ out: path.join(dir, 'out'), nodeZip, nodeSha256: sha, claspModules: modules }),
    /native code.*fsevents\/fse\.node.*other\/binding\.gyp/);
});

test('trimGoogleApis: keeps the APIs clasp calls in both index files and deletes the rest; refuses an unknown form', () => {
  const dir = tmp();
  const src = path.join(dir, 'googleapis', 'build', 'src');
  const api = (n) => [`var v1_${n} = require("./apis/${n}/v1");`,
    `Object.defineProperty(exports, "${n}_v1", { enumerable: true, get: function () { return v1_${n}.${n}_v1; } });`];
  write(path.join(src, 'index.js'), ['"use strict";', 'const googleapis_1 = require("./googleapis");',
    ...api('abusive'), ...api('script'), ...api('drive'), 'exports.google = 1;'].join('\n'));
  write(path.join(src, 'apis', 'index.js'), ['"use strict";',
    'const abusive_1 = require("./abusive");', 'const script_1 = require("./script");',
    'exports.APIS = {', '    abusive: abusive_1.VERSIONS,', '    script: script_1.VERSIONS,', '};',
    'class GeneratedAPIs {', '    abusive = abusive_1.abusive;', '    script = script_1.script;', '}'].join('\n'));
  for (const n of ['abusive', 'script', 'drive']) write(path.join(src, 'apis', n, 'v1.js'), '');

  build.trimGoogleApis(dir);
  const idx = fs.readFileSync(path.join(src, 'index.js'), 'utf8');
  assert.match(idx, /apis\/script\/v1/);
  assert.match(idx, /apis\/drive\/v1/);
  assert.doesNotMatch(idx, /abusive/);
  assert.match(idx, /googleapis_1 = require\("\.\/googleapis"\)/, 'other lines kept');
  const apis = fs.readFileSync(path.join(src, 'apis', 'index.js'), 'utf8');
  assert.doesNotMatch(apis, /abusive/);
  assert.equal(apis.split('\n').filter((l) => l.includes('script_1')).length, 3, 'its require, VERSIONS and class lines');
  assert.deepEqual(fs.readdirSync(path.join(src, 'apis')).sort(), ['drive', 'index.js', 'script']);

  write(path.join(src, 'index.js'), 'var x = require("./apis/odd/v1"); // changed form\n');
  assert.throws(() => build.trimGoogleApis(dir), /not in the form the trim expects/);
});

test('kos: each command is a run.js or clasp call on the install folder and the packaged code', () => {
  const where = { home: 'H', code: 'H/code', runJs: 'H/code/run.js', claspJs: 'H/clasp.js', registry: 'R' };
  const who = ['teacher.two', 'example.org'].join('@');
  assert.deepEqual(kos.plan(['login'], where).args, ['H/clasp.js', 'login']);
  assert.deepEqual(kos.plan(['whoami'], where).args, ['H/clasp.js', 'show-authorized-user']);
  assert.deepEqual(kos.plan(['clasp', 'list'], where).args, ['H/clasp.js', 'list']);
  assert.deepEqual(kos.plan(['start', 'Pilot 8110'], where, who).args,
    ['H/code/run.js', '--init', 'R', '--repo-root', 'H/code', '--name', 'Pilot 8110', '--account', who]);
  assert.deepEqual(kos.plan(['bind', 'central-ledger=L'], where).args,
    ['H/code/run.js', '--registry', 'R', '--repo-root', 'H/code', '--bind', 'central-ledger=L']);
  assert.deepEqual(kos.plan(['PUSH', '--only', 'teacher-dashboard'], where).args,
    ['H/code/run.js', '--registry', 'R', '--repo-root', 'H/code', '--only', 'teacher-dashboard']);
  assert.deepEqual(kos.plan(['verify'], where).args.slice(-1), ['--verify']);
  assert.deepEqual(kos.plan(['notebooks'], where).args.slice(-1), ['--notebooks']);
  assert.deepEqual(kos.plan(['Setup'], where), { setup: true });
  assert.equal(kos.plan([], where).text, kos.HELP);
  assert.throws(() => kos.plan(['start', 'Pilot'], where, ''), /Sign in first: kos login/);
  assert.throws(() => kos.plan(['start'], where, who), /needs the install's name/);
  assert.throws(() => kos.plan(['deploy'], where), /Not a kos command: deploy/);
});

test('kos: the install folder is outside the package, KOS_REGISTRY overrides it, and run.js gets the packaged clasp', () => {
  const w = kos.layout({});
  assert.equal(w.code, path.resolve(__dirname, '..', '..'));
  assert.equal(w.registry, path.join(os.homedir(), 'KOS-install'));
  assert.equal(path.relative(w.home, w.claspJs).split(path.sep).join('/'), 'clasp/node_modules/@google/clasp/build/src/index.js');
  assert.equal(kos.layout({ KOS_REGISTRY: 'elsewhere' }).registry, path.resolve('elsewhere'));
  assert.equal(kos.layout({ KOS_RUN_CLASP: 'my-clasp' }).claspCmd, 'my-clasp');
});

test('the workflow: only the release job can write to the repo, and a pull request never runs it', () => {
  const wf = fs.readFileSync(path.join(__dirname, '..', '..', '.github', 'workflows', 'installer.yml'), 'utf8');
  const jobs = wf.slice(wf.indexOf('\njobs:\n') + 7).split(/\n(?=  \w[\w-]*:\n)/).filter((j) => j.trim());
  const writers = jobs.filter((j) => /^\s+[\w-]+: write\b/m.test(j));
  assert.deepEqual(writers.map((j) => /^\s*([\w-]+):/.exec(j)[1]), ['release']);
  assert.match(writers[0], /\n    needs: package\n    if: startsWith\(github\.ref, 'refs\/tags\/installer-'\) \|\| inputs\.publish\n/);
  assert.doesNotMatch(writers[0], /installer\/build\.js|smoke/, 'it runs none of the package');
  assert.match(wf.slice(0, wf.indexOf('\njobs:')), /\npermissions:\n  contents: read\n/);
});
