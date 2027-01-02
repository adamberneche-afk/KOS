#!/usr/bin/env node
'use strict';
// Runs only the test files a change can break. The map of what each test
// file reads comes from a traced run (trace.js, preloaded into every
// process): a test is selected when it read a changed file, listed the
// folder of an added or deleted one, is itself changed, or is new since the
// map was recorded. The map lives in .test-changed/map.json (gitignored);
// each run refreshes the entries of the tests it ran.
//
//   npm run test:changed               run the selection (a full traced run if there is no map)
//   npm run test:changed -- --list     print what would run and why, run nothing
//   npm run test:changed -- --record   full traced run; rewrites the map
//   npm run test:changed -- --files a b   the changed set, for a checkout without git
//   npm run test:changed -- --uncovered   source files no test reads (a report)
//
// CI still runs the whole suite (npm test); this is for the edit loop.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const MAP_PATH = path.join(ROOT, '.test-changed', 'map.json');
const TRACE = path.join(__dirname, 'trace.js');
const TEST_DIRS = ['tests/leaderhub', 'tests/tools', 'tests/cas-ccps', 'tests/kos-personal'];
// A change here can alter any test without being read the way a source is.
const WIDE = [/^package(-lock)?\.json$/, /^tools\/test-changed\//, /^tests\/harness\//];
const CODE = /\.(js|gs|json|html)$/;
const SOURCE_ROOTS = /^(tools|cas-ccps\/scripts|kos-personal|leader-hub)\//;
const USAGE = 'Usage: node tools/test-changed/run.js [--list | --record | --uncovered] [--files <path>...]';

function listTests(root = ROOT) {
  const out = [];
  for (const d of TEST_DIRS) {
    const abs = path.join(root, d);
    if (!fs.existsSync(abs)) continue;
    for (const f of fs.readdirSync(abs).sort()) if (f.endsWith('.test.js')) out.push(d + '/' + f);
  }
  return out;
}

// `git status --porcelain` lines to {path, kind}: kind is 'added', 'deleted'
// or 'modified'; a rename is the old path deleted and the new one added.
function parsePorcelain(text) {
  const out = [];
  for (const line of String(text).split('\n')) {
    if (line.length < 4) continue;
    const xy = line.slice(0, 2);
    let p = line.slice(3);
    const unq = (s) => (s.startsWith('"') ? JSON.parse(s) : s);
    if (p.includes(' -> ')) {
      const [from, to] = p.split(' -> ');
      out.push({ path: unq(from), kind: 'deleted' }, { path: unq(to), kind: 'added' });
      continue;
    }
    p = unq(p);
    const kind = xy === '??' || xy.includes('A') ? 'added' : xy.includes('D') ? 'deleted' : 'modified';
    out.push({ path: p, kind });
  }
  return out;
}

function git(args, cwd = ROOT) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return r.status === 0 ? r.stdout : null;
}

// The working tree against HEAD, untracked files included. null without git.
function changedFromGit(cwd = ROOT) {
  const text = git(['status', '--porcelain', '--untracked-files=all'], cwd);
  return text === null ? null : parsePorcelain(text);
}

function hashFile(p) {
  try { return require('crypto').createHash('sha1').update(fs.readFileSync(p)).digest('hex').slice(0, 12); } catch (e) { return ''; }
}

// Tests edited since their map entry was traced: the entry may be stale.
function staleTests(map, tests, root = ROOT) {
  const known = (map && map.tests) || {};
  return tests.filter((t) => known[t] && known[t].hash !== hashFile(path.join(root, t)));
}

function stamp(traces, root = ROOT) {
  for (const [t, rec] of Object.entries(traces)) rec.hash = hashFile(path.join(root, t));
  return traces;
}

// The selection. changes: [{path, kind}]; map: {tests: {test: {files, dirs}}};
// tests: every test file now; stale: tests edited since they were traced.
// Returns {all, reason, selected: Map(test -> reasons[]), unread: [paths]}.
function select(changes, map, tests, stale = []) {
  const wide = changes.find((c) => WIDE.some((re) => re.test(c.path)));
  if (wide) return { all: true, reason: wide.path + ' affects every test', selected: new Map(), unread: [] };
  const known = (map && map.tests) || {};
  const selected = new Map();
  const add = (t, why) => {
    if (!tests.includes(t)) return;
    if (!selected.has(t)) selected.set(t, []);
    if (!selected.get(t).includes(why)) selected.get(t).push(why);
  };
  const unread = [];
  for (const c of changes) {
    let hit = false;
    if (/\.test\.js$/.test(c.path) && tests.includes(c.path)) { add(c.path, 'changed'); hit = true; }
    for (const [t, rec] of Object.entries(known)) {
      if (c.kind !== 'added' && (rec.files || []).includes(c.path)) { add(t, 'reads ' + c.path); hit = true; continue; }
      if (c.kind !== 'modified') {
        const dirs = rec.dirs || [];
        const parents = [];
        for (let d = path.posix.dirname(c.path); ; d = path.posix.dirname(d)) { parents.push(d === '.' ? '' : d); if (d === '.') break; }
        const seen = dirs.includes('*') ? 'the repo (git)' : parents.find((d) => dirs.includes(d));
        if (seen !== undefined) { add(t, 'lists ' + (seen || '.') + ' (' + c.kind + ' ' + c.path + ')'); hit = true; }
        else if (c.kind === 'deleted' && (rec.files || []).includes(c.path)) { add(t, 'reads ' + c.path); hit = true; }
      }
    }
    if (!hit && !/\.test\.js$/.test(c.path)) unread.push(c.path);
  }
  // Code no test read may be code the tracer can't see being read: run all.
  const blind = unread.find((p) => CODE.test(p));
  if (blind) return { all: true, reason: blind + ' is code no test read in the map', selected: new Map(), unread };
  for (const t of tests) {
    if (!known[t]) add(t, 'not in the map');
    else if (stale.includes(t)) add(t, 'edited since it was traced');
  }
  return { all: false, reason: '', selected, unread };
}

// Source files no test reads: where a change runs nothing. A test that reads
// more than half the repo (the notebook builders) reads files without
// testing them, so it covers nothing here.
function uncovered(map, files) {
  const read = new Set();
  for (const rec of Object.values((map && map.tests) || {})) {
    if ((rec.files || []).length > files.length / 2) continue;
    for (const f of rec.files || []) read.add(f);
  }
  return files.filter((f) => SOURCE_ROOTS.test(f) && CODE.test(f) && !read.has(f));
}

// Per-process trace records -> {test: {files, dirs}} (a test's child
// processes are merged into it).
function mergeTraces(dir) {
  const out = {};
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    let rec;
    try { rec = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (e) { continue; }
    const t = (out[rec.test] = out[rec.test] || { files: new Set(), dirs: new Set() });
    for (const x of rec.files || []) t.files.add(x);
    for (const x of rec.dirs || []) t.dirs.add(x);
  }
  const res = {};
  for (const [k, v] of Object.entries(out)) res[k] = { files: [...v.files].sort(), dirs: [...v.dirs].sort() };
  return res;
}

function readMap(p = MAP_PATH) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return null; }
}

// Runs node --test over the files, traced; returns {status, traces}.
function runTraced(files, cwd = ROOT) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'test-changed-'));
  const env = Object.assign({}, process.env, {
    TC_OUT: out,
    NODE_OPTIONS: ((process.env.NODE_OPTIONS || '') + ' --require ' + JSON.stringify(TRACE)).trim(),
  });
  delete env.TC_TEST;
  const r = spawnSync(process.execPath, ['--test', ...files], { cwd, env, stdio: 'inherit' });
  const traces = mergeTraces(out);
  fs.rmSync(out, { recursive: true, force: true });
  return { status: r.status === null ? 1 : r.status, traces };
}

function writeMap(map) {
  fs.mkdirSync(path.dirname(MAP_PATH), { recursive: true });
  fs.writeFileSync(MAP_PATH, JSON.stringify(map, null, 1) + '\n');
}

function main(argv) {
  const args = argv.slice(2);
  const known = ['--list', '--record', '--uncovered', '--files', '--help'];
  const bad = args.find((a) => a.startsWith('--') && !known.includes(a));
  if (bad || args.includes('--help')) { console.log(USAGE); return bad ? 2 : 0; }
  const tests = listTests();
  const map = readMap();
  const head = (git(['rev-parse', 'HEAD']) || '').trim();

  if (args.includes('--uncovered')) {
    if (!map) { console.log('No map yet: run with --record first.'); return 2; }
    const tracked = git(['ls-files']);
    const files = tracked === null ? [] : tracked.split('\n').filter(Boolean);
    const list = uncovered(map, files);
    console.log(list.length + ' source file(s) no test reads (a report; nothing fails):');
    for (const f of list) console.log('  ' + f);
    return 0;
  }

  if (args.includes('--record') || (!map && !args.includes('--list'))) {
    console.log((map ? '' : 'No map yet: ') + 'running all ' + tests.length + ' test files, traced.');
    const r = runTraced(tests);
    writeMap({ recordedAt: new Date().toISOString(), commit: head, tests: stamp(r.traces) });
    console.log('Map written: ' + Object.keys(r.traces).length + ' test files.');
    return r.status;
  }

  let changes;
  const fi = args.indexOf('--files');
  if (fi >= 0) {
    changes = args.slice(fi + 1).filter((a) => !a.startsWith('--')).map((p) => ({
      path: p.split(path.sep).join('/'),
      kind: fs.existsSync(path.join(ROOT, p)) ? 'modified' : 'deleted',
    }));
  } else {
    changes = changedFromGit();
    if (changes === null) { console.log('Not a git checkout: name the changed files with --files.\n' + USAGE); return 2; }
  }
  if (!map) { console.log('No map yet: run with --record first.'); return 2; }

  const sel = select(changes, map, tests, staleTests(map, tests));
  const chosen = sel.all ? tests : tests.filter((t) => sel.selected.has(t));
  console.log(changes.length + ' changed file(s); ' + chosen.length + ' of ' + tests.length + ' test files selected.');
  if (sel.all) console.log('All: ' + sel.reason + '.');
  if (sel.unread.length && !sel.all) console.log('Read by no test (nothing can catch a break there): ' + sel.unread.join(', '));
  if (args.includes('--list')) {
    for (const t of chosen) console.log('  ' + t + (sel.all ? '' : '  <- ' + sel.selected.get(t).join('; ')));
    return 0;
  }
  if (!chosen.length) return 0;
  const r = runTraced(chosen);
  stamp(r.traces);
  // Refresh the map for the tests that ran; a test that vanished drops out.
  const next = { recordedAt: map.recordedAt, commit: map.commit, tests: {} };
  for (const t of tests) if (r.traces[t] || map.tests[t]) next.tests[t] = r.traces[t] || map.tests[t];
  writeMap(next);
  return r.status;
}

if (require.main === module) process.exitCode = main(process.argv);

module.exports = { listTests, parsePorcelain, select, uncovered, mergeTraces, staleTests, WIDE };
