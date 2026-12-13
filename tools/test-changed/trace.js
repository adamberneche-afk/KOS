'use strict';
// Preloaded (NODE_OPTIONS=--require) into every process of a traced test
// run: records which repo files each test file reads, and which repo folders
// it lists (or sees through git), so tools/test-changed/run.js can pick the tests a change can
// break. A test file's child processes (a generator's --check, a lint run)
// inherit its name through TC_TEST and are recorded as part of it.
//
// Writes one JSON line per process to $TC_OUT/<pid>.json at exit:
// { test, files: [...], dirs: [...] }, paths relative to the repo. The
// runner process (node --test) and any process outside a test write nothing.

const fs = require('fs');
const path = require('path');

// TC_ROOT moves the root, for the tracer's own test.
const ROOT = process.env.TC_ROOT ? path.resolve(process.env.TC_ROOT) : path.resolve(__dirname, '..', '..');
const OUT = process.env.TC_OUT;

const isRunner = process.execArgv.some((a) => a === '--test' || a.startsWith('--test='));
const script = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (!isRunner && /\.test\.js$/.test(script)) process.env.TC_TEST = path.relative(ROOT, script).split(path.sep).join('/');

if (OUT && !isRunner && process.env.TC_TEST) {
  const files = new Set();
  const dirs = new Set();
  const rel = (p) => {
    try {
      const abs = path.resolve(typeof p === 'string' ? p : p instanceof URL ? p.pathname : String(p));
      const r = path.relative(ROOT, abs);
      if (!r || r.startsWith('..') || path.isAbsolute(r) || /(^|[\\/])(node_modules|\.git)([\\/]|$)/.test(r)) return '';
      return r.split(path.sep).join('/');
    } catch (e) {
      return '';
    }
  };
  const wrap = (obj, name, into) => {
    const orig = obj[name];
    if (typeof orig !== 'function') return;
    obj[name] = function (p, ...rest) {
      const r = typeof p === 'number' ? '' : rel(p);
      if (r) into.add(r);
      return orig.call(this, p, ...rest);
    };
  };
  for (const n of ['readFileSync', 'readFile', 'existsSync', 'statSync', 'lstatSync', 'openSync', 'open', 'createReadStream']) wrap(fs, n, files);
  for (const n of ['readFile', 'stat']) wrap(fs.promises, n, files);
  for (const n of ['readdirSync', 'readdir']) wrap(fs, n, dirs);
  wrap(fs.promises, 'readdir', dirs);
  // `git ls-files` and the like list the whole repo without readdir: "*" in
  // dirs means a test sees every file, so an added or deleted file selects it.
  const cp = require('child_process');
  for (const n of ['execFileSync', 'spawnSync', 'execFile', 'spawn']) {
    const orig = cp[n];
    cp[n] = function (cmd, ...rest) {
      if (/(^|[\\/])git(\.exe)?$/.test(String(cmd))) dirs.add('*');
      return orig.call(this, cmd, ...rest);
    };
  }
  for (const n of ['execSync', 'exec']) {
    const orig = cp[n];
    cp[n] = function (cmd, ...rest) {
      if (/(^|\s)git\s/.test(String(cmd))) dirs.add('*');
      return orig.call(this, cmd, ...rest);
    };
  }
  process.on('exit', () => {
    // Modules a test requires: the loader may read them without fs.readFileSync.
    for (const k of Object.keys(require.cache)) { const r = rel(k); if (r) files.add(r); }
    const line = JSON.stringify({ test: process.env.TC_TEST, files: [...files].sort(), dirs: [...dirs].sort() });
    try { fs.writeFileSync(path.join(OUT, process.pid + '.json'), line + '\n'); } catch (e) { /* a lost record only widens the next run */ }
  });
}
