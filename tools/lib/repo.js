'use strict';
// The repo root, the files git tracks, and the Apps Script project map, for
// every tool (structure audit 3.9, 2026-11-21: 29 tool files defined ROOT,
// five wrapped `git ls-files`, eight read the project map). New tools take
// them from here; older ones were moved where they were touched.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const PROJECT_MAP_PATH = path.join(ROOT, 'tools', 'gas-lint', 'project-map.json');

// Without .git (a zip of main, an unzipped copy) the tools that read git
// must not fail falsely (Resilience R5; SPRINTS_2027-01 B.5). A check that
// can work from the folder does (repoFiles); one that can't says SKIPPED
// with this reason (skipped), and npm run check counts the skips. CI always
// has a checkout, so there a skip is an error.
const NO_GIT_REASON = 'not a git checkout (run in a clone, or git init && git add -A)';
class NotAGitCheckout extends Error {
  constructor() { super(NO_GIT_REASON); this.name = 'NotAGitCheckout'; }
}

// Whether `cwd` (the repo by default) is the top of a git checkout: a copy
// unzipped inside some other checkout is not.
function hasGit(cwd) {
  const dir = path.resolve(cwd || ROOT);
  try {
    const top = execFileSync('git', ['rev-parse', '--show-toplevel'],
      { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return path.resolve(top) === dir;
  } catch (e) {
    return false;
  }
}

// Repo-relative paths of every tracked file, '/'-separated. Throws
// NotAGitCheckout without one; any other git failure throws as git does.
function trackedFiles(cwd) {
  if (!hasGit(cwd)) throw new NotAGitCheckout();
  return execFileSync('git', ['ls-files', '-z'], { cwd: cwd || ROOT, maxBuffer: 1 << 30 })
    .toString().split('\0').filter(Boolean);
}

// What git would never track here (.gitignore's generated and secret paths).
const UNTRACKED = /(^|\/)(\.git|node_modules|\.clasp-build)(\/|$)|(^|\/)(\.clasp\.json|\.clasprc\.json|\.env(\..*)?)$|^cas-ccps\/clasp\/local\//;
function walk(root, dir, out) {
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = dir ? dir + '/' + entry.name : entry.name;
    if (UNTRACKED.test(rel) && !/(^|\/)\.env\.example$/.test(rel)) continue;
    if (entry.isDirectory()) walk(root, rel, out);
    else if (entry.isFile()) out.push(rel);
  }
  return out;
}

// Every file in the folder git would track, sorted.
function walkFiles(cwd) {
  return walk(path.resolve(cwd || ROOT), '', []).sort();
}

// The tracked files, or without git every file in the folder git would track.
function repoFiles(cwd) {
  return hasGit(cwd) ? trackedFiles(cwd) : walkFiles(cwd);
}

// A check that needs git and has none: one SKIPPED line, and true (the
// caller exits 0). In CI (CI=true) a skip is an error: false, and a FAIL line.
function skipped(what, log = console.log, env = process.env) {
  if (env.CI === 'true') {
    log('FAIL: ' + what + ' needs git, and this CI run has no checkout; a skip in CI is an error.');
    return false;
  }
  log('SKIPPED: ' + what + ': ' + NO_GIT_REASON);
  return true;
}

// tools/gas-lint/project-map.json: which files share one Apps Script project.
// Read fresh each call (a test may rewrite it), so callers keep their own copy.
function projectMap() {
  return JSON.parse(fs.readFileSync(PROJECT_MAP_PATH, 'utf8'));
}

// A project's "data" files (project-map.json) go into its build as <name>.html:
// Apps Script takes only .js, .gs and .html, and an .html file is read only
// when code asks for it (31's courseFileText_), never loaded with the code.
function dataFileName(rel) {
  return path.basename(rel, path.extname(rel)) + '.html';
}

module.exports = { ROOT, PROJECT_MAP_PATH, NO_GIT_REASON, NotAGitCheckout, hasGit, trackedFiles, walkFiles, repoFiles, skipped, projectMap, dataFileName };
